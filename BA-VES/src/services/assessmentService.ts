import { apiClient } from "./apiClient";

export interface BabokTaskDto {
  id: number;
  knowledgeAreaCode: string;
  knowledgeAreaName: string;
  code: string;
  name: string;
  purpose: string | null;
  description: string | null;
  babokVersion: string;
  displayOrder: number;
}

export interface RubricCriterionDetailDto {
  id: number;
  rubricId: number;
  babokTaskId: number;
  babokTaskCode: string | null;
  babokTaskName: string | null;
  code: string;
  name: string;
  description: string;
  weight: number;
  maxScore: number;
  evidenceGuidance: string | null;
  displayOrder: number;
  isRequired: boolean;
}

export interface RubricDetailDto {
  id: number;
  scenarioVersionId: number;
  createdByUserId: number;
  name: string;
  version: number;
  description: string | null;
  status: "Draft" | "Published" | "Archived" | number;
  createdAt: string;
  updatedAt: string | null;
  criteria: RubricCriterionDetailDto[];
}

export interface RubricCriterionInputPayload {
  babokTaskId: number;
  code: string;
  name: string;
  description: string;
  weight: number;
  maxScore: number;
  evidenceGuidance?: string | null;
  displayOrder?: number;
  isRequired?: boolean;
}

export interface CreateRubricPayload {
  scenarioVersionId: number;
  name: string;
  description?: string | null;
  publishImmediately?: boolean;
  criteria: RubricCriterionInputPayload[];
}

export interface UpdateRubricPayload {
  name: string;
  description?: string | null;
  criteria: RubricCriterionInputPayload[];
}

export interface AIFeedbackCriterionScoreDto {
  rubricCriterionId: number;
  criterionCode: string;
  criterionName: string;
  score: number;
  maxScore: number;
  comment: string | null;
  evidenceSnippet: string | null;
  babokTaskId?: number | null;
  babokTaskCode?: string | null;
  knowledgeAreaCode?: string | null;
  knowledgeAreaName?: string | null;
}

export interface AIPracticeFeedbackDto {
  id: number;
  submissionId: number;
  status: string;
  suggestedScore: number | null;
  confidence: number | null;
  overallFeedback: string | null;
  criterionScores: AIFeedbackCriterionScoreDto[];
  evaluatedAt: string;
  strengths?: string[];
  weaknesses?: string[];
}

export interface ReviewRequestDto {
  id: number;
  submissionId: number;
  learnerId: number;
  assignedReviewerId: number | null;
  requestNote: string | null;
  status: "Pending" | "Accepted" | "Completed" | "Rejected" | string;
  requestedAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  learnerName?: string | null;
}

export interface HumanReviewCriterionScoreDto {
  rubricCriterionId: number;
  criterionCode: string;
  criterionName: string;
  score: number;
  maxScore: number;
  comment: string | null;
  babokTaskId?: number | null;
  babokTaskCode?: string | null;
  knowledgeAreaCode?: string | null;
  knowledgeAreaName?: string | null;
}

export interface HumanReviewDto {
  id: number;
  submissionId: number;
  rubricId: number;
  reviewerId: number;
  finalScore: number;
  overallFeedback: string | null;
  criterionScores: HumanReviewCriterionScoreDto[];
  reviewedAt: string;
}

export interface ArtifactSnapshotDto {
  id: number;
  title: string;
  artifactType: string;
  versionNo: number;
  plainTextContent?: string | null;
  structuredContentJson?: string | null;
  templateCode?: string | null;
  deliverableCode?: string | null;
  htmlContent?: string | null;
}

export interface PlanSnapshotDto {
  objective?: string | null;
  approach?: string | null;
  expectedOutputs?: string | null;
  source?: string | null;
  sourceArtifactId?: number | null;
}

export interface AnalysisItemSnapshotDto {
  id: number;
  code: string;
  title: string;
  itemType: string;
  status: string;
  description?: string | null;
}

export interface ReviewRubricCriterionDto {
  id: number;
  code: string;
  name: string;
  description: string;
  weight: number;
  maxScore: number;
}

export interface SprintReviewEvidenceDto {
  sprintNo: number;
  status: string;
  score?: number | null;
  decision?: string | null;
  digest?: string | null;
  challengeQuestions: string[];
  chairSpeakerName?: string | null;
  chairReply?: string | null;
  improvementNotes?: string[];
  approvedPoints?: string[];
}

export interface ReviewScenarioSprintBriefDto {
  sprintNo: number;
  focus: string;
  templateCodes?: string | null;
  durationValue: number;
  durationUnit: string;
}

export interface ReviewScenarioBriefDto {
  scenarioVersionId: number;
  scenarioCode: string;
  scenarioTitle: string;
  scenarioDescription?: string | null;
  difficulty: string;
  summary?: string | null;
  businessContext: string;
  businessProblem: string;
  businessObjectives: string;
  baRole: string;
  assignment?: string | null;
  inScope?: string | null;
  outOfScope?: string | null;
  knownConstraints?: string | null;
  sprints: ReviewScenarioSprintBriefDto[];
}

export interface ReviewCaseDossierDto {
  reviewRequestId: number;
  submissionId: number;
  sessionId: number;
  learnerId: number;
  learnerName?: string | null;
  status: string;
  requestNote: string | null;
  requestedAt: string;
  artifact: ArtifactSnapshotDto;
  artifacts: ArtifactSnapshotDto[];
  plan?: PlanSnapshotDto | null;
  analysisItems?: AnalysisItemSnapshotDto[];
  aiFeedback?: AIPracticeFeedbackDto | null;
  sprintReviews: SprintReviewEvidenceDto[];
  rubricCriteria: ReviewRubricCriterionDto[];
  scenarioBrief?: ReviewScenarioBriefDto | null;
  interviewMessages?: ReviewInterviewMessageDto[] | null;
}

export interface ReviewInterviewMessageDto {
  id: number;
  senderType: string;
  speakerName: string;
  stakeholderRole?: string | null;
  sessionAgentId?: number | null;
  content: string;
  createdAt: string;
}

export interface FinalSubmissionReportDto {
  submissionId: number;
  sessionId: number;
  status: string;
  aiFeedback?: AIPracticeFeedbackDto | null;
  expertReview?: HumanReviewDto | null;
  finalScore: number | null;
  submittedAt: string;
  finalizedAt: string | null;
  sprintReviews?: SprintReviewEvidenceDto[];
}

export interface CompetencySessionScoreDto {
  sessionId: number;
  scenarioVersionId: number;
  attemptNo: number;
  status: string;
  startedAt: string;
  completedAt?: string | null;
  latestSubmissionId?: number | null;
  aiSuggestedScore?: number | null;
  expertFinalScore?: number | null;
  sprintAverageScore?: number | null;
  displayScore?: number | null;
  scenarioDifficulty?: string | null;
  difficultyFactor?: number | null;
  adjustedScore?: number | null;
  mixWeight?: number | null;
}

export interface CompetencyKnowledgeAreaDto {
  code: string;
  name: string;
  averageScore?: number | null;
  evidenceCount: number;
  description?: string | null;
  taskCodes?: string[] | null;
}

export interface CompetencyProgressDto {
  totalSessions: number;
  completedSessions: number;
  averageDisplayScore?: number | null;
  sessions: CompetencySessionScoreDto[];
  knowledgeAreas: CompetencyKnowledgeAreaDto[];
  averageRawScore?: number | null;
  scoreModel?: string | null;
}

export interface UpsertBabokTaskPayload {
  knowledgeAreaCode: string;
  knowledgeAreaName: string;
  code: string;
  name: string;
  purpose?: string | null;
  description?: string | null;
  babokVersion?: string;
  displayOrder: number;
}

export const BABOK_TASK_PAGE_SIZE = 6;

export const assessmentService = {
  // 1. BABOK Tasks & Rubrics
  async getBabokTasks(): Promise<BabokTaskDto[]> {
    return apiClient.get<BabokTaskDto[]>("/api/babok-tasks");
  },

  async listBabokTasks(opts?: {
    search?: string;
    knowledgeArea?: string;
    page?: number;
    pageSize?: number;
  }) {
    const params = new URLSearchParams();
    if (opts?.search?.trim()) params.set("search", opts.search.trim());
    if (opts?.knowledgeArea) params.set("knowledgeArea", opts.knowledgeArea);
    params.set("page", String(opts?.page ?? 1));
    params.set("pageSize", String(opts?.pageSize ?? BABOK_TASK_PAGE_SIZE));
    return apiClient.getPaged<BabokTaskDto>(`/api/babok-tasks?${params.toString()}`);
  },

  async createBabokTask(payload: UpsertBabokTaskPayload): Promise<BabokTaskDto> {
    return apiClient.post<BabokTaskDto>("/api/babok-tasks", payload);
  },

  async updateBabokTask(id: number, payload: UpsertBabokTaskPayload): Promise<BabokTaskDto> {
    return apiClient.put<BabokTaskDto>(`/api/babok-tasks/${id}`, payload);
  },

  async deleteBabokTask(id: number): Promise<void> {
    await apiClient.delete<void>(`/api/babok-tasks/${id}`);
  },

  async getRubrics(scenarioVersionId?: number): Promise<RubricDetailDto[]> {
    const qs = scenarioVersionId ? `?scenarioVersionId=${scenarioVersionId}` : "";
    return apiClient.get<RubricDetailDto[]>(`/api/rubrics${qs}`);
  },

  async getRubricById(id: number): Promise<RubricDetailDto> {
    return apiClient.get<RubricDetailDto>(`/api/rubrics/${id}`);
  },

  // POST /api/rubrics: Giảng viên / Quản trị viên tạo mới bộ tiêu chí Rubric
  async createRubric(payload: CreateRubricPayload): Promise<RubricDetailDto> {
    return apiClient.post<RubricDetailDto>("/api/rubrics", payload);
  },

  // PUT /api/rubrics/{id}: Giảng viên / Quản trị viên cập nhật bộ tiêu chí Rubric (Draft)
  async updateRubric(id: number, payload: UpdateRubricPayload): Promise<RubricDetailDto> {
    return apiClient.put<RubricDetailDto>(`/api/rubrics/${id}`, payload);
  },

  // POST /api/rubrics/{id}/publish: Giảng viên / Quản trị viên phát hành Rubric
  async publishRubric(id: number): Promise<RubricDetailDto> {
    return apiClient.post<RubricDetailDto>(`/api/rubrics/${id}/publish`);
  },

  // 2. Chấm điểm tự động bằng AI (AI Assessor)
  async evaluateSubmission(submissionId: number): Promise<AIPracticeFeedbackDto> {
    return apiClient.post<AIPracticeFeedbackDto>(`/api/submissions/${submissionId}/evaluate`);
  },

  async getAiFeedback(submissionId: number): Promise<AIPracticeFeedbackDto> {
    return apiClient.get<AIPracticeFeedbackDto>(`/api/submissions/${submissionId}/ai-feedback`);
  },

  // 3. Yêu cầu Chuyên gia / Giảng viên chấm điểm (Human Review)
  async requestReview(submissionId: number, requestNote?: string): Promise<ReviewRequestDto> {
    return apiClient.post<ReviewRequestDto>(`/api/submissions/${submissionId}/review-requests`, {
      requestNote,
    });
  },

  async getReviewRequests(scope?: "queue" | "mine" | string): Promise<ReviewRequestDto[]> {
    const qs = scope ? `?scope=${encodeURIComponent(scope)}` : "";
    return apiClient.get<ReviewRequestDto[]>(`/api/review-requests${qs}`);
  },

  async acceptReviewRequest(id: number): Promise<void> {
    return apiClient.post<void>(`/api/review-requests/${id}/accept`);
  },

  // GET /api/review-requests/{id}/case: Lấy hồ sơ kiểm thử nghiệp vụ (Case Dossier) để chấm bài
  async getReviewCaseDossier(id: number): Promise<ReviewCaseDossierDto> {
    return apiClient.get<ReviewCaseDossierDto>(`/api/review-requests/${id}/case`);
  },

  async completeReview(
    id: number,
    payload: {
      overallFeedback: string;
      criterionScores: { rubricCriterionId: number; score: number; comment?: string }[];
    }
  ): Promise<HumanReviewDto> {
    return apiClient.post<HumanReviewDto>(`/api/review-requests/${id}/complete`, payload);
  },

  async requestRevision(id: number, reason: string): Promise<ReviewRequestDto> {
    return apiClient.post<ReviewRequestDto>(`/api/review-requests/${id}/request-revision`, {
      reason,
    });
  },

  // 4. Báo cáo tổng hợp đánh giá
  async getFinalReport(submissionId: number): Promise<FinalSubmissionReportDto> {
    return apiClient.get<FinalSubmissionReportDto>(`/api/submissions/${submissionId}/report`);
  },

  async getCompetencyProgress(): Promise<CompetencyProgressDto> {
    return apiClient.get<CompetencyProgressDto>("/api/me/competency-progress");
  },
};
