import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, MessageSquareText, Plus, Send, X } from "lucide-react";
import { toast } from "../../utils/systemToast";
import { useApp } from "../../contexts/AppContext";
import { isInstructorRole, isLearnerRole } from "../../utils/roles";
import { cohortService, type LearnerCohortDto } from "../../services/cohortService";
import {
  instructorChatService,
  type InstructorChatMessageDto,
  type InstructorConversationDto,
} from "../../services/instructorChatService";
import { classNames } from "../../utils/format";
import { onRealtime, RealtimeEvents } from "../../services/realtimeClient";
import { resolveAvatarUrl } from "../../services/userService";

function isActiveMemberStatus(status: unknown) {
  const s = String(status ?? "").toLowerCase();
  return s === "active" || s === "0";
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || "?";
}

function Avatar({
  name,
  url,
  size = "md",
}: {
  name: string;
  url?: string | null;
  size?: "sm" | "md";
}) {
  const dim = size === "sm" ? "h-9 w-9 text-[11px]" : "h-10 w-10 text-xs";
  const src = resolveAvatarUrl(url);
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={`${dim} shrink-0 rounded-full object-cover border border-slate/15`}
      />
    );
  }
  return (
    <span
      className={`${dim} grid shrink-0 place-items-center rounded-full bg-emerald-700/15 font-bold text-emerald-900`}
    >
      {initials(name)}
    </span>
  );
}

export function InstructorMessengerModal({
  onClose,
  onUnreadChange,
}: {
  onClose: () => void;
  onUnreadChange?: () => void;
}) {
  const { user, role } = useApp();
  const asInstructor = role === "instructor" || role === "admin" || isInstructorRole(user?.roles);
  const asLearner = role === "learner" || (isLearnerRole(user?.roles) && role === "learner");

  const [loading, setLoading] = useState(true);
  const [conversations, setConversations] = useState<InstructorConversationDto[]>([]);
  const [learnerCohorts, setLearnerCohorts] = useState<LearnerCohortDto[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [messages, setMessages] = useState<InstructorChatMessageDto[]>([]);
  const [selectedMeta, setSelectedMeta] = useState<InstructorConversationDto | null>(null);
  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [opening, setOpening] = useState(false);
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadInbox = useCallback(async () => {
    try {
      const [threads, myCohorts] = await Promise.all([
        instructorChatService.listConversations().catch(() => []),
        asLearner
          ? cohortService.getMyCohorts().catch(() => [] as LearnerCohortDto[])
          : Promise.resolve([] as LearnerCohortDto[]),
      ]);
      setConversations(threads || []);
      setLearnerCohorts((myCohorts || []).filter((c) => isActiveMemberStatus(c.memberStatus)));
      setSelectedId((prev) => {
        if (prev != null) return prev;
        return (threads || [])[0]?.id ?? null;
      });
    } finally {
      setLoading(false);
    }
  }, [asLearner]);

  const loadThread = useCallback(async (id: number) => {
    try {
      const data = await instructorChatService.getConversation(id);
      setSelectedMeta(data.conversation);
      setMessages(data.messages || []);
      setConversations((prev) =>
        prev.map((item) => (item.id === id ? { ...item, unreadCount: 0 } : item))
      );
      onUnreadChange?.();
    } catch (err) {
      console.warn("Could not load thread:", err);
    }
  }, [onUnreadChange]);

  useEffect(() => {
    void loadInbox();
    const unsub = onRealtime(RealtimeEvents.InstructorChatMessage, () => {
      void loadInbox();
    });
    return () => unsub();
  }, [loadInbox]);

  useEffect(() => {
    if (selectedId == null) {
      setMessages([]);
      setSelectedMeta(null);
      return;
    }
    void loadThread(selectedId);
    const unsub = onRealtime(RealtimeEvents.InstructorChatMessage, (payload) => {
      const msg = payload as { conversationId?: number };
      if (msg?.conversationId === selectedId) {
        void loadThread(selectedId);
      }
    });
    return () => unsub();
  }, [selectedId, loadThread]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedId]);

  const peer = useMemo(() => {
    const c = selectedMeta || conversations.find((x) => x.id === selectedId) || null;
    if (!c) return null;
    if (asInstructor) {
      return {
        name: c.learnerName,
        avatarUrl: c.learnerAvatarUrl,
        subtitle: c.cohortCode ? `${c.cohortCode} · ${c.cohortName || "Lớp học"}` : "Học viên",
      };
    }
    return {
      name: c.instructorName,
      avatarUrl: c.instructorAvatarUrl,
      subtitle: c.cohortCode ? `${c.cohortCode} · ${c.cohortName || "Lớp học"}` : "Giảng viên",
    };
  }, [selectedMeta, conversations, selectedId, asInstructor]);

  const selectConversation = (id: number) => {
    setSelectedId(id);
    setMobileShowChat(true);
  };

  const openFromCohort = async (cohort: LearnerCohortDto) => {
    setOpening(true);
    try {
      const detail = await instructorChatService.openConversation({ cohortId: cohort.cohortId });
      setSelectedId(detail.conversation.id);
      setSelectedMeta(detail.conversation);
      setMessages(detail.messages || []);
      setMobileShowChat(true);
      await loadInbox();
    } catch (err: unknown) {
      toast.alert(err instanceof Error ? err.message : "Không mở được chat.");
    } finally {
      setOpening(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (selectedId == null) return;
    const text = inputText.trim();
    if (!text || isSending) return;
    setInputText("");
    setIsSending(true);
    try {
      const msg = await instructorChatService.sendMessage(selectedId, text);
      setMessages((prev) => [...prev, msg]);
      await Promise.all([loadThread(selectedId), loadInbox()]);
    } catch (err: unknown) {
      toast.alert(err instanceof Error ? err.message : "Không gửi được tin nhắn.");
      setInputText(text);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        className="absolute inset-0 bg-navy/45 backdrop-blur-[2px]"
        aria-label="Đóng messenger lớp học"
        onClick={onClose}
      />

      <div className="relative z-10 flex h-[min(720px,92vh)] w-full max-w-5xl overflow-hidden rounded-2xl border border-slate/20 bg-white shadow-2xl">
        {/* Left: conversation list */}
        <aside
          className={classNames(
            "flex w-full flex-col border-r border-slate/15 bg-[#f7faf8] sm:w-[320px] sm:shrink-0",
            mobileShowChat ? "hidden sm:flex" : "flex"
          )}
        >
          <div className="flex items-center justify-between border-b border-slate/15 px-4 py-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                Chat lớp học
              </p>
              <h3 className="text-sm font-bold text-navy">
                {asInstructor ? "Tin nhắn từ học viên" : "Giảng viên của bạn"}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate hover:bg-white hover:text-navy"
              aria-label="Đóng"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate">
                <Loader2 size={14} className="animate-spin" /> Đang tải...
              </div>
            ) : conversations.length === 0 ? (
              <p className="px-3 py-8 text-center text-[11px] leading-5 text-slate">
                {asInstructor
                  ? "Chưa có học viên nào nhắn tin. Khi learner gửi tin, tên và ảnh sẽ hiện ở đây."
                  : "Chưa có hội thoại. Chọn lớp bên dưới để bắt đầu nhắn giảng viên."}
              </p>
            ) : (
              <div className="space-y-1">
                {conversations.map((c) => {
                  const name = asInstructor ? c.learnerName : c.instructorName;
                  const avatar = asInstructor ? c.learnerAvatarUrl : c.instructorAvatarUrl;
                  const active = c.id === selectedId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => selectConversation(c.id)}
                      className={classNames(
                        "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition",
                        active
                          ? "bg-emerald-700/10 ring-1 ring-emerald-700/25"
                          : "hover:bg-white"
                      )}
                    >
                      <Avatar name={name} url={avatar} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-navy">{name}</span>
                          {c.unreadCount > 0 ? (
                            <span className="rounded-full bg-emerald-700 px-1.5 py-0.5 text-[9px] font-bold text-white">
                              {c.unreadCount}
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-slate">
                          {c.lastMessagePreview ||
                            (c.cohortCode ? `Lớp ${c.cohortCode}` : "Hội thoại lớp học")}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {asLearner && learnerCohorts.length > 0 ? (
              <div className="mt-3 border-t border-slate/10 pt-2">
                <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-wider text-slate/70">
                  Bắt đầu chat theo lớp
                </p>
                <div className="space-y-1">
                  {learnerCohorts.map((c) => (
                    <button
                      key={c.cohortId}
                      type="button"
                      disabled={opening}
                      onClick={() => void openFromCohort(c)}
                      className="flex w-full items-center gap-2 rounded-xl border border-dashed border-emerald-700/25 bg-white/70 px-2.5 py-2 text-left text-xs transition hover:border-emerald-700/45 disabled:opacity-60"
                    >
                      <Plus size={13} className="text-emerald-700" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold text-navy">
                          {c.instructorName || `Giảng viên #${c.instructorId}`}
                        </span>
                        <span className="block truncate text-[10px] text-slate">
                          {c.code} · {c.name}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </aside>

        {/* Right: chat pane */}
        <section
          className={classNames(
            "flex min-w-0 flex-1 flex-col bg-white",
            mobileShowChat ? "flex" : "hidden sm:flex"
          )}
        >
          {selectedId == null || !peer ? (
            <div className="grid flex-1 place-items-center px-6 text-center">
              <div>
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-emerald-700/10 text-emerald-800">
                  <MessageSquareText size={22} />
                </span>
                <p className="mt-3 text-sm font-bold text-navy">Chọn một hội thoại</p>
                <p className="mt-1 text-xs text-slate">
                  {asInstructor
                    ? "Danh sách bên trái chỉ hiện học viên đã gửi tin nhắn."
                    : "Chọn giảng viên / lớp để bắt đầu trao đổi."}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 border-b border-slate/15 px-4 py-3">
                <button
                  type="button"
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-slate hover:bg-mist sm:hidden"
                  onClick={() => setMobileShowChat(false)}
                >
                  ← Danh sách
                </button>
                <Avatar name={peer.name} url={peer.avatarUrl} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-navy">{peer.name}</p>
                  <p className="truncate text-[11px] text-slate">{peer.subtitle}</p>
                </div>
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto bg-[#eef3f7] px-4 py-3">
                {messages.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate">
                    Chưa có tin nhắn trong hội thoại này.
                  </p>
                ) : (
                  messages.map((m) => {
                    const mine =
                      (asInstructor && m.senderRole === "Instructor") ||
                      (!asInstructor && m.senderRole === "Learner");
                    return (
                      <div
                        key={m.id}
                        className={classNames("flex", mine ? "justify-end" : "justify-start")}
                      >
                        <div
                          className={classNames(
                            "max-w-[75%] rounded-2xl px-3.5 py-2 text-xs leading-5 shadow-2xs",
                            mine
                              ? "rounded-br-md bg-navy text-white"
                              : "rounded-bl-md border border-slate/15 bg-white text-navy"
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">{m.content}</p>
                          <p
                            className={classNames(
                              "mt-1 text-[10px]",
                              mine ? "text-white/65" : "text-slate/65"
                            )}
                          >
                            {new Date(m.sentAt).toLocaleString("vi-VN")}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form
                onSubmit={(e) => void handleSend(e)}
                className="flex items-end gap-2 border-t border-slate/15 bg-white px-3 py-3"
              >
                <textarea
                  rows={2}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={asInstructor ? "Trả lời học viên..." : "Nhắn cho giảng viên..."}
                  className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate/20 px-3 py-2 text-xs text-navy outline-none focus:border-navy/40 focus:ring-1 focus:ring-navy/15"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                />
                <button
                  type="submit"
                  disabled={isSending || !inputText.trim()}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white transition hover:bg-emerald-800 disabled:opacity-50"
                  aria-label="Gửi"
                >
                  {isSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
