import type { ToastTone } from "../components/ui/AppToast";

export type SystemToastPayload = {
  id: number;
  message: string;
  tone: ToastTone;
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
};

type Listener = (toast: SystemToastPayload | null) => void;

let seq = 0;
const listeners = new Set<Listener>();
let hideTimer: ReturnType<typeof setTimeout> | null = null;

function emit(toast: SystemToastPayload | null) {
  listeners.forEach((fn) => fn(toast));
}

export function subscribeSystemToast(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dismissSystemToast() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  emit(null);
}

export function showSystemToast(
  message: string,
  tone: ToastTone = "info",
  options?: { durationMs?: number; actionLabel?: string; onAction?: () => void }
) {
  const payload: SystemToastPayload = {
    id: ++seq,
    message: String(message || "").trim() || "Thông báo",
    tone,
    durationMs: options?.durationMs ?? 4500,
    actionLabel: options?.actionLabel,
    onAction: options?.onAction,
  };
  if (hideTimer) clearTimeout(hideTimer);
  emit(payload);
  hideTimer = setTimeout(() => {
    hideTimer = null;
    emit(null);
  }, payload.durationMs);
}

function inferTone(message: string): ToastTone {
  const m = message.toLowerCase();
  if (
    m.includes("lỗi") ||
    m.includes("không ") ||
    m.includes("failed") ||
    m.includes("error") ||
    m.includes("thiếu") ||
    m.includes("vui lòng") ||
    m.includes("cần ")
  ) {
    if (m.includes("đã ") || m.includes("thành công") || m.includes("success")) return "success";
    if (m.includes("vui lòng") || m.includes("cần ") || m.includes("thiếu") || m.includes("chưa"))
      return "warning";
    if (m.includes("lỗi") || m.includes("error") || m.includes("failed") || m.includes("không "))
      return "error";
  }
  if (m.includes("thành công") || m.includes("đã ") || m.includes("✅") || m.includes("success")) {
    return "success";
  }
  if (m.includes("chặn") || m.includes("cảnh báo") || m.includes("warning")) return "warning";
  return "info";
}

/** Drop-in thay window.alert — tự đoán tone theo nội dung. */
export function systemAlert(message: string) {
  showSystemToast(message, inferTone(message));
}

export const toast = {
  show: showSystemToast,
  info: (message: string) => showSystemToast(message, "info"),
  success: (message: string) => showSystemToast(message, "success"),
  error: (message: string) => showSystemToast(message, "error"),
  warning: (message: string) => showSystemToast(message, "warning"),
  alert: systemAlert,
};
