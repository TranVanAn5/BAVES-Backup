using BAVES.Api.Modules.Training.Data;
using BAVES.Api.Modules.Training.Models.Entities;
using BAVES.Api.Modules.Training.Repositories.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace BAVES.Api.Modules.Training.Repositories;

public sealed class InstructorChatRepository(TrainingDbContext db) : IInstructorChatRepository
{
    public Task<InstructorConversation?> GetByIdAsync(int conversationId, CancellationToken ct = default)
    {
        return db.InstructorConversations
            .Include(c => c.Cohort)
            .FirstOrDefaultAsync(c => c.Id == conversationId, ct);
    }

    public Task<InstructorConversation?> GetByParticipantsAsync(
        int instructorId,
        int learnerId,
        CancellationToken ct = default)
    {
        return db.InstructorConversations
            .Include(c => c.Cohort)
            .FirstOrDefaultAsync(
                c => c.InstructorId == instructorId && c.LearnerId == learnerId,
                ct);
    }

    public async Task<IReadOnlyList<InstructorConversation>> ListForUserAsync(
        int userId,
        bool asInstructor,
        CancellationToken ct = default)
    {
        var query = db.InstructorConversations
            .AsNoTracking()
            .Include(c => c.Cohort)
            .AsQueryable();

        query = asInstructor
            ? query.Where(c => c.InstructorId == userId)
            : query.Where(c => c.LearnerId == userId);

        return await query
            .OrderByDescending(c => c.LastMessageAt ?? c.CreatedAt)
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<InstructorChatMessage>> GetMessagesAsync(
        int conversationId,
        int take = 200,
        CancellationToken ct = default)
    {
        var newestFirst = await db.InstructorChatMessages
            .AsNoTracking()
            .Where(m => m.ConversationId == conversationId)
            .OrderByDescending(m => m.SentAt)
            .ThenByDescending(m => m.Id)
            .Take(take)
            .ToListAsync(ct);

        newestFirst.Reverse();
        return newestFirst;
    }

    public Task<int> CountUnreadFromRoleAsync(
        int conversationId,
        string senderRole,
        CancellationToken ct = default)
    {
        return db.InstructorChatMessages.CountAsync(
            m => m.ConversationId == conversationId && !m.IsRead && m.SenderRole == senderRole,
            ct);
    }

    public async Task MarkUnreadFromRoleAsync(
        int conversationId,
        string senderRole,
        CancellationToken ct = default)
    {
        var pending = await db.InstructorChatMessages
            .Where(m => m.ConversationId == conversationId && !m.IsRead && m.SenderRole == senderRole)
            .ToListAsync(ct);
        if (pending.Count == 0)
        {
            return;
        }

        foreach (var message in pending)
        {
            message.IsRead = true;
        }

        await db.SaveChangesAsync(ct);
    }

    public void AddConversation(InstructorConversation conversation) =>
        db.InstructorConversations.Add(conversation);

    public void AddMessage(InstructorChatMessage message) =>
        db.InstructorChatMessages.Add(message);

    public Task SaveChangesAsync(CancellationToken ct = default) =>
        db.SaveChangesAsync(ct);
}
