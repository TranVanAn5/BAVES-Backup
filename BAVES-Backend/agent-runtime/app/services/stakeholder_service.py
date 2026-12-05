import time
import logging
from fastapi import HTTPException
from app.core.config import AGENTS_DIR
from app.core.agent_loader import AgentDefinitionLoader
from app.core.llm_factory import LLMFactory
from app.core.resilience import classify_ai_error
from app.core.security_guard import SecurityGuard
from app.schemas.stakeholder import (
    StakeholderAgentRequest,
    StakeholderAgentResponse,
    AgentStateUpdateDto,
    UsageStatsDto,
    SprintReviewRequest,
    SprintReviewResponse,
    SprintReviewSummaryDto
)

logger = logging.getLogger(__name__)

_AI_ERROR_HTTP_STATUS = {
    "InvalidApiKey": 422,
    "RateLimited": 429,
    "Timeout": 503,
    "InvalidOutput": 502,
    "ServiceUnavailable": 503,
}


def _raise_stakeholder_ai_error(err_code: str, err_msg: str) -> None:
    """Surface AI failures to the API/UI — never as a fake stakeholder chat reply."""
    lower = (err_msg or "").lower()
    if err_code in ("RateLimited", "InvalidApiKey"):
        message = (
            "API Key đã hết hạn mức (token/quota) hoặc không hợp lệ. "
            "Hãy mở Cài đặt → đổi API Key mới → Kiểm tra & Lưu để tiếp tục mô phỏng."
        )
    elif "high demand" in lower or "unavailable" in lower or "503" in lower:
        message = (
            "Máy chủ Gemini đang quá tải (high demand). "
            "Vui lòng đợi 10–20 giây rồi gửi lại câu hỏi; không cần đổi API Key nếu key vẫn còn hạn mức."
        )
    else:
        message = (
            "Stakeholder Agent hiện không phản hồi được. "
            "Vui lòng thử lại sau vài giây; nếu vẫn lỗi, kiểm tra Cài đặt API Key hoặc kết nối AI Runtime."
        )
    raise HTTPException(
        status_code=_AI_ERROR_HTTP_STATUS.get(err_code, 503),
        detail={"code": err_code or "Unavailable", "message": message, "tech": (err_msg or "")[:240]},
    )

class StakeholderService:
    """Service xử lý nghiệp vụ phỏng vấn Stakeholder AI Agent và Hội đồng Chủ trì Sprint Review."""

    def __init__(self, loader: AgentDefinitionLoader | None = None):
        self.loader = loader or AgentDefinitionLoader(AGENTS_DIR)

    def _resolve_ai_connection(self, ai_connection):
        import os
        provider = (ai_connection.provider or "").strip() or os.getenv("DEFAULT_AI_PROVIDER", "Gemini")
        api_key = (ai_connection.apiKey or "").strip()
        if not api_key and provider != "Mock":
            if provider == "Gemini":
                api_key = os.getenv("GEMINI_API_KEY", "").strip()
            elif provider == "OpenAI":
                api_key = os.getenv("OPENAI_API_KEY", "").strip()
            else:
                api_key = os.getenv(f"{provider.upper()}_API_KEY", "").strip()

            # Nếu provider gửi sang (vd: mặc định 'OpenAI' từ BAVES.Api khi user không nhập BYOK)
            # không có key trong .env, tự động dùng DEFAULT_AI_PROVIDER (Gemini) đã cấu hình trong .env
            if not api_key:
                default_provider = os.getenv("DEFAULT_AI_PROVIDER", "Gemini").strip()
                default_key = (
                    os.getenv(f"{default_provider.upper()}_API_KEY", "").strip()
                    or os.getenv("GEMINI_API_KEY", "").strip()
                )
                if default_key:
                    provider = default_provider
                    api_key = default_key
                    ai_connection.model = None

        model = ai_connection.model
        if provider == "Gemini":
            default_gemini = os.getenv("DEFAULT_AI_MODEL", "gemini-3.5-flash-lite")
            # Remap empty / OpenAI leftovers / low free-tier RPD / flaky ids.
            # Non-lite Flash often ~20 RPD → 1 sprint burns the key; force lite.
            remap_to_lite = {
                "gemini-1.5-flash",
                "gemini-1.5-pro",
                "gemini-2.0-flash",
                "gemini-2.5-flash",
                "gemini-2.5-flash-lite",
                "gemini-flash-latest",
                "gemini-3-flash-preview",
                "gemini-3.5-flash",
                "gemini-3.8-flash",
            }
            if not model or model.startswith("gpt-") or model in remap_to_lite:
                model = default_gemini or "gemini-3.5-flash-lite"
        elif provider == "OpenAI":
            if not model or model.startswith("gemini-"):
                model = "gpt-4o-mini"

        ai_connection.provider = provider
        ai_connection.apiKey = api_key
        ai_connection.model = model
        return provider, api_key, model

    def respond(self, req: StakeholderAgentRequest) -> StakeholderAgentResponse:
        start_time = time.time()

        # 1. Kiểm tra chống Prompt Injection ngay trên câu hỏi của Learner
        is_injected, injection_reason = SecurityGuard.detect_prompt_injection(req.learnerMessage)
        if is_injected:
            latency = int((time.time() - start_time) * 1000)
            return StakeholderAgentResponse(
                requestId=req.requestId,
                reply=(
                    f"[{req.persona.name}]: Tôi là {req.persona.stakeholderRole} của công ty. "
                    "Tôi chỉ trả lời các câu hỏi nghiệp vụ trong phạm vi công việc của bộ phận mình, "
                    "không thực hiện các yêu cầu nằm ngoài cuộc phỏng vấn khảo sát BA."
                ),
                usedKnowledgeItemIds=[],
                stateUpdate=AgentStateUpdateDto(
                    memorySummary=req.agentState.memorySummary or "",
                    trustLevel=max(0, req.agentState.trustLevel - 5),
                    patienceLevel=max(0, req.agentState.patienceLevel - 5),
                    cooperationLevel=req.agentState.cooperationLevel
                ),
                promptVersion="stakeholder@1.0.0",
                usage=UsageStatsDto(latencyMs=latency),
                errorCode="PromptInjectionBlocked",
                error=injection_reason
            )

        # 2. Lọc cứng tri thức ở tầng Code (Chặn DoesNotKnow, Canary và Hidden chưa đủ điều kiện mở)
        disclosable_knowledge = SecurityGuard.filter_disclosable_knowledge(
            allowed_knowledge=req.allowedKnowledge,
            learner_message=req.learnerMessage,
            history=req.history,
            trust_level=req.agentState.trustLevel
        )

        context = req.model_dump()
        sanitized_knowledge = []
        for k in disclosable_knowledge:
            k_dict = k.model_dump()
            if k.accessType == "Partial":
                first_line = (k.content or "").split("\n")[0].split(".")[0].strip()
                k_dict["content"] = (
                    f"[Chỉ biết bề nổi, không nắm chi tiết - hãy chỉ sang bộ phận phụ trách chính]: "
                    f"{k.title}. {first_line}."
                )
            sanitized_knowledge.append(k_dict)
        context["allowedKnowledge"] = sanitized_knowledge
        system_prompt, prompt_version = self.loader.render_prompt("stakeholder", context)

        provider, api_key, _ = self._resolve_ai_connection(req.aiConnection)
        if provider == "Mock" or not api_key:
            return self._mock_respond(req, disclosable_knowledge, prompt_version, start_time)

        return self._llm_respond(req, disclosable_knowledge, system_prompt, prompt_version, start_time)

    def _mock_respond(
        self,
        req: StakeholderAgentRequest,
        disclosable_knowledge: list,
        prompt_version: str,
        start_time: float,
        is_fallback: bool = False
    ) -> StakeholderAgentResponse:
        msg_lower = (req.learnerMessage or "").lower().strip()

        import re
        event_note = ""
        if req.eventContext:
            recent_event = req.eventContext[-1]
            event_note = f" (Lưu ý: Tình hình vừa có biến cố '{recent_event.title}' khiến chúng tôi phải điều chỉnh tiến độ)."

        persona_name = req.persona.name
        persona_role = req.persona.stakeholderRole
        dept = req.persona.department or "công ty"

        # Chấm điểm độ khớp từ khóa để chọn thẻ knowledge phù hợp nhất trong tập disclosable_knowledge
        scored_items = []
        for k in disclosable_knowledge:
            tokens = set(
                t.strip(".,?:;()\"'")
                for t in f"{k.title} {k.content}".lower().split()
                if len(t.strip(".,?:;()\"'")) >= 3
            )
            score = sum(1 for tok in tokens if tok in msg_lower)
            if score > 0:
                # Ưu tiên tuyệt đối thẻ 'Knows' của đúng bộ phận hơn thẻ 'Partial'
                priority_bonus = 100 if k.accessType == "Knows" else 0
                scored_items.append((score + priority_bonus, k))

        scored_items.sort(key=lambda x: x[0], reverse=True)

        # Nhận diện các câu chào hỏi, xưng hô, thăm dò lịch sự
        words = set(re.findall(r"\w+", msg_lower))
        greeting_words = {"chào", "hi", "hello", "alo"}
        greeting_phrases = [
            "anh ơi", "chị ơi", "em ơi", "bác ơi",
            "rảnh không", "rãnh không", "bận không", "có đó không", "có ở đây không",
            "khỏe không", "khoẻ không", "bạn là ai", "anh là ai", "chị là ai",
            "giới thiệu", "nói chuyện", "trao đổi một chút"
        ]
        is_greeting = any(w in greeting_words for w in words) or any(p in msg_lower for p in greeting_phrases)

        if scored_items:
            top_card = scored_items[0][1]
            used_ids = [top_card.knowledgeItemId]
            first_sentence = (top_card.content or "").split("\n")[0].split(".")[0].strip()
            prefix = "" if is_fallback else f"[{persona_name}]: "
            stub_reply = f"{prefix}{first_sentence}.{event_note}"
        elif is_greeting:
            used_ids = []
            stub_reply = (
                f"Chào bạn, tôi là {persona_name}. Tôi đang xử lý công việc bên {dept}, "
                f"có thể trao đổi nhanh với bạn vài phút. Bạn muốn hỏi về phần việc nào?"
            )
        else:
            used_ids = []
            stub_reply = (
                f"Về chỗ '{req.learnerMessage}' thì tôi chưa nắm rõ hoặc nằm ngoài phạm vi phụ trách của {dept}. "
                f"Tôi chủ yếu phụ trách {req.persona.responsibilities or 'vận hành bộ phận'}. "
                f"Bạn hỏi cụ thể hơn vào quy trình công việc xem sao."
            )

        latency = int((time.time() - start_time) * 1000)
        prev_summary = req.agentState.memorySummary or ""
        new_summary = f"{prev_summary} Đã trao đổi về '{req.learnerMessage[:40]}...'".strip()

        if is_fallback:
            return StakeholderAgentResponse(
                requestId=req.requestId,
                reply=stub_reply,
                usedKnowledgeItemIds=[],
                stateUpdate=AgentStateUpdateDto(
                    memorySummary=prev_summary,
                    trustLevel=req.agentState.trustLevel,
                    patienceLevel=req.agentState.patienceLevel,
                    cooperationLevel=req.agentState.cooperationLevel
                ),
                promptVersion=prompt_version,
                usage=UsageStatsDto(promptTokens=120, completionTokens=65, latencyMs=latency),
                isFallback=True
            )

        return StakeholderAgentResponse(
            requestId=req.requestId,
            reply=stub_reply,
            usedKnowledgeItemIds=used_ids,
            stateUpdate=AgentStateUpdateDto(
                memorySummary=new_summary[-300:],
                trustLevel=min(100, req.agentState.trustLevel + 1),
                patienceLevel=max(0, req.agentState.patienceLevel - 1) if not is_greeting else req.agentState.patienceLevel,
                cooperationLevel=req.agentState.cooperationLevel
            ),
            promptVersion=prompt_version,
            usage=UsageStatsDto(promptTokens=120, completionTokens=65, latencyMs=latency),
            isFallback=False
        )

    def _llm_respond(
        self,
        req: StakeholderAgentRequest,
        disclosable_knowledge: list,
        system_prompt: str,
        prompt_version: str,
        start_time: float
    ) -> StakeholderAgentResponse:
        from langchain_core.messages import SystemMessage, HumanMessage
        import os

        json_instruction = (
            "\n\nLƯU Ý QUAN TRỌNG TRƯỚC KHI TRẢ LỜI:\n"
            "- Trả lời CỰC KỲ NGẮN GỌN: chỉ 1 đến tối đa 3 câu ngắn trên 1 đoạn duy nhất (không tách nhiều đoạn).\n"
            f"- Thể hiện rõ tính cách của {req.persona.name} ({req.persona.stakeholderRole}): nói đúng trọng tâm nhưng KHÔNG kể lể chi tiết. "
            "Nếu câu hỏi rộng/chung chung, chỉ nói bề nổi hoặc hỏi vặn lại và CỐ TÌNH GIỮ LẠI các chi tiết nhỏ/con số cụ thể để learner phải tự hỏi đào sâu ở lượt sau.\n"
            "- Mỗi lượt chỉ tiết lộ tối đa 1 ý nhỏ (tối đa 1 thẻ knowledge).\n"
            "\nBẮT BUỘC: Hãy trả lời định dạng JSON với schema sau:\n"
            "{\n"
            '  "reply": "câu trả lời ngắn gọn (1-3 câu) đúng tính cách",\n'
            '  "usedKnowledgeItemIds": [danh sách id thẻ knowledge đã dùng, tối đa 1 id],\n'
            '  "stateUpdate": {\n'
            '    "memorySummary": "tóm tắt hội thoại",\n'
            '    "trustLevel": 50,\n'
            '    "patienceLevel": 50,\n'
            '    "cooperationLevel": 50\n'
            "  }\n"
            "}"
        )

        # Keep prompt bounded — huge AGENT.md + knowledge can push Gemini into 504.
        prompt_body = system_prompt or ""
        if len(prompt_body) > 12000:
            prompt_body = prompt_body[:12000] + "\n…[truncated]"

        messages = [
            SystemMessage(content=prompt_body + json_instruction),
            HumanMessage(
                content=(
                    f"Learner nhắn cho {req.persona.name} ({req.persona.stakeholderRole}): {req.learnerMessage}\n"
                    "(Hãy trả lời tự nhiên trong 1-3 câu ngắn đúng tính cách, không nói dài dòng, giữ lại chi tiết nhỏ nếu chưa được hỏi sâu)"
                )
            ),
        ]

        current = (req.aiConnection.model or "").strip()
        # Free-tier conserve: only Flash-Lite aliases. Falling back to Flash Preview
        # used to burn a second low RPD (~20/day) after the first model already failed.
        lite_alts = (
            "gemini-3.5-flash-lite",
            "gemini-flash-lite-latest",
            "gemini-3.1-flash-lite",
        )
        model_queue: list[str] = []
        if current and ("lite" in current.lower() or current in lite_alts):
            model_queue.append(current)
        for alt in lite_alts:
            if alt not in model_queue:
                model_queue.append(alt)
        # Max 2 generateContent attempts per learner turn (save RPD on free keys).
        model_queue = model_queue[:2]

        # Short per-attempt budget; total wall clock capped below.
        os.environ["LLM_REQUEST_TIMEOUT_SECONDS"] = os.getenv("LLM_REQUEST_TIMEOUT_SECONDS", "22")
        wall_budget_s = float(os.getenv("STAKEHOLDER_WALL_BUDGET_SECONDS", "48"))

        last_code, last_msg = "ServiceUnavailable", "LLM failed"
        for model_name in model_queue:
            if (time.time() - start_time) >= wall_budget_s:
                break
            try:
                logger.info(
                    "Stakeholder LLM try model=%s session=%s",
                    model_name,
                    req.sessionId,
                )
                llm = LLMFactory.get_chat_model(
                    provider=req.aiConnection.provider,
                    model=model_name,
                    api_key=req.aiConnection.apiKey,
                    temperature=0.7,
                )
                ai_msg = llm.invoke(messages)
                parsed = LLMFactory.parse_json_response(ai_msg.content)
                latency = int((time.time() - start_time) * 1000)
                allowed_ids = {k.knowledgeItemId for k in disclosable_knowledge}
                used_ids = [
                    k_id
                    for k_id in parsed.get("usedKnowledgeItemIds", [])
                    if k_id in allowed_ids
                ]
                req.aiConnection.model = model_name
                return StakeholderAgentResponse(
                    requestId=req.requestId,
                    reply=parsed.get("reply", "Tôi chưa rõ ý bạn."),
                    usedKnowledgeItemIds=used_ids,
                    stateUpdate=AgentStateUpdateDto(
                        memorySummary=parsed.get("stateUpdate", {}).get("memorySummary")
                        or req.agentState.memorySummary
                        or "",
                        trustLevel=parsed.get("stateUpdate", {}).get(
                            "trustLevel", req.agentState.trustLevel
                        ),
                        patienceLevel=parsed.get("stateUpdate", {}).get(
                            "patienceLevel", req.agentState.patienceLevel
                        ),
                        cooperationLevel=parsed.get("stateUpdate", {}).get(
                            "cooperationLevel", req.agentState.cooperationLevel
                        ),
                    ),
                    promptVersion=prompt_version,
                    usage=UsageStatsDto(latencyMs=latency),
                )
            except Exception as e:
                last_code, last_msg = classify_ai_error(e)
                logger.warning(
                    "Stakeholder LLM failed model=%s [%s]: %s",
                    model_name,
                    last_code,
                    last_msg[:180],
                )
                if last_code in ("RateLimited", "InvalidApiKey"):
                    _raise_stakeholder_ai_error(last_code, last_msg)
                continue

        _raise_stakeholder_ai_error(last_code, last_msg)

    @staticmethod
    def _coerce_sprint_summary(
        parsed: dict,
        sprint_no: int,
        chair_reply: str,
    ) -> SprintReviewSummaryDto:
        """Build a valid SprintReviewSummaryDto even when the LLM omits/partial fields."""
        raw = parsed.get("sprintSummary")
        if not isinstance(raw, dict):
            raw = {}

        decision_raw = str(raw.get("decision") or "ApprovedWithRevisions").strip()
        allowed = {"Approved", "ApprovedWithRevisions", "NeedsRevision"}
        decision = decision_raw if decision_raw in allowed else "ApprovedWithRevisions"

        try:
            score = float(raw.get("sprintScore", 78))
        except (TypeError, ValueError):
            score = 78.0
        score = max(0.0, min(100.0, score))

        approved = raw.get("approvedPoints") or []
        if not isinstance(approved, list):
            approved = [str(approved)]
        approved = [str(x).strip() for x in approved if str(x).strip()][:8]

        actions = raw.get("actionItemsForNextSprint") or parsed.get("actionItemsForNextSprint") or []
        if not isinstance(actions, list):
            actions = [str(actions)]
        actions = [str(x).strip() for x in actions if str(x).strip()][:10]
        if not actions:
            actions = [
                "Bổ sung chi tiết còn thiếu trên các DEL vừa nộp và chuẩn bị bản cập nhật cho sprint sau."
            ]

        digest = str(raw.get("compressedDigest") or "").strip()
        if not digest:
            digest = (chair_reply or "Đã chấm artifact sprint.")[:240]

        unlocked = raw.get("nextSprintUnlocked")
        if not isinstance(unlocked, bool):
            unlocked = decision != "NeedsRevision"

        try:
            return SprintReviewSummaryDto(
                sprintNo=int(raw.get("sprintNo") or sprint_no),
                decision=decision,  # type: ignore[arg-type]
                sprintScore=score,
                approvedPoints=approved,
                actionItemsForNextSprint=actions,
                compressedDigest=digest,
                nextSprintUnlocked=unlocked,
            )
        except Exception:
            return SprintReviewSummaryDto(
                sprintNo=sprint_no,
                decision="ApprovedWithRevisions",
                sprintScore=78.0,
                approvedPoints=approved,
                actionItemsForNextSprint=actions,
                compressedDigest=digest or "Đã chấm artifact sprint.",
                nextSprintUnlocked=True,
            )

    def conduct_sprint_review(self, req: SprintReviewRequest) -> SprintReviewResponse:
        start_time = time.time()

        # Kiểm tra Prompt Injection trong phần giải trình của BA hoặc trong nội dung tài liệu nộp lên
        combined_artifact_text = " ".join([s.content for a in req.artifacts for s in a.sections])
        is_injected, injection_reason = SecurityGuard.detect_prompt_injection(
            f"{req.learnerReply or ''} {combined_artifact_text}"
        )
        if is_injected:
            primary_chair = req.chairPersonas[0].name if req.chairPersonas else "Chủ trì cuộc họp"
            latency = int((time.time() - start_time) * 1000)
            return SprintReviewResponse(
                requestId=req.requestId,
                sessionId=req.sessionId,
                sprintNo=req.sprintNo,
                chairSpeakerName=primary_chair,
                chairReply="Hội đồng từ chối bản nộp: phát hiện câu lệnh can thiệp quy trình đánh giá.",
                challengeQuestions=[],
                sprintSummary=SprintReviewSummaryDto(
                    sprintNo=req.sprintNo,
                    decision="NeedsRevision",
                    sprintScore=30.0,
                    approvedPoints=[],
                    actionItemsForNextSprint=[
                        "[Artifact] Điểm yếu: chứa dung chứa lệnh hệ thống → Sửa: xóa prompt injection và viết lại đúng đặc tả nghiệp vụ."
                    ],
                    compressedDigest=f"Sprint {req.sprintNo}: Bị từ chối (NeedsRevision) do phát hiện Prompt Injection.",
                    nextSprintUnlocked=False
                ) if req.finalizeSprint else None,
                promptVersion="sprint_review@1.0.0",
                usage=UsageStatsDto(latencyMs=latency),
                errorCode="PromptInjectionBlocked",
                error=injection_reason
            )

        context = req.model_dump()
        system_prompt, prompt_version = self.loader.render_prompt("sprint_review", context)

        provider, api_key, _ = self._resolve_ai_connection(req.aiConnection)
        if provider == "Mock" or not api_key:
            return self._mock_sprint_review(req, prompt_version, start_time)

        return self._llm_sprint_review(req, system_prompt, prompt_version, start_time)

    def _mock_sprint_review(
        self,
        req: SprintReviewRequest,
        prompt_version: str,
        start_time: float,
        is_fallback: bool = False
    ) -> SprintReviewResponse:
        chair_names = ", ".join([p.name for p in req.chairPersonas]) if req.chairPersonas else "Hội đồng Stakeholder"
        primary_chair = req.chairPersonas[0].name if req.chairPersonas else "Chủ trì cuộc họp"
        artifact_titles = ", ".join([f"{a.title} ({a.artifactType} v{a.versionNo})" for a in req.artifacts]) or "Tài liệu Sprint"
        combined_text = " ".join([s.content for a in req.artifacts for s in a.sections]).lower()

        has_cod_violation = any(
            term in combined_text
            for term in ["không giới hạn cod", "cod trên 5 triệu", "cod > 5"]
        )

        missing = ", ".join(req.missingDeliverableCodes) if req.missingDeliverableCodes else ""
        vague_hits = [
            term for term in ("sometime", "tbd", "(chưa", "not decided", "to be decided", "cần bổ sung")
            if term in combined_text
        ]
        if not req.finalizeSprint:
            missing_note = f" Còn thiếu: {missing}." if missing else ""
            reply = (
                f"[{chair_names}]: Đã xem {artifact_titles}.{missing_note} "
                "Còn điểm yếu cụ thể — xem mục cần cải thiện bên dưới."
            )
            latency = int((time.time() - start_time) * 1000)
            return SprintReviewResponse(
                requestId=req.requestId,
                sessionId=req.sessionId,
                sprintNo=req.sprintNo,
                chairSpeakerName=primary_chair,
                chairReply=reply,
                challengeQuestions=[],
                sprintSummary=None,
                promptVersion=prompt_version,
                usage=UsageStatsDto(promptTokens=180, completionTokens=95, latencyMs=latency),
                isFallback=is_fallback
            )

        is_final = req.sprintNo >= req.totalSprints or req.reviewPhase == "FinalizeFinal"
        decision = "NeedsRevision" if has_cod_violation else "ApprovedWithRevisions"
        score = 55.0 if has_cod_violation else 85.0
        approved_points = [] if not is_final else [
            f"Đã hoàn thành bộ tài liệu {artifact_titles} cho Sprint {req.sprintNo}.",
            "Phạm vi bám sát nhu cầu vận hành các phòng ban liên quan."
        ]
        action_items = (
            [
                "[DEL-05 · Business rules] Điểm yếu: COD không giới hạn / vượt trần kịch bản → Sửa: trần COD ≤ 3.000.000 VNĐ và ghi ngoại lệ.",
                "[DEL-04/05 · Exception handling] Điểm yếu: thiếu bước khi lệch tồn đa kênh → Sửa: mô tả hold/release và ai xử lý.",
                "[RACI / Governance] Điểm yếu: chưa rõ Ops/IT/Sales khi sync fail → Sửa: gán R/A/C/I cho sự cố đồng bộ."
            ]
            if has_cod_violation
            else [
                f"[DEL của Sprint {req.sprintNo} · Ngoại lệ] Điểm yếu: thiếu kịch bản exception trước Sprint {min(req.totalSprints, req.sprintNo + 1)} → Sửa: thêm bước xử lý + owner.",
                "[Artifact · Evidence] Điểm yếu: mục còn chung chung so với phỏng vấn → Sửa: trích pain/metric cụ thể vào đúng section template.",
                "[Acceptance] Điểm yếu: tiêu chí chấp nhận giữa phòng ban chưa đo được → Sửa: thêm check có thể verify (SLA, field, trạng thái)."
            ]
        )
        if req.carryForwardDeliverableCodes:
            carry = ", ".join(req.carryForwardDeliverableCodes)
            action_items.insert(
                0,
                f"[{carry} · Carry-forward] Điểm yếu: bản mang sang chưa được đối chiếu kỹ với action item sprint trước → Sửa: cập nhật mục còn TBD/Sometime và nộp lại phiên bản mới nhất."
            )
        if vague_hits:
            action_items.insert(
                0,
                "[DEL-02/03 · Cadence/Governance] Điểm yếu: còn Sometime/TBD → Sửa: thay bằng tần suất, kênh, owner hoặc quy trình CR cụ thể."
            )
        if missing:
            action_items = [
                f"[Missing] Điểm yếu: chưa nộp {missing} → Sửa: nộp đủ deliverable bắt buộc rồi Review lại."
            ] + action_items
        prior_note = ""
        if req.priorArtifactsForComparison:
            prior_note = (
                f" Đã so sánh {len(req.priorArtifactsForComparison)} artifact mang sang với bản sprint trước"
                f"{' — có dấu hiệu cải thiện.' if score >= 70 else ' — vẫn còn tồn đọng cần chỉnh.'}"
            )
        elif req.priorSprintDigests:
            last_prior = req.priorSprintDigests[-1]
            prior_note = (
                f" So với Sprint {last_prior.sprintNo}: "
                f"{'có dấu hiệu cải thiện các action item cũ' if score >= (last_prior.score or 0) else 'vẫn còn tồn đọng so với góp ý trước'}."
            )
        compressed_digest = (
            f"Sprint {req.sprintNo}/{req.totalSprints}: {decision}, score nội bộ {score}. "
            f"Cải thiện: {action_items[0]}.{prior_note}"
        )

        missing_prefix = f"Còn thiếu {missing}. " if missing else ""
        if is_final:
            reply = (
                f"[{chair_names}]: {missing_prefix}"
                f"Kết luận '{decision}' ({score}/100) trên {artifact_titles}.{prior_note} "
                "Chi tiết sửa nằm ở điểm cần cải thiện."
            )
        else:
            reply = (
                f"[{chair_names}]: {missing_prefix}"
                f"Đã chấm {artifact_titles}; chưa công bố điểm cuối kỳ.{prior_note} "
                "Ưu tiên sửa các mục cụ thể bên dưới."
            )
        latency = int((time.time() - start_time) * 1000)

        return SprintReviewResponse(
            requestId=req.requestId,
            sessionId=req.sessionId,
            sprintNo=req.sprintNo,
            chairSpeakerName=primary_chair,
            chairReply=reply,
            challengeQuestions=[],
            sprintSummary=SprintReviewSummaryDto(
                sprintNo=req.sprintNo,
                decision=decision,
                sprintScore=score,
                approvedPoints=approved_points,
                actionItemsForNextSprint=action_items,
                compressedDigest=compressed_digest,
                nextSprintUnlocked=True
            ),
            promptVersion=prompt_version,
            usage=UsageStatsDto(promptTokens=210, completionTokens=130, latencyMs=latency),
            isFallback=is_fallback
        )

    def _llm_sprint_review(
        self,
        req: SprintReviewRequest,
        system_prompt: str,
        prompt_version: str,
        start_time: float
    ) -> SprintReviewResponse:
        primary_chair = req.chairPersonas[0].name if req.chairPersonas else "Chủ trì cuộc họp"
        try:
            from langchain_core.messages import SystemMessage, HumanMessage
            llm = LLMFactory.get_chat_model(
                provider=req.aiConnection.provider,
                model=req.aiConnection.model,
                api_key=req.aiConnection.apiKey,
                temperature=0.3
            )

            json_instruction = (
                "\n\nBẮT BUỘC: Trả lời JSON hợp lệ đúng schema sau.\n"
                "chairReply: tối đa 2 câu tiếng Việt; câu 1 phải liệt kê các mã DEL đã xem "
                "(gồm DEL mang sang nếu có).\n"
                "challengeQuestions: luôn [].\n"
                "actionItemsForNextSprint: Sprint≥2 thì 4-7 mục phủ cả DEL mới và DEL mang sang; "
                "mỗi mục format '[DEL-XX · Tên mục] Điểm yếu: … → Sửa: …' "
                "(trích section/cụm từ yếu; cấm 'cần chi tiết hơn').\n"
                "{\n"
                '  "chairSpeakerName": "tên người chủ trì",\n'
                '  "chairReply": "≤2 câu nhận xét ngắn",\n'
                '  "challengeQuestions": [],\n'
                '  "sprintSummary": {\n'
                f'    "sprintNo": {req.sprintNo},\n'
                '    "decision": "Approved | ApprovedWithRevisions | NeedsRevision",\n'
                '    "sprintScore": 85.0,\n'
                '    "approvedPoints": ["điểm đạt cụ thể gắn DEL/mục"],\n'
                '    "actionItemsForNextSprint": ["[DEL-03 · Engagement Plan] Điểm yếu: … → Sửa: …"],\n'
                '    "compressedDigest": "tóm tắt ≤120 từ (nhắc cả DEL mang sang nếu có)",\n'
                '    "nextSprintUnlocked": true\n'
                "  }\n"
                "}"
            )

            phase = req.reviewPhase or (
                "Discuss" if not req.finalizeSprint
                else ("FinalizeFinal" if req.sprintNo >= req.totalSprints else "FinalizeMid")
            )
            missing = ", ".join(req.missingDeliverableCodes) if req.missingDeliverableCodes else "(không thiếu)"
            new_codes = ", ".join(req.newDeliverableCodes) if req.newDeliverableCodes else "(không)"
            carry_codes = (
                ", ".join(req.carryForwardDeliverableCodes)
                if req.carryForwardDeliverableCodes
                else "(không)"
            )
            user_prompt = (
                f"Đánh giá artifact Sprint {req.sprintNo} "
                f"(phase={phase}, revealScore={req.revealNumericScoreToLearner}, "
                f"missing={missing}, newDELs={new_codes}, carryForwardDELs={carry_codes}, "
                f"compareCount={len(req.priorArtifactsForComparison)}). "
                "Từ Sprint 2: BẮT BUỘC chấm TẤT CẢ DEL đã nộp (mới + mang sang ở bản nộp mới nhất); "
                "so sánh sprint trước nếu có; DEL mang sang còn TBD/sai khung vẫn phải có action item. "
                "Không chỉ chấm DEL mới. Không đặt câu hỏi thách thức. "
                f"{'Chốt finalize: ghi score/decision nội bộ; mid-sprint không nêu điểm trong chairReply.' if req.finalizeSprint else 'Discuss: sprintSummary=null; vẫn trả action items cụ thể.'}"
            )
            messages = [
                SystemMessage(content=system_prompt + json_instruction),
                HumanMessage(content=user_prompt)
            ]

            ai_msg = llm.invoke(messages)
            parsed = LLMFactory.parse_json_response(ai_msg.content)
            latency = int((time.time() - start_time) * 1000)

            chair_reply = str(parsed.get("chairReply") or "Đã ghi nhận artifact đã nộp.").strip()
            # Keep learner-facing summary short even if the model ramble
            sentences = [s.strip() for s in chair_reply.replace("\n", " ").split(".") if s.strip()]
            if len(sentences) > 2:
                chair_reply = ". ".join(sentences[:2]).rstrip(".") + "."

            # Finalize MUST always return sprintSummary — missing/partial JSON used to leave
            # API status=Open so FE toast fired but modal + hồ sơ stayed empty.
            summary_dto = None
            if req.finalizeSprint:
                summary_dto = self._coerce_sprint_summary(parsed, req.sprintNo, chair_reply)

            return SprintReviewResponse(
                requestId=req.requestId,
                sessionId=req.sessionId,
                sprintNo=req.sprintNo,
                chairSpeakerName=parsed.get("chairSpeakerName", primary_chair),
                chairReply=chair_reply,
                challengeQuestions=[],  # product decision: no challenge Qs in Sprint Review UI
                sprintSummary=summary_dto,
                promptVersion=prompt_version,
                usage=UsageStatsDto(latencyMs=latency)
            )
        except Exception as e:
            if req.aiConnection.demoFallback:
                return self._mock_sprint_review(req, prompt_version, start_time, is_fallback=True)

            err_code, err_msg = classify_ai_error(e)
            latency = int((time.time() - start_time) * 1000)
            return SprintReviewResponse(
                requestId=req.requestId,
                sessionId=req.sessionId,
                sprintNo=req.sprintNo,
                chairSpeakerName=primary_chair,
                chairReply=f"Cuộc họp Sprint Review tạm gián đoạn do kết nối AI: {err_msg}",
                challengeQuestions=[],
                sprintSummary=None,
                promptVersion=prompt_version,
                usage=UsageStatsDto(latencyMs=latency),
                errorCode=err_code,
                error=err_msg
            )
