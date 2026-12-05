import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronRight,
  BookOpen,
  ClipboardCheck,
  Clock3,
  FileText,
  History,
  MessageSquareQuote,
  RefreshCw,
  Send,
  StickyNote,
  UserCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "../../utils/systemToast";
import { systemConfirm } from "../../utils/systemConfirm";
import { useEffect, useRef, useState } from "react";
import { Avatar, AvatarStatusDot } from "@astryxdesign/core/Avatar";
import { Badge as AstryxBadge } from "@astryxdesign/core/Badge";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { ReadableProse } from "../../components/common/ReadableProse";
import { useApp } from "../../contexts/AppContext";
import type { RouteKey } from "../../types/models";
import { classNames } from "../../utils/format";
import { SprintGateBar } from "./SprintReviewPanel";
import {
  simulationService,
  type SessionEventDto,
  type SessionHistoryItemDto,
} from "../../services/simulationService";
import { SessionArtifactsReviewPanel } from "../assessment/SessionArtifactsReviewPanel";
import { SessionBriefReviewPanel } from "../assessment/SessionBriefReviewPanel";
import { AssessmentPage } from "../assessment/AssessmentPage";
import { ExpertGradingReviewPanel } from "../assessment/ExpertGradingReviewPanel";

export function SimulationPage({
  navigate,
  reviewFromHistory = false,
}: {
  navigate: (route: RouteKey) => void;
  /** Mở từ lịch sử mô phỏng — chỉ xem, có nút quay lại, không popup biến cố. */
  reviewFromHistory?: boolean;
}) {
  const {
    activeStakeholderId,
    setActiveStakeholderId,
    messages,
    sendMessage,
    eventOpen,
    setEventOpen,
    isReplying,
    chatAlert,
    clearChatAlert,
    openSettings,
    activeAgents,
    currentSessionId,
    currentScenarioVersionId,
    setCurrentSessionId,
    setCurrentScenarioVersionId,
    loadAgentMessages,
    setActiveDocTarget,
    isWorkspaceReadOnly,
    workspaceReturnRoute,
    setWorkspaceReturnRoute,
    historyReviewPanel,
    setHistoryReviewPanel,
    reopenCurrentSession,
  } = useApp();

  const isReviewMode = reviewFromHistory || isWorkspaceReadOnly;
  const showBriefPanel = isReviewMode && historyReviewPanel === "brief";
  const showArtifactsPanel = isReviewMode && historyReviewPanel === "artifacts";
  const showAssessmentPanel = isReviewMode && historyReviewPanel === "assessment";
  const showExpertPanel = isReviewMode && historyReviewPanel === "expert";

  const [isReopening, setIsReopening] = useState(false);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[activeStakeholderId] || "";
  const setDraft = (value: string) =>
    setDrafts((prev) => ({ ...prev, [activeStakeholderId]: value }));
  const messageListRef = useRef<HTMLDivElement>(null);

  // Events — popup + nút xem; không còn cột phải danh sách biến cố
  const [sessionEvents, setSessionEvents] = useState<SessionEventDto[]>([]);
  const [urgentEvent, setUrgentEvent] = useState<SessionEventDto | null>(null);
  const knownEventIdsRef = useRef<Set<number>>(new Set());

  const dismissedEventsKey = (sessionId: number) => `baves_dismissed_events_${sessionId}`;

  const readDismissedEventIds = (sessionId: number): Set<number> => {
    try {
      const raw = sessionStorage.getItem(dismissedEventsKey(sessionId));
      if (!raw) return new Set();
      const parsed = JSON.parse(raw) as number[];
      return new Set(Array.isArray(parsed) ? parsed.filter((n) => Number.isFinite(n)) : []);
    } catch {
      return new Set();
    }
  };

  const markEventDismissed = (sessionId: number, eventId: number) => {
    const next = readDismissedEventIds(sessionId);
    next.add(eventId);
    sessionStorage.setItem(dismissedEventsKey(sessionId), JSON.stringify([...next]));
  };

  const markOlderEventsDismissed = (
    sessionId: number,
    events: SessionEventDto[],
    current: SessionEventDto
  ) => {
    for (const evt of events) {
      if (evt.id === current.id) continue;
      const older =
        evt.sequenceNo < current.sequenceNo ||
        (evt.sequenceNo === current.sequenceNo && evt.id < current.id);
      if (older) markEventDismissed(sessionId, evt.id);
    }
  };

  const acknowledgeUrgentEvent = () => {
    if (currentSessionId && urgentEvent) {
      markEventDismissed(currentSessionId, urgentEvent.id);
      markOlderEventsDismissed(currentSessionId, sessionEvents, urgentEvent);
    }
    setUrgentEvent(null);
    setEventOpen(false);
  };

  // Session Lifecycle & History state
  const [isCompleting, setIsCompleting] = useState(false);
  const [isAbandoning, setIsAbandoning] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyList, setHistoryList] = useState<SessionHistoryItemDto[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Dynamic active agent from Database
  const activeAgent =
    activeAgents.find(
      (a) =>
        a.stakeholderRole?.toLowerCase() === activeStakeholderId.toLowerCase() ||
        String(a.id) === activeStakeholderId
    ) ||
    activeAgents[0] || {
      id: 0,
      name: "Stakeholder",
      stakeholderRole: "Chưa nạp Persona",
      initials: "SH",
      color: "#e2e8f0",
    };

  // Tải tin nhắn của agent đang chọn
  useEffect(() => {
    if (currentSessionId && activeAgents.length > 0) {
      const agent =
        activeAgents.find(
          (a) =>
            a.stakeholderRole?.toLowerCase() === activeStakeholderId.toLowerCase() ||
            String(a.id) === activeStakeholderId
        ) || activeAgents[0];
      if (agent?.id) {
        const agentKey = agent.stakeholderRole?.toLowerCase() || String(agent.id);
        loadAgentMessages(currentSessionId, agent.id, agentKey);
      }
    }
  }, [activeStakeholderId, currentSessionId, activeAgents]);

  const loadSessionEventsData = async (
    sessionId: number,
    options?: { surfaceUrgent?: boolean }
  ) => {
    const surfaceUrgent = options?.surfaceUrgent !== false && !isReviewMode;
    try {
      const eventsRes = await simulationService.getSessionEvents(sessionId);
      const items = [...(eventsRes?.items || [])].sort(
        (a, b) => a.sequenceNo - b.sequenceNo || a.id - b.id
      );
      setSessionEvents(items);

      if (!surfaceUrgent) {
        for (const evt of items) knownEventIdsRef.current.add(evt.id);
        setUrgentEvent(null);
        setEventOpen(false);
        return;
      }

      const dismissed = readDismissedEventIds(sessionId);
      const wasFirstLoad = knownEventIdsRef.current.size === 0;
      const newlyTriggered = items.filter(
        (evt) => !knownEventIdsRef.current.has(evt.id) && !dismissed.has(evt.id)
      );
      for (const evt of items) knownEventIdsRef.current.add(evt.id);

      const pending =
        newlyTriggered.length > 0
          ? newlyTriggered[newlyTriggered.length - 1]
          : wasFirstLoad
            ? items.filter((evt) => !dismissed.has(evt.id)).at(-1) ?? null
            : null;

      if (pending) {
        markOlderEventsDismissed(sessionId, items, pending);
        setUrgentEvent(pending);
        setEventOpen(true);
      } else {
        setUrgentEvent(null);
      }
    } catch {
      /* ignore poll errors */
    }
  };

  useEffect(() => {
    if (!currentSessionId) return;

    knownEventIdsRef.current = new Set();
    setUrgentEvent(null);
    setEventOpen(false);

    void loadSessionEventsData(currentSessionId, { surfaceUrgent: !isReviewMode });
    if (isReviewMode) return;

    const poll = window.setInterval(() => {
      void loadSessionEventsData(currentSessionId, { surfaceUrgent: true });
    }, 12_000);
    return () => window.clearInterval(poll);
  }, [currentSessionId, isReviewMode, setEventOpen]);

  const submit = async () => {
    const text = draft.trim();
    if (!text) return;

    setDraft("");
    await sendMessage(text);
  };

  const handleBackToHistory = () => {
    setEventOpen(false);
    setUrgentEvent(null);
    setHistoryReviewPanel("interview");
    const target = workspaceReturnRoute || "simulation-history";
    setWorkspaceReturnRoute(null);
    navigate(target);
  };

  const handleReopenSession = async () => {
    if (!currentSessionId) return;
    if (
      !(await systemConfirm(
        "Làm lại phiên này? Trạng thái sẽ chuyển về đang làm — bạn có thể chat và chỉnh sửa docs/artifacts.",
        { title: "Làm lại phiên", confirmLabel: "Làm lại" }
      ))
    ) {
      return;
    }
    setIsReopening(true);
    try {
      const ok = await reopenCurrentSession();
      if (ok) {
        setEventOpen(false);
        setUrgentEvent(null);
        setStatusMessage("Đã mở lại phiên — có thể chỉnh sửa.");
        setTimeout(() => setStatusMessage(null), 3000);
        if (reviewFromHistory) {
          navigate("simulation");
        }
      } else {
        toast.alert("Không mở lại được phiên. Thử lại sau.");
      }
    } finally {
      setIsReopening(false);
    }
  };

  // Kết thúc phỏng vấn → Docs. Không gọi completeSession ở đây:
  // trạng thái Completed chỉ sau «Nộp bài nghiệm thu (Final Submit)».
  const handleCompleteSession = async () => {
    if (!currentSessionId) return;
    if (
      !(await systemConfirm(
        "Kết thúc phần phỏng vấn và chuyển sang Soạn Docs? Phiên vẫn đang làm cho đến khi bạn Nộp bài nghiệm thu ở Hồ sơ bàn giao.",
        { title: "Kết thúc phỏng vấn", confirmLabel: "Tiếp tục" }
      ))
    ) {
      return;
    }
    setIsCompleting(true);
    try {
      setStatusMessage("Đã kết thúc phỏng vấn. Hãy thể hiện phân tích trên Docs.");
      setTimeout(() => {
        setStatusMessage(null);
        navigate("docs");
      }, 800);
    } finally {
      setIsCompleting(false);
    }
  };

  // Hủy phiên thực hành
  const handleAbandonSession = async () => {
    if (!currentSessionId) return;
    if (
      !(await systemConfirm("Bạn có chắc chắn muốn hủy bỏ phiên mô phỏng này?", {
        title: "Hủy phiên",
        confirmLabel: "Hủy phiên",
        tone: "error",
      }))
    ) {
      return;
    }
    setIsAbandoning(true);
    try {
      await simulationService.abandonSession(currentSessionId);
      setStatusMessage("Đã hủy bỏ phiên mô phỏng.");
      setTimeout(() => {
        setStatusMessage(null);
        setCurrentSessionId(null);
        navigate("scenarios");
      }, 1500);
    } catch (err: any) {
      toast.alert("Lỗi khi hủy phiên: " + (err?.message || "Không xác định"));
    } finally {
      setIsAbandoning(false);
    }
  };

  // Mở modal lịch sử phiên
  const handleOpenHistory = async () => {
    setShowHistoryModal(true);
    setIsLoadingHistory(true);
    try {
      const list = await simulationService.getMySessions();
      setHistoryList(list || []);
    } catch (err) {
      console.error("Lỗi tải lịch sử phiên:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    const messageList = messageListRef.current;
    if (!messageList) return;
    messageList.scrollTo({ top: messageList.scrollHeight, behavior: "smooth" });
  }, [activeAgent.id, isReplying, messages.length]);

  return (
    <div>
      {isReviewMode ? (
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          {(reviewFromHistory || workspaceReturnRoute) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={handleBackToHistory}
              className="h-7 gap-1.5 border-slate/20 px-3 text-[11px] font-bold text-navy"
            >
              <ArrowLeft size={12} />
              Về lịch sử mô phỏng
            </Button>
          )}
          <div className="flex rounded-lg border border-slate/20 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setHistoryReviewPanel("brief")}
              className={classNames(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition",
                historyReviewPanel === "brief"
                  ? "bg-navy text-white"
                  : "text-slate hover:bg-mist/40 hover:text-navy"
              )}
            >
              <BookOpen size={12} />
              Đề bài
            </button>
            <button
              type="button"
              onClick={() => setHistoryReviewPanel("interview")}
              className={classNames(
                "rounded-md px-2.5 py-1 text-[11px] font-bold transition",
                historyReviewPanel === "interview"
                  ? "bg-navy text-white"
                  : "text-slate hover:bg-mist/40 hover:text-navy"
              )}
            >
              Phỏng vấn
            </button>
            <button
              type="button"
              onClick={() => setHistoryReviewPanel("artifacts")}
              className={classNames(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition",
                historyReviewPanel === "artifacts"
                  ? "bg-navy text-white"
                  : "text-slate hover:bg-mist/40 hover:text-navy"
              )}
            >
              <StickyNote size={12} />
              Artifacts
            </button>
            <button
              type="button"
              onClick={() => setHistoryReviewPanel("assessment")}
              className={classNames(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition",
                historyReviewPanel === "assessment"
                  ? "bg-navy text-white"
                  : "text-slate hover:bg-mist/40 hover:text-navy"
              )}
            >
              <ClipboardCheck size={12} />
              Nghiệm thu
            </button>
            <button
              type="button"
              onClick={() => setHistoryReviewPanel("expert")}
              className={classNames(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition",
                historyReviewPanel === "expert"
                  ? "bg-navy text-white"
                  : "text-slate hover:bg-mist/40 hover:text-navy"
              )}
            >
              <UserCheck size={12} />
              Expert chấm
            </button>
          </div>
          <div className="flex items-center gap-2">
            {historyReviewPanel === "expert" ? (
              <Button
                size="sm"
                onClick={() => {
                  try {
                    sessionStorage.setItem("ba-ves.booking.openCreate", "1");
                  } catch {
                    /* ignore */
                  }
                  navigate("booking");
                }}
                className="h-7 gap-1.5 bg-emerald-600 px-3 text-[11px] font-bold text-white hover:bg-emerald-700"
              >
                <CalendarPlus size={12} />
                Đặt lịch nhanh
              </Button>
            ) : null}
            <Button
              size="sm"
              onClick={() => void handleReopenSession()}
              disabled={isReopening}
              className="h-7 gap-1.5 bg-navy px-3 text-[11px] font-bold text-white"
            >
              <RefreshCw size={12} className={isReopening ? "animate-spin" : ""} />
              {isReopening ? "Đang mở lại…" : "Làm lại"}
            </Button>
          </div>
        </div>
      ) : null}
      {showBriefPanel ? (
        <div className="rounded-2xl border border-slate/15 bg-white p-4 shadow-xs sm:p-5 min-h-[540px] xl:min-h-[calc(100dvh-132px)]">
          <SessionBriefReviewPanel versionId={currentScenarioVersionId} />
        </div>
      ) : showAssessmentPanel ? (
        <div className="rounded-2xl border border-slate/15 bg-white p-4 shadow-xs sm:p-5 min-h-[540px] xl:min-h-[calc(100dvh-132px)]">
          <AssessmentPage navigate={navigate} embedded />
        </div>
      ) : showExpertPanel ? (
        <div className="rounded-2xl border border-slate/15 bg-white p-4 shadow-xs sm:p-5 min-h-[540px] xl:min-h-[calc(100dvh-132px)]">
          <ExpertGradingReviewPanel navigate={navigate} />
        </div>
      ) : showArtifactsPanel ? (
        <div className="rounded-2xl border border-slate/15 bg-white p-4 shadow-xs sm:p-5 min-h-[540px] xl:min-h-[calc(100dvh-132px)]">
          <SessionArtifactsReviewPanel sessionId={currentSessionId} />
        </div>
      ) : (
      <div className="flex flex-col rounded-2xl border border-slate/15 bg-white shadow-xs overflow-hidden min-h-[540px] xl:h-[calc(100dvh-132px)]">
      {/* Toast thông báo */}
      {statusMessage && (
        <div className="bg-emerald-600 px-4 py-1.5 text-center text-xs font-semibold text-white shadow-xs animate-fade-in shrink-0">
          {statusMessage}
        </div>
      )}

      {currentSessionId && (
        <SprintGateBar
          sessionId={currentSessionId}
          onReviewed={(result) => {
            void loadSessionEventsData(currentSessionId, { surfaceUrgent: !isReviewMode });
            const done = (result.status || "").trim().toLowerCase() === "finalized";
            setStatusMessage(
              done
                ? `AI đã đánh giá Sprint ${result.sprintNo}. Kết quả đã lưu vào hồ sơ.`
                : `Review Sprint ${result.sprintNo} chưa được chốt (status: ${result.status || "unknown"}). Thử lại nếu hồ sơ trống.`
            );
            window.setTimeout(() => setStatusMessage(null), 5000);
          }}
          onOpenArtifacts={() => navigate("artifacts")}
        />
      )}

      {/* 2-Column Studio Layout */}
      <div className="grid flex-1 xl:min-h-0 xl:grid-cols-[245px_minmax(0,1fr)]">
        {/* Left Column: Stakeholders Roster & Session Controls */}
        <aside className="flex flex-col justify-between border-b border-slate/15 bg-[#f8fafc] xl:min-h-0 xl:border-b-0 xl:border-r">
          {/* Left Header */}
          <div className="flex h-13 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-extrabold text-navy">Stakeholders</span>
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-100 px-1.5 text-[11px] font-bold text-blue-800">
                {activeAgents.length}
              </span>
              {currentSessionId && (
                <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                  #{currentSessionId}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleOpenHistory}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-navy hover:bg-slate-100 transition cursor-pointer shrink-0"
            >
              <History size={13} className="text-blue-700" />
              <span>Lịch sử</span>
            </button>
          </div>

          {/* Stakeholder List */}
          <div className="flex-1 overflow-x-auto p-2.5 xl:overflow-y-auto">
            {activeAgents.length > 0 ? (
              <div className="space-y-1.5">
                {activeAgents.map((agent) => {
                  const isSelected =
                    agent.stakeholderRole?.toLowerCase() === activeStakeholderId.toLowerCase() ||
                    String(agent.id) === activeStakeholderId;

                  return (
                    <button
                      type="button"
                      key={agent.id}
                      onClick={() =>
                        setActiveStakeholderId(agent.stakeholderRole?.toLowerCase() || String(agent.id))
                      }
                      className={classNames(
                        "flex w-full items-center gap-2.5 rounded-xl p-2.5 text-left transition-all cursor-pointer",
                        isSelected
                          ? "border border-blue-300 border-l-4 border-l-[#1d4ed8] bg-blue-50/90 text-navy shadow-2xs"
                          : "border border-slate-200/80 bg-white text-slate-800 hover:border-blue-200 hover:bg-slate-50"
                      )}
                    >
                      <Avatar
                        name={agent.name}
                        size="sm"
                        status={<AvatarStatusDot variant="success" label="Trực tuyến" />}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={classNames(
                            "truncate text-xs font-bold",
                            isSelected ? "text-[#102a43]" : "text-slate-800"
                          )}
                        >
                          {agent.name}
                        </div>
                        <div
                          className={classNames(
                            "truncate text-[11px] font-medium",
                            isSelected ? "text-[#1d4ed8]" : "text-slate-500"
                          )}
                        >
                          {agent.stakeholderRole || "Stakeholder"}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-3">
                <EmptyState
                  title="Chưa có Stakeholder"
                  description="Khởi tạo phiên phỏng vấn từ trang Kịch bản để nạp tác tử AI."
                />
              </div>
            )}
          </div>

          {/* Left Footer: Session Lifecycle Controls */}
          <div className="shrink-0 space-y-2 border-t border-slate-200 bg-white p-2.5">
            <button
              type="button"
              disabled={!currentSessionId || isCompleting || isWorkspaceReadOnly}
              onClick={() => void handleCompleteSession()}
              className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#1b365d] px-3 text-xs font-bold text-white shadow-xs transition hover:bg-[#102a43] disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 size={14} className="text-emerald-300 shrink-0" />
              <span>
                {isWorkspaceReadOnly
                  ? "Chỉ xem · Đã nghiệm thu"
                  : isCompleting
                    ? "Đang lưu..."
                    : "Kết thúc phiên → Docs"}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const latest = sessionEvents.at(-1) ?? urgentEvent;
                  if (latest) setUrgentEvent(latest);
                  setEventOpen(true);
                }}
                className={classNames(
                  "flex h-8 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-bold transition cursor-pointer whitespace-nowrap",
                  urgentEvent
                    ? "animate-pulse border-amber-500 bg-amber-400 text-amber-950 shadow-sm"
                    : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                )}
              >
                <AlertTriangle size={13} className={urgentEvent ? "text-amber-950" : "text-amber-600"} />
                <span>Xem biến cố ({sessionEvents.length})</span>
              </button>

              <button
                type="button"
                disabled={isAbandoning || !currentSessionId || isWorkspaceReadOnly}
                onClick={handleAbandonSession}
                className="flex h-8 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <XCircle size={13} className="text-rose-600 shrink-0" />
                <span>Hủy phiên</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Center Column: Live Conversation Transcript */}
        <section className="flex min-h-0 flex-col border-b border-slate/15 xl:border-b-0">
          {urgentEvent && !isReviewMode && (
            <button
              type="button"
              onClick={() => setEventOpen(true)}
              className="flex w-full items-start gap-3 border-b border-amber-600/40 bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-left text-amber-950 shadow-md animate-pulse cursor-pointer"
            >
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/25">
                <AlertTriangle size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-extrabold uppercase tracking-wide">
                  Biến cố quan trọng · #{urgentEvent.sequenceNo}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-xs font-semibold leading-5">
                  {urgentEvent.eventContentSnapshot ||
                    "Có sự kiện kịch bản mới — bấm để xem chi tiết."}
                </span>
              </span>
              <span className="shrink-0 self-center rounded-lg bg-white/90 px-2.5 py-1 text-[11px] font-bold text-amber-950">
                Xem ngay
              </span>
            </button>
          )}

          {/* Stakeholder Profile Header */}
          <div className="flex h-13 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                name={activeAgent.name}
                size="sm"
                status={<AvatarStatusDot variant="success" label="Sẵn sàng" />}
              />
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="truncate text-sm font-bold text-navy">{activeAgent.name}</h2>
                <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
                  {activeAgent.stakeholderRole || "Stakeholder"}
                </span>
              </div>
            </div>

            <div className="hidden sm:flex items-center shrink-0">
              <StatusDot variant="success" label="Sẵn sàng phản hồi" />
            </div>
          </div>

          {/* Chat Transcript Area */}
          <div ref={messageListRef} className="flex-1 space-y-3.5 overflow-y-auto p-4 bg-[#f4f7fb]">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-6">
                <EmptyState
                  icon={<MessageSquareQuote size={28} />}
                  title="Chưa có lượt trao đổi nào"
                  description={`Hãy đặt câu hỏi phỏng vấn với ${activeAgent.name} để khơi gợi yêu cầu và thu thập bằng chứng.`}
                />
              </div>
            ) : (
              messages.map((message) => (
                <div
                  key={message.id}
                  className={classNames(
                    "flex flex-col",
                    message.sender === "learner" ? "items-end" : "items-start"
                  )}
                >
                  <div className="flex items-center gap-2 px-1 text-[11px] font-medium text-slate-600">
                    <span>{message.sender === "learner" ? "Bạn (BA)" : activeAgent.name}</span>
                    <span>·</span>
                    <span>{message.time}</span>
                  </div>

                  <div
                    className={classNames(
                      "mt-1 max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-5 sm:max-w-[75%]",
                      message.sender === "learner"
                        ? "bg-[#1d4ed8] text-white rounded-br-xs shadow-sm"
                        : "bg-white text-slate-800 border border-slate-200/90 rounded-bl-xs shadow-xs"
                    )}
                  >
                    <p
                      className={classNames(
                        "whitespace-pre-wrap",
                        message.sender === "learner" ? "text-white font-medium" : "text-slate-800"
                      )}
                    >
                      {message.text}
                    </p>

                  </div>
                </div>
              ))
            )}

            {isReplying && (
              <div className="flex">
                <div className="flex items-center gap-2 rounded-2xl rounded-bl-xs border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 shadow-xs">
                  <span className="h-2 w-2 animate-ping rounded-full bg-amber-500" />
                  {activeAgent.name} đang soạn tin nhắn…
                </div>
              </div>
            )}
          </div>

          {chatAlert && (
            <div
              className={`shrink-0 border-t px-3 py-2.5 ${
                chatAlert.kind === "quota"
                  ? "border-amber-200 bg-amber-50"
                  : "border-rose-200 bg-rose-50"
              }`}
              role="alert"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  size={16}
                  className={`mt-0.5 shrink-0 ${
                    chatAlert.kind === "quota" ? "text-amber-700" : "text-rose-700"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-xs font-bold ${
                      chatAlert.kind === "quota" ? "text-amber-900" : "text-rose-900"
                    }`}
                  >
                    {chatAlert.kind === "quota"
                      ? "API Key hết hạn mức / không hợp lệ"
                      : chatAlert.kind === "agent"
                        ? "Stakeholder Agent không phản hồi"
                        : "Không gửi được tin nhắn"}
                  </p>
                  <p
                    className={`mt-0.5 text-xs leading-5 ${
                      chatAlert.kind === "quota" ? "text-amber-900/90" : "text-rose-900/90"
                    }`}
                  >
                    {chatAlert.message}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {chatAlert.kind === "quota" && (
                      <Button
                        type="button"
                        className="h-7 px-2.5 text-[11px]"
                        onClick={() => {
                          clearChatAlert();
                          openSettings("ai");
                        }}
                      >
                        Đổi API Key
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => clearChatAlert()}
                    >
                      Đóng
                    </Button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => clearChatAlert()}
                  className="rounded p-1 text-slate hover:bg-white/70"
                  aria-label="Đóng thông báo"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Text Input Area (Pinned at bottom of center column) */}
          <div className="shrink-0 border-t border-slate-200 bg-white p-2.5">
            {isWorkspaceReadOnly ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-center text-[11px] font-semibold text-slate-600">
                Chế độ chỉ xem — không gửi tin nhắn. Dùng «Làm lại» phía trên nếu cần tiếp tục phỏng vấn.
              </div>
            ) : (
              <div className="flex items-end gap-2 rounded-xl border border-slate-300 bg-[#fafcfd] p-1.5 focus-within:border-[#1d4ed8] focus-within:ring-2 focus-within:ring-blue-500/20">
                <textarea
                  rows={1}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void submit();
                    }
                  }}
                  className="max-h-24 min-h-9 flex-1 resize-none bg-transparent px-2.5 py-1.5 text-xs sm:text-sm leading-5 text-slate-900 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                  placeholder={`Đặt câu hỏi nghiệp vụ với ${activeAgent.name}... (Nhấn Enter để gửi)`}
                />
                <button
                  type="button"
                  disabled={!draft.trim() || isReplying}
                  onClick={() => void submit()}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#1d4ed8] px-3.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 cursor-pointer shrink-0"
                >
                  <Send size={13} />
                  <span>Gửi</span>
                </button>
              </div>
            )}
          </div>
        </section>

        </div>
      </div>
      )}

      {/* Popup biến cố — vẫn dùng khi sự kiện kích hoạt / bấm «Xem biến cố» */}
      {eventOpen && !isReviewMode && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy-deep/70 p-4 backdrop-blur-sm">
          <Card className="w-full max-w-2xl overflow-hidden border-2 border-amber-500 shadow-2xl ring-4 ring-amber-400/30">
            <div className="flex items-start justify-between bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-5 text-amber-950">
              <div className="flex gap-4">
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-white/25">
                  <AlertTriangle size={24} />
                </span>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wide">
                    Sự kiện kịch bản · Cần chú ý
                  </p>
                  <h2 className="mt-1 text-xl font-bold">
                    {urgentEvent
                      ? `Biến cố #${urgentEvent.sequenceNo}`
                      : sessionEvents.length > 0
                        ? `Biến cố #${sessionEvents[sessionEvents.length - 1].sequenceNo}`
                        : "Chưa có biến cố"}
                  </h2>
                  {urgentEvent?.triggeredAt && (
                    <p className="mt-1 text-xs font-semibold text-amber-950/80">
                      Kích hoạt lúc{" "}
                      {new Date(urgentEvent.triggeredAt).toLocaleString("vi-VN")}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={acknowledgeUrgentEvent}
                className="rounded-lg bg-white/20 px-2 py-1 text-lg font-bold hover:bg-white/35"
                aria-label="Đóng"
              >
                ×
              </button>
            </div>

            <div className="p-6">
              <ReadableProse
                text={
                  urgentEvent?.eventContentSnapshot ||
                  sessionEvents.at(-1)?.eventContentSnapshot ||
                  "Chưa có biến cố khẩn cấp nào được ghi nhận cho phiên hiện tại."
                }
                lineClassName="text-sm leading-7 text-navy"
              />

              <div className="mt-7 flex flex-wrap justify-end gap-3 border-t border-slate/10 pt-4">
                <Button variant="secondary" onClick={acknowledgeUrgentEvent}>
                  Đã hiểu
                </Button>
                <Button
                  onClick={() => {
                    acknowledgeUrgentEvent();
                    navigate("docs");
                  }}
                  className="bg-navy hover:bg-navy-light"
                >
                  Cập nhật Docs theo biến cố →
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Modal Lịch sử các phiên mô phỏng (Session History) */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy-deep/60 p-4 backdrop-blur-sm">
          <Card className="w-full max-w-3xl overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate/15 bg-white p-5">
              <div className="flex items-center gap-2.5">
                <History className="text-navy" size={20} />
                <h2 className="text-base font-bold text-navy">Lịch sử các phiên mô phỏng của bạn</h2>
              </div>
              <button
                onClick={() => setShowHistoryModal(false)}
                className="text-slate hover:text-navy text-lg font-bold"
              >
                <X size={20} />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-5">
              {isLoadingHistory ? (
                <div className="py-8 text-center text-xs text-slate">
                  <RefreshCw size={20} className="mx-auto mb-2 animate-spin text-navy" />
                  Đang tải lịch sử các phiên...
                </div>
              ) : historyList.length > 0 ? (
                <div className="space-y-3">
                  {historyList.map((item) => (
                    <div
                      key={item.id}
                      className={classNames(
                        "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between transition",
                        item.id === currentSessionId
                          ? "border-navy bg-navy/5 shadow-xs"
                          : "border-slate/15 bg-white hover:border-slate/30"
                      )}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="text-sm font-bold text-navy">
                            Phiên thực hành #{item.id}
                          </strong>
                          {item.id === currentSessionId && <Badge tone="navy">Đang chọn</Badge>}
                          <Badge
                            tone={
                              String(item.status).toLowerCase().includes("completed")
                                ? "green"
                                : String(item.status).toLowerCase().includes("abandoned")
                                ? "amber"
                                : "gray"
                            }
                          >
                            Trạng thái: {String(item.status)}
                          </Badge>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate">
                          <span>Kịch bản v{item.scenarioVersionId}</span>
                          <span>· Lượt làm: #{item.attemptNo}</span>
                          <span>· {item.agentCount} Stakeholders</span>
                          <span>· {item.messageCount} tin nhắn</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate/80">
                          Bắt đầu: {new Date(item.startedAt).toLocaleString("vi-VN")}
                          {item.completedAt && ` · Hoàn thành: ${new Date(item.completedAt).toLocaleString("vi-VN")}`}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {item.id !== currentSessionId && (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setCurrentSessionId(item.id);
                              if (item.scenarioVersionId) {
                                setCurrentScenarioVersionId(item.scenarioVersionId);
                              }
                              setShowHistoryModal(false);
                            }}
                            className="text-xs"
                          >
                            Mở phiên này
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate">
                  Bạn chưa có phiên thực hành nào được ghi nhận.
                </div>
              )}
            </div>

            <div className="flex justify-end border-t border-slate/15 bg-[#fafcfd] p-4">
              <Button variant="secondary" onClick={() => setShowHistoryModal(false)}>
                Đóng
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
