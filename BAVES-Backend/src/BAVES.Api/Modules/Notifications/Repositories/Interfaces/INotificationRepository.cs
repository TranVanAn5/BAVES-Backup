using BAVES.Api.Modules.Notifications.Models.DTOs;
using BAVES.Api.Modules.Notifications.Models.Entities;

namespace BAVES.Api.Modules.Notifications.Repositories.Interfaces;

/// <summary>
/// Truy vấn dữ liệu Notification trên bảng [notification].[Notifications].
///
/// Mọi truy vấn đều lọc theo UserId (người nhận) — người dùng chỉ được thấy
/// thông báo của chính mình. Việc lọc này nằm ở tầng repository để không thể
/// "quên" khi thêm endpoint mới.
/// </summary>
public interface INotificationRepository
{
    /// <summary>
    /// Lấy một trang thông báo của người dùng, sắp mới nhất trước.
    /// </summary>
    /// <param name="userId">Id người nhận.</param>
    /// <param name="unreadOnly">true → chỉ lấy thông báo chưa đọc.</param>
    /// <param name="page">Số trang (bắt đầu từ 1).</param>
    /// <param name="pageSize">Số bản ghi mỗi trang.</param>
    /// <param name="cancellationToken">Token huỷ.</param>
    Task<(IReadOnlyList<NotificationDto> Items, int Total)> GetNotificationsAsync(
        int userId,
        bool unreadOnly,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Đếm số thông báo chưa đọc của người dùng (không phụ thuộc bộ lọc/trang).
    /// </summary>
    Task<int> CountUnreadAsync(
        int userId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Lấy một thông báo theo Id, giới hạn theo người nhận.
    /// Trả null nếu không tồn tại hoặc không thuộc người dùng.
    /// Không dùng AsNoTracking vì cần theo dõi entity để đánh dấu đã đọc.
    /// </summary>
    Task<Notification?> GetNotificationByIdAsync(
        int userId,
        int notificationId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Thêm mới một thông báo. Id được sinh bởi database sau khi SaveChanges.
    /// </summary>
    void AddNotification(Notification notification);

    /// <summary>
    /// Đánh dấu đã đọc tất cả thông báo chưa đọc của người dùng bằng một câu UPDATE
    /// gọn (ExecuteUpdate) — không load entity vào memory.
    /// Trả về số bản ghi thực sự được cập nhật.
    /// </summary>
    Task<int> MarkAllAsReadAsync(
        int userId,
        DateTimeOffset readAt,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Lưu toàn bộ thay đổi (insert / update) trong một transaction.
    /// </summary>
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
