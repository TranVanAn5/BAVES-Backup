using BAVES.Api.Modules.Assessment.Data;
using BAVES.Api.Modules.Assessment.Models.Entities;
using BAVES.Api.Modules.Assessment.Models.Enums;
using BAVES.Api.Modules.Assessment.Repositories.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace BAVES.Api.Modules.Assessment.Repositories;

public class BookingRepository : IBookingRepository
{
    private readonly AssessmentDbContext _db;

    public BookingRepository(AssessmentDbContext db)
    {
        _db = db;
    }

    public async Task<ExpertBooking?> GetByIdAsync(int id, CancellationToken ct = default)
    {
        return await _db.ExpertBookings
            .Include(b => b.ReviewRequest)
            .FirstOrDefaultAsync(b => b.Id == id, ct);
    }

    public async Task<ExpertBooking?> GetByIdWithMessagesAsync(int id, CancellationToken ct = default)
    {
        return await _db.ExpertBookings
            .Include(b => b.ReviewRequest)
            .Include(b => b.Messages.OrderBy(m => m.SentAt))
            .FirstOrDefaultAsync(b => b.Id == id, ct);
    }

    public async Task<ExpertBooking?> GetByReviewRequestIdAsync(int reviewRequestId, CancellationToken ct = default)
    {
        return await _db.ExpertBookings
            .Where(b => b.ReviewRequestId == reviewRequestId)
            .OrderByDescending(b => b.CreatedAt)
            .FirstOrDefaultAsync(ct);
    }

    public async Task<List<ExpertBooking>> GetAllByReviewRequestIdAsync(int reviewRequestId, CancellationToken ct = default)
    {
        return await _db.ExpertBookings
            .Where(b => b.ReviewRequestId == reviewRequestId)
            .OrderByDescending(b => b.CreatedAt)
            .ToListAsync(ct);
    }

    public async Task<List<ExpertBooking>> GetByLearnerIdAsync(int learnerId, CancellationToken ct = default)
    {
        return await _db.ExpertBookings
            .Where(b => b.LearnerId == learnerId)
            .OrderByDescending(b => b.CreatedAt)
            .ToListAsync(ct);
    }

    public async Task<List<ExpertBooking>> GetByExpertIdAsync(int expertId, CancellationToken ct = default)
    {
        return await _db.ExpertBookings
            .Where(b => b.ExpertId == expertId)
            .OrderByDescending(b => b.CreatedAt)
            .ToListAsync(ct);
    }

    public async Task AddBookingAsync(ExpertBooking booking, CancellationToken ct = default)
    {
        await _db.ExpertBookings.AddAsync(booking, ct);
    }

    public Task UpdateBookingAsync(ExpertBooking booking, CancellationToken ct = default)
    {
        _db.ExpertBookings.Update(booking);
        return Task.CompletedTask;
    }

    public async Task AddMessageAsync(ConsultationMessage message, CancellationToken ct = default)
    {
        await _db.ConsultationMessages.AddAsync(message, ct);
    }

    public async Task<List<ConsultationMessage>> GetMessagesAsync(int bookingId, CancellationToken ct = default)
    {
        return await _db.ConsultationMessages
            .Where(m => m.BookingId == bookingId)
            .OrderBy(m => m.SentAt)
            .ToListAsync(ct);
    }

    public Task<ExpertAvailabilitySlot?> GetSlotByIdAsync(int slotId, CancellationToken ct = default) =>
        _db.ExpertAvailabilitySlots.FirstOrDefaultAsync(s => s.Id == slotId, ct);

    public async Task<List<ExpertAvailabilitySlot>> GetSlotsByExpertAsync(
        int expertId,
        DateOnly? weekStart,
        AvailabilitySlotStatus? status,
        CancellationToken ct = default)
    {
        var q = _db.ExpertAvailabilitySlots.AsQueryable().Where(s => s.ExpertId == expertId);
        if (weekStart.HasValue)
            q = q.Where(s => s.WeekStartDate == weekStart.Value);
        if (status.HasValue)
            q = q.Where(s => s.Status == status.Value);
        return await q.OrderBy(s => s.StartsAt).ToListAsync(ct);
    }

    public async Task<List<ExpertAvailabilitySlot>> GetOpenSlotsForExpertAsync(
        int expertId,
        DateTimeOffset fromUtc,
        CancellationToken ct = default)
    {
        return await _db.ExpertAvailabilitySlots
            .Where(s =>
                s.ExpertId == expertId &&
                s.Status == AvailabilitySlotStatus.Open &&
                s.StartsAt >= fromUtc)
            .OrderBy(s => s.StartsAt)
            .ToListAsync(ct);
    }

    public async Task AddSlotsAsync(IEnumerable<ExpertAvailabilitySlot> slots, CancellationToken ct = default)
    {
        await _db.ExpertAvailabilitySlots.AddRangeAsync(slots, ct);
    }

    public Task UpdateSlotAsync(ExpertAvailabilitySlot slot, CancellationToken ct = default)
    {
        _db.ExpertAvailabilitySlots.Update(slot);
        return Task.CompletedTask;
    }

    public async Task<List<ExpertBooking>> GetBookingsDueForAutoCloseAsync(
        DateTimeOffset utcNow,
        CancellationToken ct = default)
    {
        var cutoff = utcNow.AddHours(-2);
        return await _db.ExpertBookings
            .Where(b =>
                (b.Status == BookingStatus.InProgress &&
                 b.ActualStartTime != null &&
                 b.ActualStartTime <= cutoff)
                ||
                (b.Status == BookingStatus.Confirmed &&
                 b.ScheduledEndTime != null &&
                 b.ScheduledEndTime <= utcNow))
            .ToListAsync(ct);
    }

    public Task SaveChangesAsync(CancellationToken ct = default) =>
        _db.SaveChangesAsync(ct);
}
