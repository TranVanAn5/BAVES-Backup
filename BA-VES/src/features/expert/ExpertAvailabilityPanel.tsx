import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Loader2, Trash2 } from "lucide-react";
import {
  bookingService,
  canEditOpenAvailabilitySlot,
  availabilityEditDeadline,
  type ExpertAvailabilitySlotDto,
  type NextWeekWindowDto,
} from "../../services/bookingService";
import { Button } from "../../components/ui/Button";
import { onRealtime, RealtimeEvents } from "../../services/realtimeClient";

export const FIXED_SLOT_HOURS = [8, 10, 12, 14, 16, 18, 20] as const;
const MAX_WEEKS_AHEAD = 8;

type CellKey = string;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function mondayOfYmd(ymd: string): string {
  const d = new Date(ymd + "T12:00:00");
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toYmd(d);
}

function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(ymd + "T12:00:00");
  d.setDate(d.getDate() + days);
  return toYmd(d);
}

function formatHourRange(startHour: number) {
  return `${pad(startHour)}–${pad(startHour + 2)}`;
}

function cellKey(ymd: string, hour: number): CellKey {
  return `${ymd}|${hour}`;
}

function parseCellKey(key: CellKey): { ymd: string; hour: number } {
  const [ymd, hour] = key.split("|");
  return { ymd, hour: Number(hour) };
}

function buildSlotRange(dateYmd: string, startHour: number): { startsAt: string; endsAt: string } {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const start = new Date(y, m - 1, d, startHour, 0, 0, 0);
  const end = new Date(y, m - 1, d, startHour + 2, 0, 0, 0);
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
}

function datesInRange(startYmd: string, endYmd: string): string[] {
  const out: string[] = [];
  const cur = new Date(startYmd + "T00:00:00");
  const end = new Date(endYmd + "T00:00:00");
  while (cur <= end) {
    out.push(`${cur.getFullYear()}-${pad(cur.getMonth() + 1)}-${pad(cur.getDate())}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

function weekdayLabel(ymd: string): string {
  return new Date(ymd + "T12:00:00").toLocaleDateString("vi-VN", { weekday: "short" });
}

function dayMonthLabel(ymd: string): string {
  const d = new Date(ymd + "T12:00:00");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

function localYmdHour(iso: string): { ymd: string; hour: number } {
  const local = new Date(iso);
  return {
    ymd: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
    hour: local.getHours(),
  };
}

function currentWeekMonday(): string {
  return mondayOfYmd(toYmd(new Date()));
}

export function ExpertAvailabilityPanel() {
  const [windowInfo, setWindowInfo] = useState<NextWeekWindowDto | null>(null);
  const [viewWeekStart, setViewWeekStart] = useState<string | null>(null);
  const [slots, setSlots] = useState<ExpertAvailabilitySlotDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Set<CellKey>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  const minWeekStart = useMemo(() => currentWeekMonday(), []);
  const maxWeekStart = useMemo(() => addDaysYmd(minWeekStart, 7 * MAX_WEEKS_AHEAD), [minWeekStart]);

  const weekDates = useMemo(() => {
    if (!viewWeekStart) return [];
    return datesInRange(viewWeekStart, addDaysYmd(viewWeekStart, 6));
  }, [viewWeekStart]);

  const weekOptions = useMemo(() => {
    const options: { start: string; end: string; label: string; tag?: string }[] = [];
    const defaultStart = windowInfo?.weekStartDate
      ? mondayOfYmd(windowInfo.weekStartDate)
      : addDaysYmd(minWeekStart, 7);
    for (let i = 0; i <= MAX_WEEKS_AHEAD; i++) {
      const start = addDaysYmd(minWeekStart, i * 7);
      if (start > maxWeekStart) break;
      const end = addDaysYmd(start, 6);
      const isCurrent = start === minWeekStart;
      const isDefault = start === defaultStart;
      const tag = isCurrent ? "Tuần này" : isDefault ? "Tuần kế tiếp" : undefined;
      const range = `${dayMonthLabel(start)}–${dayMonthLabel(end)}`;
      options.push({
        start,
        end,
        tag,
        label: tag ? `${range} · ${tag}` : `Tuần ${range}`,
      });
    }
    return options;
  }, [minWeekStart, maxWeekStart, windowInfo?.weekStartDate]);

  const existingByCell = useMemo(() => {
    const map = new Map<CellKey, ExpertAvailabilitySlotDto>();
    for (const s of slots) {
      if (s.status === "Cancelled") continue;
      const { ymd, hour } = localYmdHour(s.startsAt);
      map.set(cellKey(ymd, hour), s);
    }
    return map;
  }, [slots]);

  const loadWeek = async (weekStart: string) => {
    setLoading(true);
    try {
      const list = await bookingService.getMyAvailability(weekStart);
      setSlots(list || []);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Không tải được lịch trống.");
      setSlots([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const w = await bookingService.getNextWeekWindow();
        if (cancelled) return;
        setWindowInfo(w);
        setViewWeekStart(w?.weekStartDate ? mondayOfYmd(w.weekStartDate) : minWeekStart);
      } catch (err: unknown) {
        if (cancelled) return;
        setNotice(err instanceof Error ? err.message : "Không tải được cửa sổ tuần.");
        setViewWeekStart(minWeekStart);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [minWeekStart]);

  useEffect(() => {
    if (!viewWeekStart) return;
    setSelected(new Set());
    void loadWeek(viewWeekStart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewWeekStart]);

  useEffect(() => {
    if (!viewWeekStart) return;
    const unsub = onRealtime(RealtimeEvents.AvailabilityUpdated, () => {
      void loadWeek(viewWeekStart);
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewWeekStart]);

  const toggleCell = (ymd: string, hour: number) => {
    const key = cellKey(ymd, hour);
    if (existingByCell.has(key)) return;
    const range = buildSlotRange(ymd, hour);
    if (!canEditOpenAvailabilitySlot(range.startsAt)) {
      const deadline = availabilityEditDeadline(range.startsAt).toLocaleString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
      });
      setNotice(`Slot ${formatHourRange(hour)} chỉ chọn/bỏ trước ≥6 giờ (hạn chót ${deadline}).`);
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllOpenOnDay = (ymd: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const hour of FIXED_SLOT_HOURS) {
        const key = cellKey(ymd, hour);
        if (existingByCell.has(key)) continue;
        const range = buildSlotRange(ymd, hour);
        if (!canEditOpenAvailabilitySlot(range.startsAt)) continue;
        next.add(key);
      }
      return next;
    });
  };

  const handlePublish = async () => {
    if (selected.size === 0) {
      setNotice("Chọn ít nhất một ô slot trước khi chốt.");
      return;
    }
    const payload = [...selected]
      .map((key) => {
        const { ymd, hour } = parseCellKey(key);
        return buildSlotRange(ymd, hour);
      })
      .filter((range) => canEditOpenAvailabilitySlot(range.startsAt));
    if (payload.length === 0) {
      setNotice("Không còn slot nào đủ điều kiện (≥6 giờ trước giờ bắt đầu).");
      setSelected(new Set());
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await bookingService.publishAvailability(payload, true);
      setSelected(new Set());
      setNotice(`Đã chốt ${payload.length} slot trống.`);
      if (viewWeekStart) await loadWeek(viewWeekStart);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Không công bố được lịch trống.");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelExisting = async (id: number) => {
    try {
      await bookingService.cancelAvailabilitySlot(id);
      if (viewWeekStart) await loadWeek(viewWeekStart);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Không hủy được khung lịch.");
    }
  };

  const colCount = Math.max(weekDates.length, 1);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-1 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <label className="inline-flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 text-[10px] font-bold text-slate-600">Tuần</span>
            <select
              value={viewWeekStart ?? ""}
              onChange={(e) => {
                const next = e.target.value;
                if (!next) return;
                setViewWeekStart(next);
              }}
              className="max-w-[16rem] cursor-pointer rounded-md border border-navy/15 bg-white px-2 py-1.5 text-[11px] font-bold text-navy outline-none focus:border-navy/40"
            >
              {weekOptions.map((opt) => (
                <option key={opt.start} value={opt.start}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2 text-[9px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded border border-navy/20 bg-white" /> Trống
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded bg-[#0F2B46]" /> Chọn
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded border border-emerald-300 bg-emerald-100" /> Mở
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded border border-sky-300 bg-sky-100" /> Đặt
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="rounded-md border border-navy/15 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Bỏ chọn
          </button>
          <Button
            type="button"
            disabled={saving || selected.size === 0}
            onClick={() => void handlePublish()}
            className="bg-navy text-white text-[11px] font-bold gap-1 h-7 px-2.5"
          >
            {saving ? <Loader2 size={12} className="animate-spin" /> : <CalendarPlus size={12} />}
            Chốt ({selected.size})
          </Button>
        </div>
      </div>

      <div className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] text-sky-900 leading-snug">
        Chọn tuần từ danh sách (tối đa {MAX_WEEKS_AHEAD} tuần tới). Mỗi slot trống chỉ{" "}
        <strong>chọn/bỏ trước giờ bắt đầu ≥ 6 giờ</strong> (vd 08–10 → trước 02:00; 14–16 → trước 08:00). Slot{" "}
        <strong>Đặt</strong>: dùng Đổi lịch/Hủy ở tab Nhận lịch (≥2 giờ) để báo learner chọn lại. Chủ Nhật vẫn
        nhắc tuần kế tiếp
        {windowInfo ? ` (${windowInfo.weekStartDate} → ${windowInfo.weekEndDate})` : ""}.
      </div>

      {notice && (
        <div className="shrink-0 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-[11px] text-slate">
          <Loader2 size={13} className="animate-spin" /> Đang tải bảng...
        </div>
      ) : weekDates.length === 0 ? (
        <p className="text-[11px] text-slate py-3">Chưa có tuần đích.</p>
      ) : (
        <div
          className="grid min-h-0 flex-1 overflow-hidden rounded-lg border border-navy/10 bg-white"
          style={{
            gridTemplateColumns: `52px repeat(${colCount}, minmax(0, 1fr))`,
            gridTemplateRows: `auto repeat(${FIXED_SLOT_HOURS.length}, minmax(0, 1fr))`,
          }}
        >
          <div className="flex items-center bg-[#0F2B46] px-1.5 py-1 text-[10px] font-bold text-white">
            Slot
          </div>
          {weekDates.map((ymd) => (
            <div
              key={`h-${ymd}`}
              className="flex flex-col items-center justify-center bg-[#0F2B46] px-0.5 py-1 text-center text-white"
            >
              <div className="text-[8px] font-bold uppercase leading-tight text-sky-200">
                {weekdayLabel(ymd)}
              </div>
              <div className="text-[11px] font-bold leading-tight">{dayMonthLabel(ymd)}</div>
              <button
                type="button"
                onClick={() => selectAllOpenOnDay(ymd)}
                className="mt-0.5 text-[8px] font-semibold text-sky-200/90 underline hover:text-white cursor-pointer"
              >
                All
              </button>
            </div>
          ))}

          {FIXED_SLOT_HOURS.map((hour, rowIdx) => (
            <div key={hour} className="contents">
              <div
                className={`flex items-center border-t border-navy/8 px-1.5 text-[10px] font-bold text-navy ${
                  rowIdx % 2 === 0 ? "bg-white" : "bg-slate-50/80"
                }`}
              >
                {formatHourRange(hour)}
              </div>
              {weekDates.map((ymd) => {
                const key = cellKey(ymd, hour);
                const existing = existingByCell.get(key);
                const isSelected = selected.has(key);
                const isBooked = existing?.status === "Booked";
                const isOpen = existing?.status === "Open";
                const rowBg = rowIdx % 2 === 0 ? "bg-white" : "bg-slate-50/80";
                const startsAtIso = buildSlotRange(ymd, hour).startsAt;
                const editable = canEditOpenAvailabilitySlot(startsAtIso);

                if (existing) {
                  const canRemoveOpen = isOpen && canEditOpenAvailabilitySlot(existing.startsAt);
                  return (
                    <div key={key} className={`min-h-0 border-t border-navy/8 p-0.5 ${rowBg}`}>
                      <div
                        title={
                          isBooked
                            ? "Đã đặt — đổi/hủy booking (≥2h) ở tab Nhận lịch"
                            : canRemoveOpen
                              ? "Bấm X để bỏ slot trống (≥6h trước giờ bắt đầu)"
                              : "Quá hạn 6 giờ — không bỏ slot trống được"
                        }
                        className={`relative flex h-full w-full items-center justify-center rounded-md border text-[10px] font-bold ${
                          isBooked
                            ? "border-sky-300 bg-sky-50 text-sky-900"
                            : "border-emerald-300 bg-emerald-50 text-emerald-900"
                        }`}
                      >
                        {isBooked ? "Đặt" : "Mở"}
                        {canRemoveOpen && (
                          <button
                            type="button"
                            title="Bỏ khung trống"
                            onClick={() => void handleCancelExisting(existing.id)}
                            className="absolute top-0.5 right-0.5 rounded-full border border-rose-200 bg-white p-0.5 text-rose-600 cursor-pointer"
                          >
                            <Trash2 size={9} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                if (!editable) {
                  return (
                    <div key={key} className={`min-h-0 border-t border-navy/8 p-0.5 ${rowBg}`}>
                      <div
                        title={`Hạn chọn/bỏ: ${availabilityEditDeadline(startsAtIso).toLocaleString("vi-VN")}`}
                        className="flex h-full min-h-[2rem] w-full items-center justify-center rounded-md border border-dashed border-amber-200 bg-amber-50/70 text-[8px] font-bold text-amber-800"
                      >
                        &lt;6h
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={key} className={`min-h-0 border-t border-navy/8 p-0.5 ${rowBg}`}>
                    <button
                      type="button"
                      onClick={() => toggleCell(ymd, hour)}
                      className={`flex h-full w-full items-center justify-center rounded-md border text-[10px] font-bold transition cursor-pointer ${
                        isSelected
                          ? "border-[#0F2B46] bg-[#0F2B46] text-white"
                          : "border-dashed border-navy/20 bg-white text-slate-400 hover:border-navy/40 hover:bg-slate-50"
                      }`}
                    >
                      {isSelected ? "✓" : ""}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
