import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import {
  simulationService,
  type SprintBoardDto,
  type SprintReviewTurnDto,
} from "../../services/simulationService";
import { useApp } from "../../contexts/AppContext";

type GateProps = {
  sessionId: number;
  onBoardChange?: (board: SprintBoardDto) => void;
  onReviewed?: (result: SprintReviewTurnDto, board: SprintBoardDto) => void;
  onOpenArtifacts?: () => void;
};

function normalizeStatus(status: string | null | undefined) {
  return (status || "").trim().toLowerCase();
}

function readErrorMessage(err: unknown) {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string") return err;
  return "Không đánh giá được sprint.";
}

export function SprintGateBar({
  sessionId,
  onBoardChange,
  onReviewed,
  onOpenArtifacts,
}: GateProps) {
  const { isWorkspaceReadOnly } = useApp();
  const [board, setBoard] = useState<SprintBoardDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewModal, setReviewModal] = useState<SprintReviewTurnDto | null>(null);
  const onBoardChangeRef = useRef(onBoardChange);
  const onReviewedRef = useRef(onReviewed);
  onBoardChangeRef.current = onBoardChange;
  onReviewedRef.current = onReviewed;

  const load = useCallback(async () => {
    try {
      const next = await simulationService.getSprintBoard(sessionId);
      setBoard(next);
      onBoardChangeRef.current?.(next);
      setError(null);
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được lộ trình sprint.");
      return null;
    }
  }, [sessionId]);

  useEffect(() => {
    setReviewModal(null);
    setError(null);
    setBusy(false);
    void load();
    const timer = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const runReview = async () => {
    if (!board || busy) return;
    const current =
      board.sprints.find((sprint) => sprint.sprintNo === board.currentSprintNo) ?? board.sprints[0];
    if (!current || normalizeStatus(current.status) === "finalized" || board.projectFinalized) {
      return;
    }

    const missing = current.missingTemplateCodes ?? [];
    if (missing.length > 0) {
      setError(
        `Chưa nộp đủ Docs bắt buộc của Sprint ${current.sprintNo}: ${missing.join(", ")}. Nộp trên Docs rồi thử lại.`
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await simulationService.reviewSprint(sessionId, current.sprintNo, "", true);
      const next = await load();
      // Always show result sheet when AI returned a chair reply — do not rely only on
      // status===finalized (partial responses used to skip the modal entirely).
      if (result.chairReply || normalizeStatus(result.status) === "finalized") {
        setReviewModal(result);
      } else {
        setError("AI chưa trả kết quả Review. Thử lại Review Sprint.");
      }
      if (next) onReviewedRef.current?.(result, next);
    } catch (err) {
      setError(readErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!board) {
    return error ? <p className="px-3 py-2 text-xs font-semibold text-rose-700">{error}</p> : null;
  }

  const current = board.sprints.find((sprint) => sprint.sprintNo === board.currentSprintNo) ?? board.sprints[0];
  const missingCodes = current?.missingTemplateCodes ?? [];
  const missingCount = missingCodes.length;
  const docsComplete = missingCount === 0;

  return (
    <>
      <section className="border-b border-slate/15 bg-white px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate">
              Sprint {board.currentSprintNo}/{board.totalSprints}
              {board.projectFinalized
                ? " · Đã hoàn tất"
                : board.isOverdue
                  ? " · Đã trễ hạn"
                  : normalizeStatus(current?.status) === "finalized"
                    ? " · Đã đánh giá"
                    : " · Đang mô phỏng"}
            </p>
            <p className="truncate text-xs font-semibold text-navy">{current?.name}</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {board.sprints.map((sprint) => (
                <span
                  key={sprint.sprintNo}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    sprint.sprintNo === board.currentSprintNo
                      ? "bg-navy text-white"
                      : normalizeStatus(sprint.status) === "finalized"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate"
                  }`}
                >
                  {sprint.sprintNo}. {sprint.name.replace(/^Sprint\s*\d+\s*:\s*/i, "")}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!board.projectFinalized && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                  board.isOverdue ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-700"
                }`}
              >
                <Clock3 size={13} />
                {board.isOverdue
                  ? "Hết thời gian sprint"
                  : current?.durationValue
                    ? `Thời hạn ${current.durationValue} ${
                        current.durationUnit === "days" ? "ngày" : "tuần"
                      }`
                    : board.minutesRemaining != null
                      ? `Còn ~${Math.ceil((board.minutesRemaining || 0) / (60 * 24))} ngày`
                      : "Theo thời hạn sprint"}
              </span>
            )}
            {!board.projectFinalized &&
              normalizeStatus(current?.status) !== "finalized" &&
              !isWorkspaceReadOnly && (
              <Button
                type="button"
                size="sm"
                onClick={() => void runReview()}
                disabled={busy || !docsComplete}
                className="gap-1.5"
                title={
                  docsComplete
                    ? "Chấm sprint với các Docs đã nộp"
                    : `Nộp đủ Docs trước khi Review: ${missingCodes.join(", ")}`
                }
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {busy ? "AI đang đánh giá..." : "Review Sprint"}
              </Button>
            )}
            {isWorkspaceReadOnly ? (
              <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                Chỉ xem · Đã nghiệm thu
              </span>
            ) : null}
          </div>
        </div>

        {error && <p className="mt-2 text-xs font-semibold text-rose-700">{error}</p>}
      </section>

      {reviewModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy-deep/60 p-4 backdrop-blur-sm">
          <Card className="w-full max-w-2xl overflow-hidden shadow-2xl">
            <div className="flex items-start justify-between border-b border-emerald-200/60 bg-emerald-50 px-5 py-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-10 w-10 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
                  <CheckCircle2 size={20} />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                    Kết quả đánh giá AI
                  </p>
                  <h2 className="mt-0.5 text-lg font-bold text-navy">
                    Đã đánh giá Sprint {reviewModal.sprintNo}
                  </h2>
                  {reviewModal.chairSpeakerName && (
                    <p className="mt-1 text-xs text-slate">
                      Phản biện: {reviewModal.chairSpeakerName}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewModal(null)}
                className="rounded-lg p-1.5 text-slate hover:bg-white/80 hover:text-navy"
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            <div className="max-h-[min(60vh,480px)] overflow-y-auto px-5 py-4">
              <p className="whitespace-pre-wrap text-sm leading-6 text-navy">{reviewModal.chairReply}</p>

              {reviewModal.priorSprintReassessment && (
                <div className="mt-3 rounded-lg border border-brass/30 bg-brass/5 px-3 py-2 text-xs leading-5 text-navy">
                  <p className="font-bold text-brass">
                    So sánh với Sprint {reviewModal.priorSprintReassessment.sprintNo}
                  </p>
                  <p className="mt-1 text-slate-800">
                    {reviewModal.priorSprintReassessment.notes ||
                      (reviewModal.priorSprintReassessment.improved
                        ? "Bản mang sang có dấu hiệu cải thiện so với sprint trước."
                        : "Bản mang sang vẫn còn tồn đọng so với sprint trước.")}
                  </p>
                </div>
              )}

              {(reviewModal.improvementNotes?.length ?? 0) > 0 && (
                <div className="mt-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate">
                    Điểm yếu & hướng cải thiện
                  </p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-800">
                    {reviewModal.improvementNotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="mt-4 rounded-lg border border-slate/10 bg-slate-50 px-3 py-2 text-[11px] leading-5 text-slate">
                Từ Sprint 2: hội đồng chấm cả DEL mới và DEL sprint trước (bản nộp mới nhất). Nội dung đã lưu trong hồ sơ.
              </p>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate/10 bg-white px-5 py-3">
              <Button variant="secondary" onClick={() => setReviewModal(null)}>
                Tiếp tục phỏng vấn
              </Button>
              {onOpenArtifacts && (
                <Button
                  onClick={() => {
                    setReviewModal(null);
                    onOpenArtifacts();
                  }}
                >
                  Xem hồ sơ đánh giá →
                </Button>
              )}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
