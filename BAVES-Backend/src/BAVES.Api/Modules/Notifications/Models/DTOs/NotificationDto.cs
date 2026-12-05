using BAVES.Api.Modules.Notifications.Models.Enums;

namespace BAVES.Api.Modules.Notifications.Models.DTOs;

/// <summary>
/// Một thông báo trả về cho client.
/// </summary>
/// <param name="Id">Id thông báo.</param>
/// <param name="Type">Loại thông báo — client dùng để render theo loại.</param>
/// <param name="Title">Tiêu đề.</param>
/// <param name="Body">Nội dung chi tiết.</param>
/// <param name="ActionUrl">Đường dẫn điều hướng khi bấm (tùy chọn).</param>
/// <param name="IsRead">Đã đọc hay chưa.</param>
/// <param name="ReadAt">Thời điểm đánh dấu đã đọc (null nếu chưa đọc).</param>
/// <param name="CreatedAt">Thời điểm tạo thông báo.</param>
public sealed record NotificationDto(
    int Id,
    NotificationType Type,
    string Title,
    string Body,
    string? ActionUrl,
    bool IsRead,
    DateTimeOffset? ReadAt,
    DateTimeOffset CreatedAt
);

/// <summary>
/// Một trang danh sách thông báo, kèm thông tin phân trang và số thông báo chưa đọc.
///
/// UnreadCount trả về TỔNG số thông báo chưa đọc của người dùng (không phụ thuộc
/// trang hiện tại và bộ lọc), để client hiển thị badge "N thông báo mới" chính xác.
/// </summary>
/// <param name="Items">Các thông báo trong trang hiện tại (mới nhất trước).</param>
/// <param name="Page">Số trang hiện tại (bắt đầu từ 1).</param>
/// <param name="PageSize">Số bản ghi mỗi trang.</param>
/// <param name="Total">Tổng số thông báo khớp bộ lọc.</param>
/// <param name="UnreadCount">Tổng số thông báo chưa đọc (không áp dụng bộ lọc).</param>
public sealed record NotificationPageDto(
    IReadOnlyList<NotificationDto> Items,
    int Page,
    int PageSize,
    int Total,
    int UnreadCount
);
