using BAVES.Api.Modules.Notifications.Models.DTOs;
using BAVES.Api.Modules.Notifications.Models.Enums;

namespace BAVES.Api.Modules.Notifications.Services.Interfaces;

/// <summary>
/// Service nghiệp vụ thông báo.
///
/// Được dùng theo 2 hướng:
///   1. Từ client (module Notification): đọc danh sách, xem chi tiết, đánh dấu đã đọc.
///   2. Từ module khác (Assessment, Commerce, Simulation...): tạo thông báo cho người dùng
///      qua <see cref="CreateAsync"/>. Việc này là cross-module write — module khác
///      không cần biết cấu trúc bảng, chỉ cần biết "có thông báo cho user này".
///
/// Service KHÔNG truy vấn DbContext trực tiếp — mọi truy vấn đi qua
/// INotificationRepository, để giữ đúng ranh giới module.
/// </summary>
public interface INotificationService
{
    /// <summary>
    /// Lấy một trang thông báo của người dùng đang đăng nhập.
    /// </summary>
    /// <param name="userId">Id người dùng (lấy từ JWT).</param>
    /// <param name="unreadOnly">true → chỉ lấy thông báo chưa đọc.</param>
    /// <param name="page">Số trang (bắt đầu từ 1).</param>
    /// <param name="pageSize">Số bản ghi mỗi trang.</param>
    /// <param name="cancellationToken">Token huỷ.</param>
    Task<NotificationPageDto> GetNotificationsAsync(
        int userId,
        bool unreadOnly,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Lấy chi tiết một thông báo.
    /// Trả null nếu thông báo không tồn tại hoặc không thuộc người dùng (controller map 404).
    /// </summary>
    Task<NotificationDto?> GetNotificationByIdAsync(
        int userId,
        int notificationId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Đánh dấu một thông báo đã đọc.
    /// Idempotent: đánh dấu lại thông báo đã đọc vẫn trả về thông báo đó, không lỗi.
    /// Trả null nếu thông báo không tồn tại hoặc không thuộc người dùng.
    /// </summary>
    Task<NotificationDto?> MarkAsReadAsync(
        int userId,
        int notificationId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Đánh dấu TẤT CẢ thông báo chưa đọc của người dùng là đã đọc.
    /// Trả về số thông báo thực sự được đánh dấu (những cái đã đọc trước đó không tính).
    /// </summary>
    Task<int> MarkAllAsReadAsync(
        int userId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Tạo một thông báo cho người dùng.
    ///
    /// Đây là API nội bộ — module khác gọi để đẩy thông báo tới người dùng.
    /// Không có endpoint HTTP tương ứng: client không tự tạo thông báo cho mình.
    ///
    /// Quy tắc:
    ///   - Title không được rỗng → ném RequestValidationException (400).
    ///   - Body không được rỗng → ném RequestValidationException (400).
    ///   - ActionUrl tùy chọn; nếu có thì phải là đường dẫn tương đối bắt đầu bằng "/"
    ///     (chặn URL tuyệt đối để không mở cửa sổ điều hướng ra ngoài app).
    /// </summary>
    /// <param name="userId">Id người nhận.</param>
    /// <param name="type">Loại thông báo.</param>
    /// <param name="title">Tiêu đề.</param>
    /// <param name="body">Nội dung.</param>
    /// <param name="actionUrl">Đường dẫn điều hướng (tùy chọn).</param>
    /// <param name="cancellationToken">Token huỷ.</param>
    /// <returns>Thông báo vừa tạo (kèm Id do database sinh).</returns>
    Task<NotificationDto> CreateAsync(
        int userId,
        NotificationType type,
        string title,
        string body,
        string? actionUrl = null,
        CancellationToken cancellationToken = default);
}
