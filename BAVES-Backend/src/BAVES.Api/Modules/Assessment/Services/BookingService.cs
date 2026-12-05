using BAVES.Api.Modules.Assessment.Models.DTOs;
using BAVES.Api.Modules.Assessment.Models.Entities;
using BAVES.Api.Modules.Assessment.Models.Enums;
using BAVES.Api.Modules.Assessment.Repositories.Interfaces;
using BAVES.Api.Modules.Assessment.Services.Interfaces;
using BAVES.Api.Modules.Commerce.Services.Interfaces;
using BAVES.Api.Modules.Identity.Services.Interfaces;
using BAVES.Api.Modules.Notifications.Models.Enums;
using BAVES.Api.Modules.Notifications.Services.Interfaces;
using BAVES.Api.Modules.Realtime;
using Microsoft.Extensions.Logging;

namespace BAVES.Api.Modules.Assessment.Services;

public class BookingService : IBookingService
{
    public static readonly TimeSpan MaxSessionDuration = TimeSpan.FromHours(2);
    public static readonly TimeSpan MinBookAhead = TimeSpan.FromHours(4);
    public static readonly TimeSpan MinCancelOrRescheduleAhead = TimeSpan.FromHours(2);
    /// <summary>Expert tạo/bỏ slot trống phải trước giờ bắt đầu slot ≥ 6 giờ.</summary>
    public static readonly TimeSpan MinAvailabilityEditAhead = TimeSpan.FromHours(6);
    /// <summary>Cửa sổ nhắc Chủ Nhật: mở từ 6 giờ trước 0h CN (chỉ dùng cho reminder).</summary>
    public static readonly TimeSpan PublishEarlyWindow = TimeSpan.FromHours(6);
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    private readonly IBookingRepository _bookingRepo;
    private readonly IAssessmentRepository _assessmentRepo;
    private readonly IEntitlementService _entitlementService;
    private readonly INotificationPublisher? _notificationPublisher;
    private readonly IRealtimePublisher? _realtimePublisher;
    private readonly IUserService? _userService;
    private readonly ILogger<BookingService> _logger;

    public BookingService(
        IBookingRepository bookingRepo,
        IAssessmentRepository assessmentRepo,
        IEntitlementService entitlementService,
        ILogger<BookingService> logger,
        INotificationPublisher? notificationPublisher = null,
        IRealtimePublisher? realtimePublisher = null,
        IUserService? userService = null)
    {
        _bookingRepo = bookingRepo;
        _assessmentRepo = assessmentRepo;
        _entitlementService = entitlementService;
        _notificationPublisher = notificationPublisher;
        _realtimePublisher = realtimePublisher;
        _userService = userService;
        _logger = logger;
    }

    public NextWeekWindowDto GetNextWeekPublishWindow()
    {
        var (weekStartLocal, weekEndLocal, canPublish, opensAt, closesAt) =
            ResolveNextWeekWindow(DateTimeOffset.UtcNow);
        return new NextWeekWindowDto(
            DateOnly.FromDateTime(weekStartLocal),
            weekEndLocal,
            canPublish,
            "SE Asia Standard Time (UTC+7)",
            "Chọn tuần (tối đa 8 tuần tới). Mỗi slot trống tạo/bỏ trước giờ bắt đầu ≥ 6 giờ (vd 08–10 phải trước 02:00). Slot đã đặt: đổi/hủy booking trước ≥ 2 giờ và báo learner đặt lại. Chủ Nhật vẫn nhắc set up tuần kế tiếp.",
            opensAt,
            closesAt);
    }

    public async Task<List<ExpertAvailabilitySlotDto>> PublishAvailabilitySlotsAsync(
        int expertId,
        CreateExpertAvailabilitySlotsRequest request,
        bool allowAnyDay,
        CancellationToken ct = default)
    {
        if (request.Slots is null || request.Slots.Count == 0)
        {
            throw new InvalidOperationException("Cần ít nhất một khung giờ trống.");
        }

        var now = DateTimeOffset.UtcNow;
        var vnToday = DateOnly.FromDateTime(now.ToOffset(VietnamOffset).DateTime);
        var currentWeekMonday = MondayOf(vnToday);
        // Cho phép set up tối đa 8 tuần tới (linh hoạt chọn tuần).
        var maxWeekMonday = currentWeekMonday.AddDays(7 * 8);

        var created = new List<ExpertAvailabilitySlot>();

        foreach (var item in request.Slots)
        {
            var starts = item.StartsAt.ToOffset(VietnamOffset);
            var ends = item.EndsAt.ToOffset(VietnamOffset);
            if (ends <= starts)
            {
                throw new InvalidOperationException("Thời gian kết thúc phải sau thời gian bắt đầu.");
            }

            var durationMinutes = (ends - starts).TotalMinutes;

            // Slot cố định đúng 2 giờ: 08:00–10:00 … 20:00–22:00 (giờ VN).
            if (Math.Abs(durationMinutes - MaxSessionDuration.TotalMinutes) > 0.5)
            {
                throw new InvalidOperationException("Mỗi slot phải đúng 2 giờ.");
            }

            if (starts.Minute != 0 || starts.Second != 0 || ends.Minute != 0 || ends.Second != 0)
            {
                throw new InvalidOperationException("Slot phải bắt đầu/kết thúc đúng giờ tròn (phút = 00).");
            }

            var startHour = starts.Hour;
            var endHour = ends.Hour;
            if (startHour < 8 || endHour > 22 || startHour % 2 != 0 || endHour != startHour + 2)
            {
                throw new InvalidOperationException(
                    "Chỉ chấp nhận slot 08–10, 10–12, 12–14, 14–16, 16–18, 18–20, 20–22 (giờ VN).");
            }

            if (starts < now.Add(MinAvailabilityEditAhead))
            {
                var deadline = starts.Subtract(MinAvailabilityEditAhead)
                    .ToOffset(VietnamOffset)
                    .ToString("HH:mm 'ngày' dd/MM/yyyy");
                throw new InvalidOperationException(
                    $"Phải tạo/chốt slot trước ít nhất 6 giờ so với giờ bắt đầu (hạn chót {deadline}).");
            }

            var localDate = DateOnly.FromDateTime(starts.DateTime);
            var slotWeekMonday = MondayOf(localDate);
            if (slotWeekMonday < currentWeekMonday)
            {
                throw new InvalidOperationException("Không thể set up lịch cho tuần đã qua.");
            }

            if (slotWeekMonday > maxWeekMonday)
            {
                throw new InvalidOperationException(
                    $"Chỉ được set up tối đa 8 tuần tới (đến tuần bắt đầu {maxWeekMonday:dd/MM/yyyy}).");
            }

            // Giữ tham số allowAnyDay để tương thích API cũ.
            _ = allowAnyDay;

            created.Add(new ExpertAvailabilitySlot
            {
                ExpertId = expertId,
                WeekStartDate = slotWeekMonday,
                StartsAt = starts.ToUniversalTime(),
                EndsAt = ends.ToUniversalTime(),
                Status = AvailabilitySlotStatus.Open,
                CreatedAt = now
            });
        }

        await _bookingRepo.AddSlotsAsync(created, ct);
        await _bookingRepo.SaveChangesAsync(ct);

        if (_realtimePublisher is not null)
        {
            var payload = new { expertId, count = created.Count, action = "created" };
            await _realtimePublisher.SendToUserAsync(
                expertId,
                RealtimeEvents.AvailabilityUpdated,
                payload,
                ct);
            await _realtimePublisher.SendToGroupAsync(
                RealtimeEvents.AvailabilityGroup(expertId),
                RealtimeEvents.AvailabilityUpdated,
                payload,
                ct);
        }

        return created.Select(MapSlotDto).ToList();
    }

    public async Task<List<ExpertAvailabilitySlotDto>> GetMyAvailabilitySlotsAsync(
        int expertId,
        DateOnly? weekStart,
        CancellationToken ct = default)
    {
        var rows = await _bookingRepo.GetSlotsByExpertAsync(expertId, weekStart, null, ct);
        return rows.Select(MapSlotDto).ToList();
    }

    public async Task<ExpertAvailabilitySlotDto> CancelAvailabilitySlotAsync(
        int expertId,
        int slotId,
        CancellationToken ct = default)
    {
        var slot = await _bookingRepo.GetSlotByIdAsync(slotId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy khung lịch trống ID {slotId}.");
        if (slot.ExpertId != expertId)
        {
            throw new UnauthorizedAccessException("Bạn không sở hữu khung lịch này.");
        }

        if (slot.Status == AvailabilitySlotStatus.Booked)
        {
            throw new InvalidOperationException(
                "Slot đã được đặt. Hãy dùng Đổi lịch / Hủy lịch (≥2 giờ trước) để thông báo learner chọn slot trống khác.");
        }

        if (slot.Status == AvailabilitySlotStatus.Cancelled)
        {
            return MapSlotDto(slot);
        }

        var now = DateTimeOffset.UtcNow;
        if (slot.StartsAt < now.Add(MinAvailabilityEditAhead))
        {
            var deadline = slot.StartsAt.Subtract(MinAvailabilityEditAhead)
                .ToOffset(VietnamOffset)
                .ToString("HH:mm 'ngày' dd/MM/yyyy");
            throw new InvalidOperationException(
                $"Chỉ bỏ slot trống trước ít nhất 6 giờ so với giờ bắt đầu (hạn chót {deadline}).");
        }

        slot.Status = AvailabilitySlotStatus.Cancelled;
        await _bookingRepo.UpdateSlotAsync(slot, ct);
        await _bookingRepo.SaveChangesAsync(ct);

        if (_realtimePublisher is not null)
        {
            var payload = new { expertId, slotId, action = "cancelled" };
            await _realtimePublisher.SendToUserAsync(
                expertId,
                RealtimeEvents.AvailabilityUpdated,
                payload,
                ct);
            await _realtimePublisher.SendToGroupAsync(
                RealtimeEvents.AvailabilityGroup(expertId),
                RealtimeEvents.AvailabilityUpdated,
                payload,
                ct);
        }

        return MapSlotDto(slot);
    }

    public async Task<List<ExpertAvailabilitySlotDto>> GetOpenSlotsForExpertAsync(
        int expertId,
        CancellationToken ct = default)
    {
        // Chỉ trả slot đặt được (≥ 4 giờ nữa).
        var fromUtc = DateTimeOffset.UtcNow.Add(MinBookAhead);
        var rows = await _bookingRepo.GetOpenSlotsForExpertAsync(expertId, fromUtc, ct);
        return rows.Select(MapSlotDto).ToList();
    }

    public async Task<ExpertBookingDto> CreateBookingAsync(
        int learnerId,
        CreateExpertBookingRequest request,
        CancellationToken ct = default)
    {
        var reviewRequest = await _assessmentRepo.GetReviewRequestByIdAsync(request.ReviewRequestId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy yêu cầu chấm bài ID: {request.ReviewRequestId}");

        if (reviewRequest.LearnerId != learnerId)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền đặt lịch cho bài nộp này.");
        }

        if (reviewRequest.Status != ReviewRequestStatus.Completed)
        {
            throw new InvalidOperationException(
                "Chỉ có thể đặt lịch trao đổi sau khi Chuyên gia đã hoàn tất chấm điểm bài nộp.");
        }

        if (!reviewRequest.AssignedReviewerId.HasValue)
        {
            throw new InvalidOperationException("Bài nộp chưa có Chuyên gia chấm điểm hợp lệ.");
        }

        var existingBooking = await _bookingRepo.GetByReviewRequestIdAsync(request.ReviewRequestId, ct);
        if (existingBooking != null && existingBooking.Status != BookingStatus.Cancelled)
        {
            throw new InvalidOperationException("Bài nộp này đã được đặt lịch trao đổi trước đó.");
        }

        var slot = await _bookingRepo.GetSlotByIdAsync(request.AvailabilitySlotId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy khung lịch trống ID {request.AvailabilitySlotId}.");

        if (slot.Status != AvailabilitySlotStatus.Open)
        {
            throw new InvalidOperationException("Khung lịch này không còn trống.");
        }

        if (slot.ExpertId != reviewRequest.AssignedReviewerId.Value)
        {
            throw new InvalidOperationException(
                "Khung lịch không thuộc chuyên gia đã chấm bài của bạn.");
        }

        var now = DateTimeOffset.UtcNow;
        if (slot.EndsAt <= now)
        {
            throw new InvalidOperationException("Khung lịch đã qua thời gian bắt đầu.");
        }

        if (slot.StartsAt < now.Add(MinBookAhead))
        {
            throw new InvalidOperationException(
                "Phải đặt lịch trước ít nhất 4 giờ so với giờ bắt đầu khung đã chọn.");
        }

        var duration = slot.EndsAt - slot.StartsAt;
        if (duration <= TimeSpan.Zero || duration > MaxSessionDuration)
        {
            throw new InvalidOperationException("Khung lịch không hợp lệ (tối đa 2 giờ).");
        }

        var credits = await _entitlementService.GetConsultationCreditsAsync(learnerId, ct);
        if (credits < 1)
        {
            throw new InvalidOperationException(
                "Bạn không đủ lượt booking trao đổi 1-on-1. Vui lòng đăng ký gói dịch vụ hoặc mua thêm lượt trao đổi.");
        }

        var booking = new ExpertBooking
        {
            ReviewRequestId = reviewRequest.Id,
            SubmissionId = reviewRequest.SubmissionId,
            LearnerId = learnerId,
            ExpertId = reviewRequest.AssignedReviewerId.Value,
            AvailabilitySlotId = slot.Id,
            Status = BookingStatus.Confirmed,
            ScheduledStartTime = slot.StartsAt,
            ScheduledEndTime = slot.EndsAt,
            LearnerNote = request.LearnerNote,
            CreatedAt = DateTimeOffset.UtcNow
        };

        await _bookingRepo.AddBookingAsync(booking, ct);
        await _bookingRepo.SaveChangesAsync(ct);

        slot.Status = AvailabilitySlotStatus.Booked;
        slot.BookingId = booking.Id;
        await _bookingRepo.UpdateSlotAsync(slot, ct);
        await _bookingRepo.SaveChangesAsync(ct);

        var consumed = await _entitlementService.ConsumeConsultationCreditAsync(learnerId, booking.Id, ct);
        if (!consumed)
        {
            throw new InvalidOperationException(
                "Không trừ được Consultation Credit. Vui lòng kiểm tra số dư và thử lại.");
        }

        _logger.LogInformation(
            "Learner {LearnerId} booked slot {SlotId} → booking {BookingId} with Expert {ExpertId}",
            learnerId, slot.Id, booking.Id, booking.ExpertId);

        if (_notificationPublisher is not null)
        {
            var when = booking.ScheduledStartTime!.Value.ToOffset(VietnamOffset).ToString("dd/MM/yyyy HH:mm");
            await _notificationPublisher.TryNotifyAsync(
                learnerId,
                NotificationType.BookingConfirmed,
                "Lịch tư vấn 1-on-1 đã xác nhận",
                $"Buổi trao đổi với chuyên gia đã được đặt lúc {when} (tối đa 2 giờ).",
                "/booking",
                ct);
            await _notificationPublisher.TryNotifyAsync(
                booking.ExpertId,
                NotificationType.BookingConfirmed,
                "Có lịch tư vấn 1-on-1 mới",
                $"Học viên đã đặt khung {when} (booking #{booking.Id}).",
                "/expert?tab=bookings&view=inbox",
                ct);
        }

        if (_realtimePublisher is not null)
        {
            await _realtimePublisher.SendToUsersAsync(
                [learnerId, booking.ExpertId],
                RealtimeEvents.BookingUpdated,
                new { bookingId = booking.Id, status = booking.Status.ToString() },
                ct);
        }

        return await MapToDtoAsync(booking, ct);
    }

    public async Task<List<ExpertBookingDto>> GetLearnerBookingsAsync(int learnerId, CancellationToken ct = default)
    {
        var list = await _bookingRepo.GetByLearnerIdAsync(learnerId, ct);
        var result = new List<ExpertBookingDto>(list.Count);
        foreach (var b in list)
            result.Add(await MapToDtoAsync(b, ct));
        return result;
    }

    public async Task<List<ExpertBookingDto>> GetExpertBookingsAsync(int expertId, CancellationToken ct = default)
    {
        var list = await _bookingRepo.GetByExpertIdAsync(expertId, ct);
        var result = new List<ExpertBookingDto>(list.Count);
        foreach (var b in list)
            result.Add(await MapToDtoAsync(b, ct));
        return result;
    }

    public async Task<BookingChatDossierDto> GetBookingChatDossierAsync(
        int currentUserId,
        int bookingId,
        bool isExpert,
        CancellationToken ct = default)
    {
        var booking = await _bookingRepo.GetByIdWithMessagesAsync(bookingId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy buổi trao đổi ID: {bookingId}");

        if (!isExpert && booking.LearnerId != currentUserId)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền xem phòng trao đổi này.");
        }

        if (isExpert && booking.ExpertId != currentUserId)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền xem phòng trao đổi này.");
        }

        var humanReview = await _assessmentRepo.GetHumanReviewDtoBySubmissionIdAsync(booking.SubmissionId, ct);
        var messageDtos = booking.Messages.Select(m => new ConsultationMessageDto(
            m.Id,
            m.BookingId,
            m.SenderId,
            m.SenderRole,
            m.Content,
            m.SentAt,
            m.IsRead
        )).ToList();

        return new BookingChatDossierDto(await MapToDtoAsync(booking, ct), humanReview, messageDtos);
    }

    public async Task<ConsultationMessageDto> SendMessageAsync(
        int currentUserId,
        int bookingId,
        string content,
        bool isExpert,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            throw new ArgumentException("Nội dung tin nhắn không được để trống.");
        }

        var booking = await _bookingRepo.GetByIdAsync(bookingId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy buổi trao đổi ID: {bookingId}");

        if (!isExpert && booking.LearnerId != currentUserId)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền gửi tin nhắn.");
        }

        if (isExpert && booking.ExpertId != currentUserId)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền gửi tin nhắn.");
        }

        if (booking.Status is BookingStatus.Completed or BookingStatus.Cancelled)
        {
            throw new InvalidOperationException("Buổi trao đổi đã kết thúc — không thể gửi tin nhắn.");
        }

        // Cửa sổ 2 giờ kể từ khi bắt đầu thực tế
        if (booking.ActualStartTime.HasValue &&
            DateTimeOffset.UtcNow - booking.ActualStartTime.Value >= MaxSessionDuration)
        {
            await CloseBookingInternalAsync(booking, autoClosed: true, summary: "Hệ thống tự đóng sau 2 giờ.", ct);
            throw new InvalidOperationException("Buổi trao đổi đã hết hạn 2 giờ và được hệ thống đóng.");
        }

        if (booking.Status is BookingStatus.Pending or BookingStatus.Confirmed)
        {
            EnsureScheduledWindowAllowsStart(booking, DateTimeOffset.UtcNow);
            booking.Status = BookingStatus.InProgress;
            booking.ActualStartTime ??= DateTimeOffset.UtcNow;
            await _bookingRepo.UpdateBookingAsync(booking, ct);
        }

        var message = new ConsultationMessage
        {
            BookingId = bookingId,
            SenderId = currentUserId,
            SenderRole = isExpert ? "Expert" : "Learner",
            Content = content.Trim(),
            SentAt = DateTimeOffset.UtcNow,
            IsRead = false
        };

        await _bookingRepo.AddMessageAsync(message, ct);
        await _bookingRepo.SaveChangesAsync(ct);

        var dto = new ConsultationMessageDto(
            message.Id,
            message.BookingId,
            message.SenderId,
            message.SenderRole,
            message.Content,
            message.SentAt,
            message.IsRead);

        if (_realtimePublisher is not null)
        {
            await _realtimePublisher.SendToUsersAsync(
                [booking.LearnerId, booking.ExpertId],
                RealtimeEvents.BookingChatMessage,
                dto,
                ct);
        }

        return dto;
    }

    public async Task<ExpertBookingDto> UpdateBookingStatusAsync(
        int currentUserId,
        int bookingId,
        UpdateBookingStatusRequest request,
        bool isExpert,
        CancellationToken ct = default)
    {
        var booking = await _bookingRepo.GetByIdAsync(bookingId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy buổi trao đổi ID: {bookingId}");

        EnsureBookingAccess(booking, currentUserId, isExpert);

        if (request.Status == BookingStatus.Completed)
        {
            return await CloseSessionAsync(
                isExpert ? currentUserId : booking.ExpertId,
                bookingId,
                request.ExpertSummaryNote,
                ct);
        }

        if (request.Status == BookingStatus.InProgress &&
            booking.Status is BookingStatus.Pending or BookingStatus.Confirmed)
        {
            EnsureScheduledWindowAllowsStart(booking, DateTimeOffset.UtcNow);
        }

        booking.Status = request.Status;
        if (!string.IsNullOrWhiteSpace(request.ExpertSummaryNote))
        {
            booking.ExpertSummaryNote = request.ExpertSummaryNote.Trim();
        }

        if (request.Status == BookingStatus.InProgress && !booking.ActualStartTime.HasValue)
        {
            booking.ActualStartTime = DateTimeOffset.UtcNow;
        }

        await _bookingRepo.UpdateBookingAsync(booking, ct);
        await _bookingRepo.SaveChangesAsync(ct);

        if (_realtimePublisher is not null)
        {
            await _realtimePublisher.SendToUsersAsync(
                [booking.LearnerId, booking.ExpertId],
                RealtimeEvents.BookingUpdated,
                new { bookingId = booking.Id, status = booking.Status.ToString() },
                ct);
        }

        return await MapToDtoAsync(booking, ct);
    }

    public async Task<ExpertBookingDto> CloseSessionAsync(
        int expertId,
        int bookingId,
        string? expertSummaryNote,
        CancellationToken ct = default)
    {
        var booking = await _bookingRepo.GetByIdAsync(bookingId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy buổi trao đổi ID: {bookingId}");

        if (booking.ExpertId != expertId)
        {
            throw new UnauthorizedAccessException("Chỉ chuyên gia phụ trách mới đóng được buổi trao đổi.");
        }

        if (booking.Status is BookingStatus.Completed or BookingStatus.Cancelled)
        {
            return await MapToDtoAsync(booking, ct);
        }

        await CloseBookingInternalAsync(
            booking,
            autoClosed: false,
            summary: expertSummaryNote,
            ct);

        return await MapToDtoAsync(booking, ct);
    }

    public async Task<int> AutoCloseDueSessionsAsync(CancellationToken ct = default)
    {
        var due = await _bookingRepo.GetBookingsDueForAutoCloseAsync(DateTimeOffset.UtcNow, ct);
        var count = 0;
        foreach (var booking in due)
        {
            await CloseBookingInternalAsync(
                booking,
                autoClosed: true,
                summary: booking.Status == BookingStatus.Confirmed
                    ? "Hệ thống đóng: đã qua giờ kết thúc khung lịch mà buổi chưa bắt đầu."
                    : "Hệ thống tự động đóng buổi trao đổi sau 2 giờ.",
                ct);
            count++;
        }

        if (count > 0)
        {
            _logger.LogInformation("Auto-closed {Count} consultation bookings", count);
        }

        return count;
    }

    public async Task<ExpertBookingDto> CancelBookingAsync(
        int currentUserId,
        int bookingId,
        string? cancelReason,
        bool isExpert,
        CancellationToken ct = default)
    {
        var booking = await _bookingRepo.GetByIdAsync(bookingId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy buổi trao đổi ID: {bookingId}");

        EnsureBookingAccess(booking, currentUserId, isExpert);

        if (booking.Status == BookingStatus.Completed)
        {
            throw new InvalidOperationException("Không thể hủy buổi trao đổi đã hoàn tất.");
        }

        if (booking.Status == BookingStatus.Cancelled)
        {
            return await MapToDtoAsync(booking, ct);
        }

        if (booking.Status == BookingStatus.InProgress)
        {
            throw new InvalidOperationException("Buổi đang diễn ra — không hủy được. Hãy đóng buổi trao đổi.");
        }

        var now = DateTimeOffset.UtcNow;
        EnsureMinLeadTime(booking, now, MinCancelOrRescheduleAhead, "hủy lịch");

        if (!isExpert)
        {
            var history = await _bookingRepo.GetAllByReviewRequestIdAsync(booking.ReviewRequestId, ct);
            if (history.Any(b => b.LearnerCancelUsed))
            {
                throw new InvalidOperationException(
                    "Bạn đã hủy 1 lần cho cuộc hẹn của bài nộp này. Không thể hủy thêm.");
            }

            booking.LearnerCancelUsed = true;
        }
        else
        {
            // Expert hủy thường cũng tính là đã dùng quyền đổi lịch 1 lần.
            var history = await _bookingRepo.GetAllByReviewRequestIdAsync(booking.ReviewRequestId, ct);
            if (history.Any(b => b.ExpertRescheduleUsed))
            {
                throw new InvalidOperationException(
                    "Bạn đã đổi/hủy lịch 1 lần cho cuộc hẹn này. Không thể hủy thêm — hãy yêu cầu learner đặt lại nếu cần.");
            }

            booking.ExpertRescheduleUsed = true;
        }

        await ReleaseBookingAsync(
            booking,
            cancelReason ?? (isExpert ? "Chuyên gia hủy lịch hẹn" : "Học viên hủy lịch hẹn"),
            notifyLearnerTitle: "Lịch tư vấn 1-on-1 đã hủy",
            notifyLearnerBody: isExpert
                ? BuildExpertRescheduleNotice(booking, cancelReason)
                : (string.IsNullOrWhiteSpace(cancelReason)
                    ? "Lịch tư vấn đã bị hủy."
                    : $"Lịch tư vấn đã bị hủy. Lý do: {cancelReason.Trim()}"),
            ct);

        return await MapToDtoAsync(booking, ct);
    }

    public async Task<ExpertBookingDto> RescheduleByExpertAsync(
        int expertId,
        int bookingId,
        string? reason,
        CancellationToken ct = default)
    {
        var booking = await _bookingRepo.GetByIdAsync(bookingId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy buổi trao đổi ID: {bookingId}");

        if (booking.ExpertId != expertId)
        {
            throw new UnauthorizedAccessException("Chỉ chuyên gia phụ trách mới đổi được lịch này.");
        }

        if (booking.Status is BookingStatus.Completed or BookingStatus.Cancelled)
        {
            throw new InvalidOperationException("Không thể đổi lịch cho buổi đã kết thúc/hủy.");
        }

        if (booking.Status == BookingStatus.InProgress)
        {
            throw new InvalidOperationException("Buổi đang diễn ra — không đổi lịch được.");
        }

        var now = DateTimeOffset.UtcNow;
        EnsureMinLeadTime(booking, now, MinCancelOrRescheduleAhead, "đổi lịch");

        var history = await _bookingRepo.GetAllByReviewRequestIdAsync(booking.ReviewRequestId, ct);
        if (history.Any(b => b.ExpertRescheduleUsed))
        {
            throw new InvalidOperationException(
                "Bạn đã đổi lịch 1 lần cho cuộc hẹn này. Không thể đổi thêm.");
        }

        booking.ExpertRescheduleUsed = true;

        await ReleaseBookingAsync(
            booking,
            reason ?? "Chuyên gia yêu cầu đổi lịch",
            notifyLearnerTitle: "Chuyên gia yêu cầu đặt lại lịch 1-on-1",
            notifyLearnerBody: BuildExpertRescheduleNotice(booking, reason),
            ct);

        _logger.LogInformation(
            "Expert {ExpertId} rescheduled booking {BookingId}; learner {LearnerId} must rebook",
            expertId, booking.Id, booking.LearnerId);

        return await MapToDtoAsync(booking, ct);
    }

    private async Task CloseBookingInternalAsync(
        ExpertBooking booking,
        bool autoClosed,
        string? summary,
        CancellationToken ct)
    {
        booking.Status = BookingStatus.Completed;
        booking.ActualEndTime = DateTimeOffset.UtcNow;
        booking.ActualStartTime ??= booking.ScheduledStartTime ?? booking.CreatedAt;
        booking.AutoClosed = autoClosed;
        if (!string.IsNullOrWhiteSpace(summary))
        {
            booking.ExpertSummaryNote = summary.Trim();
        }
        else if (autoClosed && string.IsNullOrWhiteSpace(booking.ExpertSummaryNote))
        {
            booking.ExpertSummaryNote = "Hệ thống tự động đóng buổi trao đổi.";
        }

        await _bookingRepo.UpdateBookingAsync(booking, ct);
        await _bookingRepo.SaveChangesAsync(ct);

        if (_realtimePublisher is not null)
        {
            await _realtimePublisher.SendToUsersAsync(
                [booking.LearnerId, booking.ExpertId],
                RealtimeEvents.BookingUpdated,
                new { bookingId = booking.Id, status = booking.Status.ToString(), autoClosed },
                ct);
        }
    }

    private static void EnsureBookingAccess(ExpertBooking booking, int currentUserId, bool isExpert)
    {
        if (!isExpert && booking.LearnerId != currentUserId)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền với buổi trao đổi này.");
        }

        if (isExpert && booking.ExpertId != currentUserId)
        {
            throw new UnauthorizedAccessException("Bạn không có quyền với buổi trao đổi này.");
        }
    }

    private static void EnsureMinLeadTime(
        ExpertBooking booking,
        DateTimeOffset utcNow,
        TimeSpan minAhead,
        string actionLabel)
    {
        if (!booking.ScheduledStartTime.HasValue)
        {
            return;
        }

        if (booking.ScheduledStartTime.Value - utcNow < minAhead)
        {
            var hours = (int)minAhead.TotalHours;
            throw new InvalidOperationException(
                $"Phải {actionLabel} trước ít nhất {hours} giờ so với giờ bắt đầu buổi hẹn.");
        }
    }

    private static string BuildExpertRescheduleNotice(ExpertBooking booking, string? reason)
    {
        var when = booking.ScheduledStartTime.HasValue
            ? booking.ScheduledStartTime.Value.ToOffset(VietnamOffset).ToString("HH:mm dd/MM/yyyy")
            : "khung đã đặt";
        var reasonText = string.IsNullOrWhiteSpace(reason) ? "" : $" Lý do: {reason.Trim()}.";
        return
            $"Chuyên gia không thể tham gia khung {when}.{reasonText} " +
            "Credit đã được hoàn. Vui lòng đặt lại 1 slot khác mà chuyên gia đã công bố và chắc chắn tham gia được.";
    }

    private async Task ReleaseBookingAsync(
        ExpertBooking booking,
        string refundReason,
        string notifyLearnerTitle,
        string notifyLearnerBody,
        CancellationToken ct)
    {
        booking.Status = BookingStatus.Cancelled;
        booking.ActualEndTime = DateTimeOffset.UtcNow;
        await _bookingRepo.UpdateBookingAsync(booking, ct);

        if (booking.AvailabilitySlotId.HasValue)
        {
            var slot = await _bookingRepo.GetSlotByIdAsync(booking.AvailabilitySlotId.Value, ct);
            if (slot is not null && slot.Status == AvailabilitySlotStatus.Booked)
            {
                if (slot.StartsAt > DateTimeOffset.UtcNow)
                {
                    slot.Status = AvailabilitySlotStatus.Open;
                    slot.BookingId = null;
                }
                else
                {
                    slot.Status = AvailabilitySlotStatus.Cancelled;
                }

                await _bookingRepo.UpdateSlotAsync(slot, ct);
            }
        }

        await _bookingRepo.SaveChangesAsync(ct);

        await _entitlementService.RefundConsultationCreditAsync(
            booking.LearnerId,
            booking.Id,
            refundReason,
            ct);

        if (_notificationPublisher is not null)
        {
            await _notificationPublisher.TryNotifyAsync(
                booking.LearnerId,
                NotificationType.BookingCancelled,
                notifyLearnerTitle,
                notifyLearnerBody,
                "/booking",
                ct);
            await _notificationPublisher.TryNotifyAsync(
                booking.ExpertId,
                NotificationType.BookingCancelled,
                "Lịch tư vấn 1-on-1 đã cập nhật",
                $"Booking #{booking.Id} đã hủy/đổi lịch. Learner cần đặt lại nếu còn nhu cầu.",
                "/expert?tab=bookings&view=inbox",
                ct);
        }
    }

    /// <summary>
    /// Chỉ cho bắt đầu / chat khi đã tới đúng khung giờ đã đặt (ngày + giờ bắt đầu).
    /// </summary>
    private static void EnsureScheduledWindowAllowsStart(ExpertBooking booking, DateTimeOffset utcNow)
    {
        if (!booking.ScheduledStartTime.HasValue)
        {
            return;
        }

        var start = booking.ScheduledStartTime.Value;
        if (utcNow < start)
        {
            var local = start.ToOffset(VietnamOffset).ToString("HH:mm 'ngày' dd/MM/yyyy");
            throw new InvalidOperationException(
                $"Chưa đến giờ hẹn. Phòng trao đổi mở từ {local} (giờ VN).");
        }

        var hardEnd = booking.ScheduledEndTime
            ?? start.Add(MaxSessionDuration);
        if (utcNow >= hardEnd)
        {
            var local = hardEnd.ToOffset(VietnamOffset).ToString("HH:mm 'ngày' dd/MM/yyyy");
            throw new InvalidOperationException(
                $"Đã quá khung giờ hẹn (kết thúc {local}). Không thể bắt đầu buổi trao đổi.");
        }
    }

    /// <summary>
    /// Tuần kế tiếp = Thứ Hai → Chủ Nhật sau Chủ Nhật đích (VN).
    /// Cửa sổ set up: từ (0h Chủ Nhật − 6 giờ) đến hết Chủ Nhật (0h Thứ Hai).
    /// </summary>
    internal static (
        DateTime weekStartLocal,
        DateOnly weekEndLocal,
        bool canPublish,
        DateTimeOffset publishOpensAt,
        DateTimeOffset publishClosesAt) ResolveNextWeekWindow(DateTimeOffset utcNow)
    {
        var vnNow = utcNow.ToOffset(VietnamOffset);
        var localDate = vnNow.Date;

        DateTime targetSunday;
        DateTime nextMonday;
        if (vnNow.DayOfWeek == DayOfWeek.Sunday)
        {
            targetSunday = localDate;
            nextMonday = localDate.AddDays(1);
        }
        else
        {
            var daysUntilSunday = ((int)DayOfWeek.Sunday - (int)vnNow.DayOfWeek + 7) % 7;
            if (daysUntilSunday == 0) daysUntilSunday = 7;
            targetSunday = localDate.AddDays(daysUntilSunday);
            nextMonday = targetSunday.AddDays(1);
        }

        // Saturday 18:00 VN → Monday 00:00 VN
        var opensLocal = targetSunday - PublishEarlyWindow;
        var closesLocal = targetSunday.AddDays(1);
        var opensAt = new DateTimeOffset(opensLocal, VietnamOffset);
        var closesAt = new DateTimeOffset(closesLocal, VietnamOffset);
        var canPublish = vnNow >= opensAt && vnNow < closesAt;

        var weekEnd = DateOnly.FromDateTime(nextMonday.AddDays(6));
        return (nextMonday, weekEnd, canPublish, opensAt, closesAt);
    }

    private static DateOnly MondayOf(DateOnly date)
    {
        var dow = date.DayOfWeek;
        var diff = dow == DayOfWeek.Sunday ? -6 : DayOfWeek.Monday - dow;
        return date.AddDays((int)diff);
    }

    private static ExpertAvailabilitySlotDto MapSlotDto(ExpertAvailabilitySlot s) =>
        new(s.Id, s.ExpertId, s.WeekStartDate, s.StartsAt, s.EndsAt, s.Status, s.BookingId, s.CreatedAt);

    private async Task<ExpertBookingDto> MapToDtoAsync(ExpertBooking b, CancellationToken ct)
    {
        var history = await _bookingRepo.GetAllByReviewRequestIdAsync(b.ReviewRequestId, ct);
        var learnerCancelUsed = history.Any(x => x.LearnerCancelUsed);
        var expertRescheduleUsed = history.Any(x => x.ExpertRescheduleUsed);
        var now = DateTimeOffset.UtcNow;
        var active = b.Status is BookingStatus.Pending or BookingStatus.Confirmed;
        var hasLeadTime = !b.ScheduledStartTime.HasValue
            || b.ScheduledStartTime.Value - now >= MinCancelOrRescheduleAhead;

        string? learnerName = null;
        if (_userService is not null)
        {
            var learner = await _userService.GetUserSummaryByIdAsync(b.LearnerId, ct);
            if (!string.IsNullOrWhiteSpace(learner?.FullName))
            {
                learnerName = learner.FullName.Trim();
            }
        }

        return new ExpertBookingDto(
            b.Id,
            b.ReviewRequestId,
            b.SubmissionId,
            b.LearnerId,
            b.ExpertId,
            b.AvailabilitySlotId,
            b.Status,
            b.ScheduledStartTime,
            b.ScheduledEndTime,
            b.ActualStartTime,
            b.ActualEndTime,
            b.LearnerNote,
            b.ExpertSummaryNote,
            b.AutoClosed,
            b.CreatedAt,
            learnerCancelUsed,
            expertRescheduleUsed,
            CanLearnerCancel: active && hasLeadTime && !learnerCancelUsed,
            CanExpertReschedule: active && hasLeadTime && !expertRescheduleUsed,
            LearnerName: learnerName);
    }
}
