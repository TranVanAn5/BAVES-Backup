import json
import re
from typing import Any, List
from fastapi import HTTPException

class _FaultSimulatedChatModel:
    """Mô hình giả lập lỗi phục vụ kiểm thử chịu lỗi (Failure & Resilience Testing - Sprint 4)."""

    def __init__(self, api_key: str):
        self.api_key = api_key
        self.call_count = 0

    def invoke(self, messages: List[Any]) -> Any:
        self.call_count += 1
        key = self.api_key.lower()
        if "invalid-key" in key or "expired-key" in key:
            raise RuntimeError("401 Unauthorized: invalid_api_key provided (sk-secret1234567890)")
        if "rate-limit" in key or "quota-exceeded" in key:
            raise RuntimeError("429 Too Many Requests: insufficient_quota / rate_limit_exceeded")
        if "timeout" in key:
            raise TimeoutError("Request timed out after 45s waiting for LLM provider")
        if "malformed-unrecoverable" in key:
            class _BadMsg:
                content = "Đây không phải là JSON hợp lệ và không có dấu ngoặc nhọn"
            return _BadMsg()
        if "malformed-recoverable" in key:
            class _RecoverableMsg:
                content = 'Dưới đây là kết quả:\n```json\n{"reply": "Đã tự động sửa lỗi JSON thành công.", "usedKnowledgeItemIds": [], "stateUpdate": {"memorySummary": "Đã phục hồi JSON.", "trustLevel": 55, "patienceLevel": 50, "cooperationLevel": 55,},}\n```\nCảm ơn!'
            return _RecoverableMsg()
        raise RuntimeError("503 Service Unavailable: upstream LLM failure")

class LLMFactory:
    """Factory để khởi tạo LangChain Chat Model tùy thuộc provider (OpenAI / Gemini) và xử lý JSON an toàn."""

    @staticmethod
    def get_chat_model(provider: str, model: str | None, api_key: str | None, temperature: float = 0.2):
        if api_key and (api_key.lower().startswith("sk-test-") or api_key.lower().startswith("sk-mock-")):
            return _FaultSimulatedChatModel(api_key)

        import os

        # Keep under BAVES.Api AiRuntime HttpClient timeout (default 90s).
        # Gemini free tier + large stakeholder prompts often need >25s; 504 if too short.
        request_timeout_s = float(os.getenv("LLM_REQUEST_TIMEOUT_SECONDS", "55"))
        max_retries = int(os.getenv("LLM_MAX_RETRIES", "0"))

        if provider == "OpenAI":
            from langchain_openai import ChatOpenAI
            key = api_key or os.getenv("OPENAI_API_KEY")
            return ChatOpenAI(
                model=model or "gpt-4o-mini",
                api_key=key,
                temperature=temperature,
                timeout=request_timeout_s,
                max_retries=max_retries,
            )
        elif provider == "Gemini":
            from langchain_google_genai import ChatGoogleGenerativeAI
            key = api_key or os.getenv("GEMINI_API_KEY")
            # Prefer Flash-Lite: free tier ~500 RPD vs ~20 RPD on many non-lite Flash ids.
            default_gemini = os.getenv("DEFAULT_AI_MODEL", "gemini-3.5-flash-lite")
            target_model = model or default_gemini
            if target_model in (
                "gemini-1.5-flash",
                "gemini-1.5-pro",
                "gemini-2.0-flash",
                "gemini-2.5-flash",
                "gemini-2.5-flash-lite",
                "gemini-flash-latest",
                "gemini-3-flash-preview",
                "gemini-3.5-flash",
                "gemini-3.8-flash",
            ):
                target_model = default_gemini
            return ChatGoogleGenerativeAI(
                model=target_model,
                google_api_key=key,
                temperature=temperature,
                timeout=request_timeout_s,
                max_retries=max_retries,
            )
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported AI provider: {provider}")

    @staticmethod
    def normalize_content(res_text: Any) -> str:
        """Gemini 3.x / langchain_google_genai may return content as list of blocks, not a plain string."""
        if res_text is None:
            return ""
        if isinstance(res_text, str):
            return res_text
        if isinstance(res_text, list):
            parts: list[str] = []
            for block in res_text:
                if isinstance(block, str):
                    parts.append(block)
                elif isinstance(block, dict):
                    text = block.get("text")
                    if text:
                        parts.append(str(text))
                    elif block.get("type") == "text" and block.get("text"):
                        parts.append(str(block["text"]))
                else:
                    text = getattr(block, "text", None)
                    if text:
                        parts.append(str(text))
            return "\n".join(parts)
        return str(res_text)

    @staticmethod
    def parse_json_response(res_text: Any) -> dict[str, Any]:
        """
        Trích xuất và tự động sửa lỗi (Auto-Repair) các lỗi cú pháp JSON phổ biến từ LLM:
        - Loại bỏ markdown fences (```json ... ```)
        - Trích xuất khối {...} nếu LLM viết thêm lời dẫn ở đầu/cuối
        - Xóa dấu phẩy thừa (trailing commas) trước } hoặc ]
        """
        res_text = LLMFactory.normalize_content(res_text)
        if not res_text or not res_text.strip():
            raise ValueError("InvalidOutput: Empty JSON response from LLM")

        text = res_text.strip()
        if text.startswith("```json"):
            text = text[7:]
        elif text.startswith("```"):
            text = text[3:]
        if text.endswith("```"):
            text = text[:-3]
        text = text.strip()

        try:
            return json.loads(text)
        except json.JSONDecodeError:
            pass

        # Bước Auto-Repair 1: Tìm cặp ngoặc nhọn ngoài cùng {...}
        start_idx = text.find("{")
        end_idx = text.rfind("}")
        if start_idx != -1 and end_idx != -1 and end_idx > start_idx:
            candidate = text[start_idx : end_idx + 1]
            # Bước Auto-Repair 2: Loại bỏ trailing commas trước } hoặc ]
            candidate_fixed = re.sub(r",\s*([}\]])", r"\1", candidate)
            try:
                return json.loads(candidate_fixed)
            except json.JSONDecodeError as err:
                raise ValueError(f"InvalidOutput: JSONDecodeError after auto-repair - {str(err)}") from err

        raise ValueError("InvalidOutput: Malformed output does not contain a JSON object")
