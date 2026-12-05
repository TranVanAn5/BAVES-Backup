using BAVES.Api.Modules.Training.Models.DTOs;

namespace BAVES.Api.Modules.Training.Services.Interfaces;

public interface IInstructorChatService
{
    Task<IReadOnlyList<InstructorConversationDto>> ListConversationsAsync(
        int userId,
        string userRole,
        CancellationToken ct = default);

    Task<InstructorConversationDetailDto> OpenConversationAsync(
        int userId,
        string userRole,
        OpenInstructorConversationRequest request,
        CancellationToken ct = default);

    Task<InstructorConversationDetailDto?> GetConversationAsync(
        int userId,
        string userRole,
        int conversationId,
        CancellationToken ct = default);

    Task<InstructorChatMessageDto> SendMessageAsync(
        int userId,
        string userRole,
        int conversationId,
        SendInstructorChatMessageRequest request,
        CancellationToken ct = default);
}
