namespace BAVES.Api.Modules.Training.Models.Entities;

/// <summary>
/// Hội thoại luôn mở giữa Learner và Instructor (không phụ thuộc booking/lịch hẹn).
/// Unique theo (InstructorId, LearnerId); CohortId là ngữ cảnh lớp gần nhất.
/// </summary>
public class InstructorConversation
{
    public int Id { get; set; }

    public int InstructorId { get; set; }

    public int LearnerId { get; set; }

    /// <summary>Lớp dùng để mở/xác thực quyền gần nhất (có thể đổi khi mở từ lớp khác).</summary>
    public int? CohortId { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public DateTimeOffset? LastMessageAt { get; set; }

    public Cohort? Cohort { get; set; }

    public ICollection<InstructorChatMessage> Messages { get; set; } = new List<InstructorChatMessage>();
}
