import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import {
  notificationService,
  normalizeNotificationType,
  type NotificationDto,
} from "../../services/notificationService";
import { onRealtime, RealtimeEvents, isRealtimeConnected } from "../../services/realtimeClient";
import type { RouteKey } from "../../types/models";
import { useApp } from "../../contexts/AppContext";

function actionUrlToRoute(actionUrl: string | null | undefined): RouteKey | null {
  if (!actionUrl) return null;
  const path = actionUrl.replace(/^#/, "").replace(/^\//, "").split(/[?#]/)[0];
  const known: RouteKey[] = [
    "instructor",
    "expert",
    "assessment",
    "booking",
    "payment",
    "cohorts",
    "dashboard",
    "admin",
  ];
  return (known.find((k) => k === path) as RouteKey | undefined) ?? null;
}

const EXPERT_BOOKING_VIEW_KEY = "baves_expert_booking_view";

function isExpertRole(roles: string[] | undefined) {
  return (roles ?? []).some((role) => role.toLowerCase() === "expert");
}

/** Chuyên gia bấm thông báo lịch 1-1 thì mở tab Lịch hẹn (buổi đã đặt), không mở trang đặt lịch của học viên. */
function expertScheduleView(userRoles: string[] | undefined, notification: NotificationDto): "inbox" | "setup" | null {
  if (!isExpertRole(userRoles)) return null;
  const type = normalizeNotificationType(notification.type);
  if (type === "BookingConfirmed" || type === "BookingCancelled") return "inbox";
  if (type === "AvailabilitySetupReminder") return "setup";
  const path = (notification.actionUrl || "").replace(/^#/, "").replace(/^\//, "").split(/[?#]/)[0];
  if (path === "booking") return "inbox";
  const query = notification.actionUrl?.includes("?")
    ? new URLSearchParams(notification.actionUrl.slice(notification.actionUrl.indexOf("?") + 1))
    : null;
  const view = query?.get("view");
  if (path === "expert" && (view === "inbox" || view === "setup")) return view;
  return null;
}

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function NotificationBell({
  navigate,
}: {
  navigate?: (route: RouteKey) => void;
}) {
  const { user, setExpertTab } = useApp();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    if (!user) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    try {
      setLoading(true);
      const page = await notificationService.list({ page: 1, pageSize: 15 });
      setItems(page.items || []);
      setUnreadCount(page.unreadCount ?? 0);
    } catch {
      /* bell stays quiet if API chưa sẵn sàng */
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void refresh();
    if (!user) return;

    const unsub = onRealtime(RealtimeEvents.NotificationCreated, () => {
      void refresh();
    });
    // Fallback thưa nếu hub chưa sẵn sàng lúc mount.
    const fallbackTimer = !isRealtimeConnected()
      ? window.setInterval(() => void refresh(), 120_000)
      : undefined;

    return () => {
      unsub();
      if (fallbackTimer) window.clearInterval(fallbackTimer);
    };
  }, [user, refresh]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!panelRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const handleOpen = async () => {
    setOpen((v) => !v);
    if (!open) await refresh();
  };

  const handleItemClick = async (n: NotificationDto) => {
    if (!n.isRead) {
      try {
        await notificationService.markRead(n.id);
        setItems((prev) =>
          prev.map((x) => (x.id === n.id ? { ...x, isRead: true, readAt: new Date().toISOString() } : x))
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        /* ignore */
      }
    }
    const scheduleView = expertScheduleView(user?.roles, n);
    if (scheduleView && navigate) {
      sessionStorage.setItem(EXPERT_BOOKING_VIEW_KEY, scheduleView);
      setExpertTab("bookings");
      navigate("expert");
      window.setTimeout(() => {
        window.dispatchEvent(new Event("baves-expert-booking-view"));
      }, 0);
      setOpen(false);
      return;
    }
    const route = actionUrlToRoute(n.actionUrl);
    if (route && navigate) {
      navigate(route);
      setOpen(false);
    }
  };

  const handleMarkAll = async () => {
    try {
      await notificationService.markAllRead();
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      setUnreadCount(0);
    } catch {
      /* ignore */
    }
  };

  if (!user) return null;

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        aria-label="Thông báo"
        aria-expanded={open}
        onClick={() => void handleOpen()}
        className="relative grid h-8 w-8 place-items-center rounded-lg border border-slate/15 bg-white text-slate transition hover:border-slate/30 hover:text-navy hover:shadow-sm shrink-0"
      >
        <Bell size={15} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[16px] rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-[16px] text-white ring-2 ring-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-xl border border-slate/15 bg-white shadow-[0_12px_40px_rgba(16,42,67,0.14)]">
          <div className="flex items-center justify-between border-b border-slate/10 px-3.5 py-2.5">
            <div>
              <p className="text-xs font-bold text-navy">Thông báo</p>
              <p className="text-[10px] text-slate">
                {unreadCount > 0 ? `${unreadCount} chưa đọc` : "Đã xem hết"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleMarkAll()}
              disabled={unreadCount === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-slate/15 px-2 py-1 text-[10px] font-bold text-slate enabled:hover:bg-mist/60 disabled:opacity-40"
            >
              <CheckCheck size={12} /> Đọc tất cả
            </button>
          </div>

          <div className="max-h-[380px] overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate">
                <Loader2 size={14} className="animate-spin" /> Đang tải…
              </div>
            ) : items.length === 0 ? (
              <p className="px-4 py-10 text-center text-xs text-slate">Chưa có thông báo nào.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void handleItemClick(n)}
                  className={`flex w-full flex-col gap-0.5 border-b border-slate/8 px-3.5 py-2.5 text-left transition hover:bg-mist/50 ${
                    n.isRead ? "bg-white" : "bg-amber-50/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-bold text-navy">{n.title}</span>
                    {!n.isRead && (
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                    )}
                  </div>
                  <p className="line-clamp-2 text-[11px] text-slate">{n.body}</p>
                  <span className="text-[10px] text-slate/70">{formatTime(n.createdAt)}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
