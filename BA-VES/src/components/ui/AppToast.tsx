import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { classNames } from "../../utils/format";

export type ToastTone = "success" | "error" | "info" | "warning";

export interface AppToastProps {
  message: string;
  tone?: ToastTone;
  onClose?: () => void;
  actionLabel?: string;
  onAction?: () => void;
}

const toneStyles: Record<ToastTone, string> = {
  success: "border-emerald-200 bg-white text-emerald-950",
  error: "border-rose-200 bg-white text-rose-950",
  info: "border-slate/20 bg-white text-navy",
  warning: "border-amber-200 bg-white text-amber-950",
};

const toneIcon: Record<ToastTone, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  warning: AlertCircle,
};

const toneIconClass: Record<ToastTone, string> = {
  success: "text-emerald-600",
  error: "text-rose-600",
  info: "text-navy",
  warning: "text-amber-600",
};

/** Fixed bottom-right toast — dùng thay cho window.alert cho thông báo ngắn. */
export function AppToast({
  message,
  tone = "info",
  onClose,
  actionLabel,
  onAction,
}: AppToastProps) {
  const Icon = toneIcon[tone];
  return (
    <div
      role="status"
      className={classNames(
        "fixed bottom-6 right-6 z-[70] flex max-w-sm items-start gap-3 rounded-2xl border px-4 py-3 text-xs font-medium shadow-xl animate-in fade-in",
        toneStyles[tone]
      )}
    >
      <Icon size={16} className={classNames("mt-0.5 shrink-0", toneIconClass[tone])} />
      <div className="min-w-0 flex-1 leading-5">{message}</div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="shrink-0 rounded-lg bg-navy px-2.5 py-1 text-[11px] font-bold text-white hover:bg-navy/90"
        >
          {actionLabel}
        </button>
      )}
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-lg p-1 text-slate hover:bg-mist hover:text-navy"
          aria-label="Đóng"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
