import { useEffect, useState } from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import {
  commerceService,
  PAYMENT_PAGE_SIZE,
  type AdminPaymentOrderDto,
  type AdminPaymentSummaryDto,
} from "../../../services/commerceService";
import { toast } from "../../../utils/systemToast";

const FILTERS = [
  ["all", "Tất cả"],
  ["Paid", "Đã thanh toán"],
  ["Pending", "Chờ thanh toán"],
  ["problem", "Lỗi / hết hạn"],
  ["Cancelled", "Đã hủy"],
  ["Refunded", "Hoàn tiền"],
] as const;

const emptySummary: AdminPaymentSummaryDto = {
  paidRevenue: 0,
  paidCount: 0,
  pendingAmount: 0,
  pendingCount: 0,
  problemCount: 0,
  cancelledCount: 0,
  refundedCount: 0,
};

export function paymentStatusKey(status: AdminPaymentOrderDto["status"]) {
  if (typeof status === "number") {
    return ["Pending", "Paid", "Cancelled", "Expired", "Failed", "Refunded"][status] ?? String(status);
  }
  return status;
}

export function paymentStatusLabel(status: AdminPaymentOrderDto["status"]) {
  switch (paymentStatusKey(status)) {
    case "Paid":
      return "Đã thanh toán";
    case "Pending":
      return "Chờ thanh toán";
    case "Cancelled":
      return "Đã hủy";
    case "Expired":
      return "Hết hạn";
    case "Failed":
      return "Thất bại";
    case "Refunded":
      return "Hoàn tiền";
    default:
      return paymentStatusKey(status);
  }
}

export function formatVnd(amount: number, currency = "VND") {
  if (currency === "VND") {
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
      maximumFractionDigits: 0,
    }).format(amount);
  }
  return `${amount.toLocaleString("vi-VN")} ${currency}`;
}

function statusClass(status: AdminPaymentOrderDto["status"]) {
  switch (paymentStatusKey(status)) {
    case "Paid":
      return "bg-emerald-100 text-emerald-700";
    case "Pending":
      return "bg-amber-100 text-amber-800";
    case "Refunded":
      return "bg-sky-100 text-sky-800";
    case "Cancelled":
      return "bg-slate-100 text-slate-600";
    default:
      return "bg-rose-100 text-rose-700";
  }
}

export function AdminPaymentsTab() {
  const [items, setItems] = useState<AdminPaymentOrderDto[]>([]);
  const [summary, setSummary] = useState<AdminPaymentSummaryDto>(emptySummary);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);

  const load = async (nextPage = page) => {
    setLoading(true);
    try {
      const result = await commerceService.getAdminPayments({
        search,
        status,
        page: nextPage,
        pageSize: PAYMENT_PAGE_SIZE,
      });
      setItems(result.items || []);
      setSummary(result.summary || emptySummary);
      setTotal(result.total);
      setTotalPages(Math.max(1, result.totalPages));
      setPage(result.page || nextPage);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không tải được danh sách thanh toán.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(page);
  }, [search, status, page]);

  const from = total === 0 ? 0 : (page - 1) * PAYMENT_PAGE_SIZE + 1;
  const to = Math.min(page * PAYMENT_PAGE_SIZE, total);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Doanh thu đã thu" value={formatVnd(summary.paidRevenue)} hint={`${summary.paidCount} đơn thành công`} />
        <SummaryCard label="Đang chờ" value={formatVnd(summary.pendingAmount)} hint={`${summary.pendingCount} đơn chưa thanh toán`} />
        <SummaryCard label="Lỗi / hết hạn" value={String(summary.problemCount)} hint="Cần kiểm tra giao dịch" />
        <SummaryCard
          label="Hủy / hoàn"
          value={String(summary.cancelledCount + summary.refundedCount)}
          hint={`${summary.cancelledCount} hủy · ${summary.refundedCount} hoàn`}
        />
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-slate/15 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex max-w-md flex-1 items-center gap-2 rounded-xl border border-slate/20 bg-offwhite/50 px-3 py-2">
          <Search size={15} className="text-slate/60" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm học viên, email, mã đơn hoặc gói..."
            className="w-full bg-transparent text-xs text-navy outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                status === value ? "bg-navy text-white" : "border border-slate/20 bg-white text-slate hover:text-navy"
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void load(page)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate/20 bg-white px-2.5 py-1 text-[11px] font-bold text-navy"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Làm mới
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate/15 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate/15 bg-offwhite/80 text-[10px] font-bold uppercase tracking-wider text-slate">
            <tr>
              <th className="px-4 py-3.5">Đơn</th>
              <th className="px-4 py-3.5">Học viên</th>
              <th className="px-4 py-3.5">Gói</th>
              <th className="px-4 py-3.5">Số tiền</th>
              <th className="px-4 py-3.5">Trạng thái</th>
              <th className="px-4 py-3.5">Thời điểm</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate/10">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-xs text-slate">
                  <Loader2 size={16} className="mx-auto animate-spin" />
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-xs text-slate">
                  Không có đơn thanh toán khớp bộ lọc.
                </td>
              </tr>
            ) : (
              items.map((order) => (
                <tr key={order.id} className="hover:bg-offwhite/50">
                  <td className="px-4 py-3.5 font-mono text-[11px] text-navy">#{order.orderCode}</td>
                  <td className="px-4 py-3.5">
                    <p className="font-bold text-navy">{order.learnerName || `Học viên #${order.userId}`}</p>
                    <p className="text-[11px] text-slate">{order.learnerEmail || "—"}</p>
                  </td>
                  <td className="px-4 py-3.5 text-navy">
                    <p className="font-semibold">{order.planName}</p>
                    {order.lineSummary && <p className="text-[11px] text-slate">{order.lineSummary}</p>}
                    {order.paymentProvider && (
                      <p className="text-[10px] text-slate">
                        {order.paymentProvider}
                        {order.paymentStatus ? ` · ${order.paymentStatus}` : ""}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 font-bold text-navy">{formatVnd(order.amount, order.currency)}</td>
                  <td className="px-4 py-3.5">
                    <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${statusClass(order.status)}`}>
                      {paymentStatusLabel(order.status)}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-[11px] text-slate">
                    <p>{new Date(order.createdAt).toLocaleString("vi-VN")}</p>
                    {order.paidAt && <p>Thu: {new Date(order.paidAt).toLocaleString("vi-VN")}</p>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {total > 0 && (
          <div className="flex flex-col gap-2 border-t border-slate/10 bg-offwhite/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] font-medium text-slate">
              Hiển thị <span className="font-bold text-navy">{from}–{to}</span> / {total} đơn
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate/20 bg-white px-2.5 py-1 text-[11px] font-bold text-navy disabled:opacity-40"
              >
                Trước
              </button>
              <span className="min-w-[4.5rem] text-center text-[11px] font-bold text-navy">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate/20 bg-white px-2.5 py-1 text-[11px] font-bold text-navy disabled:opacity-40"
              >
                Sau
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-slate/15 bg-white px-4 py-3 shadow-sm">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate">{label}</p>
      <p className="mt-1 text-lg font-extrabold text-navy">{value}</p>
      <p className="text-[11px] text-slate">{hint}</p>
    </div>
  );
}
