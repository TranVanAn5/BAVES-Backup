using BAVES.Api.Modules.Assessment.Models.Enums;

namespace BAVES.Api.Modules.Assessment.Models.Entities;

/// <summary>
/// Lịch trống do Expert công bố (thường vào Chủ Nhật) cho tuần kế tiếp.
/// Mỗi slot tối đa 2 giờ; Learner đặt lịch gắn vào slot này.
/// </summary>
public class ExpertAvailabilitySlot
{
    public int Id { get; set; }

    public int ExpertId { get; set; }

    /// <summary>Ngày Thứ Hai của tuần mà slot thuộc về (date only, UTC midnight of local Monday).</summary>
    public DateOnly WeekStartDate { get; set; }

    public DateTimeOffset StartsAt { get; set; }

    public DateTimeOffset EndsAt { get; set; }

    public AvailabilitySlotStatus Status { get; set; } = AvailabilitySlotStatus.Open;

    public int? BookingId { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public ExpertBooking? Booking { get; set; }
}
