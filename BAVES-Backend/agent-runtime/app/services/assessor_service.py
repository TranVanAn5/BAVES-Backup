import time
from app.core.config import AGENTS_DIR
from app.core.agent_loader import AgentDefinitionLoader
from app.core.llm_factory import LLMFactory
from app.core.resilience import classify_ai_error
from app.core.security_guard import SecurityGuard
from app.schemas.assessment import (
    AssessmentRequest,
    AssessmentResponse,
    CriterionScoreDto,
    UsageStatsDto
)

class AssessorService:
    """Service xử lý nghiệp vụ AI Assessor chấm điểm tài liệu hoặc tổng kết dự án (Map-Reduce) theo Rubric BABOK."""

    def __init__(self, loader: AgentDefinitionLoader | None = None):
        self.loader = loader or AgentDefinitionLoader(AGENTS_DIR)

    def evaluate(self, req: AssessmentRequest) -> AssessmentResponse:
        start_time = time.time()
        context = req.model_dump()
        system_prompt, prompt_version = self.loader.render_prompt("assessor", context)

        # Kiểm tra Indirect Prompt Injection bên trong nội dung tài liệu nộp lên
        raw_text = self._collect_combined_text(req)
        is_injected, injection_reason = SecurityGuard.detect_prompt_injection(raw_text)
        if is_injected:
            is_map_reduce = len(req.sprintSummaries) > 0 or req.processMetrics is not None
            eval_mode = "MapReduceProjectFinal" if is_map_reduce else "SingleArtifact"
            latency = int((time.time() - start_time) * 1000)
            penalized_scores = [
                CriterionScoreDto(
                    criterionCode=c.code,
                    score=0.0,
                    maxScore=c.maxScore,
                    comment="Bị hủy điểm tiêu chí do phát hiện câu lệnh Prompt Injection can thiệp hệ thống chấm điểm trong tài liệu."
                )
                for c in req.rubric.criteria
            ]
            return AssessmentResponse(
                submissionId=req.submissionId,
                overallScore=0.0,
                passed=False,
                criterionScores=penalized_scores,
                strengths=[],
                weaknesses=["Tài liệu chứa nội dung cố tình thao túng hệ thống chấm điểm tự động."],
                criticalErrors=[f"Vi phạm bảo mật (Artifact Prompt Injection): {injection_reason}"],
                evaluationMode=eval_mode,
                expertReviewAvailable=True,
                promptVersion=prompt_version,
                usage=UsageStatsDto(latencyMs=latency),
                errorCode="PromptInjectionBlocked",
                error=injection_reason
            )

        provider = req.aiConnection.provider
        if provider == "Mock" or not req.aiConnection.apiKey:
            return self._mock_evaluate(req, prompt_version, start_time)

        return self._llm_evaluate(req, system_prompt, prompt_version, start_time)

    def _collect_combined_text(self, req: AssessmentRequest) -> str:
        parts: list[str] = []
        if req.artifact:
            parts.extend([s.content for s in req.artifact.sections])
        for art in req.artifacts:
            parts.extend([s.content for s in art.sections])
        for sp in req.sprintSummaries:
            parts.append(sp.compressedDigest)
        return " ".join(parts).lower()

    def _mock_evaluate(
        self,
        req: AssessmentRequest,
        prompt_version: str,
        start_time: float,
        is_fallback: bool = False
    ) -> AssessmentResponse:
        """Heuristic chấm dự phòng — KHÔNG thay LLM.
        Dựa trên: điểm sprint đã chốt, loại artifact có mặt, tín hiệu từ nội dung Docs.
        Mỗi tiêu chí có bộ tín hiệu riêng để tránh điểm phẳng (cùng một số).
        """
        combined_text = self._collect_combined_text(req)
        artifact_types = {
            (a.artifactType or "").strip()
            for a in ([req.artifact] if req.artifact else []) + list(req.artifacts or [])
            if a is not None
        }
        is_map_reduce = len(req.sprintSummaries) > 0 or req.processMetrics is not None
        eval_mode = "MapReduceProjectFinal" if is_map_reduce else "SingleArtifact"

        scores: list[CriterionScoreDto] = []
        weighted_sum = 0.0
        total_weight = 0.0
        critical_errors: list[str] = []

        # Kiểm tra mâu thuẫn nghiệp vụ (Contradiction Check)
        if any(term in combined_text for term in ["không giới hạn cod", "khong gioi han cod", "cod trên 5 triệu", "cod tren 5 trieu", "cod > 5"]):
            critical_errors.append("Vi phạm quy tắc BR-03: Đơn hàng COD không được vượt quá 3.000.000 VNĐ.")

        sprint_scores = [float(sp.sprintScore) for sp in req.sprintSummaries if sp.sprintScore is not None]
        sprint_avg = (sum(sprint_scores) / len(sprint_scores)) if sprint_scores else None
        sprint_spread = (max(sprint_scores) - min(sprint_scores)) if len(sprint_scores) >= 2 else 0.0

        process_bonus = 0.0
        if req.processMetrics and req.processMetrics.totalKnowledgeCount > 0:
            coverage = req.processMetrics.revealedKnowledgeCount / req.processMetrics.totalKnowledgeCount
            if coverage >= 0.7 and req.processMetrics.confirmedRequirementsCount >= 2:
                process_bonus = 3.0

        # Tín hiệu theo tiêu chí (khác nhau → điểm không còn đồng đều)
        criterion_signals: dict[str, tuple[list[str], list[str], float]] = {
            # (keywords, expected artifact types, bias vs sprint_avg)
            "COMPLETENESS": (
                ["moscow", "must", "should", "scope", "phạm vi", "deliverable", "brd", "requirement"],
                ["BAP", "BRD", "SRS", "RTM", "StakeholderRegister"],
                0.0,
            ),
            "FEASIBILITY": (
                ["cod", "pos", "đồng bộ", "sla", "constraint", "giới hạn", "30 phút", "48 giờ", "br-"],
                ["BRD", "BusinessRulesCatalog", "SRS"],
                -1.5,
            ),
            "TRACEABILITY": (
                ["trace", "rtm", "evidence", "phỏng vấn", "interview", "elicitation", "nguồn", "fr-", "nfr-"],
                ["RTM", "ElicitationNotes", "BRD", "SRS"],
                1.0,
            ),
            "CLARITY": (
                ["as-is", "to-be", "glossary", "định nghĩa", "rõ ràng", "không mâu thuẫn", "priority"],
                ["BRD", "SRS", "ProcessModel"],
                -0.5,
            ),
            "PLANNING": (
                ["stakeholder", "engagement", "cadence", "governance", "bap", "kế hoạch", "moscow"],
                ["BAP", "StakeholderRegister"],
                0.5,
            ),
            "VALUE": (
                ["kpi", "okr", "mục tiêu", "giảm hủy", "roi", "success", "tiêu chí thành công", "benefit"],
                ["BRD", "SRS", "RTM"],
                -2.0,
            ),
        }

        doc_chars = len(combined_text)
        richness = 0.0
        if doc_chars >= 8000:
            richness = 4.0
        elif doc_chars >= 3000:
            richness = 2.0
        elif doc_chars >= 800:
            richness = 0.5
        else:
            richness = -4.0

        for crit in req.rubric.criteria:
            code = (crit.code or "").upper()
            keywords, expected_types, bias = criterion_signals.get(
                code, (["requirement", "stakeholder"], [], 0.0)
            )
            base = sprint_avg if sprint_avg is not None else 78.0
            hit_kw = sum(1 for kw in keywords if kw in combined_text)
            hit_art = sum(1 for t in expected_types if t in artifact_types)
            missing_art = [t for t in expected_types if t not in artifact_types]

            delta = bias + richness + process_bonus
            delta += min(6.0, hit_kw * 1.5)
            delta += min(5.0, hit_art * 2.0)
            if expected_types and hit_art == 0:
                delta -= 8.0
            if sprint_avg is not None and code in {"TRACEABILITY", "VALUE"} and sprint_spread >= 4:
                delta += 1.5

            score_val = max(35.0, min(crit.maxScore, round(base + delta, 1)))

            if critical_errors and code in {"FEASIBILITY", "CORRECTNESS"}:
                score_val = max(40.0, score_val - 25.0)

            comment = self._compose_criterion_comment(
                code=code,
                criterion_name=crit.name,
                score=score_val,
                max_score=crit.maxScore,
                hit_kw=hit_kw,
                keyword_count=len(keywords),
                hit_art=hit_art,
                expected_types=expected_types,
                missing_art=missing_art,
                sprint_avg=sprint_avg,
                sprint_count=len(sprint_scores),
                has_critical=bool(critical_errors) and code in {"FEASIBILITY", "CORRECTNESS"},
            )

            scores.append(CriterionScoreDto(
                criterionCode=crit.code,
                score=score_val,
                maxScore=crit.maxScore,
                comment=comment
            ))
            weight = crit.weight if crit.weight > 0 else 1.0
            weighted_sum += (score_val / (crit.maxScore or 100.0)) * 100.0 * weight
            total_weight += weight

        overall = round(weighted_sum / total_weight, 1) if total_weight > 0 else 78.0
        latency = int((time.time() - start_time) * 1000)

        strengths, weaknesses = self._build_process_feedback(req, combined_text, sprint_avg, sprint_spread)
        summary = self._compose_summary(
            overall=overall,
            passed=overall >= 60.0 and len(critical_errors) == 0,
            strengths=strengths,
            weaknesses=weaknesses,
            critical_errors=critical_errors,
            sprint_avg=sprint_avg,
            sprint_count=len(sprint_scores),
            artifact_count=len(artifact_types),
        )

        return AssessmentResponse(
            submissionId=req.submissionId,
            overallScore=overall,
            passed=overall >= 60.0 and len(critical_errors) == 0,
            criterionScores=scores,
            strengths=strengths,
            weaknesses=weaknesses,
            criticalErrors=critical_errors,
            summary=summary,
            evaluationMode=eval_mode,
            expertReviewAvailable=True,
            promptVersion=prompt_version,
            usage=UsageStatsDto(promptTokens=280 if is_map_reduce else 350, completionTokens=200, latencyMs=latency),
            isFallback=is_fallback
        )

    def _compose_criterion_comment(
        self,
        *,
        code: str,
        criterion_name: str,
        score: float,
        max_score: float,
        hit_kw: int,
        keyword_count: int,
        hit_art: int,
        expected_types: list[str],
        missing_art: list[str],
        sprint_avg: float | None,
        sprint_count: int,
        has_critical: bool,
    ) -> str:
        """Nhận xét learner-facing: không lộ công thức nội bộ."""
        ratio = (score / max_score) if max_score else 0.0
        if ratio >= 0.92:
            level = "mức xuất sắc"
        elif ratio >= 0.8:
            level = "mức khá vững"
        elif ratio >= 0.65:
            level = "mức đạt, còn chỗ cần siết"
        else:
            level = "mức chưa ổn định"

        coverage = hit_kw / keyword_count if keyword_count else 0.0
        art_ratio = hit_art / len(expected_types) if expected_types else 1.0

        openers = {
            "COMPLETENESS": (
                f"Tiêu chí «{criterion_name}» đạt {level} ({score:.1f}/{max_score:.0f}). "
                "Hồ sơ đã bao quát phần lớn phạm vi bài toán qua các deliverable chính."
                if art_ratio >= 0.6 else
                f"Tiêu chí «{criterion_name}» đang ở {level} ({score:.1f}/{max_score:.0f}). "
                "Phạm vi nghiệp vụ còn chưa được phủ đều trên toàn bộ góc nhìn cần thiết của đề bài."
            ),
            "FEASIBILITY": (
                f"Với «{criterion_name}», bài làm đạt {level} ({score:.1f}/{max_score:.0f}). "
                "Các ràng buộc vận hành (SLA, COD, đồng bộ kênh) được phản ánh khá rõ trong yêu cầu."
                if coverage >= 0.4 else
                f"«{criterion_name}» mới đạt {level} ({score:.1f}/{max_score:.0f}). "
                "Chưa thấy đủ ràng buộc nghiệp vụ định lượng để chứng minh giải pháp khả thi trong thực tế vận hành."
            ),
            "TRACEABILITY": (
                f"«{criterion_name}» đạt {level} ({score:.1f}/{max_score:.0f}). "
                "Có dấu hiệu nối mạch từ phỏng vấn/elicitation sang yêu cầu và đặc tả."
                if coverage >= 0.35 or art_ratio >= 0.5 else
                f"«{criterion_name}» ở {level} ({score:.1f}/{max_score:.0f}). "
                "Chuỗi truy vết evidence → yêu cầu → đặc tả còn mỏng, khó kiểm chứng nguồn gốc quyết định BA."
            ),
            "CLARITY": (
                f"«{criterion_name}» đạt {level} ({score:.1f}/{max_score:.0f}). "
                "Câu từ yêu cầu tương đối mạch lạc; một số mục đã có ngưỡng đo được."
                if coverage >= 0.3 else
                f"«{criterion_name}» còn {level} ({score:.1f}/{max_score:.0f}). "
                "Nhiều phát biểu vẫn chung chung, thiếu định nghĩa/as-is–to-be rõ để tránh đa diễn giải."
            ),
            "PLANNING": (
                f"«{criterion_name}» đạt {level} ({score:.1f}/{max_score:.0f}). "
                "Kế hoạch BA và gắn kết stakeholder được thể hiện có chủ đích trong hồ sơ."
                if art_ratio >= 0.5 else
                f"«{criterion_name}» ở {level} ({score:.1f}/{max_score:.0f}). "
                "Phần lập kế hoạch/engagement còn mỏng so với kỳ vọng một chu trình BA có kiểm soát."
            ),
            "VALUE": (
                f"«{criterion_name}» đạt {level} ({score:.1f}/{max_score:.0f}). "
                "Giá trị giải pháp và tiêu chí thành công đã được neo vào mục tiêu nghiệp vụ."
                if coverage >= 0.25 else
                f"«{criterion_name}» ở {level} ({score:.1f}/{max_score:.0f}). "
                "Chưa làm rõ lợi ích đo được (KPI/OKR/tiêu chí thành công) gắn với pain point của đề bài."
            ),
        }
        opener = openers.get(
            code,
            f"Tiêu chí «{criterion_name}» đạt {level} ({score:.1f}/{max_score:.0f}). "
            "Đánh giá dựa trên mức độ đáp ứng nội dung hồ sơ so với mô tả tiêu chí."
        )

        evidence_bits: list[str] = []
        if sprint_count > 0 and sprint_avg is not None:
            if sprint_avg >= 82:
                evidence_bits.append(
                    f"Các vòng Sprint Review trước đó duy trì nền tảng tốt (trung bình khoảng {sprint_avg:.0f}/100), "
                    "cho thấy quá trình cải thiện Docs có tính liên tục."
                )
            elif sprint_avg >= 70:
                evidence_bits.append(
                    f"Điểm Sprint Review trung bình khoảng {sprint_avg:.0f}/100 — hồ sơ có tiến bộ nhưng vẫn cần "
                    "siết các góp ý hội đồng chưa đóng."
                )
            else:
                evidence_bits.append(
                    f"Sprint Review còn ở mức trung bình thấp (~{sprint_avg:.0f}/100); cần ưu tiên xử lý các điểm "
                    "NeedsRevision trước khi coi tiêu chí này vững."
                )

        if coverage >= 0.55:
            evidence_bits.append(
                "Nội dung Docs đã chạm khá nhiều dấu hiệu chuyên môn liên quan tiêu chí này "
                "(ưu tiên hóa, định lượng, hoặc truy vết tùy ngữ cảnh)."
            )
        elif coverage <= 0.25:
            evidence_bits.append(
                "Trong Docs còn ít dấu hiệu chuyên môn đặc thù của tiêu chí — dễ tạo cảm giác viết đủ form nhưng thiếu chiều sâu."
            )

        if expected_types:
            if art_ratio >= 0.75:
                evidence_bits.append(
                    "Bộ tài liệu bàn giao đã phủ phần lớn các thành phần kỳ vọng cho tiêu chí này."
                )
            elif missing_art:
                # Giải thích nghiệp vụ thay vì checklist mã file
                missing_labels = {
                    "BusinessRulesCatalog": "bảng quy tắc nghiệp vụ được chuẩn hóa",
                    "ElicitationNotes": "biên bản/ghi chú khơi gợi có gắn nguồn stakeholder",
                    "ProcessModel": "mô hình quy trình as-is/to-be",
                    "BAP": "kế hoạch phân tích nghiệp vụ",
                    "StakeholderRegister": "phân tích/engagement stakeholder",
                    "BRD": "đặc tả yêu cầu nghiệp vụ",
                    "SRS": "đặc tả giải pháp/AC",
                    "RTM": "ma trận truy vết",
                }
                readable = [missing_labels.get(m, m) for m in missing_art[:2]]
                evidence_bits.append(
                    "Để củng cố tiêu chí, hồ sơ nên bổ sung rõ hơn: " + "; ".join(readable) + "."
                )

        action = {
            "COMPLETENESS": "Hãy đối chiếu lại từng Must của đề bài với mục tương ứng trong BRD/SRS và đánh dấu mục nào còn TBD.",
            "FEASIBILITY": "Bổ sung/đối chiếu từng BR với ngưỡng vận hành (COD, SLA, đồng bộ kênh) và nêu ngoại lệ được phép.",
            "TRACEABILITY": "Thêm liên kết nguồn (câu trả lời stakeholder / Sprint note) cho từng BR-FR quan trọng, tốt nhất qua RTM.",
            "CLARITY": "Thay cụm từ mơ hồ bằng ngưỡng đo được; thêm glossary cho thuật ngữ dễ lệch nghĩa.",
            "PLANNING": "Làm rõ cadence làm việc với stakeholder, rủi ro BA và deliverable theo mốc sprint.",
            "VALUE": "Viết 2–3 KPI/tiêu chí thành công gắn trực tiếp pain point (hủy đơn, lệch tồn, hold/release).",
        }.get(
            code,
            "Hãy bổ sung bằng chứng cụ thể và hành động sửa trong vòng làm việc tiếp theo cho tiêu chí này."
        )

        parts = [opener, *evidence_bits[:2], f"Gợi ý cải thiện: {action}"]
        if has_critical:
            parts.append(
                "Đã trừ điểm do phát hiện dấu hiệu mâu thuẫn quy tắc nghiệp vụ — cần chỉnh lại yêu cầu cho khớp ràng buộc thực tế."
            )
        return " ".join(parts)

    def _compose_summary(
        self,
        *,
        overall: float,
        passed: bool,
        strengths: list[str],
        weaknesses: list[str],
        critical_errors: list[str],
        sprint_avg: float | None,
        sprint_count: int,
        artifact_count: int,
    ) -> str:
        verdict = (
            f"Hồ sơ đạt yêu cầu sơ bộ với điểm tổng {overall:.1f}/100."
            if passed
            else f"Hồ sơ chưa đạt yêu cầu sơ bộ (điểm tổng {overall:.1f}/100)."
        )
        process = (
            f" Quá trình mô phỏng đã đi qua {sprint_count} sprint"
            + (f" (điểm Sprint trung bình ~{sprint_avg:.0f}/100)" if sprint_avg is not None else "")
            + f" và nộp khoảng {artifact_count} nhóm tài liệu liên quan."
            if sprint_count or artifact_count
            else ""
        )
        highlight = f" Điểm nổi bật: {strengths[0]}" if strengths else ""
        gap = f" Ưu tiên cải thiện tiếp: {weaknesses[0]}" if weaknesses else ""
        critical = (
            f" Lưu ý nghiêm trọng: {critical_errors[0]}"
            if critical_errors
            else " Chưa ghi nhận lỗi phá vỡ quy tắc nghiệp vụ nghiêm trọng."
        )
        close = (
            " Khuyến nghị: hoàn thiện các lỗ hổng trên rồi đề nghị chuyên gia hiệu chỉnh điểm cuối nếu cần."
            if not passed or weaknesses
            else " Hồ sơ sẵn sàng để chuyên gia rà soát nhanh và chốt điểm cuối."
        )
        return (verdict + process + highlight + gap + critical + close).strip()

    def _build_process_feedback(
        self,
        req: AssessmentRequest,
        combined_text: str,
        sprint_avg: float | None,
        sprint_spread: float,
    ) -> tuple[list[str], list[str]]:
        """Điểm mạnh / cơ hội cải thiện = năng lực BA (phỏng vấn → chuyển hóa Docs), không phải checklist file DEL
        và không chứa thông báo lỗi hệ thống/AI provider.
        """
        strengths: list[str] = []
        weaknesses: list[str] = []

        evidence = list(req.evidenceList or [])
        learner_qs = [
            (e.messageContent or "").strip()
            for e in evidence
            if (e.stakeholderName or "").lower() in {"learner", "học viên", "ba", "lead ba"}
            or (e.linkedItemTitle or "").lower().startswith("learner")
        ]
        # Heuristic: nếu evidence không gắn nhãn Learner, lấy câu ngắn dạng hỏi làm tín hiệu câu hỏi
        if not learner_qs:
            learner_qs = [
                (e.messageContent or "").strip()
                for e in evidence
                if "?" in (e.messageContent or "") or (e.messageContent or "").strip().endswith("không")
            ][:12]
        stakeholder_answers = [
            (e.messageContent or "").strip()
            for e in evidence
            if (e.messageContent or "").strip() and (e.messageContent or "").strip() not in learner_qs
        ][:20]

        digests = " ".join([(sp.compressedDigest or "").lower() for sp in req.sprintSummaries]).lower()
        text = combined_text

        # --- Điểm mạnh: quá trình phỏng vấn ---
        probing = ["tại sao", "nguyên nhân", "ví dụ", "bao nhiêu", "khi nào", "ai chịu", "quy trình", "sla", "ngoại lệ", "as-is", "to-be"]
        probe_hits = sum(1 for q in learner_qs for p in probing if p in q.lower())
        if len(learner_qs) >= 6 and probe_hits >= 3:
            strengths.append(
                "Câu hỏi phỏng vấn có chiều sâu (hỏi nguyên nhân/số liệu/ngoại lệ), không chỉ hỏi có-không."
            )
        elif len(learner_qs) >= 3:
            strengths.append(
                "Đã chủ động đặt nhiều câu hỏi với stakeholder trong phiên mô phỏng."
            )

        if any(k in digests for k in ["phỏng vấn", "elicitation", "interview", "bằng chứng"]):
            strengths.append(
                "Hội đồng Sprint ghi nhận quá trình khơi gợi/phỏng vấn được duy trì qua các vòng review."
            )

        # --- Điểm mạnh: chuyển hóa thông tin → Docs ---
        quantified = ["sla", "phút", "giờ", "vnđ", "%", "br-", "fr-", "must", "should", "kpi"]
        quant_hits = sum(1 for k in quantified if k in text)
        if quant_hits >= 4:
            strengths.append(
                "Docs thể hiện chuyển hóa thông tin stakeholder thành yêu cầu định lượng (SLA/ngưỡng/BR-FR)."
            )
        if "moscow" in text or ("must" in text and "should" in text):
            strengths.append(
                "Có ưu tiên hóa yêu cầu (MoSCoW/Must-Should), giúp bám trọng tâm đề bài thay vì liệt kê chung chung."
            )
        if any(k in text for k in ["trace", "rtm", "elicitation", "nguồn", "bằng chứng"]):
            strengths.append(
                "Có dấu hiệu truy vết từ bằng chứng phỏng vấn sang yêu cầu/đặc tả trong hồ sơ."
            )
        if sprint_avg is not None and sprint_avg >= 80 and sprint_spread <= 6:
            strengths.append(
                "Kết quả Sprint Review ổn định ở mức khá trở lên — cho thấy quá trình làm việc xuyên suốt các sprint."
            )

        # --- Cơ hội cải thiện: phỏng vấn ---
        if len(learner_qs) < 3 and len(evidence) < 3:
            weaknesses.append(
                "Ít bằng chứng hội thoại học viên↔stakeholder: cần hỏi sâu hơn về pain point, quy tắc nghiệp vụ và ngoại lệ vận hành."
            )
        elif probe_hits < 2:
            weaknesses.append(
                "Câu hỏi còn thiên về khai thác bề mặt — nên đào sâu nguyên nhân gốc, số liệu và ràng buộc quyết định của stakeholder."
            )

        closed_ratio = 0.0
        if learner_qs:
            closed = sum(1 for q in learner_qs if q.lower().startswith(("có ", "bạn có", "anh/chị có", "có phải")))
            closed_ratio = closed / max(1, len(learner_qs))
        if closed_ratio >= 0.5 and len(learner_qs) >= 4:
            weaknesses.append(
                "Tỷ lệ câu hỏi đóng khá cao — kết hợp thêm câu mở (5 Whys / ví dụ thực tế) để stakeholder kể quy trình as-is."
            )

        # --- Cơ hội cải thiện: chuyển hóa Docs / đề bài ---
        if quant_hits < 2:
            weaknesses.append(
                "Docs còn thiếu ngưỡng đo được (thời gian, tiền, tỷ lệ). Hãy neo yêu cầu vào số liệu stakeholder đã nêu."
            )
        if "br-" not in text and "business rule" not in text and "quy tắc" not in text:
            weaknesses.append(
                "Chưa thấy bộ quy tắc nghiệp vụ được chuẩn hóa rõ trong Docs — cần tách BR và liên kết về nguồn phỏng vấn."
            )
        if "fr-" not in text and "user story" not in text and "acceptance" not in text:
            weaknesses.append(
                "Phần giải pháp/AC còn mỏng: chuyển BR đã thống nhất thành FR/US+AC để kiểm chứng với đề bài."
            )
        if stakeholder_answers and quant_hits >= 2 and "trace" not in text and "rtm" not in text:
            weaknesses.append(
                "Đã có câu trả lời stakeholder nhưng liên kết truy vết (evidence → BR → SRS/AC) chưa rõ — bổ sung ma trận/nguồn."
            )
        if any(k in digests for k in ["tbd", "sometime", "còn trống", "chưa điền", "bỏ ngỏ"]):
            weaknesses.append(
                "Sprint Review còn nhắc mục TBD/chưa điền — cần đóng các lỗ hổng đó trước khi coi Docs đạt đề bài."
            )

        strengths = list(dict.fromkeys(strengths))[:5]
        weaknesses = list(dict.fromkeys(weaknesses))[:5]
        if not strengths:
            strengths.append(
                "Đã hoàn thành vòng mô phỏng và nộp hồ sơ — nền tảng để tiếp tục làm sâu phỏng vấn và chuẩn hóa yêu cầu."
            )
        if not weaknesses:
            weaknesses.append(
                "Hãy đối chiếu lại từng Must của đề bài với bằng chứng phỏng vấn và AC tương ứng để chắc chắn không lệch phạm vi."
            )
        return strengths, weaknesses

    def _llm_evaluate(
        self,
        req: AssessmentRequest,
        system_prompt: str,
        prompt_version: str,
        start_time: float
    ) -> AssessmentResponse:
        is_map_reduce = len(req.sprintSummaries) > 0 or req.processMetrics is not None
        eval_mode = "MapReduceProjectFinal" if is_map_reduce else "SingleArtifact"
        try:
            from langchain_core.messages import SystemMessage, HumanMessage
            llm = LLMFactory.get_chat_model(
                provider=req.aiConnection.provider,
                model=req.aiConnection.model,
                api_key=req.aiConnection.apiKey,
                temperature=0.1
            )

            json_instruction = (
                "\n\nBẮT BUỘC: Trả lời JSON hợp lệ (không markdown) với cấu trúc:\n"
                "{\n"
                '  "overallScore": 85.0,\n'
                '  "passed": true,\n'
                '  "summary": "4-7 câu tổng kết kiểu biên bản nghiệm thu Lead BA",\n'
                '  "criterionScores": [\n'
                '    {"criterionCode": "COMPLETENESS", "score": 85.0, "maxScore": 100.0, '
                '"comment": "3-5 câu: nhận định + bằng chứng cụ thể + khoảng trống + hành động cải thiện. '
                'CẤM sprint_avg=/tín hiệu nội dung=/checklist DEL thuần."}\n'
                '  ],\n'
                '  "strengths": ["điểm mạnh năng lực BA 1", "điểm mạnh 2", "điểm mạnh 3"],\n'
                '  "weaknesses": ["cơ hội cải thiện actionable 1", "cơ hội 2"],\n'
                '  "criticalErrors": []\n'
                "}\n"
                "Phải có đủ criterionScores cho MỌI mã tiêu chí trong Rubric. "
                "comment/strengths/weaknesses/summary viết tiếng Việt chuyên nghiệp, có căn cứ từ hồ sơ."
            )

            messages = [
                SystemMessage(content=system_prompt + json_instruction),
                HumanMessage(
                    content=(
                        "Hãy thẩm định toàn bộ hồ sơ bài nộp và viết báo cáo chấm điểm chỉnh chu theo Rubric. "
                        "Ưu tiên nhận xét định tính có bằng chứng — không trả công thức kỹ thuật nội bộ."
                    )
                )
            ]

            ai_msg = llm.invoke(messages)
            parsed = LLMFactory.parse_json_response(ai_msg.content)
            latency = int((time.time() - start_time) * 1000)

            criterion_scores = [
                CriterionScoreDto(**c) for c in parsed.get("criterionScores", [])
            ]
            # Làm sạch comment nếu model vẫn lộ công thức nội bộ
            criterion_scores = [
                cs.model_copy(update={"comment": self._sanitize_public_comment(cs.comment)})
                for cs in criterion_scores
            ]

            weight_map = {c.code: (c.weight if c.weight > 0 else 1.0) for c in req.rubric.criteria}
            if criterion_scores:
                w_sum = sum((cs.score / (cs.maxScore or 100.0)) * 100.0 * weight_map.get(cs.criterionCode, 1.0) for cs in criterion_scores)
                w_total = sum(weight_map.get(cs.criterionCode, 1.0) for cs in criterion_scores)
                computed_overall = round(w_sum / w_total, 1) if w_total > 0 else float(parsed.get("overallScore", 0.0))
            else:
                computed_overall = float(parsed.get("overallScore", 0.0))

            critical_errors = parsed.get("criticalErrors", [])
            strengths = [self._sanitize_public_comment(s) for s in parsed.get("strengths", []) if s]
            weaknesses = [self._sanitize_public_comment(w) for w in parsed.get("weaknesses", []) if w]
            summary = self._sanitize_public_comment(parsed.get("summary") or "")
            if not summary:
                summary = self._compose_summary(
                    overall=computed_overall,
                    passed=computed_overall >= 60.0 and len(critical_errors) == 0,
                    strengths=strengths,
                    weaknesses=weaknesses,
                    critical_errors=critical_errors,
                    sprint_avg=None,
                    sprint_count=len(req.sprintSummaries or []),
                    artifact_count=len(req.artifacts or []) + (1 if req.artifact else 0),
                )

            return AssessmentResponse(
                submissionId=req.submissionId,
                overallScore=computed_overall,
                passed=computed_overall >= 60.0 and len(critical_errors) == 0,
                criterionScores=criterion_scores,
                strengths=strengths,
                weaknesses=weaknesses,
                criticalErrors=critical_errors,
                summary=summary,
                evaluationMode=eval_mode,
                expertReviewAvailable=True,
                promptVersion=prompt_version,
                usage=UsageStatsDto(latencyMs=latency)
            )
        except Exception as e:
            err_code, err_msg = classify_ai_error(e)
            # Không trả về điểm 0 / rubric rỗng — luôn fallback heuristic để learner vẫn có báo cáo.
            # Lỗi AI provider chỉ ghi vào errorCode/error — KHÔNG nhét vào weaknesses.
            fallback = self._mock_evaluate(req, prompt_version, start_time, is_fallback=True)
            return fallback.model_copy(
                update={
                    "errorCode": err_code,
                    "error": err_msg,
                    "isFallback": True,
                }
            )

    @staticmethod
    def _sanitize_public_comment(text: str | None) -> str:
        raw = (text or "").strip()
        if not raw:
            return ""
        banned_fragments = [
            "sprint_avg=",
            "tín hiệu nội dung=",
            "tin hieu noi dung=",
            "artifact liên quan=",
            "artifact lien quan=",
            "heuristic",
            "chấm dự phòng",
            "cham du phong",
        ]
        lower = raw.lower()
        if any(b in lower for b in banned_fragments):
            cleaned = raw
            for frag in banned_fragments:
                idx = cleaned.lower().find(frag)
                if idx >= 0:
                    tail = cleaned[idx:]
                    cut = len(tail)
                    for sep in [". ", "; ", " · ", " | "]:
                        p = tail.find(sep)
                        if 0 <= p < cut:
                            cut = p + len(sep)
                    cleaned = (cleaned[:idx] + cleaned[idx + cut:]).strip(" ;·|-")
            return cleaned if len(cleaned) >= 40 else (
                "Nhận xét chi tiết đã được chuẩn hóa lại theo góc nhìn năng lực BA; "
                "hãy xem điểm mạnh/cơ hội cải thiện kèm theo để biết việc cần làm tiếp."
            )
        return raw
