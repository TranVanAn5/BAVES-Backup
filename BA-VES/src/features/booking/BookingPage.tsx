import { useState, useEffect, useMemo } from "react";
import { toast } from "../../utils/systemToast";
import { AlertCircle, Calendar, CalendarCheck2, ChevronLeft, ChevronRight, Clock, MessageSquare, Plus, RefreshCcw, Sparkles, UserCheck, X } from "lucide-react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { PageHeader } from "../../components/common/PageHeader";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import type { RouteKey } from "../../types/models";
import { useApp } from "../../contexts/AppContext";
import {
  bookingService,
  normalizeBookingStatus,
  isCancelledBooking,
  getBookingSessionWindow,
  isSlotBookableNow,
  type ExpertAvailabilitySlotDto,
  type ExpertBookingDto,
  type BookingStatus,
} from "../../services/bookingService";
import { commerceService } from "../../services/commerceService";
import { assessmentService, type ReviewRequestDto } from "../../services/assessmentService";
import { BookingChatRoomModal } from "./BookingChatRoomModal";
import { isAdminRole, isExpertRole as userIsExpert, isInstructorRole } from "../../utils/roles";
import { FIXED_SLOT_HOURS } from "../expert/ExpertAvailabilityPanel";
import {
  onRealtime,
  RealtimeEvents,
  watchAvailability,
  unwatchAvailability,
} from "../../services/realtimeClient";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function formatHourRange(startHour: number) {
  return `${pad(startHour)}–${pad(startHour + 2)}`;
}

function weekdayLabel(ymd: string): string {
  return new Date(ymd + "T12:00:00").toLocaleDateString("vi-VN", { weekday: "short" });
}

function dayMonthLabel(ymd: string): string {
  const d = new Date(ymd + "T12:00:00");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

function localYmdHour(iso: string): { ymd: string; hour: number } {
  const local = new Date(iso);
  return {
    ymd: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
    hour: local.getHours(),
  };
}

function datesInRange(startYmd: string, endYmd: string): string[] {
  const out: string[] = [];
  const cur = new Date(startYmd + "T00:00:00");
  const end = new Date(endYmd + "T00:00:00");
  while (cur <= end) {
    out.push(`${cur.getFullYear()}-${pad(cur.getMonth() + 1)}-${pad(cur.getDate())}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

function slotCellKey(ymd: string, hour: number) {
  return `${ymd}|${hour}`;
}

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Monday of the week containing ymd (local). */
function mondayOfYmd(ymd: string): string {
  const d = new Date(ymd + "T12:00:00");
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toYmd(d);
}

function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(ymd + "T12:00:00");
  d.setDate(d.getDate() + days);
  return toYmd(d);
}

function buildWeekStarts(fromMonday: string, toMonday: string): string[] {
  const out: string[] = [];
  let cur = fromMonday;
  while (cur <= toMonday) {
    out.push(cur);
    cur = addDaysYmd(cur, 7);
  }
  return out;
}

interface BookingPageProps {
  navigate: (route: RouteKey) => void;
}

export function BookingPage({ navigate }: BookingPageProps) {
  const { user } = useApp();
  const isExpertRole =
    isInstructorRole(user?.roles) || isAdminRole(user?.roles) || userIsExpert(user?.roles);

  const [bookings, setBookings] = useState<ExpertBookingDto[]>([]);
  const [completedReviews, setCompletedReviews] = useState<ReviewRequestDto[]>([]);
  const [consultationCredits, setConsultationCredits] = useState<number>(0);
  const [reviewCredits, setReviewCredits] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<"list" | "create" | "expert">(() => {
    try {
      if (sessionStorage.getItem("ba-ves.booking.openCreate") === "1") {
        sessionStorage.removeItem("ba-ves.booking.openCreate");
        return "create";
      }
    } catch {
      /* ignore */
    }
    return "list";
  });
  const [selectedBookingId, setSelectedBookingId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // New Booking Form State
  const [reviewRequestId, setReviewRequestId] = useState<number>(0);
  const [availabilitySlotId, setAvailabilitySlotId] = useState<number>(0);
  const [openSlots, setOpenSlots] = useState<ExpertAvailabilitySlotDto[]>([]);
  const [viewWeekStart, setViewWeekStart] = useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [learnerNote, setLearnerNote] = useState<string>("");
  const [isCreating, setIsCreating] = useState(false);
  const [slotPickerOpen, setSlotPickerOpen] = useState(false);
  const [draftSlotId, setDraftSlotId] = useState<number>(0);

  const openByCell = useMemo(() => {
    const map = new Map<string, ExpertAvailabilitySlotDto>();
    for (const s of openSlots) {
      const { ymd, hour } = localYmdHour(s.startsAt);
      map.set(slotCellKey(ymd, hour), s);
    }
    return map;
  }, [openSlots]);

  const weekOptions = useMemo(() => {
    if (openSlots.length === 0) {
      return viewWeekStart ? [viewWeekStart] : [];
    }
    const mondays = openSlots.map((s) => mondayOfYmd(localYmdHour(s.startsAt).ymd)).sort();
    return buildWeekStarts(mondays[0], mondays[mondays.length - 1]);
  }, [openSlots, viewWeekStart]);

  const weekDates = useMemo(() => {
    if (!viewWeekStart) return [];
    return datesInRange(viewWeekStart, addDaysYmd(viewWeekStart, 6));
  }, [viewWeekStart]);

  const weekIndex = viewWeekStart ? weekOptions.indexOf(viewWeekStart) : -1;
  const canPrevWeek = weekIndex > 0;
  const canNextWeek = weekIndex >= 0 && weekIndex < weekOptions.length - 1;
  const viewWeekEnd = viewWeekStart ? addDaysYmd(viewWeekStart, 6) : null;

  const selectedSlotLabel = useMemo(() => {
    const slot = openSlots.find((s) => s.id === availabilitySlotId);
    if (!slot) return null;
    return `${new Date(slot.startsAt).toLocaleString("vi-VN", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })} → ${new Date(slot.endsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`;
  }, [openSlots, availabilitySlotId]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [bookingsRes, conRes, revRes, reviewsRes] = await Promise.allSettled([
        isExpertRole && activeTab === "expert"
          ? bookingService.getExpertBookings()
          : bookingService.getMyBookings(),
        commerceService.getConsultationCredits(),
        commerceService.getReviewCredits(),
        assessmentService.getReviewRequests(),
      ]);

      if (bookingsRes.status === "fulfilled") {
        setBookings(
          (bookingsRes.value || []).map((b) => ({
            ...b,
            status: normalizeBookingStatus(b.status),
          }))
        );
      }
      if (conRes.status === "fulfilled") {
        const n = Number(conRes.value?.totalCredits ?? conRes.value?.credits);
        setConsultationCredits(Number.isFinite(n) ? n : 0);
      }
      if (revRes.status === "fulfilled") {
        const n = Number(revRes.value?.totalCredits ?? revRes.value?.credits);
        setReviewCredits(Number.isFinite(n) ? n : 0);
      }
      if (reviewsRes.status === "fulfilled") {
        const completed = (reviewsRes.value || []).filter((item) =>
          String(item.status).toLowerCase().includes("completed")
        );
        setCompletedReviews(completed);
        if (!reviewRequestId && completed[0]) {
          setReviewRequestId(completed[0].id);
        }
      }
    } catch (err) {
      console.warn("Could not load bookings:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    const unsub = onRealtime(RealtimeEvents.BookingUpdated, () => {
      void loadData();
    });
    return () => unsub();
  }, [activeTab]);

  useEffect(() => {
    const selected = completedReviews.find((r) => r.id === reviewRequestId);
    const expertId = selected?.assignedReviewerId;
    if (!expertId) {
      setOpenSlots([]);
      setAvailabilitySlotId(0);
      setViewWeekStart(null);
      return;
    }
    let cancelled = false;
    setLoadingSlots(true);
    setAvailabilitySlotId(0);
    setDraftSlotId(0);
    setSlotPickerOpen(false);

    const refreshSlots = () => {
      setLoadingSlots(true);
      return Promise.all([
        bookingService.getOpenSlotsForExpert(expertId),
        bookingService.getNextWeekWindow().catch(() => null),
      ])
        .then(([slots, windowInfo]) => {
          if (cancelled) return;
          const list = slots || [];
          setOpenSlots(list);
          if (list.length === 0) {
            setViewWeekStart(windowInfo?.weekStartDate ? mondayOfYmd(windowInfo.weekStartDate) : null);
            return;
          }
          const mondays = list.map((s) => mondayOfYmd(localYmdHour(s.startsAt).ymd)).sort();
          const options = buildWeekStarts(mondays[0], mondays[mondays.length - 1]);
          const preferredRaw = windowInfo?.weekStartDate
            ? mondayOfYmd(windowInfo.weekStartDate)
            : mondays[0];
          const preferred =
            options.find((w) => w === preferredRaw) ??
            options.find((w) => w >= preferredRaw) ??
            options[0];
          setViewWeekStart(preferred);
        })
        .catch(() => {
          if (!cancelled) {
            setOpenSlots([]);
            setViewWeekStart(null);
            setAvailabilitySlotId(0);
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingSlots(false);
        });
    };

    void refreshSlots();
    void watchAvailability(expertId);
    const unsubAvail = onRealtime(RealtimeEvents.AvailabilityUpdated, (payload) => {
      const data = payload as { expertId?: number };
      if (!data?.expertId || data.expertId === expertId) void refreshSlots();
    });

    return () => {
      cancelled = true;
      unsubAvail();
      void unwatchAvailability(expertId);
    };
  }, [reviewRequestId, completedReviews]);

  const activeBookingForSelectedReview = useMemo(
    () =>
      bookings.find(
        (b) => b.reviewRequestId === reviewRequestId && !isCancelledBooking(b.status)
      ) ?? null,
    [bookings, reviewRequestId]
  );

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(consultationCredits) || consultationCredits < 1) {
      toast.alert(
        "Bạn chưa có đủ lượt cố vấn 1-on-1. Hãy mua add-on PLAN-CONSULT tại Gói mô phỏng để đặt lịch."
      );
      navigate("payment");
      return;
    }

    if (!reviewRequestId) {
      toast.alert("Chọn một bài đã được chuyên gia chấm trước khi đặt lịch.");
      return;
    }

    if (activeBookingForSelectedReview) {
      toast.alert(
        `Bài REQ-${reviewRequestId} đã có lịch hẹn #${activeBookingForSelectedReview.id}. Hãy hủy lịch cũ trước khi đặt lại.`
      );
      return;
    }

    if (!availabilitySlotId) {
      toast.alert("Chọn một khung lịch trống do chuyên gia công bố.");
      return;
    }

    setIsCreating(true);
    try {
      await bookingService.createBooking({
        reviewRequestId: Number(reviewRequestId),
        availabilitySlotId: Number(availabilitySlotId),
        learnerNote: learnerNote || undefined,
      });

      toast.alert("Đặt lịch hẹn cố vấn 1-on-1 thành công! Đã tự động trừ 1 Consultation Credit.");
      setLearnerNote("");
      setActiveTab("list");
      await loadData();
    } catch (err: any) {
      toast.alert(`Không thể đặt lịch: ${err.message || err}`);
    } finally {
      setIsCreating(false);
    }
  };

  const handleCancelBooking = async (b: ExpertBookingDto) => {
    if (!b.canLearnerCancel) {
      toast.alert(
        b.learnerCancelUsed
          ? "Bạn đã hủy 1 lần cho cuộc hẹn của bài nộp này. Không thể hủy thêm."
          : "Chỉ hủy được trước ít nhất 2 giờ so với giờ bắt đầu buổi hẹn."
      );
      return;
    }
    const reason = prompt(
      "Hủy trước ≥2 giờ. Mỗi cuộc hẹn chỉ hủy 1 lần. Nhập lý do (Credit sẽ được hoàn):"
    );
    if (reason === null) return;

    try {
      await bookingService.cancelBooking(b.id, reason);
      toast.alert("✅ Đã hủy lịch hẹn thành công và hoàn trả 1 Consultation Credit!");
      await loadData();
    } catch (err: any) {
      toast.alert(`Lỗi khi hủy lịch: ${err.message}`);
    }
  };

  const getStatusBadge = (status: BookingStatus) => {
    switch (status) {
      case "Pending":
        return <Badge tone="amber">Chờ xác nhận</Badge>;
      case "Confirmed":
        return <Badge tone="navy">Đã xác nhận</Badge>;
      case "InProgress":
        return <Badge tone="green">Đang diễn ra</Badge>;
      case "Completed":
        return <Badge tone="green">Đã hoàn thành</Badge>;
      case "Cancelled":
        return <Badge tone="red">Đã hủy (Đã hoàn credit)</Badge>;
      default:
        return <Badge tone="gray">{status}</Badge>;
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Cố vấn & Đánh giá Chuyên gia · BA-VES Mentorship"
        title="Đặt lịch Chuyên gia BA (1-on-1)"
        description="Đặt lịch trao đổi trực tiếp với Senior Business Analyst sau khi bài nộp đã được chấm điểm để giải đáp thắc mắc, phân tích sai sót và hoàn thiện năng lực."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate("payment")}
              className="gap-1.5 border-slate/20 text-xs font-semibold text-navy hover:bg-mist/30"
            >
              <Sparkles size={13} className="text-brass" />
              Mua lượt cố vấn 1-on-1
            </Button>
            <Button
              onClick={loadData}
              disabled={isLoading}
              variant="secondary"
              className="gap-1.5 border-slate/20 text-xs font-semibold text-navy hover:bg-mist/30"
            >
              <RefreshCcw size={13} className={isLoading ? "animate-spin" : ""} />
              Làm mới
            </Button>
          </div>
        }
      />

      {/* Compact Balance & Status Strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate/15 bg-white px-4 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <CalendarCheck2 size={15} />
            </span>
            <div>
              <span className="text-[11px] text-slate">Cố vấn 1-on-1:</span>{" "}
              <strong className="font-bold text-navy">{consultationCredits ?? 0} buổi</strong>
            </div>
          </div>

          <span className="hidden h-4 w-px bg-slate/20 sm:inline-block" />

          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <UserCheck size={15} />
            </span>
            <div>
              <span className="text-[11px] text-slate">Chấm bài:</span>{" "}
              <strong className="font-bold text-navy">{reviewCredits ?? 0} lượt</strong>
            </div>
          </div>

          <span className="hidden h-4 w-px bg-slate/20 sm:inline-block" />

          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Clock size={15} />
            </span>
            <div>
              <span className="text-[11px] text-slate">Lịch hẹn đã đặt:</span>{" "}
              <strong className="font-bold text-navy">{bookings.length} cuộc hẹn</strong>
            </div>
          </div>
        </div>

        {activeTab !== "create" && (
          <button
            onClick={() => setActiveTab("create")}
            className="flex items-center gap-1.5 rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-navy-light transition cursor-pointer"
          >
            <Plus size={13} />
            <span>Đặt lịch mới</span>
          </button>
        )}
      </div>

      {/* Tabs (Astryx SegmentedControl) */}
      <div className="mb-5">
        <SegmentedControl
          value={activeTab}
          onChange={(val) => setActiveTab(val as "list" | "create" | "expert")}
          label="Chế độ xem lịch hẹn"
          size="md"
        >
          <SegmentedControlItem
            value="list"
            label={`Danh sách lịch hẹn (${bookings.length})`}
            icon={<Calendar size={14} />}
          />
          <SegmentedControlItem
            value="create"
            label="Đặt lịch hẹn mới"
            icon={<Plus size={14} />}
          />
          {isExpertRole && (
            <SegmentedControlItem
              value="expert"
              label="Lịch phân công Chuyên gia"
              icon={<UserCheck size={14} />}
            />
          )}
        </SegmentedControl>
      </div>

      {/* Tab 1: Bookings List */}
      {(activeTab === "list" || activeTab === "expert") && (
        <Card className="overflow-hidden border-slate/15">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate/10 p-5 gap-3">
            <div>
              <h3 className="text-base font-bold text-navy">
                {activeTab === "expert" ? "Danh sách lịch hẹn phân công cho Chuyên gia" : "Lịch hẹn trao đổi 1-on-1"}
              </h3>
              <p className="text-xs text-slate">Nhấn "Vào phòng trao đổi" để mở phòng chat và xem hồ sơ chấm điểm chi tiết</p>
            </div>
            <Button
              onClick={() => setActiveTab("create")}
              className="bg-navy hover:bg-navy-light text-white text-xs font-bold gap-1.5 shadow-xs"
            >
              <Plus size={14} /> Đặt lịch mới
            </Button>
          </div>

          <div className="divide-y divide-slate/10">
            {bookings.length > 0 ? (
              bookings.map((b) => (
                <div
                  key={b.id}
                  className="grid gap-4 p-5 md:grid-cols-[1fr_200px_180px] md:items-center hover:bg-mist/10 transition-colors"
                >
                  <div className="flex gap-3.5">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-navy/10 text-navy font-bold">
                      <MessageSquare size={20} />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate">#{b.id}</span>
                        {getStatusBadge(b.status)}
                        <span className="text-[11px] font-mono text-slate">
                          Yêu cầu chấm: #{b.reviewRequestId}
                        </span>
                      </div>
                      <h4 className="mt-1 text-sm font-bold text-navy">
                        Buổi cố vấn 1-on-1 định hướng chuyên sâu với Senior BA
                      </h4>
                      <p className="mt-1 text-xs text-slate italic line-clamp-2">
                        "{b.learnerNote || "Học viên chưa để lại ghi chú trước."}"
                      </p>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate">Khung giờ hẹn:</span>
                    <p className="mt-0.5 font-semibold text-xs text-navy">
                      {b.scheduledStartTime
                        ? new Date(b.scheduledStartTime).toLocaleString("vi-VN", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "Linh hoạt"}
                    </p>
                    <span className="text-[11px] text-slate/70">
                      Tạo lúc: {new Date(b.createdAt).toLocaleDateString("vi-VN")}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row md:flex-col items-end gap-2">
                    {(() => {
                      const windowState = getBookingSessionWindow(b);
                      if (isCancelledBooking(b.status) || b.status === "Completed") {
                        return (
                          <span className="w-full rounded-xl border border-slate/15 bg-mist/50 px-3 py-2 text-center text-[11px] font-semibold text-slate">
                            {isCancelledBooking(b.status) ? "Đã hủy — không vào phòng được" : "Đã kết thúc"}
                          </span>
                        );
                      }
                      if (!windowState.canOpen) {
                        return (
                          <span className="w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-[11px] font-semibold text-amber-900 leading-snug">
                            {windowState.reason || "Chưa đến giờ hẹn"}
                          </span>
                        );
                      }
                      return (
                        <button
                          type="button"
                          onClick={() => setSelectedBookingId(b.id)}
                          className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-xs font-bold text-white hover:bg-navy-light transition shadow-xs cursor-pointer"
                        >
                          <MessageSquare size={13} />
                          Vào phòng trao đổi
                        </button>
                      );
                    })()}

                    {(b.status === "Pending" || b.status === "Confirmed") && (
                      <button
                        type="button"
                        disabled={!b.canLearnerCancel}
                        onClick={() => void handleCancelBooking(b)}
                        title={
                          b.canLearnerCancel
                            ? "Hủy trước ≥2 giờ (tối đa 1 lần)"
                            : b.learnerCancelUsed
                              ? "Đã dùng quyền hủy 1 lần"
                              : "Chỉ hủy trước ≥2 giờ"
                        }
                        className="w-full text-center text-[11px] font-semibold text-rose-600 hover:text-rose-800 hover:underline cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 disabled:no-underline"
                      >
                        {b.canLearnerCancel
                          ? "Hủy lịch & Hoàn credit"
                          : b.learnerCancelUsed
                            ? "Đã hủy 1 lần — không hủy thêm"
                            : "Chưa thể hủy (< 2 giờ)"}
                      </button>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="p-12 text-center text-slate text-xs space-y-3">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-mist/50 text-slate">
                  <Calendar size={24} />
                </span>
                <p className="font-semibold text-navy">Bạn chưa có lịch hẹn 1-on-1 nào.</p>
                <p className="text-slate max-w-md mx-auto">
                  Sau khi bài nộp của bạn đã được Chuyên gia chấm điểm, bạn có thể đặt lịch hẹn để trao đổi trực tiếp và nhận lời khuyên nâng cao.
                </p>
                <Button
                  onClick={() => setActiveTab("create")}
                  className="bg-navy hover:bg-navy-light text-white text-xs font-bold gap-1.5 mt-2 shadow-xs"
                >
                  <Plus size={14} /> Đặt lịch ngay
                </Button>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Tab 2: Create Booking Form */}
      {activeTab === "create" && (
        <div className="mx-auto max-w-2xl">
          <Card className="border-slate/15 p-6">
            <div className="flex items-center gap-3 border-b border-slate/10 pb-4">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
                <CalendarCheck2 size={20} />
              </span>
              <div>
                <h3 className="text-base font-bold text-navy">Đặt lịch trao đổi 1-on-1 với Chuyên gia</h3>
                <p className="text-xs text-slate">Tự động trừ 1 lượt Consultation Credit trong tài khoản của bạn</p>
              </div>
            </div>

            <form onSubmit={handleCreateBooking} className="mt-5 space-y-4 text-xs">
              <div>
                <label className="mb-1.5 block font-bold text-navy">
                  Bài đã được chuyên gia chấm (gắn đúng expert đã chấm):
                </label>
                {completedReviews.length > 0 ? (
                  <select
                    required
                    value={reviewRequestId || completedReviews[0]?.id || ""}
                    onChange={(e) => setReviewRequestId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate/20 bg-white p-3 text-xs text-navy outline-none focus:border-navy"
                  >
                    {completedReviews.map((item) => (
                      <option key={item.id} value={item.id}>
                        REQ-{item.id} · Bài nộp #{item.submissionId} · Expert #
                        {item.assignedReviewerId ?? "—"}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    Chưa có yêu cầu chấm nào hoàn tất. Hãy gửi chuyên gia chấm trên trang Đánh giá trước khi đặt tư vấn.
                  </div>
                )}
                <span className="mt-1 block text-[11px] text-slate">
                  Phòng chat 1-on-1 sẽ mở với đúng chuyên gia đã chấm bài này.
                </span>
                {activeBookingForSelectedReview && (
                  <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    Bài này đã có lịch hẹn #{activeBookingForSelectedReview.id}. Hãy hủy lịch cũ ở tab danh
                    sách trước khi đặt lại.
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block font-bold text-navy">
                  Khung lịch trống của chuyên gia (mỗi buổi tối đa 2 giờ):
                </label>
                {loadingSlots ? (
                  <p className="text-[11px] text-slate">Đang tải khung trống...</p>
                ) : openSlots.length === 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    Chuyên gia chưa công bố khung trống cho tuần tới. Vui lòng quay lại sau (thường
                    cập nhật vào Chủ Nhật).
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftSlotId(availabilitySlotId);
                      setSlotPickerOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate/20 bg-white px-3 py-3 text-left text-xs text-navy outline-none transition hover:border-navy/40 cursor-pointer"
                  >
                    <span className={selectedSlotLabel ? "font-semibold text-navy" : "text-slate"}>
                      {selectedSlotLabel || "Bấm để mở bảng chọn khung lịch trống..."}
                    </span>
                    <Calendar size={15} className="shrink-0 text-slate" />
                  </button>
                )}
              </div>

              <div>
                <label className="mb-1.5 block font-bold text-navy">
                  Nội dung bạn muốn trao đổi chi tiết với Chuyên gia:
                </label>
                <textarea
                  rows={4}
                  value={learnerNote}
                  onChange={(e) => setLearnerNote(e.target.value)}
                  placeholder="Ví dụ: Em muốn làm rõ cách xử lý ngoại lệ khi khóa sổ kế toán trong tài liệu BRD và cách định lượng tiêu chí nghiệm thu theo chuẩn BABOK..."
                  className="w-full rounded-xl border border-slate/20 bg-white p-3 text-xs leading-relaxed text-navy outline-none focus:border-navy"
                />
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 text-amber-900">
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-amber-700" />
                <div className="text-[11px] leading-relaxed space-y-1">
                  <p>
                    <strong>Credit:</strong> Trừ <strong>1 Consultation Credit</strong> (Hiện có:{" "}
                    <strong>{consultationCredits}</strong>). Hủy hợp lệ sẽ được hoàn.
                  </p>
                  <p>
                    <strong>Quy định:</strong> Đặt trước ≥ <strong>4 giờ</strong>. Hủy trước ≥{" "}
                    <strong>2 giờ</strong> và chỉ <strong>1 lần</strong>/cuộc hẹn. Chuyên gia đổi lịch
                    cũng trước ≥2 giờ (1 lần) và sẽ báo bạn đặt lại slot khác.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate/10 pt-3">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setActiveTab("list")}
                  className="border-slate/20 text-xs font-semibold"
                >
                  Quay lại
                </Button>
                <Button
                  type="submit"
                  disabled={isCreating || !availabilitySlotId || Boolean(activeBookingForSelectedReview)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-2 shadow-xs disabled:opacity-60"
                >
                  {isCreating ? <RefreshCcw size={14} className="animate-spin" /> : <CalendarCheck2 size={15} />}
                  {isCreating ? "Đang đặt lịch..." : "Xác nhận đặt lịch (Trừ 1 Credit)"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {slotPickerOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-navy/40 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setSlotPickerOpen(false)}
        >
          <div
            className="flex max-h-[min(92dvh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate/15 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate/10 px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-navy">Chọn khung lịch trống</h3>
                <p className="mt-0.5 text-[11px] text-slate">
                  Bấm ô <strong>Trống</strong> rồi xác nhận. Đặt trước ≥4 giờ · mỗi buổi tối đa 2 giờ · xem 1 tuần/lần.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSlotPickerOpen(false)}
                className="rounded-lg p-1.5 text-slate hover:bg-mist cursor-pointer"
                aria-label="Đóng"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate/10 px-4 py-2">
              <button
                type="button"
                disabled={!canPrevWeek}
                onClick={() => {
                  if (!canPrevWeek) return;
                  setViewWeekStart(weekOptions[weekIndex - 1]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-navy/15 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy transition hover:bg-mist disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft size={14} />
                Tuần trước
              </button>
              <div className="text-center">
                <p className="text-[11px] font-bold text-navy">
                  {viewWeekStart && viewWeekEnd
                    ? `${viewWeekStart} → ${viewWeekEnd}`
                    : "—"}
                </p>
                {weekOptions.length > 0 && (
                  <p className="text-[10px] text-slate">
                    Tuần {Math.max(weekIndex + 1, 1)}/{weekOptions.length}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={!canNextWeek}
                onClick={() => {
                  if (!canNextWeek) return;
                  setViewWeekStart(weekOptions[weekIndex + 1]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-navy/15 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy transition hover:bg-mist disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                Tuần sau
                <ChevronRight size={14} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto p-3">
              {weekDates.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate">Không có tuần lịch để hiển thị.</p>
              ) : (
                <div className="overflow-hidden rounded-xl border border-navy/10">
                  <div className="flex flex-wrap items-center gap-3 border-b border-navy/10 bg-mist/40 px-2.5 py-1.5 text-[9px] font-semibold text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded border border-emerald-300 bg-emerald-100" /> Có thể đặt
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded bg-[#0F2B46]" /> Đang chọn
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded border border-dashed border-navy/20 bg-white" /> Không trống
                    </span>
                  </div>
                  <div
                    className="grid bg-white"
                    style={{
                      gridTemplateColumns: `48px repeat(${weekDates.length}, minmax(0, 1fr))`,
                    }}
                  >
                    <div className="bg-[#0F2B46] px-1 py-1.5 text-[10px] font-bold text-white">Slot</div>
                    {weekDates.map((ymd) => (
                      <div key={`mh-${ymd}`} className="bg-[#0F2B46] px-0.5 py-1.5 text-center text-white">
                        <div className="text-[8px] font-bold uppercase leading-tight text-sky-200">
                          {weekdayLabel(ymd)}
                        </div>
                        <div className="text-[11px] font-bold leading-tight">{dayMonthLabel(ymd)}</div>
                      </div>
                    ))}

                    {FIXED_SLOT_HOURS.map((hour, rowIdx) => (
                      <div key={hour} className="contents">
                        <div
                          className={`flex items-center border-t border-navy/8 px-1 text-[10px] font-bold text-navy ${
                            rowIdx % 2 === 0 ? "bg-white" : "bg-slate-50/80"
                          }`}
                        >
                          {formatHourRange(hour)}
                        </div>
                        {weekDates.map((ymd) => {
                          const key = slotCellKey(ymd, hour);
                          const slot = openByCell.get(key);
                          const isSelected = Boolean(slot && slot.id === draftSlotId);
                          const rowBg = rowIdx % 2 === 0 ? "bg-white" : "bg-slate-50/80";
                          const bookable = Boolean(slot && isSlotBookableNow(slot.startsAt));

                          if (!slot) {
                            return (
                              <div key={key} className={`border-t border-navy/8 p-0.5 ${rowBg}`}>
                                <div className="flex h-8 w-full items-center justify-center rounded-md border border-dashed border-navy/10 bg-slate-50/60 text-[9px] text-slate-300">
                                  —
                                </div>
                              </div>
                            );
                          }

                          if (!bookable) {
                            return (
                              <div key={key} className={`border-t border-navy/8 p-0.5 ${rowBg}`}>
                                <div
                                  title="Phải đặt trước ít nhất 4 giờ"
                                  className="flex h-8 w-full items-center justify-center rounded-md border border-dashed border-amber-200 bg-amber-50/70 text-[8px] font-bold text-amber-800"
                                >
                                  &lt;4h
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div key={key} className={`border-t border-navy/8 p-0.5 ${rowBg}`}>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftSlotId((prev) => (prev === slot.id ? 0 : slot.id))
                                }
                                className={`flex h-8 w-full items-center justify-center rounded-md border text-[9px] font-bold transition cursor-pointer ${
                                  isSelected
                                    ? "border-[#0F2B46] bg-[#0F2B46] text-white"
                                    : "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                                }`}
                              >
                                {isSelected ? "✓ Chọn" : "Trống"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate/10 px-4 py-3">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setSlotPickerOpen(false)}
                className="border-slate/20 text-xs font-semibold"
              >
                Hủy
              </Button>
              <Button
                type="button"
                disabled={!draftSlotId}
                onClick={() => {
                  setAvailabilitySlotId(draftSlotId);
                  setSlotPickerOpen(false);
                }}
                className="bg-navy text-white text-xs font-bold disabled:opacity-60"
              >
                Xác nhận khung giờ
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 1-on-1 Chat Room Modal */}
      {selectedBookingId && (
        <BookingChatRoomModal
          bookingId={selectedBookingId}
          onClose={() => setSelectedBookingId(null)}
          onStatusChange={loadData}
        />
      )}
    </>
  );
}
