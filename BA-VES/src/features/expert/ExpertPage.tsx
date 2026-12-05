import { useState, useEffect, type ReactNode } from "react";
import {
  CalendarCheck2,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  MessageSquare,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { useApp } from "../../contexts/AppContext";
import { PageHeader } from "../../components/common/PageHeader";
import { Button } from "../../components/ui/Button";
import { assessmentService, type ReviewRequestDto } from "../../services/assessmentService";
import {
  bookingService,
  normalizeBookingStatus,
  isActiveBookingStatus,
  getBookingSessionWindow,
  type ExpertBookingDto,
} from "../../services/bookingService";
import { scenarioAuthoringService } from "../../services/scenarioAuthoringService";
import { ReviewCaseDossierModal } from "../instructor/components/ReviewCaseDossierModal";
import { ScenarioApprovalTab } from "./ScenarioApprovalTab";
import { ExpertStandardsTab } from "./ExpertStandardsTab";
import { ExpertOverviewTab } from "./ExpertOverviewTab";
import { BookingChatRoomModal } from "../booking/BookingChatRoomModal";
import { ExpertAvailabilityPanel } from "./ExpertAvailabilityPanel";
import { classNames } from "../../utils/format";
import { onRealtime, RealtimeEvents } from "../../services/realtimeClient";

type ExpertTabId = "overview" | "approvals" | "reviews" | "bookings" | "rubrics";
const VALID_TABS: ExpertTabId[] = ["overview", "approvals", "reviews", "bookings", "rubrics"];

type BookingFilter = "ALL" | "PENDING" | "CONFIRMED" | "INPROGRESS" | "COMPLETED" | "CANCELLED";
type BookingSubTab = "setup" | "inbox";

function learnerInitials(name?: string | null) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return "HV";
}

export function ExpertPage() {
  const { expertTab, setExpertTab } = useApp();
  const activeTab = VALID_TABS.includes(expertTab as ExpertTabId)
    ? (expertTab as ExpertTabId)
    : "overview";

  const [reviewRequests, setReviewRequests] = useState<ReviewRequestDto[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [selectedReviewId, setSelectedReviewId] = useState<number | null>(null);
  const [selectedReviewStatus, setSelectedReviewStatus] = useState<string | null>(null);
  const [reviewSearch, setReviewSearch] = useState("");
  const [reviewFilter, setReviewFilter] = useState<"ALL" | "PENDING" | "REVIEWED">("ALL");

  const [bookings, setBookings] = useState<ExpertBookingDto[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<number | null>(null);
  const [bookingFilter, setBookingFilter] = useState<BookingFilter>("ALL");
  const [bookingSubTab, setBookingSubTab] = useState<BookingSubTab>("setup");
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [bookingNotice, setBookingNotice] = useState<string | null>(null);

  const [pendingScenarioApprovals, setPendingScenarioApprovals] = useState(0);
  const [rubricCount, setRubricCount] = useState(0);
  const [babokTaskCount, setBabokTaskCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const loadReviews = async () => {
    setLoadingReviews(true);
    try {
      // queue = Pending chưa nhận; mine = đã Accept/đang chấm/đã xong của expert hiện tại
      const [queue, mine] = await Promise.all([
        assessmentService.getReviewRequests("queue"),
        assessmentService.getReviewRequests("mine"),
      ]);
      const byId = new Map<number, ReviewRequestDto>();
      for (const item of [...(queue || []), ...(mine || [])]) {
        byId.set(item.id, item);
      }
      setReviewRequests(
        Array.from(byId.values()).sort(
          (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
        )
      );
    } catch (err) {
      console.warn("Could not load expert review requests:", err);
    } finally {
      setLoadingReviews(false);
    }
  };

  const loadBookings = async () => {
    setLoadingBookings(true);
    try {
      const res = await bookingService.getExpertBookings();
      setBookings(
        (res || []).map((b) => ({
          ...b,
          status: normalizeBookingStatus(b.status),
        }))
      );
    } catch (err) {
      console.warn("Could not load expert bookings:", err);
    } finally {
      setLoadingBookings(false);
    }
  };

  const loadScenarioQueue = async () => {
    try {
      const queue = await scenarioAuthoringService.listReviewQueue();
      setPendingScenarioApprovals((queue || []).length);
    } catch {
      setPendingScenarioApprovals(0);
    }
  };

  const loadStandardsCounts = async () => {
    try {
      const [rubrics, tasks] = await Promise.all([
        assessmentService.getRubrics(),
        assessmentService.getBabokTasks(),
      ]);
      const published = (rubrics || []).filter(
        (r) => r.status === "Published" || r.status === 1 || String(r.status).toLowerCase() === "published"
      );
      setRubricCount(published.length);
      setBabokTaskCount((tasks || []).length);
    } catch {
      /* ignore */
    }
  };

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadReviews(), loadBookings(), loadScenarioQueue(), loadStandardsCounts()]);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    const openScheduledView = () => {
      const view = sessionStorage.getItem("baves_expert_booking_view");
      if (view !== "inbox" && view !== "setup") return;
      sessionStorage.removeItem("baves_expert_booking_view");
      setExpertTab("bookings");
      setBookingSubTab(view);
      if (view === "inbox") void loadBookings();
    };
    openScheduledView();
    window.addEventListener("baves-expert-booking-view", openScheduledView);
    return () => window.removeEventListener("baves-expert-booking-view", openScheduledView);
  }, []);

  useEffect(() => {
    void refreshAll();
    const unsubs = [
      onRealtime(RealtimeEvents.ReviewUpdated, () => void loadReviews()),
      onRealtime(RealtimeEvents.BookingUpdated, () => void loadBookings()),
      onRealtime(RealtimeEvents.BookingChatMessage, () => void loadBookings()),
      onRealtime(RealtimeEvents.AvailabilityUpdated, () => {
        /* ExpertAvailabilityPanel tự reload qua prop/parent — inbox booking cũng refresh */
        void loadBookings();
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const filteredReviews = reviewRequests.filter((req) => {
    const searchLow = reviewSearch.toLowerCase();
    const matchesSearch =
      `REQ-${req.id}`.toLowerCase().includes(searchLow) ||
      (req.learnerName || `Học viên #${req.learnerId}`).toLowerCase().includes(searchLow) ||
      (req.requestNote || "").toLowerCase().includes(searchLow);
    if (!matchesSearch) return false;
    if (reviewFilter === "ALL") return true;
    if (reviewFilter === "PENDING") {
      const status = req.status.toLowerCase();
      return status.includes("pending") || status.includes("accepted");
    }
    if (reviewFilter === "REVIEWED") return req.status.toLowerCase().includes("completed");
    return true;
  });

  const filteredBookings = bookings.filter((b) => {
    if (bookingFilter === "ALL") return true;
    return b.status.toUpperCase() === bookingFilter;
  });

  const handleCancelBooking = async (b: ExpertBookingDto) => {
    if (!b.canExpertReschedule) {
      setBookingNotice(
        b.expertRescheduleUsed
          ? `Booking #${b.id}: đã dùng quyền đổi/hủy 1 lần.`
          : `Booking #${b.id}: chỉ hủy/đổi trước ≥2 giờ.`
      );
      return;
    }
    const reason = window.prompt("Lý do hủy (không bắt buộc). Học viên sẽ được hoàn credit:");
    if (reason === null) return;
    setCancellingId(b.id);
    setBookingNotice(null);
    try {
      await bookingService.cancelBooking(b.id, reason.trim() || undefined);
      setBookingNotice(`Đã hủy lịch #${b.id}. Credit đã hoàn cho học viên.`);
      await loadBookings();
    } catch (err) {
      setBookingNotice(err instanceof Error ? err.message : "Không hủy được lịch.");
    } finally {
      setCancellingId(null);
    }
  };

  const handleRescheduleBooking = async (b: ExpertBookingDto) => {
    if (!b.canExpertReschedule) {
      setBookingNotice(
        b.expertRescheduleUsed
          ? `Booking #${b.id}: đã đổi lịch 1 lần — không đổi thêm.`
          : `Booking #${b.id}: chỉ đổi lịch trước ≥2 giờ.`
      );
      return;
    }
    const reason = window.prompt(
      "Đổi lịch (≥2 giờ trước, tối đa 1 lần). Learner sẽ nhận thông báo đặt lại slot bạn chắc chắn tham gia được. Lý do:"
    );
    if (reason === null) return;
    setCancellingId(b.id);
    setBookingNotice(null);
    try {
      await bookingService.rescheduleByExpert(b.id, reason.trim() || undefined);
      setBookingNotice(
        `Đã yêu cầu đặt lại lịch #${b.id}. Learner đã được thông báo và hoàn credit.`
      );
      await loadBookings();
    } catch (err) {
      setBookingNotice(err instanceof Error ? err.message : "Không đổi được lịch.");
    } finally {
      setCancellingId(null);
    }
  };

  const pendingReviewsCount = reviewRequests.filter((r) => {
    const status = r.status.toLowerCase();
    return status.includes("pending") || status.includes("accepted");
  }).length;
  const completedReviewsCount = reviewRequests.filter((r) =>
    r.status.toLowerCase().includes("completed")
  ).length;
  const activeBookingsCount = bookings.filter((b) => isActiveBookingStatus(b.status)).length;

  const tabHeaders: Record<ExpertTabId, { title: string; description?: string; actions?: ReactNode }> = {
    overview: {
      title: "Tổng quan",
      description: "Xem việc cần làm: duyệt kịch bản, chấm hồ sơ và lịch hẹn.",
      actions: (
        <Button
          variant="secondary"
          onClick={() => void refreshAll()}
          className="gap-1.5 border-navy/20 bg-white text-xs font-semibold text-navy"
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          Làm mới
        </Button>
      ),
    },
    approvals: {
      title: "Duyệt kịch bản",
      description: "Xử lý hàng đợi chờ duyệt và xem lại các kịch bản bạn đã duyệt/từ chối.",
    },
    reviews: {
      title: "Chấm hồ sơ",
      description: "Chấm điểm và góp ý bài nộp của học viên.",
      actions: (
        <Button
          variant="secondary"
          onClick={() => void loadReviews()}
          className="gap-1.5 border-navy/20 bg-white text-xs font-semibold text-navy"
        >
          <RefreshCw size={14} className={loadingReviews ? "animate-spin" : ""} />
          Làm mới
        </Button>
      ),
    },
    bookings: {
      title: "Lịch hẹn",
      description: undefined,
      actions: (
        <Button
          variant="secondary"
          onClick={() => {
            if (bookingSubTab === "inbox") void loadBookings();
          }}
          className="gap-1.5 border-navy/20 bg-white text-xs font-semibold text-navy h-8 px-3"
        >
          <RefreshCw size={13} className={loadingBookings ? "animate-spin" : ""} />
          Làm mới
        </Button>
      ),
    },
    rubrics: {
      title: "Tiêu chí chấm",
      description: undefined,
    },
  };

  const header = tabHeaders[activeTab];

  return (
    <div
      className={`flex h-full min-h-0 w-full flex-1 flex-col ${
        activeTab === "bookings"
          ? "gap-1.5 overflow-hidden"
          : activeTab === "rubrics"
            ? "gap-1.5 overflow-auto"
            : "gap-3 overflow-auto"
      }`}
    >
      <div className="shrink-0">
        <PageHeader
          eyebrow="Chuyên gia"
          title={header.title}
          description={header.description}
          actions={header.actions}
        />
      </div>

      {activeTab === "overview" && (
        <ExpertOverviewTab
          pendingReviews={pendingReviewsCount}
          completedReviews={completedReviewsCount}
          activeBookings={activeBookingsCount}
          pendingScenarioApprovals={pendingScenarioApprovals}
          rubricCount={rubricCount}
          babokTaskCount={babokTaskCount}
          onSelectTab={setExpertTab}
          onRefresh={() => void refreshAll()}
          refreshing={refreshing}
        />
      )}

      {activeTab === "approvals" && <ScenarioApprovalTab />}

      {activeTab === "reviews" && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-navy/10 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="relative max-w-md flex-1">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate/60" />
              <input
                type="text"
                placeholder="Tìm mã hoặc học viên..."
                value={reviewSearch}
                onChange={(e) => setReviewSearch(e.target.value)}
                className="w-full rounded-xl border border-navy/15 bg-offwhite/50 py-2 pl-9 pr-3 text-xs font-medium text-navy focus:border-brass focus:bg-white focus:outline-none focus:ring-2 focus:ring-brass/20"
              />
            </div>
            <div className="flex rounded-xl border border-navy/15 bg-offwhite p-1">
              {(["ALL", "PENDING", "REVIEWED"] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setReviewFilter(filter)}
                  className={classNames(
                    "rounded-lg px-2.5 py-1 text-[11px] font-bold transition",
                    reviewFilter === filter ? "bg-white text-navy shadow-xs" : "text-slate hover:text-navy"
                  )}
                >
                  {filter === "ALL" ? "Tất cả" : filter === "PENDING" ? "Chờ duyệt" : "Đã duyệt"}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-navy/10 bg-white shadow-sm">
            {loadingReviews ? (
              <div className="p-12 text-center">
                <RefreshCw size={24} className="mx-auto animate-spin text-navy" />
                <p className="mt-2 text-xs font-semibold text-slate">Đang tải hồ sơ...</p>
              </div>
            ) : filteredReviews.length === 0 ? (
              <div className="p-12 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-mist text-navy">
                  <CheckCircle2 size={24} />
                </div>
                <h3 className="mt-3 text-sm font-bold text-navy">Không có hồ sơ</h3>
                <p className="mt-1 text-xs text-slate">
                  {reviewSearch ? "Thử từ khóa khác." : "Chưa có bài nộp cần chấm."}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-navy/8">
                {filteredReviews.map((req) => {
                  const status = req.status.toLowerCase();
                  const isPending = status.includes("pending");
                  const isAccepted = status.includes("accepted");
                  const isCompleted = status.includes("completed");
                  const statusLabel = isPending
                    ? "Chờ chấm"
                    : isAccepted
                      ? "Đang chấm"
                      : isCompleted
                        ? "Đã xong"
                        : req.status;
                  return (
                    <div
                      key={req.id}
                      className="group flex flex-col gap-4 p-5 transition hover:bg-mist/40 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="flex items-start gap-3.5">
                        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-brass/25 bg-[#fbf6ec] font-display text-sm font-extrabold text-brass">
                          HV
                        </div>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-sm font-extrabold text-navy">
                              {req.learnerName?.trim() || `Học viên #${req.learnerId}`}
                            </span>
                            <span className="rounded border border-navy/10 bg-offwhite px-2 py-0.5 font-mono text-[10px] font-bold text-slate">
                              REQ-{req.id}
                            </span>
                            <span
                              className={classNames(
                                "rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                                isPending
                                  ? "border-amber-500/20 bg-amber-500/15 text-amber-800"
                                  : isAccepted
                                    ? "border-sky-500/20 bg-sky-500/15 text-sky-800"
                                    : "border-emerald-500/20 bg-emerald-500/15 text-emerald-800"
                              )}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate">
                            Ghi chú:{" "}
                            <span className="text-navy">{req.requestNote || "Bài nộp học viên"}</span>
                          </p>
                          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate/75">
                            <span className="flex items-center gap-1">
                              <Clock size={12} />{" "}
                              {req.requestedAt ? new Date(req.requestedAt).toLocaleString("vi-VN") : "—"}
                            </span>
                            <span className="font-mono font-bold text-navy">Submission #{req.submissionId}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReviewId(req.id);
                          setSelectedReviewStatus(req.status);
                        }}
                        className="flex shrink-0 items-center gap-2 self-end rounded-xl bg-navy px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-navy-deep lg:self-center"
                      >
                        <FileText size={14} className="text-brass-light" />
                        {isPending || isAccepted ? "Chấm bài" : "Xem"}
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "bookings" && (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          <div className="inline-flex shrink-0 self-start rounded-lg border border-navy/15 bg-offwhite p-0.5">
            <button
              type="button"
              onClick={() => setBookingSubTab("setup")}
              className={classNames(
                "rounded-md px-3 py-1 text-[11px] font-bold transition cursor-pointer",
                bookingSubTab === "setup"
                  ? "bg-[#0F2B46] text-white shadow-sm"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              Set up lịch trống
            </button>
            <button
              type="button"
              onClick={() => {
                setBookingSubTab("inbox");
                void loadBookings();
              }}
              className={classNames(
                "rounded-md px-3 py-1 text-[11px] font-bold transition cursor-pointer",
                bookingSubTab === "inbox"
                  ? "bg-[#0F2B46] text-white shadow-sm"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              Nhận lịch ({activeBookingsCount})
            </button>
          </div>

          {bookingSubTab === "setup" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-navy/10 bg-white p-1.5 shadow-sm">
              <ExpertAvailabilityPanel />
            </div>
          )}

          {bookingSubTab === "inbox" && (
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
          <div className="flex shrink-0 flex-col gap-2 rounded-xl border border-navy/10 bg-white px-3 py-2 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <CalendarCheck2 size={14} className="text-brass" />
              <span className="text-[11px] font-bold text-navy">Lọc trạng thái</span>
            </div>
            <div className="flex flex-wrap rounded-lg border border-navy/15 bg-offwhite p-0.5">
              {(
                [
                  ["ALL", "Tất cả"],
                  ["PENDING", "Chờ"],
                  ["CONFIRMED", "Đã nhận"],
                  ["INPROGRESS", "Đang họp"],
                  ["COMPLETED", "Xong"],
                  ["CANCELLED", "Hủy"],
                ] as const
              ).map(([filter, label]) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setBookingFilter(filter)}
                  className={classNames(
                    "rounded-md px-2 py-1 text-[10px] font-bold transition",
                    bookingFilter === filter ? "bg-white text-navy shadow-xs" : "text-slate hover:text-navy"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {bookingNotice && (
            <div className="rounded-xl border border-brass/30 bg-[#fbf6ec] px-4 py-2.5 text-xs text-navy">
              {bookingNotice}
            </div>
          )}

          {loadingBookings ? (
            <div className="rounded-xl border border-navy/10 bg-white p-8 text-center">
              <RefreshCw size={20} className="mx-auto animate-spin text-navy" />
              <p className="mt-2 text-xs font-semibold text-slate">Đang tải lịch hẹn...</p>
            </div>
          ) : filteredBookings.length === 0 ? (
            <div className="rounded-xl border border-navy/10 bg-white p-8 text-center">
              <div className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-mist text-navy">
                <CalendarCheck2 size={20} />
              </div>
              <h3 className="mt-2 text-sm font-bold text-navy">Không có lịch hẹn</h3>
              <p className="mt-0.5 text-xs text-slate">Chưa có lịch hẹn trong bộ lọc này.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredBookings.map((b) => {
                const isConfirmed = b.status === "Confirmed";
                const isPending = b.status === "Pending";
                const isInProgress = b.status === "InProgress";
                const isCancelled = b.status === "Cancelled";
                const canCancel = (isPending || isConfirmed) && Boolean(b.canExpertReschedule);
                const canReschedule = (isPending || isConfirmed) && Boolean(b.canExpertReschedule);
                const canClose = isConfirmed || isInProgress;

                return (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between rounded-xl border border-navy/10 bg-white p-4 shadow-sm transition hover:border-brass/30 hover:shadow-md"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="rounded border border-navy/10 bg-offwhite px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate">
                          BOOKING #{b.id}
                        </span>
                        <span
                          className={classNames(
                            "rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                            isConfirmed || isInProgress
                              ? "border-emerald-500/20 bg-emerald-500/15 text-emerald-800"
                              : isPending
                                ? "border-amber-500/20 bg-amber-500/15 text-amber-800"
                                : isCancelled
                                  ? "border-rose-500/20 bg-rose-500/15 text-rose-800"
                                  : "border-sky-500/20 bg-sky-500/15 text-sky-800"
                          )}
                        >
                          {b.status}
                        </span>
                      </div>

                      <div className="mt-4 flex items-center gap-3">
                        <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#fbf6ec] font-display font-bold text-brass">
                          {learnerInitials(b.learnerName)}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-navy">
                            {b.learnerName?.trim() || `Học viên #${b.learnerId}`}
                          </p>
                          <p className="text-[11px] font-medium text-slate">
                            REQ-{b.reviewRequestId} · Submission #{b.submissionId}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 space-y-2 rounded-xl bg-mist/50 p-3 text-xs">
                        <div className="flex items-center gap-1.5 font-medium text-slate">
                          <Clock size={13} className="text-brass" />
                          <span>
                            {b.scheduledStartTime
                              ? new Date(b.scheduledStartTime).toLocaleString("vi-VN")
                              : "Chưa xếp giờ"}
                          </span>
                        </div>
                        {b.learnerNote && (
                          <div className="border-t border-navy/8 pt-2 text-[11px] text-slate">
                            <span className="font-bold text-navy">Ghi chú HV:</span> "{b.learnerNote}"
                          </div>
                        )}
                        {b.expertSummaryNote && (
                          <div className="border-t border-navy/8 pt-2 text-[11px] text-emerald-800">
                            <span className="font-bold">Kết luận:</span> "{b.expertSummaryNote}"
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-5 space-y-2 border-t border-navy/8 pt-3">
                      {(() => {
                        if (isCancelled || b.status === "Completed") return null;
                        const windowState = getBookingSessionWindow(b);
                        if (!windowState.canOpen) {
                          return (
                            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-[11px] font-semibold text-amber-900 leading-snug">
                              {windowState.reason || "Chưa đến giờ hẹn"}
                            </div>
                          );
                        }
                        return (
                          <button
                            type="button"
                            onClick={() => setSelectedBookingId(b.id)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-navy py-2 text-xs font-bold text-white transition hover:bg-navy-deep cursor-pointer"
                          >
                            <MessageSquare size={13} className="text-brass-light" />
                            Nhắn tin
                          </button>
                        );
                      })()}
                      {canClose && (
                        <button
                          type="button"
                          disabled={cancellingId === b.id}
                          onClick={async () => {
                            try {
                              setCancellingId(b.id);
                              await bookingService.closeSession(b.id, "Expert đóng buổi trao đổi thủ công.");
                              setBookingNotice(`Đã đóng buổi #${b.id}.`);
                              await loadBookings();
                            } catch (err: unknown) {
                              setBookingNotice(
                                err instanceof Error ? err.message : "Không đóng được buổi trao đổi."
                              );
                            } finally {
                              setCancellingId(null);
                            }
                          }}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:opacity-60"
                        >
                          <XCircle size={13} />
                          {cancellingId === b.id ? "Đang đóng..." : "Đóng buổi trao đổi"}
                        </button>
                      )}
                      {canReschedule && (
                        <button
                          type="button"
                          disabled={cancellingId === b.id}
                          onClick={() => void handleRescheduleBooking(b)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-60 cursor-pointer"
                        >
                          {cancellingId === b.id ? "Đang đổi..." : "Đổi lịch · Báo HV đặt lại"}
                        </button>
                      )}
                      {canCancel && (
                        <button
                          type="button"
                          disabled={cancellingId === b.id}
                          onClick={() => void handleCancelBooking(b)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                        >
                          {cancellingId === b.id ? "Đang hủy..." : "Hủy lịch (≥2h, 1 lần)"}
                        </button>
                      )}
                      {(isPending || isConfirmed) && !b.canExpertReschedule && (
                        <div className="rounded-xl border border-slate/15 bg-mist/50 px-3 py-2 text-center text-[10px] font-semibold text-slate leading-snug">
                          {b.expertRescheduleUsed
                            ? "Đã dùng quyền đổi/hủy 1 lần cho cuộc hẹn này."
                            : "Chỉ đổi/hủy trước ≥2 giờ so với giờ bắt đầu."}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
            </div>
          )}
        </div>
      )}

      {activeTab === "rubrics" && <ExpertStandardsTab />}

      {selectedReviewId != null && (
        <ReviewCaseDossierModal
          isOpen={selectedReviewId != null}
          reviewRequestId={selectedReviewId}
          initialStatus={selectedReviewStatus}
          onClose={() => {
            setSelectedReviewId(null);
            setSelectedReviewStatus(null);
            void loadReviews();
          }}
          onCompleted={() => {
            void loadReviews();
          }}
        />
      )}

      {selectedBookingId && (
        <BookingChatRoomModal
          bookingId={selectedBookingId}
          onClose={() => {
            setSelectedBookingId(null);
            void loadBookings();
          }}
          onStatusChange={() => void loadBookings()}
        />
      )}
    </div>
  );
}
