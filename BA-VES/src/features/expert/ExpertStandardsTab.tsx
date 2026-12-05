import { useEffect, useState } from "react";
import { Award, BookOpen, Loader2, RefreshCw } from "lucide-react";
import {
  assessmentService,
  type BabokTaskDto,
  type RubricDetailDto,
} from "../../services/assessmentService";
import {
  formatDisplayPercent,
  isWeightSumHundred,
  sumWeightPercent,
  weightsToDisplayPercents,
} from "../../utils/rubricWeight";

export function ExpertStandardsTab() {
  const [rubrics, setRubrics] = useState<RubricDetailDto[]>([]);
  const [tasks, setTasks] = useState<BabokTaskDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [r, t] = await Promise.all([
        assessmentService.getRubrics(),
        assessmentService.getBabokTasks(),
      ]);
      setRubrics(r || []);
      setTasks(t || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được tiêu chí chấm từ API.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const published = rubrics.filter(
    (r) => r.status === "Published" || r.status === 1 || String(r.status).toLowerCase() === "published"
  );
  const kaGroups = tasks.reduce<Record<string, BabokTaskDto[]>>((acc, task) => {
    const key = task.knowledgeAreaCode || "OTHER";
    if (!acc[key]) acc[key] = [];
    acc[key].push(task);
    return acc;
  }, {});

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-sky-200/80 bg-sky-50 px-2.5 py-1.5">
        <p className="min-w-0 flex-1 text-[10px] leading-snug text-sky-950">
          Rubric do hệ thống / GV tạo để chấm — <strong>không phải</strong> chuẩn BABOK IIBA. Task BABOK bên dưới chỉ
          để đối chiếu.
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-navy/15 bg-white px-2 py-1 text-[10px] font-bold text-navy hover:bg-offwhite"
        >
          <RefreshCw size={11} className={loading ? "animate-spin" : ""} /> Làm mới
        </button>
      </div>

      {loading && rubrics.length === 0 && tasks.length === 0 ? (
        <div className="rounded-xl border border-slate/15 bg-white px-4 py-6 text-center text-xs text-slate">
          <Loader2 size={18} className="mx-auto animate-spin text-navy" />
          <p className="mt-1.5">Đang tải tiêu chí chấm...</p>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">{error}</div>
      ) : (
        <>
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-navy">
              <Award size={14} className="text-brass" /> Rubric hệ thống ({published.length})
            </h3>
            {published.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate/20 bg-white px-3 py-4 text-xs text-slate">
                Chưa có rubric đang dùng.
              </p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {published.map((rubric) => {
                  const weights = rubric.criteria.map((c) => c.weight);
                  const displayPcts = weightsToDisplayPercents(weights);
                  const sum = sumWeightPercent(weights);
                  const sumOk = isWeightSumHundred(weights);
                  return (
                    <article
                      key={rubric.id}
                      className="rounded-xl border border-slate/15 bg-white p-3 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-brass">#{rubric.id}</span>
                        <span className="rounded bg-[#fbf6ec] px-1.5 py-0.5 text-[10px] font-bold text-navy">
                          v{rubric.version}
                        </span>
                        <span
                          className={
                            sumOk
                              ? "text-[10px] font-semibold text-emerald-700"
                              : "text-[10px] font-semibold text-rose-700"
                          }
                        >
                          Tổng {sum}%{sumOk ? "" : " (≠100%)"}
                        </span>
                      </div>
                      <h4 className="mt-1 text-sm font-bold leading-snug text-navy">{rubric.name}</h4>
                      {rubric.description && (
                        <p className="mt-0.5 text-[11px] text-slate line-clamp-2">{rubric.description}</p>
                      )}
                      <ul className="mt-2 space-y-1">
                        {rubric.criteria.map((c, idx) => (
                          <li
                            key={c.id}
                            className="rounded-md border border-slate/10 bg-offwhite/50 px-2 py-1 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold text-brass">{c.code}</span>
                              <span className="font-semibold text-navy">
                                {formatDisplayPercent(displayPcts[idx] ?? 0)}
                              </span>
                            </div>
                            <p className="mt-0.5 font-semibold text-navy">{c.name}</p>
                          </li>
                        ))}
                      </ul>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-navy">
              <BookOpen size={14} className="text-brass" /> Task BABOK (tham chiếu) ({tasks.length})
            </h3>
            {tasks.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate/20 bg-white px-3 py-4 text-xs text-slate">
                Chưa có task BABOK trong hệ thống.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {Object.entries(kaGroups).map(([ka, list]) => (
                  <article key={ka} className="rounded-xl border border-slate/15 bg-white p-3 shadow-sm">
                    <p className="font-mono text-[10px] font-extrabold text-brass">{ka}</p>
                    <p className="mt-0.5 text-xs font-bold text-navy">
                      {list[0]?.knowledgeAreaName || "Knowledge Area"}
                    </p>
                    <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                      {list.map((task) => (
                        <li key={task.id} className="border-b border-slate/10 pb-1 text-[11px] last:border-0">
                          <span className="font-mono font-bold text-slate">{task.code}</span>
                          <p className="font-semibold text-navy">{task.name}</p>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
