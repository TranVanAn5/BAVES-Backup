using BAVES.Api.Modules.Assessment.Models.DTOs;

namespace BAVES.Api.Modules.Assessment.Services.Interfaces;

public interface IBookingService
{
    Task<ExpertBookingDto> CreateBookingAsync(int learnerId, CreateExpertBookingRequest request, CancellationToken ct = default);
    Task<List<ExpertBookingDto>> GetLearnerBookingsAsync(int learnerId, CancellationToken ct = default);
    Task<List<ExpertBookingDto>> GetExpertBookingsAsync(int expertId, CancellationToken ct = default);
    Task<BookingChatDossierDto> GetBookingChatDossierAsync(int currentUserId, int bookingId, bool isExpert, CancellationToken ct = default);
    Task<ConsultationMessageDto> SendMessageAsync(int currentUserId, int bookingId, string content, bool isExpert, CancellationToken ct = default);
    Task<ExpertBookingDto> UpdateBookingStatusAsync(int currentUserId, int bookingId, UpdateBookingStatusRequest request, bool isExpert, CancellationToken ct = default);
    Task<ExpertBookingDto> CancelBookingAsync(int currentUserId, int bookingId, string? cancelReason, bool isExpert, CancellationToken ct = default);

    /// <summary>
    /// Expert đổi lịch (≥2h trước, tối đa 1 lần/cuộc hẹn): hủy booking hiện tại, hoàn credit,
    /// mở lại slot và báo learner đặt lại slot khác.
    /// </summary>
    Task<ExpertBookingDto> RescheduleByExpertAsync(
        int expertId,
        int bookingId,
        string? reason,
        CancellationToken ct = default);

    /// <summary>Expert đóng buổi trao đổi thủ công (kết thúc sớm).</summary>
    Task<ExpertBookingDto> CloseSessionAsync(int expertId, int bookingId, string? expertSummaryNote, CancellationToken ct = default);

    /// <summary>Job nền: tự đóng buổi quá 2 giờ / quá giờ kết thúc lịch.</summary>
    Task<int> AutoCloseDueSessionsAsync(CancellationToken ct = default);

    NextWeekWindowDto GetNextWeekPublishWindow();
    Task<List<ExpertAvailabilitySlotDto>> PublishAvailabilitySlotsAsync(
        int expertId,
        CreateExpertAvailabilitySlotsRequest request,
        bool allowAnyDay,
        CancellationToken ct = default);
    Task<List<ExpertAvailabilitySlotDto>> GetMyAvailabilitySlotsAsync(
        int expertId,
        DateOnly? weekStart,
        CancellationToken ct = default);
    Task<ExpertAvailabilitySlotDto> CancelAvailabilitySlotAsync(int expertId, int slotId, CancellationToken ct = default);
    Task<List<ExpertAvailabilitySlotDto>> GetOpenSlotsForExpertAsync(int expertId, CancellationToken ct = default);
}
