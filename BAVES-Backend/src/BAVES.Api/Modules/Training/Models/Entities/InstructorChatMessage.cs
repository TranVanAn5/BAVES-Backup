namespace BAVES.Api.Modules.Training.Models.Entities;

public class InstructorChatMessage
{
    public long Id { get; set; }

    public int ConversationId { get; set; }

    public int SenderId { get; set; }

    /// <summary>"Learner" | "Instructor"</summary>
    public string SenderRole { get; set; } = string.Empty;

    public string Content { get; set; } = string.Empty;

    public DateTimeOffset SentAt { get; set; } = DateTimeOffset.UtcNow;

    public bool IsRead { get; set; }

    public InstructorConversation Conversation { get; set; } = null!;
}
