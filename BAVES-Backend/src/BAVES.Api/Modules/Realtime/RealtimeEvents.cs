namespace BAVES.Api.Modules.Realtime;

public static class RealtimeEvents
{
    public const string NotificationCreated = "notificationCreated";
    public const string BookingChatMessage = "bookingChatMessage";
    public const string InstructorChatMessage = "instructorChatMessage";
    public const string BookingUpdated = "bookingUpdated";
    public const string AvailabilityUpdated = "availabilityUpdated";
    public const string ReviewUpdated = "reviewUpdated";

    public static string UserGroup(int userId) => $"user:{userId}";

    /// <summary>Nhóm theo dõi slot trống của một chuyên gia (learner đang chọn lịch).</summary>
    public static string AvailabilityGroup(int expertId) => $"availability:{expertId}";
}
