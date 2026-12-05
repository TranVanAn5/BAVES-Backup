import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { GraduationCap } from "lucide-react";
import { useApp } from "../../contexts/AppContext";
import { instructorChatService } from "../../services/instructorChatService";
import { InstructorMessengerModal } from "../../features/training/InstructorMessengerModal";
import { onRealtime, RealtimeEvents } from "../../services/realtimeClient";

/**
 * FAB chat lớp học (Learner ↔ Instructor), tách biệt Expert booking FAB.
 * Chỉ hiện trong không gian học viên và giảng viên. Có thể kéo thả vị trí.
 */
const FAB_POS_KEY = "ba-ves.instructor-chat-fab.pos";
const FAB_SIZE = 48;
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

function defaultPos(raiseAboveExpert: boolean) {
  const bottomOffset = raiseAboveExpert ? 88 : 20;
  return clampPos(window.innerWidth - FAB_SIZE - 20, window.innerHeight - FAB_SIZE - bottomOffset);
}

function loadSavedPos(raiseAboveExpert: boolean): { x: number; y: number } {
  try {
    const raw = localStorage.getItem(FAB_POS_KEY);
    if (!raw) return defaultPos(raiseAboveExpert);
    const parsed = JSON.parse(raw) as { x?: number; y?: number };
    if (typeof parsed.x !== "number" || typeof parsed.y !== "number") {
      return defaultPos(raiseAboveExpert);
    }
    return clampPos(parsed.x, parsed.y);
  } catch {
    return defaultPos(raiseAboveExpert);
  }
}

export function InstructorChatFab() {
  const { user, role } = useApp();
  const asInstructor = role === "instructor";
  const asLearner = role === "learner";
  const showFab = Boolean(user) && (asLearner || asInstructor);
  const raiseAboveExpert = asLearner;

  const [open, setOpen] = useState(false);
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

  const refreshBadge = useCallback(async () => {
    if (!showFab) return;
    try {
      const threads = await instructorChatService.listConversations();
      setBadgeCount((threads || []).reduce((sum, c) => sum + (c.unreadCount || 0), 0));
    } catch {
      setBadgeCount(0);
    }
  }, [showFab]);

  useEffect(() => {
    if (!showFab) return;
    void refreshBadge();
    const unsub = onRealtime(RealtimeEvents.InstructorChatMessage, () => {
      void refreshBadge();
    });
    return () => unsub();
  }, [showFab, refreshBadge]);

  useEffect(() => {
    if (!showFab) {
      setReady(false);
      return;
    }
    setPos(loadSavedPos(raiseAboveExpert));
    setReady(true);
  }, [showFab, raiseAboveExpert]);

  useEffect(() => {
    if (!showFab || !ready) return;
    const onResize = () => setPos((p) => clampPos(p.x, p.y));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [showFab, ready]);

  const title = useMemo(
    () => (asInstructor ? "Tin nhắn lớp học" : "Chat giảng viên"),
    [asInstructor]
  );

  if (!showFab || !ready) return null;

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
    setOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={`fixed z-[58] flex h-12 w-12 touch-none items-center justify-center rounded-full bg-emerald-700 text-white shadow-lg shadow-emerald-900/25 transition hover:bg-emerald-800 ${
          dragging ? "cursor-grabbing scale-105" : "cursor-grab"
        }`}
        style={{ left: pos.x, top: pos.y }}
        aria-label={title}
        title={`${title} · Kéo để di chuyển`}
      >
        <GraduationCap size={20} />
        {badgeCount > 0 ? (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-brass px-1 text-[10px] font-extrabold text-navy">
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <InstructorMessengerModal
          onUnreadChange={() => void refreshBadge()}
          onClose={() => {
            setOpen(false);
            void refreshBadge();
          }}
        />
      ) : null}
    </>
  );
}
