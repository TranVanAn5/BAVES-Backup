import { useEffect, useState } from "react";
import { Edit3, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import {
  assessmentService,
  BABOK_TASK_PAGE_SIZE,
  type BabokTaskDto,
  type UpsertBabokTaskPayload,
} from "../../../services/assessmentService";
import { systemConfirm } from "../../../utils/systemConfirm";
import { toast } from "../../../utils/systemToast";

const KNOWLEDGE_AREAS = [
  { code: "BAPM", name: "Business Analysis Planning and Monitoring" },
  { code: "EC", name: "Elicitation and Collaboration" },
  { code: "RLCM", name: "Requirements Life Cycle Management" },
  { code: "SA", name: "Strategy Analysis" },
  { code: "RADD", name: "Requirements Analysis and Design Definition" },
  { code: "SE", name: "Solution Evaluation" },
] as const;

type TaskForm = {
  knowledgeAreaCode: string;
  knowledgeAreaName: string;
  code: string;
  name: string;
  purpose: string;
  description: string;
  babokVersion: string;
  displayOrder: number;
};

const emptyForm = (): TaskForm => ({
  knowledgeAreaCode: "BAPM",
  knowledgeAreaName: KNOWLEDGE_AREAS[0].name,
  code: "",
  name: "",
  purpose: "",
  description: "",
  babokVersion: "v3",
  displayOrder: 0,
});

function errorText(err: unknown) {
  return err instanceof Error ? err.message : "Không lưu được. Thử lại sau.";
}

function toPayload(form: TaskForm): UpsertBabokTaskPayload {
  return {
    knowledgeAreaCode: form.knowledgeAreaCode.trim(),
    knowledgeAreaName: form.knowledgeAreaName.trim(),
    code: form.code.trim(),
    name: form.name.trim(),
    purpose: form.purpose.trim() || null,
    description: form.description.trim() || null,
    babokVersion: form.babokVersion.trim() || "v3",
    displayOrder: Number(form.displayOrder) || 0,
  };
}

export function AdminBabokTab({ onChanged }: { onChanged?: () => void }) {
  const [items, setItems] = useState<BabokTaskDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editor, setEditor] = useState<{ id: number | null; form: TaskForm } | null>(null);

  const load = async (nextPage = page) => {
    setLoading(true);
    try {
      const result = await assessmentService.listBabokTasks({
        search,
        knowledgeArea: area || undefined,
        page: nextPage,
        pageSize: BABOK_TASK_PAGE_SIZE,
      });
      setItems(result.items || []);
      setTotal(result.total);
      setTotalPages(Math.max(1, result.totalPages));
      setPage(result.page || nextPage);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(page);
  }, [search, area, page]);

  const openCreate = () => setEditor({ id: null, form: emptyForm() });

  const openEdit = (task: BabokTaskDto) =>
    setEditor({
      id: task.id,
      form: {
        knowledgeAreaCode: task.knowledgeAreaCode,
        knowledgeAreaName: task.knowledgeAreaName,
        code: task.code,
        name: task.name,
        purpose: task.purpose || "",
        description: task.description || "",
        babokVersion: task.babokVersion || "v3",
        displayOrder: task.displayOrder,
      },
    });

  const save = async () => {
    if (!editor) return;
    const payload = toPayload(editor.form);
    if (!payload.code || !payload.name || !payload.knowledgeAreaCode || !payload.knowledgeAreaName) {
      toast.error("Cần đủ vùng tri thức, mã tác vụ và tên tác vụ.");
      return;
    }
    setSaving(true);
    try {
      if (editor.id == null) {
        await assessmentService.createBabokTask(payload);
        toast.success("Đã thêm tác vụ BABOK.");
      } else {
        await assessmentService.updateBabokTask(editor.id, payload);
        toast.success("Đã cập nhật tác vụ BABOK.");
      }
      setEditor(null);
      await load(page);
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (task: BabokTaskDto) => {
    const ok = await systemConfirm(
      `Xóa tác vụ ${task.code}? Chỉ xóa được khi chưa có tiêu chí rubric nào gắn tác vụ này.`,
      { confirmLabel: "Xóa", tone: "error" }
    );
    if (!ok) return;
    try {
      await assessmentService.deleteBabokTask(task.id);
      toast.success(`Đã xóa ${task.code}.`);
      const nextPage = items.length === 1 && page > 1 ? page - 1 : page;
      if (nextPage !== page) setPage(nextPage);
      else await load(page);
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const from = total === 0 ? 0 : (page - 1) * BABOK_TASK_PAGE_SIZE + 1;
  const to = Math.min(page * BABOK_TASK_PAGE_SIZE, total);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate/15 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="font-display text-sm font-extrabold text-navy">
            Danh mục Vùng Tri thức & Tác vụ BABOK® v3
          </h3>
          <p className="mt-0.5 text-xs text-slate">
            {total} tác vụ · {BABOK_TASK_PAGE_SIZE}/trang. Tác vụ đang gắn rubric thì không xóa được.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load(page)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate/20 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy hover:border-navy/40"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Làm mới
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1 rounded-lg bg-navy px-3 py-1.5 text-[11px] font-bold text-white hover:bg-navy-deep"
          >
            <Plus size={13} /> Thêm tác vụ
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Tìm mã, tên hoặc mô tả tác vụ..."
          className="w-full rounded-xl border border-slate/20 bg-white px-3 py-2 text-xs text-navy outline-none focus:border-navy/40"
        />
        <select
          value={area}
          onChange={(e) => {
            setArea(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate/20 bg-white px-3 py-2 text-xs font-semibold text-navy sm:w-72"
        >
          <option value="">Tất cả vùng tri thức</option>
          {KNOWLEDGE_AREAS.map((item) => (
            <option key={item.code} value={item.code}>
              {item.code} · {item.name}
            </option>
          ))}
        </select>
      </div>

      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate/15 bg-white py-16 text-xs text-slate">
          <Loader2 size={16} className="animate-spin" /> Đang tải tác vụ...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate/25 bg-white py-12 text-center text-xs text-slate">
          Không có tác vụ khớp bộ lọc.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((task) => (
            <article
              key={task.id}
              className="space-y-2.5 rounded-2xl border border-slate/15 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-navy px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    {task.code}
                  </span>
                  <span className="rounded border border-purple-200 bg-purple-50 px-2 py-0.5 text-xs font-bold text-purple-700">
                    {task.knowledgeAreaCode} · BABOK® {task.babokVersion}
                  </span>
                </div>
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    title="Sửa tác vụ"
                    onClick={() => openEdit(task)}
                    className="rounded p-1 text-slate hover:bg-sky-50 hover:text-sky-800"
                  >
                    <Edit3 size={14} />
                  </button>
                  <button
                    type="button"
                    title="Xóa tác vụ"
                    onClick={() => void remove(task)}
                    className="rounded p-1 text-slate hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <h4 className="font-display text-sm font-extrabold text-navy">{task.name}</h4>
              <p className="text-xs text-slate">{task.knowledgeAreaName}</p>
              {task.description && (
                <p className="border-t border-slate/10 pt-2 text-xs text-slate/80">{task.description}</p>
              )}
              <p className="text-[10px] font-semibold text-slate">Thứ tự {task.displayOrder}</p>
            </article>
          ))}
        </div>
      )}

      {total > 0 && (
        <div className="flex flex-col gap-2 rounded-2xl border border-slate/15 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] font-medium text-slate">
            Hiển thị <span className="font-bold text-navy">{from}–{to}</span> / {total} tác vụ
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="cursor-pointer rounded-lg border border-slate/20 bg-white px-2.5 py-1 text-[11px] font-bold text-navy disabled:cursor-not-allowed disabled:opacity-40"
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
              className="cursor-pointer rounded-lg border border-slate/20 bg-white px-2.5 py-1 text-[11px] font-bold text-navy disabled:cursor-not-allowed disabled:opacity-40"
            >
              Sau
            </button>
          </div>
        </div>
      )}

      {editor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-navy">
                {editor.id == null ? "Thêm tác vụ BABOK" : "Sửa tác vụ BABOK"}
              </h3>
              <button type="button" onClick={() => setEditor(null)} className="rounded p-1 text-slate hover:bg-slate/10">
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <label className="block text-[11px] font-bold text-slate">
                Vùng tri thức
                <select
                  value={editor.form.knowledgeAreaCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    const known = KNOWLEDGE_AREAS.find((item) => item.code === code);
                    setEditor({
                      ...editor,
                      form: {
                        ...editor.form,
                        knowledgeAreaCode: code,
                        knowledgeAreaName: known?.name || editor.form.knowledgeAreaName,
                      },
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate/20 px-3 py-2 text-xs text-navy"
                >
                  {KNOWLEDGE_AREAS.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} · {item.name}
                    </option>
                  ))}
                  {!KNOWLEDGE_AREAS.some((item) => item.code === editor.form.knowledgeAreaCode) && (
                    <option value={editor.form.knowledgeAreaCode}>{editor.form.knowledgeAreaCode}</option>
                  )}
                </select>
              </label>
              <label className="block text-[11px] font-bold text-slate">
                Mã tác vụ
                <input
                  value={editor.form.code}
                  onChange={(e) => setEditor({ ...editor, form: { ...editor.form, code: e.target.value } })}
                  className="mt-1 w-full rounded-lg border border-slate/20 px-3 py-2 font-mono text-xs text-navy"
                  placeholder="VD: BAPM-3.3"
                />
              </label>
              <label className="block text-[11px] font-bold text-slate">
                Tên tác vụ
                <input
                  value={editor.form.name}
                  onChange={(e) => setEditor({ ...editor, form: { ...editor.form, name: e.target.value } })}
                  className="mt-1 w-full rounded-lg border border-slate/20 px-3 py-2 text-xs text-navy"
                />
              </label>
              <label className="block text-[11px] font-bold text-slate">
                Mục đích
                <textarea
                  rows={2}
                  value={editor.form.purpose}
                  onChange={(e) => setEditor({ ...editor, form: { ...editor.form, purpose: e.target.value } })}
                  className="mt-1 w-full rounded-lg border border-slate/20 px-3 py-2 text-xs text-navy"
                />
              </label>
              <label className="block text-[11px] font-bold text-slate">
                Mô tả
                <textarea
                  rows={3}
                  value={editor.form.description}
                  onChange={(e) => setEditor({ ...editor, form: { ...editor.form, description: e.target.value } })}
                  className="mt-1 w-full rounded-lg border border-slate/20 px-3 py-2 text-xs text-navy"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-[11px] font-bold text-slate">
                  Phiên bản
                  <input
                    value={editor.form.babokVersion}
                    onChange={(e) =>
                      setEditor({ ...editor, form: { ...editor.form, babokVersion: e.target.value } })
                    }
                    className="mt-1 w-full rounded-lg border border-slate/20 px-3 py-2 text-xs text-navy"
                  />
                </label>
                <label className="block text-[11px] font-bold text-slate">
                  Thứ tự
                  <input
                    type="number"
                    min={0}
                    value={editor.form.displayOrder}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        form: { ...editor.form, displayOrder: Number(e.target.value) || 0 },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate/20 px-3 py-2 text-xs text-navy"
                  />
                </label>
              </div>
              <p className="text-[10px] text-slate">Thứ tự 0 khi thêm mới sẽ được xếp sau tác vụ cuối.</p>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="rounded-lg border border-slate/20 px-3 py-1.5 text-xs font-bold text-slate"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void save()}
                className="rounded-lg bg-navy px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
