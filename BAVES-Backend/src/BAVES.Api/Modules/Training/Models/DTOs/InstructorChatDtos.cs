namespace BAVES.Api.Modules.Training.Models.DTOs;

public sealed record InstructorChatMessageDto(
    long Id,
    int ConversationId,
    int SenderId,
    string SenderRole,
    string Content,
    DateTimeOffset SentAt,
    bool IsRead
);

public sealed record InstructorConversationDto(
    int Id,
    int InstructorId,
    string InstructorName,
    string? InstructorAvatarUrl,
    int LearnerId,
    string LearnerName,
    string? LearnerAvatarUrl,
    int? CohortId,
    string? CohortCode,
    string? CohortName,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastMessageAt,
    string? LastMessagePreview,
    int UnreadCount
);

public sealed record InstructorConversationDetailDto(
    InstructorConversationDto Conversation,
    IReadOnlyList<InstructorChatMessageDto> Messages
);

public sealed record OpenInstructorConversationRequest(
    int CohortId,
    int? LearnerId
);

public sealed record SendInstructorChatMessageRequest(
    string Content
);
