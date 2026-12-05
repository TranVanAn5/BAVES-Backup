import { ArrowLeft, ArrowRight, ArrowUpRight, Award, BarChart3, CheckCircle2, Download, Eye, MessageSquare, Quote, RefreshCcw, Target, Loader2, ClipboardCheck, X } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { AppToast, type ToastTone } from "../../components/ui/AppToast";
import { PageHeader } from "../../components/common/PageHeader";
import { ProgressBar } from "../../components/ui/ProgressBar";
import type { RouteKey } from "../../types/models";
import { useApp } from "../../contexts/AppContext";
import {
  assessmentService,
  type AIFeedbackCriterionScoreDto,
  type AIPracticeFeedbackDto,
  type FinalSubmissionReportDto,
} from "../../services/assessmentService";
import { artifactService } from "../../services/artifactService";
import { simulationService, type SprintBoardDto } from "../../services/simulationService";
import { getAiGradeReadiness } from "../../utils/aiGradeReadiness";
import { resolveBabokAreaMeta, sortBabokAreas } from "./babokCatalog";

interface KnowledgeAreaScore {
  code: string;
  name: string;
  score: number | null;
  evidenceCount: number;
  shortDesc: string;
}

/** Tách nhận xét tiêu chí thành các ý rõ ràng để learner đọc. */
function parseCriterionDetail(comment: string | null | undefined): {
  verdict: string;
  points: string[];
  action: string | null;
} {
  const text = (comment || "").trim();
  if (!text) {
    return { verdict: "Chưa có nhận xét chi tiết cho tiêu chí này.", points: [], action: null };
  }

  let action: string | null = null;
  let main = text;
  const actionMatch = text.match(/Gợi ý cải thiện:\s*([\s\S]+)$/i);
  if (actionMatch && actionMatch.index != null) {
    action = actionMatch[1].trim().replace(/\s+/g, " ");
    main = text.slice(0, actionMatch.index).trim();
  }

  const sentences = main
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (sentences.length === 0) {
    return { verdict: main, points: [], action };
  }

  return {
    verdict: sentences[0],
    points: sentences.slice(1),
    action,
  };
}

type OverallFeedbackSection = { label: string; body: string };

/** Tách nhận xét tổng thể thành các mục có nhãn rõ ràng. */
function parseOverallFeedback(feedback: string | null | undefined): {
  headline: string;
  sections: OverallFeedbackSection[];
  systemNote: string | null;
} {
  let text = (feedback || "").trim();
  if (!text) {
    return {
      headline: "Chưa có nhận xét tổng thể cho bài nộp này.",
      sections: [],
      systemNote: null,
    };
  }

  let systemNote: string | null = null;
  const systemMatch = text.match(/\((Báo cáo dự phòng[^)]*)\)\s*$/i);
  if (systemMatch && systemMatch.index != null) {
    systemNote = systemMatch[1].trim();
    text = text.slice(0, systemMatch.index).trim();
  }

  const labelPatterns: Array<{ label: string; pattern: RegExp }> = [
    { label: "Quá trình mô phỏng", pattern: /Quá trình mô phỏng[\s\S]*?(?=(Điểm nổi bật:|Ưu tiên cải thiện|Lưu ý nghiêm trọng|Chưa ghi nhận lỗi|Khuyến nghị:|$))/i },
    { label: "Điểm nổi bật", pattern: /Điểm nổi bật:\s*([\s\S]*?)(?=(Ưu tiên cải thiện|Lưu ý nghiêm trọng|Chưa ghi nhận lỗi|Khuyến nghị:|$))/i },
    { label: "Ưu tiên cải thiện", pattern: /Ưu tiên cải thiện(?:\s*tiếp)?:\s*([\s\S]*?)(?=(Lưu ý nghiêm trọng|Chưa ghi nhận lỗi|Khuyến nghị:|$))/i },
    { label: "Rủi ro / lỗi nghiệp vụ", pattern: /((?:Lưu ý nghiêm trọng:|Chưa ghi nhận lỗi)[\s\S]*?)(?=(Khuyến nghị:|$))/i },
    { label: "Khuyến nghị", pattern: /Khuyến nghị:\s*([\s\S]*?)$/i },
  ];

  const sections: OverallFeedbackSection[] = [];
  for (const item of labelPatterns) {
    const match = text.match(item.pattern);
    if (!match) continue;
    const body = (match[1] || match[0] || "").trim().replace(/\s+/g, " ");
    if (body.length < 8) continue;
    sections.push({ label: item.label, body });
  }

  // Headline = phần đầu trước các nhãn, hoặc câu đầu
  let headline = text;
  const cutMarkers = [
    "Quá trình mô phỏng",
    "Điểm nổi bật:",
    "Ưu tiên cải thiện",
    "Lưu ý nghiêm trọng",
    "Chưa ghi nhận lỗi",
    "Khuyến nghị:",
  ];
  let cutAt = -1;
  for (const marker of cutMarkers) {
    const idx = text.indexOf(marker);
    if (idx >= 0 && (cutAt < 0 || idx < cutAt)) cutAt = idx;
  }
  if (cutAt > 0) {
    headline = text.slice(0, cutAt).trim();
  } else {
    headline = text.split(/(?<=[.!?…])\s+/)[0] || text;
  }

  // Nếu không bắt được section theo nhãn, tách theo câu
  if (sections.length === 0) {
    const sentences = text
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    headline = sentences[0] || text;
    sentences.slice(1).forEach((s, i) => {
      sections.push({ label: `Ý ${i + 1}`, body: s });
    });
  }

  return { headline, sections, systemNote };
}

export function AssessmentPage({
  navigate,
  embedded = false,
}: {
  navigate: (route: RouteKey) => void;
  /** Nhúng trong simulation-review (tab Nghiệm thu) — bỏ header trang riêng. */
  embedded?: boolean;
}) {
  const {
    currentSessionId,
    currentSubmissionId,
    setCurrentSubmissionId,
    isWorkspaceReadOnly,
    setHistoryReviewPanel,
  } = useApp();
  const submissionId = currentSubmissionId;
  const reportRef = useRef<HTMLDivElement>(null);
  const autoGradeAttemptedRef = useRef<number | null>(null);

  const [report, setReport] = useState<FinalSubmissionReportDto | null>(null);
  const [aiFeedback, setAiFeedback] = useState<AIPracticeFeedbackDto | null>(null);
  const [babokAreas, setBabokAreas] = useState<KnowledgeAreaScore[]>([]);
  const [loading, setLoading] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isRequestingReview, setIsRequestingReview] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const [detailCriterion, setDetailCriterion] = useState<AIFeedbackCriterionScoreDto | null>(null);
  const [showOverallDetail, setShowOverallDetail] = useState(false);
  const [sprintBoard, setSprintBoard] = useState<SprintBoardDto | null>(null);
  const [readinessLoading, setReadinessLoading] = useState(false);

  const showToast = (message: string, tone: ToastTone = "info") => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const exportPdf = () => {
    const node = reportRef.current;
    if (!node) return;
    const popup = window.open("", "_blank", "noopener,noreferrer,width=960,height=720");
    if (!popup) {
      window.print();
      return;
    }
    popup.document.write(`<!doctype html><html><head><title>Báo cáo năng lực BA-VES #${submissionId ?? ""}</title>
      <style>
        body{font-family:Segoe UI,Arial,sans-serif;color:#102a43;padding:24px;line-height:1.45}
        h1{font-size:20px;margin:0 0 8px} h2{font-size:14px;margin:18px 0 8px}
        .muted{color:#667d93;font-size:12px} .box{border:1px solid #d9e4ec;border-radius:8px;padding:12px;margin:8px 0}
        ul{margin:6px 0 0 18px} strong.score{font-size:28px}
      </style></head><body>${node.innerHTML}</body></html>`);
    popup.document.close();
    popup.focus();
    popup.print();
  };

  const resolveSubmissionFromSession = async (sessionId: number): Promise<number | null> => {
    try {
      const list = await artifactService.getSessionSubmissions(sessionId);
      if (!list.length) return null;
      const latest = [...list].sort(
        (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime() || b.id - a.id
      )[0];
      return latest.id;
    } catch {
      return null;
    }
  };

  const loadAssessment = async (explicitSubmissionId?: number | null) => {
    const sid = explicitSubmissionId ?? submissionId;
    if (!sid) {
      setReport(null);
      setAiFeedback(null);
      setBabokAreas([]);
      return { hasAiFeedback: false, submissionId: null as number | null };
    }
    setLoading(true);
    try {
      const [repRes, fbRes, tasksRes] = await Promise.allSettled([
        assessmentService.getFinalReport(sid),
        assessmentService.getAiFeedback(sid),
        assessmentService.getBabokTasks(),
      ]);

      let currentFeedback: AIPracticeFeedbackDto | null = null;
      if (repRes.status === "fulfilled" && repRes.value) {
        setReport(repRes.value);
        if (repRes.value.aiFeedback) {
          currentFeedback = repRes.value.aiFeedback;
          setAiFeedback(repRes.value.aiFeedback);
        }
      }
      if (fbRes.status === "fulfilled" && fbRes.value) {
        currentFeedback = fbRes.value;
        setAiFeedback(fbRes.value);
      }

      // Group BABOK Tasks → 6 Knowledge Areas; điểm theo KnowledgeAreaCode của tiêu chí (không fallback overall score)
      if (tasksRes.status === "fulfilled" && tasksRes.value.length > 0) {
        const areaMap = new Map<string, { code: string; name: string }>();
        tasksRes.value.forEach((t) => {
          if (!areaMap.has(t.knowledgeAreaCode)) {
            areaMap.set(t.knowledgeAreaCode, {
              code: t.knowledgeAreaCode,
              name: t.knowledgeAreaName || t.knowledgeAreaCode,
            });
          }
        });

        const reportValue = repRes.status === "fulfilled" ? repRes.value : null;
        const expertScores = reportValue?.expertReview?.criterionScores ?? [];
        const aiScores = currentFeedback?.criterionScores ?? [];

        const computedAreas: KnowledgeAreaScore[] = Array.from(areaMap.values()).map((area) => {
          const meta = resolveBabokAreaMeta(area.code, area.name);
          const expertMatches = expertScores.filter(
            (c) => (c.knowledgeAreaCode || "").toUpperCase() === area.code.toUpperCase()
          );
          const aiMatches = aiScores.filter(
            (c) => (c.knowledgeAreaCode || "").toUpperCase() === area.code.toUpperCase()
          );
          const matches = expertMatches.length > 0 ? expertMatches : aiMatches;

          if (matches.length === 0) {
            return {
              code: area.code,
              name: meta.nameVi,
              score: null,
              evidenceCount: 0,
              shortDesc: meta.shortDesc,
            };
          }

          const totalScore = matches.reduce((acc, m) => acc + Number(m.score), 0);
          const maxScore = matches.reduce((acc, m) => acc + Number(m.maxScore), 0);
          return {
            code: area.code,
            name: meta.nameVi,
            score: maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : null,
            evidenceCount: matches.length,
            shortDesc: meta.shortDesc,
          };
        });
        setBabokAreas(sortBabokAreas(computedAreas));
      }

      return { hasAiFeedback: Boolean(currentFeedback), submissionId: sid };
    } catch (err) {
      console.warn("Could not load assessment data:", err);
      return { hasAiFeedback: false, submissionId: sid };
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadBoard = async () => {
      if (!currentSessionId) {
        setSprintBoard(null);
        return null as SprintBoardDto | null;
      }
      setReadinessLoading(true);
      try {
        const board = await simulationService.getSprintBoard(currentSessionId);
        if (!cancelled) setSprintBoard(board);
        return board;
      } catch {
        if (!cancelled) setSprintBoard(null);
        return null;
      } finally {
        if (!cancelled) setReadinessLoading(false);
      }
    };

    const bootstrap = async () => {
      const board = await loadBoard();
      const readiness = getAiGradeReadiness(board);

      let sid: number | null = null;
      if (currentSessionId) {
        try {
          const list = await artifactService.getSessionSubmissions(currentSessionId);
          const belongsToSession =
            currentSubmissionId != null && list.some((s) => s.id === currentSubmissionId);
          sid = belongsToSession
            ? currentSubmissionId
            : await resolveSubmissionFromSession(currentSessionId);
          if (!cancelled && sid !== currentSubmissionId) {
            setCurrentSubmissionId(sid);
          }
        } catch {
          sid = null;
        }
      }

      if (cancelled) return;
      const loaded = await loadAssessment(sid);

      // Chỉ tự chạy AI khi đã chốt hết sprint + nộp đủ docs (tránh chấm sớm).
      if (
        !cancelled &&
        readiness.ready &&
        loaded.submissionId &&
        !loaded.hasAiFeedback &&
        autoGradeAttemptedRef.current !== loaded.submissionId
      ) {
        autoGradeAttemptedRef.current = loaded.submissionId;
        setIsEvaluating(true);
        try {
          const res = await assessmentService.evaluateSubmission(loaded.submissionId);
          if (!cancelled) {
            setAiFeedback(res);
            showToast(
              `AI đã chấm điểm BABOK: ${Math.round(Number(res.suggestedScore ?? 0))}/100.`,
              "success"
            );
            await loadAssessment(loaded.submissionId);
          }
        } catch (err: any) {
          if (!cancelled) {
            showToast(
              `Chưa chấm được tự động: ${err?.message || "thử nút Chạy AI Chấm điểm"}.`,
              "warning"
            );
          }
        } finally {
          if (!cancelled) setIsEvaluating(false);
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [currentSessionId, currentSubmissionId]);

  const gradeReadiness = getAiGradeReadiness(sprintBoard);
  const canRunAiGrade = gradeReadiness.ready && !readinessLoading;

  const handleReEvaluate = async () => {
    if (!submissionId) {
      showToast("Chưa có bài nộp để chấm. Hãy nộp bài nghiệm thu từ Hồ sơ bàn giao trước.", "warning");
      return;
    }
    if (!canRunAiGrade) {
      showToast(
        gradeReadiness.reason ||
          "Cần hoàn thành tất cả sprint và nộp đủ docs bắt buộc trước khi AI chấm điểm.",
        "warning"
      );
      return;
    }
    setIsEvaluating(true);
    try {
      const res = await assessmentService.evaluateSubmission(submissionId);
      setAiFeedback(res);
      showToast(`AI đã chấm điểm thành công: ${Math.round(Number(res.suggestedScore ?? 0))}/100.`, "success");
      await loadAssessment(submissionId);
    } catch (err: any) {
      showToast(`AI đánh giá chưa xong: ${err?.message || "Vui lòng thử lại"}.`, "error");
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleRequestHumanReview = async () => {
    if (!submissionId) {
      showToast("Chưa có bài nộp để gửi chuyên gia.", "warning");
      return;
    }
    setIsRequestingReview(true);
    try {
      await assessmentService.requestReview(
        submissionId,
        "Học viên gửi yêu cầu chuyên gia chấm điểm từ đánh giá AI và artifact đã nộp."
      );
      showToast("Đã gửi chuyên gia. 1 Review Credit đã được trừ.", "success");
    } catch (err: any) {
      showToast(err?.message || "Không gửi được yêu cầu chuyên gia.", "error");
    } finally {
      setIsRequestingReview(false);
    }
  };

  const currentScore =
    report?.finalScore != null
      ? Math.round(Number(report.finalScore))
      : aiFeedback?.suggestedScore != null
        ? Math.round(Number(aiFeedback.suggestedScore))
        : null;

  /** Lọc bỏ checklist DEL / thông báo lỗi AI khỏi khối năng lực learner. */
  const isSystemOrInventoryNote = (text: string) => {
    const t = text.toLowerCase();
    return (
      t.includes("nhà cung cấp ai") ||
      t.includes("serviceunavailable") ||
      t.includes("api key") ||
      t.includes("chấm dự phòng") ||
      t.includes("heuristic") ||
      t.includes("gemini") ||
      t.startsWith("có del") ||
      t.startsWith("có brd") ||
      t.startsWith("có srs") ||
      t.startsWith("có rtm") ||
      t.includes("trong gói tài liệu phiên") ||
      t.includes("trong hồ sơ bàn giao")
    );
  };
  const learnerStrengths = (aiFeedback?.strengths ?? []).filter((s) => s && !isSystemOrInventoryNote(s));
  const learnerWeaknesses = (aiFeedback?.weaknesses ?? []).filter((s) => s && !isSystemOrInventoryNote(s));
  const overallDetail = parseOverallFeedback(
    aiFeedback?.overallFeedback ||
      (currentScore != null
        ? "Kết quả đánh giá tổng hợp từ các tiêu chí thẩm định của mô phỏng."
        : canRunAiGrade
          ? "Chưa có báo cáo chấm điểm cho bài nộp này. Hãy nhấn nút 'Chạy AI Chấm điểm' để tạo bản đánh giá."
          : gradeReadiness.reason ||
            "Chưa thể chấm điểm: hoàn thành tất cả sprint và nộp đủ docs bắt buộc trước.")
  );

  return (
    <>
      {toast && (
        <AppToast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />
      )}
      {!embedded ? (
        <PageHeader
          eyebrow="Bước 5/5 · Đánh giá & Chấm điểm năng lực (Assessment & Debrief)"
          title="Báo cáo Đánh giá Năng lực Thực chiến"
          description="Đo lường năng lực hành vi thực tế qua biên bản phỏng vấn, quyết định xử lý tình huống và chất lượng hồ sơ bàn giao theo chuẩn BABOK® v3."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => navigate("artifacts")}
                className="gap-1.5 border-slate/20 text-xs font-semibold text-navy hover:bg-mist/30"
              >
                <ArrowLeft size={14} /> Xem lại Hồ sơ BA
              </Button>
              <Button
                onClick={handleReEvaluate}
                disabled={isEvaluating || loading || !canRunAiGrade}
                title={
                  canRunAiGrade
                    ? "Chạy AI chấm điểm BABOK"
                    : gradeReadiness.reason || "Hoàn thành mọi sprint và nộp đủ docs trước"
                }
                className="gap-2 bg-navy text-xs font-semibold hover:bg-navy-light text-white shadow-sm disabled:opacity-50"
              >
                {isEvaluating ? <Loader2 size={15} className="animate-spin" /> : <RefreshCcw size={15} />}
                {isEvaluating ? "Đang chấm điểm AI..." : "Chạy AI Chấm điểm"}
              </Button>
              <Button
                onClick={handleRequestHumanReview}
                disabled={isRequestingReview}
                variant="secondary"
                className="gap-1.5 border-slate/20 text-xs font-semibold text-navy hover:bg-mist/30"
              >
                {isRequestingReview ? <Loader2 size={15} className="animate-spin" /> : <ClipboardCheck size={15} />}
                Gửi Chuyên gia
              </Button>
              <Button
                onClick={() => navigate("booking")}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
              >
                <MessageSquare size={14} /> Đặt lịch Cố vấn 1-on-1
              </Button>
              <Button
                variant="secondary"
                onClick={exportPdf}
                disabled={!report && !aiFeedback}
                className="gap-2 border-slate/20 text-xs font-semibold text-navy"
              >
                <Download size={15} /> Xuất báo cáo PDF
              </Button>
              <Button
                onClick={() => navigate("progress")}
                className="gap-2 bg-brass text-navy-deep text-xs font-bold hover:bg-brass-light shadow-sm"
              >
                <BarChart3 size={15} /> Hồ sơ năng lực BABOK <ArrowRight size={14} />
              </Button>
            </div>
          }
        />
      ) : (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate">
              Nghiệm thu phiên · Chỉ xem báo cáo
            </p>
            <p className="mt-0.5 text-xs text-slate">
              Điểm và nhận xét BABOK của phiên #{currentSessionId ?? "—"}
              {submissionId ? ` · Bài nộp #${submissionId}` : ""}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setHistoryReviewPanel("artifacts")}
              className="h-7 gap-1.5 text-[11px] font-bold"
            >
              <ArrowLeft size={12} /> Artifacts
            </Button>
            {!isWorkspaceReadOnly && (
              <Button
                size="sm"
                onClick={handleReEvaluate}
                disabled={isEvaluating || loading || !canRunAiGrade}
                title={
                  canRunAiGrade
                    ? "Chạy AI chấm điểm BABOK"
                    : gradeReadiness.reason || "Hoàn thành mọi sprint và nộp đủ docs trước"
                }
                className="h-7 gap-1.5 bg-navy text-[11px] font-bold text-white disabled:opacity-50"
              >
                {isEvaluating ? <Loader2 size={12} className="animate-spin" /> : <RefreshCcw size={12} />}
                {isEvaluating ? "Đang chấm…" : "Chạy AI"}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={exportPdf}
              disabled={!report && !aiFeedback}
              className="h-7 gap-1.5 text-[11px] font-bold"
            >
              <Download size={12} /> PDF
            </Button>
          </div>
        </div>
      )}

      <div ref={reportRef}>
      <h1 className="sr-only">Báo cáo đánh giá năng lực BA-VES</h1>
      <p className="sr-only muted">
        Bài nộp #{submissionId ?? "—"} · Phiên #{report?.sessionId ?? currentSessionId ?? "—"}
      </p>

      <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* Overall Score Badge */}
        <Card className="p-7 text-center border-slate/15">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-navy/10 text-navy">
            <Award size={28} />
          </span>
          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-slate">Điểm năng lực tổng thể</p>
          <strong className="mt-1 block text-6xl font-bold tracking-tight text-navy">
            {currentScore != null ? currentScore : "—"}
          </strong>
          <div className="mt-2">
            {currentScore != null ? (
              <Badge tone={currentScore >= 70 ? "green" : currentScore >= 50 ? "amber" : "red"}>
                {currentScore >= 70 ? "Đạt yêu cầu năng lực" : "Cần hoàn thiện thêm"}
              </Badge>
            ) : (
              <Badge tone="gray">Chưa chấm điểm</Badge>
            )}
          </div>
          <p className="mt-4 line-clamp-3 text-xs leading-5 text-slate">{overallDetail.headline}</p>
          {(aiFeedback?.overallFeedback || currentScore != null) && (
            <button
              type="button"
              onClick={() => setShowOverallDetail(true)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-navy/15 bg-mist/30 px-2.5 py-1.5 text-[11px] font-bold text-navy transition hover:bg-mist/50"
            >
              <Eye size={13} />
              Xem chi tiết nhận xét
            </button>
          )}

          <div className="mt-6 border-t border-slate/10 pt-4 text-left space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate">Điểm đề xuất từ AI:</span>
              <strong className="text-navy font-mono font-bold">
                {aiFeedback?.suggestedScore != null ? `${Math.round(Number(aiFeedback.suggestedScore))}/100` : "—"}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate">Điểm chuyên gia:</span>
              <strong className="text-navy font-mono font-bold">
                {report?.expertReview?.finalScore != null
                  ? `${Math.round(Number(report.expertReview.finalScore))}/100`
                  : "Chưa chấm"}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate">Điểm hiển thị:</span>
              <strong className="text-navy font-mono font-bold">
                {report?.finalScore != null ? `${Math.round(Number(report.finalScore))}/100` : "—"}
              </strong>
            </div>
          </div>
        </Card>

        {/* Knowledge Areas */}
        <Card className="p-6 border-slate/15">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-navy">Vùng tri thức BABOK® v3</h2>
            {aiFeedback?.confidence != null && (
              <span className="rounded-full bg-mist/40 px-2.5 py-1 text-[11px] font-bold text-navy">
                Độ tin cậy: {Math.round(Number(aiFeedback.confidence) * 100)}%
              </span>
            )}
          </div>

          {babokAreas.length > 0 ? (
            <div className="mt-6 grid gap-x-8 gap-y-5 md:grid-cols-2">
              {babokAreas.map((skill) => (
                <div key={skill.code}>
                  <div className="mb-2 flex justify-between gap-2 text-xs font-semibold">
                    <span className="text-navy">
                      {skill.code} — {skill.name}
                    </span>
                    <strong className="shrink-0 font-mono text-navy">
                      {skill.score != null ? `${skill.score}%` : "—"}
                    </strong>
                  </div>
                  <ProgressBar
                    value={skill.score ?? 0}
                    color={
                      skill.score == null
                        ? "#cbd5e1"
                        : skill.score >= 70
                          ? "#102a43"
                          : skill.score >= 60
                            ? "#4f779d"
                            : "#c58b52"
                    }
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate">
              Đang tải danh mục vùng tri thức BABOK từ cơ sở dữ liệu...
            </div>
          )}
        </Card>
      </div>

      {/* Observed Criteria / Underlying Competencies */}
      <Card className="mt-6 p-6 border-slate/15">
        <div className="flex items-center gap-3">
          <Eye className="text-navy" size={20} />
          <div>
            <h2 className="text-base font-bold text-navy">Tiêu chí Chấm điểm & Năng lực Cốt lõi (Rubric Criteria)</h2>
            <p className="text-xs text-slate">Năng lực thể hiện qua hành vi đối thoại, tư duy và lập luận phản biện của học viên.</p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {aiFeedback?.criterionScores && aiFeedback.criterionScores.length > 0 ? (
            aiFeedback.criterionScores.map((crit) => {
              const percent = crit.maxScore > 0 ? Math.round((crit.score / crit.maxScore) * 100) : 0;
              const detail = parseCriterionDetail(crit.comment || crit.evidenceSnippet);
              return (
                <div
                  key={crit.rubricCriterionId}
                  className="flex flex-col rounded-xl border border-slate/15 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <strong className="text-xs font-bold text-navy leading-5">
                      {crit.criterionName} ({crit.criterionCode})
                    </strong>
                    <span className="shrink-0 font-mono text-base font-black text-navy">
                      {crit.score}/{crit.maxScore}
                    </span>
                  </div>
                  <div className="mt-3">
                    <ProgressBar value={percent} />
                  </div>
                  <p className="mt-3 line-clamp-2 text-[11px] leading-5 text-slate">{detail.verdict}</p>

                  <button
                    type="button"
                    onClick={() => setDetailCriterion(crit)}
                    className="mt-3 inline-flex items-center gap-1.5 self-start rounded-lg border border-navy/15 bg-mist/30 px-2.5 py-1.5 text-[11px] font-bold text-navy transition hover:bg-mist/50"
                  >
                    <Eye size={13} />
                    Xem chi tiết
                  </button>
                </div>
              );
            })
          ) : (
            <div className="col-span-full py-8 text-center text-xs text-slate">
              Chưa có chi tiết điểm rubric cho bài nộp này. Hãy kích hoạt &quot;Chạy AI Chấm điểm&quot; để nhận điểm theo tiêu chí.
            </div>
          )}
        </div>
      </Card>

      {/* Strengths & Improvement Opportunities — chỉ năng lực BA, không hiện lỗi hệ thống */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="p-6 border-slate/15">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="text-emerald-700" size={20} />
            <div>
              <h2 className="text-base font-bold text-navy">Điểm mạnh dựa trên bằng chứng</h2>
              <p className="text-[11px] text-slate">Phỏng vấn trọng tâm · chuyển hóa stakeholder → Docs · bám đề bài</p>
            </div>
          </div>
          <div className="mt-4 space-y-3.5">
            {learnerStrengths.length > 0 ? (
              learnerStrengths.map((str, idx) => (
                <div key={idx} className="rounded-xl border border-emerald-400/20 bg-emerald-50/40 p-4">
                  <strong className="text-xs font-bold text-emerald-900">Điểm mạnh #{idx + 1}</strong>
                  <p className="mt-1 text-xs leading-5 text-emerald-950">{str}</p>
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-xs text-slate">
                Chưa có nhận xét điểm mạnh về quá trình BA. Chạy lại AI Chấm điểm sau khi có hội thoại/Docs.
              </div>
            )}
          </div>
        </Card>

        <Card className="p-6 border-slate/15">
          <div className="flex items-center gap-3">
            <Target className="text-brass" size={20} />
            <div>
              <h2 className="text-base font-bold text-navy">Cơ hội cải thiện chuyên môn</h2>
              <p className="text-[11px] text-slate">Gợi ý hành vi elicitation &amp; chất lượng hồ sơ — không gồm lỗi kỹ thuật hệ thống</p>
            </div>
          </div>
          <div className="mt-4 space-y-3.5">
            {learnerWeaknesses.length > 0 ? (
              learnerWeaknesses.map((weak, idx) => (
                <div key={idx} className="rounded-xl border border-amber-400/20 bg-amber-50/40 p-4">
                  <strong className="text-xs font-bold text-amber-900">Cơ hội cải thiện #{idx + 1}</strong>
                  <p className="mt-1 text-xs leading-5 text-amber-950">{weak}</p>
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-xs text-slate">
                Chưa có gợi ý cải thiện chuyên môn từ Assessor.
              </div>
            )}
          </div>
        </Card>
      </div>

      {(report?.sprintReviews?.length ?? 0) > 0 && (
        <Card className="mt-6 border-slate/15 p-6">
          <h2 className="text-base font-bold text-navy">Điểm sprint AI trong phiên</h2>
          <p className="mt-0.5 text-xs text-slate">Các sprint đã chốt từ luồng mô phỏng, dùng làm bằng chứng cho báo cáo tổng hợp.</p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {report!.sprintReviews!.map((sprint) => (
              <div key={sprint.sprintNo} className="rounded-xl border border-slate/15 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-xs font-bold text-navy">Sprint {sprint.sprintNo}</strong>
                  <Badge tone={sprint.status === "Finalized" ? "green" : "amber"}>
                    {sprint.status}
                    {sprint.score != null ? ` · ${Number(sprint.score).toFixed(1)}` : ""}
                  </Badge>
                </div>
                {(sprint.score != null || sprint.decision || sprint.digest) && (
                  <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] leading-5 text-emerald-950">
                    {sprint.score != null && (
                      <p>
                        Điểm: <strong>{Number(sprint.score).toFixed(1)}</strong>
                      </p>
                    )}
                    {sprint.decision && <p className="mt-0.5">Quyết định: {sprint.decision}</p>}
                    {sprint.digest && <p className="mt-1 whitespace-pre-wrap">{sprint.digest}</p>}
                  </div>
                )}
                <div className="mt-2 rounded-lg border border-slate/15 bg-white p-2.5 text-[11px] leading-5 text-navy">
                  <p className="font-bold">{sprint.chairSpeakerName || "Hội đồng AI"} · Nhận xét</p>
                  <p className="mt-1 whitespace-pre-wrap text-slate-800">
                    {sprint.chairReply || "Chưa có nhận xét."}
                  </p>
                </div>
                {(sprint.improvementNotes?.length ?? 0) > 0 && (
                  <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-[11px] leading-5 text-sky-950">
                    <p className="font-bold">Điểm yếu & hướng cải thiện</p>
                    <ul className="mt-1 list-disc pl-4">
                      {sprint.improvementNotes!.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      </div>

      {detailCriterion ? (
        <CriterionDetailModal
          criterion={detailCriterion}
          onClose={() => setDetailCriterion(null)}
        />
      ) : null}

      {showOverallDetail ? (
        <OverallFeedbackModal
          score={currentScore}
          suggestedScore={aiFeedback?.suggestedScore ?? null}
          expertScore={report?.expertReview?.finalScore ?? null}
          detail={overallDetail}
          onClose={() => setShowOverallDetail(false)}
        />
      ) : null}
    </>
  );
}

function OverallFeedbackModal({
  score,
  suggestedScore,
  expertScore,
  detail,
  onClose,
}: {
  score: number | null;
  suggestedScore: number | null;
  expertScore: number | null;
  detail: ReturnType<typeof parseOverallFeedback>;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#132d49]/50 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="overall-detail-title"
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#d9e4ec] bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e9ef] bg-[#f8fafc] px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate">Báo cáo tổng thể</p>
            <h3 id="overall-detail-title" className="mt-1 text-sm font-bold text-navy">
              Nhận xét năng lực tổng hợp
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate hover:bg-[#eaf1f7] hover:text-navy"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="rounded-xl border border-slate/15 bg-mist/20 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate">Điểm hiển thị</p>
                <p className="mt-1 font-mono text-3xl font-black text-navy">{score ?? "—"}</p>
              </div>
              <div className="space-y-1 text-right text-[11px] text-slate">
                <p>
                  AI:{" "}
                  <strong className="font-mono text-navy">
                    {suggestedScore != null ? `${Math.round(Number(suggestedScore))}/100` : "—"}
                  </strong>
                </p>
                <p>
                  Chuyên gia:{" "}
                  <strong className="font-mono text-navy">
                    {expertScore != null ? `${Math.round(Number(expertScore))}/100` : "Chưa chấm"}
                  </strong>
                </p>
              </div>
            </div>
          </div>

          <section className="rounded-xl border border-slate/15 p-4">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-navy">1. Kết luận</h4>
            <p className="mt-2 text-xs leading-6 text-slate">{detail.headline}</p>
          </section>

          {detail.sections.map((section, idx) => (
            <section key={`${section.label}-${idx}`} className="rounded-xl border border-slate/15 p-4">
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-navy">
                {idx + 2}. {section.label}
              </h4>
              <p className="mt-2 text-xs leading-6 text-slate">{section.body}</p>
            </section>
          ))}

          {detail.systemNote ? (
            <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-amber-800">
                Ghi chú hệ thống
              </h4>
              <p className="mt-2 text-xs leading-6 text-amber-950">{detail.systemNote}</p>
            </section>
          ) : null}
        </div>

        <div className="border-t border-[#e2e9ef] bg-[#f8fafc] px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose} className="ml-auto block">
            Đóng
          </Button>
        </div>
      </div>
    </div>
  );
}

function CriterionDetailModal({
  criterion,
  onClose,
}: {
  criterion: AIFeedbackCriterionScoreDto;
  onClose: () => void;
}) {
  const detail = parseCriterionDetail(criterion.comment || criterion.evidenceSnippet);
  const percent =
    criterion.maxScore > 0 ? Math.round((criterion.score / criterion.maxScore) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#132d49]/50 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="criterion-detail-title"
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#d9e4ec] bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e9ef] bg-[#f8fafc] px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate">Chi tiết tiêu chí</p>
            <h3 id="criterion-detail-title" className="mt-1 text-sm font-bold text-navy">
              {criterion.criterionName}
            </h3>
            <p className="mt-0.5 font-mono text-[11px] text-slate">{criterion.criterionCode}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate hover:bg-[#eaf1f7] hover:text-navy"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="rounded-xl border border-slate/15 bg-mist/20 p-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate">Điểm đạt được</p>
                <p className="mt-1 font-mono text-2xl font-black text-navy">
                  {criterion.score}
                  <span className="text-sm font-bold text-slate"> / {criterion.maxScore}</span>
                </p>
              </div>
              <Badge tone={percent >= 80 ? "green" : percent >= 60 ? "amber" : "red"}>
                {percent}%
              </Badge>
            </div>
            <div className="mt-3">
              <ProgressBar value={percent} />
            </div>
          </div>

          <section className="rounded-xl border border-slate/15 p-4">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-navy">1. Nhận định</h4>
            <p className="mt-2 text-xs leading-6 text-slate">{detail.verdict}</p>
          </section>

          <section className="rounded-xl border border-slate/15 p-4">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-navy">2. Phân tích theo ý</h4>
            {detail.points.length > 0 ? (
              <ol className="mt-3 space-y-3">
                {detail.points.map((point, idx) => (
                  <li key={`detail-point-${idx}`} className="flex gap-3 text-xs leading-6 text-slate">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-navy text-[10px] font-bold text-white">
                      {idx + 1}
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-xs leading-6 text-slate">
                Chưa tách thêm ý phân tích ngoài nhận định tổng quan.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-brass/30 bg-[#fff8ee] p-4">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-brass">3. Gợi ý cải thiện</h4>
            <p className="mt-2 text-xs leading-6 text-navy">
              {detail.action || "Tiếp tục đối chiếu tiêu chí này với Docs và bằng chứng phỏng vấn ở vòng làm việc tiếp theo."}
            </p>
          </section>
        </div>

        <div className="border-t border-[#e2e9ef] bg-[#f8fafc] px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose} className="ml-auto block">
            Đóng
          </Button>
        </div>
      </div>
    </div>
  );
}
