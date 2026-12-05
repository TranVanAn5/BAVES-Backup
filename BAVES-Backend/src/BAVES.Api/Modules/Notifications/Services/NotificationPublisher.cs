using BAVES.Api.Modules.Notifications.Models.Enums;
using BAVES.Api.Modules.Notifications.Services.Interfaces;
using BAVES.Api.Modules.Realtime;

namespace BAVES.Api.Modules.Notifications.Services;

public sealed class NotificationPublisher(
    INotificationService notificationService,
    IRealtimePublisher realtimePublisher,
    ILogger<NotificationPublisher> logger
) : INotificationPublisher
{
    public async Task TryNotifyAsync(
        int userId,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        CancellationToken cancellationToken = default)
    {
        if (userId <= 0)
        {
            return;
        }

        try
        {
            var dto = await notificationService.CreateAsync(
                userId, type, title, body, actionUrl, cancellationToken);

            await realtimePublisher.SendToUserAsync(
                userId,
                RealtimeEvents.NotificationCreated,
                dto,
                cancellationToken);

            // Một số luồng nghiệp vụ cũng cần refresh list (booking/review).
            if (type is NotificationType.BookingConfirmed
                or NotificationType.BookingCancelled)
            {
                await realtimePublisher.SendToUserAsync(
                    userId,
                    RealtimeEvents.BookingUpdated,
                    new { reason = type.ToString() },
                    cancellationToken);
            }
            else if (type is NotificationType.ReviewRequestCreated
                or NotificationType.ReviewCompleted
                or NotificationType.SubmissionReceived)
            {
                await realtimePublisher.SendToUserAsync(
                    userId,
                    RealtimeEvents.ReviewUpdated,
                    new { reason = type.ToString() },
                    cancellationToken);
            }
            else if (type is NotificationType.AvailabilitySetupReminder)
            {
                await realtimePublisher.SendToUserAsync(
                    userId,
                    RealtimeEvents.AvailabilityUpdated,
                    new { reason = type.ToString() },
                    cancellationToken);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(
                ex,
                "Không tạo được thông báo {Type} cho user {UserId}.",
                type,
                userId);
        }
    }

    public async Task TryNotifyManyAsync(
        IEnumerable<int> userIds,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        CancellationToken cancellationToken = default)
    {
        foreach (var userId in userIds.Distinct().Where(id => id > 0))
        {
            await TryNotifyAsync(userId, type, title, body, actionUrl, cancellationToken);
        }
    }
}
