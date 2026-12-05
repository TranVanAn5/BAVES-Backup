import { useEffect, useState } from "react";
import { Award, CalendarPlus, ClipboardCheck, Loader2, MessageSquare, UserCheck } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ReadableProse } from "../../components/common/ReadableProse";
import { useApp } from "../../contexts/AppContext";
import type { RouteKey } from "../../types/models";
import {
  assessmentService,
  type FinalSubmissionReportDto,
  type HumanReviewDto,
} from "../../services/assessmentService";
import { artifactService } from "../../services/artifactService";

const BOOKING_CREATE_INTENT_KEY = "ba-ves.booking.openCreate";

function goToBooking(navigate: (route: RouteKey) => void, openCreate: boolean) {
  try {
    if (openCreate) sessionStorage.setItem(BOOKING_CREATE_INTENT_KEY, "1");
    else sessionStorage.removeItem(BOOKING_CREATE_INTENT_KEY);
  } catch {
    /* ignore */
  }
  navigate("booking");
}

function QuickBookingCta({
  navigate,
  compact = false,
}: {
  navigate: (route: RouteKey) => void;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <Button
        size="sm"
        onClick={() => goToBooking(navigate, true)}
        className="h-8 gap-1.5 bg-emerald-600 px-3 text-[11px] font-bold text-white hover:bg-emerald-700"
      >
        <CalendarPlus size={13} />
        Đặt lịch nhanh
      </Button>
    );
  }

  return (
    <Card className="border-emerald-200 bg-gradient-to-r from-emerald-50 to-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquare size={16} className="text-emerald-700" />
            <h3 className="text-sm font-bold text-navy">Đặt lịch cố vấn 1-on-1</h3>
          </div>
          <p className="mt-1 text-xs leading-5 text-slate">
            Trao đổi nhanh với chuyên gia về nhận xét vừa chấm — làm rõ điểm yếu và hướng cải thiện.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => goToBooking(navigate, true)}
            className="gap-1.5 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <CalendarPlus size={14} />
            Đặt lịch ngay
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => goToBooking(navigate, false)}
            className="gap-1.5 border-emerald-200 text-xs font-bold text-emerald-900"
          >
            Sang trang Đặt lịch
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function ExpertGradingReviewPanel({
  navigate,
}: {
  navigate: (route: RouteKey) => void;
}) {
  const { currentSessionId, currentSubmissionId, setCurrentSubmissionId } = useApp();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<FinalSubmissionReportDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      setReport(null);
      try {
        if (!currentSessionId) {
          if (!cancelled) {
            setError("Chưa chọn phiên để xem điểm chuyên gia.");
          }
          return;
        }

        // Luôn resolve theo phiên hiện tại — không tin currentSubmissionId từ phiên khác.
        const list = await artifactService.getSessionSubmissions(currentSessionId);
        const latest = [...list].sort(
          (a, b) =>
            new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime() || b.id - a.id
        )[0];
        const submissionId =
          currentSubmissionId && list.some((s) => s.id === currentSubmissionId)
            ? currentSubmissionId
            : latest?.id ?? null;

        if (submissionId !== currentSubmissionId && !cancelled) {
          setCurrentSubmissionId(submissionId);
        }

        if (!submissionId) {
          if (!cancelled) {
            setError("Chưa có bài nộp nghiệm thu để xem điểm chuyên gia.");
          }
          return;
        }

        const data = await assessmentService.getFinalReport(submissionId);
        if (cancelled) return;
        if (data.sessionId !== currentSessionId) {
          setReport(null);
          setError("Dữ liệu chấm không khớp phiên đang xem. Thử tải lại.");
          return;
        }
        setReport(data);
      } catch (err) {
        if (!cancelled) {
          setReport(null);
          setError(err instanceof Error ? err.message : "Không tải được kết quả chuyên gia.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentSessionId, currentSubmissionId, setCurrentSubmissionId]);

  const expert: HumanReviewDto | null | undefined = report?.expertReview;

  if (loading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center gap-2 text-sm text-slate">
        <Loader2 size={16} className="animate-spin" />
        Đang tải kết quả chuyên gia…
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Card className="border-dashed border-slate/25 bg-slate-50 p-6 text-center text-sm text-slate">
          {error}
        </Card>
        <QuickBookingCta navigate={navigate} />
      </div>
    );
  }

  if (!expert) {
    return (
      <div className="space-y-4">
        <Card className="border-dashed border-amber-200 bg-amber-50/60 p-6 text-center">
          <UserCheck className="mx-auto text-amber-700" size={22} />
          <p className="mt-3 text-sm font-bold text-navy">Chưa có điểm từ chuyên gia</p>
          <p className="mt-1 text-xs leading-5 text-slate">
            Khi chuyên gia hoàn tất chấm hồ sơ, điểm từng tiêu chí và nhận xét tổng thể sẽ hiện tại tab này.
          </p>
          <p className="mt-3 text-[11px] text-slate">
            Trạng thái bài nộp: <strong className="text-navy">{report?.status || "—"}</strong>
            {report?.submissionId ? ` · #${report.submissionId}` : ""}
          </p>
        </Card>
        <QuickBookingCta navigate={navigate} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate">
            Expert chấm · Hồ sơ nghiệm thu
          </p>
          <h2 className="mt-1 text-base font-bold text-navy">Kết quả chấm của chuyên gia</h2>
          <p className="mt-1 text-xs text-slate">
            Phiên #{report?.sessionId ?? currentSessionId ?? "—"}
            {report?.submissionId ? ` · Bài nộp #${report.submissionId}` : ""}
            {expert.reviewedAt
              ? ` · ${new Date(expert.reviewedAt).toLocaleString("vi-VN")}`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="green">Đã chấm</Badge>
          <QuickBookingCta navigate={navigate} compact />
        </div>
      </div>

      <QuickBookingCta navigate={navigate} />

      <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
        <Card className="border-emerald-200 bg-emerald-50/70 p-5 text-center">
          <Award className="mx-auto text-emerald-700" size={22} />
          <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-emerald-900">
            Điểm chuyên gia
          </p>
          <p className="mt-1 font-mono text-3xl font-bold text-navy">
            {Math.round(Number(expert.finalScore))}
            <span className="text-base text-slate">/100</span>
          </p>
        </Card>

        <Card className="border-slate/15 p-5">
          <div className="flex items-center gap-2">
            <ClipboardCheck size={16} className="text-navy" />
            <h3 className="text-sm font-bold text-navy">Nhận xét tổng thể</h3>
          </div>
          <div className="mt-3 text-xs leading-5 text-slate-800">
            {expert.overallFeedback ? (
              <ReadableProse text={expert.overallFeedback} lineClassName="text-slate-800" />
            ) : (
              <p className="italic text-slate">Chuyên gia chưa để lại nhận xét tổng thể.</p>
            )}
          </div>
        </Card>
      </div>

      <Card className="border-slate/15 p-5">
        <h3 className="text-sm font-bold text-navy">Điểm theo tiêu chí rubric</h3>
        {(expert.criterionScores?.length ?? 0) === 0 ? (
          <p className="mt-3 text-xs text-slate">Không có điểm từng tiêu chí.</p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {expert.criterionScores.map((item) => (
              <div
                key={`${item.rubricCriterionId}-${item.criterionCode}`}
                className="rounded-xl border border-slate/15 bg-[#f8fafc] px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-navy">
                    <span className="font-mono text-[#2f638c]">{item.criterionCode}</span>
                    {" · "}
                    {item.criterionName}
                  </p>
                  <span className="font-mono text-xs font-bold text-navy">
                    {Number(item.score).toFixed(1)}/{Number(item.maxScore).toFixed(0)}
                  </span>
                </div>
                {(item.knowledgeAreaCode || item.babokTaskCode) && (
                  <p className="mt-1 text-[10px] font-semibold text-slate">
                    {[item.knowledgeAreaCode, item.babokTaskCode].filter(Boolean).join(" · ")}
                  </p>
                )}
                {item.comment ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-5 text-slate-800">
                    {item.comment}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
