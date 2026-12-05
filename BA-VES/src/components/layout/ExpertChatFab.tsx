import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { MessageCircle, X, Calendar, Loader2 } from "lucide-react";
import {
  bookingService,
  getBookingSessionWindow,
  isActiveBookingStatus,
  normalizeBookingStatus,
  type ExpertBookingDto,
} from "../../services/bookingService";
import { BookingChatRoomModal } from "../../features/booking/BookingChatRoomModal";
import { useApp } from "../../contexts/AppContext";
import { isExpertRole, isLearnerRole } from "../../utils/roles";
import type { RouteKey } from "../../types/models";
import { onRealtime, RealtimeEvents } from "../../services/realtimeClient";

const FAB_POS_KEY = "ba-ves.expert-chat-fab.pos";
const FAB_SIZE = 56;
const EDGE_PAD = 12;
const DRAG_THRESHOLD = 6;

function clampPos(x: number, y: number) {
  const maxX = Math.max(EDGE_PAD, window.innerWidth - FAB_SIZE - EDGE_PAD);
  const maxY = Math.max(EDGE_PAD, window.innerHeight - FAB_SIZE - EDGE_PAD);
  return {
    x: Math.min(maxX, Math.max(EDGE_PAD, x)),
    y: Math.min(maxY, Math.max(EDGE_PAD, y)),
  };
}

function defaultPos() {
  return clampPos(window.innerWidth - FAB_SIZE - 20, window.innerHeight - FAB_SIZE - 20);
}

function loadSavedPos(): { x: number; y: number } {
  try {
    const raw = localStorage.getItem(FAB_POS_KEY);
    if (!raw) return defaultPos();
    const parsed = JSON.parse(raw) as { x?: number; y?: number };
    if (typeof parsed.x !== "number" || typeof parsed.y !== "number") return defaultPos();
    return clampPos(parsed.x, parsed.y);
  } catch {
    return defaultPos();
  }
}

interface ExpertChatFabProps {
  navigate: (route: RouteKey) => void;
}

export function ExpertChatFab({ navigate }: ExpertChatFabProps) {
  const { user, role } = useApp();
  const roles = user?.roles;
  // Instructor/Admin không dùng FAB chat Expert (booking). Chỉ Learner ↔ Expert.
  const asExpert = isExpertRole(roles) && role === "expert";
  const asLearner = isLearnerRole(roles) && role === "learner";
  const visible = Boolean(user) && (asLearner || asExpert) && role !== "instructor" && role !== "admin";

  const [openPanel, setOpenPanel] = useState(false);
  const [loading, setLoading] = useState(false);
  const [bookings, setBookings] = useState<ExpertBookingDto[]>([]);
  const [chatBookingId, setChatBookingId] = useState<number | null>(null);
  const [badgeCount, setBadgeCount] = useState(0);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const loadBookings = useCallback(async () => {
    if (!visible) return;
    setLoading(true);
    try {
      const list = asExpert
        ? await bookingService.getExpertBookings()
        : await bookingService.getMyBookings();
      const active = (list || [])
        .map((b) => ({ ...b, status: normalizeBookingStatus(b.status) }))
        .filter((b) => isActiveBookingStatus(b.status));
      active.sort((a, b) => {
        const at = new Date(a.scheduledStartTime || a.createdAt).getTime();
        const bt = new Date(b.scheduledStartTime || b.createdAt).getTime();
        return bt - at;
      });
      setBookings(active);
      setBadgeCount(active.length);
    } catch {
      setBookings([]);
      setBadgeCount(0);
    } finally {
      setLoading(false);
    }
  }, [visible, asExpert]);

  useEffect(() => {
    if (!visible) return;
    setPos(loadSavedPos());
    setReady(true);
  }, [visible]);

  useEffect(() => {
    if (!visible || !ready) return;
    const onResize = () => setPos((p) => clampPos(p.x, p.y));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [visible, ready]);

  useEffect(() => {
    if (!visible) return;
    void loadBookings();
    const unsubs = [
      onRealtime(RealtimeEvents.BookingUpdated, () => void loadBookings()),
      onRealtime(RealtimeEvents.BookingChatMessage, () => void loadBookings()),
    ];
    return () => unsubs.forEach((u) => u());
  }, [visible, loadBookings]);

  useEffect(() => {
    if (!openPanel || !visible) return;
    void loadBookings();
  }, [openPanel, visible, loadBookings]);

  if (!visible || !ready) return null;

  const openChat = (id: number) => {
    setOpenPanel(false);
    setChatBookingId(id);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    drag.moved = true;
    setDragging(true);
    setOpenPanel(false);
    setPos(clampPos(drag.originX + dx, drag.originY + dy));
  };

  const endDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    const wasDrag = drag.moved;
    dragRef.current = null;
    setDragging(false);
    if (wasDrag) {
      setPos((p) => {
        const next = clampPos(p.x, p.y);
        try {
          localStorage.setItem(FAB_POS_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
      return;
    }
    setOpenPanel((v) => !v);
  };

  const panelStyle: CSSProperties = (() => {
    const panelW = Math.min(window.innerWidth - 32, 352);
    const spaceRight = window.innerWidth - pos.x;
    const openLeft = spaceRight < panelW + 16;
    const above = pos.y > 320;
    return {
      left: openLeft ? pos.x + FAB_SIZE - panelW : pos.x,
      top: above ? undefined : pos.y + FAB_SIZE + 12,
      bottom: above ? window.innerHeight - pos.y + 12 : undefined,
      width: panelW,
    };
  })();

  return (
    <>
      {openPanel && (
        <div
          className="fixed z-[60] rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden"
          style={panelStyle}
        >
          <div className="flex items-center justify-between gap-2 bg-[#0F2B46] px-4 py-3 text-white">
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">
                {asExpert ? "Chat với học viên" : "Chat với chuyên gia"}
              </p>
              <p className="text-[11px] text-sky-100/90">Phòng trao đổi 1-on-1 đang mở</p>
            </div>
            <button
              type="button"
              onClick={() => setOpenPanel(false)}
              className="rounded-lg p-1 hover:bg-white/10 cursor-pointer"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tải lịch hẹn...
              </div>
            ) : bookings.length === 0 ? (
              <div className="px-4 py-6 text-center space-y-3">
                <p className="text-xs text-slate-500">
                  {asExpert
                    ? "Chưa có lịch hẹn đang mở với học viên."
                    : "Bạn chưa có lịch trao đổi đang mở với chuyên gia."}
                </p>
                {!asExpert ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPanel(false);
                      navigate("booking");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2B46] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    Đặt lịch 1-on-1
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPanel(false);
                      navigate("expert");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2B46] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    Mở trang chuyên gia
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {bookings.map((b) => {
                  const windowState = getBookingSessionWindow(b);
                  return (
                    <li key={b.id}>
                      <button
                        type="button"
                        disabled={!windowState.canOpen}
                        onClick={() => {
                          if (!windowState.canOpen) return;
                          openChat(b.id);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-slate-50 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            Booking #{b.id}
                          </span>
                          <span className="rounded-full bg-emerald-50 border border-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            {b.status}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          REQ-{b.reviewRequestId} · Bài nộp #{b.submissionId}
                          {b.scheduledStartTime
                            ? ` · ${new Date(b.scheduledStartTime).toLocaleString("vi-VN")}`
                            : ""}
                        </p>
                        <p
                          className={`mt-1 text-[11px] font-semibold ${
                            windowState.canOpen ? "text-[#0F2B46]" : "text-amber-700"
                          }`}
                        >
                          {windowState.canOpen
                            ? "Mở phòng chat →"
                            : windowState.reason || "Chưa đến giờ hẹn"}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={`fixed z-[61] flex h-14 w-14 items-center justify-center rounded-full bg-[#0F2B46] text-white shadow-lg shadow-[#0F2B46]/35 hover:bg-[#173e63] transition touch-none select-none ${
          dragging ? "cursor-grabbing scale-105" : "cursor-grab"
        }`}
        style={{ left: pos.x, top: pos.y }}
        aria-label={asExpert ? "Phòng chat với học viên" : "Phòng chat với chuyên gia"}
        title="Kéo để di chuyển · Bấm để mở chat"
      >
        {openPanel ? <X className="h-6 w-6 pointer-events-none" /> : <MessageCircle className="h-6 w-6 pointer-events-none" />}
        {!openPanel && badgeCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white ring-2 ring-white pointer-events-none">
            {badgeCount}
          </span>
        )}
      </button>

      {chatBookingId != null && (
        <BookingChatRoomModal
          bookingId={chatBookingId}
          onClose={() => setChatBookingId(null)}
          onStatusChange={() => void loadBookings()}
        />
      )}
    </>
  );
}
