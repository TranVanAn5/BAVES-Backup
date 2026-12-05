using BAVES.Api.Modules.Notifications.Models.DTOs;
using BAVES.Api.Modules.Notifications.Models.Entities;
using BAVES.Api.Modules.Notifications.Models.Enums;
using BAVES.Api.Modules.Notifications.Repositories.Interfaces;
using BAVES.Api.Modules.Notifications.Services.Interfaces;
using BAVES.Api.Shared.Exceptions;

namespace BAVES.Api.Modules.Notifications.Services;

/// <summary>
/// Hiện thực nghiệp vụ thông báo.
/// </summary>
public sealed class NotificationService(INotificationRepository notificationRepository)
    : INotificationService
{
    /// <summary>
    /// Số bản ghi tối đa mỗi trang — chặn client đòi pageSize quá lớn gây nặng DB.
    /// </summary>
    private const int MaxPageSize = 100;

    /// <summary>
    /// Trang tối đa — chặn page quá lớn làm (page - 1) * pageSize tràn số int
    /// khi tính offset trong SQL.
    /// </summary>
    private const int MaxPage = 100_000;

    /// <summary>
    /// Độ dài tối đa của Title — khớp với cột nvarchar(200) trong DB.
    /// </summary>
    private const int MaxTitleLength = 200;

    /// <summary>
    /// Độ dài tối đa của ActionUrl — khớp với cột nvarchar(500) trong DB.
    /// </summary>
    private const int MaxActionUrlLength = 500;

    public async Task<NotificationPageDto> GetNotificationsAsync(
        int userId,
        bool unreadOnly,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        // Chặn page/pageSize vô lý ở tầng service: service là điểm vào duy nhất
        // cho các caller nội bộ, nên validate ở đây để không ai bypass được.
        if (page < 1 || page > MaxPage)
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["page"] = [$"Page must be between 1 and {MaxPage}."]
            });
        }

        if (pageSize < 1 || pageSize > MaxPageSize)
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["pageSize"] = [$"PageSize must be between 1 and {MaxPageSize}."]
            });
        }

        var (items, total) = await notificationRepository.GetNotificationsAsync(
            userId, unreadOnly, page, pageSize, cancellationToken);

        // UnreadCount đếm trên toàn bộ thông báo của user, không phụ thuộc bộ lọc,
        // để client hiển thị badge "N thông báo mới" chính xác.
        var unreadCount = await notificationRepository.CountUnreadAsync(
            userId, cancellationToken);

        return new NotificationPageDto(items, page, pageSize, total, unreadCount);
    }

    public async Task<NotificationDto?> GetNotificationByIdAsync(
        int userId,
        int notificationId,
        CancellationToken cancellationToken = default)
    {
        var notification = await notificationRepository.GetNotificationByIdAsync(
            userId, notificationId, cancellationToken);

        if (notification is null)
        {
            return null;
        }

        return ToDto(notification);
    }

    public async Task<NotificationDto?> MarkAsReadAsync(
        int userId,
        int notificationId,
        CancellationToken cancellationToken = default)
    {
        var notification = await notificationRepository.GetNotificationByIdAsync(
            userId, notificationId, cancellationToken);

        if (notification is null)
        {
            return null;
        }

        // Idempotent: đánh dấu lại thông báo đã đọc không phải lỗi,
        // và không cần ghi lại ReadAt (giữ thời điểm đọc thật).
        if (!notification.IsRead)
        {
            notification.IsRead = true;
            notification.ReadAt = DateTimeOffset.UtcNow;
            await notificationRepository.SaveChangesAsync(cancellationToken);
        }

        return ToDto(notification);
    }

    public async Task<int> MarkAllAsReadAsync(
        int userId,
        CancellationToken cancellationToken = default)
    {
        // Một câu UPDATE gọn ở tầng repository (ExecuteUpdate) — không load
        // toàn bộ entity vào memory, và số trả về = số thông báo thực sự đánh dấu.
        return await notificationRepository.MarkAllAsReadAsync(
            userId, DateTimeOffset.UtcNow, cancellationToken);
    }

    public async Task<NotificationDto> CreateAsync(
        int userId,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        CancellationToken cancellationToken = default)
    {
        // ─────────── VALIDATE ───────────
        var errors = new Dictionary<string, string[]>();

        if (string.IsNullOrWhiteSpace(title))
        {
            errors["title"] = ["Title is required and must not be empty."];
        }

        if (string.IsNullOrWhiteSpace(body))
        {
            errors["body"] = ["Body is required and must not be empty."];
        }

        // Title/ActionUrl phải vừa đúng độ dài cột trong DB (nvarchar(200)/(500)),
        // nếu không SQL Server sẽ ném lỗi 500 khi insert.
        if (!string.IsNullOrWhiteSpace(title) && title.Trim().Length > MaxTitleLength)
        {
            errors["title"] = [$"Title must not exceed {MaxTitleLength} characters."];
        }

        // ActionUrl phải là đường dẫn tương đối trong app (bắt đầu bằng "/").
        // Chặn URL tuyệt đối (http://, https://, //) để không mở điều hướng ra ngoài.
        if (!string.IsNullOrWhiteSpace(actionUrl))
        {
            var trimmed = actionUrl.Trim();

            if (!trimmed.StartsWith('/') || trimmed.StartsWith("//"))
            {
                errors["actionUrl"] = ["ActionUrl must be a relative path starting with '/'."];
            }
            else if (trimmed.Length > MaxActionUrlLength)
            {
                errors["actionUrl"] = [$"ActionUrl must not exceed {MaxActionUrlLength} characters."];
            }
        }

        if (errors.Count > 0)
        {
            throw new RequestValidationException(errors);
        }

        if (!Enum.IsDefined(type))
        {
            throw new RequestValidationException(new Dictionary<string, string[]>
            {
                ["type"] = ["Type must be one of: SubmissionReceived, ReviewRequestCreated, " +
                            "ReviewCompleted, BookingConfirmed, BookingCancelled, " +
                            "PaymentSucceeded, PaymentFailed, " +
                            "CohortJoinRequested, CohortJoinApproved, CohortJoinRejected, " +
                            "AvailabilitySetupReminder."]
            });
        }

        // ─────────── TẠO THÔNG BÁO ───────────
        var notification = new Notification
        {
            UserId = userId,
            Type = type,
            Title = title.Trim(),
            Body = body.Trim(),
            ActionUrl = string.IsNullOrWhiteSpace(actionUrl) ? null : actionUrl.Trim(),
            IsRead = false,
            ReadAt = null,
            CreatedAt = DateTimeOffset.UtcNow
        };

        notificationRepository.AddNotification(notification);

        // Sau SaveChanges, notification.Id đã có giá trị thật từ DB.
        await notificationRepository.SaveChangesAsync(cancellationToken);

        return ToDto(notification);
    }

    private static NotificationDto ToDto(Notification notification)
    {
        return new NotificationDto(
            notification.Id,
            notification.Type,
            notification.Title,
            notification.Body,
            notification.ActionUrl,
            notification.IsRead,
            notification.ReadAt,
            notification.CreatedAt);
    }
}
