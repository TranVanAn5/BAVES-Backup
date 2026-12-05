using BAVES.Api.Modules.Notifications.Models.DTOs;
using BAVES.Api.Modules.Notifications.Models.Entities;
using BAVES.Api.Modules.Notifications.Models.Enums;
using BAVES.Api.Modules.Notifications.Repositories.Interfaces;
using BAVES.Api.Modules.Notifications.Services;
using BAVES.Api.Shared.Exceptions;
using FluentAssertions;
using Moq;
using Xunit;

namespace BAVES.UnitTests.Notifications;

/// <summary>
/// Unit test cho module Notifications (4 endpoint):
///   - GET   /api/notifications
///   - GET   /api/notifications/{id}
///   - PATCH /api/notifications/{id}/read
///   - PATCH /api/notifications/read-all
///
/// Các test gọi trực tiếp NotificationService (tầng nghiệp vụ) với repository
/// giả lập (Moq), không cần database thật và không đụng tới HTTP pipeline.
///
/// Nguyên tắc phân tách được kiểm chứng ở đây:
///   - Service KHÔNG query DB trực tiếp → mọi truy vấn đi qua INotificationRepository.
///   - Mọi truy vấn đều lọc theo UserId (người nhận) → người dùng không thấy
///     thông báo của người khác.
/// </summary>
public class NotificationServiceTests
{
    private const int UserId = 42;

    private readonly Mock<INotificationRepository> _repoMock = new();
    private readonly NotificationService _sut;

    public NotificationServiceTests()
    {
        _sut = new NotificationService(_repoMock.Object);
    }

    // ─────────── HELPERS ───────────

    private static Notification CreateNotification(
        int id,
        bool isRead = false,
        NotificationType type = NotificationType.ReviewCompleted,
        string title = "Hồ sơ đã được chấm",
        string body = "Bài của bạn đã có kết quả.",
        string? actionUrl = "/sessions/1/review")
    {
        return new Notification
        {
            Id = id,
            UserId = UserId,
            Type = type,
            Title = title,
            Body = body,
            ActionUrl = actionUrl,
            IsRead = isRead,
            ReadAt = isRead ? DateTimeOffset.UtcNow : null,
            CreatedAt = DateTimeOffset.UtcNow
        };
    }

    private static NotificationDto CreateDto(int id, bool isRead = false)
    {
        return new NotificationDto(
            Id: id,
            Type: NotificationType.ReviewCompleted,
            Title: "Hồ sơ đã được chấm",
            Body: "Bài của bạn đã có kết quả.",
            ActionUrl: "/sessions/1/review",
            IsRead: isRead,
            ReadAt: isRead ? DateTimeOffset.UtcNow : null,
            CreatedAt: DateTimeOffset.UtcNow);
    }

    // ═══════════════════════════════════════════════════════════
    // GET /api/notifications
    // ═══════════════════════════════════════════════════════════

    [Fact]
    public async Task GetNotificationsAsync_ValidRequest_ReturnsPageWithUnreadCount()
    {
        // Arrange
        var items = new List<NotificationDto> { CreateDto(1), CreateDto(2) };
        _repoMock
            .Setup(r => r.GetNotificationsAsync(
                UserId, false, 1, 20, It.IsAny<CancellationToken>()))
            .ReturnsAsync((items, 2));
        _repoMock
            .Setup(r => r.CountUnreadAsync(UserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(3);

        // Act
        var result = await _sut.GetNotificationsAsync(UserId, false, 1, 20);

        // Assert
        result.Should().NotBeNull();
        result.Items.Should().HaveCount(2);
        result.Page.Should().Be(1);
        result.PageSize.Should().Be(20);
        result.Total.Should().Be(2);
        // UnreadCount đếm độc lập bộ lọc → 3 dù total là 2.
        result.UnreadCount.Should().Be(3);
    }

    [Fact]
    public async Task GetNotificationsAsync_UnreadOnlyTrue_PassesFilterToRepository()
    {
        // Arrange
        _repoMock
            .Setup(r => r.GetNotificationsAsync(
                UserId, true, 1, 20, It.IsAny<CancellationToken>()))
            .ReturnsAsync((new List<NotificationDto>(), 0));
        _repoMock
            .Setup(r => r.CountUnreadAsync(UserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(0);

        // Act
        var result = await _sut.GetNotificationsAsync(UserId, true, 1, 20);

        // Assert: bộ lọc unreadOnly phải được truyền xuống repository.
        _repoMock.Verify(
            r => r.GetNotificationsAsync(
                UserId, true, 1, 20, It.IsAny<CancellationToken>()),
            Times.Once);
        result.Items.Should().BeEmpty();
        result.Total.Should().Be(0);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(100_001)]
    public async Task GetNotificationsAsync_PageOutOfRange_ThrowsRequestValidationException(
        int page)
    {
        // Act
        var act = () => _sut.GetNotificationsAsync(UserId, false, page, 20);

        // Assert: 400 Bad Request — chặn page quá lớn làm tràn số int khi tính offset.
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("page");
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(101)]
    public async Task GetNotificationsAsync_PageSizeOutOfRange_ThrowsRequestValidationException(
        int pageSize)
    {
        // Act
        var act = () => _sut.GetNotificationsAsync(UserId, false, 1, pageSize);

        // Assert: 400 Bad Request
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("pageSize");
    }

    // ═══════════════════════════════════════════════════════════
    // GET /api/notifications/{id}
    // ═══════════════════════════════════════════════════════════

    [Fact]
    public async Task GetNotificationByIdAsync_ValidRequest_ReturnsNotification()
    {
        // Arrange
        _repoMock
            .Setup(r => r.GetNotificationByIdAsync(
                UserId, 7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(CreateNotification(7));

        // Act
        var result = await _sut.GetNotificationByIdAsync(UserId, 7);

        // Assert
        result.Should().NotBeNull();
        result!.Id.Should().Be(7);
        result.Type.Should().Be(NotificationType.ReviewCompleted);
    }

    [Fact]
    public async Task GetNotificationByIdAsync_NotFoundOrNotOwned_ReturnsNull()
    {
        // Arrange: repository lọc theo UserId nên trả null khi không của mình.
        _repoMock
            .Setup(r => r.GetNotificationByIdAsync(
                UserId, 404, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Notification?)null);

        // Act
        var result = await _sut.GetNotificationByIdAsync(UserId, 404);

        // Assert: null → Controller trả 404
        result.Should().BeNull();
    }

    // ═══════════════════════════════════════════════════════════
    // PATCH /api/notifications/{id}/read
    // ═══════════════════════════════════════════════════════════

    [Fact]
    public async Task MarkAsReadAsync_ValidRequest_MarksAsReadAndSaves()
    {
        // Arrange
        var notification = CreateNotification(7);
        _repoMock
            .Setup(r => r.GetNotificationByIdAsync(
                UserId, 7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(notification);
        _repoMock
            .Setup(r => r.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(1);

        // Act
        var result = await _sut.MarkAsReadAsync(UserId, 7);

        // Assert
        result.Should().NotBeNull();
        result!.IsRead.Should().BeTrue();
        result.ReadAt.Should().NotBeNull();
        notification.IsRead.Should().BeTrue();
        _repoMock.Verify(
            r => r.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task MarkAsReadAsync_AlreadyRead_IsIdempotentAndDoesNotSave()
    {
        // Arrange: đánh dấu lại thông báo đã đọc không phải lỗi và không ghi lại ReadAt.
        var notification = CreateNotification(7, isRead: true);
        var originalReadAt = notification.ReadAt;

        _repoMock
            .Setup(r => r.GetNotificationByIdAsync(
                UserId, 7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(notification);

        // Act
        var result = await _sut.MarkAsReadAsync(UserId, 7);

        // Assert
        result.Should().NotBeNull();
        result!.IsRead.Should().BeTrue();
        result.ReadAt.Should().Be(originalReadAt);
        _repoMock.Verify(
            r => r.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task MarkAsReadAsync_NotFoundOrNotOwned_ReturnsNull()
    {
        // Arrange
        _repoMock
            .Setup(r => r.GetNotificationByIdAsync(
                UserId, 404, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Notification?)null);

        // Act
        var result = await _sut.MarkAsReadAsync(UserId, 404);

        // Assert: null → Controller trả 404
        result.Should().BeNull();
        _repoMock.Verify(
            r => r.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    // ═══════════════════════════════════════════════════════════
    // PATCH /api/notifications/read-all
    // ═══════════════════════════════════════════════════════════

    [Fact]
    public async Task MarkAllAsReadAsync_HasUnread_MarksAllAndReturnsCount()
    {
        // Arrange: repository dùng ExecuteUpdate — trả về số bản ghi được cập nhật.
        _repoMock
            .Setup(r => r.MarkAllAsReadAsync(
                UserId, It.IsAny<DateTimeOffset>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(3);

        // Act
        var count = await _sut.MarkAllAsReadAsync(UserId);

        // Assert
        count.Should().Be(3);
        _repoMock.Verify(
            r => r.MarkAllAsReadAsync(
                UserId, It.IsAny<DateTimeOffset>(), It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task MarkAllAsReadAsync_NoUnread_ReturnsZero()
    {
        // Arrange
        _repoMock
            .Setup(r => r.MarkAllAsReadAsync(
                UserId, It.IsAny<DateTimeOffset>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(0);

        // Act
        var count = await _sut.MarkAllAsReadAsync(UserId);

        // Assert
        count.Should().Be(0);
    }

    // ═══════════════════════════════════════════════════════════
    // CreateAsync (nội bộ — module khác gọi để đẩy thông báo)
    // ═══════════════════════════════════════════════════════════

    [Fact]
    public async Task CreateAsync_ValidRequest_CreatesUnreadNotification()
    {
        // Arrange
        Notification? added = null;
        _repoMock
            .Setup(r => r.AddNotification(It.IsAny<Notification>()))
            .Callback<Notification>(n => added = n);
        _repoMock
            .Setup(r => r.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(1);

        // Act
        var result = await _sut.CreateAsync(
            UserId,
            NotificationType.BookingConfirmed,
            "  Lịch hẹn đã xác nhận  ",
            "  Buổi tư vấn diễn ra lúc 10:00 ngày mai.  ",
            "/bookings/5");

        // Assert: title/body được trim, thông báo mới luôn chưa đọc.
        result.Should().NotBeNull();
        result.Type.Should().Be(NotificationType.BookingConfirmed);
        result.Title.Should().Be("Lịch hẹn đã xác nhận");
        result.Body.Should().Be("Buổi tư vấn diễn ra lúc 10:00 ngày mai.");
        result.ActionUrl.Should().Be("/bookings/5");
        result.IsRead.Should().BeFalse();
        result.ReadAt.Should().BeNull();

        added.Should().NotBeNull();
        added!.UserId.Should().Be(UserId);
        added.IsRead.Should().BeFalse();
        _repoMock.Verify(
            r => r.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateAsync_EmptyTitle_ThrowsRequestValidationException()
    {
        // Act
        var act = () => _sut.CreateAsync(
            UserId, NotificationType.ReviewCompleted, "   ", "Nội dung");

        // Assert: 400 Bad Request
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("title");
        _repoMock.Verify(
            r => r.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreateAsync_EmptyBody_ThrowsRequestValidationException()
    {
        // Act
        var act = () => _sut.CreateAsync(
            UserId, NotificationType.ReviewCompleted, "Tiêu đề", "  ");

        // Assert: 400 Bad Request
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("body");
    }

    [Theory]
    [InlineData("https://evil.example.com/x")]
    [InlineData("http://evil.example.com")]
    [InlineData("//evil.example.com")]
    [InlineData("sessions/1")]
    public async Task CreateAsync_ActionUrlNotRelative_ThrowsRequestValidationException(
        string actionUrl)
    {
        // Act
        var act = () => _sut.CreateAsync(
            UserId, NotificationType.ReviewCompleted, "Tiêu đề", "Nội dung", actionUrl);

        // Assert: 400 Bad Request — chặn URL tuyệt đối để không mở điều hướng ra ngoài.
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("actionUrl");
    }

    [Fact]
    public async Task CreateAsync_InvalidType_ThrowsRequestValidationException()
    {
        // Act
        var act = () => _sut.CreateAsync(
            UserId, (NotificationType)99, "Tiêu đề", "Nội dung");

        // Assert: 400 Bad Request
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("type");
    }

    [Fact]
    public async Task CreateAsync_TitleTooLong_ThrowsRequestValidationException()
    {
        // Act: Title dài hơn cột nvarchar(200) trong DB → phải chặn trước khi insert,
        // nếu không SQL Server sẽ ném lỗi 500.
        var longTitle = new string('a', 201);
        var act = () => _sut.CreateAsync(
            UserId, NotificationType.ReviewCompleted, longTitle, "Nội dung");

        // Assert: 400 Bad Request
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("title");
    }

    [Fact]
    public async Task CreateAsync_ActionUrlTooLong_ThrowsRequestValidationException()
    {
        // Act: ActionUrl dài hơn cột nvarchar(500) trong DB.
        var longUrl = "/" + new string('a', 500);
        var act = () => _sut.CreateAsync(
            UserId, NotificationType.ReviewCompleted, "Tiêu đề", "Nội dung", longUrl);

        // Assert: 400 Bad Request
        var ex = await act.Should().ThrowAsync<RequestValidationException>();
        ex.Which.Errors.Should().ContainKey("actionUrl");
    }
}
