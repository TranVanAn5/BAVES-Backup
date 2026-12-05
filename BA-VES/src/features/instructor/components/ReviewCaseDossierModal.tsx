import { useEffect, useMemo, useState } from "react";
import { toast } from "../../../utils/systemToast";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  MessagesSquare,
  Printer,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { Avatar, AvatarStatusDot } from "@astryxdesign/core/Avatar";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import type { ReviewInterviewMessageDto } from "../../../services/assessmentService";
import { Button } from "../../../components/ui/Button";
import { Badge } from "../../../components/ui/Badge";
import { classNames } from "../../../utils/format";
import {
  assessmentService,
  type ArtifactSnapshotDto,
  type ReviewCaseDossierDto,
} from "../../../services/assessmentService";
import { resolveDocImageUrl } from "../../../services/artifactService";
import { ApiError } from "../../../services/apiClient";
import { formatWeightPercent } from "../../../utils/rubricWeight";

function absolutizeDocImageUrls(html: string): string {
  return html.replace(
    /(src=["'])(\/?uploads\/[^"']+)(["'])/gi,
    (_full, pre: string, path: string, post: string) =>
      `${pre}${resolveDocImageUrl(path.startsWith("/") ? path : `/${path}`)}${post}`
  );
}

function formatChatTime(value: string) {
  try {
    return new Date(value).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatActionError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const data = err.data;
    if (data && typeof data === "object") {
      const detail = (data as { detail?: unknown }).detail;
      if (typeof detail === "string" && detail.trim()) return detail.trim();
      const message = (data as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message.trim();
    }
    if (typeof data === "string" && data.trim()) {
      try {
        const parsed = JSON.parse(data) as { detail?: string; message?: string };
        if (typeof parsed.detail === "string" && parsed.detail.trim()) return parsed.detail.trim();
        if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message.trim();
      } catch {
        return data.trim();
      }
    }
    if (err.message?.trim()) return err.message.trim();
  }
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  return fallback;
}

type DossierTab = "scenario" | "interview" | "artifact" | "ai" | "sprints" | "grade";

function difficultyLabelVi(value?: string | null) {
  const key = (value || "").toLowerCase();
  if (key === "beginner") return "Cơ bản";
  if (key === "intermediate") return "Trung cấp";
  if (key === "advanced") return "Nâng cao";
  return value || "—";
}

function BriefBlock({ title, body }: { title: string; body?: string | null }) {
  const text = (body || "").trim();
  if (!text) return null;
  return (
    <div className="rounded-xl border border-[#d9e4ec] bg-white p-4">
      <p className="text-[11px] font-bold uppercase tracking-wide text-[#667d93]">{title}</p>
      <p className="mt-2 whitespace-pre-wrap leading-6 text-[#334e68]">{text}</p>
    </div>
  );
}

interface ReviewCaseDossierModalProps {
  isOpen: boolean;
  onClose: () => void;
  reviewRequestId: number | null;
  initialStatus?: string | null;
  onCompleted?: () => void;
  onRevisionRequested?: (reason: string) => void;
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

function resolveArtifactHtml(artifact: ArtifactSnapshotDto): string | null {
  const raw =
    artifact.htmlContent?.trim() || extractHtmlFromStructured(artifact.structuredContentJson);
  return raw ? absolutizeDocImageUrls(raw) : null;
}

function artifactCode(artifact: ArtifactSnapshotDto): string {
  return artifact.deliverableCode || artifact.templateCode || artifact.artifactType || `A-${artifact.id}`;
}

function artifactLabel(artifact: ArtifactSnapshotDto): string {
  return `${artifactCode(artifact)} · ${artifact.title}`;
}

function normalizeArtifactList(data: ReviewCaseDossierDto): ArtifactSnapshotDto[] {
  const raw = Array.isArray(data.artifacts) && data.artifacts.length > 0
    ? data.artifacts
    : data.artifact
      ? [data.artifact]
      : [];

  const byCode = new Map<string, ArtifactSnapshotDto>();
  for (const item of raw) {
    const key = artifactCode(item).toUpperCase();
    const prev = byCode.get(key);
    if (!prev) {
      byCode.set(key, item);
      continue;
    }
    const prevLen = (prev.plainTextContent?.length || 0) + (prev.htmlContent?.length || 0);
    const nextLen = (item.plainTextContent?.length || 0) + (item.htmlContent?.length || 0);
    if (item.versionNo > prev.versionNo || (item.versionNo === prev.versionNo && nextLen >= prevLen)) {
      byCode.set(key, item);
    }
  }

  return Array.from(byCode.values()).sort((a, b) => {
    const aMatch = artifactCode(a).match(/DEL-(\d+)/i);
    const bMatch = artifactCode(b).match(/DEL-(\d+)/i);
    const aNum = aMatch ? Number(aMatch[1]) : 500;
    const bNum = bMatch ? Number(bMatch[1]) : 500;
    if (aNum !== bNum) return aNum - bNum;
    return artifactLabel(a).localeCompare(artifactLabel(b), "vi");
  });
}

/** Tên gợi ý khi Save as PDF / tải file (Chrome lấy từ document.title). */
function suggestedArtifactFileName(artifact: ArtifactSnapshotDto): string {
  const code = artifactCode(artifact).replace(/[^\w.-]+/g, "_");
  const title = artifact.title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 48);
  return `${code}_${title || "artifact"}_v${artifact.versionNo}`;
}

function buildArtifactPrintDocument(artifact: ArtifactSnapshotDto, fileName: string): string {
  const html = resolveArtifactHtml(artifact);
  const body = html?.trim()
    ? html
    : `<pre style="white-space:pre-wrap;font-family:inherit">${(artifact.plainTextContent || "Không có nội dung.").replace(/</g, "&lt;")}</pre>`;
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

function downloadArtifactHtml(artifact: ArtifactSnapshotDto) {
  const fileName = suggestedArtifactFileName(artifact);
  const doc = buildArtifactPrintDocument(artifact, fileName);
  const blob = new Blob([doc], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

function printArtifact(artifact: ArtifactSnapshotDto) {
  const fileName = suggestedArtifactFileName(artifact);
  const documentHtml = buildArtifactPrintDocument(artifact, fileName);

  // Cửa sổ thật (không noopener): Chrome "Save as PDF" dùng document.title làm tên file.
  const win = window.open("", "_blank", "width=920,height=720");
  if (!win) {
    toast.alert("Trình duyệt đã chặn popup in. Cho phép popup cho trang này rồi bấm lại In / PDF.");
    return;
  }

  win.document.open();
  win.document.write(documentHtml);
  win.document.close();
  win.document.title = fileName;

  const triggerPrint = () => {
    try {
      win.focus();
      win.print();
    } catch {
      // ignore
    }
  };

  win.addEventListener("afterprint", () => {
    try {
      win.close();
    } catch {
      // ignore
    }
  });

  if (win.document.readyState === "complete") {
    setTimeout(triggerPrint, 120);
  } else {
    win.addEventListener("load", () => setTimeout(triggerPrint, 120), { once: true });
  }
}

export function ReviewCaseDossierModal({
  isOpen,
  onClose,
  reviewRequestId,
  initialStatus,
  onCompleted,
  onRevisionRequested,
}: ReviewCaseDossierModalProps) {
  const [dossier, setDossier] = useState<ReviewCaseDossierDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<DossierTab>("scenario");
  const [selectedInterviewAgentId, setSelectedInterviewAgentId] = useState<number | null>(null);
  const [selectedArtifactId, setSelectedArtifactId] = useState<number | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [overallFeedback, setOverallFeedback] = useState("");
  const [scores, setScores] = useState<Record<number, { score: string; comment: string }>>({});
  const [showRevision, setShowRevision] = useState(false);
  const [revisionReason, setRevisionReason] = useState("");

  const canGrade = useMemo(() => {
    const status = (dossier?.status || initialStatus || "").toLowerCase();
    return (
      (status.includes("accepted") || status.includes("pending")) &&
      !status.includes("revision") &&
      !status.includes("completed") &&
      !status.includes("cancelled")
    );
  }, [dossier?.status, initialStatus]);

  const artifacts = useMemo(
    () => (dossier ? normalizeArtifactList(dossier) : []),
    [dossier]
  );

  const selectedArtifact = useMemo(() => {
    if (artifacts.length === 0) return null;
    return artifacts.find((item) => item.id === selectedArtifactId) || artifacts[0];
  }, [artifacts, selectedArtifactId]);

  const interviewMessages = useMemo(() => {
    if (!dossier) return [] as ReviewInterviewMessageDto[];
    const raw =
      dossier.interviewMessages ??
      (dossier as unknown as { InterviewMessages?: ReviewInterviewMessageDto[] | null }).InterviewMessages ??
      [];
    return Array.isArray(raw) ? raw : [];
  }, [dossier]);

  const interviewStakeholders = useMemo(() => {
    const map = new Map<number, { id: number; name: string; role?: string | null; count: number }>();
    for (const msg of interviewMessages) {
      if (msg.sessionAgentId == null) continue;
      const prev = map.get(msg.sessionAgentId);
      if (prev) {
        prev.count += 1;
        continue;
      }
      map.set(msg.sessionAgentId, {
        id: msg.sessionAgentId,
        name: msg.speakerName || "Stakeholder",
        role: msg.stakeholderRole,
        count: 1,
      });
    }
    for (const msg of interviewMessages) {
      if (msg.sessionAgentId == null) continue;
      if (msg.senderType.toLowerCase() === "learner") continue;
      const row = map.get(msg.sessionAgentId);
      if (row) {
        row.name = msg.speakerName || row.name;
        row.role = msg.stakeholderRole || row.role;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [interviewMessages]);

  const activeInterviewAgent = useMemo(() => {
    if (interviewStakeholders.length === 0) return null;
    return (
      interviewStakeholders.find((item) => item.id === selectedInterviewAgentId) ||
      interviewStakeholders[0]
    );
  }, [interviewStakeholders, selectedInterviewAgentId]);

  const filteredInterviewMessages = useMemo(() => {
    if (!activeInterviewAgent) return [];
    return interviewMessages.filter((m) => m.sessionAgentId === activeInterviewAgent.id);
  }, [activeInterviewAgent, interviewMessages]);

  useEffect(() => {
    if (interviewStakeholders.length === 0) {
      setSelectedInterviewAgentId(null);
      return;
    }
    if (
      selectedInterviewAgentId == null ||
      !interviewStakeholders.some((item) => item.id === selectedInterviewAgentId)
    ) {
      setSelectedInterviewAgentId(interviewStakeholders[0].id);
    }
  }, [interviewStakeholders, selectedInterviewAgentId]);

  const loadDossier = async (id: number) => {
    setLoading(true);
    setErrorNote(null);
    try {
      const status = (initialStatus || "").toLowerCase();
      if (status.includes("pending") || !status) {
        try {
          await assessmentService.acceptReviewRequest(id);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409)) {
            throw err;
          }
        }
      }

      const data = await assessmentService.getReviewCaseDossier(id);
      setDossier(data);
      setActiveTab("scenario");
      setSelectedInterviewAgentId(null);

      const list = normalizeArtifactList(data);
      setSelectedArtifactId(list[0]?.id ?? null);

      const nextScores: Record<number, { score: string; comment: string }> = {};
      for (const criterion of data.rubricCriteria || []) {
        const aiScore = data.aiFeedback?.criterionScores?.find(
          (item) => item.rubricCriterionId === criterion.id || item.criterionCode === criterion.code
        );
        nextScores[criterion.id] = {
          score: aiScore?.score != null ? String(aiScore.score) : "",
          comment: aiScore?.comment || "",
        };
      }
      setScores(nextScores);

      const sprintHint =
        data.sprintReviews?.filter((sprint) => sprint.status === "Finalized").length > 0
          ? `Đã xem ${data.sprintReviews.filter((sprint) => sprint.status === "Finalized").length} sprint AI đã chốt. `
          : "";
      const aiHint =
        data.aiFeedback?.suggestedScore != null
          ? `AI đề xuất ${data.aiFeedback.suggestedScore}/100. `
          : "";
      setOverallFeedback(
        `${aiHint}${sprintHint}Chuyên gia xác nhận điểm cuối sau khi đối chiếu các deliverable artifact.`
      );
      // Keep "Kịch bản" first so expert reads problem/mission before artifacts.
      setActiveTab("scenario");
    } catch (err) {
      setErrorNote(formatActionError(err, "Không tải được hồ sơ thẩm định."));
      setDossier(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !reviewRequestId) return;
    void loadDossier(reviewRequestId);
  }, [isOpen, reviewRequestId, initialStatus]);

  const handleComplete = async () => {
    if (!reviewRequestId || !dossier) return;
    const criterionScores = (dossier.rubricCriteria || []).map((criterion) => {
      const entry = scores[criterion.id];
      return {
        rubricCriterionId: criterion.id,
        score: Number(entry?.score || 0),
        comment: entry?.comment || undefined,
      };
    });

    if (criterionScores.length === 0) {
      setErrorNote("Hồ sơ chưa có tiêu chí rubric để chấm.");
      setActiveTab("grade");
      return;
    }
    if (criterionScores.some((item) => Number.isNaN(item.score))) {
      setErrorNote("Điểm tiêu chí phải là số hợp lệ.");
      return;
    }
    if (overallFeedback.trim().length < 10) {
      setErrorNote("Nhận xét tổng thể cần ít nhất 10 ký tự.");
      setActiveTab("grade");
      return;
    }

    setBusy(true);
    setErrorNote(null);
    try {
      // Bảo đảm đã Accepted trước khi chốt (Pending vẫn mở được hồ sơ sau khi nhận bài).
      try {
        await assessmentService.acceptReviewRequest(reviewRequestId);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 409)) {
          throw err;
        }
      }

      await assessmentService.completeReview(reviewRequestId, {
        overallFeedback: overallFeedback.trim(),
        criterionScores,
      });
      onCompleted?.();
      onClose();
    } catch (err) {
      setErrorNote(formatActionError(err, "Không chốt được điểm chuyên gia."));
    } finally {
      setBusy(false);
    }
  };

  const handleRequestRevision = async () => {
    if (!reviewRequestId) return;
    if (revisionReason.trim().length < 10) {
      setErrorNote("Lý do làm lại cần ít nhất 10 ký tự.");
      return;
    }
    setBusy(true);
    setErrorNote(null);
    try {
      await assessmentService.requestRevision(reviewRequestId, revisionReason.trim());
      onRevisionRequested?.(revisionReason.trim());
      setShowRevision(false);
      setRevisionReason("");
      onClose();
    } catch (err) {
      setErrorNote(formatActionError(err, "Không gửi được yêu cầu làm lại."));
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen || !reviewRequestId) return null;

  const tabs: Array<{ id: DossierTab; label: string; icon: typeof FileText }> = [
    { id: "scenario", label: "Kịch bản", icon: BookOpen },
    {
      id: "interview",
      label: "Phỏng vấn",
      icon: MessagesSquare,
    },
    { id: "artifact", label: "Artifact", icon: FileText },
    { id: "ai", label: "Đánh giá AI", icon: Sparkles },
    { id: "sprints", label: "Sprint AI", icon: CheckCircle2 },
    { id: "grade", label: "Chấm điểm cuối", icon: CheckCircle2 },
  ];

  const selectedHtml = selectedArtifact ? resolveArtifactHtml(selectedArtifact) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#132d49]/50 p-4 backdrop-blur-xs">
      <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#d9e4ec] bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e9ef] bg-[#f8fafc] px-6 py-4">
          <div className="min-w-0 flex-1">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#132d49]">
              Hồ sơ chấm chuyên gia
              <Badge tone="navy">REQ-{reviewRequestId}</Badge>
            </h3>
            <p className="mt-1 max-w-3xl text-[11px] leading-5 text-[#667d93] break-words">
              {dossier?.scenarioBrief ? (
                <>
                  <span className="font-mono font-semibold text-[#2f638c]">
                    {dossier.scenarioBrief.scenarioCode}
                  </span>
                  {" · "}
                  {dossier.scenarioBrief.scenarioTitle}
                  {" · "}
                  {difficultyLabelVi(dossier.scenarioBrief.difficulty)}
                  {" · "}
                </>
              ) : null}
              {dossier?.learnerName?.trim() ||
                (dossier?.learnerId != null ? `Học viên #${dossier.learnerId}` : "Học viên —")}
              {" · "}Bài nộp #{dossier?.submissionId ?? "—"}
              {" · "}Phiên #{dossier?.sessionId ?? "—"}
              {artifacts.length > 0 ? ` · ${artifacts.length} deliverable` : ""}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#667d93] hover:bg-[#eaf1f7] hover:text-[#132d49]"
          >
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2">
            <Loader2 size={28} className="animate-spin text-[#2f638c]" />
            <span className="text-xs font-semibold text-[#667d93]">
              Đang tải các deliverable artifact và bằng chứng AI...
            </span>
          </div>
        ) : dossier ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            {dossier.requestNote && (
              <div className="border-b border-[#e2e9ef] bg-[#fffbf0] px-6 py-2.5 text-xs text-[#9b681d]">
                <span className="font-bold">Ghi chú học viên: </span>
                {dossier.requestNote}
              </div>
            )}

            <div className="flex flex-wrap border-b border-[#e2e9ef] bg-[#fafcff] px-3">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={classNames(
                      "flex items-center gap-2 border-b-2 px-3 py-3 text-xs font-bold transition-all",
                      activeTab === tab.id
                        ? "border-[#2f638c] text-[#2f638c]"
                        : "border-transparent text-[#667d93] hover:text-[#132d49]"
                    )}
                  >
                    <Icon size={14} />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              className={classNames(
                "flex-1 text-xs",
                activeTab === "interview" ? "min-h-0 overflow-hidden p-0" : "overflow-y-auto p-6"
              )}
            >
              {activeTab === "scenario" && (
                <div className="space-y-4">
                  {dossier.scenarioBrief ? (
                    <>
                      <div className="rounded-xl border border-[#2f638c]/25 bg-[#f0f6fb] p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-[#2f638c]">
                          Đọc kịch bản trước khi chấm
                        </p>
                        <h4 className="mt-1 text-sm font-bold text-[#132d49]">
                          {dossier.scenarioBrief.scenarioCode} — {dossier.scenarioBrief.scenarioTitle}
                        </h4>
                        <p className="mt-1 text-[11px] text-[#526b83]">
                          Độ khó: {difficultyLabelVi(dossier.scenarioBrief.difficulty)} · Version #
                          {dossier.scenarioBrief.scenarioVersionId}
                        </p>
                        {dossier.scenarioBrief.scenarioDescription && (
                          <p className="mt-2 whitespace-pre-wrap leading-6 text-[#334e68]">
                            {dossier.scenarioBrief.scenarioDescription}
                          </p>
                        )}
                      </div>

                      <BriefBlock title="Tóm tắt" body={dossier.scenarioBrief.summary} />
                      <BriefBlock title="Bối cảnh doanh nghiệp" body={dossier.scenarioBrief.businessContext} />
                      <BriefBlock title="Vấn đề nghiệp vụ" body={dossier.scenarioBrief.businessProblem} />
                      <BriefBlock title="Mục tiêu kinh doanh" body={dossier.scenarioBrief.businessObjectives} />
                      <BriefBlock title="Vai trò BA của learner" body={dossier.scenarioBrief.baRole} />
                      <BriefBlock title="Nhiệm vụ tổng quát" body={dossier.scenarioBrief.assignment} />
                      <BriefBlock title="Trong phạm vi (In scope)" body={dossier.scenarioBrief.inScope} />
                      <BriefBlock title="Ngoài phạm vi (Out of scope)" body={dossier.scenarioBrief.outOfScope} />
                      <BriefBlock title="Ràng buộc đã biết" body={dossier.scenarioBrief.knownConstraints} />

                      {(dossier.scenarioBrief.sprints?.length ?? 0) > 0 && (
                        <div className="rounded-xl border border-[#d9e4ec] bg-white p-4">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-[#667d93]">
                            Lộ trình nhiệm vụ theo sprint
                          </p>
                          <div className="mt-3 space-y-2.5">
                            {dossier.scenarioBrief.sprints.map((sprint) => (
                              <div
                                key={sprint.sprintNo}
                                className="rounded-lg border border-[#e2e9ef] bg-[#f8fafc] px-3 py-2.5"
                              >
                                <p className="font-bold text-[#132d49]">
                                  Sprint {sprint.sprintNo}
                                  {sprint.templateCodes ? ` · ${sprint.templateCodes}` : ""}
                                </p>
                                <p className="mt-1 whitespace-pre-wrap leading-5 text-[#334e68]">
                                  {sprint.focus || "Chưa mô tả nhiệm vụ sprint."}
                                </p>
                                <p className="mt-1 text-[11px] text-[#667d93]">
                                  Thời hạn: {sprint.durationValue}{" "}
                                  {sprint.durationUnit === "days" ? "ngày" : "tuần"}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[#d9e4ec] p-6 text-center text-[#667d93]">
                      Không tải được nội dung kịch bản cho phiên này. Vẫn có thể xem artifact và chấm điểm.
                    </div>
                  )}
                </div>
              )}

              {activeTab === "interview" && (
                <div className="flex h-full min-h-[420px]">
                  <aside className="flex w-[220px] shrink-0 flex-col border-r border-slate-200 bg-[#f8fafc]">
                    <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-slate-200 bg-white px-3.5">
                      <span className="text-xs font-extrabold text-[#132d49]">Stakeholders</span>
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-100 px-1.5 text-[11px] font-bold text-blue-800">
                        {interviewStakeholders.length}
                      </span>
                    </div>
                    <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
                      {interviewStakeholders.length === 0 ? (
                        <p className="px-2 py-4 text-center text-[11px] text-[#667d93]">
                          Chưa có stakeholder trong transcript.
                        </p>
                      ) : (
                        interviewStakeholders.map((agent) => {
                          const selected = activeInterviewAgent?.id === agent.id;
                          return (
                            <button
                              key={agent.id}
                              type="button"
                              onClick={() => setSelectedInterviewAgentId(agent.id)}
                              className={classNames(
                                "flex w-full items-center gap-2.5 rounded-xl p-2.5 text-left transition-all",
                                selected
                                  ? "border border-blue-300 border-l-4 border-l-[#1d4ed8] bg-blue-50/90 shadow-2xs"
                                  : "border border-slate-200/80 bg-white hover:border-blue-200 hover:bg-slate-50"
                              )}
                            >
                              <Avatar
                                name={agent.name}
                                size="sm"
                                status={<AvatarStatusDot variant="success" label="Trong phiên" />}
                              />
                              <div className="min-w-0 flex-1">
                                <div
                                  className={classNames(
                                    "truncate text-xs font-bold",
                                    selected ? "text-[#102a43]" : "text-slate-800"
                                  )}
                                >
                                  {agent.name}
                                </div>
                                <div
                                  className={classNames(
                                    "truncate text-[11px] font-medium",
                                    selected ? "text-[#1d4ed8]" : "text-slate-500"
                                  )}
                                >
                                  {agent.role || "Stakeholder"}
                                </div>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </aside>

                  <section className="flex min-w-0 flex-1 flex-col bg-white">
                    {activeInterviewAgent ? (
                      <>
                        <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Avatar
                              name={activeInterviewAgent.name}
                              size="sm"
                              status={<AvatarStatusDot variant="success" label="Trong phiên" />}
                            />
                            <div className="flex min-w-0 items-center gap-2">
                              <h2 className="truncate text-sm font-bold text-[#132d49]">
                                {activeInterviewAgent.name}
                              </h2>
                              <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
                                {activeInterviewAgent.role || "Stakeholder"}
                              </span>
                            </div>
                          </div>
                          <div className="hidden sm:flex">
                            <StatusDot variant="neutral" label="Chỉ xem transcript" />
                          </div>
                        </div>

                        <div className="flex-1 space-y-3.5 overflow-y-auto bg-[#f4f7fb] p-4">
                          {filteredInterviewMessages.length === 0 ? (
                            <div className="flex h-full items-center justify-center text-center text-[12px] text-[#667d93]">
                              Chưa có tin nhắn với {activeInterviewAgent.name}.
                            </div>
                          ) : (
                            filteredInterviewMessages.map((msg) => {
                              const isLearner = msg.senderType.toLowerCase() === "learner";
                              return (
                                <div
                                  key={msg.id}
                                  className={classNames(
                                    "flex flex-col",
                                    isLearner ? "items-end" : "items-start"
                                  )}
                                >
                                  <div className="flex items-center gap-2 px-1 text-[11px] font-medium text-slate-600">
                                    <span>
                                      {isLearner
                                        ? "Bạn (BA)"
                                        : msg.speakerName || activeInterviewAgent.name}
                                    </span>
                                    <span>·</span>
                                    <span>{formatChatTime(msg.createdAt)}</span>
                                  </div>
                                  <div
                                    className={classNames(
                                      "mt-1 max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-5 sm:max-w-[75%]",
                                      isLearner
                                        ? "rounded-br-xs bg-[#1d4ed8] text-white shadow-sm"
                                        : "rounded-bl-xs border border-slate-200/90 bg-white text-slate-800 shadow-xs"
                                    )}
                                  >
                                    <p
                                      className={classNames(
                                        "whitespace-pre-wrap",
                                        isLearner ? "font-medium text-white" : "text-slate-800"
                                      )}
                                    >
                                      {msg.content}
                                    </p>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>

                        <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-2 text-[11px] text-[#667d93]">
                          Transcript phỏng vấn phiên #{dossier.sessionId} · {filteredInterviewMessages.length}{" "}
                          tin với {activeInterviewAgent.name}
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-1 items-center justify-center p-8 text-center text-[12px] text-[#667d93]">
                        Phiên này chưa có tin nhắn phỏng vấn stakeholder.
                      </div>
                    )}
                  </section>
                </div>
              )}

              {activeTab === "artifact" && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#d9e4ec] bg-[#f8fafc] p-3">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#667d93]">
                      Chọn deliverable để chấm ({artifacts.length})
                    </p>
                    {artifacts.length === 0 ? (
                      <p className="text-[#667d93]">Phiên này chưa có artifact.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {artifacts.map((item) => {
                          const active = selectedArtifact?.id === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setSelectedArtifactId(item.id)}
                              className={classNames(
                                "rounded-lg border px-3 py-2 text-left transition",
                                active
                                  ? "border-[#2f638c] bg-[#2f638c] text-white shadow-sm"
                                  : "border-[#d9e4ec] bg-white text-[#132d49] hover:border-[#9bb4c9]"
                              )}
                            >
                              <div className={classNames("font-mono text-[11px] font-bold", active ? "text-white" : "text-[#2f638c]")}>
                                {artifactCode(item)}
                              </div>
                              <div className={classNames("mt-0.5 max-w-[180px] truncate text-[11px]", active ? "text-white/90" : "text-[#526b83]")}>
                                {item.title}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {selectedArtifact ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f0f4f8] px-3 py-2.5">
                        <div>
                          <p className="font-bold text-[#132d49]">{artifactLabel(selectedArtifact)}</p>
                          <p className="text-[11px] text-[#667d93]">
                            {selectedArtifact.artifactType} · phiên bản {selectedArtifact.versionNo}
                            {selectedHtml ? " · TipTap HTML" : " · plain text"}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => downloadArtifactHtml(selectedArtifact)}
                          >
                            <Download size={14} />
                            <span className="ml-1.5">Tải HTML</span>
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => printArtifact(selectedArtifact)}
                          >
                            <Printer size={14} />
                            <span className="ml-1.5">In / PDF</span>
                          </Button>
                        </div>
                      </div>
                      {selectedHtml ? (
                        <div
                          className="artifact-preview prose prose-sm max-w-none rounded-xl border border-[#d9e4ec] bg-white p-5 leading-relaxed text-[#334e68] [&_h1]:mb-3 [&_h1]:text-lg [&_h1]:font-bold [&_h1]:text-[#132d49] [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-[#132d49] [&_p]:mb-2 [&_table]:w-full [&_td]:border [&_td]:border-[#e2e9ef] [&_td]:p-2 [&_th]:border [&_th]:border-[#e2e9ef] [&_th]:bg-[#f8fafc] [&_th]:p-2"
                          dangerouslySetInnerHTML={{ __html: selectedHtml }}
                        />
                      ) : (
                        <pre className="whitespace-pre-wrap rounded-xl border border-[#d9e4ec] p-4 font-sans leading-relaxed text-[#334e68]">
                          {selectedArtifact.plainTextContent || "Không có nội dung văn bản."}
                        </pre>
                      )}
                    </div>
                  ) : (
                    <p className="text-[#667d93]">Chọn một deliverable ở trên để xem nội dung.</p>
                  )}
                </div>
              )}

              {activeTab === "ai" && (
                <div className="space-y-3">
                  {dossier.aiFeedback ? (
                    <>
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
                        <p className="font-bold">
                          Điểm AI đề xuất: {dossier.aiFeedback.suggestedScore ?? "—"} / 100
                          {dossier.aiFeedback.confidence != null
                            ? ` · Độ tin cậy ${dossier.aiFeedback.confidence}`
                            : ""}
                        </p>
                        <p className="mt-2 leading-5">{dossier.aiFeedback.overallFeedback}</p>
                      </div>
                      {(dossier.aiFeedback.criterionScores || []).map((item) => (
                        <div
                          key={`${item.rubricCriterionId}-${item.criterionCode}`}
                          className="rounded-xl border border-[#d9e4ec] p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#132d49]">
                              {item.criterionCode} · {item.criterionName}
                            </span>
                            <span className="font-mono font-bold text-[#2f638c]">
                              {item.score}/{item.maxScore}
                            </span>
                          </div>
                          <p className="mt-1 text-[#667d93]">{item.comment}</p>
                        </div>
                      ))}
                    </>
                  ) : (
                    <p className="text-[#667d93]">Chưa có đánh giá AI Practice cho bài nộp này.</p>
                  )}
                </div>
              )}

              {activeTab === "sprints" && (
                <div className="space-y-3">
                  {(dossier.sprintReviews || []).length === 0 ? (
                    <p className="text-[#667d93]">Phiên này chưa có SessionSprintReviews.</p>
                  ) : (
                    dossier.sprintReviews.map((sprint) => {
                      const brief = dossier.scenarioBrief?.sprints?.find(
                        (item) => item.sprintNo === sprint.sprintNo
                      );
                      const finalized = (sprint.status || "").toLowerCase() === "finalized";
                      const notes = sprint.improvementNotes || [];
                      const approved = sprint.approvedPoints || [];
                      const questions = sprint.challengeQuestions || [];
                      return (
                        <div key={sprint.sprintNo} className="rounded-xl border border-[#d9e4ec] p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-mono text-[10px] font-bold uppercase tracking-wide text-[#667d93]">
                                Sprint {sprint.sprintNo} · Đánh giá artifact
                              </p>
                              <p className="mt-0.5 font-bold text-[#132d49]">
                                {brief?.focus
                                  ? `Sprint ${sprint.sprintNo}: ${brief.focus}`
                                  : `Sprint ${sprint.sprintNo}`}
                              </p>
                              {brief?.templateCodes ? (
                                <p className="mt-1 text-[11px] text-[#667d93]">
                                  Deliverable: {brief.templateCodes}
                                </p>
                              ) : null}
                            </div>
                            <Badge tone={finalized ? "green" : "amber"}>
                              {finalized ? "Finalized" : sprint.status}
                              {sprint.score != null ? ` · ${Number(sprint.score).toFixed(1)}` : ""}
                            </Badge>
                          </div>

                          {(sprint.score != null || sprint.decision || sprint.digest) && (
                            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[11px] leading-5 text-emerald-950">
                              {sprint.score != null && (
                                <p>
                                  Điểm: <strong>{Number(sprint.score).toFixed(1)}</strong>
                                </p>
                              )}
                              {sprint.decision && (
                                <p className="mt-0.5">Quyết định: {sprint.decision}</p>
                              )}
                              {sprint.digest && (
                                <p className="mt-1 whitespace-pre-wrap">{sprint.digest}</p>
                              )}
                            </div>
                          )}

                          <div className="mt-3 rounded-xl border border-[#e2e9ef] bg-white p-3 text-[11px] leading-5 text-[#132d49]">
                            <p className="font-bold">
                              {sprint.chairSpeakerName || "Hội đồng AI"} · Nhận xét
                            </p>
                            <p className="mt-1.5 whitespace-pre-wrap text-[#334e68]">
                              {sprint.chairReply || "Chưa có nhận xét hội đồng cho sprint này."}
                            </p>
                          </div>

                          {approved.length > 0 && (
                            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] leading-5 text-emerald-950">
                              <p className="font-bold">Điểm đã đạt / được ghi nhận</p>
                              <ul className="mt-1.5 list-disc pl-4">
                                {approved.map((point) => (
                                  <li key={point}>{point}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {notes.length > 0 && (
                            <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-[11px] leading-5 text-sky-950">
                              <p className="font-bold">Điểm yếu & hướng cải thiện</p>
                              <ul className="mt-1.5 list-disc pl-4">
                                {notes.map((note) => (
                                  <li key={note}>{note}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {questions.length > 0 && (
                            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-950">
                              <p className="font-bold">Câu hỏi phản biện hội đồng</p>
                              <ul className="mt-1.5 list-disc pl-4">
                                {questions.map((question) => (
                                  <li key={question}>{question}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {activeTab === "grade" && (
                <div className="space-y-4">
                  <p className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-950">
                    Điểm cuối do chuyên gia chốt sau khi đối chiếu các deliverable artifact và đánh giá AI. Hệ thống
                    không ghi đè bằng điểm AI.
                  </p>
                  {(dossier.rubricCriteria || []).map((criterion) => (
                    <div key={criterion.id} className="rounded-xl border border-[#d9e4ec] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#132d49]">
                          {criterion.code} · {criterion.name}
                        </span>
                        <span className="text-[10px] text-[#667d93]">
                          Trọng số {formatWeightPercent(criterion.weight)} · Tối đa{" "}
                          {criterion.maxScore}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-5 text-[#667d93]">{criterion.description}</p>
                      <div className="mt-3 grid items-start gap-2 sm:grid-cols-[112px_1fr]">
                        <input
                          type="number"
                          min={0}
                          max={Number(criterion.maxScore)}
                          step="0.1"
                          value={scores[criterion.id]?.score ?? ""}
                          onChange={(event) =>
                            setScores((prev) => ({
                              ...prev,
                              [criterion.id]: {
                                score: event.target.value,
                                comment: prev[criterion.id]?.comment || "",
                              },
                            }))
                          }
                          className="h-9 rounded-xl border border-slate/20 px-3 py-2 font-mono text-xs text-navy"
                          disabled={!canGrade}
                        />
                        <textarea
                          rows={4}
                          value={scores[criterion.id]?.comment ?? ""}
                          onChange={(event) =>
                            setScores((prev) => ({
                              ...prev,
                              [criterion.id]: {
                                score: prev[criterion.id]?.score || "",
                                comment: event.target.value,
                              },
                            }))
                          }
                          placeholder="Nhận xét tiêu chí"
                          className="min-h-[5.5rem] w-full resize-y rounded-xl border border-slate/20 px-3 py-2 text-[11px] leading-5 text-navy whitespace-pre-wrap break-words"
                          disabled={!canGrade}
                        />
                      </div>
                    </div>
                  ))}
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-[#132d49]">Nhận xét tổng thể</label>
                    <textarea
                      rows={4}
                      value={overallFeedback}
                      onChange={(event) => setOverallFeedback(event.target.value)}
                      className="w-full rounded-xl border border-slate/20 px-3 py-2 text-[11px] leading-5 text-navy whitespace-pre-wrap break-words"
                      disabled={!canGrade}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-[#e2e9ef] bg-[#f8fafc] px-6 py-3">
              {showRevision && canGrade ? (
                <div className="mb-3 space-y-2">
                  <label className="block text-xs font-bold text-[#132d49]">Lý do yêu cầu làm lại</label>
                  <textarea
                    rows={3}
                    value={revisionReason}
                    onChange={(e) => setRevisionReason(e.target.value)}
                    className="w-full rounded-xl border border-slate/20 px-3 py-2 text-xs text-navy"
                    placeholder="Chỉ rõ phần học viên cần sửa trước khi nộp lại..."
                  />
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <div className="text-[11px] text-[#667d93]">
                  {errorNote ? (
                    <span className="flex items-center gap-1 font-semibold text-rose-700">
                      <AlertCircle size={13} /> {errorNote}
                    </span>
                  ) : (
                    "Chọn từng DEL ở tab Artifact để đọc toàn bộ bài nộp trước khi chốt điểm."
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={onClose}>
                    Đóng
                  </Button>
                  {canGrade && !showRevision && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => setShowRevision(true)}
                      className="border-[#f0c4c4] text-[#a03d3d]"
                    >
                      <RotateCcw size={14} />
                      <span className="ml-1.5">Yêu cầu làm lại</span>
                    </Button>
                  )}
                  {canGrade && showRevision && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleRequestRevision()}
                      className="bg-[#a03d3d] hover:bg-[#883232]"
                    >
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                      <span className="ml-1.5">Gửi yêu cầu làm lại</span>
                    </Button>
                  )}
                  {canGrade && !showRevision && (
                    <Button size="sm" disabled={busy} onClick={() => void handleComplete()}>
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                      <span className="ml-1.5">Chốt điểm chuyên gia</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
            <AlertCircle size={24} className="text-rose-600" />
            <p className="text-sm font-bold text-navy">{errorNote || "Không có hồ sơ."}</p>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Đóng
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
