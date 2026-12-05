using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using BAVES.Api.Modules.Notifications.Models.DTOs;
using BAVES.Api.Modules.Notifications.Services.Interfaces;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace BAVES.Api.Modules.Notifications.Controllers;

/// <summary>
/// Endpoint: /api/notifications
/// Quản lý hộp thư thông báo của người dùng đang đăng nhập.
///
/// Quy tắc chung:
///   - Mọi endpoint chỉ trả về thông báo CỦA CHÍNH người đang đăng nhập.
///     Thông báo của người khác → 404 (không phân biệt "không tồn tại" với
///     "không phải của bạn" để tránh rò rỉ thông tin).
///   - Ai đã đăng nhập đều đọc được (Learner, Instructor, Expert, Admin):
///     thông báo được đẩy tới đúng người nhận bởi module nghiệp vụ khác.
///   - Không có endpoint tạo thông báo — chỉ module khác gọi nội bộ
///     qua INotificationService.CreateAsync.
/// </summary>
[ApiController]
[Route("api/notifications")]
[Authorize(
    AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme,
    Policy = BAVES.Api.Shared.Authorization.Policies.AnyAuthenticated)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class NotificationsController(
    INotificationService notificationService) : ControllerBase
{
    /// <summary>
    /// Đọc userId từ JWT claim "sub".
    /// [Authorize] đã đảm bảo token hợp lệ, nhưng vẫn check format để tránh lỗi parse runtime.
    /// </summary>
    /// <exception cref="UnauthorizedAccessException">
    /// Ném khi claim "sub" không tồn tại hoặc không phải số nguyên → HTTP 401.
    /// </exception>
    private int GetUserIdOrThrow()
    {
        if (!int.TryParse(User.FindFirstValue(JwtRegisteredClaimNames.Sub),
            NumberStyles.None, CultureInfo.InvariantCulture, out var userId))
        {
            throw new UnauthorizedAccessException();
        }
        return userId;
    }

    /// <summary>
    /// GET /api/notifications
    /// Lấy danh sách thông báo của người dùng đang đăng nhập, mới nhất trước.
    ///
    ///   - unreadOnly=true → chỉ trả thông báo chưa đọc.
    ///   - Phân trang bằng page (bắt đầu từ 1) và pageSize (mặc định 20, tối đa 100).
    ///   - Response kèm unreadCount = tổng số thông báo chưa đọc (không phụ thuộc bộ lọc),
    ///     để client hiển thị badge "N thông báo mới".
    /// </summary>
    [HttpGet]
    [ProducesResponseType<NotificationPageDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<NotificationPageDto>> GetNotifications(
        [FromQuery] bool unreadOnly = false,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        var userId = GetUserIdOrThrow();

        var result = await notificationService.GetNotificationsAsync(
            userId, unreadOnly, page, pageSize, cancellationToken);

        return Ok(result);
    }

    /// <summary>
    /// GET /api/notifications/{id}
    /// Lấy chi tiết một thông báo.
    ///
    ///   - Thông báo không tồn tại hoặc không thuộc người đang đăng nhập → 404.
    /// </summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType<NotificationDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<NotificationDto>> GetNotificationById(
        [FromRoute] int id,
        CancellationToken cancellationToken)
    {
        var userId = GetUserIdOrThrow();

        var notification = await notificationService.GetNotificationByIdAsync(
            userId, id, cancellationToken);

        if (notification is null)
        {
            return NotFound();
        }

        return Ok(notification);
    }

    /// <summary>
    /// PATCH /api/notifications/{id}/read
    /// Đánh dấu một thông báo đã đọc.
    ///
    ///   - Idempotent: đánh dấu lại thông báo đã đọc vẫn trả 200 với thông báo đó.
    ///   - Thông báo không tồn tại hoặc không thuộc người đang đăng nhập → 404.
    /// </summary>
    [HttpPatch("{id:int}/read")]
    [ProducesResponseType<NotificationDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<NotificationDto>> MarkNotificationAsRead(
        [FromRoute] int id,
        CancellationToken cancellationToken)
    {
        var userId = GetUserIdOrThrow();

        var notification = await notificationService.MarkAsReadAsync(
            userId, id, cancellationToken);

        if (notification is null)
        {
            return NotFound();
        }

        return Ok(notification);
    }

    /// <summary>
    /// PATCH /api/notifications/read-all
    /// Đánh dấu TẤT CẢ thông báo chưa đọc là đã đọc.
    ///
    ///   - Trả về số thông báo thực sự được đánh dấu (những cái đã đọc trước đó không tính).
    ///   - Không có thông báo chưa đọc → 200 với count = 0.
    /// </summary>
    [HttpPatch("read-all")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> MarkAllNotificationsAsRead(
        CancellationToken cancellationToken)
    {
        var userId = GetUserIdOrThrow();

        var markedCount = await notificationService.MarkAllAsReadAsync(
            userId, cancellationToken);

        return Ok(new { markedCount });
    }
}
