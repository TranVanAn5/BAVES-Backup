import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Settings,
  Sparkles,
  Trash2,
  User,
  X,
  XCircle,
} from "lucide-react";
import { Badge as AstryxBadge } from "@astryxdesign/core/Badge";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { useApp, type SettingsTab } from "../../contexts/AppContext";
import { aiService } from "../../services/aiService";
import type { AiUsageEntry } from "../../services/apiClient";
import { resolveAvatarUrl, userService } from "../../services/userService";

const ROLE_LABELS: Record<string, string> = {
  learner: "Học viên",
  instructor: "Giảng viên",
  expert: "Chuyên gia BA",
  admin: "Quản trị viên",
  LEARNER: "Học viên",
  INSTRUCTOR: "Giảng viên",
  BAEXPERT: "Chuyên gia BA",
  BAExpert: "Chuyên gia BA",
  EXPERT: "Chuyên gia BA",
  ADMIN: "Quản trị viên",
};

const STATUS_LABELS: Record<string, string> = {
  Active: "Đang hoạt động",
  Suspended: "Tạm khóa",
  Archived: "Đã lưu trữ",
};

function ProfileField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate/15 bg-offwhite/50 px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate">{label}</p>
      <p className="mt-1 text-xs font-semibold text-navy break-words">{value || "—"}</p>
    </div>
  );
}

export function SettingsModal() {
  const {
    role,
    user,
    refreshUser,
    settingsModalOpen,
    setSettingsModalOpen,
    settingsTab,
    setSettingsTab,
  } = useApp();

  // Profile form state — mặc định chỉ xem, sửa sau khi bấm Cập nhật thông tin
  const [editingProfile, setEditingProfile] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // API Key (BYOK) — chỉ Gemini, key miễn phí trên Google AI Studio.
  const provider = "Gemini" as const;
  const model = "gemini-3.5-flash-lite";
  const [aiPanel, setAiPanel] = useState<"key" | "guide">("key");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Usage state
  const [usageLogs, setUsageLogs] = useState<AiUsageEntry[]>([]);

  const reloadUsage = () => {
    setUsageLogs(aiService.getUsageLogs());
  };
  const showByok = role === "learner";

  useEffect(() => {
    if (!showByok && (settingsTab === "ai" || settingsTab === "usage")) {
      setSettingsTab("profile");
    }
  }, [showByok, settingsTab, setSettingsTab]);

  useEffect(() => {
    if (!settingsModalOpen) return;

    setEditingProfile(false);
    setAvatarFile(null);
    setAvatarPreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    if (user) {
      setFullName(user.fullName || "");
      setPhoneNumber(user.phoneNumber || "");
      setAvatarUrl(user.avatarUrl || "");
    }
    setProfileMessage(null);
    setPasswordMessage(null);

    const saved = aiService.getSavedConfig();
    setApiKey(saved?.apiKey || "");
    setAiPanel("key");
    setTestResult(null);
    setShowKey(false);
    reloadUsage();
  }, [settingsModalOpen]);

  useEffect(() => {
    if (settingsModalOpen && settingsTab === "usage") {
      reloadUsage();
    }
  }, [settingsModalOpen, settingsTab]);

  const savedConfig = settingsModalOpen ? aiService.getSavedConfig() : null;
  const activeKeyMask = savedConfig?.apiKey ? aiService.maskApiKey(savedConfig.apiKey) : null;

  const usageStats = useMemo(() => {
    const relevantLogs = activeKeyMask
      ? usageLogs.filter((item) => item.keyMask === activeKeyMask)
      : usageLogs;
    const totalCalls = relevantLogs.length;
    const successCalls = relevantLogs.filter((item) => item.status === "success").length;
    const totalTokens = relevantLogs.reduce((acc, item) => acc + (item.tokens || 0), 0);
    const avgLatency =
      totalCalls > 0
        ? Math.round(relevantLogs.reduce((acc, item) => acc + (item.durationMs || 0), 0) / totalCalls)
        : 0;

    const byFeature = new Map<string, { count: number; tokens: number }>();
    for (const item of relevantLogs) {
      const prev = byFeature.get(item.feature) || { count: 0, tokens: 0 };
      byFeature.set(item.feature, {
        count: prev.count + 1,
        tokens: prev.tokens + (item.tokens || 0),
      });
    }

    return {
      relevantLogs,
      totalCalls,
      successCalls,
      successRate: totalCalls > 0 ? Math.round((successCalls / totalCalls) * 100) : 0,
      totalTokens,
      avgLatency,
      featureBreakdown: Array.from(byFeature.entries()),
    };
  }, [usageLogs, activeKeyMask]);

  if (!settingsModalOpen) return null;

  const currentRoleLabel =
    ROLE_LABELS[role] ||
    (user?.roles?.[0] ? ROLE_LABELS[user.roles[0]] || user.roles[0] : "Thành viên");

  const resetProfileForm = () => {
    setFullName(user?.fullName || "");
    setPhoneNumber(user?.phoneNumber || "");
    setAvatarUrl(user?.avatarUrl || "");
    setAvatarFile(null);
    setAvatarPreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    if (avatarInputRef.current) avatarInputRef.current.value = "";
  };

  const handlePickAvatar = (file: File | null) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setProfileMessage({ type: "error", text: "Chỉ hỗ trợ ảnh PNG, JPG, WEBP hoặc GIF." });
      return;
    }
    if (file.size > 2_500_000) {
      setProfileMessage({ type: "error", text: "Ảnh quá lớn. Dung lượng tối đa là 2.5MB." });
      return;
    }
    setProfileMessage(null);
    setAvatarFile(file);
    setAvatarPreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  };

  const handleRemoveAvatar = () => {
    setAvatarFile(null);
    setAvatarUrl("");
    setAvatarPreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    if (avatarInputRef.current) avatarInputRef.current.value = "";
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = fullName.trim();
    if (name.length < 2) {
      setProfileMessage({ type: "error", text: "Họ và tên phải từ 2 đến 150 ký tự." });
      return;
    }
    const phone = phoneNumber.trim();
    if (phone && !/^\+?[0-9][0-9\s().-]{7,19}$/.test(phone)) {
      setProfileMessage({ type: "error", text: "Số điện thoại không hợp lệ." });
      return;
    }

    setIsUpdatingProfile(true);
    setProfileMessage(null);
    try {
      let nextAvatar = avatarUrl.trim() || null;
      if (avatarFile) {
        const uploaded = await userService.uploadAvatar(avatarFile);
        nextAvatar = uploaded.avatarUrl;
      }
      await userService.updateMe({
        fullName: name,
        phoneNumber: phone || null,
        avatarUrl: nextAvatar,
      });
      await refreshUser();
      setAvatarFile(null);
      setAvatarPreview((prev) => {
        if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
        return null;
      });
      setAvatarUrl(nextAvatar || "");
      setEditingProfile(false);
      setProfileMessage({ type: "success", text: "Cập nhật thông tin cá nhân thành công!" });
    } catch (err: any) {
      setProfileMessage({ type: "error", text: err?.message || "Không thể cập nhật thông tin." });
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setPasswordMessage({ type: "error", text: "Vui lòng nhập mật khẩu hiện tại." });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordMessage({ type: "error", text: "Mật khẩu mới phải có ít nhất 8 ký tự." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: "error", text: "Mật khẩu xác nhận không khớp." });
      return;
    }

    setIsChangingPassword(true);
    setPasswordMessage(null);
    try {
      const res = await userService.changePassword({
        currentPassword,
        newPassword,
      });
      setPasswordMessage({ type: "success", text: res.message || "Đổi mật khẩu thành công!" });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setPasswordMessage({
        type: "error",
        text: err?.message || "Đổi mật khẩu thất bại. Vui lòng kiểm tra lại mật khẩu hiện tại.",
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleTestConnection = async () => {
    if (!apiKey.trim()) {
      setTestResult({ success: false, message: "Vui lòng nhập API Key trước khi kiểm tra." });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await aiService.validateConnection({ provider, model, apiKey: apiKey.trim() });
      reloadUsage();
      if (res.isValid) {
        aiService.saveConfig({ provider, model, apiKey: apiKey.trim() });
        setTestResult({
          success: true,
          message: res.message || "Kết nối AI thành công! Đã lưu API Key trên thiết bị.",
        });
      } else {
        setTestResult({
          success: false,
          message: res.message || "Xác thực API Key thất bại.",
        });
      }
    } catch (err: any) {
      reloadUsage();
      setTestResult({
        success: false,
        message: err?.message || "Không thể kết nối tới máy chủ kiểm tra API Key.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveKeyOnly = () => {
    if (!apiKey.trim()) {
      setTestResult({ success: false, message: "Vui lòng nhập API Key." });
      return;
    }
    aiService.saveConfig({ provider, model, apiKey: apiKey.trim() });
    setTestResult({ success: true, message: "Đã lưu cấu hình API Key thành công!" });
  };

  const handleClearKey = () => {
    aiService.clearConfig();
    setApiKey("");
    setTestResult({ success: true, message: "Đã gỡ API Key khỏi thiết bị." });
  };

  const handleClearUsage = () => {
    aiService.clearUsageLogs();
    reloadUsage();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4 backdrop-blur-sm">
      <div className="relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate/20 bg-white shadow-2xl font-sans">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate/15 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-navy text-brass shadow-xs">
              <Settings size={18} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-extrabold text-navy truncate">
                  Cài đặt hệ thống & Tài khoản
                </h2>
                <AstryxBadge variant="neutral" label={currentRoleLabel} />
              </div>
              <p className="text-xs text-slate truncate">
                {showByok
                  ? "Quản lý hồ sơ cá nhân, bảo mật, API Key AI và theo dõi mức sử dụng"
                  : "Quản lý hồ sơ cá nhân và bảo mật"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            aria-label="Đóng cài đặt"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate hover:bg-offwhite hover:text-navy transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs (Astryx SegmentedControl) */}
        <div className="border-b border-slate/10 bg-slate-50/70 px-5 py-2.5">
          <SegmentedControl
            label="Danh mục cài đặt"
            layout="fill"
            size="sm"
            value={settingsTab}
            onChange={(val) => setSettingsTab(val as SettingsTab)}
          >
            <SegmentedControlItem value="profile" label="Hồ sơ cá nhân" icon={<User size={13} />} />
            <SegmentedControlItem value="password" label="Đổi mật khẩu" icon={<Lock size={13} />} />
            {showByok ? (
              <SegmentedControlItem value="ai" label="Cấu hình API Key" icon={<KeyRound size={13} />} />
            ) : null}
            {showByok ? (
              <SegmentedControlItem value="usage" label="Usage API Key" icon={<Activity size={13} />} />
            ) : null}
          </SegmentedControl>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* TAB 1: HỒ SƠ CÁ NHÂN (Mọi role) */}
          {settingsTab === "profile" && (
            <form
              onSubmit={(event) => {
                if (!editingProfile) {
                  event.preventDefault();
                  return;
                }
                void handleUpdateProfile(event);
              }}
              className="space-y-4"
            >
              {(() => {
                const shownName = editingProfile ? fullName : user?.fullName || "";
                const shownAvatar = avatarPreview || resolveAvatarUrl(editingProfile ? avatarUrl : user?.avatarUrl);
                const roleLabels = (user?.roles?.length ? user.roles : [role]).map(
                  (item) => ROLE_LABELS[item] || item
                );
                const joinedAt = user?.createdAt
                  ? new Date(user.createdAt).toLocaleString("vi-VN")
                  : "—";
                return (
                  <>
                    <div className="flex items-center gap-3.5 rounded-xl border border-slate/15 bg-offwhite/60 p-3.5">
                      <div className="relative shrink-0">
                        {shownAvatar ? (
                          <img
                            src={shownAvatar}
                            alt={shownName || "Ảnh đại diện"}
                            className="h-16 w-16 rounded-2xl object-cover border border-slate/20"
                          />
                        ) : (
                          <span className="grid h-16 w-16 place-items-center rounded-2xl bg-navy font-display text-lg font-bold text-white">
                            {(() => {
                              const parts = (shownName || "BA").trim().split(/\s+/).filter(Boolean);
                              if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
                              return (shownName || "BA").slice(0, 2).toUpperCase();
                            })()}
                          </span>
                        )}
                        {editingProfile ? (
                          <button
                            type="button"
                            onClick={() => avatarInputRef.current?.click()}
                            className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border border-white bg-navy text-white shadow-sm cursor-pointer"
                            aria-label="Tải ảnh đại diện"
                          >
                            <Camera size={13} />
                          </button>
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-navy truncate">
                            {shownName || "Tài khoản BA-VES"}
                          </span>
                          <AstryxBadge variant="info" label={currentRoleLabel} />
                        </div>
                        <p className="text-xs text-slate truncate mt-0.5">{user?.email || "—"}</p>
                        {editingProfile ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <input
                              ref={avatarInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => handlePickAvatar(e.target.files?.[0] ?? null)}
                            />
                            <button
                              type="button"
                              onClick={() => avatarInputRef.current?.click()}
                              className="rounded-lg border border-slate/20 bg-white px-2.5 py-1 text-[11px] font-bold text-navy hover:border-navy cursor-pointer"
                            >
                              Tải ảnh từ máy
                            </button>
                            {(avatarPreview || avatarUrl) ? (
                              <button
                                type="button"
                                onClick={handleRemoveAvatar}
                                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                Gỡ ảnh
                              </button>
                            ) : null}
                            <span className="text-[10px] text-slate">PNG, JPG, WEBP, GIF · tối đa 2.5MB</span>
                          </div>
                        ) : (
                          <p className="mt-1 text-[11px] text-slate">Đang ở chế độ xem. Bấm Cập nhật thông tin để sửa.</p>
                        )}
                      </div>
                    </div>

                    {profileMessage && (
                      <div
                        className={`flex items-center gap-2 rounded-xl border p-3 text-xs font-semibold ${
                          profileMessage.type === "success"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-rose-200 bg-rose-50 text-rose-800"
                        }`}
                      >
                        {profileMessage.type === "success" ? (
                          <CheckCircle2 size={15} className="shrink-0" />
                        ) : (
                          <AlertCircle size={15} className="shrink-0" />
                        )}
                        <span>{profileMessage.text}</span>
                      </div>
                    )}

                    {editingProfile ? (
                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-bold text-navy">
                            Họ và tên <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={150}
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="Nhập họ và tên..."
                            className="h-9 w-full rounded-xl border border-slate/20 bg-white px-3 text-xs text-navy outline-none focus:border-navy focus:ring-2 focus:ring-navy/10"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-bold text-navy">Số điện thoại</label>
                          <input
                            type="tel"
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value)}
                            placeholder="0901234567"
                            maxLength={20}
                            className="h-9 w-full rounded-xl border border-slate/20 bg-white px-3 text-xs text-navy outline-none focus:border-navy focus:ring-2 focus:ring-navy/10"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-bold text-slate">Email đăng nhập</label>
                          <input
                            type="email"
                            disabled
                            value={user?.email || "—"}
                            className="h-9 w-full cursor-not-allowed rounded-xl border border-slate/20 bg-offwhite px-3 text-xs font-semibold text-slate"
                          />
                        </div>
                        <ProfileField label="Vai trò" value={roleLabels.join(", ")} />
                        <ProfileField
                          label="Trạng thái tài khoản"
                          value={STATUS_LABELS[user?.status || ""] || user?.status || "—"}
                        />
                        <ProfileField label="Ngày tạo tài khoản" value={joinedAt} />
                      </div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <ProfileField label="Họ và tên" value={user?.fullName || "—"} />
                        <ProfileField label="Email đăng nhập" value={user?.email || "—"} />
                        <ProfileField label="Số điện thoại" value={user?.phoneNumber || "Chưa cập nhật"} />
                        <ProfileField label="Vai trò" value={roleLabels.join(", ") || "—"} />
                        <ProfileField
                          label="Trạng thái tài khoản"
                          value={STATUS_LABELS[user?.status || ""] || user?.status || "—"}
                        />
                        <ProfileField label="Ngày tạo tài khoản" value={joinedAt} />
                      </div>
                    )}
                  </>
                );
              })()}

              <div className="flex justify-end gap-2 border-t border-slate/10 pt-3">
                <AstryxButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  label={editingProfile ? "Hủy" : "Đóng"}
                  onClick={() => {
                    if (editingProfile) {
                      resetProfileForm();
                      setEditingProfile(false);
                      setProfileMessage(null);
                      return;
                    }
                    setSettingsModalOpen(false);
                  }}
                  isDisabled={isUpdatingProfile}
                />
                {editingProfile ? (
                  <AstryxButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    label={isUpdatingProfile ? "Đang lưu..." : "Lưu thông tin"}
                    isDisabled={isUpdatingProfile}
                  />
                ) : (
                  <AstryxButton
                    type="button"
                    variant="primary"
                    size="sm"
                    label="Cập nhật thông tin"
                    onClick={(event) => {
                      event.preventDefault();
                      resetProfileForm();
                      setProfileMessage(null);
                      setEditingProfile(true);
                    }}
                  />
                )}
              </div>
            </form>
          )}

          {/* TAB 2: ĐỔI MẬT KHẨU */}
          {settingsTab === "password" && (
            <form onSubmit={handleChangePassword} className="space-y-4">
              {passwordMessage && (
                <div
                  className={`flex items-center gap-2 rounded-xl border p-3 text-xs font-semibold ${
                    passwordMessage.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {passwordMessage.type === "success" ? (
                    <CheckCircle2 size={15} className="shrink-0" />
                  ) : (
                    <AlertCircle size={15} className="shrink-0" />
                  )}
                  <span>{passwordMessage.text}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-navy">
                  Mật khẩu hiện tại <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-9 w-full rounded-xl border border-slate/20 bg-white px-3 text-xs text-navy outline-none focus:border-navy focus:ring-2 focus:ring-navy/10"
                />
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-navy">
                    Mật khẩu mới <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Tối thiểu 8 ký tự"
                    className="h-9 w-full rounded-xl border border-slate/20 bg-white px-3 text-xs text-navy outline-none focus:border-navy focus:ring-2 focus:ring-navy/10"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-navy">
                    Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu mới"
                    className="h-9 w-full rounded-xl border border-slate/20 bg-white px-3 text-xs text-navy outline-none focus:border-navy focus:ring-2 focus:ring-navy/10"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate/10 pt-3">
                <AstryxButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  label="Đóng"
                  onClick={() => setSettingsModalOpen(false)}
                />
                <AstryxButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  label={isChangingPassword ? "Đang xử lý..." : "Cập nhật mật khẩu"}
                  isDisabled={isChangingPassword}
                />
              </div>
            </form>
          )}

          {/* TAB 3: CẤU HÌNH API KEY (BYOK) */}
          {settingsTab === "ai" && (
            <div className="space-y-4 text-xs">
              <SegmentedControl
                label="Mục API Key"
                layout="fill"
                size="sm"
                value={aiPanel}
                onChange={(val) => setAiPanel(val as "key" | "guide")}
              >
                <SegmentedControlItem value="key" label="Nhập key" icon={<KeyRound size={13} />} />
                <SegmentedControlItem value="guide" label="Hướng dẫn lấy key" icon={<Sparkles size={13} />} />
              </SegmentedControl>

              {aiPanel === "guide" ? (
              <div className="rounded-xl border border-slate/15 bg-offwhite/70 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-navy">
                  Cách lấy API Key Gemini miễn phí
                </p>
                <ol className="mt-2 space-y-2 text-[11px] leading-5 text-slate">
                  <li>
                    <span className="font-bold text-navy">1. Mở trang API key.</span> Dùng tài khoản Google cá nhân
                    (từ 18 tuổi). Tài khoản trường hoặc công ty thường bị chặn nếu quản trị viên chưa bật AI Studio.{" "}
                    <a
                      href="https://aistudio.google.com/api-keys"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-navy underline hover:text-brass"
                    >
                      aistudio.google.com/api-keys
                    </a>
                  </li>
                  <li>
                    <span className="font-bold text-navy">2. Chấp nhận điều khoản.</span> Lần đầu đăng nhập, Google
                    hiện Gemini API Additional Terms. Đọc rồi bấm đồng ý. Sau bước này người mới được tạo sẵn một
                    project và một key.
                  </li>
                  <li>
                    <span className="font-bold text-navy">3. Lấy key.</span> Nếu đã thấy key trong danh sách, bấm
                    biểu tượng sao chép. Nếu chưa có, bấm <strong>Create API key</strong>, chọn project mặc định
                    (hoặc tạo project mới) rồi bấm tạo. Hạn mức miễn phí không cần thẻ tín dụng.
                  </li>
                  <li>
                    <span className="font-bold text-navy">4. Project có sẵn trên Google Cloud.</span> Vào Dashboard
                    → Projects → <strong>Import projects</strong>, chọn project, rồi quay lại trang API keys để tạo
                    key. Một số project nhập vào cần xác minh trước khi dùng hạn mức miễn phí.
                  </li>
                  <li>
                    <span className="font-bold text-navy">5. Sao chép đúng chuỗi.</span> Key tạo từ 28/5/2026 là
                    auth key, thường bắt đầu bằng <strong>AQ.</strong> Key cũ bắt đầu bằng <strong>AIza</strong> vẫn
                    dùng được. Copy cả chuỗi, không thêm dấu cách.
                  </li>
                  <li>
                    <span className="font-bold text-navy">6. Dán vào BA-VES.</span> Chọn{" "}
                    <strong>Gemini 3.5 Flash Lite</strong> sẵn có, dán key vào ô Nhập key, rồi bấm{" "}
                    <strong>Kiểm tra &amp; Lưu</strong>. Key chỉ lưu trên trình duyệt máy này.
                  </li>
                </ol>
                <p className="mt-2 text-[11px] leading-5 text-amber-800">
                  Nếu nút Create API key báo không đủ quyền, hãy tạo một project Google Cloud mới không thuộc tổ
                  chức. Hạn mức free tính theo project và reset mỗi ngày; Flash Lite khoảng 500 câu/ngày.
                </p>
              </div>
              ) : (
              <>
              <div className="flex items-center gap-2 rounded-xl border border-navy/15 bg-navy px-3 py-2.5 text-white">
                <Sparkles size={14} className="shrink-0 text-brass" />
                <div className="min-w-0">
                  <p className="text-xs font-bold">Google Gemini</p>
                  <p className="text-[11px] text-white/70">Key miễn phí trên Google AI Studio.</p>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-navy">
                  Mô hình
                </label>
                <p className="flex h-9 items-center rounded-xl border border-slate/15 bg-offwhite px-3 text-xs font-semibold text-navy">
                  Gemini 3.5 Flash Lite
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-navy">
                  API Key bí mật
                </label>
                <div className="relative">
                  <input
                    type={showKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="AQ.... hoặc AIza..."
                    className="h-9 w-full rounded-xl border border-slate/20 bg-white pl-3 pr-9 font-mono text-xs text-navy outline-none focus:border-navy focus:ring-2 focus:ring-navy/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? "Ẩn API Key" : "Hiện API Key"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate hover:text-navy cursor-pointer"
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate">
                  Dán nguyên key vừa sao chép. Key được lưu trên trình duyệt máy này.
                </p>
              </div>

              {testResult && (
                <div
                  className={`flex items-start gap-2 rounded-xl border p-3 font-medium ${
                    testResult.success
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {testResult.success ? (
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" />
                  ) : (
                    <XCircle size={15} className="mt-0.5 shrink-0 text-rose-600" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate/10 pt-3">
                {activeKeyMask ? (
                  <AstryxButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    label="Gỡ Key"
                    icon={<Trash2 size={13} />}
                    onClick={handleClearKey}
                  />
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <AstryxButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    label="Lưu nhanh"
                    onClick={handleSaveKeyOnly}
                  />
                  <AstryxButton
                    type="button"
                    variant="primary"
                    size="sm"
                    label={testing ? "Đang kiểm tra..." : "Kiểm tra & Lưu"}
                    onClick={handleTestConnection}
                    isDisabled={testing}
                  />
                </div>
              </div>
              </>
              )}
            </div>
          )}

          {/* TAB 4: USAGE API KEY */}
          {settingsTab === "usage" && (
            <div className="space-y-4 text-xs">
              {/* Attached Key Status & Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate/15 bg-offwhite/60 px-3.5 py-2.5">
                <StatusDot
                  variant={activeKeyMask ? "success" : "neutral"}
                  label={
                    activeKeyMask
                      ? `Key đang gắn: ${activeKeyMask} (${savedConfig?.provider} · ${savedConfig?.model})`
                      : "Chưa gắn API Key — đang hiển thị lịch sử chung"
                  }
                />
                <div className="flex items-center gap-3">
                  <a
                    href="https://aistudio.google.com/usage"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-navy underline hover:text-brass"
                  >
                    Quota nhà cung cấp <ExternalLink size={11} />
                  </a>
                  {usageLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearUsage}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      <Trash2 size={11} /> Xóa nhật ký
                    </button>
                  )}
                </div>
              </div>

              {/* Compact Usage Strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-slate/15 bg-white px-3 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate">
                    Lượt gọi AI
                  </span>
                  <strong className="mt-0.5 block font-mono text-lg font-extrabold text-navy">
                    {usageStats.totalCalls}
                  </strong>
                </div>
                <div className="rounded-xl border border-slate/15 bg-white px-3 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate">
                    Tỉ lệ thành công
                  </span>
                  <strong className="mt-0.5 block font-mono text-lg font-extrabold text-emerald-700">
                    {usageStats.successRate}%
                  </strong>
                </div>
                <div className="rounded-xl border border-slate/15 bg-white px-3 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate">
                    Token ghi nhận
                  </span>
                  <strong className="mt-0.5 block font-mono text-lg font-extrabold text-navy">
                    {usageStats.totalTokens.toLocaleString("vi-VN")}
                  </strong>
                </div>
                <div className="rounded-xl border border-slate/15 bg-white px-3 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate">
                    Phản hồi TB
                  </span>
                  <strong className="mt-0.5 block font-mono text-lg font-extrabold text-navy">
                    {usageStats.avgLatency} ms
                  </strong>
                </div>
              </div>

              {/* Feature breakdown */}
              {usageStats.featureBreakdown.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate">
                    Phân bổ theo tính năng
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {usageStats.featureBreakdown.map(([feature, stat]) => (
                      <AstryxBadge
                        key={feature}
                        variant="neutral"
                        label={`${feature}: ${stat.count} lượt · ${stat.tokens.toLocaleString("vi-VN")} tok`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Request Logs */}
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate">
                  Nhật ký sử dụng gần đây
                </p>
                {usageStats.relevantLogs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate/20 p-4">
                    <EmptyState
                      title="Chưa có dữ liệu sử dụng"
                      description="Các lượt gọi AI (Phỏng vấn, AI Coach, Phân tích, Kiểm tra kết nối) khi gắn API Key sẽ được tự động ghi nhận tại đây."
                    />
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate/15">
                    <List density="compact" hasDividers>
                      {usageStats.relevantLogs.slice(0, 30).map((entry) => (
                        <ListItem
                          key={entry.id}
                          label={
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-semibold text-navy">
                                {entry.feature}
                              </span>
                              <AstryxBadge
                                variant={entry.status === "success" ? "success" : "error"}
                                label={entry.status === "success" ? "OK" : `HTTP ${entry.statusCode}`}
                              />
                            </div>
                          }
                          description={`${entry.provider} · ${entry.model} · ${new Date(entry.timestamp).toLocaleString("vi-VN")}`}
                          startContent={
                            <StatusDot
                              variant={entry.status === "success" ? "success" : "error"}
                              label=""
                            />
                          }
                          endContent={
                            <div className="text-right font-mono text-[11px]">
                              <span className="font-bold text-navy">
                                {entry.tokens.toLocaleString("vi-VN")} tok
                                {entry.isEstimatedTokens ? "*" : ""}
                              </span>
                              <span className="block text-[10px] text-slate">
                                {entry.durationMs}ms
                              </span>
                            </div>
                          }
                        />
                      ))}
                    </List>
                  </div>
                )}
                {usageStats.relevantLogs.some((l) => l.isEstimatedTokens) && (
                  <p className="mt-1.5 text-[10px] text-slate">
                    * Giá trị token ước tính theo kích thước nội dung khi máy chủ không trả về trường usage chi tiết.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
