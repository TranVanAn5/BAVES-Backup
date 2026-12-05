namespace BAVES.Api.Modules.Assessment.Models.DTOs;

public sealed record ReviewRequestDto(
    int Id,
    int SubmissionId,
    int LearnerId,
    int? AssignedReviewerId,
    string? RequestNote,
    string Status,
    DateTimeOffset RequestedAt,
    DateTimeOffset? AcceptedAt,
    DateTimeOffset? CompletedAt,
    string? LearnerName = null
);

public sealed record ArtifactSnapshotDto(
    int Id,
    string Title,
    string ArtifactType,
    int VersionNo,
    string? PlainTextContent,
    string? StructuredContentJson,
    string? TemplateCode = null,
    string? DeliverableCode = null,
    string? HtmlContent = null
);

public sealed record PlanSnapshotDto(
    string? Objective,
    string? Approach,
    string? ExpectedOutputs,
    string? Source = null,
    int? SourceArtifactId = null
);

public sealed record AnalysisItemSnapshotDto(
    int Id,
    string Code,
    string Title,
    string ItemType,
    string Status,
    string? Description
);

public sealed record EvidenceSnapshotDto(
    int LinkId,
    int MessageId,
    string ItemTitle,
    string? RelationshipType
);

public sealed record HumanReviewCriterionScoreDto(
    int RubricCriterionId,
    string CriterionCode,
    string CriterionName,
    decimal Score,
    decimal MaxScore,
    string? Comment,
    int? BabokTaskId = null,
    string? BabokTaskCode = null,
    string? KnowledgeAreaCode = null,
    string? KnowledgeAreaName = null
);

public sealed record HumanReviewDto(
    int Id,
    int SubmissionId,
    int RubricId,
    int ReviewerId,
    decimal FinalScore,
    string? OverallFeedback,
    IReadOnlyList<HumanReviewCriterionScoreDto> CriterionScores,
    DateTimeOffset ReviewedAt
);

public sealed record ReviewRubricCriterionDto(
    int Id,
    string Code,
    string Name,
    string Description,
    decimal Weight,
    decimal MaxScore
);

public sealed record SprintReviewEvidenceDto(
    int SprintNo,
    string Status,
    decimal? Score,
    string? Decision,
    string? Digest,
    IReadOnlyList<string> ChallengeQuestions,
    string? ChairSpeakerName = null,
    string? ChairReply = null,
    IReadOnlyList<string>? ImprovementNotes = null,
    IReadOnlyList<string>? ApprovedPoints = null
);

public sealed record ReviewScenarioSprintBriefDto(
    int SprintNo,
    string Focus,
    string? TemplateCodes,
    int DurationValue,
    string DurationUnit
);

/// <summary>
/// Brief kịch bản để chuyên gia đọc vấn đề / nhiệm vụ trước khi chấm hồ sơ learner.
/// </summary>
public sealed record ReviewScenarioBriefDto(
    int ScenarioVersionId,
    string ScenarioCode,
    string ScenarioTitle,
    string? ScenarioDescription,
    string Difficulty,
    string? Summary,
    string BusinessContext,
    string BusinessProblem,
    string BusinessObjectives,
    string BARole,
    string? Assignment,
    string? InScope,
    string? OutOfScope,
    string? KnownConstraints,
    IReadOnlyList<ReviewScenarioSprintBriefDto> Sprints
);

public sealed record ReviewInterviewMessageDto(
    int Id,
    string SenderType,
    string SpeakerName,
    string? StakeholderRole,
    int? SessionAgentId,
    string Content,
    DateTimeOffset CreatedAt
);

public sealed record ReviewCaseDossierDto(
    int ReviewRequestId,
    int SubmissionId,
    int SessionId,
    int LearnerId,
    string Status,
    string? RequestNote,
    DateTimeOffset RequestedAt,
    ReviewScenarioBriefDto? ScenarioBrief,
    IReadOnlyList<ReviewInterviewMessageDto> InterviewMessages,
    ArtifactSnapshotDto Artifact,
    IReadOnlyList<ArtifactSnapshotDto> Artifacts,
    PlanSnapshotDto? Plan,
    IReadOnlyList<AnalysisItemSnapshotDto> AnalysisItems,
    AIPracticeFeedbackDto? AIFeedback,
    IReadOnlyList<SprintReviewEvidenceDto> SprintReviews,
    IReadOnlyList<ReviewRubricCriterionDto> RubricCriteria,
    string? LearnerName = null
);

public sealed record FinalSubmissionReportDto(
    int SubmissionId,
    int SessionId,
    string Status,
    AIPracticeFeedbackDto? AIFeedback,
    HumanReviewDto? ExpertReview,
    decimal? FinalScore,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? FinalizedAt,
    IReadOnlyList<SprintReviewEvidenceDto> SprintReviews
);

public sealed record CompetencySessionScoreDto(
    int SessionId,
    int ScenarioVersionId,
    int AttemptNo,
    string Status,
    DateTimeOffset StartedAt,
    DateTimeOffset? CompletedAt,
    int? LatestSubmissionId,
    decimal? AiSuggestedScore,
    decimal? ExpertFinalScore,
    decimal? SprintAverageScore,
    decimal? DisplayScore,
    string? ScenarioDifficulty = null,
    decimal? DifficultyFactor = null,
    decimal? AdjustedScore = null,
    decimal? MixWeight = null
);

public sealed record CompetencyKnowledgeAreaDto(
    string Code,
    string Name,
    decimal? AverageScore,
    int EvidenceCount,
    string? Description = null,
    IReadOnlyList<string>? TaskCodes = null
);

public sealed record CompetencyProgressDto(
    int TotalSessions,
    int CompletedSessions,
    decimal? AverageDisplayScore,
    IReadOnlyList<CompetencySessionScoreDto> Sessions,
    IReadOnlyList<CompetencyKnowledgeAreaDto> KnowledgeAreas,
    decimal? AverageRawScore = null,
    string ScoreModel = "difficulty-adjusted-v1"
);
