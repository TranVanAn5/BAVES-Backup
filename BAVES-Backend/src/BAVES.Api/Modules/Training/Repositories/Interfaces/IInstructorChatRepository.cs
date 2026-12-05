using BAVES.Api.Modules.Training.Models.Entities;

namespace BAVES.Api.Modules.Training.Repositories.Interfaces;

public interface IInstructorChatRepository
{
    Task<InstructorConversation?> GetByIdAsync(int conversationId, CancellationToken ct = default);

    Task<InstructorConversation?> GetByParticipantsAsync(
        int instructorId,
        int learnerId,
        CancellationToken ct = default);

    Task<IReadOnlyList<InstructorConversation>> ListForUserAsync(
        int userId,
        bool asInstructor,
        CancellationToken ct = default);

    Task<IReadOnlyList<InstructorChatMessage>> GetMessagesAsync(
        int conversationId,
        int take = 200,
        CancellationToken ct = default);

    Task<int> CountUnreadFromRoleAsync(
        int conversationId,
        string senderRole,
        CancellationToken ct = default);

    Task MarkUnreadFromRoleAsync(
        int conversationId,
        string senderRole,
        CancellationToken ct = default);

    void AddConversation(InstructorConversation conversation);

    void AddMessage(InstructorChatMessage message);

    Task SaveChangesAsync(CancellationToken ct = default);
}
