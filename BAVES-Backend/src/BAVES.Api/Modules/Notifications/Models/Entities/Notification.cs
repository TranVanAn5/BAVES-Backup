using BAVES.Api.Modules.Notifications.Models.Enums;

namespace BAVES.Api.Modules.Notifications.Models.Entities;

/// <summary>
/// Một thông báo gửi tới một người dùng.
///
/// Thông báo là bản ghi "bất biến về nội dung" (đã gửi thì không sửa nội dung),
/// nhưng trạng thái đọc thì có thể thay đổi (người dùng đánh dấu đã đọc).
///
/// Không có FK cứng tới [identity].[Users] vì module Notification không sở hữu
/// bảng Users; module Identity là chủ sở hữu. Quan hệ được bảo đảm ở tầng service
/// (chỉ ghi thông báo cho UserId đã tồn tại) và ở tầng nghiệp vụ khi đọc.
/// </summary>
public class Notification
{
    public int Id { get; set; }

    /// <summary>Id người nhận (identity.Users.Id).</summary>
    public int UserId { get; set; }

    /// <summary>Loại thông báo — quyết định cách client render.</summary>
    public NotificationType Type { get; set; }

    /// <summary>Tiêu đề ngắn, hiển thị nổi bật.</summary>
    public string Title { get; set; } = null!;

    /// <summary>Nội dung chi tiết của thông báo.</summary>
    public string Body { get; set; } = null!;

    /// <summary>
    /// Đường dẫn tương đối trong app để client điều hướng khi người dùng bấm thông báo.
    /// Tùy chọn — có thể null nếu thông báo chỉ để đọc.
    /// </summary>
    public string? ActionUrl { get; set; }

    /// <summary>Người dùng đã đọc thông báo chưa.</summary>
    public bool IsRead { get; set; }

    /// <summary>Thời điểm người dùng đánh dấu đã đọc. Null nếu chưa đọc.</summary>
    public DateTimeOffset? ReadAt { get; set; }

    /// <summary>Thời điểm thông báo được tạo.</summary>
    public DateTimeOffset CreatedAt { get; set; }
}
