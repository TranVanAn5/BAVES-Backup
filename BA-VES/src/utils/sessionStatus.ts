/** Chuẩn hoá status phiên mô phỏng từ API (enum số hoặc tên). */

export function normalizeSessionStatus(status: string | number | null | undefined): string {
  return String(status ?? "").toLowerCase();
}

/** Active (0) hoặc Submitted (1) = đang làm / chưa nghiệm thu xong. */
export function isSessionInProgress(status: string | number | null | undefined): boolean {
  const s = normalizeSessionStatus(status);
  return s === "0" || s === "active" || s === "1" || s === "submitted";
}

/** Completed (2) = đã nghiệm thu — xem được, không chỉnh sửa. */
export function isSessionCompleted(status: string | number | null | undefined): boolean {
  const s = normalizeSessionStatus(status);
  return s === "2" || s === "completed" || s.includes("completed");
}
