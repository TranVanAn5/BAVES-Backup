import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  Boxes,
  BriefcaseBusiness,
  Building2,
  Clock3,
  Factory,
  FolderKanban,
  Landmark,
  Loader2,
} from "lucide-react";
import { Badge as AstryxBadge } from "@astryxdesign/core/Badge";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { PageHeader } from "../../components/common/PageHeader";
import { Card } from "../../components/ui/Card";
import { catalogService, type IndustryItem, type ApplicationItem } from "../../services/catalogService";
import { useApp } from "../../contexts/AppContext";
import { ScenarioLibraryPage } from "../scenarios/ScenarioLibraryPage";
import type { RouteKey } from "../../types/models";

const industryIcons: Record<string, typeof Building2> = {
  RETAIL: BriefcaseBusiness,
  SUPPLY_CHAIN: Boxes,
  SCM: Boxes,
  FINANCE: Landmark,
  MANUFACTURING: Factory,
  DEFAULT: FolderKanban,
};

export function ApplicationsPage({
  navigate,
}: {
  navigate: (route: RouteKey) => void;
  initialTab?: "apps" | "scenarios";
}) {
  const { setSelectedDomainId, catalogBrowse, setCatalogBrowse } = useApp();
  const [industries, setIndustries] = useState<IndustryItem[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const view = catalogBrowse.view;
  const selectedIndustry = useMemo(
    () => industries.find((i) => i.id === catalogBrowse.industryId) ?? null,
    [industries, catalogBrowse.industryId]
  );
  const selectedApplication = useMemo(
    () => applications.find((a) => a.id === catalogBrowse.applicationId) ?? null,
    [applications, catalogBrowse.applicationId]
  );

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const [indList, appList] = await Promise.allSettled([
          catalogService.getIndustries(),
          catalogService.getApplications(),
        ]);
        if (indList.status === "fulfilled") setIndustries(indList.value || []);
        if (appList.status === "fulfilled") setApplications(appList.value || []);

        const failures = [indList, appList].filter((r) => r.status === "rejected") as PromiseRejectedResult[];
        if (failures.length === 2) {
          const msg = failures[0]?.reason?.message || "Không tải được danh mục từ máy chủ.";
          setLoadError(msg);
        } else if (indList.status === "rejected") {
          setLoadError(indList.reason?.message || "Không tải được danh sách ngành.");
        }
      } catch (err) {
        console.warn("Lỗi tải danh mục ngành từ máy chủ:", err);
        setLoadError(err instanceof Error ? err.message : "Không tải được danh mục từ máy chủ.");
      } finally {
        setIsLoading(false);
      }
    }
    void loadData();
  }, []);

  // Nếu state còn trỏ scenarios nhưng thiếu application → hạ về tầng hợp lệ.
  useEffect(() => {
    if (isLoading) return;
    if (view === "scenarios" && catalogBrowse.applicationId == null) {
      setCatalogBrowse((prev) => ({
        ...prev,
        view: prev.industryId != null ? "applications" : "industries",
        applicationId: null,
      }));
      return;
    }
    if (view === "applications" && catalogBrowse.industryId == null) {
      setCatalogBrowse({ view: "industries", industryId: null, applicationId: null });
    }
  }, [isLoading, view, catalogBrowse.applicationId, catalogBrowse.industryId, setCatalogBrowse]);

  const appsOfIndustry = useMemo(() => {
    if (!selectedIndustry) return [];
    return applications.filter(
      (app) =>
        app.industry?.id === selectedIndustry.id ||
        (app as { industryId?: number }).industryId === selectedIndustry.id
    );
  }, [applications, selectedIndustry]);

  const appCountByIndustry = useMemo(() => {
    const map = new Map<number, number>();
    for (const app of applications) {
      const industryId = app.industry?.id ?? (app as { industryId?: number }).industryId;
      if (industryId == null) continue;
      map.set(industryId, (map.get(industryId) || 0) + 1);
    }
    return map;
  }, [applications]);

  const openIndustry = (industry: IndustryItem) => {
    setSelectedDomainId(String(industry.id));
    setCatalogBrowse({
      view: "applications",
      industryId: industry.id,
      applicationId: null,
    });
  };

  const openApplication = (app: ApplicationItem) => {
    setCatalogBrowse({
      view: "scenarios",
      industryId: catalogBrowse.industryId ?? app.industry?.id ?? null,
      applicationId: app.id,
    });
  };

  const backFromApplications = () => {
    setSelectedDomainId("all");
    setCatalogBrowse({ view: "industries", industryId: null, applicationId: null });
  };

  const backFromScenarios = () => {
    setCatalogBrowse((prev) => ({
      ...prev,
      view: "applications",
      applicationId: null,
    }));
  };

  const title =
    view === "industries"
      ? "Ngành"
      : view === "applications"
        ? selectedIndustry?.name || "Ứng dụng"
        : selectedApplication?.name || "Kịch bản";

  const subtitle =
    view === "industries"
      ? "Chọn ngành để xem các ứng dụng thuộc ngành đó."
      : view === "applications"
        ? "Chọn ứng dụng để xem kịch bản của ứng dụng đó."
        : "Các kịch bản thuộc ứng dụng đã chọn.";

  const eyebrow =
    view === "industries"
      ? "Hệ thống ngành"
      : view === "applications"
        ? `Ngành · ${selectedIndustry?.code || ""}`
        : `Ứng dụng · ${selectedApplication?.code || ""}`;

  return (
    <div className="space-y-4 font-sans pb-6">
      <div>
        <button
          type="button"
          onClick={() => {
            if (view === "scenarios") backFromScenarios();
            else if (view === "applications") backFromApplications();
            else navigate("dashboard");
          }}
          className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate transition hover:text-navy cursor-pointer"
        >
          <ArrowLeft size={13} />
          {view === "industries"
            ? "Quay lại Tổng quan"
            : view === "applications"
              ? "Quay lại Ngành"
              : "Quay lại Ứng dụng"}
        </button>
        <PageHeader eyebrow={eyebrow} title={title} description={subtitle} />
      </div>

      {isLoading ? (
        <div className="grid min-h-56 place-items-center rounded-2xl border border-slate/15 bg-white/90 p-8 shadow-2xs">
          <div className="flex flex-col items-center gap-2 text-slate text-xs font-semibold">
            <Loader2 className="animate-spin text-navy" size={24} />
            Đang tải danh mục...
          </div>
        </div>
      ) : loadError ? (
        <Card className="rounded-2xl p-6">
          <EmptyState
            icon={<Building2 size={28} />}
            title="Không tải được danh mục"
            description={loadError}
          />
          <div className="mt-4 flex justify-center">
            <AstryxButton
              label="Thử lại"
              variant="secondary"
              size="sm"
              onClick={() => window.location.reload()}
            />
          </div>
        </Card>
      ) : view === "industries" ? (
        industries.length === 0 ? (
          <Card className="rounded-2xl p-4">
            <EmptyState
              icon={<Building2 size={28} />}
              title="Chưa có ngành trong hệ thống"
              description="Danh mục ngành sẽ xuất hiện khi quản trị viên cấu hình lĩnh vực đào tạo."
            />
          </Card>
        ) : (
          <div className="grid gap-4 grid-cols-1 md:grid-cols-3">
            {industries.map((industry, index) => {
              const Icon = industryIcons[industry.code?.toUpperCase() || "DEFAULT"] || industryIcons.DEFAULT;
              const isAvailable = industry.status === "Active" || industry.status === 0;
              const appCount = appCountByIndustry.get(industry.id) || 0;

              return (
                <Card
                  key={industry.id}
                  className="reveal-up group relative flex min-h-[250px] flex-col justify-between overflow-hidden rounded-2xl border border-slate/15 bg-white p-5"
                  style={{ animationDelay: `${index * 45}ms` } as CSSProperties}
                >
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-navy text-brass shadow-sm transition-transform duration-300 group-hover:scale-105">
                        <Icon size={20} />
                      </span>
                      <AstryxBadge
                        variant={isAvailable ? "success" : "neutral"}
                        label={isAvailable ? "Khả dụng" : "Đang phát triển"}
                      />
                    </div>
                    <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-slate/75">
                      Industry · {industry.code}
                    </p>
                    <h2 className="mt-0.5 font-display text-base font-bold text-navy group-hover:text-brass transition-colors">
                      {industry.name}
                    </h2>
                    <p className="mt-2 text-xs leading-relaxed text-slate line-clamp-3">
                      {industry.description || "Ngành nghề dùng cho các kịch bản mô phỏng BA."}
                    </p>
                  </div>

                  <div>
                    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-slate/10 pt-3 text-[11px] font-medium text-slate">
                      <span className="flex items-center gap-1.5">
                        <AppWindow size={13} className="text-brass" />
                        {appCount} ứng dụng
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Clock3 size={13} className="text-brass" />
                        Chuẩn đào tạo
                      </span>
                    </div>
                    <div className="mt-3">
                      <AstryxButton
                        label="Xem ứng dụng"
                        variant="primary"
                        size="sm"
                        width="100%"
                        icon={<ArrowRight size={13} />}
                        onClick={() => openIndustry(industry)}
                      />
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : view === "applications" ? (
        appsOfIndustry.length === 0 ? (
          <Card className="rounded-2xl p-4">
            <EmptyState
              icon={<AppWindow size={28} />}
              title="Ngành này chưa có ứng dụng"
              description="Quay lại danh mục ngành hoặc chọn lĩnh vực khác để tiếp tục."
              actions={
                <AstryxButton
                  label="Quay lại ngành"
                  variant="secondary"
                  size="sm"
                  onClick={backFromApplications}
                />
              }
            />
          </Card>
        ) : (
          <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
            {appsOfIndustry.map((app, index) => {
              const isAvailable = app.status === "Active" || app.status === 0;
              return (
                <Card
                  key={app.id}
                  className="reveal-up group relative flex min-h-[230px] flex-col justify-between overflow-hidden rounded-2xl border border-slate/15 bg-white p-5"
                  style={{ animationDelay: `${index * 45}ms` } as CSSProperties}
                >
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-navy text-brass shadow-sm transition-transform duration-300 group-hover:scale-105">
                        <AppWindow size={20} />
                      </span>
                      <AstryxBadge
                        variant={isAvailable ? "success" : "neutral"}
                        label={isAvailable ? "Khả dụng" : "Đang phát triển"}
                      />
                    </div>
                    <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-slate/75">
                      Application · {app.code}
                    </p>
                    <h2 className="mt-0.5 font-display text-base font-bold text-navy group-hover:text-brass transition-colors">
                      {app.name}
                    </h2>
                    <p className="mt-2 text-xs leading-relaxed text-slate line-clamp-3">
                      {app.description || "Ứng dụng nghiệp vụ trong ngành đã chọn."}
                    </p>
                  </div>
                  <div className="mt-4">
                    <AstryxButton
                      label="Xem kịch bản"
                      variant="primary"
                      size="sm"
                      width="100%"
                      icon={<ArrowRight size={13} />}
                      onClick={() => openApplication(app)}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : selectedApplication ? (
        <ScenarioLibraryPage
          navigate={navigate}
          initialAppId={selectedApplication.id}
          initialIndustryId={selectedIndustry?.id ?? "all"}
          embedded
          hideFilters
        />
      ) : (
        <div className="grid min-h-40 place-items-center rounded-2xl border border-slate/15 bg-white p-6 text-xs font-semibold text-slate">
          <Loader2 className="mb-2 animate-spin text-navy" size={20} />
          Đang khôi phục danh sách kịch bản...
        </div>
      )}
    </div>
  );
}
