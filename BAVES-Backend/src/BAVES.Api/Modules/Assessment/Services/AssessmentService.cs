using System.Text.Json;
using System.Text.RegularExpressions;
using BAVES.Api.Modules.Analysis.Repositories.Interfaces;
using BAVES.Api.Modules.Artifact.Models.Entities;
using BAVES.Api.Modules.Artifact.Models.Enums;
using BAVES.Api.Modules.Artifact.Repositories.Interfaces;
using BAVES.Api.Modules.Assessment.Models.DTOs;
using BAVES.Api.Modules.Assessment.Models.Entities;
using BAVES.Api.Modules.Assessment.Models.Enums;
using BAVES.Api.Modules.Assessment.Models.Requests;
using BAVES.Api.Modules.Assessment.Repositories.Interfaces;
using BAVES.Api.Modules.Assessment.Services.Interfaces;
using BAVES.Api.Modules.Commerce.Services.Interfaces;
using BAVES.Api.Modules.Identity.Models.Enums;
using BAVES.Api.Modules.Identity.Services.Interfaces;
using BAVES.Api.Modules.Notifications.Models.Enums;
using BAVES.Api.Modules.Notifications.Services.Interfaces;
using BAVES.Api.Modules.Planning.Repositories.Interfaces;
using BAVES.Api.Modules.Training.Repositories.Interfaces;
using BAVES.Api.Modules.Scenario.Data;
using BAVES.Api.Modules.Scenario.Models.Enums;
using BAVES.Api.Modules.Scenario.Services.Interfaces;
using BAVES.Api.Modules.Simulation.Data;
using BAVES.Api.Modules.Simulation.Services.Interfaces;
using BAVES.Api.Shared.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace BAVES.Api.Modules.Assessment.Services;

public sealed class AssessmentService(
    IAssessmentRepository assessmentRepository,
    IArtifactRepository artifactRepository,
    ISimulationSessionService simulationSessionService,
    IAnalysisItemRepository analysisItemRepository,
    IPlanningRepository _planningRepository,
    IAiRuntimeClient aiRuntimeClient,
    ScenarioDbContext scenarioDb,
    SimulationDbContext simulationDb,
    IUserService? userService = null,
    IEntitlementService? entitlementService = null,
    INotificationPublisher? notificationPublisher = null,
    IAssignmentRepository? assignmentRepository = null,
    ICohortRepository? cohortRepository = null,
    ISprintSimulationService? sprintSimulationService = null
) : IAssessmentService
{
    // Beginner-only mastery must not equal Advanced mastery on the competency profile.
    // Factor scales the session score; MixWeight raises Advanced influence in a mixed history.
    private static readonly IReadOnlyDictionary<string, (decimal Factor, decimal MixWeight)> DifficultyScale =
        new Dictionary<string, (decimal Factor, decimal MixWeight)>(StringComparer.OrdinalIgnoreCase)
        {
            ["Beginner"] = (0.80m, 1.0m),
            ["Intermediate"] = (0.92m, 1.5m),
            ["Advanced"] = (1.00m, 2.0m),
        };
    // ─────────── RUBRIC & BABOK TASKS AUTHORING ───────────

    public async Task<IReadOnlyList<BabokTaskDto>> GetBabokTasksAsync(
        CancellationToken cancellationToken = default,
        string? search = null,
        string? knowledgeAreaCode = null)
    {
        return await assessmentRepository.GetBabokTasksAsync(
            cancellationToken, search, knowledgeAreaCode);
    }

    public async Task<BabokTaskDto> CreateBabokTaskAsync(
        UpsertBabokTaskRequest request,
        CancellationToken cancellationToken = default)
    {
        var input = NormalizeBabokTask(request);
        if (await assessmentRepository.BabokTaskCodeExistsAsync(
                input.Version, input.Code, null, cancellationToken))
        {
            throw new ConflictException(
                $"Mã {input.Code} đã có trong BABOK {input.Version}.");
        }

        var order = input.DisplayOrder;
        if (order <= 0)
        {
            var existing = await assessmentRepository.GetBabokTasksAsync(cancellationToken);
            order = existing.Count == 0 ? 1 : existing.Max(t => t.DisplayOrder) + 1;
        }

        var entity = new BabokTask
        {
            KnowledgeAreaCode = input.AreaCode,
            KnowledgeAreaName = input.AreaName,
            Code = input.Code,
            Name = input.Name,
            Purpose = input.Purpose,
            Description = input.Description,
            BabokVersion = input.Version,
            DisplayOrder = order
        };

        return await assessmentRepository.AddBabokTaskAsync(entity, cancellationToken);
    }

    public async Task<BabokTaskDto> UpdateBabokTaskAsync(
        int id,
        UpsertBabokTaskRequest request,
        CancellationToken cancellationToken = default)
    {
        var entity = await assessmentRepository.GetBabokTaskTrackedAsync(id, cancellationToken);
        if (entity is null)
        {
            throw new NotFoundException($"Không tìm thấy tác vụ BABOK #{id}.");
        }

        var input = NormalizeBabokTask(request);
        if (await assessmentRepository.BabokTaskCodeExistsAsync(
                input.Version, input.Code, id, cancellationToken))
        {
            throw new ConflictException(
                $"Mã {input.Code} đã có trong BABOK {input.Version}.");
        }

        entity.KnowledgeAreaCode = input.AreaCode;
        entity.KnowledgeAreaName = input.AreaName;
        entity.Code = input.Code;
        entity.Name = input.Name;
        entity.Purpose = input.Purpose;
        entity.Description = input.Description;
        entity.BabokVersion = input.Version;
        entity.DisplayOrder = input.DisplayOrder <= 0 ? entity.DisplayOrder : input.DisplayOrder;
        await assessmentRepository.SaveBabokTaskAsync(cancellationToken);

        return new BabokTaskDto(
            entity.Id,
            entity.KnowledgeAreaCode,
            entity.KnowledgeAreaName,
            entity.Code,
            entity.Name,
            entity.Purpose,
            entity.Description,
            entity.BabokVersion,
            entity.DisplayOrder);
    }

    public async Task DeleteBabokTaskAsync(int id, CancellationToken cancellationToken = default)
    {
        var entity = await assessmentRepository.GetBabokTaskTrackedAsync(id, cancellationToken);
        if (entity is null)
        {
            throw new NotFoundException($"Không tìm thấy tác vụ BABOK #{id}.");
        }

        var used = await assessmentRepository.CountCriteriaForBabokTaskAsync(id, cancellationToken);
        if (used > 0)
        {
            throw new ConflictException(
                $"Tác vụ {entity.Code} đang được {used} tiêu chí rubric sử dụng, không xóa được.");
        }

        await assessmentRepository.DeleteBabokTaskAsync(entity, cancellationToken);
    }

    private static (string AreaCode, string AreaName, string Code, string Name, string? Purpose, string? Description, string Version, int DisplayOrder)
        NormalizeBabokTask(UpsertBabokTaskRequest request)
    {
        var areaCode = request.KnowledgeAreaCode?.Trim() ?? "";
        var areaName = request.KnowledgeAreaName?.Trim() ?? "";
        var code = request.Code?.Trim() ?? "";
        var name = request.Name?.Trim() ?? "";
        var version = string.IsNullOrWhiteSpace(request.BabokVersion) ? "v3" : request.BabokVersion.Trim();
        var purpose = string.IsNullOrWhiteSpace(request.Purpose) ? null : request.Purpose.Trim();
        var description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();

        var errors = new Dictionary<string, string[]>();
        if (areaCode.Length is < 1 or > 80) errors["knowledgeAreaCode"] = ["Mã vùng tri thức phải từ 1 đến 80 ký tự."];
        if (areaName.Length is < 1 or > 200) errors["knowledgeAreaName"] = ["Tên vùng tri thức phải từ 1 đến 200 ký tự."];
        if (code.Length is < 1 or > 80) errors["code"] = ["Mã tác vụ phải từ 1 đến 80 ký tự."];
        if (name.Length is < 1 or > 200) errors["name"] = ["Tên tác vụ phải từ 1 đến 200 ký tự."];
        if (version.Length > 50) errors["babokVersion"] = ["Phiên bản BABOK tối đa 50 ký tự."];
        if (errors.Count > 0)
        {
            throw new RequestValidationException(errors);
        }

        return (areaCode, areaName, code, name, purpose, description, version, request.DisplayOrder);
    }

    public async Task<IReadOnlyList<RubricDetailDto>> GetRubricsAsync(
        int? scenarioVersionId,
        RubricStatus? status,
        bool isInstructorOrAdmin,
        CancellationToken cancellationToken = default)
    {
        var effectiveStatus = isInstructorOrAdmin
            ? status
            : RubricStatus.Published;

        return await assessmentRepository.GetRubricsAsync(scenarioVersionId, effectiveStatus, cancellationToken);
    }

    public async Task<RubricDetailDto?> GetRubricDetailByIdAsync(
        int rubricId,
        CancellationToken cancellationToken = default)
    {
        return await assessmentRepository.GetRubricDetailByIdAsync(rubricId, cancellationToken);
    }

    public async Task<RubricDetailDto> CreateRubricAsync(
        int creatorUserId,
        CreateRubricRequest request,
        CancellationToken cancellationToken = default)
    {
        await ValidateRubricCriteriaAsync(request.Criteria, cancellationToken);

        var nextVersion = await assessmentRepository.GetNextRubricVersionAsync(
            request.ScenarioVersionId, cancellationToken);

        var rubric = new Rubric
        {
            ScenarioVersionId = request.ScenarioVersionId,
            CreatedByUserId = creatorUserId,
            Name = request.Name.Trim(),
            Version = nextVersion,
            Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim(),
            Status = request.PublishImmediately ? RubricStatus.Published : RubricStatus.Draft,
            CreatedAt = DateTimeOffset.UtcNow,
            RubricCriteria = request.Criteria.Select((c, idx) => new RubricCriterion
            {
                BabokTaskId = c.BabokTaskId,
                Code = c.Code.Trim().ToUpperInvariant(),
                Name = c.Name.Trim(),
                Description = c.Description.Trim(),
                Weight = NormalizeCriterionWeight(c.Weight, request.Criteria),
                MaxScore = c.MaxScore,
                EvidenceGuidance = string.IsNullOrWhiteSpace(c.EvidenceGuidance) ? null : c.EvidenceGuidance.Trim(),
                DisplayOrder = c.DisplayOrder > 0 ? c.DisplayOrder : idx + 1,
                IsRequired = c.IsRequired
            }).ToList()
        };

        return await assessmentRepository.CreateRubricAsync(rubric, cancellationToken);
    }

    public async Task<RubricDetailDto?> UpdateRubricAsync(
        int rubricId,
        UpdateRubricRequest request,
        CancellationToken cancellationToken = default)
    {
        var rubric = await assessmentRepository.GetTrackedRubricByIdAsync(rubricId, cancellationToken);
        if (rubric is null)
        {
            return null;
        }

        if (rubric.Status != RubricStatus.Draft)
        {
            throw new ConflictException(
                $"Chỉ có thể chỉnh sửa Rubric khi còn ở trạng thái Draft (hiện tại: {rubric.Status}).");
        }

        await ValidateRubricCriteriaAsync(request.Criteria, cancellationToken);

        rubric.Name = request.Name.Trim();
        rubric.Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();
        rubric.UpdatedAt = DateTimeOffset.UtcNow;

        var newCriteria = request.Criteria.Select((c, idx) => new RubricCriterion
        {
            RubricId = rubric.Id,
            BabokTaskId = c.BabokTaskId,
            Code = c.Code.Trim().ToUpperInvariant(),
            Name = c.Name.Trim(),
            Description = c.Description.Trim(),
            Weight = NormalizeCriterionWeight(c.Weight, request.Criteria),
            MaxScore = c.MaxScore,
            EvidenceGuidance = string.IsNullOrWhiteSpace(c.EvidenceGuidance) ? null : c.EvidenceGuidance.Trim(),
            DisplayOrder = c.DisplayOrder > 0 ? c.DisplayOrder : idx + 1,
            IsRequired = c.IsRequired
        }).ToList();

        return await assessmentRepository.UpdateRubricAsync(rubric, newCriteria, cancellationToken);
    }

    public async Task<RubricDetailDto?> PublishRubricAsync(
        int rubricId,
        CancellationToken cancellationToken = default)
    {
        var rubric = await assessmentRepository.GetTrackedRubricByIdAsync(rubricId, cancellationToken);
        if (rubric is null)
        {
            return null;
        }

        if (rubric.Status == RubricStatus.Archived)
        {
            throw new ConflictException("Không thể phát hành (Publish) Rubric đã bị lưu trữ (Archived).");
        }

        if (rubric.RubricCriteria.Count == 0)
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["Criteria"] = ["Rubric phải có ít nhất 1 tiêu chí chấm điểm trước khi phát hành."]
            });
        }

        return await assessmentRepository.PublishRubricAsync(rubricId, cancellationToken);
    }

    private async Task ValidateRubricCriteriaAsync(
        IReadOnlyCollection<RubricCriterionInputRequest>? criteria,
        CancellationToken cancellationToken)
    {
        if (criteria is null || criteria.Count == 0)
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["Criteria"] = ["Rubric phải có ít nhất 1 tiêu chí chấm điểm."]
            });
        }

        var duplicateCodes = criteria
            .GroupBy(c => c.Code.Trim(), StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Count() > 1)
            .Select(g => g.Key)
            .ToList();

        if (duplicateCodes.Count > 0)
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["Criteria"] = [$"Mã tiêu chí (Code) bị trùng lặp trong Rubric: {string.Join(", ", duplicateCodes)}."]
            });
        }

        var totalWeight = criteria.Sum(c => c.Weight);
        // Cho phép tổng trọng số bằng 1.0 (thập phân) hoặc 100.0 (phần trăm) — không chấp nhận >100%.
        var asPercent = totalWeight > 1.5m ? totalWeight : totalWeight * 100m;
        var isValidSum = Math.Abs(asPercent - 100.0m) <= 0.2m;
        if (!isValidSum)
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["Criteria"] =
                [
                    $"Tổng trọng số các tiêu chí phải đúng 100%. Hiện tại: {Math.Round(asPercent, 1)}%."
                ]
            });
        }

        var babokTaskIds = criteria.Select(c => c.BabokTaskId).Distinct().ToList();
        var allTasksExist = await assessmentRepository.AllBabokTasksExistAsync(babokTaskIds, cancellationToken);
        if (!allTasksExist)
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["Criteria"] = ["Một hoặc nhiều BabokTaskId không tồn tại trong hệ thống."]
            });
        }
    }

    private static decimal NormalizeCriterionWeight(
        decimal weight,
        IReadOnlyCollection<RubricCriterionInputRequest> allCriteria)
    {
        var total = allCriteria.Sum(c => c.Weight);
        // Nếu người dùng nhập theo thang 100 (vd: 20, 30, 50) thì quy đổi về thang 0..1 (0.20, 0.30, 0.50) để đồng nhất với DB
        return total > 1.5m ? Math.Round(weight / 100m, 4) : Math.Round(weight, 4);
    }

    // ─────────── AI PRACTICE FEEDBACK ───────────

    public async Task<AIPracticeFeedbackDto?> GetFeedbackBySubmissionAsync(
        int learnerId,
        int submissionId,
        CancellationToken cancellationToken = default)
    {
        var submission = await artifactRepository.GetSubmissionDtoByIdAsync(submissionId, cancellationToken);
        if (submission is null)
        {
            return null;
        }

        // Kiểm tra quyền sở hữu session
        var session = await simulationSessionService.GetSessionByIdAsync(learnerId, submission.SessionId, cancellationToken);
        if (session is null)
        {
            return null;
        }

        return await assessmentRepository.GetFeedbackDtoBySubmissionIdAsync(submissionId, cancellationToken);
    }

    public async Task<AIPracticeFeedbackDto?> EvaluateSubmissionAsync(
        int learnerId,
        int submissionId,
        string? headerProvider,
        string? headerModel,
        string? headerApiKey,
        CancellationToken cancellationToken = default)
    {
        var submission = await artifactRepository.GetSubmissionDtoByIdAsync(submissionId, cancellationToken);
        if (submission is null)
        {
            return null;
        }

        var session = await simulationSessionService.GetSessionByIdAsync(learnerId, submission.SessionId, cancellationToken);
        if (session is null)
        {
            return null;
        }

        // Chỉ cho phép AI chấm khi đã chốt hết sprint và nộp đủ docs bắt buộc.
        if (sprintSimulationService is not null)
        {
            var board = await sprintSimulationService.GetBoardAsync(learnerId, session.Id, cancellationToken);
            var finalizedCount = board.Sprints.Count(s =>
                string.Equals(s.Status, "Finalized", StringComparison.OrdinalIgnoreCase));
            if (!board.ProjectFinalized)
            {
                throw new InvalidOperationException(
                    $"Chưa thể chạy AI chấm điểm: cần hoàn thành tất cả sprint ({finalizedCount}/{board.TotalSprints} đã chốt Review Sprint).");
            }

            var missingDocs = board.Sprints
                .SelectMany(s => s.MissingTemplateCodes ?? Array.Empty<string>())
                .Where(code => !string.IsNullOrWhiteSpace(code))
                .Select(code => code.Trim().ToUpperInvariant())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(code => code)
                .ToList();
            if (missingDocs.Count > 0)
            {
                throw new InvalidOperationException(
                    $"Chưa thể chạy AI chấm điểm: cần nộp đủ docs bắt buộc (thiếu: {string.Join(", ", missingDocs)}).");
            }
        }

        var version = await artifactRepository.GetVersionEntityByIdAsync(submission.ArtifactVersionId, cancellationToken);
        if (version is null)
        {
            throw new KeyNotFoundException($"Không tìm thấy ArtifactVersion ID {submission.ArtifactVersionId}.");
        }

        var startedAt = DateTimeOffset.UtcNow;

        // 1. Lấy Rubric cho ScenarioVersion này (hoặc default Rubric)
        var rubric = await assessmentRepository.GetRubricByScenarioVersionAsync(session.ScenarioVersionId, cancellationToken)
                     ?? await assessmentRepository.GetDefaultRubricAsync(cancellationToken);

        if (rubric is null || rubric.RubricCriteria.Count == 0)
        {
            throw new InvalidOperationException("Không tìm thấy Rubric tiêu chuẩn để đánh giá bài nộp này.");
        }

        var rubricDto = new AssessmentRubricDto(
            rubric.Id,
            rubric.Name,
            rubric.RubricCriteria.Select(c => new AssessmentRubricCriterionDto(
                c.Id,
                c.Code,
                c.Name,
                c.Description,
                (double)c.Weight,
                (double)c.MaxScore)).ToList()
        );

        // 2. Gói toàn bộ artifact đã đóng băng trong phiên (không chỉ 1 DEL gắn submission).
        // artifactType phải khớp Literal của AI Runtime (BAP/BRD/…), không gửi mã DEL-0x.
        AssessmentArtifactSubmissionDto MapVersion(BAVES.Api.Modules.Artifact.Models.Entities.ArtifactVersion v)
        {
            var mappedSections = ParseSections(v.StructuredContentJson, v.PlainTextContent);
            var template = v.Artifact?.ArtifactTemplate;
            return new AssessmentArtifactSubmissionDto(
                v.ArtifactId,
                MapRuntimeArtifactType(template?.ArtifactType, template?.Code),
                v.Artifact?.Title ?? $"Artifact #{v.ArtifactId}",
                v.VersionNo,
                mappedSections);
        }

        var primaryArtifact = MapVersion(version);
        var latestVersions = await artifactRepository.GetLatestVersionsBySessionAsync(session.Id, cancellationToken);
        var allArtifacts = latestVersions.Select(MapVersion).ToList();
        if (allArtifacts.Count == 0)
        {
            allArtifacts.Add(primaryArtifact);
        }

        // 3. Evidence = analysis items + trích đoạn phỏng vấn (Learner/Stakeholder) để chấm quá trình BA
        var analysisItems = await analysisItemRepository.GetItemsBySessionAsync(session.Id, null, null, cancellationToken);
        var evidenceList = analysisItems
            .Select(item => new AssessmentEvidenceDto(
                item.Id,
                item.Description ?? string.Empty,
                item.ItemType.ToString(),
                item.Title))
            .ToList();

        {
            var interviewSnippets = await simulationDb.Messages
                .AsNoTracking()
                .Where(m => m.SessionId == session.Id)
                .OrderBy(m => m.CreatedAt)
                .Take(80)
                .Select(m => new { m.Id, m.SenderType, m.Content })
                .ToListAsync(cancellationToken);

            foreach (var msg in interviewSnippets)
            {
                var content = (msg.Content ?? string.Empty).Trim();
                if (content.Length < 8)
                {
                    continue;
                }

                var speaker = msg.SenderType.ToString(); // Learner | Stakeholder
                evidenceList.Add(new AssessmentEvidenceDto(
                    msg.Id,
                    content.Length > 600 ? content[..600] : content,
                    speaker,
                    speaker == "Learner" ? "Learner question" : "Stakeholder reply"));
            }
        }

        // 4. Chuẩn bị kết nối AI BYOK + digest sprint để chấm dự phòng khi LLM lỗi
        var provider = !string.IsNullOrWhiteSpace(headerProvider) ? headerProvider.Trim() : "OpenAI";
        var model = !string.IsNullOrWhiteSpace(headerModel) ? headerModel.Trim() : null;
        var apiKey = !string.IsNullOrWhiteSpace(headerApiKey) ? headerApiKey.Trim() : null;

        var sprintReviews = await LoadSprintReviewsAsync(session.Id, cancellationToken);
        var sprintSummaries = sprintReviews
            .Where(s => s.Score is not null || !string.IsNullOrWhiteSpace(s.Digest))
            .Select(s => new AssessmentSprintDigestDto(
                s.SprintNo,
                string.IsNullOrWhiteSpace(s.Decision) ? "ApprovedWithRevisions" : s.Decision!,
                (double)(s.Score ?? 0m),
                s.Digest ?? string.Empty))
            .ToList();

        var runtimeRequest = new AssessmentRuntimeRequest(
            submissionId,
            primaryArtifact,
            allArtifacts,
            rubricDto,
            evidenceList,
            new AssessmentAiConnectionDto(provider, model, apiKey, DemoFallback: true),
            sprintSummaries);

        // 5. Gọi sang AI Assessor Runtime (FastAPI /v1/assessment/evaluate)
        var runtimeResponse = await aiRuntimeClient.EvaluateAssessmentAsync(runtimeRequest, cancellationToken);

        // 6. Lưu kết quả phản hồi vào Database
        // Lọc strengths/weaknesses: chỉ giữ nhận xét năng lực BA; bỏ thông báo lỗi hệ thống/AI.
        var strengths = SanitizeLearnerFeedback(runtimeResponse.Strengths, isStrength: true);
        var weaknesses = SanitizeLearnerFeedback(runtimeResponse.Weaknesses, isStrength: false);

        var feedbackItemsJson = JsonSerializer.Serialize(new
        {
            strengths,
            weaknesses,
            criticalErrors = runtimeResponse.CriticalErrors,
            passed = runtimeResponse.Passed,
            isFallback = runtimeResponse.IsFallback,
            errorCode = runtimeResponse.ErrorCode
        });

        var isFallback = runtimeResponse.IsFallback
            || !string.IsNullOrWhiteSpace(runtimeResponse.ErrorCode)
            || runtimeResponse.CriterionScores.Count == 0;

        if (isFallback && runtimeResponse.OverallScore <= 0 && runtimeResponse.CriterionScores.Count == 0)
        {
            // Bảo vệ: không lưu “đã chấm 0” khi AI lỗi mà không có điểm tiêu chí.
            throw new InvalidOperationException(
                runtimeResponse.Error
                ?? "AI Assessor không trả được điểm rubric. Thử lại hoặc kiểm tra API key / model Gemini.");
        }

        var overallFeedback = BuildLearnerOverallFeedback(runtimeResponse);

        var feedback = new AIPracticeFeedback
        {
            SubmissionId = submissionId,
            Provider = provider,
            Model = model ?? (provider == "Gemini" ? "gemini-1.5-flash" : "gpt-4o-mini"),
            Status = AIFeedbackStatus.Completed,
            OverallFeedback = overallFeedback,
            SuggestedScore = (decimal)runtimeResponse.OverallScore,
            Confidence = runtimeResponse.IsFallback ? 0.55m : 0.9m,
            FeedbackItemsJson = feedbackItemsJson,
            StartedAt = startedAt,
            CompletedAt = DateTimeOffset.UtcNow
        };

        // Ghép điểm chi tiết theo từng Criterion
        var criterionScores = new List<AIFeedbackCriterionScore>();
        foreach (var cs in runtimeResponse.CriterionScores)
        {
            var matchedCriterion = rubric.RubricCriteria.FirstOrDefault(c =>
                string.Equals(c.Code, cs.CriterionCode, StringComparison.OrdinalIgnoreCase));

            if (matchedCriterion is not null)
            {
                criterionScores.Add(new AIFeedbackCriterionScore
                {
                    RubricCriterionId = matchedCriterion.Id,
                    Score = (decimal)cs.Score,
                    Comment = cs.Comment,
                    EvidenceSnippet = null
                });
            }
        }

        // Nếu runtime có overall nhưng lệch mã tiêu chí → suy ra điểm đều theo overall để UI không trống.
        if (criterionScores.Count == 0 && runtimeResponse.OverallScore > 0)
        {
            foreach (var criterion in rubric.RubricCriteria)
            {
                var scaled = (decimal)runtimeResponse.OverallScore / 100m * criterion.MaxScore;
                criterionScores.Add(new AIFeedbackCriterionScore
                {
                    RubricCriterionId = criterion.Id,
                    Score = Math.Round(scaled, 2),
                    Comment = "Điểm suy ra từ tổng điểm Assessor (không khớp mã tiêu chí chi tiết).",
                    EvidenceSnippet = null
                });
            }
        }

        return await assessmentRepository.SavePracticeFeedbackAsync(feedback, criterionScores, cancellationToken);
    }

    // ─────────── HUMAN EXPERT REVIEW ───────────

    public async Task<ReviewRequestDto?> CreateReviewRequestAsync(
        int learnerId,
        int submissionId,
        CreateReviewRequestDto request,
        CancellationToken cancellationToken = default)
    {
        var submission = await artifactRepository.GetSubmissionDtoByIdAsync(submissionId, cancellationToken);
        if (submission is null)
        {
            return null;
        }

        var session = await simulationSessionService.GetSessionByIdAsync(learnerId, submission.SessionId, cancellationToken);
        if (session is null)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền gửi yêu cầu đánh giá cho bài nộp của phiên mô phỏng này.");
        }

        var existingOpen = await assessmentRepository.GetOpenReviewRequestBySubmissionIdAsync(submissionId, cancellationToken);
        if (existingOpen is not null)
        {
            throw new InvalidOperationException("Đã tồn tại yêu cầu đánh giá đang chờ xử lý cho bài nộp này.");
        }

        var aiFeedback = await assessmentRepository.GetFeedbackDtoBySubmissionIdAsync(submissionId, cancellationToken);
        var sprintReviews = await LoadSprintReviewsAsync(submission.SessionId, cancellationToken);
        if (aiFeedback is null && sprintReviews.All(sprint => sprint.Status != "Finalized"))
        {
            throw new InvalidOperationException(
                "Hãy hoàn tất ít nhất một đánh giá AI (chấm bài nộp hoặc chốt sprint) trước khi gửi chuyên gia.");
        }

        if (entitlementService is not null)
        {
            var credits = await entitlementService.GetReviewCreditsAsync(learnerId, cancellationToken);
            if (credits < 1)
            {
                throw new InvalidOperationException(
                    "Bạn không đủ lượt chấm bài chuyên gia. Vui lòng mua gói Review Credit trước khi gửi yêu cầu.");
            }
        }

        var entity = new ReviewRequest
        {
            SubmissionId = submissionId,
            LearnerId = learnerId,
            RequestNote = request.RequestNote,
            Status = ReviewRequestStatus.Pending,
            RequestedAt = DateTimeOffset.UtcNow
        };

        var created = await assessmentRepository.CreateReviewRequestAsync(entity, cancellationToken);
        if (entitlementService is not null && created is not null)
        {
            var consumed = await entitlementService.ConsumeReviewCreditAsync(learnerId, created.Id, cancellationToken);
            if (!consumed)
            {
                throw new InvalidOperationException(
                    "Không trừ được lượt chấm bài chuyên gia. Vui lòng kiểm tra số dư credit và thử lại.");
            }
        }

        var learnerName = await ResolveLearnerNameAsync(learnerId, cancellationToken);

        if (notificationPublisher is not null && created is not null)
        {
            var isInstructorAssigned = session.AssignmentId.HasValue;
            var recipients = new HashSet<int>();
            string actionUrl;

            if (isInstructorAssigned && assignmentRepository is not null)
            {
                // Bài lớp → chỉ báo Instructor, không đẩy vào hàng đợi Expert.
                actionUrl = "/instructor";
                var assignment = await assignmentRepository.GetEntityByIdAsync(
                    session.AssignmentId!.Value, cancellationToken);
                if (assignment is not null)
                {
                    recipients.Add(assignment.AssignedByUserId);
                    if (assignment.CohortId is int cohortId && cohortRepository is not null)
                    {
                        var cohort = await cohortRepository.GetEntityByIdAsync(cohortId, cancellationToken);
                        if (cohort is not null)
                        {
                            recipients.Add(cohort.InstructorId);
                        }
                    }
                }
            }
            else
            {
                // Tự luyện (không có Assignment) → báo Expert.
                actionUrl = "/expert";
                if (userService is not null)
                {
                    var experts = await userService.GetUsersAsync(
                        search: null,
                        role: "EXPERT",
                        status: UserStatus.Active,
                        cancellationToken);
                    foreach (var expert in experts)
                    {
                        recipients.Add(expert.Id);
                    }
                }
            }

            await notificationPublisher.TryNotifyManyAsync(
                recipients,
                NotificationType.ReviewRequestCreated,
                "Yêu cầu chấm bài mới",
                $"{learnerName} đã gửi yêu cầu chấm bài (REQ #{created.Id}, submission #{submissionId}).",
                actionUrl,
                cancellationToken);
        }

        return created with { LearnerName = learnerName };
    }

    public async Task<IReadOnlyList<ReviewRequestDto>> GetReviewRequestsAsync(
        int userId,
        string userRole,
        string? scope,
        CancellationToken cancellationToken = default)
    {
        if (string.Equals(userRole, "LEARNER", StringComparison.OrdinalIgnoreCase))
        {
            var mineAsLearner = await assessmentRepository.GetReviewRequestsAsync(
                learnerId: userId, reviewerId: null, queueOnly: false, cancellationToken);
            return await AttachLearnerNamesAsync(mineAsLearner, cancellationToken);
        }

        if (IsExpertReviewerRole(userRole) ||
            string.Equals(userRole, "INSTRUCTOR", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(userRole, "ADMIN", StringComparison.OrdinalIgnoreCase))
        {
            IReadOnlyList<ReviewRequestDto> raw;
            if (string.Equals(scope, "mine", StringComparison.OrdinalIgnoreCase))
            {
                raw = await assessmentRepository.GetReviewRequestsAsync(
                    learnerId: null, reviewerId: userId, queueOnly: false, cancellationToken);
            }
            else if (string.Equals(scope, "queue", StringComparison.OrdinalIgnoreCase))
            {
                raw = await assessmentRepository.GetReviewRequestsAsync(
                    learnerId: null, reviewerId: null, queueOnly: true, cancellationToken);
            }
            else
            {
                // Mặc định / scope=all: hàng đợi Pending + các yêu cầu đã gán cho reviewer hiện tại
                var queue = await assessmentRepository.GetReviewRequestsAsync(
                    learnerId: null, reviewerId: null, queueOnly: true, cancellationToken);
                var assigned = await assessmentRepository.GetReviewRequestsAsync(
                    learnerId: null, reviewerId: userId, queueOnly: false, cancellationToken);

                raw = queue
                    .Concat(assigned)
                    .GroupBy(r => r.Id)
                    .Select(g => g.First())
                    .OrderByDescending(r => r.RequestedAt)
                    .ToList();
            }

            // Expert chỉ nhận bài tự luyện (session không gắn Assignment của Instructor).
            // Instructor/Admin vẫn thấy đủ (gồm bài lớp).
            if (IsExpertReviewerRole(userRole))
            {
                raw = await FilterOpenPracticeReviewRequestsAsync(raw, cancellationToken);
            }

            return await AttachLearnerNamesAsync(raw, cancellationToken);
        }

        return Array.Empty<ReviewRequestDto>();
    }

    /// <summary>
    /// Giữ các review request mà session mô phỏng KHÔNG gắn bài giao Instructor (AssignmentId null).
    /// </summary>
    private async Task<IReadOnlyList<ReviewRequestDto>> FilterOpenPracticeReviewRequestsAsync(
        IReadOnlyList<ReviewRequestDto> items,
        CancellationToken cancellationToken)
    {
        if (items.Count == 0)
        {
            return items;
        }

        var submissions = await artifactRepository.GetSubmissionDtosByIdsAsync(
            items.Select(i => i.SubmissionId).Distinct().ToArray(),
            cancellationToken);
        var sessionIds = submissions.Select(s => s.SessionId).Distinct().ToList();
        if (sessionIds.Count == 0)
        {
            return Array.Empty<ReviewRequestDto>();
        }

        var openPracticeSessionIds = await simulationDb.SimulationSessions
            .AsNoTracking()
            .Where(s => sessionIds.Contains(s.Id) && s.AssignmentId == null)
            .Select(s => s.Id)
            .ToListAsync(cancellationToken);

        var openPracticeSessionSet = openPracticeSessionIds.ToHashSet();
        var openPracticeSubmissionIds = submissions
            .Where(s => openPracticeSessionSet.Contains(s.SessionId))
            .Select(s => s.Id)
            .ToHashSet();

        return items
            .Where(r => openPracticeSubmissionIds.Contains(r.SubmissionId))
            .ToList();
    }

    private async Task<IReadOnlyList<ReviewRequestDto>> AttachLearnerNamesAsync(
        IReadOnlyList<ReviewRequestDto> items,
        CancellationToken cancellationToken)
    {
        if (items.Count == 0)
        {
            return items;
        }

        if (userService is null)
        {
            return items
                .Select(r => r with { LearnerName = r.LearnerName ?? $"Học viên #{r.LearnerId}" })
                .ToList();
        }

        var names = await userService.GetUserSummariesByIdsAsync(
            items.Select(r => r.LearnerId).Distinct().ToArray(),
            cancellationToken);

        return items
            .Select(r =>
            {
                var name = names.TryGetValue(r.LearnerId, out var user) && !string.IsNullOrWhiteSpace(user.FullName)
                    ? user.FullName
                    : $"Học viên #{r.LearnerId}";
                return r with { LearnerName = name };
            })
            .ToList();
    }

    private async Task<string> ResolveLearnerNameAsync(int learnerId, CancellationToken cancellationToken)
    {
        if (userService is null)
        {
            return $"Học viên #{learnerId}";
        }

        var user = await userService.GetUserSummaryByIdAsync(learnerId, cancellationToken);
        return !string.IsNullOrWhiteSpace(user?.FullName)
            ? user.FullName
            : $"Học viên #{learnerId}";
    }

    public async Task<bool> AcceptReviewRequestAsync(
        int reviewerId,
        int requestId,
        CancellationToken cancellationToken = default,
        string? reviewerRole = null)
    {
        var reviewReq = await assessmentRepository.GetReviewRequestByIdAsync(requestId, cancellationToken);
        if (reviewReq is null)
        {
            return false;
        }

        // Idempotent: cùng chuyên gia đã tiếp nhận thì coi như thành công.
        if (reviewReq.Status == ReviewRequestStatus.Accepted
            && reviewReq.AssignedReviewerId == reviewerId)
        {
            return true;
        }

        // Pending đã gắn đúng reviewer: nâng lên Accepted (không coi là conflict).
        if (reviewReq.Status == ReviewRequestStatus.Pending
            && reviewReq.AssignedReviewerId == reviewerId)
        {
            return await assessmentRepository.TryAcceptReviewRequestAsync(
                requestId,
                reviewerId,
                cancellationToken);
        }

        if (reviewReq.Status != ReviewRequestStatus.Pending || reviewReq.AssignedReviewerId.HasValue)
        {
            return false;
        }

        // Expert không được nhận bài thuộc Assignment lớp do Instructor giao.
        if (IsExpertReviewerRole(reviewerRole))
        {
            var submission = await artifactRepository.GetSubmissionDtoByIdAsync(
                reviewReq.SubmissionId, cancellationToken);
            if (submission is not null)
            {
                var hasAssignment = await simulationDb.SimulationSessions
                    .AsNoTracking()
                    .AnyAsync(
                        s => s.Id == submission.SessionId && s.AssignmentId != null,
                        cancellationToken);
                if (hasAssignment)
                {
                    throw new UnauthorizedAccessException(
                        "Bài nộp này thuộc bài tập do giảng viên giao lớp. Chỉ giảng viên phụ trách mới chấm được.");
                }
            }
        }

        return await assessmentRepository.TryAcceptReviewRequestAsync(requestId, reviewerId, cancellationToken);
    }

    public async Task<ReviewCaseDossierDto?> GetReviewCaseDossierAsync(
        int reviewerId,
        int requestId,
        CancellationToken cancellationToken = default)
    {
        var reviewReq = await assessmentRepository.GetReviewRequestByIdAsync(requestId, cancellationToken);
        if (reviewReq is null)
        {
            return null;
        }

        if (reviewReq.AssignedReviewerId != reviewerId)
        {
            throw new UnauthorizedAccessException("Bạn chưa được phân công hoặc chưa tiếp nhận yêu cầu đánh giá này.");
        }

        var submission = await artifactRepository.GetSubmissionDtoByIdAsync(reviewReq.SubmissionId, cancellationToken);
        if (submission is null)
        {
            throw new KeyNotFoundException($"Không tìm thấy bài nộp ID {reviewReq.SubmissionId}.");
        }

        var latestVersions = await artifactRepository.GetLatestVersionsBySessionAsync(
            submission.SessionId,
            cancellationToken);

        var artifactSnapshots = DeduplicateArtifactsByDeliverable(
            latestVersions.Select(MapArtifactSnapshot).ToList());

        ArtifactSnapshotDto? primaryArtifact = null;
        var linkedVersion = await artifactRepository.GetVersionEntityByIdAsync(
            submission.ArtifactVersionId,
            cancellationToken);
        if (linkedVersion is not null)
        {
            primaryArtifact = artifactSnapshots.FirstOrDefault(a => a.Id == linkedVersion.ArtifactId)
                              ?? MapArtifactSnapshot(linkedVersion);
        }

        primaryArtifact ??= artifactSnapshots.FirstOrDefault()
            ?? throw new KeyNotFoundException(
                $"Phiên {submission.SessionId} chưa có artifact nào để chuyên gia xem.");

        if (artifactSnapshots.Count == 0)
        {
            artifactSnapshots = [primaryArtifact];
        }

        var aiFeedback = await assessmentRepository.GetFeedbackDtoBySubmissionIdAsync(reviewReq.SubmissionId, cancellationToken);
        var sprintReviews = await LoadSprintReviewsAsync(submission.SessionId, cancellationToken);

        var session = await simulationSessionService.GetSessionByIdAsync(reviewReq.LearnerId, submission.SessionId, cancellationToken);
        var scenarioVersionId = session?.ScenarioVersionId ?? 0;

        var rubric = await assessmentRepository.GetRubricByScenarioVersionAsync(scenarioVersionId, cancellationToken)
                     ?? await assessmentRepository.GetDefaultRubricAsync(cancellationToken);

        var rubricCriteria = rubric?.RubricCriteria.Select(c => new ReviewRubricCriterionDto(
            c.Id,
            c.Code,
            c.Name,
            c.Description,
            c.Weight,
            c.MaxScore
        )).ToList() ?? new List<ReviewRubricCriterionDto>();

        ReviewScenarioBriefDto? scenarioBrief = null;
        if (scenarioVersionId > 0)
        {
            var version = await scenarioDb.ScenarioVersions
                .AsNoTracking()
                .Include(v => v.Scenario)
                .Include(v => v.Sprints)
                .FirstOrDefaultAsync(v => v.Id == scenarioVersionId, cancellationToken);
            if (version is not null)
            {
                scenarioBrief = new ReviewScenarioBriefDto(
                    version.Id,
                    version.Scenario.Code,
                    version.Scenario.Title,
                    version.Scenario.Description,
                    version.Difficulty.ToString(),
                    version.Summary,
                    version.BusinessContext,
                    version.BusinessProblem,
                    version.BusinessObjectives,
                    version.BARole,
                    string.IsNullOrWhiteSpace(version.Assignment) ? null : version.Assignment,
                    version.InScope,
                    version.OutOfScope,
                    version.KnownConstraints,
                    version.Sprints
                        .OrderBy(s => s.SprintNo)
                        .Select(s => new ReviewScenarioSprintBriefDto(
                            s.SprintNo,
                            s.Focus,
                            s.TemplateCodes,
                            s.DurationValue,
                            s.DurationUnit))
                        .ToList());
            }
        }

        var interviewMessages = await LoadInterviewMessagesForReviewAsync(
            submission.SessionId,
            cancellationToken);

        var learnerName = await ResolveLearnerNameAsync(reviewReq.LearnerId, cancellationToken);

        return new ReviewCaseDossierDto(
            reviewReq.Id,
            reviewReq.SubmissionId,
            submission.SessionId,
            reviewReq.LearnerId,
            reviewReq.Status.ToString(),
            reviewReq.RequestNote,
            reviewReq.RequestedAt,
            scenarioBrief,
            interviewMessages,
            primaryArtifact,
            artifactSnapshots,
            null,
            Array.Empty<AnalysisItemSnapshotDto>(),
            aiFeedback,
            sprintReviews,
            rubricCriteria,
            learnerName
        );
    }

    private async Task<IReadOnlyList<ReviewInterviewMessageDto>> LoadInterviewMessagesForReviewAsync(
        int sessionId,
        CancellationToken cancellationToken)
    {
        const int maxMessages = 500;
        // Join SessionAgents tường minh (tránh phụ thuộc navigation khi query cross-module).
        var rows = await (
            from m in simulationDb.Messages.AsNoTracking()
            where m.SessionId == sessionId
                  && m.SenderType != BAVES.Api.Modules.Simulation.Models.Enums.MessageSenderType.System
            join agent in simulationDb.SessionAgents.AsNoTracking()
                on m.SessionAgentId equals agent.Id into agentGroup
            from agent in agentGroup.DefaultIfEmpty()
            orderby m.CreatedAt, m.Id
            select new
            {
                m.Id,
                m.SenderType,
                m.Content,
                m.CreatedAt,
                m.SessionAgentId,
                PersonaId = agent != null ? (int?)agent.PersonaId : null
            })
            .Take(maxMessages)
            .ToListAsync(cancellationToken);

        if (rows.Count == 0)
        {
            return [];
        }

        var personaIds = rows
            .Where(r => r.PersonaId.HasValue)
            .Select(r => r.PersonaId!.Value)
            .Distinct()
            .ToList();

        var personas = personaIds.Count == 0
            ? new Dictionary<int, (string Name, string? Role)>()
            : await scenarioDb.StakeholderPersonas
                .AsNoTracking()
                .Where(p => personaIds.Contains(p.Id))
                .Select(p => new { p.Id, p.Name, p.StakeholderRole })
                .ToDictionaryAsync(
                    p => p.Id,
                    p => (Name: p.Name, Role: (string?)p.StakeholderRole),
                    cancellationToken);

        return rows.Select(row =>
        {
            var isLearner = row.SenderType == BAVES.Api.Modules.Simulation.Models.Enums.MessageSenderType.Learner;
            string speakerName = "Learner";
            string? role = null;
            if (!isLearner && row.PersonaId.HasValue && personas.TryGetValue(row.PersonaId.Value, out var persona))
            {
                speakerName = persona.Name;
                role = persona.Role;
            }
            else if (!isLearner)
            {
                speakerName = "Stakeholder";
            }

            return new ReviewInterviewMessageDto(
                row.Id,
                row.SenderType.ToString(),
                speakerName,
                role,
                row.SessionAgentId,
                row.Content,
                row.CreatedAt);
        }).ToList();
    }

    private static List<ArtifactSnapshotDto> DeduplicateArtifactsByDeliverable(
        IReadOnlyList<ArtifactSnapshotDto> artifacts)
    {
        return artifacts
            .GroupBy(a =>
            {
                var code = (a.DeliverableCode ?? a.TemplateCode ?? string.Empty).Trim().ToUpperInvariant();
                return string.IsNullOrWhiteSpace(code) ? $"ID:{a.Id}" : code;
            })
            .Select(g => g
                .OrderByDescending(a => a.VersionNo)
                .ThenByDescending(a => (a.PlainTextContent?.Length ?? 0) + (a.HtmlContent?.Length ?? 0))
                .ThenByDescending(a => a.Id)
                .First())
            .OrderBy(a => DeliverableSortKey(a.DeliverableCode ?? a.TemplateCode))
            .ThenBy(a => a.Title, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static ArtifactSnapshotDto MapArtifactSnapshot(ArtifactVersion version)
    {
        var template = version.Artifact.ArtifactTemplate;
        var html = ExtractHtmlFromStructuredContent(version.StructuredContentJson);
        // Hồ sơ chấm: gửi html + plainText, bỏ structured JSON (trùng nội dung, phình payload ~600KB).
        return new ArtifactSnapshotDto(
            version.ArtifactId,
            version.Artifact.Title,
            template?.ArtifactType.ToString() ?? "Generic",
            version.VersionNo,
            version.PlainTextContent,
            null,
            template?.Code,
            template?.DeliverableCode ?? template?.Code,
            html
        );
    }

    private static string? ExtractHtmlFromStructuredContent(string? structuredJson)
    {
        if (string.IsNullOrWhiteSpace(structuredJson))
        {
            return null;
        }

        try
        {
            using var doc = JsonDocument.Parse(structuredJson);
            var root = doc.RootElement;
            if (root.TryGetProperty("html", out var htmlProp)
                && htmlProp.ValueKind == JsonValueKind.String)
            {
                var html = htmlProp.GetString();
                if (!string.IsNullOrWhiteSpace(html))
                {
                    return html;
                }
            }

            if (root.TryGetProperty("json", out var jsonProp)
                && jsonProp.ValueKind == JsonValueKind.String)
            {
                var innerRaw = jsonProp.GetString();
                if (!string.IsNullOrWhiteSpace(innerRaw))
                {
                    using var inner = JsonDocument.Parse(innerRaw);
                    if (inner.RootElement.TryGetProperty("html", out var nestedHtml)
                        && nestedHtml.ValueKind == JsonValueKind.String)
                    {
                        var html = nestedHtml.GetString();
                        if (!string.IsNullOrWhiteSpace(html))
                        {
                            return html;
                        }
                    }
                }
            }
        }
        catch (JsonException)
        {
            // structured payload may be plain TipTap JSON; fall back to plain text on FE
        }

        return null;
    }

    private static int DeliverableSortKey(string? code)
    {
        if (string.IsNullOrWhiteSpace(code))
        {
            return 999;
        }

        var match = Regex.Match(code, @"DEL-(\d+)", RegexOptions.IgnoreCase);
        return match.Success && int.TryParse(match.Groups[1].Value, out var n) ? n : 500;
    }

    public async Task<HumanReviewDto?> CompleteReviewAsync(
        int reviewerId,
        int requestId,
        CompleteReviewRequest request,
        CancellationToken cancellationToken = default)
    {
        var reviewReq = await assessmentRepository.GetReviewRequestByIdAsync(requestId, cancellationToken);
        if (reviewReq is null)
        {
            return null;
        }

        if (reviewReq.AssignedReviewerId.HasValue && reviewReq.AssignedReviewerId != reviewerId)
        {
            throw new UnauthorizedAccessException("Bạn không phải chuyên gia được phân công cho yêu cầu đánh giá này.");
        }

        // Pending: tiếp nhận (hoặc nâng trạng thái nếu đã gắn reviewer) rồi mới chốt điểm.
        if (reviewReq.Status == ReviewRequestStatus.Pending)
        {
            var accepted = await assessmentRepository.TryAcceptReviewRequestAsync(
                requestId,
                reviewerId,
                cancellationToken);
            if (!accepted)
            {
                throw new InvalidOperationException(
                    "Không tiếp nhận được yêu cầu đánh giá để chốt điểm. Có thể chuyên gia khác đã nhận bài.");
            }

            reviewReq = await assessmentRepository.GetReviewRequestByIdAsync(requestId, cancellationToken)
                ?? reviewReq;
        }

        if (reviewReq.AssignedReviewerId != reviewerId)
        {
            throw new UnauthorizedAccessException("Bạn không phải chuyên gia được phân công cho yêu cầu đánh giá này.");
        }

        if (reviewReq.Status != ReviewRequestStatus.Accepted)
        {
            throw new InvalidOperationException($"Yêu cầu đánh giá đang ở trạng thái {reviewReq.Status}, không thể hoàn thành.");
        }

        var submission = await artifactRepository.GetSubmissionDtoByIdAsync(reviewReq.SubmissionId, cancellationToken);
        if (submission is null)
        {
            throw new KeyNotFoundException($"Không tìm thấy bài nộp ID {reviewReq.SubmissionId}.");
        }

        var session = await simulationSessionService.GetSessionByIdAsync(reviewReq.LearnerId, submission.SessionId, cancellationToken);
        var scenarioVersionId = session?.ScenarioVersionId ?? 0;

        var rubric = await assessmentRepository.GetRubricByScenarioVersionAsync(scenarioVersionId, cancellationToken)
                     ?? await assessmentRepository.GetDefaultRubricAsync(cancellationToken);

        if (rubric is null || rubric.RubricCriteria.Count == 0)
        {
            throw new InvalidOperationException("Không tìm thấy Rubric tiêu chuẩn để chấm bài.");
        }

        decimal totalWeightedScore = 0m;
        decimal totalWeight = 0m;
        var criterionScores = new List<HumanReviewCriterionScore>();

        foreach (var inputScore in request.CriterionScores)
        {
            var matched = rubric.RubricCriteria.FirstOrDefault(c => c.Id == inputScore.RubricCriterionId);
            if (matched is null)
            {
                throw new ArgumentException($"Tiêu chí Rubric ID {inputScore.RubricCriterionId} không thuộc Rubric này.");
            }

            if (inputScore.Score < 0 || inputScore.Score > matched.MaxScore)
            {
                throw new ArgumentException($"Điểm tiêu chí '{matched.Name}' phải từ 0 đến {matched.MaxScore}.");
            }

            var normalizedScore = matched.MaxScore > 0 ? (inputScore.Score / matched.MaxScore) * 100m : inputScore.Score;
            totalWeightedScore += normalizedScore * matched.Weight;
            totalWeight += matched.Weight;

            criterionScores.Add(new HumanReviewCriterionScore
            {
                RubricCriterionId = matched.Id,
                Score = inputScore.Score,
                Comment = inputScore.Comment
            });
        }

        var finalScore = totalWeight > 0 ? Math.Round(totalWeightedScore / totalWeight, 2) : 0m;

        // Cột CriterionResultsJson NOT NULL + CHECK ISJSON — bắt buộc JSON hợp lệ khi insert.
        var criterionResultsJson = JsonSerializer.Serialize(
            criterionScores.Select(cs => new
            {
                rubricCriterionId = cs.RubricCriterionId,
                score = cs.Score,
                comment = cs.Comment
            }));

        var humanReview = new HumanReview
        {
            SubmissionId = reviewReq.SubmissionId,
            RubricId = rubric.Id,
            ReviewerId = reviewerId,
            FinalScore = finalScore,
            CriterionResultsJson = criterionResultsJson,
            OverallFeedback = request.OverallFeedback,
            ReviewedAt = DateTimeOffset.UtcNow
        };

        var savedReview = await assessmentRepository.SaveHumanReviewAsync(humanReview, criterionScores, cancellationToken);

        await assessmentRepository.CompleteReviewRequestAsync(requestId, cancellationToken);
        await artifactRepository.FinalizeSubmissionAsync(reviewReq.SubmissionId, cancellationToken);

        if (notificationPublisher is not null)
        {
            await notificationPublisher.TryNotifyAsync(
                reviewReq.LearnerId,
                NotificationType.ReviewCompleted,
                "Bài nộp đã được chấm xong",
                $"Yêu cầu chấm #{requestId} đã hoàn tất. Điểm chuyên gia: {finalScore:0.##}/100.",
                "/assessment",
                cancellationToken);
        }

        return savedReview;
    }

    public async Task<ReviewRequestDto?> RequestRevisionAsync(
        int reviewerId,
        int requestId,
        RequestRevisionRequest request,
        CancellationToken cancellationToken = default)
    {
        var reviewReq = await assessmentRepository.GetReviewRequestByIdAsync(requestId, cancellationToken);
        if (reviewReq is null)
        {
            return null;
        }

        if (reviewReq.AssignedReviewerId.HasValue && reviewReq.AssignedReviewerId != reviewerId)
        {
            throw new UnauthorizedAccessException("Bạn không phải chuyên gia được phân công cho yêu cầu đánh giá này.");
        }

        if (reviewReq.Status is not (ReviewRequestStatus.Pending or ReviewRequestStatus.Accepted))
        {
            throw new InvalidOperationException(
                $"Yêu cầu đánh giá đang ở trạng thái {reviewReq.Status}, không thể yêu cầu làm lại.");
        }

        // Pending: tiếp nhận trước rồi mới gửi yêu cầu làm lại (gắn reviewer).
        if (reviewReq.Status == ReviewRequestStatus.Pending && !reviewReq.AssignedReviewerId.HasValue)
        {
            var accepted = await assessmentRepository.TryAcceptReviewRequestAsync(
                requestId,
                reviewerId,
                cancellationToken);
            if (!accepted)
            {
                throw new InvalidOperationException(
                    "Không tiếp nhận được yêu cầu đánh giá để gửi yêu cầu làm lại.");
            }
        }

        var ok = await assessmentRepository.RequestRevisionAsync(
            requestId,
            reviewerId,
            request.Reason,
            cancellationToken);

        if (!ok)
        {
            throw new InvalidOperationException("Không gửi được yêu cầu làm lại cho bài nộp này.");
        }

        var updated = await assessmentRepository.GetReviewRequestByIdAsync(requestId, cancellationToken);
        if (updated is null)
        {
            return null;
        }

        var learnerName = await ResolveLearnerNameAsync(updated.LearnerId, cancellationToken);
        return new ReviewRequestDto(
            updated.Id,
            updated.SubmissionId,
            updated.LearnerId,
            updated.AssignedReviewerId,
            updated.RequestNote,
            updated.Status.ToString(),
            updated.RequestedAt,
            updated.AcceptedAt,
            updated.CompletedAt,
            learnerName);
    }

    // ─────────── FINAL SUBMISSION REPORT ───────────

    public async Task<FinalSubmissionReportDto?> GetFinalReportAsync(
        int userId,
        string userRole,
        int submissionId,
        CancellationToken cancellationToken = default)
    {
        var submission = await artifactRepository.GetSubmissionDtoByIdAsync(submissionId, cancellationToken);
        if (submission is null)
        {
            return null;
        }

        if (string.Equals(userRole, "LEARNER", StringComparison.OrdinalIgnoreCase))
        {
            var session = await simulationSessionService.GetSessionByIdAsync(userId, submission.SessionId, cancellationToken);
            if (session is null)
            {
                throw new UnauthorizedAccessException("Bạn không có quyền truy cập báo cáo của bài nộp này.");
            }
        }

        var aiFeedback = await assessmentRepository.GetFeedbackDtoBySubmissionIdAsync(submissionId, cancellationToken);
        var humanReview = await assessmentRepository.GetHumanReviewDtoBySubmissionIdAsync(submissionId, cancellationToken);
        var sprintReviews = await LoadSprintReviewsAsync(submission.SessionId, cancellationToken);
        var finalScore = humanReview?.FinalScore ?? aiFeedback?.SuggestedScore;

        return new FinalSubmissionReportDto(
            submission.Id,
            submission.SessionId,
            submission.Status.ToString(),
            aiFeedback,
            humanReview,
            finalScore,
            submission.SubmittedAt,
            submission.FinalizedAt,
            sprintReviews
        );
    }

    public async Task<CompetencyProgressDto> GetCompetencyProgressAsync(
        int learnerId,
        CancellationToken cancellationToken = default)
    {
        var sessions = await simulationSessionService.GetLearnerSessionsHistoryAsync(
            learnerId, null, null, null, cancellationToken);

        if (sessions.Count == 0)
        {
            var emptyAreas = BuildKnowledgeAreaProgress(
                await assessmentRepository.GetBabokTasksAsync(cancellationToken),
                [],
                []);

            return new CompetencyProgressDto(0, 0, null, [], emptyAreas);
        }

        var sessionIds = sessions.Select(session => session.Id).ToList();
        var versionIds = sessions.Select(session => session.ScenarioVersionId).Distinct().ToList();
        var difficultyByVersion = await scenarioDb.ScenarioVersions
            .AsNoTracking()
            .Where(version => versionIds.Contains(version.Id))
            .Select(version => new { version.Id, version.Difficulty })
            .ToDictionaryAsync(row => row.Id, row => row.Difficulty, cancellationToken);

        var submissions = await artifactRepository.GetSubmissionsBySessionIdsAsync(sessionIds, cancellationToken);
        var latestBySession = submissions
            .GroupBy(submission => submission.SessionId)
            .ToDictionary(
                group => group.Key,
                group => group.OrderByDescending(item => item.SubmittedAt).ThenByDescending(item => item.Id).First());

        var submissionIds = latestBySession.Values.Select(item => item.Id).ToList();
        var aiFeedbacks = submissionIds.Count == 0
            ? []
            : await assessmentRepository.GetFeedbackDtosBySubmissionIdsAsync(submissionIds, cancellationToken);
        var humanReviews = submissionIds.Count == 0
            ? []
            : await assessmentRepository.GetHumanReviewDtosBySubmissionIdsAsync(submissionIds, cancellationToken);

        var aiBySubmission = aiFeedbacks.ToDictionary(item => item.SubmissionId);
        var expertBySubmission = humanReviews.ToDictionary(item => item.SubmissionId);

        var sprintAverages = await LoadSprintAveragesAsync(sessionIds, cancellationToken);

        var rows = sessions.Select(session =>
        {
            latestBySession.TryGetValue(session.Id, out var submission);
            decimal? aiScore = null;
            decimal? expertScore = null;
            if (submission is not null)
            {
                if (aiBySubmission.TryGetValue(submission.Id, out var ai))
                {
                    aiScore = ai.SuggestedScore;
                }

                if (expertBySubmission.TryGetValue(submission.Id, out var expert))
                {
                    expertScore = expert.FinalScore;
                }
            }

            sprintAverages.TryGetValue(session.Id, out var sprintAverage);
            var display = expertScore ?? aiScore ?? sprintAverage;

            difficultyByVersion.TryGetValue(session.ScenarioVersionId, out var difficulty);
            var difficultyName = difficulty.ToString();
            if (!DifficultyScale.TryGetValue(difficultyName, out var scale))
            {
                scale = DifficultyScale["Intermediate"];
                difficultyName = ScenarioDifficulty.Intermediate.ToString();
            }

            decimal? adjusted = display.HasValue
                ? Math.Round(Math.Clamp(display.Value * scale.Factor, 0m, 100m), 2)
                : null;

            return new CompetencySessionScoreDto(
                session.Id,
                session.ScenarioVersionId,
                session.AttemptNo,
                session.Status.ToString(),
                session.StartedAt,
                session.CompletedAt,
                submission?.Id,
                aiScore,
                expertScore,
                sprintAverage,
                display,
                difficultyName,
                scale.Factor,
                adjusted,
                scale.MixWeight);
        }).ToList();

        var scoredRows = rows.Where(row => row.AdjustedScore.HasValue).ToList();
        decimal? averageRaw = scoredRows.Count == 0
            ? null
            : Math.Round(scoredRows.Average(row => row.DisplayScore!.Value), 2);
        decimal? averageAdjusted = null;
        if (scoredRows.Count > 0)
        {
            var weightSum = scoredRows.Sum(row => row.MixWeight ?? 1m);
            averageAdjusted = weightSum <= 0
                ? Math.Round(scoredRows.Average(row => row.AdjustedScore!.Value), 2)
                : Math.Round(
                    scoredRows.Sum(row => row.AdjustedScore!.Value * (row.MixWeight ?? 1m)) / weightSum,
                    2);
        }

        var completed = rows.Count(row =>
            string.Equals(row.Status, "Completed", StringComparison.OrdinalIgnoreCase) ||
            row.CompletedAt.HasValue);

        var knowledgeAreas = BuildKnowledgeAreaProgress(
            await assessmentRepository.GetBabokTasksAsync(cancellationToken),
            aiFeedbacks,
            humanReviews);

        return new CompetencyProgressDto(
            rows.Count,
            completed,
            averageAdjusted,
            rows,
            knowledgeAreas,
            averageRaw,
            "difficulty-adjusted-v1");
    }

    // ─────────── HELPERS ───────────

    private static string BuildLearnerOverallFeedback(AssessmentRuntimeResponse runtimeResponse)
    {
        if (!string.IsNullOrWhiteSpace(runtimeResponse.Summary))
        {
            var summary = runtimeResponse.Summary!.Trim();
            if (runtimeResponse.IsFallback)
            {
                summary += " (Báo cáo dự phòng khi AI provider tạm thời lỗi — chuyên gia có thể hiệu chỉnh điểm cuối.)";
            }

            return summary;
        }

        var headline = runtimeResponse.Passed
            ? $"Đạt yêu cầu sơ bộ với điểm {runtimeResponse.OverallScore:F1}/100."
            : $"Chưa đạt yêu cầu sơ bộ (điểm {runtimeResponse.OverallScore:F1}/100).";

        var parts = new List<string> { headline };
        var topStrength = runtimeResponse.Strengths?.FirstOrDefault(s => !string.IsNullOrWhiteSpace(s));
        var topGap = runtimeResponse.Weaknesses?.FirstOrDefault(s => !string.IsNullOrWhiteSpace(s));
        if (!string.IsNullOrWhiteSpace(topStrength))
        {
            parts.Add($"Điểm nổi bật: {topStrength.Trim()}");
        }

        if (!string.IsNullOrWhiteSpace(topGap))
        {
            parts.Add($"Ưu tiên cải thiện: {topGap.Trim()}");
        }

        if (runtimeResponse.IsFallback)
        {
            parts.Add("Báo cáo dự phòng khi AI provider tạm thời lỗi — chuyên gia có thể hiệu chỉnh điểm cuối.");
        }

        return string.Join(" ", parts);
    }

    /// <summary>
    /// Loại bỏ checklist file DEL / thông báo lỗi AI khỏi strengths &amp; weaknesses hiển thị cho learner.
    /// </summary>
    private static List<string> SanitizeLearnerFeedback(IEnumerable<string>? items, bool isStrength)
    {
        if (items is null)
        {
            return [];
        }

        var banned = new[]
        {
            "nhà cung cấp ai",
            "serviceunavailable",
            "api key",
            "chấm dự phòng",
            "heuristic dự phòng",
            "gemini",
            "invalidapikey",
            "có del",
            "có brd trong gói",
            "có đặc tả giải pháp",
            "có del lập kế hoạch",
            "trong hồ sơ bàn giao",
            "trong gói tài liệu phiên",
            "sprint_avg=",
            "tín hiệu nội dung=",
            "artifact liên quan="
        };

        var cleaned = new List<string>();
        foreach (var raw in items)
        {
            var text = (raw ?? string.Empty).Trim();
            if (text.Length < 12)
            {
                continue;
            }

            var lower = text.ToLowerInvariant();
            if (banned.Any(b => lower.Contains(b, StringComparison.Ordinal)))
            {
                continue;
            }

            // Strengths kiểu chỉ liệt kê có file
            if (isStrength && (lower.StartsWith("có del", StringComparison.Ordinal)
                || lower.StartsWith("có brd", StringComparison.Ordinal)
                || lower.StartsWith("có srs", StringComparison.Ordinal)
                || lower.StartsWith("có rtm", StringComparison.Ordinal)))
            {
                continue;
            }

            cleaned.Add(text);
        }

        return cleaned.Distinct(StringComparer.OrdinalIgnoreCase).Take(6).ToList();
    }

    /// <summary>
    /// Chuẩn hóa sang artifactType mà AI Runtime chấp nhận (Literal cố định).
    /// Không gửi mã template DEL-01..DEL-08 — runtime sẽ 422.
    /// </summary>
    private static string MapRuntimeArtifactType(ArtifactType? type, string? templateCode)
    {
        if (type is not null)
        {
            return type.Value switch
            {
                ArtifactType.BAP => "BAP",
                ArtifactType.StakeholderRegister => "StakeholderRegister",
                ArtifactType.BRD => "BRD",
                ArtifactType.BusinessRulesCatalog => "BusinessRulesCatalog",
                ArtifactType.SRS => "SRS",
                ArtifactType.UserStories => "UserStories",
                ArtifactType.UseCaseSpecification => "UseCaseSpecification",
                ArtifactType.ImpactAnalysis => "ImpactAnalysis",
                ArtifactType.RTM => "RTM",
                // DEL-01 / DEL-04 / DEL-06 chưa có Literal riêng → Generic
                ArtifactType.ProblemStatement => "Generic",
                ArtifactType.ElicitationNotes => "Generic",
                ArtifactType.ProcessModel => "Generic",
                _ => "Generic"
            };
        }

        var code = (templateCode ?? string.Empty).Trim().ToUpperInvariant();
        return code switch
        {
            "DEL-02" => "BAP",
            "DEL-03" => "StakeholderRegister",
            "DEL-05" => "BRD",
            "DEL-07" => "SRS",
            "DEL-08" => "RTM",
            "DEL-01" or "DEL-04" or "DEL-06" => "Generic",
            _ => "Generic"
        };
    }

    private static List<AssessmentArtifactSectionDto> ParseSections(string? structuredJson, string? plainText)
    {
        var sections = new List<AssessmentArtifactSectionDto>();

        if (!string.IsNullOrWhiteSpace(structuredJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(structuredJson);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in doc.RootElement.EnumerateObject())
                    {
                        var content = prop.Value.ValueKind == JsonValueKind.String
                            ? prop.Value.GetString() ?? string.Empty
                            : prop.Value.GetRawText();

                        sections.Add(new AssessmentArtifactSectionDto(
                            prop.Name,
                            prop.Name,
                            content));
                    }
                }
            }
            catch (JsonException)
            {
                // Fallback nếu JSON bị lỗi format
            }
        }

        if (sections.Count == 0 && !string.IsNullOrWhiteSpace(plainText))
        {
            sections.Add(new AssessmentArtifactSectionDto(
                "BODY",
                "Nội dung tài liệu",
                plainText));
        }

        return sections;
    }

    private async Task<IReadOnlyList<SprintReviewEvidenceDto>> LoadSprintReviewsAsync(
        int sessionId,
        CancellationToken cancellationToken)
    {
        var reviews = await simulationDb.SessionSprintReviews
            .AsNoTracking()
            .Where(review => review.SessionId == sessionId)
            .OrderBy(review => review.SprintNo)
            .ToListAsync(cancellationToken);

        return reviews.Select(review => new SprintReviewEvidenceDto(
            review.SprintNo,
            review.Status,
            review.SprintScore,
            review.Decision,
            review.CompressedDigest,
            DeserializeStringList(review.ChallengeQuestionsJson),
            review.ChairSpeakerName,
            review.ChairReply,
            DeserializeStringList(review.ActionItemsJson),
            DeserializeStringList(review.ApprovedPointsJson)
        )).ToList();
    }

    private async Task<Dictionary<int, decimal?>> LoadSprintAveragesAsync(
        IReadOnlyCollection<int> sessionIds,
        CancellationToken cancellationToken)
    {
        if (sessionIds.Count == 0)
        {
            return new Dictionary<int, decimal?>();
        }

        var reviews = await simulationDb.SessionSprintReviews
            .AsNoTracking()
            .Where(review => sessionIds.Contains(review.SessionId) && review.Status == "Finalized" && review.SprintScore != null)
            .Select(review => new { review.SessionId, review.SprintScore })
            .ToListAsync(cancellationToken);

        return reviews
            .GroupBy(item => item.SessionId)
            .ToDictionary(
                group => group.Key,
                group => (decimal?)Math.Round(group.Average(item => item.SprintScore!.Value), 2));
    }

    private static readonly string[] BabokKaOrder =
    [
        "BAPM", "EC", "RLCM", "SA", "RADD", "SE"
    ];

    private static IReadOnlyList<CompetencyKnowledgeAreaDto> BuildKnowledgeAreaProgress(
        IReadOnlyList<BabokTaskDto> babokTasks,
        IReadOnlyList<AIPracticeFeedbackDto> aiFeedbacks,
        IReadOnlyList<HumanReviewDto> humanReviews)
    {
        var areas = babokTasks
            .GroupBy(task => task.KnowledgeAreaCode)
            .Select(group => new
            {
                Code = group.Key,
                Name = group.First().KnowledgeAreaName,
                Description = group
                    .Select(t => t.Purpose)
                    .FirstOrDefault(p => !string.IsNullOrWhiteSpace(p)),
                TaskCodes = group.OrderBy(t => t.DisplayOrder).Select(t => t.Code).ToList(),
                Acc = new List<decimal>()
            })
            .ToList();

        var byCode = areas.ToDictionary(a => a.Code, StringComparer.OrdinalIgnoreCase);

        void Accrue(string? knowledgeAreaCode, decimal score, decimal maxScore)
        {
            if (maxScore <= 0 || string.IsNullOrWhiteSpace(knowledgeAreaCode))
            {
                return;
            }

            if (!byCode.TryGetValue(knowledgeAreaCode, out var area))
            {
                return;
            }

            area.Acc.Add(Math.Round((score / maxScore) * 100m, 2));
        }

        // Ưu tiên điểm chuyên gia; AI chỉ bổ sung khi cùng criterion chưa có expert.
        var expertCriterionIds = new HashSet<int>();
        foreach (var review in humanReviews)
        {
            foreach (var score in review.CriterionScores)
            {
                expertCriterionIds.Add(score.RubricCriterionId);
                Accrue(score.KnowledgeAreaCode, score.Score, score.MaxScore);
            }
        }

        foreach (var feedback in aiFeedbacks)
        {
            foreach (var score in feedback.CriterionScores)
            {
                if (expertCriterionIds.Contains(score.RubricCriterionId))
                {
                    continue;
                }

                Accrue(score.KnowledgeAreaCode, score.Score, score.MaxScore);
            }
        }

        return areas
            .Select(area => new CompetencyKnowledgeAreaDto(
                area.Code,
                area.Name,
                area.Acc.Count == 0 ? null : Math.Round(area.Acc.Average(), 1),
                area.Acc.Count,
                area.Description,
                area.TaskCodes))
            .OrderBy(area =>
            {
                var idx = Array.FindIndex(
                    BabokKaOrder,
                    code => string.Equals(code, area.Code, StringComparison.OrdinalIgnoreCase));
                return idx < 0 ? 99 : idx;
            })
            .ThenBy(area => area.Code)
            .ToList();
    }

    private static IReadOnlyList<string> DeserializeStringList(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<string>>(json) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static bool IsExpertReviewerRole(string? userRole) =>
        string.Equals(userRole, "EXPERT", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(userRole, "BAExpert", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(userRole, "BAEXPERT", StringComparison.OrdinalIgnoreCase);
}
