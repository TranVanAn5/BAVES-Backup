import { QrCode, ReceiptText, ShieldCheck, X } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { formatVnd } from "./learnerPlansCatalog";

export type CheckoutPreviewLine = {
  id: string;
  title: string;
  subtitle?: string;
  price: number;
};

function splitMeta(subtitle?: string) {
  const parts = (subtitle ?? "")
    .split("·")
    .map((part) => part.trim())
    .filter(Boolean);
  const chips = parts.filter((part) => part.length <= 28);
  const notes = parts.filter((part) => part.length > 28);
  return { chips, notes };
}

export function CheckoutPreviewModal({
  title = "Xác nhận thanh toán",
  lines,
  currencyNote,
  confirming,
  onCancel,
  onConfirm,
}: {
  title?: string;
  lines: CheckoutPreviewLine[];
  currencyNote?: string;
  confirming?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const total = lines.reduce((sum, line) => sum + line.price, 0);
  const several = lines.length > 1;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-navy-deep/70 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/40 bg-white shadow-[0_24px_80px_rgba(11,31,51,0.35)]">
        <div className="relative overflow-hidden bg-gradient-to-br from-navy-deep via-navy to-navy-light px-5 py-4 text-white">
          <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-brass/20 blur-2xl" />
          <div className="relative flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15">
                <ReceiptText size={18} className="text-brass-light" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/60">
                  Phiếu xác nhận
                </p>
                <h2 className="mt-0.5 font-display text-lg font-extrabold leading-tight">{title}</h2>
                <p className="mt-1 text-xs leading-5 text-white/70">
                  Kiểm tra nội dung. Mã VietQR chỉ được tạo sau khi bạn xác nhận.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCancel}
              disabled={confirming}
              className="rounded-xl p-2 text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
              aria-label="Đóng"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="bg-[linear-gradient(180deg,#f7fafc_0%,#ffffff_48%)] px-4 py-4 sm:px-5">
          <ul className="max-h-[42vh] space-y-2.5 overflow-y-auto">
            {lines.map((line, index) => {
              const { chips, notes } = splitMeta(line.subtitle);
              return (
                <li key={line.id} className="rounded-2xl border border-slate/10 bg-white px-4 py-3.5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {chips.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {chips.map((chip) => (
                            <span
                              key={chip}
                              className="rounded-full bg-mist px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-navy/80"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="font-display text-[15px] font-extrabold leading-6 text-navy">{line.title}</p>
                      {notes.map((note) => (
                        <p key={note} className="mt-1 text-xs leading-5 text-slate">
                          {note}
                        </p>
                      ))}
                    </div>
                    {several && (
                      <span className="shrink-0 font-mono text-[11px] font-bold text-slate">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                    )}
                  </div>
                  {several && (
                    <div className="mt-3 flex items-baseline justify-between border-t border-slate/10 pt-2.5">
                      <span className="text-[11px] font-semibold text-slate">Thành tiền</span>
                      <span className="font-mono text-sm font-bold text-navy">{formatVnd(line.price)}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="mt-3 rounded-2xl border border-brass/30 bg-gradient-to-br from-brass/15 via-white to-white px-4 py-3.5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate">Số tiền thanh toán</p>
                <p className="mt-0.5 text-xs text-slate">
                  {several ? `${lines.length} mục · thanh toán một lần` : "Thanh toán một lần qua VietQR"}
                </p>
              </div>
              <p className="shrink-0 font-display text-2xl font-extrabold tracking-tight text-navy">
                {formatVnd(total)}
              </p>
            </div>
            {currencyNote ? <p className="mt-2 text-[11px] leading-5 text-slate">{currencyNote}</p> : null}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate/10 bg-white px-4 py-3.5 sm:px-5">
          <span className="flex items-center gap-1.5 text-[11px] text-slate">
            <ShieldCheck size={14} className="shrink-0 text-emerald-700" />
            Bước này chưa trừ tiền. Bạn có thể quay lại nếu nội dung chưa đúng.
          </span>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={confirming} onClick={onCancel} className="h-10 text-xs">
              Quay lại
            </Button>
            <Button
              disabled={confirming || lines.length === 0}
              className="h-10 gap-1.5 bg-[#1b365d] text-xs text-white hover:bg-[#12243e]"
              onClick={onConfirm}
            >
              <QrCode size={14} />
              {confirming ? "Đang tạo mã…" : "Tạo mã thanh toán"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
