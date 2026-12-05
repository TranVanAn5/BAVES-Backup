import { useEffect, useState, type ReactNode } from "react";
import { Edit3, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { Button } from "../../../components/ui/Button";
import {
  catalogService,
  type ApplicationItem,
  type CatalogStatus,
  type IndustryItem,
} from "../../../services/catalogService";
import { classNames } from "../../../utils/format";
import { systemConfirm } from "../../../utils/systemConfirm";
import { toast } from "../../../utils/systemToast";

type IndustryForm = {
  code: string;
  name: string;
  description: string;
  status: CatalogStatus;
  displayOrder: number;
};

type ApplicationForm = IndustryForm & { industryId: number };

const emptyIndustry = (): IndustryForm => ({
  code: "",
  name: "",
  description: "",
  status: "Active",
  displayOrder: 1,
});

function isActiveStatus(status: number | string) {
  return status === "Active" || status === "ACTIVE" || status === 0;
}

function statusLabel(status: number | string) {
  if (isActiveStatus(status)) return "Đang áp dụng";
  if (status === "Archived" || status === 2) return "Lưu trữ";
  return "Tạm ẩn";
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : "Không lưu được. Thử lại sau.";
}

export function AdminDomainsTab({ onChanged }: { onChanged?: () => void }) {
  const [industries, setIndustries] = useState<IndustryItem[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [industryEditor, setIndustryEditor] = useState<{ id: number | null; form: IndustryForm } | null>(null);
  const [applicationEditor, setApplicationEditor] = useState<{ id: number | null; form: ApplicationForm } | null>(
    null
  );

  const load = async () => {
    setLoading(true);
    try {
      const [industryRows, applicationRows] = await Promise.all([
        catalogService.getManageIndustries(),
        catalogService.getManageApplications(),
      ]);
      setIndustries(industryRows || []);
      setApplications(applicationRows || []);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const notifyChanged = async () => {
    await load();
    onChanged?.();
  };

  const saveIndustry = async () => {
    if (!industryEditor) return;
    setSaving(true);
    try {
      const payload = {
        ...industryEditor.form,
        code: industryEditor.form.code.trim(),
        name: industryEditor.form.name.trim(),
        description: industryEditor.form.description.trim() || null,
      };
      if (industryEditor.id == null) await catalogService.createIndustry(payload);
      else await catalogService.updateIndustry(industryEditor.id, payload);
      toast.success(industryEditor.id == null ? "Đã thêm ngành." : "Đã cập nhật ngành.");
      setIndustryEditor(null);
      await notifyChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const removeIndustry = async (industry: IndustryItem) => {
    const ok = await systemConfirm(`Xóa ngành ${industry.name}? Chỉ xóa được khi ngành không còn ứng dụng.`, {
      title: "Xóa ngành",
      confirmLabel: "Xóa",
      tone: "error",
    });
    if (!ok) return;
    try {
      await catalogService.deleteIndustry(industry.id);
      toast.success("Đã xóa ngành.");
      await notifyChanged();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const saveApplication = async () => {
    if (!applicationEditor) return;
    setSaving(true);
    try {
      const payload = {
        ...applicationEditor.form,
        code: applicationEditor.form.code.trim(),
        name: applicationEditor.form.name.trim(),
        description: applicationEditor.form.description.trim() || null,
      };
      if (applicationEditor.id == null) await catalogService.createApplication(payload);
      else await catalogService.updateApplication(applicationEditor.id, payload);
      toast.success(applicationEditor.id == null ? "Đã thêm ứng dụng." : "Đã cập nhật ứng dụng.");
      setApplicationEditor(null);
      await notifyChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const removeApplication = async (app: ApplicationItem) => {
    const ok = await systemConfirm(
      `Xóa ứng dụng ${app.name}? Nếu đang có kịch bản dùng ứng dụng này, hệ thống sẽ không cho xóa.`,
      { title: "Xóa ứng dụng", confirmLabel: "Xóa", tone: "error" }
    );
    if (!ok) return;
    try {
      await catalogService.deleteApplication(app.id);
      toast.success("Đã xóa ứng dụng.");
      await notifyChanged();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate/15 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-sm font-extrabold text-navy">Ngành & ứng dụng mô phỏng</h3>
          <p className="text-xs text-slate">Thêm, sửa hoặc xóa ngành và ứng dụng để mở rộng catalog.</p>
        </div>
        <Button
          size="sm"
          onClick={() => setIndustryEditor({ id: null, form: emptyIndustry() })}
          className="gap-1.5 text-xs"
        >
          <Plus size={14} /> Thêm ngành
        </Button>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate/15 bg-white py-12 text-center text-xs text-slate">
          Đang tải danh mục...
        </div>
      ) : industries.length === 0 ? (
        <div className="rounded-2xl border border-slate/15 bg-white py-12 text-center text-xs text-slate">
          Chưa có ngành nào. Bấm “Thêm ngành” để bắt đầu.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {industries.map((industry) => {
            const apps = applications.filter(
              (app) => app.industry?.id === industry.id || app.industry?.code === industry.code
            );
            const active = isActiveStatus(industry.status);
            return (
              <div key={industry.id} className="space-y-3 rounded-2xl border border-slate/15 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="rounded-md bg-purple-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-purple-800">
                      {industry.code}
                    </span>
                    <h4 className="mt-1.5 font-display text-base font-extrabold text-navy">{industry.name}</h4>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span
                      className={classNames(
                        "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                        active ? "bg-emerald-100 text-emerald-700" : "bg-slate/15 text-slate"
                      )}
                    >
                      {statusLabel(industry.status)}
                    </span>
                    <button
                      type="button"
                      title="Sửa ngành"
                      onClick={() =>
                        setIndustryEditor({
                          id: industry.id,
                          form: {
                            code: industry.code,
                            name: industry.name,
                            description: industry.description || "",
                            status: isActiveStatus(industry.status)
                              ? "Active"
                              : industry.status === "Archived" || industry.status === 2
                                ? "Archived"
                                : "Inactive",
                            displayOrder: industry.displayOrder,
                          },
                        })
                      }
                      className="rounded p-1 text-slate hover:bg-sky-50 hover:text-sky-800"
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      title="Xóa ngành"
                      onClick={() => void removeIndustry(industry)}
                      className="rounded p-1 text-slate hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-slate">{industry.description || "—"}</p>
                <div className="space-y-1.5">
                  {apps.map((app) => (
                    <div
                      key={app.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate/15 bg-offwhite px-2 py-1.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-semibold text-navy">
                          {app.name}{" "}
                          <span className="font-mono font-normal text-slate">({app.code})</span>
                        </p>
                        {!isActiveStatus(app.status) && (
                          <p className="text-[10px] text-slate">{statusLabel(app.status)}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          title="Sửa ứng dụng"
                          onClick={() =>
                            setApplicationEditor({
                              id: app.id,
                              form: {
                                industryId: app.industry?.id || industry.id,
                                code: app.code,
                                name: app.name,
                                description: app.description || "",
                                status: isActiveStatus(app.status)
                                  ? "Active"
                                  : app.status === "Archived" || app.status === 2
                                    ? "Archived"
                                    : "Inactive",
                                displayOrder: app.displayOrder,
                              },
                            })
                          }
                          className="rounded p-1 text-slate hover:bg-sky-50 hover:text-sky-800"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          title="Xóa ứng dụng"
                          onClick={() => void removeApplication(app)}
                          className="rounded p-1 text-slate hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-slate/10 pt-3 text-xs text-slate">
                  <span>
                    <strong>{apps.length}</strong> ứng dụng · Thứ tự {industry.displayOrder}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setApplicationEditor({
                        id: null,
                        form: { ...emptyIndustry(), industryId: industry.id },
                      })
                    }
                    className="inline-flex items-center gap-1 font-bold text-sky-800 hover:text-sky-950"
                  >
                    <Plus size={13} /> Thêm ứng dụng
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {industryEditor && (
        <CatalogModal
          title={industryEditor.id == null ? "Thêm ngành" : "Sửa ngành"}
          saving={saving}
          onClose={() => setIndustryEditor(null)}
          onSave={() => void saveIndustry()}
        >
          <CatalogFields
            form={industryEditor.form}
            onChange={(form) => setIndustryEditor({ ...industryEditor, form })}
          />
        </CatalogModal>
      )}

      {applicationEditor && (
        <CatalogModal
          title={applicationEditor.id == null ? "Thêm ứng dụng" : "Sửa ứng dụng"}
          saving={saving}
          onClose={() => setApplicationEditor(null)}
          onSave={() => void saveApplication()}
        >
          <label className="block text-xs font-bold text-navy">
            Ngành *
            <select
              value={applicationEditor.form.industryId}
              onChange={(e) =>
                setApplicationEditor({
                  ...applicationEditor,
                  form: { ...applicationEditor.form, industryId: Number(e.target.value) },
                })
              }
              className="mt-1 w-full rounded-xl border border-slate/20 px-3 py-2 text-xs font-normal outline-none focus:border-navy/40"
            >
              {industries.map((industry) => (
                <option key={industry.id} value={industry.id}>
                  {industry.name} ({industry.code})
                </option>
              ))}
            </select>
          </label>
          <CatalogFields
            form={applicationEditor.form}
            onChange={(form) =>
              setApplicationEditor({
                ...applicationEditor,
                form: { ...applicationEditor.form, ...form },
              })
            }
          />
        </CatalogModal>
      )}
    </div>
  );
}

function CatalogFields({
  form,
  onChange,
}: {
  form: IndustryForm;
  onChange: (form: IndustryForm) => void;
}) {
  return (
    <>
      <label className="block text-xs font-bold text-navy">
        Mã *
        <input
          value={form.code}
          onChange={(e) => onChange({ ...form, code: e.target.value.toUpperCase() })}
          className="mt-1 w-full rounded-xl border border-slate/20 px-3 py-2 font-mono text-xs font-normal outline-none focus:border-navy/40"
          placeholder="RETAIL"
        />
      </label>
      <label className="block text-xs font-bold text-navy">
        Tên *
        <input
          value={form.name}
          onChange={(e) => onChange({ ...form, name: e.target.value })}
          className="mt-1 w-full rounded-xl border border-slate/20 px-3 py-2 text-xs font-normal outline-none focus:border-navy/40"
          placeholder="Bán lẻ"
        />
      </label>
      <label className="block text-xs font-bold text-navy">
        Mô tả
        <textarea
          value={form.description}
          onChange={(e) => onChange({ ...form, description: e.target.value })}
          rows={3}
          className="mt-1 w-full rounded-xl border border-slate/20 px-3 py-2 text-xs font-normal outline-none focus:border-navy/40"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-bold text-navy">
          Trạng thái
          <select
            value={form.status}
            onChange={(e) => onChange({ ...form, status: e.target.value as CatalogStatus })}
            className="mt-1 w-full rounded-xl border border-slate/20 px-3 py-2 text-xs font-normal outline-none focus:border-navy/40"
          >
            <option value="Active">Đang áp dụng</option>
            <option value="Inactive">Tạm ẩn</option>
            <option value="Archived">Lưu trữ</option>
          </select>
        </label>
        <label className="block text-xs font-bold text-navy">
          Thứ tự
          <input
            type="number"
            min={0}
            value={form.displayOrder}
            onChange={(e) => onChange({ ...form, displayOrder: Number(e.target.value) || 0 })}
            className="mt-1 w-full rounded-xl border border-slate/20 px-3 py-2 text-xs font-normal outline-none focus:border-navy/40"
          />
        </label>
      </div>
    </>
  );
}

function CatalogModal({
  title,
  saving,
  onClose,
  onSave,
  children,
}: {
  title: string;
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate/15 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate/15 pb-3">
          <h3 className="font-display text-sm font-extrabold text-navy">{title}</h3>
          <button type="button" onClick={onClose} className="text-slate hover:text-navy">
            <X size={16} />
          </button>
        </div>
        <div className="mt-4 space-y-3">{children}</div>
        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate/15 pt-4">
          <Button variant="secondary" size="sm" type="button" onClick={onClose}>
            Hủy
          </Button>
          <Button size="sm" type="button" disabled={saving} onClick={onSave} className="gap-1.5">
            {saving ? <RefreshCw size={13} className="animate-spin" /> : null}
            Lưu
          </Button>
        </div>
      </div>
    </div>
  );
}
