using BAVES.Api.Modules.Identity.Services.Interfaces;
using BAVES.Api.Modules.Realtime;
using BAVES.Api.Modules.Training.Models.DTOs;
using BAVES.Api.Modules.Training.Models.Entities;
using BAVES.Api.Modules.Training.Models.Enums;
using BAVES.Api.Modules.Training.Repositories.Interfaces;
using BAVES.Api.Modules.Training.Services.Interfaces;

namespace BAVES.Api.Modules.Training.Services;

public sealed class InstructorChatService(
    IInstructorChatRepository chatRepository,
    ICohortRepository cohortRepository,
    IUserService userService,
    IRealtimePublisher realtimePublisher
) : IInstructorChatService
{
    public async Task<IReadOnlyList<InstructorConversationDto>> ListConversationsAsync(
        int userId,
        string userRole,
        CancellationToken ct = default)
    {
        var asInstructor = IsInstructorSide(userRole);
        var rows = await chatRepository.ListForUserAsync(userId, asInstructor, ct);
        if (rows.Count == 0)
        {
            return [];
        }

        var profileMap = await ResolveProfilesAsync(
            rows.SelectMany(r => new[] { r.InstructorId, r.LearnerId }).Distinct(),
            ct);

        var result = new List<InstructorConversationDto>();
        foreach (var row in rows)
        {
            var recent = await chatRepository.GetMessagesAsync(row.Id, 50, ct);
            // Instructor inbox: chỉ hiện khi học viên đã gửi ít nhất 1 tin.
            if (asInstructor && recent.All(m => m.SenderRole != "Learner"))
            {
                continue;
            }

            var last = recent.LastOrDefault();
            var incomingRole = asInstructor ? "Learner" : "Instructor";
            var unread = await chatRepository.CountUnreadFromRoleAsync(row.Id, incomingRole, ct);

            result.Add(MapConversation(row, profileMap, last?.Content, unread));
        }

        return result;
    }

    public async Task<InstructorConversationDetailDto> OpenConversationAsync(
        int userId,
        string userRole,
        OpenInstructorConversationRequest request,
        CancellationToken ct = default)
    {
        var cohort = await cohortRepository.GetEntityByIdAsync(request.CohortId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy lớp học ID {request.CohortId}.");

        int instructorId;
        int learnerId;

        if (IsInstructorSide(userRole))
        {
            if (cohort.InstructorId != userId && !IsAdmin(userRole))
            {
                throw new UnauthorizedAccessException("Bạn không phụ trách lớp học này.");
            }

            learnerId = request.LearnerId
                ?? throw new ArgumentException("Giảng viên cần chỉ định learnerId để mở hội thoại.");
            instructorId = cohort.InstructorId;

            await EnsureActiveMemberAsync(cohort.Id, learnerId, ct);
        }
        else
        {
            learnerId = userId;
            instructorId = cohort.InstructorId;
            await EnsureActiveMemberAsync(cohort.Id, learnerId, ct);
        }

        var conversation = await chatRepository.GetByParticipantsAsync(instructorId, learnerId, ct);
        if (conversation is null)
        {
            conversation = new InstructorConversation
            {
                InstructorId = instructorId,
                LearnerId = learnerId,
                CohortId = cohort.Id,
                CreatedAt = DateTimeOffset.UtcNow
            };
            chatRepository.AddConversation(conversation);
            await chatRepository.SaveChangesAsync(ct);
            conversation = await chatRepository.GetByIdAsync(conversation.Id, ct)
                ?? conversation;
        }
        else if (conversation.CohortId != cohort.Id)
        {
            conversation.CohortId = cohort.Id;
            await chatRepository.SaveChangesAsync(ct);
        }

        return await BuildDetailAsync(conversation, ct);
    }

    public async Task<InstructorConversationDetailDto?> GetConversationAsync(
        int userId,
        string userRole,
        int conversationId,
        CancellationToken ct = default)
    {
        var conversation = await chatRepository.GetByIdAsync(conversationId, ct);
        if (conversation is null)
        {
            return null;
        }

        EnsureParticipant(conversation, userId, userRole);
        var incomingRole = conversation.InstructorId == userId
            ? "Learner"
            : conversation.LearnerId == userId
                ? "Instructor"
                : IsInstructorSide(userRole) ? "Learner" : "Instructor";
        await chatRepository.MarkUnreadFromRoleAsync(conversation.Id, incomingRole, ct);
        return await BuildDetailAsync(conversation, ct);
    }

    public async Task<InstructorChatMessageDto> SendMessageAsync(
        int userId,
        string userRole,
        int conversationId,
        SendInstructorChatMessageRequest request,
        CancellationToken ct = default)
    {
        var content = (request.Content ?? string.Empty).Trim();
        if (content.Length == 0)
        {
            throw new ArgumentException("Nội dung tin nhắn không được để trống.");
        }

        if (content.Length > 4000)
        {
            throw new ArgumentException("Tin nhắn tối đa 4000 ký tự.");
        }

        var conversation = await chatRepository.GetByIdAsync(conversationId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy hội thoại ID {conversationId}.");

        EnsureParticipant(conversation, userId, userRole);

        // Xác thực vẫn còn quan hệ lớp Active với giảng viên.
        await EnsureActiveRelationshipAsync(conversation, ct);

        var role = (conversation.InstructorId == userId || IsAdmin(userRole))
            ? "Instructor"
            : "Learner";

        var message = new InstructorChatMessage
        {
            ConversationId = conversation.Id,
            SenderId = userId,
            SenderRole = role,
            Content = content,
            SentAt = DateTimeOffset.UtcNow,
            IsRead = false
        };

        conversation.LastMessageAt = message.SentAt;
        chatRepository.AddMessage(message);
        await chatRepository.SaveChangesAsync(ct);

        var dto = new InstructorChatMessageDto(
            message.Id,
            message.ConversationId,
            message.SenderId,
            message.SenderRole,
            message.Content,
            message.SentAt,
            message.IsRead);

        await realtimePublisher.SendToUsersAsync(
            [conversation.InstructorId, conversation.LearnerId],
            RealtimeEvents.InstructorChatMessage,
            dto,
            ct);

        return dto;
    }

    private async Task EnsureActiveMemberAsync(int cohortId, int learnerId, CancellationToken ct)
    {
        var members = await cohortRepository.GetCohortMembersAsync(
            cohortId,
            CohortMemberStatus.Active,
            ct);
        if (!members.Any(m => m.LearnerId == learnerId))
        {
            throw new UnauthorizedAccessException(
                "Chỉ thành viên Active của lớp mới được nhắn tin với giảng viên.");
        }
    }

    private async Task EnsureActiveRelationshipAsync(
        InstructorConversation conversation,
        CancellationToken ct)
    {
        if (conversation.CohortId is int cohortId)
        {
            try
            {
                await EnsureActiveMemberAsync(cohortId, conversation.LearnerId, ct);
                return;
            }
            catch (UnauthorizedAccessException)
            {
                // thử lớp khác bên dưới
            }
        }

        var learnerCohorts = await cohortRepository.GetLearnerCohortsAsync(
            conversation.LearnerId,
            ct);
        var stillLinked = learnerCohorts.Any(c =>
            c.InstructorId == conversation.InstructorId
            && c.MemberStatus == CohortMemberStatus.Active);

        if (!stillLinked)
        {
            throw new UnauthorizedAccessException(
                "Bạn không còn thuộc lớp Active của giảng viên này nên không thể gửi tin nhắn.");
        }
    }

    private async Task<InstructorConversationDetailDto> BuildDetailAsync(
        InstructorConversation conversation,
        CancellationToken ct)
    {
        var profileMap = await ResolveProfilesAsync(
            [conversation.InstructorId, conversation.LearnerId],
            ct);
        var messages = await chatRepository.GetMessagesAsync(conversation.Id, 200, ct);
        var last = messages.LastOrDefault();
        var dto = MapConversation(conversation, profileMap, last?.Content, 0);
        return new InstructorConversationDetailDto(
            dto,
            messages.Select(m => new InstructorChatMessageDto(
                m.Id,
                m.ConversationId,
                m.SenderId,
                m.SenderRole,
                m.Content,
                m.SentAt,
                m.IsRead)).ToList());
    }

    private static InstructorConversationDto MapConversation(
        InstructorConversation row,
        IReadOnlyDictionary<int, (string Name, string? AvatarUrl)> profileMap,
        string? lastPreview,
        int unreadCount)
    {
        var instructor = profileMap.GetValueOrDefault(
            row.InstructorId,
            ($"Giảng viên #{row.InstructorId}", null));
        var learner = profileMap.GetValueOrDefault(
            row.LearnerId,
            ($"Học viên #{row.LearnerId}", null));

        return new InstructorConversationDto(
            row.Id,
            row.InstructorId,
            instructor.Name,
            instructor.AvatarUrl,
            row.LearnerId,
            learner.Name,
            learner.AvatarUrl,
            row.CohortId,
            row.Cohort?.Code,
            row.Cohort?.Name,
            row.CreatedAt,
            row.LastMessageAt,
            lastPreview,
            unreadCount);
    }

    private async Task<Dictionary<int, (string Name, string? AvatarUrl)>> ResolveProfilesAsync(
        IEnumerable<int> userIds,
        CancellationToken ct)
    {
        var ids = userIds.Distinct().ToList();
        var map = new Dictionary<int, (string Name, string? AvatarUrl)>();
        foreach (var id in ids)
        {
            try
            {
                var user = await userService.GetUserByIdAsync(id, ct);
                map[id] = (
                    string.IsNullOrWhiteSpace(user?.FullName) ? $"User #{id}" : user!.FullName,
                    user?.AvatarUrl);
            }
            catch
            {
                map[id] = ($"User #{id}", null);
            }
        }

        return map;
    }

    private static void EnsureParticipant(
        InstructorConversation conversation,
        int userId,
        string userRole)
    {
        if (IsAdmin(userRole))
        {
            return;
        }

        if (conversation.InstructorId != userId && conversation.LearnerId != userId)
        {
            throw new UnauthorizedAccessException("Bạn không thuộc hội thoại này.");
        }
    }

    private static bool IsInstructorSide(string userRole) =>
        string.Equals(userRole, "INSTRUCTOR", StringComparison.OrdinalIgnoreCase)
        || string.Equals(userRole, "ADMIN", StringComparison.OrdinalIgnoreCase);

    private static bool IsAdmin(string userRole) =>
        string.Equals(userRole, "ADMIN", StringComparison.OrdinalIgnoreCase);
}
