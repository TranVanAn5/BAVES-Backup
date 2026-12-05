import { useEffect, useMemo, useState } from "react";
import {
  AppWindow,
  ArrowRight,
  Boxes,
  BriefcaseBusiness,
  Factory,
  FolderKanban,
  GraduationCap,
  Landmark,
  Loader2,
  Play,
  Search,
  SearchCheck,
  Sparkles,
  Users,
  FileStack,
} from "lucide-react";
import { Badge as AstryxBadge } from "@astryxdesign/core/Badge";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { useApp } from "../../contexts/AppContext";
import { catalogService, type IndustryItem, type ApplicationItem } from "../../services/catalogService";
import { simulationService, type SessionHistoryItemDto } from "../../services/simulationService";
import type { RouteKey } from "../../types/models";

const industryIcons: Record<string, typeof FolderKanban> = {
  RETAIL: BriefcaseBusiness,
  SUPPLY_CHAIN: Boxes,
  SCM: Boxes,
  FINANCE: Landmark,
  MANUFACTURING: Factory,
  DEFAULT: FolderKanban,
};

export function DashboardPage({ navigate }: { navigate: (route: RouteKey) => void }) {
  const {
    setSelectedDomainId,
    currentSessionId,
    currentScenarioTitle,
    openSessionWorkspace,
  } = useApp();
  const [query, setQuery] = useState("");
  const [industries, setIndustries] = useState<IndustryItem[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [sessions, setSessions] = useState<SessionHistoryItemDto[]>([]);
  const [titleByVersion, setTitleByVersion] = useState<Record<number, string>>({});
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      try {
        const [indList, appList, sessList, scenList] = await Promise.allSettled([
          catalogService.getIndustries(),
          catalogService.getApplications(),
          simulationService.getMySessions(),
          catalogService.getScenarios(undefined, true),
        ]);

        if (indList.status === "fulfilled") setIndustries(indList.value || []);
        if (appList.status === "fulfilled") setApplications(appList.value || []);
        if (sessList.status === "fulfilled") {
          setSessions(sessList.value || []);
        }
        if (scenList.status === "fulfilled") {
          const map: Record<number, string> = {};
          for (const sc of scenList.value || []) {
            const vid = sc.publishedVersionId ?? sc.id;
            if (vid) map[vid] = sc.title;
          }
          setTitleByVersion(map);
        }
      } catch (err) {
        console.warn("Lỗi tải dữ liệu Dashboard từ máy chủ:", err);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  const activeSessions = useMemo(() => {
    const open = (sessions || []).filter((s) => {
      const st = String(s.status).toLowerCase();
      return st === "0" || st === "active" || st === "1" || st === "submitted";
    });
    const byVersion = new Map<number, SessionHistoryItemDto>();
    for (const s of open) {
      const prev = byVersion.get(s.scenarioVersionId);
      if (!prev || new Date(s.startedAt).getTime() > new Date(prev.startedAt).getTime()) {
        byVersion.set(s.scenarioVersionId, s);
      }
    }
    return [...byVersion.values()].sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
  }, [sessions]);

  const latestSession = useMemo(() => {
    if (activeSessions.length === 0) return null;
    return activeSessions.find((s) => s.id === currentSessionId) || activeSessions[0];
  }, [activeSessions, currentSessionId]);

  const latestSessionTitle = latestSession
    ? titleByVersion[latestSession.scenarioVersionId] ||
      currentScenarioTitle ||
      `Kịch bản v${latestSession.scenarioVersionId}`
    : null;

  const visibleIndustries = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("en");
    return industries.filter((ind) => {
      const searchTarget = `${ind.name} ${ind.code} ${ind.description || ""}`.toLocaleLowerCase("en");
      return !normalized || searchTarget.includes(normalized);
    });
  }, [industries, query]);

  const openIndustry = (industryId: number) => {
    setSelectedDomainId(String(industryId));
    navigate("applications");
  };

  const openAllApplications = () => {
    setSelectedDomainId("all");
    navigate("applications");
  };

  const enterPrimaryAction = () => {
    if (latestSession) {
      void openSessionWorkspace(
        latestSession.id,
        latestSession.scenarioVersionId,
        latestSessionTitle
      );
      navigate("simulation");
      return;
    }
    navigate("applications");
  };

  return (
    <div className="space-y-4 font-sans pb-6">
      <section className="reveal-up flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <AstryxBadge variant="neutral" label="Không gian học viên" />
            <AstryxBadge variant="warning" label="Chuẩn BABOK® v3" />
          </div>
          <h1 className="font-display text-lg font-extrabold tracking-tight text-navy sm:text-xl">
            Tổng quan & Khám phá miền nghiệp vụ
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate">
            Môi trường đào tạo BA nghiêm túc — mô phỏng thực chiến với dữ liệu doanh nghiệp và tác tử AI stakeholder.
          </p>
        </div>

        <div className="flex items-center gap-2 pt-1 sm:pt-0 shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 shadow-2xs">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Hệ thống sẵn sàng
          </span>
        </div>
      </section>

      <section className="reveal-up reveal-delay-1 learner-hero-sheen relative overflow-hidden rounded-2xl border border-white/20 bg-navy-deep text-white shadow-[0_18px_40px_-20px_rgba(16,42,67,0.55)]">
        <div className="absolute inset-0 opacity-20 mix-blend-luminosity pointer-events-none" aria-hidden="true">
          <img
            src="/images/landing/scenario-warehouse.webp"
            alt=""
            className="h-full w-full object-cover"
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-r from-navy-deep via-navy-deep/95 to-navy/85" />
        <div
          className="absolute -right-16 top-0 h-40 w-40 rounded-full bg-brass/15 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative z-10 grid gap-4 p-4 sm:p-5 lg:grid-cols-[1.4fr_1fr] lg:gap-6 lg:items-center">
          <div className="flex flex-col justify-between space-y-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <AstryxBadge
                  variant="warning"
                  label={latestSession ? `Phiên #${latestSession.id}` : "Bắt đầu học"}
                />
                <span className="text-[11px] text-slate-200">
                  {latestSession
                    ? `${activeSessions.length} phiên đang làm`
                    : "Chưa có kịch bản đang chạy"}
                </span>
              </div>

              <h2 className="mt-2 font-display text-base font-bold text-white sm:text-lg">
                {latestSessionTitle || "Khám phá danh mục kịch bản thực tế"}
              </h2>

              <p className="mt-1 text-xs text-slate-200 line-clamp-2 max-w-xl">
                {latestSession
                  ? `Phiên #${latestSession.id} · Bắt đầu: ${new Date(latestSession.startedAt).toLocaleDateString("vi-VN")}`
                  : "Chọn kịch bản từ kho nghiệp vụ để kích hoạt phiên mô phỏng với stakeholder AI."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <AstryxButton
                label={latestSession ? "Vào phiên phỏng vấn" : "Chọn kịch bản thực hành"}
                variant="primary"
                size="sm"
                icon={<Play size={13} className="fill-current" />}
                onClick={enterPrimaryAction}
              />
              <AstryxButton
                label="Ngành & Kịch bản"
                variant="secondary"
                size="sm"
                icon={<AppWindow size={13} />}
                onClick={() => navigate("applications")}
              />
              <AstryxButton
                label="Lớp học"
                variant="secondary"
                size="sm"
                icon={<Users size={13} />}
                onClick={() => navigate("cohorts")}
              />
            </div>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 sm:p-4 backdrop-blur-md flex flex-col justify-between shadow-inner">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-200 uppercase tracking-wider text-[11px]">Trạng thái phiên học</span>
              <span className="text-xs sm:text-sm font-bold text-brass">
                {latestSession ? (latestSession.completedAt ? "Hoàn tất" : "Đang thực hành") : "Chưa kích hoạt"}
              </span>
            </div>

            <div className="mt-2">
              <ProgressBar value={latestSession?.completedAt ? 100 : latestSession ? 50 : 0} />
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-2.5 text-center">
              <div>
                <strong className="metric-number block text-base font-extrabold text-white">
                  {industries.length}
                </strong>
                <span className="mt-0.5 flex items-center justify-center gap-1 text-[10px] font-semibold text-mist/80">
                  <Boxes size={11} className="text-brass" /> Ngành
                </span>
              </div>

              <div className="border-x border-white/10">
                <strong className="metric-number block text-base font-extrabold text-white">
                  {applications.length}
                </strong>
                <span className="mt-0.5 flex items-center justify-center gap-1 text-[10px] font-semibold text-mist/80">
                  <SearchCheck size={11} className="text-brass" /> Phân hệ
                </span>
              </div>

              <div>
                <strong className="metric-number block text-base font-extrabold text-white">
                  {sessions.length}
                </strong>
                <span className="mt-0.5 flex items-center justify-center gap-1 text-[10px] font-semibold text-mist/80">
                  <FileStack size={11} className="text-brass" /> Phiên học
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="reveal-up reveal-delay-2 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-brass">
              Danh mục đào tạo theo lĩnh vực
            </p>
            <h2 className="mt-0.5 font-display text-base font-extrabold tracking-tight text-navy sm:text-lg">
              Khám phá các miền nghiệp vụ
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative w-full sm:w-[220px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate" size={13} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Lọc lĩnh vực..."
                className="h-8 w-full rounded-lg border border-slate/20 bg-white pl-8 pr-3 text-xs text-navy outline-none placeholder:text-slate/60 focus:border-navy focus:ring-1 focus:ring-navy/15 transition-all shadow-2xs"
              />
            </div>

            <button
              type="button"
              onClick={openAllApplications}
              className="group hidden sm:inline-flex shrink-0 items-center gap-1 text-xs font-bold text-navy hover:text-brass transition-colors cursor-pointer"
            >
              <span>Xem tất cả {industries.length} ngành</span>
              <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="grid min-h-40 place-items-center rounded-xl border border-slate/15 bg-white/90 p-6 shadow-2xs">
            <div className="flex flex-col items-center gap-2 text-slate text-xs font-semibold">
              <Loader2 className="animate-spin text-navy" size={20} />
              Đang tải danh mục lĩnh vực...
            </div>
          </div>
        ) : visibleIndustries.length > 0 ? (
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {visibleIndustries.map((ind, index) => {
              const appCount = applications.filter(
                (a) => a.industry?.id === ind.id || (a as { industryId?: number }).industryId === ind.id
              ).length;
              const Icon = industryIcons[ind.code.toUpperCase()] || industryIcons.DEFAULT;
              const isAvailable = ind.status === "Active" || ind.status === 0;

              return (
                <button
                  key={ind.id}
                  type="button"
                  onClick={() => openIndustry(ind.id)}
                  className="reveal-up learner-surface group relative flex flex-col justify-between overflow-hidden rounded-xl border border-slate/15 bg-white p-3.5 text-left shadow-2xs cursor-pointer"
                  style={{ animationDelay: `${index * 50 + 100}ms` }}
                >
                  <span className="absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-gradient-to-r from-navy to-brass transition-transform duration-300 group-hover:scale-x-100" />
                  <div>
                    <div className="flex items-start justify-between gap-2.5">
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-navy text-brass shadow-2xs transition-transform duration-300 group-hover:scale-105">
                        <Icon size={18} />
                      </span>
                      <AstryxBadge
                        variant={isAvailable ? "success" : "neutral"}
                        label={`${appCount} phân hệ`}
                      />
                    </div>

                    <h3 className="mt-2.5 font-display text-sm font-bold text-navy group-hover:text-brass transition-colors line-clamp-1">
                      {ind.name}
                    </h3>
                    <p className="mt-0.5 text-[9.5px] font-bold uppercase tracking-wider text-slate/75">
                      Mã: {ind.code}
                    </p>

                    <p className="mt-1.5 text-[11px] leading-snug text-slate line-clamp-2 min-h-[30px]">
                      {ind.description || "Chưa có mô tả chi tiết cho lĩnh vực này."}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate/10 pt-2 text-xs">
                    <span className="text-[10px] font-medium text-slate">
                      {isAvailable ? "Khả dụng" : "Bảo trì"}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] font-bold text-navy group-hover:text-brass transition-colors">
                      Khám phá
                      <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-slate/20 bg-white p-4 shadow-2xs">
            <EmptyState
              icon={<Search size={28} />}
              title="Không tìm thấy lĩnh vực phù hợp"
              description="Thử từ khóa khác hoặc xóa bộ lọc để xem toàn bộ danh mục đào tạo."
              actions={
                <AstryxButton
                  label="Xóa bộ lọc"
                  variant="secondary"
                  size="sm"
                  onClick={() => setQuery("")}
                />
              }
            />
          </div>
        )}
      </section>

      <section className="reveal-up reveal-delay-3 learner-surface flex flex-col gap-3 rounded-xl border border-navy/15 bg-gradient-to-r from-navy/[0.06] via-white to-brass/[0.08] p-3.5 sm:p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-navy text-white shadow-2xs">
            <Users size={18} />
          </span>
          <div>
            <h3 className="font-display text-sm font-bold text-navy">
              Tham gia lớp học của giảng viên
            </h3>
            <p className="text-[11px] text-slate">
              Tìm lớp theo giảng viên hoặc nhập mã lớp để nhận bài tập tình huống BA được giao.
            </p>
          </div>
        </div>

        <AstryxButton
          label="Gửi yêu cầu vào lớp"
          variant="primary"
          size="sm"
          icon={<ArrowRight size={13} />}
          onClick={() => navigate("cohorts")}
        />
      </section>

      <section className="reveal-up reveal-delay-4 learner-surface flex flex-col gap-3 rounded-xl border border-brass/25 bg-gradient-to-r from-offwhite via-white to-brass/[0.1] p-3.5 sm:p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-navy text-brass shadow-2xs">
            <Sparkles size={18} />
          </span>
          <div>
            <h3 className="font-display text-sm font-bold text-navy">
              Hồ sơ năng lực BA chuẩn BABOK® v3
            </h3>
            <p className="text-[11px] text-slate line-clamp-1">
              Đánh giá minh chứng phỏng vấn qua 6 vùng kiến thức để định hướng kịch bản tiếp theo.
            </p>
          </div>
        </div>

        <AstryxButton
          label="Xem hồ sơ"
          variant="secondary"
          size="sm"
          icon={<GraduationCap size={13} />}
          onClick={() => navigate("progress")}
        />
      </section>
    </div>
  );
}
