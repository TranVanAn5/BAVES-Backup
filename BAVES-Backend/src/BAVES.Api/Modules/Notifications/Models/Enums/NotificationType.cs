namespace BAVES.Api.Modules.Notifications.Models.Enums;

/// <summary>
/// Loại thông báo gửi tới người dùng.
///
/// Enum cụ thể (không dùng chuỗi tự do) để client có thể render icon/màu/hành động
/// theo từng loại, đồng thời để server tạo đúng nội dung mặc định cho từng loại.
///
/// Mỗi giá trị gắn với đúng một trigger trong hệ thống:
///   - SubmissionReceived: Learner nộp bài → Instructor biết có hàng chờ chấm.
///   - ReviewRequestCreated: Yêu cầu chấm mới → Expert/Instructor biết có việc mới.
///   - ReviewCompleted: Hồ sơ đã được chấm → Learner biết kết quả.
///   - BookingConfirmed: Lịch hẹn 1-on-1 được xác nhận → Learner biết.
///   - BookingCancelled: Lịch hẹn bị huỷ → Learner biết.
///   - PaymentSucceeded: Thanh toán thành công → người mua biết quyền đã được mở.
///   - PaymentFailed: Thanh toán thất bại → người mua biết cần thử lại.
///   - CohortJoinRequested: Learner xin vào lớp → Instructor duyệt.
///   - CohortJoinApproved: Instructor duyệt → Learner biết đã vào lớp.
///   - CohortJoinRejected: Instructor từ chối → Learner biết kết quả.
/// </summary>
public enum NotificationType
{
    /// <summary>Learner nộp bài trong một session; dành cho Instructor/Admin.</summary>
    SubmissionReceived = 0,

    /// <summary>Có yêu cầu chấm bài mới; dành cho Expert/Instructor/Admin.</summary>
    ReviewRequestCreated = 1,

    /// <summary>Hồ sơ đã được chấm và có kết quả; dành cho Learner.</summary>
    ReviewCompleted = 2,

    /// <summary>Lịch hẹn tư vấn 1-on-1 được xác nhận; dành cho Learner và Expert.</summary>
    BookingConfirmed = 3,

    /// <summary>Lịch hẹn tư vấn 1-on-1 bị huỷ; dành cho Learner và Expert.</summary>
    BookingCancelled = 4,

    /// <summary>Thanh toán thành công, quyền truy cập đã được mở; dành cho người mua.</summary>
    PaymentSucceeded = 5,

    /// <summary>Thanh toán thất bại, cần thử lại; dành cho người mua.</summary>
    PaymentFailed = 6,

    /// <summary>Học viên gửi yêu cầu tham gia lớp; dành cho Instructor.</summary>
    CohortJoinRequested = 7,

    /// <summary>Yêu cầu tham gia lớp được duyệt; dành cho Learner.</summary>
    CohortJoinApproved = 8,

    /// <summary>Yêu cầu tham gia lớp bị từ chối; dành cho Learner.</summary>
    CohortJoinRejected = 9,

    /// <summary>Nhắc Expert set up lịch trống tuần tới (Chủ Nhật).</summary>
    AvailabilitySetupReminder = 10
}
