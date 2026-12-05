import { useEffect, useMemo, useState } from "react";
import { FileText, Loader2, Plus, X } from "lucide-react";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import {
  artifactService,
  type ArtifactTemplateDto,
} from "../../../services/artifactService";
import type { SprintPlan } from "./sprintAssignment";

function isPublished(t: ArtifactTemplateDto) {
  return t.status === "Published" || t.status === 1 || String(t.status).toLowerCase() === "published";
}

function templateCode(t: ArtifactTemplateDto) {
  return (t.code || String(t.id)).toUpperCase();
}

type CatalogCache = {
  loading: boolean;
  error: string | null;
  items: ArtifactTemplateDto[];
};

let sharedCatalog: CatalogCache = { loading: false, error: null, items: [] };
let sharedCatalogPromise: Promise<ArtifactTemplateDto[]> | null = null;
const catalogListeners = new Set<() => void>();

function notifyCatalogListeners() {
  catalogListeners.forEach((listener) => listener());
}

export async function reloadTemplateCatalog(): Promise<ArtifactTemplateDto[]> {
  return loadSharedCatalog(true);
}

async function loadSharedCatalog(force = false): Promise<ArtifactTemplateDto[]> {
  if (!force && sharedCatalog.items.length > 0) return sharedCatalog.items;
  if (!force && sharedCatalogPromise) return sharedCatalogPromise;

  sharedCatalog = { ...sharedCatalog, loading: true, error: null };
  notifyCatalogListeners();

  sharedCatalogPromise = artifactService
    .getTemplates()
    .then((data) => {
      sharedCatalog = { loading: false, error: null, items: data || [] };
      notifyCatalogListeners();
      return sharedCatalog.items;
    })
    .catch((err) => {
      sharedCatalog = {
        loading: false,
        error: err instanceof Error ? err.message : "Không tải được catalog mẫu.",
        items: [],
      };
      notifyCatalogListeners();
      return [];
    })
    .finally(() => {
      sharedCatalogPromise = null;
    });

  return sharedCatalogPromise;
}

function useTemplateCatalog() {
  const [snapshot, setSnapshot] = useState<CatalogCache>(sharedCatalog);

  useEffect(() => {
    const sync = () => setSnapshot({ ...sharedCatalog });
    catalogListeners.add(sync);
    void loadSharedCatalog();
    return () => {
      catalogListeners.delete(sync);
    };
  }, []);

  const published = useMemo(() => snapshot.items.filter(isPublished), [snapshot.items]);
  const byCode = useMemo(() => {
    const map = new Map<string, ArtifactTemplateDto>();
    for (const t of snapshot.items) {
      if (t.code) map.set(t.code.toUpperCase(), t);
      map.set(String(t.id), t);
    }
    return map;
  }, [snapshot.items]);

  return {
    loading: snapshot.loading,
    error: snapshot.error,
    published,
    resolve: (code: string) => byCode.get(code.toUpperCase()) || byCode.get(code),
    reload: () => loadSharedCatalog(true),
  };
}

export function SprintTemplateAttach({
  sprint,
  onChange,
  readOnly = false,
  compact = false,
  onCreateNew,
}: {
  sprint: SprintPlan;
  onChange: (next: SprintPlan) => void;
  readOnly?: boolean;
  /** Compact layout for Blueprint sprint cards. */
  compact?: boolean;
  /** Optional: open create-template flow then attach to this sprint. */
  onCreateNew?: () => void;
}) {
  const { loading, error, published, resolve } = useTemplateCatalog();
  const [pickerOpen, setPickerOpen] = useState(false);

  const available = published.filter((t) => !sprint.templateCodes.includes(templateCode(t)));

  const addTemplate = (template: ArtifactTemplateDto) => {
    const code = templateCode(template);
    if (sprint.templateCodes.includes(code)) return;
    onChange({ ...sprint, templateCodes: [...sprint.templateCodes, code] });
    setPickerOpen(false);
  };

  const removeTemplate = (code: string) => {
    onChange({
      ...sprint,
      templateCodes: sprint.templateCodes.filter((c) => c !== code),
    });
  };

  return (
    <div className={compact ? "mt-2 space-y-2" : "mt-3 space-y-2"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`${compact ? "text-[11px]" : "text-xs"} font-semibold text-slate`}>
          Template gắn sprint
          {sprint.templateCodes.length > 0 && (
            <span className="ml-1 font-mono font-bold text-[#2f638c]">
              ({sprint.templateCodes.length})
            </span>
          )}
        </p>
        {!readOnly && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={loading || available.length === 0}
            onClick={() => setPickerOpen((open) => !open)}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            <Plus size={12} /> {pickerOpen ? "Đóng" : "Thêm mẫu"}
          </Button>
        )}
      </div>

      {loading && sprint.templateCodes.length === 0 ? (
        <p className="inline-flex items-center gap-1.5 text-[11px] text-slate">
          <Loader2 size={12} className="animate-spin" /> Đang tải catalog mẫu...
        </p>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
          {error}
        </p>
      ) : null}

      {sprint.templateCodes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#d9e4ec] bg-white/70 px-2.5 py-2 text-[11px] text-slate">
          Chưa gắn mẫu — có thể chỉ phỏng vấn / phân tích, không bắt buộc nộp artifact.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {sprint.templateCodes.map((code) => {
            const tpl = resolve(code);
            return (
              <span
                key={code}
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#d9e4ec] bg-white px-2 py-1"
                title={tpl?.name || code}
              >
                <span className="font-mono text-[10px] font-bold text-[#2f638c]">{code}</span>
                <span className="truncate text-[11px] font-semibold text-navy">
                  {tpl?.name || code}
                </span>
                {tpl ? <Badge tone="green">{String(tpl.artifactType)}</Badge> : null}
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => removeTemplate(code)}
                    className="rounded p-0.5 text-slate hover:bg-rose-50 hover:text-rose-700"
                    title={`Gỡ ${code}`}
                  >
                    <X size={12} />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      {pickerOpen && !readOnly && (
        <div className="rounded-xl border border-[#2f638c]/30 bg-[#eaf1f7] p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-navy">Chọn mẫu published</p>
            <button type="button" onClick={() => setPickerOpen(false)} className="text-slate">
              <X size={14} />
            </button>
          </div>
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {available.map((t) => {
              const code = templateCode(t);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => addTemplate(t)}
                  className="flex w-full items-start gap-2 rounded-lg border border-transparent bg-white px-2 py-1.5 text-left hover:border-[#2f638c]/40"
                >
                  <FileText size={13} className="mt-0.5 shrink-0 text-[#2f638c]" />
                  <span className="min-w-0">
                    <span className="font-mono text-[10px] font-bold text-[#2f638c]">{code}</span>
                    <span className="mt-0.5 block truncate text-[11px] font-semibold text-navy">
                      {t.name}
                    </span>
                  </span>
                </button>
              );
            })}
            {available.length === 0 && (
              <p className="px-1 py-2 text-[11px] text-slate">
                {published.length === 0
                  ? "Chưa có mẫu published trong catalog."
                  : "Tất cả mẫu published đã được gắn sprint này."}
              </p>
            )}
          </div>
          {onCreateNew && (
            <Button
              type="button"
              size="sm"
              className="mt-2 h-7 gap-1 px-2 text-[11px]"
              onClick={() => {
                setPickerOpen(false);
                onCreateNew();
              }}
            >
              <Plus size={12} /> Tạo mẫu mới rồi gắn Sprint {sprint.sprintNo}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
