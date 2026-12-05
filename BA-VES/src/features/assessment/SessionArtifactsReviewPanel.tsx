import { useEffect, useMemo, useState } from "react";
import { Download, FileStack, Loader2, Printer } from "lucide-react";
import { toast } from "../../utils/systemToast";
import { Button } from "../../components/ui/Button";
import { classNames } from "../../utils/format";
import {
  artifactService,
  resolveDocImageUrl,
  type ArtifactDto,
  type ArtifactTemplateDto,
} from "../../services/artifactService";

type ReviewArtifact = {
  id: number;
  title: string;
  code: string;
  artifactType: string;
  versionNo: number;
  htmlContent: string | null;
  plainTextContent: string | null;
};

function absolutizeDocImageUrls(html: string): string {
  return html.replace(
    /(src=["'])(\/?uploads\/[^"']+)(["'])/gi,
    (_full, pre: string, path: string, post: string) =>
      `${pre}${resolveDocImageUrl(path.startsWith("/") ? path : `/${path}`)}${post}`
  );
}

function extractHtmlFromStructured(structuredJson?: string | null): string | null {
  if (!structuredJson?.trim()) return null;
  try {
    const parsed = JSON.parse(structuredJson) as Record<string, unknown>;
    if (typeof parsed.html === "string" && parsed.html.trim()) return parsed.html;
    if (typeof parsed.json === "string" && parsed.json.trim()) {
      const inner = JSON.parse(parsed.json) as Record<string, unknown>;
      if (typeof inner.html === "string" && inner.html.trim()) return inner.html;
    }
  } catch {
    // ignore
  }
  return null;
}

function suggestedFileName(item: ReviewArtifact): string {
  const code = item.code.replace(/[^\w.-]+/g, "_");
  const title = item.title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 48);
  return `${code}_${title || "artifact"}_v${item.versionNo}`;
}

function buildPrintDocument(item: ReviewArtifact, fileName: string): string {
  const body = item.htmlContent?.trim()
    ? item.htmlContent
    : `<pre style="white-space:pre-wrap;font-family:inherit">${(item.plainTextContent || "Không có nội dung.").replace(/</g, "&lt;")}</pre>`;
  const safeTitle = fileName
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${safeTitle}</title>
<style>
  body{font-family:Georgia,'Times New Roman',serif;max-width:800px;margin:24px auto;padding:0 16px;line-height:1.6;color:#132d49}
  h1,h2,h3{color:#132d49} table{border-collapse:collapse;width:100%} td,th{border:1px solid #d9e4ec;padding:6px 8px}
  @media print{body{margin:12mm} a{color:inherit;text-decoration:none}}
</style></head><body>${body}</body></html>`;
}

function downloadHtml(item: ReviewArtifact) {
  const fileName = suggestedFileName(item);
  const blob = new Blob([buildPrintDocument(item, fileName)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

function printItem(item: ReviewArtifact) {
  const fileName = suggestedFileName(item);
  const win = window.open("", "_blank", "width=920,height=720");
  if (!win) {
    toast.alert("Trình duyệt đã chặn popup in. Cho phép popup rồi bấm lại In / PDF.");
    return;
  }
  win.document.open();
  win.document.write(buildPrintDocument(item, fileName));
  win.document.close();
  win.document.title = fileName;
  window.setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      // ignore
    }
  }, 350);
}

async function loadReviewArtifacts(sessionId: number): Promise<ReviewArtifact[]> {
  const [arts, templates] = await Promise.all([
    artifactService.getSessionArtifacts(sessionId),
    artifactService.getTemplates().catch(() => [] as ArtifactTemplateDto[]),
  ]);
  const templateById = new Map(templates.map((t) => [t.id, t]));

  const mapped = await Promise.all(
    (arts || []).map(async (art: ArtifactDto) => {
      const tmpl = templateById.get(art.artifactTemplateId);
      const code = (
        tmpl?.deliverableCode ||
        tmpl?.code ||
        art.templateCode ||
        `A-${art.id}`
      ).toUpperCase();
      let versionNo = art.currentVersionNo || 1;
      let html: string | null = extractHtmlFromStructured(art.draftStructuredContentJson);
      let plain = art.draftPlainTextContent;

      try {
        const versions = await artifactService.getVersions(art.id);
        const latest = versions[0];
        if (latest) {
          versionNo = latest.versionNo ?? latest.versionNumber ?? versionNo;
          html = extractHtmlFromStructured(latest.structuredContentJson) || html;
          plain = latest.plainTextContent || plain;
        }
      } catch {
        // keep draft
      }

      return {
        id: art.id,
        title: art.title || tmpl?.name || code,
        code,
        artifactType: String(tmpl?.artifactType ?? tmpl?.code ?? "DOC"),
        versionNo,
        htmlContent: html ? absolutizeDocImageUrls(html) : null,
        plainTextContent: plain,
      } satisfies ReviewArtifact;
    })
  );

  return mapped.sort((a, b) => {
    const aMatch = a.code.match(/DEL-(\d+)/i);
    const bMatch = b.code.match(/DEL-(\d+)/i);
    const aNum = aMatch ? Number(aMatch[1]) : 500;
    const bNum = bMatch ? Number(bMatch[1]) : 500;
    if (aNum !== bNum) return aNum - bNum;
    return a.title.localeCompare(b.title, "vi");
  });
}

/** Panel xem artifacts kiểu Expert — dùng trong trang simulation-review. */
export function SessionArtifactsReviewPanel({ sessionId }: { sessionId: number | null }) {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ReviewArtifact[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!sessionId) {
        setItems([]);
        setLoading(false);
        setError("Chưa chọn phiên để xem hồ sơ.");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const list = await loadReviewArtifacts(sessionId);
        if (cancelled) return;
        setItems(list);
        setSelectedId(list[0]?.id ?? null);
      } catch (err: unknown) {
        if (cancelled) return;
        setItems([]);
        setError(err instanceof Error ? err.message : "Không tải được artifacts của phiên.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate">
        <Loader2 size={16} className="animate-spin" /> Đang tải artifacts…
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
        {error}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate/25 bg-mist/20 px-4 py-12 text-center">
        <FileStack className="mx-auto text-slate/45" size={32} />
        <p className="mt-3 text-sm font-semibold text-navy">Phiên này chưa có artifact</p>
        <p className="mt-1 text-xs text-slate">Không có deliverable nào được lưu trong phiên đã chọn.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#d9e4ec] bg-[#f8fafc] p-3">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#667d93]">
          Chọn deliverable để xem ({items.length})
        </p>
        <div className="flex flex-wrap gap-2">
          {items.map((item) => {
            const active = selected?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={classNames(
                  "rounded-lg border px-3 py-2 text-left transition",
                  active
                    ? "border-[#2f638c] bg-[#2f638c] text-white shadow-sm"
                    : "border-[#d9e4ec] bg-white text-[#132d49] hover:border-[#9bb4c9]"
                )}
              >
                <div
                  className={classNames(
                    "font-mono text-[11px] font-bold",
                    active ? "text-white" : "text-[#2f638c]"
                  )}
                >
                  {item.code}
                </div>
                <div
                  className={classNames(
                    "mt-0.5 max-w-[180px] truncate text-[11px]",
                    active ? "text-white/90" : "text-[#526b83]"
                  )}
                >
                  {item.title}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {selected ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f0f4f8] px-3 py-2.5">
            <div>
              <p className="font-bold text-[#132d49]">
                {selected.code} · {selected.title}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => downloadHtml(selected)}>
                <Download size={14} />
                <span className="ml-1.5">Tải HTML</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => printItem(selected)}>
                <Printer size={14} />
                <span className="ml-1.5">In / PDF</span>
              </Button>
            </div>
          </div>
          {selected.htmlContent ? (
            <div
              className="artifact-preview prose prose-sm max-w-none rounded-xl border border-[#d9e4ec] bg-white p-5 leading-relaxed text-[#334e68] [&_h1]:mb-3 [&_h1]:text-lg [&_h1]:font-bold [&_h1]:text-[#132d49] [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-[#132d49] [&_p]:mb-2 [&_table]:w-full [&_td]:border [&_td]:border-[#e2e9ef] [&_td]:p-2 [&_th]:border [&_th]:border-[#e2e9ef] [&_th]:bg-[#f8fafc] [&_th]:p-2"
              dangerouslySetInnerHTML={{ __html: selected.htmlContent }}
            />
          ) : (
            <pre className="whitespace-pre-wrap rounded-xl border border-[#d9e4ec] p-4 font-sans leading-relaxed text-[#334e68]">
              {selected.plainTextContent || "Không có nội dung văn bản."}
            </pre>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate">Chọn một deliverable ở trên để xem nội dung.</p>
      )}
    </div>
  );
}
