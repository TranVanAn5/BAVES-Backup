import logging
from app.core.llm_factory import LLMFactory

logger = logging.getLogger(__name__)

# Free-tier friendly only. Non-lite Flash often has ~5 RPM / ~20 RPD — one validate
# cascade or a few chat turns can exhaust a learner key for the whole day.
_GEMINI_LITE_FALLBACKS = (
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.1-flash-lite",
)


class ConnectionService:
    """Service kiểm tra và xác thực kết nối AI Provider."""

    @staticmethod
    def validate_connection(payload: dict) -> dict:
        provider = payload.get("provider", "OpenAI")
        model = payload.get("model")
        api_key = (payload.get("apiKey") or "").strip()

        if not api_key:
            return {
                "valid": False,
                "provider": provider,
                "model": model,
                "message": "API Key không được để trống."
            }

        if provider == "Mock":
            return {
                "valid": True,
                "provider": provider,
                "model": model,
                "message": "Chế độ Mock Provider sẵn sàng."
            }

        if api_key.lower().startswith("sk-test-") or api_key.lower().startswith("sk-mock-"):
            key_lower = api_key.lower()
            if "invalid" in key_lower or "expired" in key_lower:
                return {
                    "valid": False,
                    "provider": provider,
                    "model": model,
                    "message": "Khóa kiểm thử không hợp lệ hoặc đã hết hạn."
                }
            return {
                "valid": True,
                "provider": provider,
                "model": model,
                "message": f"Kết nối thử nghiệm thành công ({provider})."
            }

        try:
            from langchain_core.messages import HumanMessage
            import urllib.request
            import json as _json

            candidates: list[str] = []
            if provider == "Gemini":
                requested = (model or "").strip()
                # Remap low-quota / flaky models to lite before probing.
                low_quota = {
                    "gemini-3-flash-preview",
                    "gemini-3.5-flash",
                    "gemini-3.8-flash",
                    "gemini-flash-latest",
                    "gemini-2.5-flash",
                    "gemini-2.0-flash",
                }
                if requested and requested not in low_quota:
                    candidates.append(requested)
                for alias in _GEMINI_LITE_FALLBACKS:
                    if alias not in candidates:
                        candidates.append(alias)

                # Prefer ListModels (does not burn generateContent RPD) to pick a live lite id.
                try:
                    req = urllib.request.Request(
                        "https://generativelanguage.googleapis.com/v1beta/models",
                        headers={"x-goog-api-key": api_key},
                        method="GET",
                    )
                    with urllib.request.urlopen(req, timeout=20) as resp:
                        payload_models = _json.loads(resp.read().decode("utf-8"))
                    live_lite: list[str] = []
                    for item in payload_models.get("models") or []:
                        methods = item.get("supportedGenerationMethods") or []
                        name = (item.get("name") or "").replace("models/", "")
                        if (
                            name
                            and "generateContent" in methods
                            and "lite" in name.lower()
                            and "tts" not in name
                            and "image" not in name
                        ):
                            live_lite.append(name)
                    # Put discovered lite models first (still max 2 generateContent pings below).
                    for name in live_lite:
                        if name not in candidates:
                            candidates.insert(0, name)
                except Exception as list_err:
                    logger.info("Could not list Gemini models for key: %s", str(list_err)[:160])

                # Hard cap: at most 2 generateContent pings — validate used to burn 5–10 RPD.
                candidates = candidates[:2]
            else:
                candidates.append(model or "gpt-4o-mini")

            last_error = ""
            for candidate in candidates:
                try:
                    llm = LLMFactory.get_chat_model(
                        provider=provider,
                        model=candidate,
                        api_key=api_key,
                        temperature=0.1,
                    )
                    llm.invoke([HumanMessage(content="ping")])
                    note = ""
                    if model and candidate != model:
                        note = (
                            f" Model '{model}' không tối ưu cho free tier — "
                            f"đã chọn '{candidate}' (Flash Lite, hạn mức ngày cao hơn)."
                        )
                    return {
                        "valid": True,
                        "provider": provider,
                        "model": candidate,
                        "message": f"Kết nối tới {provider} ({candidate}) thành công!{note}",
                    }
                except Exception as inner:
                    last_error = str(inner)
                    logger.info("Validate try model=%s failed: %s", candidate, last_error[:180])
                    continue

            err_str = last_error
            logger.warning(f"Connection validation failed for {provider}: {err_str}")

            lower = err_str.lower()
            if (
                "401" in err_str
                or "403" in err_str
                or "api_key_invalid" in lower
                or "invalid api key" in lower
                or "permission_denied" in lower
                or "unauthorized" in lower
            ):
                msg = (
                    f"API Key {provider} bị từ chối (401/403). "
                    "Kiểm tra lại key từ Google AI Studio (https://aistudio.google.com/app/apikey) — "
                    "hỗ trợ cả key 'AIza...' và 'AQ.'. "
                    "Nếu key từ Google Cloud Console, bật Generative Language API cho đúng project."
                )
            elif "404" in err_str or "not found" in lower or "no longer available" in lower:
                target_model = model or (candidates[0] if candidates else "gemini-3.5-flash-lite")
                msg = (
                    f"Model '{target_model}' không dùng được với key này (404). "
                    "Chọn Gemini 3.5 Flash Lite trong Cài đặt."
                )
            elif "400" in err_str or "API_KEY_INVALID" in err_str or "invalid_api_key" in lower:
                msg = f"API Key của {provider} không hợp lệ. Vui lòng kiểm tra lại key đã sao chép."
            elif (
                "429" in err_str
                or "RESOURCE_EXHAUSTED" in err_str
                or "quota" in lower
                or "rate_limit" in lower
            ):
                msg = f"API Key đã vượt quá hạn mức sử dụng (Quota / Rate Limit) của {provider}."
            elif (
                "503" in err_str
                or "unavailable" in lower
                or "high demand" in lower
            ):
                msg = (
                    f"Máy chủ {provider} đang quá tải (503). "
                    "Thử lại sau vài giây, hoặc chọn Gemini 3.5 Flash Lite."
                )
            elif "timeout" in lower or "timed out" in lower:
                msg = f"Kết nối tới máy chủ {provider} bị quá thời gian (Timeout). Vui lòng thử lại."
            else:
                msg = f"Lỗi kết nối {provider}: {err_str[:200]}"

            return {
                "valid": False,
                "provider": provider,
                "model": model,
                "message": msg,
            }

        except Exception as e:
            err_str = str(e)
            logger.warning(f"Connection validation failed for {provider}: {err_str}")
            return {
                "valid": False,
                "provider": provider,
                "model": model,
                "message": f"Lỗi kết nối {provider}: {err_str[:200]}",
            }
