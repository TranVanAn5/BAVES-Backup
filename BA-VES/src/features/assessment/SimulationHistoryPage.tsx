import {
  ArrowLeft,
  ClipboardCheck,
  Eye,
  FolderOpen,
  History,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { toast } from "../../utils/systemToast";
import { systemConfirm } from "../../utils/systemConfirm";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { useApp } from "../../contexts/AppContext";
import type { RouteKey } from "../../types/models";
import {
  assessmentService,
  type AIPracticeFeedbackDto,
  type CompetencySessionScoreDto,
  type FinalSubmissionReportDto,
} from "../../services/assessmentService";
import { catalogService } from "../../services/catalogService";
import { simulationService } from "../../services/simulationService";
import { isSessionCompleted } from "../../utils/sessionStatus";

function splitFeedbackPoints(text: string | null | undefined): string[] {
  const raw = (text || "").trim();
  if (!raw) return [];
  return raw
    .replace(/\((Báo cáo dự phòng[^)]*)\)\s*$/i, "")
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);
}

export function SimulationHistoryPage({ navigate }: { navigate: (route: RouteKey) => void }) {
  const {
    openSessionWorkspace,
    bumpWorkspaceEpoch,
    setCurrentSessionStatus,
    setWorkspaceReturnRoute,
    setHistoryReviewPanel,
    setEventOpen,
  } = useApp();
  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<CompetencySessionScoreDto[]>([]);
  const [titles, setTitles] = useState<Record<number, string>>({});
  const [selected, setSelected] = useState<CompetencySessionScoreDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<AIPracticeFeedbackDto | null>(null);
  const [report, setReport] = useState<FinalSubmissionReportDto | null>(null);
  const [busySessionId, setBusySessionId] = useState<number | null>(null);

  const reload = async () => {
    setLoading(true);
    try {
      const [progress, scenarios] = await Promise.all([
        assessmentService.getCompetencyProgress(),
        catalogService.getScenarios(undefined, true).catch(() => []),
      ]);
      const completed = [...(progress.sessions || [])]
        .filter((s) => isSessionCompleted(s.status) || s.completedAt != null)
        .sort((a, b) => {
          const aTime = new Date(a.completedAt || a.startedAt).getTime();
          const bTime = new Date(b.completedAt || b.startedAt).getTime();
          return bTime - aTime;
        });
      setSessions(completed);

      const map: Record<number, string> = {};
      for (const sc of scenarios || []) {
        const vid = sc.publishedVersionId ?? sc.id;
        if (vid) map[vid] = sc.title;
      }
      setTitles(map);
    } catch (err) {
      console.warn("Không tải được lịch sử mô phỏng:", err);
      setSessions([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Trang lịch sử không phải phiên live — đóng popup biến cố nếu còn sót từ session trước.
    setEventOpen(false);
    setWorkspaceReturnRoute(null);
    setHistoryReviewPanel("interview");
    let cancelled = false;
    (async () => {
      if (!cancelled) await reload();
    })();
    return () => {
      cancelled = true;
    };
  }, [setEventOpen, setWorkspaceReturnRoute, setHistoryReviewPanel]);

  const openDetail = async (ses: CompetencySessionScoreDto) => {
    setSelected(ses);
    setAiFeedback(null);
    setReport(null);
    if (!ses.latestSubmissionId) return;
    setDetailLoading(true);
    try {
      const [fb, rep] = await Promise.all([
        assessmentService.getAiFeedback(ses.latestSubmissionId).catch(() => null),
        assessmentService.getFinalReport(ses.latestSubmissionId).catch(() => null),
      ]);
      setAiFeedback(fb);
      setReport(rep);
    } finally {
      setDetailLoading(false);
    }
  };

  const openReview = async (
    ses: CompetencySessionScoreDto,
    panel: "brief" | "interview" | "artifacts" | "assessment" | "expert"
  ) => {
    const title = titles[ses.scenarioVersionId] || `Kịch bản #${ses.scenarioVersionId}`;
    setBusySessionId(ses.sessionId);
    try {
      setEventOpen(false);
      setWorkspaceReturnRoute("simulation-history");
      setHistoryReviewPanel(panel);
      await openSessionWorkspace(ses.sessionId, ses.scenarioVersionId, title);
      setCurrentSessionStatus(ses.status ?? "Completed");
      navigate("simulation-review");
    } finally {
      setBusySessionId(null);
    }
  };

  const openWorkspaceReadOnly = async (ses: CompetencySessionScoreDto) => {
    await openReview(ses, "interview");
  };

  const openArtifactsReview = async (ses: CompetencySessionScoreDto) => {
    await openReview(ses, "artifacts");
  };

  const handleReopen = async (ses: CompetencySessionScoreDto) => {
    if (
      !(await systemConfirm(
        "Làm lại phiên này? Trạng thái sẽ chuyển về đang làm — bạn có thể chat và chỉnh sửa docs/artifacts.",
        { title: "Làm lại phiên", confirmLabel: "Làm lại" }
      ))
    ) {
      return;
    }
    const title = titles[ses.scenarioVersionId] || `Kịch bản #${ses.scenarioVersionId}`;
    setBusySessionId(ses.sessionId);
    try {
      const updated = await simulationService.reopenSession(ses.sessionId);
      setCurrentSessionStatus(updated.status ?? "Active");
      setWorkspaceReturnRoute(null);
      setEventOpen(false);
      bumpWorkspaceEpoch();
      await openSessionWorkspace(ses.sessionId, ses.scenarioVersionId, title);
      setSelected(null);
      navigate("simulation");
      void reload();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      toast.alert(`Không mở lại được phiên: ${message}`);
    } finally {
      setBusySessionId(null);
    }
  };

  const selectedTitle = selected
    ? titles[selected.scenarioVersionId] || `Kịch bản #${selected.scenarioVersionId}`
    : "";

  const overallPoints = useMemo(
    () => splitFeedbackPoints(aiFeedback?.overallFeedback || report?.aiFeedback?.overallFeedback),
    [aiFeedback, report]
  );

  return (
    <>
      <PageHeader
        eyebrow="Lịch sử mô phỏng · Đã nghiệm thu"
        title="Các kịch bản bạn đã hoàn thành"
        description="Xem lại kết quả, mở workspace chỉ-xem, hoặc Làm lại để chỉnh sửa tiếp."
        actions={
          <Button
            variant="secondary"
            onClick={() => navigate("progress")}
            className="gap-2 border-slate/20 text-xs font-semibold text-navy"
          >
            <ArrowLeft size={14} /> Về Hồ sơ
          </Button>
        }
      />

      <Card className="border-slate/15 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History size={16} className="text-navy" />
            <h2 className="text-sm font-bold text-navy">Danh sách phiên đã nghiệm thu</h2>
          </div>
          <Badge tone="navy">{sessions.length} phiên</Badge>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate">
            <Loader2 size={16} className="animate-spin" /> Đang tải lịch sử…
          </div>
        ) : sessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate/25 bg-mist/20 px-4 py-12 text-center">
            <ClipboardCheck className="mx-auto text-slate/45" size={32} />
            <p className="mt-3 text-sm font-semibold text-navy">Chưa có phiên nghiệm thu</p>
            <p className="mt-1 text-xs text-slate">
              Sau khi Nộp bài nghiệm thu, phiên Completed sẽ xuất hiện tại đây.
            </p>
            <Button
              onClick={() => navigate("progress")}
              variant="secondary"
              className="mt-4 gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft size={14} /> Quay lại Hồ sơ
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((ses) => {
              const title = titles[ses.scenarioVersionId] || `Kịch bản #${ses.scenarioVersionId}`;
              const expertDone = ses.expertFinalScore != null;
              const when = ses.completedAt || ses.startedAt;
              const busy = busySessionId === ses.sessionId;
              return (
                <div
                  key={ses.sessionId}
                  className="rounded-xl border border-slate/15 bg-[#f8fafc] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] font-bold text-brass">
                          Phiên #{ses.sessionId}
                        </span>
                        <Badge tone="green">Đã nghiệm thu</Badge>
                        {expertDone ? (
                          <Badge tone="navy">Expert đã chốt</Badge>
                        ) : (
                          <Badge tone="amber">Chưa Expert chấm</Badge>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-sm font-bold text-navy">{title}</h3>
                      <p className="mt-1 text-[11px] text-slate">
                        Lần thử {ses.attemptNo}
                        {when ? ` · ${new Date(when).toLocaleString("vi-VN")}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate">
                        Điểm hiển thị
                      </p>
                      <p className="font-mono text-xl font-black text-navy">
                        {ses.displayScore != null ? Math.round(Number(ses.displayScore)) : "—"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void openDetail(ses)}
                      className="gap-1.5 text-xs font-semibold"
                    >
                      <Eye size={13} /> Xem kết quả
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void openArtifactsReview(ses)}
                      disabled={busy}
                      className="gap-1.5 bg-navy text-xs font-semibold text-white"
                    >
                      {busy ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <FolderOpen size={13} />
                      )}
                      Xem artifacts
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void openWorkspaceReadOnly(ses)}
                      disabled={busy}
                      className="gap-1.5 text-xs font-semibold"
                    >
                      Xem phỏng vấn
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleReopen(ses)}
                      disabled={busy}
                      className="gap-1.5 border-amber-200 bg-amber-50 text-xs font-semibold text-amber-950"
                    >
                      <RefreshCw size={13} className={busy ? "animate-spin" : ""} />
                      Làm lại
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {selected ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132d49]/50 p-4 backdrop-blur-xs"
          onClick={() => setSelected(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#d9e4ec] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#e2e9ef] bg-[#f8fafc] px-5 py-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate">
                  Kết quả nghiệm thu · Phiên #{selected.sessionId}
                </p>
                <h3 className="mt-1 text-sm font-bold text-navy">{selectedTitle}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-slate hover:bg-[#eaf1f7] hover:text-navy"
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate/15 bg-mist/20 p-3 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate">Hiển thị</p>
                  <p className="mt-1 font-mono text-2xl font-black text-navy">
                    {selected.displayScore != null
                      ? Math.round(Number(selected.displayScore))
                      : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate/15 p-3 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate">AI</p>
                  <p className="mt-1 font-mono text-2xl font-black text-navy">
                    {selected.aiSuggestedScore != null
                      ? Math.round(Number(selected.aiSuggestedScore))
                      : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate/15 p-3 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate">Expert</p>
                  <p className="mt-1 font-mono text-2xl font-black text-navy">
                    {selected.expertFinalScore != null
                      ? Math.round(Number(selected.expertFinalScore))
                      : "—"}
                  </p>
                </div>
              </div>

              {detailLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate">
                  <Loader2 size={16} className="animate-spin" /> Đang tải báo cáo…
                </div>
              ) : (
                <>
                  <section className="rounded-xl border border-slate/15 p-4">
                    <h4 className="text-[11px] font-bold uppercase tracking-wide text-navy">
                      Nhận xét tổng thể
                    </h4>
                    {overallPoints.length > 0 ? (
                      <ol className="mt-3 space-y-2.5">
                        {overallPoints.map((point, idx) => (
                          <li key={idx} className="flex gap-2.5 text-xs leading-6 text-slate">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-navy text-[10px] font-bold text-white">
                              {idx + 1}
                            </span>
                            <span>{point}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="mt-2 text-xs text-slate">
                        Chưa có nhận xét tổng thể chi tiết cho bài nộp này.
                      </p>
                    )}
                  </section>

                  <section className="rounded-xl border border-slate/15 p-4">
                    <h4 className="text-[11px] font-bold uppercase tracking-wide text-navy">
                      Điểm theo tiêu chí
                    </h4>
                    <div className="mt-3 space-y-3">
                      {(aiFeedback?.criterionScores || report?.aiFeedback?.criterionScores || [])
                        .length > 0 ? (
                        (aiFeedback?.criterionScores || report?.aiFeedback?.criterionScores || []).map(
                          (crit) => {
                            const pct =
                              crit.maxScore > 0
                                ? Math.round((Number(crit.score) / Number(crit.maxScore)) * 100)
                                : 0;
                            return (
                              <div
                                key={crit.rubricCriterionId}
                                className="rounded-lg border border-slate/10 bg-white p-3"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <strong className="text-xs text-navy">
                                    {crit.criterionName} ({crit.criterionCode})
                                  </strong>
                                  <span className="font-mono text-xs font-bold text-navy">
                                    {crit.score}/{crit.maxScore}
                                  </span>
                                </div>
                                <div className="mt-2">
                                  <ProgressBar value={pct} />
                                </div>
                                {crit.comment ? (
                                  <p className="mt-2 line-clamp-3 text-[11px] leading-5 text-slate">
                                    {crit.comment}
                                  </p>
                                ) : null}
                              </div>
                            );
                          }
                        )
                      ) : (
                        <p className="text-xs text-slate">Chưa có điểm rubric chi tiết.</p>
                      )}
                    </div>
                  </section>
                </>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[#e2e9ef] bg-[#f8fafc] px-5 py-3">
              <Button variant="secondary" size="sm" onClick={() => setSelected(null)}>
                Đóng
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void openArtifactsReview(selected)}
                className="gap-1.5"
              >
                <FolderOpen size={13} /> Xem artifacts
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void openWorkspaceReadOnly(selected)}
                className="gap-1.5"
              >
                Xem phỏng vấn
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleReopen(selected)}
                className="gap-1.5 border-amber-200 bg-amber-50 text-amber-950"
              >
                <RefreshCw size={13} /> Làm lại
              </Button>
              <Button size="sm" onClick={() => navigate("progress")} className="gap-1.5">
                <ArrowLeft size={13} /> Về Hồ sơ
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
