/** API/DB lưu weight thang 0..1; UI hiển thị phần trăm nguyên 0..100. */

function toFraction(weight: number): number {
  const w = Number(weight) || 0;
  return w > 1.5 ? w / 100 : w;
}

/** Phần trăm nguyên (làm tròn). */
export function weightToPercent(weight: number): number {
  return Math.round(toFraction(weight) * 100);
}

/**
 * Chia đều % nguyên, tổng đúng 100.
 * Ví dụ 6 tiêu chí → 17,17,17,17,16,16.
 */
export function weightsToDisplayPercents(weights: Array<number | null | undefined>): number[] {
  const n = weights.length;
  if (n === 0) return [];

  const fracs = weights.map((w) => Math.max(0, toFraction(Number(w) || 0)));
  const total = fracs.reduce((a, b) => a + b, 0);

  // Không có dữ liệu / tổng 0 → chia đều tuyệt đối
  if (total <= 0) {
    const base = Math.floor(100 / n);
    const rem = 100 % n;
    return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
  }

  // Phân bổ theo tỷ lệ hiện có, làm tròn thành số nguyên (largest remainder)
  const scaled = fracs.map((f) => (f / total) * 100);
  const floors = scaled.map((s) => Math.floor(s + 1e-9));
  let remain = 100 - floors.reduce((a, b) => a + b, 0);

  const order = scaled
    .map((s, i) => ({ i, frac: s - floors[i] }))
    .sort((a, b) => b.frac - a.frac);

  const ints = [...floors];
  for (let k = 0; k < order.length && remain > 0; k++) {
    ints[order[k].i] += 1;
    remain -= 1;
  }
  // Nếu floor thừa (remain âm hiếm gặp), bớt từ phần lớn nhất
  if (remain < 0) {
    const bySize = ints
      .map((v, i) => ({ i, v }))
      .sort((a, b) => b.v - a.v);
    for (let k = 0; k < bySize.length && remain < 0; k++) {
      if (ints[bySize[k].i] > 0) {
        ints[bySize[k].i] -= 1;
        remain += 1;
      }
    }
  }

  return ints;
}

/** Chia đều tuyệt đối n phần, số nguyên, tổng 100. */
export function evenIntegerPercents(count: number): number[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return [];
  const base = Math.floor(100 / n);
  const rem = 100 % n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

export function formatWeightPercent(weight: number): string {
  return `${weightToPercent(weight)}%`;
}

export function formatDisplayPercent(pct: number): string {
  return `${Math.round(pct)}%`;
}

/** Tổng % — luôn 100 khi trọng số hợp lệ. */
export function sumWeightPercent(weights: Array<number | null | undefined>): number {
  const totalFrac = weights.reduce((acc, w) => acc + toFraction(Number(w) || 0), 0);
  if (totalFrac <= 0) return 0;
  if (Math.abs(totalFrac - 1) <= 0.02 || Math.abs(totalFrac - 100) <= 0.2) {
    return 100;
  }
  return Math.round(totalFrac * (totalFrac > 1.5 ? 1 : 100));
}

export function isWeightSumHundred(
  weights: Array<number | null | undefined>,
  tolerance = 0.2
): boolean {
  const totalFrac = weights.reduce((acc, w) => acc + toFraction(Number(w) || 0), 0);
  if (totalFrac <= 0) return false;
  const asPercent = totalFrac > 1.5 ? totalFrac : totalFrac * 100;
  return Math.abs(asPercent - 100) <= tolerance;
}
