import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Check,
  ClipboardCheck,
  Clock,
  Edit3,
  Loader2,
  Lock,
  Unlock,
  Users,
} from "lucide-react";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { ProgressBar } from "../../../components/ui/ProgressBar";
import {
  assignmentService,
  type AssignmentGradebookDto,
  type AssignmentSummaryDto,
  type GradebookEntryDto,
} from "../../../services/assignmentService";
import { assessmentService, type ReviewRequestDto } from "../../../services/assessmentService";
import { catalogService } from "../../../services/catalogService";
import {
  cohortService,
  type CohortAnalyticsDto,
  type CohortLearnerAnalyticsDto,
  type CohortMemberDto,
} from "../../../services/cohortService";
import type { AssignmentItem, CohortItem } from "../instructorData";
import { systemConfirm } from "../../../utils/systemConfirm";
import { ReviewCaseDossierModal } from "./ReviewCaseDossierModal";

type ClassroomTab = "roster" | "assignments" | "grading" | "overview";

function cohortNumericId(cohort: CohortItem) {
  return parseInt(cohort.id.replace(/\D/g, ""), 10) || 0;
}

function isPending(status: CohortMemberDto["status"]) {
  return status === "Pending" || status === 3 || String(status).toLowerCase() === "pending";
}

function isActive(status: CohortMemberDto["status"]) {
  return status === "Active" || status === 0 || String(status).toLowerCase() === "active";
}

function exerciseName(
  item: { title: string; scenarioTitle?: string; scenarioVersionId?: string },
  scenarioNames: Record<number, string>
) {
  const versionId = item.scenarioVersionId
    ? parseInt(item.scenarioVersionId.replace(/\D/g, ""), 10)
    : 0;
  const resolved = versionId ? scenarioNames[versionId]?.trim() : "";
  if (resolved) return resolved;
  const scenario = item.scenarioTitle?.trim();
  if (scenario && !/^Kịch bản tình huống #\d+$/i.test(scenario) && !/nộp/i.test(scenario)) {
    return scenario;
  }
  return item.title;
}

function progressLabel(status: string) {
  if (status === "Graded") return "Đã chấm";
  if (status === "Submitted") return "Chờ chấm";
  if (status === "InProgress") return "Đang làm";
  return "Chưa bắt đầu";
}

export function CohortClassroomPage({
  cohort,
  assignments,
  onBack,
  onEditAssignment,
  onToggleAssignment,
}: {
  cohort: CohortItem;
  assignments: AssignmentItem[];
  onBack: () => void;
  onEditAssignment: (assignment: AssignmentItem) => void;
  onToggleAssignment: (assignment: AssignmentItem) => void;
}) {
  const numericId = cohortNumericId(cohort);
  const [tab, setTab] = useState<ClassroomTab>("roster");
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<CohortMemberDto[]>([]);
  const [analytics, setAnalytics] = useState<CohortAnalyticsDto | null>(null);
  const [gradebooks, setGradebooks] = useState<AssignmentGradebookDto[]>([]);
  const [reviews, setReviews] = useState<ReviewRequestDto[]>([]);
  const [focusLearnerId, setFocusLearnerId] = useState<number | null>(null);
  const [dossierReviewId, setDossierReviewId] = useState<number | null>(null);
  const [dossierStatus, setDossierStatus] = useState<string | null>(null);
  const [processingLearnerId, setProcessingLearnerId] = useState<number | null>(null);
  const [scenarioNames, setScenarioNames] = useState<Record<number, string>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFocusLearnerId(null);
    setTab("roster");

    Promise.all([
      cohortService.getCohortMembers(numericId).catch(() => [] as CohortMemberDto[]),
      cohortService.getCohortAnalytics(numericId).catch(() => null),
      assignmentService.getAssignments(numericId).catch(() => [] as AssignmentSummaryDto[]),
      Promise.all([
        assessmentService.getReviewRequests("queue").catch(() => [] as ReviewRequestDto[]),
        assessmentService.getReviewRequests("mine").catch(() => [] as ReviewRequestDto[]),
      ]),
    ])
      .then(async ([memberRows, analyticsRow, assignmentRows, reviewLists]) => {
        if (cancelled) return;
        setMembers(memberRows || []);
        setAnalytics(analyticsRow);
        const byReview = new Map<number, ReviewRequestDto>();
        for (const row of [...reviewLists[0], ...reviewLists[1]]) byReview.set(row.id, row);
        setReviews(Array.from(byReview.values()));

        const books = await Promise.all(
          (assignmentRows || []).map((item) =>
            assignmentService.getAssignmentGradebook(item.id).catch(() => null)
          )
        );
        if (cancelled) return;
        const ready = books.filter((book): book is AssignmentGradebookDto => book != null);
        setGradebooks(ready);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [numericId]);

  const scenarioKey = assignments.map((item) => item.scenarioVersionId).join("|");

  useEffect(() => {
    const versionIds = [
      ...new Set(
        scenarioKey
          .split("|")
          .map((value) => parseInt(value.replace(/\D/g, ""), 10))
          .filter((id) => id > 0)
      ),
    ];
    if (versionIds.length === 0) return;
    let cancelled = false;
    Promise.all(
      versionIds.map(async (versionId) => {
        try {
          const context = await catalogService.getScenarioContext(versionId);
          return [versionId, context.scenarioTitle?.trim() || ""] as const;
        } catch {
          return [versionId, ""] as const;
        }
      })
    ).then((rows) => {
      if (cancelled) return;
      const next: Record<number, string> = {};
      for (const [versionId, title] of rows) {
        if (title) next[versionId] = title;
      }
      setScenarioNames(next);
    });
    return () => {
      cancelled = true;
    };
  }, [scenarioKey]);

  const reviewBySubmission = useMemo(() => {
    const map = new Map<number, ReviewRequestDto>();
    for (const review of reviews) map.set(review.submissionId, review);
    return map;
  }, [reviews]);

  const learnerStats = useMemo(() => {
    const map = new Map<number, CohortLearnerAnalyticsDto>();
    for (const row of analytics?.learnerSummaries || []) map.set(row.learnerId, row);
    return map;
  }, [analytics]);

  const roster = members.filter((member) => isActive(member.status) || isPending(member.status));
  const focusMember = members.find((member) => member.learnerId === focusLearnerId) || null;
  const focusStats = focusLearnerId != null ? learnerStats.get(focusLearnerId) : undefined;
  const submittedRows = useMemo(
    () =>
      gradebooks.flatMap((book) =>
        book.entries
          .filter((entry) => entry.progressStatus === "Submitted" || entry.progressStatus === "Graded")
          .map((entry) => ({ book, entry }))
      ),
    [gradebooks]
  );

  const reloadMembers = async () => {
    const rows = await cohortService.getCohortMembers(numericId).catch(() => [] as CohortMemberDto[]);
    setMembers(rows || []);
  };

  const handleApprove = async (member: CohortMemberDto) => {
    setProcessingLearnerId(member.learnerId);
    try {
      await cohortService.approveCohortMember(numericId, member.learnerId);
      await reloadMembers();
    } finally {
      setProcessingLearnerId(null);
    }
  };

  const handleReject = async (member: CohortMemberDto) => {
    const ok = await systemConfirm(
      `Từ chối yêu cầu vào lớp ${cohort.code} của ${member.fullName}?`,
      { title: "Từ chối yêu cầu", confirmLabel: "Từ chối", tone: "warning" }
    );
    if (!ok) return;
    setProcessingLearnerId(member.learnerId);
    try {
      await cohortService.removeCohortMember(numericId, member.learnerId);
      await reloadMembers();
    } finally {
      setProcessingLearnerId(null);
    }
  };

  const learnerAssignmentRows = (learnerId: number) =>
    gradebooks.map((book) => ({
      book,
      entry: book.entries.find((row) => row.learnerId === learnerId) || null,
    }));

  const openGrade = (entry: GradebookEntryDto) => {
    if (!entry.latestSubmissionId) return;
    const review = reviewBySubmission.get(entry.latestSubmissionId);
    if (!review) return;
    setDossierStatus(review.status);
    setDossierReviewId(review.id);
  };

  const headerFacts = [
    { label: "Sĩ số", value: String(cohort.studentsCount) },
    { label: "Bài đã giao", value: String(assignments.length) },
    { label: "Chờ duyệt", value: String(cohort.pendingRequestCount ?? 0) },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 rounded-2xl border border-sky-200/80 bg-white px-4 py-3 shadow-[0_8px_24px_rgba(3,105,161,0.04)] sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800 hover:text-sky-950"
          >
            <ArrowLeft size={14} /> Quay lại danh sách lớp
          </button>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold leading-tight text-navy">{cohort.name}</h2>
            <Badge tone="navy">{cohort.code}</Badge>
            <Badge tone={cohort.status === "active" ? "green" : "navy"}>
              {cohort.status === "active" ? "Đang học" : "Đã bế giảng"}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-slate">Phụ trách: {cohort.instructorName}</p>
        </div>
        <div className="grid grid-cols-3 overflow-hidden rounded-xl border border-sky-100 bg-sky-50/70 sm:w-[280px] sm:shrink-0">
          {headerFacts.map((fact, index) => (
            <div key={fact.label} className={`px-3 py-2 ${index > 0 ? "border-l border-sky-100" : ""}`}>
              <span className="block text-[10px] font-bold uppercase tracking-wide text-slate">{fact.label}</span>
              <strong className="block text-sm font-bold text-navy">{fact.value}</strong>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-sky-100">
        {(
          [
            { id: "roster", label: "Học viên", icon: Users },
            { id: "assignments", label: "Bài tập", icon: BookOpen },
            { id: "grading", label: "Chấm bài", icon: ClipboardCheck },
            { id: "overview", label: "Kết quả", icon: BarChart3 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-bold ${
                active
                  ? "border-sky-700 text-sky-800"
                  : "border-transparent text-slate hover:text-navy"
              }`}
            >
              <Icon size={14} />
              {item.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <Card className="flex items-center justify-center gap-2 p-10 text-xs text-slate">
          <Loader2 size={18} className="animate-spin text-sky-700" />
          Đang tải dữ liệu lớp...
        </Card>
      ) : tab === "roster" ? (
        focusMember ? (
          <Card className="space-y-4 border-sky-200/80 p-5">
            <button
              type="button"
              onClick={() => setFocusLearnerId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800 hover:text-sky-950"
            >
              <ArrowLeft size={14} /> Quay lại danh sách học viên
            </button>
            <div>
              <h3 className="text-sm font-bold text-navy">{focusMember.fullName}</h3>
              <p className="text-xs text-slate">{focusMember.email || "Chưa có email"}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Stat label="Phiên đã mở" value={String(focusStats?.sessionsStartedCount ?? 0)} />
              <Stat label="Bài đã nộp" value={String(focusStats?.submissionsCount ?? 0)} />
              <Stat label="Điểm TB AI" value={scoreText(focusStats?.averageAiScore)} />
              <Stat label="Điểm TB chốt" value={scoreText(focusStats?.averageFinalScore)} />
            </div>
            <div className="overflow-x-auto rounded-xl border border-sky-100">
              <table className="w-full text-left text-xs">
                <thead className="bg-sky-50 text-[11px] font-bold text-slate">
                  <tr>
                    <th className="px-4 py-2.5">Bài tập</th>
                    <th className="px-4 py-2.5">Tiến độ</th>
                    <th className="px-4 py-2.5">Điểm AI</th>
                    <th className="px-4 py-2.5">Điểm chốt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-50">
                  {learnerAssignmentRows(focusMember.learnerId).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-slate">
                        Lớp chưa có bài tập để theo dõi tiến độ.
                      </td>
                    </tr>
                  ) : (
                    learnerAssignmentRows(focusMember.learnerId).map(({ book, entry }) => (
                      <tr key={book.assignmentId}>
                        <td className="px-4 py-2.5 font-semibold text-navy">
                          {exerciseName(
                            assignments.find(
                              (item) => parseInt(item.id.replace(/\D/g, ""), 10) === book.assignmentId
                            ) || { title: book.title },
                            scenarioNames
                          )}
                        </td>
                        <td className="px-4 py-2.5">{entry ? progressLabel(entry.progressStatus) : "Chưa giao"}</td>
                        <td className="px-4 py-2.5 font-mono">{scoreText(entry?.aiSuggestedScore)}</td>
                        <td className="px-4 py-2.5 font-mono font-bold text-sky-800">
                          {scoreText(entry?.expertFinalScore)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        ) : (
          <Card className="overflow-hidden border-sky-200/80">
            <div className="border-b border-sky-100 px-5 py-4">
              <h3 className="text-sm font-bold text-navy">Danh sách học viên</h3>
              <p className="text-xs text-slate">{roster.length} người trong lớp, gồm cả yêu cầu chờ duyệt.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-sky-50 text-[11px] font-bold text-slate">
                  <tr>
                    <th className="px-4 py-2.5">Học viên</th>
                    <th className="px-4 py-2.5">Email</th>
                    <th className="px-4 py-2.5">Trạng thái</th>
                    <th className="px-4 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-50">
                  {roster.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-slate">
                        Lớp chưa có học viên.
                      </td>
                    </tr>
                  ) : (
                    roster.map((member) => (
                      <tr key={member.id}>
                        <td className="px-4 py-3 font-semibold text-navy">{member.fullName}</td>
                        <td className="px-4 py-3 text-slate">{member.email || "—"}</td>
                        <td className="px-4 py-3">
                          {isPending(member.status) ? (
                            <Badge tone="amber">Chờ duyệt</Badge>
                          ) : (
                            <Badge tone="green">Đang học</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {isPending(member.status) ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={processingLearnerId === member.learnerId}
                                onClick={() => void handleApprove(member)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <Check size={12} /> Duyệt
                              </button>
                              <button
                                type="button"
                                disabled={processingLearnerId === member.learnerId}
                                onClick={() => void handleReject(member)}
                                className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                              >
                                Từ chối
                              </button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setFocusLearnerId(member.learnerId)}
                              className="gap-1 text-[11px]"
                            >
                              <BookOpen size={13} /> Xem kết quả và tiến độ
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : tab === "assignments" ? (
        <div className="space-y-4">
          <Card className="overflow-hidden border-sky-200/80">
            <div className="border-b border-sky-100 bg-gradient-to-r from-sky-50 to-white px-5 py-4">
              <h3 className="text-sm font-bold text-navy">Bài đã giao ({assignments.length})</h3>
              <p className="text-xs text-slate">Sửa hạn, khóa hoặc mở lại bài của lớp.</p>
            </div>
            {assignments.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate">Lớp chưa có bài tập nào.</p>
            ) : (
              <div className="divide-y divide-sky-100">
                {assignments.map((asg) => {
                  const numericAssignmentId = parseInt(asg.id.replace(/\D/g, ""), 10);
                  const book = gradebooks.find((item) => item.assignmentId === numericAssignmentId);
                  const submitted = book ? book.submittedCount + book.gradedCount : asg.submissionsCount;
                  const total = book?.totalRecipients ?? asg.totalStudents;
                  const submissionPercent = total > 0 ? Math.round((submitted / total) * 100) : 0;
                  return (
                    <div
                      key={asg.id}
                      className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <Badge tone={asg.status === "active" ? "green" : "amber"}>
                          {asg.status === "active" ? "Đang mở nhận bài" : "Đã khóa bài"}
                        </Badge>
                        <h4 className="text-xs font-bold text-navy">{exerciseName(asg, scenarioNames)}</h4>
                        <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate">
                          <span className="inline-flex items-center gap-1">
                            <Clock size={13} /> Hạn chót: {asg.deadline}
                          </span>
                          <span>Được làm tối đa: {asg.attemptLimit} lần</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 sm:shrink-0">
                        <div className="w-32 text-right">
                          <div className="text-[11px] text-slate">
                            Đã nộp: <strong className="text-navy">{submitted}/{total} bạn</strong>
                          </div>
                          <div className="mt-1">
                            <ProgressBar value={submissionPercent} />
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onEditAssignment(asg)}
                            className="gap-1.5 text-xs"
                          >
                            <Edit3 size={13} /> Sửa bài
                          </Button>
                          <button
                            type="button"
                            onClick={() => onToggleAssignment(asg)}
                            title={asg.status === "active" ? "Khóa nhận bài" : "Mở nhận bài"}
                            className="rounded-lg p-1.5 text-slate hover:bg-sky-50 hover:text-navy"
                          >
                            {asg.status === "active" ? <Lock size={15} /> : <Unlock size={15} />}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      ) : tab === "grading" ? (
        <Card className="overflow-hidden border-sky-200/80">
          <div className="border-b border-sky-100 bg-gradient-to-r from-sky-50 to-white px-5 py-4">
            <h3 className="text-sm font-bold text-navy">Bài đã nộp ({submittedRows.length})</h3>
            <p className="text-xs text-slate">Chỉ những bài học viên đã làm xong và nộp.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-sky-50 text-[11px] font-bold text-slate">
                <tr>
                  <th className="px-4 py-2.5">Bài tập</th>
                  <th className="px-4 py-2.5">Học viên</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="px-4 py-2.5">Điểm AI</th>
                  <th className="px-4 py-2.5">Điểm chốt</th>
                  <th className="px-4 py-2.5 text-right">Chấm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-50">
                {submittedRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-slate">
                      Chưa có bài nào được nộp cho giảng viên.
                    </td>
                  </tr>
                ) : (
                  submittedRows.map(({ book, entry }) => {
                    const review = entry.latestSubmissionId
                      ? reviewBySubmission.get(entry.latestSubmissionId)
                      : undefined;
                    return (
                      <tr key={`${book.assignmentId}-${entry.learnerId}`}>
                        <td className="px-4 py-3 font-semibold text-navy">
                          {exerciseName(
                            assignments.find(
                              (item) => parseInt(item.id.replace(/\D/g, ""), 10) === book.assignmentId
                            ) || { title: book.title },
                            scenarioNames
                          )}
                        </td>
                        <td className="px-4 py-3">{entry.fullName}</td>
                        <td className="px-4 py-3">{progressLabel(entry.progressStatus)}</td>
                        <td className="px-4 py-3 font-mono">{scoreText(entry.aiSuggestedScore)}</td>
                        <td className="px-4 py-3 font-mono">{scoreText(entry.expertFinalScore)}</td>
                        <td className="px-4 py-3 text-right">
                          {review ? (
                            <Button size="sm" onClick={() => openGrade(entry)} className="text-[11px]">
                              Chấm điểm
                            </Button>
                          ) : (
                            <span className="text-[11px] text-slate">Chưa có hồ sơ</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Sĩ số" value={`${analytics?.activeMemberCount ?? cohort.studentsCount} bạn`} />
            <Stat label="Tỷ lệ hoàn thành" value={`${analytics?.completionRatePercent ?? cohort.completionRate}%`} />
            <Stat label="Điểm TB AI" value={scoreText(analytics?.classAverageAiScore)} />
            <Stat label="Điểm TB chốt" value={scoreText(analytics?.classAverageExpertScore)} />
          </div>
          <Card className="border-sky-200/80 p-5">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-bold text-navy">Hoàn thành bài của lớp</span>
              <span className="font-mono font-bold text-sky-800">
                {analytics?.completionRatePercent ?? cohort.completionRate}%
              </span>
            </div>
            <ProgressBar value={analytics?.completionRatePercent ?? cohort.completionRate} color="#0369a1" />
            <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
              <Stat label="Phiên đã mở" value={String(analytics?.totalSessionsStarted ?? 0)} />
              <Stat label="Bài đã nộp" value={String(analytics?.totalSubmissionsCount ?? 0)} />
              <Stat label="Bài đã chốt" value={String(analytics?.totalFinalizedReviewsCount ?? 0)} />
            </div>
          </Card>
          <Card className="space-y-3 border-sky-200/80 p-5">
            <h3 className="text-sm font-bold text-navy">Chuẩn năng lực của lớp</h3>
            {(analytics?.criterionBenchmarks || []).length === 0 ? (
              <p className="text-xs text-slate">Chưa có điểm tiêu chí để tổng hợp.</p>
            ) : (
              analytics!.criterionBenchmarks.map((bench) => (
                <div key={bench.criterionCode} className="rounded-xl border border-sky-100 p-3">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-mono text-[10px] font-bold text-sky-800">{bench.criterionCode}</span>
                      <p className="font-semibold text-navy">{bench.criterionName}</p>
                    </div>
                    <span className="font-mono font-bold text-navy">
                      {bench.averageScore}/{bench.maxScore}
                    </span>
                  </div>
                  <div className="mt-2">
                    <ProgressBar value={bench.averageAchievementPercent} color="#0f766e" />
                  </div>
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      <ReviewCaseDossierModal
        isOpen={dossierReviewId != null}
        reviewRequestId={dossierReviewId}
        initialStatus={dossierStatus}
        onClose={() => setDossierReviewId(null)}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-sky-100 bg-white p-3">
      <span className="text-[10px] font-bold uppercase text-slate">{label}</span>
      <strong className="mt-1 block text-sm text-navy">{value}</strong>
    </div>
  );
}

function scoreText(value: number | null | undefined) {
  return value == null ? "—" : `${value}`;
}
