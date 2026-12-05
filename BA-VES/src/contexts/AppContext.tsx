import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { authService, type UserProfile } from "../services/authService";
import { getStoredTokens, scheduleProactiveRefresh } from "../services/apiClient";
import { catalogService } from "../services/catalogService";
import { simulationService, type SessionAgentDto } from "../services/simulationService";
import type { AppRole, ChatMessage, RouteKey } from "../types/models";
import { resolveAppRole } from "../utils/roles";
import { isSessionCompleted, isSessionInProgress } from "../utils/sessionStatus";

export type SettingsTab = "profile" | "password" | "ai" | "usage";

interface AppContextValue {
  role: AppRole;
  setRole: (role: AppRole) => void;
  user: UserProfile | null;
  setUser: (user: UserProfile | null) => void;
  isLoadingUser: boolean;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;

  byokModalOpen: boolean;
  setByokModalOpen: (open: boolean) => void;
  settingsModalOpen: boolean;
  setSettingsModalOpen: (open: boolean) => void;
  settingsTab: SettingsTab;
  setSettingsTab: (tab: SettingsTab) => void;
  openSettings: (tab?: SettingsTab) => void;

  currentSessionId: number | null;
  setCurrentSessionId: (id: number | null) => void;
  currentSubmissionId: number | null;
  setCurrentSubmissionId: (id: number | null) => void;
  currentScenarioVersionId: number | null;
  setCurrentScenarioVersionId: (id: number | null) => void;
  /** Tên kịch bản đang gắn phiên / đề bài — dùng cho header. */
  currentScenarioTitle: string | null;
  setCurrentScenarioTitle: (title: string | null) => void;
  /**
   * Chọn workspace theo kịch bản: gắn version/title và chỉ giữ session thuộc đúng version đó
   * (nếu chưa có phiên → clear session để hồ sơ/docs không lẫn scenario khác).
   */
  selectScenarioWorkspace: (versionId: number, title?: string | null) => Promise<void>;
  /** Mở một phiên cụ thể và đồng bộ version/title theo session đó. */
  openSessionWorkspace: (sessionId: number, scenarioVersionId?: number, title?: string | null) => Promise<void>;
  /** Trạng thái phiên đang mở (Active / Submitted / Completed / …). */
  currentSessionStatus: string | number | null;
  setCurrentSessionStatus: (status: string | number | null) => void;
  /** Phiên Completed: xem nội dung được, không chat / không sửa docs-artifacts. */
  isWorkspaceReadOnly: boolean;
  /**
   * Route để quay lại khi đang xem workspace từ lịch sử (vd. simulation-history).
   * null = đang làm mô phỏng bình thường.
   */
  workspaceReturnRoute: RouteKey | null;
  setWorkspaceReturnRoute: (route: RouteKey | null) => void;
  /** Tab trong trang xem lại từ lịch sử: đề bài | phỏng vấn | artifacts | nghiệm thu | expert chấm. */
  historyReviewPanel: "brief" | "interview" | "artifacts" | "assessment" | "expert";
  setHistoryReviewPanel: (
    panel: "brief" | "interview" | "artifacts" | "assessment" | "expert"
  ) => void;
  /** Làm lại: Completed → Active; cập nhật status + Sidebar. */
  reopenCurrentSession: () => Promise<boolean>;
  /**
   * Tăng sau khi nghiệm thu / đóng phiên để Sidebar tải lại «Không gian kịch bản»
   * (bỏ phiên đã Completed khỏi mục đang làm).
   */
  workspaceEpoch: number;
  bumpWorkspaceEpoch: () => void;
  activeAgents: SessionAgentDto[];
  setActiveAgents: (agents: SessionAgentDto[]) => void;

  selectedDomainId: string;
  setSelectedDomainId: (id: string) => void;
  /** Lưu vị trí duyệt Ngành → Ứng dụng → Kịch bản để quay lại từ scenario-detail không bị mất state. */
  catalogBrowse: {
    view: "industries" | "applications" | "scenarios";
    industryId: number | null;
    applicationId: number | null;
  };
  setCatalogBrowse: (
    browse:
      | {
          view: "industries" | "applications" | "scenarios";
          industryId: number | null;
          applicationId: number | null;
        }
      | ((prev: {
          view: "industries" | "applications" | "scenarios";
          industryId: number | null;
          applicationId: number | null;
        }) => {
          view: "industries" | "applications" | "scenarios";
          industryId: number | null;
          applicationId: number | null;
        })
  ) => void;
  activeStakeholderId: string;
  setActiveStakeholderId: (id: string) => void;
  messages: ChatMessage[];
  sendMessage: (text: string) => Promise<void>;
  loadAgentMessages: (sessionId: number, agentId: number, stakeholderKey?: string) => Promise<void>;
  toggleEvidence: (id: number) => void;
  evidenceCount: number;
  /** On-screen alert for quota / agent failures — not posted as a fake stakeholder reply. */
  chatAlert: { kind: "quota" | "agent" | "generic"; message: string } | null;
  clearChatAlert: () => void;
  eventOpen: boolean;
  setEventOpen: (open: boolean) => void;
  isReplying: boolean;
  instructorTab: string;
  setInstructorTab: (tab: string) => void;
  adminTab: string;
  setAdminTab: (tab: string) => void;
  expertTab: string;
  setExpertTab: (tab: string) => void;
  activeDocTarget: { templateId: string; artifactId?: number } | null;
  setActiveDocTarget: (target: { templateId: string; artifactId?: number } | null) => void;
}


const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<AppRole>("learner");
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoadingUser, setIsLoadingUser] = useState(true);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("profile");
  const openSettings = (tab: SettingsTab = "profile") => {
    setSettingsTab(tab);
    setSettingsModalOpen(true);
  };
  const byokModalOpen = settingsModalOpen && settingsTab === "ai";
  const setByokModalOpen = (open: boolean) => {
    if (open) {
      setSettingsTab("ai");
      setSettingsModalOpen(true);
    } else {
      setSettingsModalOpen(false);
    }
  };
  const [activeDocTarget, setActiveDocTarget] = useState<{
    templateId: string;
    artifactId?: number;
  } | null>(null);

  const [currentSessionId, setCurrentSessionIdState] = useState<number | null>(() => {
    const saved = localStorage.getItem("baves_current_session_id");
    return saved ? parseInt(saved, 10) : null;
  });

  const [currentSubmissionId, setCurrentSubmissionId] = useState<number | null>(null);

  const setCurrentSessionId = (id: number | null) => {
    setCurrentSessionIdState((prev) => {
      if (prev !== id) {
        // Bài nộp thuộc phiên cũ — phải xóa khi đổi phiên (tránh Expert/Nghiệm thu hiện điểm phiên khác).
        queueMicrotask(() => {
          setActiveDocTarget(null);
          setCurrentSubmissionId(null);
        });
      }
      return id;
    });
    if (id !== null) {
      localStorage.setItem("baves_current_session_id", String(id));
    } else {
      localStorage.removeItem("baves_current_session_id");
    }
  };
  const [currentScenarioVersionId, setCurrentScenarioVersionIdState] = useState<number | null>(() => {
    const saved = localStorage.getItem("baves_current_scenario_version_id");
    if (!saved) return null;
    const parsed = parseInt(saved, 10);
    return Number.isFinite(parsed) ? parsed : null;
  });
  const [currentScenarioTitle, setCurrentScenarioTitleState] = useState<string | null>(() =>
    localStorage.getItem("baves_current_scenario_title")
  );

  const setCurrentScenarioVersionId = (id: number | null) => {
    setCurrentScenarioVersionIdState(id);
    if (id !== null) {
      localStorage.setItem("baves_current_scenario_version_id", String(id));
    } else {
      localStorage.removeItem("baves_current_scenario_version_id");
      setCurrentScenarioTitleState(null);
      localStorage.removeItem("baves_current_scenario_title");
    }
  };

  const setCurrentScenarioTitle = (title: string | null) => {
    setCurrentScenarioTitleState(title);
    if (title) {
      localStorage.setItem("baves_current_scenario_title", title);
    } else {
      localStorage.removeItem("baves_current_scenario_title");
    }
  };

  const [currentSessionStatus, setCurrentSessionStatus] = useState<string | number | null>(null);
  const isWorkspaceReadOnly = isSessionCompleted(currentSessionStatus);
  const [workspaceReturnRoute, setWorkspaceReturnRoute] = useState<RouteKey | null>(null);
  const [historyReviewPanel, setHistoryReviewPanel] = useState<
    "brief" | "interview" | "artifacts" | "assessment" | "expert"
  >("interview");

  const selectScenarioWorkspace = async (versionId: number, title?: string | null) => {
    setCurrentScenarioVersionId(versionId);
    if (title) setCurrentScenarioTitle(title);

    try {
      const sessions = await simulationService.getMySessions({ scenarioVersionId: versionId });
      // Chỉ gắn phiên chưa nghiệm thu — không lấy phiên Completed làm "đang làm"
      const open = sessions
        .filter((s) => isSessionInProgress(s.status))
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
      if (open[0]?.id) {
        setCurrentSessionId(open[0].id);
        setCurrentSessionStatus(open[0].status ?? null);
      } else {
        setCurrentSessionId(null);
        setCurrentSessionStatus(null);
        setActiveAgents([]);
      }
    } catch {
      setCurrentSessionId(null);
      setCurrentSessionStatus(null);
      setActiveAgents([]);
    }
  };

  const openSessionWorkspace = async (
    sessionId: number,
    scenarioVersionId?: number,
    title?: string | null
  ) => {
    setCurrentSessionId(sessionId);
    if (scenarioVersionId) {
      setCurrentScenarioVersionId(scenarioVersionId);
    }
    if (title) {
      setCurrentScenarioTitle(title);
    }
  };

  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const bumpWorkspaceEpoch = () => setWorkspaceEpoch((n) => n + 1);

  const reopenCurrentSession = async (): Promise<boolean> => {
    if (!currentSessionId) return false;
    try {
      const updated = await simulationService.reopenSession(currentSessionId);
      setCurrentSessionStatus(updated.status ?? "Active");
      setWorkspaceReturnRoute(null);
      setHistoryReviewPanel("interview");
      bumpWorkspaceEpoch();
      return true;
    } catch (err) {
      console.warn("Không mở lại được phiên:", err);
      return false;
    }
  };

  const [activeAgents, setActiveAgents] = useState<SessionAgentDto[]>([]);

  const [selectedDomainId, setSelectedDomainId] = useState("all");
  const [catalogBrowse, setCatalogBrowse] = useState<{
    view: "industries" | "applications" | "scenarios";
    industryId: number | null;
    applicationId: number | null;
  }>({ view: "industries", industryId: null, applicationId: null });
  const [activeStakeholderId, setActiveStakeholderId] = useState("warehouse");
  const [chatAlert, setChatAlert] = useState<{
    kind: "quota" | "agent" | "generic";
    message: string;
  } | null>(null);
  const clearChatAlert = () => setChatAlert(null);
  const [eventOpen, setEventOpen] = useState(false);
  const [replyingAgents, setReplyingAgents] = useState<Record<string, boolean>>({});
  const [instructorTab, setInstructorTab] = useState("overview");
  const [adminTab, setAdminTab] = useState("overview");
  const [expertTab, setExpertTab] = useState("overview");
  const [allMessages, setAllMessages] = useState<ChatMessage[]>([]);

  // Load agents + sync scenarioVersionId/title/status from the active session (tránh đề bài ≠ phỏng vấn)
  useEffect(() => {
    // Clear chat transcript when switching sessions (agent IDs are session-scoped)
    setAllMessages([]);

    if (!currentSessionId) {
      setCurrentSessionStatus(null);
      return;
    }
    let cancelled = false;

    (async () => {
      try {
        const [agents, session] = await Promise.all([
          simulationService.getSessionAgents(currentSessionId),
          simulationService.getSession(currentSessionId),
        ]);
        if (cancelled) return;

        if (session?.status !== undefined && session?.status !== null) {
          setCurrentSessionStatus(session.status);
        }

        if (agents && agents.length > 0) {
          setActiveAgents(agents);
          if (agents[0].stakeholderRole) {
            setActiveStakeholderId(agents[0].stakeholderRole.toLowerCase());
          }
        }

        if (session?.scenarioVersionId) {
          setCurrentScenarioVersionId(session.scenarioVersionId);
          try {
            const ctx = await catalogService.getScenarioContext(session.scenarioVersionId);
            if (!cancelled) setCurrentScenarioTitle(ctx.scenarioTitle || null);
          } catch {
            if (!cancelled) setCurrentScenarioTitle(null);
          }
        }
      } catch (err: unknown) {
        console.warn("Failed to load session agents/context from API:", err);
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          setCurrentSessionId(null);
          setCurrentSessionStatus(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentSessionId]);

  // Auto-restore session: chỉ trong phạm vi kịch bản đang chọn (tránh lẫn hồ sơ giữa các scenario)
  useEffect(() => {
    if (currentSessionId || !user) return;
    let cancelled = false;

    (async () => {
      try {
        if (currentScenarioVersionId) {
          const sessions = await simulationService.getMySessions({
            scenarioVersionId: currentScenarioVersionId,
          });
          if (cancelled) return;
          const active = sessions.find((s) => isSessionActive(s.status));
          const match = active || sessions[0];
          if (match?.id) setCurrentSessionId(match.id);
          return;
        }

        const sessions = await simulationService.getMySessions();
        if (cancelled || !sessions?.length) return;
        const activeWithMsgs = sessions.find(
          (s) => isSessionActive(s.status) && s.messageCount > 0
        );
        const active = sessions.find((s) => isSessionActive(s.status));
        const target = activeWithMsgs || active || sessions[0];
        if (target?.id) {
          setCurrentSessionId(target.id);
          if (target.scenarioVersionId) {
            setCurrentScenarioVersionId(target.scenarioVersionId);
          }
        }
      } catch (err) {
        console.warn("Could not auto-restore session from history:", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, currentSessionId, currentScenarioVersionId]);

  // Khi chỉ có versionId (chưa có session) vẫn load tên kịch bản cho header / đề bài
  useEffect(() => {
    if (!currentScenarioVersionId || currentSessionId) return;
    let cancelled = false;
    catalogService
      .getScenarioContext(currentScenarioVersionId)
      .then((ctx) => {
        if (!cancelled) setCurrentScenarioTitle(ctx.scenarioTitle || null);
      })
      .catch(() => {
        if (!cancelled) setCurrentScenarioTitle(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentScenarioVersionId, currentSessionId]);

  // Load current user profile if token is present
  const refreshUser = async () => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (!accessToken && !refreshToken) {
      setUser(null);
      setIsLoadingUser(false);
      return;
    }
    try {
      scheduleProactiveRefresh();
      const me = await authService.getMe();
      setUser(me);
      setRole(resolveAppRole(me.roles));
    } catch {
      // Chỉ clear user khi token đã bị xoá (refresh thất bại hẳn). Giữ session nếu lỗi tạm thời.
      const stillHasToken = Boolean(getStoredTokens().accessToken || getStoredTokens().refreshToken);
      if (!stillHasToken) setUser(null);
    } finally {
      setIsLoadingUser(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const logout = async () => {
    await authService.logout();
    setUser(null);
    window.location.hash = "#/login";
  };

  const activeAgent = useMemo(() => {
    return (
      activeAgents.find(
        (a) =>
          a.stakeholderRole?.toLowerCase() === activeStakeholderId.toLowerCase() ||
          String(a.id) === activeStakeholderId
      ) || activeAgents[0]
    );
  }, [activeAgents, activeStakeholderId]);

  const activeReplyKey = activeAgent?.id
    ? `agent-${activeAgent.id}`
    : `role-${activeStakeholderId.toLowerCase()}`;
  const isReplying = Boolean(replyingAgents[activeReplyKey]);

  const messages = allMessages.filter((message) => {
    if (activeAgent?.id && message.sessionAgentId !== undefined) {
      return message.sessionAgentId === activeAgent.id;
    }
    return message.stakeholderId === activeStakeholderId;
  });

  const sendMessage = async (text: string) => {
    if (!text.trim()) return;
    if (isSessionCompleted(currentSessionStatus)) {
      setChatAlert({
        kind: "generic",
        message: "Phiên đã nghiệm thu — chỉ xem. Bấm «Làm lại» nếu cần chỉnh sửa.",
      });
      return;
    }

    const targetStakeholderId = activeStakeholderId;

    // Find active agent ID from backend agent list
    const agent =
      activeAgents.find(
        (a) =>
          a.stakeholderRole?.toLowerCase() === targetStakeholderId.toLowerCase() ||
          String(a.id) === targetStakeholderId
      ) || activeAgents[0];

    const currentAgentId = agent?.id;
    const replyKey = currentAgentId
      ? `agent-${currentAgentId}`
      : `role-${targetStakeholderId.toLowerCase()}`;

    const learner: ChatMessage = {
      id: Date.now(),
      sessionAgentId: currentAgentId,
      stakeholderId: targetStakeholderId,
      sender: "learner",
      text,
      time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
      technique: "Follow-up question",
    };
    setAllMessages((current) => [...current, learner]);
    setChatAlert(null);
    setReplyingAgents((prev) => ({ ...prev, [replyKey]: true }));

    try {
      if (currentSessionId && agent?.id) {
        // API 13: POST /api/sessions/{sessionId}/agents/{agentId}/messages
        const res = await simulationService.sendMessage(currentSessionId, agent.id, text);
        if (res?.stakeholderMessage) {
          const aiReply: ChatMessage = {
            id: res.stakeholderMessage.id || Date.now() + 1,
            sessionAgentId: currentAgentId,
            stakeholderId: targetStakeholderId,
            sender: "agent",
            text: res.stakeholderMessage.content,
            time: new Date(res.stakeholderMessage.createdAt || Date.now()).toLocaleTimeString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          };
          setAllMessages((current) => [...current, aiReply]);
          return;
        }
      } else {
        setChatAlert({
          kind: "generic",
          message:
            "Chưa có phiên mô phỏng hoặc Stakeholder hợp lệ. Hãy bắt đầu một phiên kịch bản trước khi phỏng vấn.",
        });
        return;
      }
    } catch (err: any) {
      console.warn("Backend chat message API error:", err);
      const data = err?.data;
      const errorCode =
        data?.extensions?.errorCode ||
        data?.errorCode ||
        (typeof data?.detail === "object" ? data.detail?.code : undefined) ||
        "";
      const detailMessage =
        (typeof data?.detail === "object" && data.detail?.message) ||
        data?.detail ||
        err?.message ||
        "Không thể gửi tin nhắn.";
      const code = String(errorCode);
      const status = Number(err?.status || 0);
      let detailText = typeof detailMessage === "string" ? detailMessage : "";
      if (/did not respond in time|timed?\s*out/i.test(detailText)) {
        detailText =
          "AI Runtime phản hồi quá chậm (timeout). Vui lòng đợi vài giây rồi gửi lại câu hỏi.";
      }
      if (code === "RateLimited" || code === "InvalidApiKey" || status === 429) {
        setChatAlert({
          kind: "quota",
          message:
            detailText ||
            "API Key đã hết hạn mức (token/quota) hoặc không hợp lệ. Hãy đổi API Key trong Cài đặt để tiếp tục mô phỏng.",
        });
      } else if (/quá tải|high demand|503/i.test(detailText)) {
        setChatAlert({
          kind: "agent",
          message:
            detailText ||
            "Máy chủ Gemini đang quá tải. Đợi 10–20 giây rồi gửi lại câu hỏi.",
        });
      } else {
        setChatAlert({
          kind: "agent",
          message:
            detailText ||
            "Stakeholder Agent hiện không phản hồi được. Vui lòng thử lại hoặc kiểm tra Cài đặt API Key.",
        });
      }
      return;
    } finally {
      setReplyingAgents((prev) => ({ ...prev, [replyKey]: false }));
    }
  };

  // API 14: GET /api/sessions/{sessionId}/agents/{agentId}/messages
  const loadAgentMessages = async (sessionId: number, agentId: number, stakeholderKey?: string) => {
    try {
      const data = await simulationService.getMessages(sessionId, agentId, 1, 100);
      const rawList = data?.items || (data as any)?.messages || [];
      const key = stakeholderKey || activeStakeholderId;
      const loaded: ChatMessage[] = (rawList || []).map((m: any) => {
        const isLearner =
          m.senderType === 0 ||
          m.senderType === "Learner" ||
          m.senderRole?.toLowerCase() === "learner";
        return {
          id: m.id,
          sessionAgentId: m.sessionAgentId || agentId,
          stakeholderId: key,
          sender: isLearner ? "learner" : "agent",
          text: m.content,
          time: new Date(m.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
        };
      });

      setAllMessages((prev) => {
        const other = prev.filter(
          (p) =>
            (p.sessionAgentId !== undefined && p.sessionAgentId !== agentId) ||
            (p.sessionAgentId === undefined && p.stakeholderId !== key)
        );
        // Giữ lại các tin nhắn tạm (optimistic) chưa được đồng bộ lên DB nếu agent đang trả lời
        const pendingOptimistic = prev.filter(
          (p) =>
            ((p.sessionAgentId !== undefined && p.sessionAgentId === agentId) ||
              (p.sessionAgentId === undefined && p.stakeholderId === key)) &&
            p.id > 1_000_000_000_000 &&
            !loaded.some((l) => l.sender === p.sender && l.text === p.text)
        );
        return [...other, ...loaded, ...pendingOptimistic];
      });
    } catch (err) {
      console.warn("Failed to load transcript messages from backend:", err);
    }
  };

  const toggleEvidence = (id: number) =>
    setAllMessages((items) =>
      items.map((message) =>
        message.id === id ? { ...message, evidence: !message.evidence } : message
      )
    );

  const evidenceCount = allMessages.filter((message) => message.evidence).length;

  const value = useMemo(
    () => ({
      role,
      setRole,
      user,
      setUser,
      isLoadingUser,
      logout,
      refreshUser,
      byokModalOpen,
      setByokModalOpen,
      settingsModalOpen,
      setSettingsModalOpen,
      settingsTab,
      setSettingsTab,
      openSettings,
      currentSessionId,
      setCurrentSessionId,
      currentSubmissionId,
      setCurrentSubmissionId,
      currentScenarioVersionId,
      setCurrentScenarioVersionId,
      currentScenarioTitle,
      setCurrentScenarioTitle,
      selectScenarioWorkspace,
      openSessionWorkspace,
      currentSessionStatus,
      setCurrentSessionStatus,
      isWorkspaceReadOnly,
      workspaceReturnRoute,
      setWorkspaceReturnRoute,
      historyReviewPanel,
      setHistoryReviewPanel,
      reopenCurrentSession,
      workspaceEpoch,
      bumpWorkspaceEpoch,
      activeAgents,
      setActiveAgents,
      selectedDomainId,
      setSelectedDomainId,
      catalogBrowse,
      setCatalogBrowse,
      activeStakeholderId,
      setActiveStakeholderId,
      messages,
      sendMessage,
      loadAgentMessages,
      toggleEvidence,
      evidenceCount,
      chatAlert,
      clearChatAlert,
      eventOpen,
      setEventOpen,
      isReplying,
      instructorTab,
      setInstructorTab,
      adminTab,
      setAdminTab,
      expertTab,
      setExpertTab,
      activeDocTarget,
      setActiveDocTarget,
    }),
    [
      role,
      user,
      isLoadingUser,
      byokModalOpen,
      settingsModalOpen,
      settingsTab,
      currentSessionId,
      currentSubmissionId,
      currentScenarioVersionId,
      currentScenarioTitle,
      currentSessionStatus,
      isWorkspaceReadOnly,
      workspaceReturnRoute,
      historyReviewPanel,
      reopenCurrentSession,
      workspaceEpoch,
      activeAgents,
      selectedDomainId,
      catalogBrowse,
      activeStakeholderId,
      messages,
      evidenceCount,
      chatAlert,
      eventOpen,
      isReplying,
      instructorTab,
      adminTab,
      expertTab,
      activeDocTarget,
    ]

  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider");
  return context;
}
