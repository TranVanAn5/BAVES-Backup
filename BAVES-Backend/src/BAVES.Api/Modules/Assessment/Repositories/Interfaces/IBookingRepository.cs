using BAVES.Api.Modules.Assessment.Models.Entities;
using BAVES.Api.Modules.Assessment.Models.Enums;

namespace BAVES.Api.Modules.Assessment.Repositories.Interfaces;

public interface IBookingRepository
{
    Task<ExpertBooking?> GetByIdAsync(int id, CancellationToken ct = default);
    Task<ExpertBooking?> GetByIdWithMessagesAsync(int id, CancellationToken ct = default);
    Task<ExpertBooking?> GetByReviewRequestIdAsync(int reviewRequestId, CancellationToken ct = default);
    Task<List<ExpertBooking>> GetAllByReviewRequestIdAsync(int reviewRequestId, CancellationToken ct = default);
    Task<List<ExpertBooking>> GetByLearnerIdAsync(int learnerId, CancellationToken ct = default);
    Task<List<ExpertBooking>> GetByExpertIdAsync(int expertId, CancellationToken ct = default);
    Task AddBookingAsync(ExpertBooking booking, CancellationToken ct = default);
    Task UpdateBookingAsync(ExpertBooking booking, CancellationToken ct = default);
    Task AddMessageAsync(ConsultationMessage message, CancellationToken ct = default);
    Task<List<ConsultationMessage>> GetMessagesAsync(int bookingId, CancellationToken ct = default);

    Task<ExpertAvailabilitySlot?> GetSlotByIdAsync(int slotId, CancellationToken ct = default);
    Task<List<ExpertAvailabilitySlot>> GetSlotsByExpertAsync(
        int expertId,
        DateOnly? weekStart,
        AvailabilitySlotStatus? status,
        CancellationToken ct = default);
    Task<List<ExpertAvailabilitySlot>> GetOpenSlotsForExpertAsync(
        int expertId,
        DateTimeOffset fromUtc,
        CancellationToken ct = default);
    Task AddSlotsAsync(IEnumerable<ExpertAvailabilitySlot> slots, CancellationToken ct = default);
    Task UpdateSlotAsync(ExpertAvailabilitySlot slot, CancellationToken ct = default);

    /// <summary>InProgress quá 2 giờ kể từ ActualStartTime (hoặc Confirmed quá ScheduledEndTime).</summary>
    Task<List<ExpertBooking>> GetBookingsDueForAutoCloseAsync(
        DateTimeOffset utcNow,
        CancellationToken ct = default);

    Task SaveChangesAsync(CancellationToken ct = default);
}
