import { useEffect, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  GraduationCap,
  History,
  Loader2,
  Play,
  RefreshCw,
} from "lucide-react";
import type { LearnerCohortDto } from "../../services/cohortService";
import {
  assignmentService,
  type LearnerAssignmentDto,
} from "../../services/assignmentService";
import {
  assessmentService,
  type CompetencySessionScoreDto,
  type FinalSubmissionReportDto,
} from "../../services/assessmentService";
import { artifactService } from "../../services/artifactService";
import { catalogService } from "../../services/catalogService";
import {
  simulationService,
  type SessionHistoryItemDto,
} from "../../services/simulationService";
import { useApp } from "../../contexts/AppContext";
import type { RouteKey } from "../../types/models";

interface LearnerCohortDetailPageProps {
  cohort: LearnerCohortDto;
  onBack: () => void;
  navigate: (route: RouteKey) => void;
}

type ReportState = {
  submissionId: number | null;
  report: FinalSubmissionReportDto | null;
  loading: boolean;
  error: string | null;
};

type CohortSessionRow = SessionHistoryItemDto & {
  assignmentTitle: string;
};

function progressLabel(status: string | undefined): string {
  const s = String(status || "").toLowerCase();
  if (s === "notstarted") return "Chưa làm";
  if (s === "inprogress") return "Đang làm";
  if (s === "submitted") return "Đã nộp";
  if (s === "completed" || s === "graded") return "Đã hoàn thành";
  if (s === "overdue") return "Quá hạn";
  if (s === "abandoned") return "Đã hủy";
  return status || "—";
}

function sessionStatusLabel(status: string | number | undefined): string {
  const s = String(status ?? "").toLowerCase();
  if (s === "0" || s === "active") return "Đang làm";
  if (s === "1" || s === "submitted") return "Đã nộp";
  if (s === "2" || s === "completed") return "Đã hoàn thành";
  if (s === "3" || s === "abandoned") return "Đã hủy";
  return String(status ?? "—");
}

function ctaLabel(status: string | undefined, busy: boolean): string {
  if (busy) return "Đang khởi tạo...";
  const s = String(status || "").toLowerCase();
  if (s === "inprogress") return "Tiếp tục làm bài";
  if (s === "submitted" || s === "completed" || s === "graded") return "Làm lại / Xem workspace";
  return "Làm bài thực hành";
}

function ReportPanel({ state }: { state: ReportState | undefined }) {
  if (!state || state.loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Đang tải kết quả...
      </div>
    );
  }

  if (state.error && !state.report) {
    return <p className="text-xs text-slate-500">{state.error}</p>;
  }

  if (!state.report) {
    return (
      <p className="text-xs text-slate-500">
        Chưa có dữ liệu kết quả. Hãy làm và nộp bài để xem điểm / nhận xét.
      </p>
    );
  }

  const expert = state.report.expertReview;

  return (
    <>
      <div className="flex flex-wrap gap-4 text-sm">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Điểm cuối
          </div>
          <div className="text-lg font-bold text-[#0F2B46]">
            {state.report.finalScore != null ? state.report.finalScore.toFixed(1) : "—"}
          </div>
        </div>
        {state.report.aiFeedback?.suggestedScore != null && (
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              Điểm AI gợi ý
            </div>
            <div className="text-lg font-bold text-slate-700">
              {state.report.aiFeedback.suggestedScore.toFixed(1)}
            </div>
          </div>
        )}
        {expert?.finalScore != null && (
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              Điểm giảng viên
            </div>
            <div className="text-lg font-bold text-emerald-700">{expert.finalScore.toFixed(1)}</div>
          </div>
        )}
      </div>

      {expert ? (
        <div className="space-y-2 pt-2 border-t border-slate-200">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Đánh giá của giảng viên
          </div>
          {expert.overallFeedback ? (
            <p className="text-sm text-slate-700 whitespace-pre-wrap">{expert.overallFeedback}</p>
          ) : (
            <p className="text-xs text-slate-500">
              Giảng viên đã chấm điểm nhưng chưa để lại nhận xét tổng quan.
            </p>
          )}
          {expert.criterionScores?.length > 0 && (
            <ul className="space-y-2 pt-1">
              {expert.criterionScores.map((c) => (
                <li
                  key={c.rubricCriterionId}
                  className="rounded-lg bg-white border border-slate-100 px-3 py-2 text-xs"
                >
                  <div className="flex justify-between gap-2 font-semibold text-slate-800">
                    <span>{c.criterionName || c.criterionCode}</span>
                    <span>
                      {c.score}/{c.maxScore}
                    </span>
                  </div>
                  {c.comment && (
                    <p className="mt-1 text-slate-600 whitespace-pre-wrap">{c.comment}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-amber-700 pt-2 border-t border-slate-200">
          Chưa có đánh giá từ giảng viên cho bài nộp này.
        </p>
      )}
    </>
  );
}

async function fetchReportForSession(sessionId: number): Promise<ReportState> {
  try {
    const submissions = await artifactService.getSessionSubmissions(sessionId);
    const latest = [...(submissions || [])].sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    )[0];

    if (!latest) {
      return {
        submissionId: null,
        report: null,
        loading: false,
        error: "Chưa có bài nộp cho phiên này.",
      };
    }

    const report = await assessmentService.getFinalReport(latest.id).catch(() => null);
    return {
      submissionId: latest.id,
      report,
      loading: false,
      error: report ? null : "Chưa có báo cáo chấm điểm / đánh giá.",
    };
  } catch (err: unknown) {
    return {
      submissionId: null,
      report: null,
      loading: false,
      error: err instanceof Error ? err.message : "Không tải được kết quả.",
    };
  }
}

export function LearnerCohortDetailPage({
  cohort,
  onBack,
  navigate,
}: LearnerCohortDetailPageProps) {
  const { setCurrentSessionId, selectScenarioWorkspace, openSessionWorkspace } = useApp();
  const [assignments, setAssignments] = useState<LearnerAssignmentDto[]>([]);
  const [scenarioNames, setScenarioNames] = useState<Record<number, string>>({});
  const [sessions, setSessions] = useState<CohortSessionRow[]>([]);
  const [scoreBySession, setScoreBySession] = useState<Record<number, CompetencySessionScoreDto>>(
    {}
  );
  const [loading, setLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [startingId, setStartingId] = useState<number | null>(null);
  const [assignmentResults, setAssignmentResults] = useState<Record<number, ReportState>>({});
  const [expandedAssignmentId, setExpandedAssignmentId] = useState<number | null>(null);
  const [sessionResults, setSessionResults] = useState<Record<number, ReportState>>({});
  const [expandedSessionId, setExpandedSessionId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"assignments" | "sessions">("assignments");

  const loadAll = async () => {
    setLoading(true);
    setSessionsLoading(true);
    try {
      const [allAssignments, progress] = await Promise.all([
        assignmentService.getMyAssignments().catch(() => [] as LearnerAssignmentDto[]),
        assessmentService.getCompetencyProgress().catch(() => null),
      ]);

      const cohortAssignments = (allAssignments || []).filter(
        (a) => a.cohortId === cohort.cohortId
      );
      setAssignments(cohortAssignments);

      const scenarioTitles: Record<number, string> = {};
      const versionIds = [
        ...new Set(cohortAssignments.map((item) => item.scenarioVersionId).filter((id) => id > 0)),
      ];
      await Promise.all(
        versionIds.map(async (versionId) => {
          try {
            const context = await catalogService.getScenarioContext(versionId);
            const title = context.scenarioTitle?.trim();
            if (title) scenarioTitles[versionId] = title;
          } catch {
            /* giữ tên bài tập nếu không đọc được kịch bản */
          }
        })
      );
      setScenarioNames(scenarioTitles);

      const exerciseTitle = (item: LearnerAssignmentDto) =>
        scenarioTitles[item.scenarioVersionId]?.trim() || item.title;

      const scoreMap: Record<number, CompetencySessionScoreDto> = {};
      for (const s of progress?.sessions || []) {
        scoreMap[s.sessionId] = s;
      }
      setScoreBySession(scoreMap);

      if (cohortAssignments.length === 0) {
        setSessions([]);
      } else {
        const lists = await Promise.all(
          cohortAssignments.map(async (a) => {
            const items = await simulationService
              .getMySessions({ assignmentId: a.id })
              .catch(() => [] as SessionHistoryItemDto[]);
            return items.map(
              (ses): CohortSessionRow => ({
                ...ses,
                assignmentTitle: exerciseTitle(a),
                assignmentId: ses.assignmentId ?? a.id,
              })
            );
          })
        );

        const seen = new Set<number>();
        const rows: CohortSessionRow[] = [];
        for (const ses of lists.flat()) {
          if (seen.has(ses.id)) continue;
          seen.add(ses.id);
          rows.push(ses);
        }

        rows.sort((a, b) => {
          const at = new Date(a.completedAt || a.submittedAt || a.startedAt).getTime();
          const bt = new Date(b.completedAt || b.submittedAt || b.startedAt).getTime();
          return bt - at;
        });
        setSessions(rows);
      }
    } catch {
      setAssignments([]);
      setSessions([]);
    } finally {
      setLoading(false);
      setSessionsLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [cohort.cohortId]);

  const handleToggleAssignmentResult = async (assignment: LearnerAssignmentDto) => {
    if (expandedAssignmentId === assignment.id) {
      setExpandedAssignmentId(null);
      return;
    }
    setExpandedAssignmentId(assignment.id);
    const existing = assignmentResults[assignment.id];
    if (existing?.report || existing?.loading) return;

    if (!assignment.latestSessionId) {
      setAssignmentResults((prev) => ({
        ...prev,
        [assignment.id]: {
          submissionId: null,
          report: null,
          loading: false,
          error: "Chưa có phiên làm bài để xem kết quả.",
        },
      }));
      return;
    }

    setAssignmentResults((prev) => ({
      ...prev,
      [assignment.id]: {
        submissionId: null,
        report: null,
        loading: true,
        error: null,
      },
    }));
    const next = await fetchReportForSession(assignment.latestSessionId);
    setAssignmentResults((prev) => ({ ...prev, [assignment.id]: next }));
  };

  const handleToggleSessionResult = async (sessionId: number) => {
    if (expandedSessionId === sessionId) {
      setExpandedSessionId(null);
      return;
    }
    setExpandedSessionId(sessionId);
    const existing = sessionResults[sessionId];
    if (existing?.report || existing?.loading) return;

    setSessionResults((prev) => ({
      ...prev,
      [sessionId]: {
        submissionId: null,
        report: null,
        loading: true,
        error: null,
      },
    }));
    const next = await fetchReportForSession(sessionId);
    setSessionResults((prev) => ({ ...prev, [sessionId]: next }));
  };

  const exerciseTitle = (assignment: LearnerAssignmentDto) =>
    scenarioNames[assignment.scenarioVersionId]?.trim() || assignment.title;

  const handleStartAssignment = async (assignment: LearnerAssignmentDto) => {
    setStartingId(assignment.id);
    const title = exerciseTitle(assignment);
    try {
      await selectScenarioWorkspace(assignment.scenarioVersionId, title);
      const open = await simulationService.findOpenSessionForScenario(assignment.scenarioVersionId);
      if (open?.id) {
        await openSessionWorkspace(open.id, open.scenarioVersionId, title);
      } else if (assignment.latestSessionId) {
        await openSessionWorkspace(
          assignment.latestSessionId,
          assignment.scenarioVersionId,
          title
        );
      } else {
        try {
          const started = await assignmentService.startAssignmentSession(assignment.id);
          if (started?.id) {
            await openSessionWorkspace(started.id, assignment.scenarioVersionId, title);
          } else {
            const created = await simulationService.startSession(assignment.scenarioVersionId);
            setCurrentSessionId(created.id);
          }
        } catch {
          const created = await simulationService.startSession(assignment.scenarioVersionId);
          setCurrentSessionId(created.id);
        }
      }
      navigate("simulation");
    } catch {
      navigate("scenarios");
    } finally {
      setStartingId(null);
    }
  };

  const openSessionWorkspaceNav = async (ses: CohortSessionRow) => {
    const title = ses.assignmentTitle || `Phiên #${ses.id}`;
    await selectScenarioWorkspace(ses.scenarioVersionId, title);
    await openSessionWorkspace(ses.id, ses.scenarioVersionId, title);
    navigate("simulation");
  };

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F2B46] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại danh sách lớp
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-[#0F2B46]">
              {cohort.code}
            </span>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{cohort.name}</h1>
          </div>
          {cohort.description && (
            <p className="text-sm text-slate-600 max-w-2xl">{cohort.description}</p>
          )}
          <div className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
            <GraduationCap className="h-4 w-4 text-[#0F2B46]" />
            <span>GV: {cohort.instructorName || `#${cohort.instructorId}`}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading || sessionsLoading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading || sessionsLoading ? "animate-spin" : ""}`}
          />
          Làm mới
        </button>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("assignments")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
            activeTab === "assignments"
              ? "bg-[#0F2B46] text-white shadow-sm"
              : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <BookOpen className="h-4 w-4" />
          Bài tập ({assignments.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("sessions")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
            activeTab === "sessions"
              ? "bg-[#0F2B46] text-white shadow-sm"
              : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <History className="h-4 w-4" />
          Kết quả phiên mô phỏng ({sessions.length})
        </button>
      </div>

      {activeTab === "assignments" && (
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-[#0F2B46]" />
          Bài tập trong lớp ({assignments.length})
        </h2>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang tải bài tập...
          </div>
        ) : assignments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            Chưa có bài tập nào được giao trong lớp này.
          </div>
        ) : (
          <div className="space-y-4">
            {assignments.map((assign) => {
              const result = assignmentResults[assign.id];
              const expanded = expandedAssignmentId === assign.id;
              const busy = startingId === assign.id;

              return (
                <div
                  key={assign.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <h3 className="text-base font-bold text-slate-900">{exerciseTitle(assign)}</h3>
                      {assign.instructions && (
                        <p className="text-xs text-slate-600 line-clamp-3">{assign.instructions}</p>
                      )}
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>
                          Tiến độ:{" "}
                          <strong className="text-slate-700">
                            {progressLabel(assign.progressStatus)}
                          </strong>
                        </span>
                        <span>
                          Lượt: {assign.attemptsUsed}
                          {assign.maxAttempts != null ? `/${assign.maxAttempts}` : ""}
                        </span>
                        {assign.dueAt && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />
                            Hạn: {new Date(assign.dueAt).toLocaleString("vi-VN")}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleAssignmentResult(assign)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {expanded ? "Ẩn kết quả" : "Xem kết quả mới nhất"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStartAssignment(assign)}
                        disabled={busy}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#0F2B46] hover:bg-[#173e63] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white transition cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" />
                        {ctaLabel(assign.progressStatus, busy)}
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 space-y-3">
                      <ReportPanel state={result} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {activeTab === "sessions" && (
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <History className="h-5 w-5 text-[#0F2B46]" />
          Kết quả tất cả phiên mô phỏng ({sessions.length})
        </h2>
        <p className="text-xs text-slate-500">
          Danh sách mọi phiên bạn đã làm trong lớp này (mọi bài tập / scenario), không chỉ phiên mới
          nhất của một bài.
        </p>

        {sessionsLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang tải lịch sử phiên...
          </div>
        ) : sessions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            Chưa có phiên mô phỏng nào trong lớp này.
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((ses) => {
              const score = scoreBySession[ses.id];
              const expanded = expandedSessionId === ses.id;
              const when = ses.completedAt || ses.submittedAt || ses.startedAt;
              const display =
                score?.displayScore ?? score?.expertFinalScore ?? score?.aiSuggestedScore ?? null;

              return (
                <div
                  key={ses.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-mono font-bold text-slate-500">Phiên #{ses.id}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                          {sessionStatusLabel(ses.status)}
                        </span>
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
                          Lần {ses.attemptNo}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{ses.assignmentTitle}</h3>
                      <p className="text-xs text-slate-500">
                        Scenario #{ses.scenarioVersionId}
                        {when ? ` · ${new Date(when).toLocaleString("vi-VN")}` : ""}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                        Điểm
                      </p>
                      <p className="font-mono text-xl font-black text-[#0F2B46]">
                        {display != null ? Math.round(Number(display)) : "—"}
                      </p>
                      <div className="mt-0.5 text-[10px] text-slate-500 space-x-2">
                        {score?.aiSuggestedScore != null && (
                          <span>AI {Math.round(Number(score.aiSuggestedScore))}</span>
                        )}
                        {score?.expertFinalScore != null && (
                          <span>GV {Math.round(Number(score.expertFinalScore))}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleSessionResult(ses.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {expanded ? "Ẩn chi tiết" : "Xem kết quả & đánh giá"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void openSessionWorkspaceNav(ses)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2B46] hover:bg-[#173e63] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      Mở workspace
                    </button>
                  </div>

                  {expanded && (
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 space-y-3">
                      <ReportPanel state={sessionResults[ses.id]} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
