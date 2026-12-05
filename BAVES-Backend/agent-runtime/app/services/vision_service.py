import logging
import os
import time
from app.core.llm_factory import LLMFactory
from app.core.resilience import classify_ai_error
from app.schemas.vision import (
    DescribeDiagramsRequest,
    DescribeDiagramsResponse,
    DiagramCaptionDto,
)

logger = logging.getLogger(__name__)

# SRS/BPMN often have many figures. Accept a large set of captions;
# only spend Vision quota on images that lack a usable learner alt.
_MAX_IMAGES = int(os.getenv("DIAGRAM_MAX_IMAGES", "40"))
_MAX_VISION_CALLS = int(os.getenv("DIAGRAM_MAX_VISION_CALLS", "15"))
_MAX_B64_CHARS = 1_800_000  # ~1.3MB raw
_WEAK_ALTS = {
    "image",
    "img",
    "diagram",
    "untitled",
    "hình",
    "anh",
    "ảnh",
    "figure",
    "pic",
    "photo",
}


def _has_usable_alt(alt: str | None) -> bool:
    text = (alt or "").strip()
    if len(text) < 12:
        return False
    return text.lower() not in _WEAK_ALTS


class VisionService:
    def describe_diagrams(self, req: DescribeDiagramsRequest) -> DescribeDiagramsResponse:
        start = time.time()
        images = (req.images or [])[: max(1, _MAX_IMAGES)]
        if not images:
            return DescribeDiagramsResponse(requestId=req.requestId, captions=[])

        provider = (req.aiConnection.provider or "Gemini").strip() or "Gemini"
        api_key = (req.aiConnection.apiKey or "").strip()
        model = (req.aiConnection.model or "").strip() or "gemini-3.5-flash-lite"

        # Prefer lite for cost; vision still works on flash-lite for simple captions.
        if provider == "Gemini" and model and "lite" not in model.lower():
            model = "gemini-3.5-flash-lite"

        captions: list[DiagramCaptionDto] = []
        need_vision: list = []
        ctx = (req.documentContext or "").strip()[:500]

        for img in images:
            alt = (img.altText or "").strip()
            if _has_usable_alt(alt):
                captions.append(
                    DiagramCaptionDto(imageId=img.imageId, caption=alt, usedAltText=True)
                )
            else:
                need_vision.append(img)

        vision_budget = max(0, _MAX_VISION_CALLS)
        for idx, img in enumerate(need_vision):
            alt = (img.altText or "").strip()
            if idx >= vision_budget:
                captions.append(
                    DiagramCaptionDto(
                        imageId=img.imageId,
                        caption=(
                            alt
                            or "Diagram chưa có chú thích đủ rõ — learner nên bổ sung mô tả dưới hình."
                        ),
                        usedAltText=bool(alt),
                    )
                )
                continue

            b64 = (img.base64Data or "").strip()
            if not b64 or len(b64) > _MAX_B64_CHARS:
                captions.append(
                    DiagramCaptionDto(
                        imageId=img.imageId,
                        caption=alt or "Có diagram trong tài liệu nhưng không đọc được dữ liệu ảnh.",
                        usedAltText=bool(alt),
                    )
                )
                continue

            mime = (img.mimeType or "image/png").strip() or "image/png"
            data_url = f"data:{mime};base64,{b64}"
            prompt = (
                "Bạn là giám khảo BA đang xem diagram trong tài liệu (SRS/BPMN/use-case…).\n"
                "Hãy mô tả ngắn diagram bằng tiếng Việt (3–6 câu): loại sơ đồ, các thành phần chính, "
                "luồng/quan hệ quan trọng, và điểm còn thiếu nếu thấy rõ.\n"
                "Không bịa chi tiết không có trên hình."
            )
            if ctx:
                prompt += f"\nNgữ cảnh tài liệu: {ctx}"
            if alt:
                prompt += f"\nChú thích learner gắn kèm: {alt}"

            try:
                from langchain_core.messages import HumanMessage

                llm = LLMFactory.get_chat_model(
                    provider=provider,
                    model=model,
                    api_key=api_key or None,
                    temperature=0.2,
                )
                ai_msg = llm.invoke(
                    [
                        HumanMessage(
                            content=[
                                {"type": "text", "text": prompt},
                                {"type": "image_url", "image_url": data_url},
                            ]
                        )
                    ]
                )
                text = LLMFactory.normalize_content(ai_msg.content).strip()
                if not text:
                    text = alt or "Diagram có trong tài liệu nhưng mô tả trống."
                captions.append(
                    DiagramCaptionDto(imageId=img.imageId, caption=text[:900], usedAltText=False)
                )
            except Exception as exc:
                code, msg = classify_ai_error(exc)
                logger.warning("Vision describe failed [%s]: %s", code, msg[:180])
                captions.append(
                    DiagramCaptionDto(
                        imageId=img.imageId,
                        caption=(
                            alt
                            or f"Có diagram trong tài liệu nhưng AI chưa mô tả được ({code})."
                        ),
                        usedAltText=bool(alt),
                    )
                )

        # Keep original document order by imageId suffix when possible.
        def _sort_key(item: DiagramCaptionDto) -> int:
            try:
                return int(str(item.imageId).split("-")[-1])
            except Exception:
                return 0

        captions.sort(key=_sort_key)

        logger.info(
            "Described %s diagrams (%s vision) in %sms",
            len(captions),
            min(len(need_vision), vision_budget),
            int((time.time() - start) * 1000),
        )
        return DescribeDiagramsResponse(requestId=req.requestId, captions=captions)
