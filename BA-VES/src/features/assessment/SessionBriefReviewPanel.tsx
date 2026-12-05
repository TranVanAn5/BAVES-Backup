import { useEffect, useState } from "react";
import { AlertTriangle, FileText, Layers, Loader2, Target } from "lucide-react";
import { catalogService, type ScenarioContextDto } from "../../services/catalogService";
import { artifactService } from "../../services/artifactService";
import {
  scenarioAuthoringService,
  type ScenarioSprintDto,
} from "../../services/scenarioAuthoringService";
import { difficultyLabelVi } from "../commerce/scenarioPricing";

type SprintPreview = {
  sprintNo: number;
  name: string;
  timebox: string;
  focus: string;
  deliverables: { code: string; title: string }[];
};

function splitLines(text?: string | null): string[] {
  const raw = (text || "").trim();
  if (!raw) return [];
  return raw
    .split(/\n+|;\s+|(?<=\.)\s+(?=[A-ZÀ-Ỵ0-9])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

function formatDurationLabel(value: number, unit: string): string {
  const n = Math.max(1, Math.floor(value || 1));
  if ((unit || "").toLowerCase().startsWith("d")) return n === 1 ? "1 ngày" : `${n} ngày`;
  return n === 1 ? "1 tuần" : `${n} tuần`;
}

function mapSprints(
  sprints: ScenarioSprintDto[],
  templateNameByCode: Record<string, string>
): SprintPreview[] {
  return [...sprints]
    .sort((a, b) => a.sprintNo - b.sprintNo)
    .map((s) => ({
      sprintNo: s.sprintNo,
      name: `Sprint ${s.sprintNo}`,
      timebox: formatDurationLabel(s.durationValue, s.durationUnit),
      focus: s.focus,
      deliverables: (s.templateCodes ?? []).map((code) => {
        const normalized = code.trim().toUpperCase();
        const name = templateNameByCode[normalized];
        return {
          code: normalized,
          title: name ? `${normalized} · ${name}` : normalized,
        };
      }),
    }));
}

export function SessionBriefReviewPanel({ versionId }: { versionId: number | null }) {
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<ScenarioContextDto | null>(null);
  const [sprints, setSprints] = useState<SprintPreview[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!versionId) {
        setContext(null);
        setSprints([]);
        setLoading(false);
        setError("Chưa gắn phiên bản kịch bản để xem đề bài.");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const [ctxRes, sprintRes, templateRes] = await Promise.allSettled([
          catalogService.getScenarioContext(versionId),
          scenarioAuthoringService.getSprints(versionId),
          artifactService.getTemplates(),
        ]);

        if (cancelled) return;

        if (ctxRes.status === "fulfilled") {
          setContext(ctxRes.value);
        } else {
          setContext(null);
          setError(
            ctxRes.reason instanceof Error
              ? ctxRes.reason.message
              : "Không tải được đề bài kịch bản."
          );
        }

        const templateNameByCode: Record<string, string> = {};
        if (templateRes.status === "fulfilled") {
          for (const tmpl of templateRes.value) {
            const code = (tmpl.code || tmpl.deliverableCode || "").trim().toUpperCase();
            if (code) templateNameByCode[code] = tmpl.name;
          }
        }

        if (sprintRes.status === "fulfilled") {
          setSprints(mapSprints(sprintRes.value.sprints ?? [], templateNameByCode));
        } else {
          setSprints([]);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setContext(null);
          setSprints([]);
          setError(err instanceof Error ? err.message : "Không tải được đề bài kịch bản.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [versionId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate">
        <Loader2 size={16} className="animate-spin" /> Đang tải đề bài…
      </div>
    );
  }

  if (error || !context) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
        {error || "Không có nội dung đề bài."}
      </div>
    );
  }

  const problems = splitLines(context.businessProblem);
  const objectives = splitLines(context.businessObjectives);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate/15 bg-[#f8fafc] p-4">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-slate">
          <FileText size={13} className="text-navy" />
          <span>{context.scenarioCode || "—"}</span>
          <span>·</span>
          <span>{difficultyLabelVi(context.difficulty)}</span>
          <span>·</span>
          <span>v{context.versionNo}</span>
        </div>
        <h2 className="mt-2 font-display text-lg font-extrabold text-navy">{context.scenarioTitle}</h2>
        {context.businessContext ? (
          <p className="mt-2 text-xs leading-6 text-slate">{context.businessContext}</p>
        ) : null}
        {context.summary ? (
          <p className="mt-2 text-xs leading-6 text-slate/90">{context.summary}</p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-rose-200/70 bg-rose-50/30 p-4">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-rose-700">
            <AlertTriangle size={14} />
            Thách thức hiện tại
          </div>
          {problems.length > 0 ? (
            <ul className="space-y-2 text-xs leading-5 text-slate">
              {problems.map((item, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="font-bold text-rose-500">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate">Chưa có mô tả thách thức.</p>
          )}
        </div>

        <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/30 p-4">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-emerald-700">
            <Target size={14} />
            Mục tiêu giải pháp
          </div>
          {objectives.length > 0 ? (
            <ul className="space-y-2 text-xs leading-5 text-slate">
              {objectives.map((item, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="font-bold text-emerald-600">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate">Chưa có mục tiêu.</p>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate/15 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate">Vai trò BA</p>
          <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-navy">
            {context.baRole || "—"}
          </p>
        </div>
        <div className="rounded-xl border border-slate/15 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate">Nhiệm vụ</p>
          <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-navy">
            {context.assignment || "—"}
          </p>
        </div>
      </div>

      {(context.inScope || context.outOfScope || context.knownConstraints) && (
        <div className="grid gap-4 sm:grid-cols-3">
          {context.inScope ? (
            <div className="rounded-xl border border-slate/15 bg-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate">In scope</p>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-navy">{context.inScope}</p>
            </div>
          ) : null}
          {context.outOfScope ? (
            <div className="rounded-xl border border-slate/15 bg-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate">Out of scope</p>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-navy">{context.outOfScope}</p>
            </div>
          ) : null}
          {context.knownConstraints ? (
            <div className="rounded-xl border border-slate/15 bg-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate">Ràng buộc</p>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-navy">
                {context.knownConstraints}
              </p>
            </div>
          ) : null}
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Layers size={15} className="text-navy" />
          <h3 className="text-sm font-bold text-navy">Lộ trình Sprint</h3>
          <span className="rounded-full bg-slate/10 px-2 py-0.5 text-[10px] font-bold text-slate">
            {sprints.length} sprint
          </span>
        </div>

        {sprints.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate/25 bg-white px-4 py-6 text-center text-xs text-slate">
            Chưa có lộ trình sprint hoặc chưa gắn mã template (DEL-xx) cho kịch bản này.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {sprints.map((s) => (
              <div
                key={s.sprintNo}
                className="space-y-3 rounded-xl border border-slate/15 bg-white p-4 shadow-sm"
              >
                <div className="flex items-center justify-between border-b border-slate/10 pb-2">
                  <span className="rounded-md bg-navy px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                    Sprint {String(s.sprintNo).padStart(2, "0")}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-slate">{s.timebox}</span>
                </div>
                <h4 className="font-display text-sm font-bold text-navy">{s.name}</h4>
                <p className="text-xs leading-relaxed text-slate">{s.focus || "—"}</p>
                <div className="border-t border-slate/10 pt-2">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate">
                    Tài liệu cần nộp (template)
                  </span>
                  {s.deliverables.length === 0 ? (
                    <p className="text-[11px] text-amber-800">Chưa gắn mã template cho sprint này.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {s.deliverables.map((d) => (
                        <span
                          key={d.code}
                          className="rounded-md border border-slate/20 bg-offwhite px-2 py-0.5 text-[11px] font-semibold text-navy"
                          title={d.title}
                        >
                          <span className="font-mono font-bold">{d.code}</span>
                          {d.title.includes("·") ? (
                            <span className="font-normal text-slate">
                              {" "}
                              · {d.title.split("·").slice(1).join("·").trim()}
                            </span>
                          ) : null}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
