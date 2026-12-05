import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, Clock, Copy, ExternalLink, QrCode, ShieldCheck, X } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { commerceService, type OrderDto } from "../../services/commerceService";

interface PayOsCheckoutModalProps {
  order: OrderDto;
  onClose: () => void;
  onSuccess: (order: OrderDto) => void;
}

const BANK_BY_BIN: Record<string, string> = {
  "970403": "Sacombank",
  "970407": "Techcombank",
  "970415": "VietinBank",
  "970416": "ACB",
  "970418": "BIDV",
  "970422": "MB Bank",
  "970423": "TPBank",
  "970426": "MSB",
  "970432": "VPBank",
  "970436": "Vietcombank",
  "970441": "VIB",
  "970448": "OCB",
  "970452": "KienlongBank",
};

function formatMoney(amount: number) {
  return new Intl.NumberFormat("vi-VN").format(amount) + " đ";
}

function formatRemain(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function PayOsCheckoutModal({ order, onClose, onSuccess }: PayOsCheckoutModalProps) {
  const [currentOrder, setCurrentOrder] = useState<OrderDto>(order);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isPaid, setIsPaid] = useState(order.status === "Paid");
  const [now, setNow] = useState(() => Date.now());

  const handleCopy = (text: string, field: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  useEffect(() => {
    if (isPaid) return;

    const interval = setInterval(async () => {
      try {
        const fresh = await commerceService.getOrderById(currentOrder.id);
        setCurrentOrder(fresh);
        if (fresh.status === "Paid") {
          setIsPaid(true);
          clearInterval(interval);
          setTimeout(() => {
            onSuccess(fresh);
          }, 1500);
        }
      } catch (err) {
        console.warn("Polling order status error:", err);
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [currentOrder.id, isPaid, onSuccess]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const transferContent = currentOrder.paymentDescription?.trim() || `BAVES ${currentOrder.orderCode}`;
  const bankAccount = currentOrder.paymentAccountNumber?.trim() || "";
  const accountName = currentOrder.paymentAccountName?.trim() || "";
  const bankBin = currentOrder.paymentBankBin?.trim() || "";
  const bankName = bankBin ? BANK_BY_BIN[bankBin] || `Ngân hàng BIN ${bankBin}` : "";
  const remainMs = new Date(currentOrder.expiresAt).getTime() - now;
  const isExpired = !isPaid && (currentOrder.status === "Expired" || remainMs <= 0);
  const qrImageUrl = bankBin && bankAccount
    ? `https://img.vietqr.io/image/${bankBin}-${bankAccount}-compact2.png?amount=${currentOrder.amount}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(accountName)}`
    : currentOrder.qrCode?.startsWith("http")
      ? currentOrder.qrCode
      : currentOrder.qrCode
        ? `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(currentOrder.qrCode)}`
        : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-deep/70 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/40 bg-white shadow-[0_24px_80px_rgba(11,31,51,0.35)]">
        <div className="relative overflow-hidden bg-gradient-to-br from-navy-deep via-navy to-navy-light px-5 py-3 text-white">
          <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-brass/20 blur-2xl" />
          <div className="relative flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15">
                <QrCode size={18} className="text-brass-light" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/60">Hóa đơn thanh toán</p>
                <h2 className="mt-0.5 font-display text-lg font-extrabold leading-tight">PayOS · VietQR</h2>
                <p className="mt-1 font-mono text-xs text-white/70">#{currentOrder.orderCode}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
              aria-label="Đóng"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {isPaid ? (
          <div className="px-8 py-12 text-center">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 size={34} />
            </div>
            <h3 className="mt-4 font-display text-xl font-extrabold text-navy">Thanh toán thành công</h3>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate">
              Đã nhận <strong className="text-navy">{formatMoney(currentOrder.amount)}</strong>. Quyền truy cập và lượt credit đã được mở.
            </p>
            <div className="mt-4">
              <Badge tone="green">Đơn hàng hoàn tất</Badge>
            </div>
          </div>
        ) : (
          <div className="bg-[linear-gradient(180deg,#f7fafc_0%,#ffffff_40%)] px-4 py-3 sm:px-5">
            <div className="grid items-start gap-3 md:grid-cols-[156px_minmax(0,1fr)]">
              <section className="rounded-2xl border border-slate/10 bg-white p-2.5 shadow-sm">
                <div className="overflow-hidden rounded-xl border border-slate/10 bg-white">
                  {qrImageUrl ? (
                    <img src={qrImageUrl} alt="Mã VietQR thanh toán" className="h-36 w-full object-contain" />
                  ) : (
                    <div className="grid h-36 place-items-center px-3 text-center text-[11px] text-slate">
                      Chưa có mã QR.
                    </div>
                  )}
                </div>
                <div className={`mt-2 flex items-center justify-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-semibold ${isExpired ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>
                  <Clock size={12} className={isExpired ? "" : "animate-pulse"} />
                  <span>{isExpired ? "Mã đã hết hạn" : `Còn ${formatRemain(remainMs)}`}</span>
                </div>
              </section>

              <section className="min-w-0 space-y-2">
                <div className="flex items-end justify-between gap-3 rounded-2xl border border-brass/25 bg-gradient-to-br from-brass/15 via-white to-white px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate">Gói đăng ký</p>
                    <p className="truncate font-display text-sm font-extrabold text-navy">{currentOrder.planName}</p>
                  </div>
                  <p className="shrink-0 font-display text-2xl font-extrabold tracking-tight text-navy">{formatMoney(currentOrder.amount)}</p>
                </div>

                <div className="divide-y divide-slate/10 overflow-hidden rounded-2xl border border-slate/10 bg-white">
                  <DetailRow label="Ngân hàng" value={bankName || "—"} hint={bankBin ? `BIN ${bankBin}` : undefined} />
                  <DetailRow
                    label="Số tài khoản"
                    value={bankAccount || "—"}
                    mono
                    action={bankAccount ? (
                      <CopyButton copied={copiedField === "account"} onClick={() => handleCopy(bankAccount, "account")} />
                    ) : null}
                  />
                  <DetailRow label="Chủ tài khoản" value={accountName || "—"} />
                </div>

                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Nội dung chuyển khoản</p>
                      <p className="mt-0.5 break-all font-mono text-sm font-bold leading-5 text-amber-950">{transferContent}</p>
                    </div>
                    <CopyButton
                      copied={copiedField === "content"}
                      onClick={() => handleCopy(transferContent, "content")}
                      tone="amber"
                    />
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-slate/10 bg-white px-4 py-2.5 sm:px-5">
          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate">
            <ShieldCheck size={14} className="shrink-0 text-emerald-700" />
            <span className="truncate">PayOS · VietQR</span>
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {currentOrder.checkoutUrl && !isPaid && (
              <a
                href={currentOrder.checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-navy hover:bg-mist/60"
              >
                Mở PayOS
                <ExternalLink size={12} />
              </a>
            )}
            <Button variant="secondary" onClick={onClose} className="border-slate/20 text-xs font-semibold">
              Đóng
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DetailRow({
  label,
  value,
  hint,
  mono,
  action,
}: {
  label: string;
  value: string;
  hint?: string;
  mono?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wide text-slate">{label}</p>
        <p className={`mt-0.5 break-all text-[13px] font-bold leading-4 text-navy ${mono ? "font-mono tracking-wide" : ""}`}>{value}</p>
        {hint && <p className="text-[10px] text-slate">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

function CopyButton({
  copied,
  onClick,
  tone = "slate",
}: {
  copied: boolean;
  onClick: () => void;
  tone?: "slate" | "amber";
}) {
  const toneClass = tone === "amber"
    ? "bg-amber-200/80 text-amber-950 hover:bg-amber-200"
    : "bg-mist/70 text-navy hover:bg-mist";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${toneClass}`}
    >
      <Copy size={12} />
      {copied ? "Đã chép" : "Sao chép"}
    </button>
  );
}
