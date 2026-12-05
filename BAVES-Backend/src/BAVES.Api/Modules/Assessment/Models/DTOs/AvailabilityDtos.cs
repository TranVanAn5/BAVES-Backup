using BAVES.Api.Modules.Assessment.Models.Enums;

namespace BAVES.Api.Modules.Assessment.Models.DTOs;

public record ExpertAvailabilitySlotDto(
    int Id,
    int ExpertId,
    DateOnly WeekStartDate,
    DateTimeOffset StartsAt,
    DateTimeOffset EndsAt,
    AvailabilitySlotStatus Status,
    int? BookingId,
    DateTimeOffset CreatedAt
);

public record CreateExpertAvailabilitySlotsRequest(
    List<CreateAvailabilitySlotItem> Slots
);

public record CreateAvailabilitySlotItem(
    DateTimeOffset StartsAt,
    DateTimeOffset EndsAt
);

public record NextWeekWindowDto(
    DateOnly WeekStartDate,
    DateOnly WeekEndDate,
    bool CanPublishToday,
    string TimeZoneId,
    string Guidance,
    DateTimeOffset? PublishWindowOpensAt = null,
    DateTimeOffset? PublishWindowClosesAt = null
);
