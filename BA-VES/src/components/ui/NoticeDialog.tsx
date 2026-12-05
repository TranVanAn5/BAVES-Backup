import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ReactNode } from "react";
import { classNames } from "../../utils/format";
import { Button } from "./Button";

export type NoticeTone = "success" | "error" | "info" | "warning";

export interface NoticeDialogProps {
  title: string;
  description?: string;
  tone?: NoticeTone;
  children?: ReactNode;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  onClose?: () => void;
}

const iconWrap: Record<NoticeTone, string> = {
  success: "bg-emerald-100 text-emerald-700",
  error: "bg-rose-100 text-rose-700",
  info: "bg-mist text-navy",
  warning: "bg-amber-100 text-amber-800",
};

const IconByTone: Record<NoticeTone, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  warning: AlertCircle,
};

/** Modal thông báo chỉnh chu — thay cho window.alert với CTA rõ ràng. */
export function NoticeDialog({
  title,
  description,
  tone = "info",
  children,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
  onClose,
}: NoticeDialogProps) {
  const Icon = IconByTone[tone];
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-navy-deep/60 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notice-dialog-title"
        className="w-full max-w-md rounded-2xl border border-slate/20 bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={classNames("grid h-11 w-11 shrink-0 place-items-center rounded-xl", iconWrap[tone])}>
              <Icon size={22} />
            </div>
            <div>
              <h2 id="notice-dialog-title" className="text-base font-bold text-navy">
                {title}
              </h2>
              {description && <p className="mt-1 text-xs leading-5 text-slate">{description}</p>}
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate hover:bg-mist hover:text-navy"
              aria-label="Đóng"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {children && <div className="mt-4">{children}</div>}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-slate/15 pt-4">
          {secondaryLabel && onSecondary && (
            <Button variant="secondary" onClick={onSecondary} className="border-slate/20 text-xs font-semibold">
              {secondaryLabel}
            </Button>
          )}
          <Button
            onClick={onPrimary}
            className={classNames(
              "text-xs font-bold text-white shadow-sm",
              tone === "error"
                ? "bg-rose-600 hover:bg-rose-700"
                : tone === "warning"
                  ? "bg-amber-600 hover:bg-amber-700"
                  : tone === "info"
                    ? "bg-navy hover:bg-navy-deep"
                    : "bg-emerald-600 hover:bg-emerald-700"
            )}
          >
            {primaryLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
