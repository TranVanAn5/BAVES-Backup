using BAVES.Api.Modules.Notifications.Models.Enums;

namespace BAVES.Api.Modules.Notifications.Services.Interfaces;

/// <summary>
/// Phát thông báo an toàn từ module nghiệp vụ — lỗi tạo thông báo không làm fail transaction chính.
/// </summary>
public interface INotificationPublisher
{
    Task TryNotifyAsync(
        int userId,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        CancellationToken cancellationToken = default);

    Task TryNotifyManyAsync(
        IEnumerable<int> userIds,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        CancellationToken cancellationToken = default);
}
