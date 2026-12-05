using BAVES.Api.Modules.Assessment.Repositories.Interfaces;
using BAVES.Api.Modules.Assessment.Services.Interfaces;
using BAVES.Api.Modules.Identity.Models.Entities;
using BAVES.Api.Modules.Notifications.Models.Enums;
using BAVES.Api.Modules.Notifications.Services.Interfaces;
using Microsoft.AspNetCore.Identity;

namespace BAVES.Api.Modules.Assessment.Services;

/// <summary>
/// Chủ Nhật (VN): gửi nhắc Expert set up lịch trống tuần kế tiếp.
/// Mỗi slot trống chỉ tạo/bỏ trước giờ bắt đầu ≥ 6 giờ.
/// </summary>
public sealed class ExpertAvailabilityReminderHostedService(
    IServiceScopeFactory scopeFactory,
    ILogger<ExpertAvailabilityReminderHostedService> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(30);
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);
    private static readonly string[] ExpertRoles = ["EXPERT", "BAExpert", "BAEXPERT"];

    private DateOnly? _lastReminderDateVn;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("ExpertAvailabilityReminderHostedService started");
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await TickAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Expert availability reminder tick failed");
            }

            try
            {
                await Task.Delay(Interval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    private async Task TickAsync(CancellationToken ct)
    {
        var vnNow = DateTimeOffset.UtcNow.ToOffset(VietnamOffset);
        if (vnNow.DayOfWeek != DayOfWeek.Sunday)
        {
            return;
        }

        // Gửi trong khung 08:00–20:59 VN, mỗi Chủ Nhật một lần.
        if (vnNow.Hour is < 8 or > 20)
        {
            return;
        }

        var todayVn = DateOnly.FromDateTime(vnNow.DateTime);
        if (_lastReminderDateVn == todayVn)
        {
            return;
        }

        using var scope = scopeFactory.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var publisher = scope.ServiceProvider.GetService<INotificationPublisher>();
        var bookingService = scope.ServiceProvider.GetRequiredService<IBookingService>();
        var bookingRepo = scope.ServiceProvider.GetRequiredService<IBookingRepository>();

        if (publisher is null)
        {
            return;
        }

        var window = bookingService.GetNextWeekPublishWindow();
        var weekStart = window.WeekStartDate;

        var expertIds = new HashSet<int>();
        foreach (var role in ExpertRoles)
        {
            foreach (var user in await users.GetUsersInRoleAsync(role))
            {
                expertIds.Add(user.Id);
            }
        }

        if (expertIds.Count == 0)
        {
            _lastReminderDateVn = todayVn;
            return;
        }

        var needReminder = new List<int>();
        foreach (var expertId in expertIds)
        {
            var slots = await bookingRepo.GetSlotsByExpertAsync(expertId, weekStart, null, ct);
            var hasOpenOrBooked = slots.Any(s =>
                s.Status is Models.Enums.AvailabilitySlotStatus.Open
                    or Models.Enums.AvailabilitySlotStatus.Booked);
            if (!hasOpenOrBooked)
            {
                needReminder.Add(expertId);
            }
        }

        if (needReminder.Count == 0)
        {
            logger.LogInformation("Sunday reminder: all experts already set up slots for {WeekStart}", weekStart);
            _lastReminderDateVn = todayVn;
            return;
        }

        var title = "Nhắc set up lịch trống tuần tới";
        var body =
            $"Hôm nay là Chủ Nhật. Vui lòng công bố lịch trống tuần {weekStart:dd/MM}–{window.WeekEndDate:dd/MM} " +
            "(slot 2 giờ, 08–22). Mỗi slot trống tạo/bỏ trước giờ bắt đầu ≥ 6 giờ; slot đã đặt đổi/hủy booking ≥ 2 giờ.";

        await publisher.TryNotifyManyAsync(
            needReminder,
            NotificationType.AvailabilitySetupReminder,
            title,
            body,
            "/expert",
            ct);

        _lastReminderDateVn = todayVn;
        logger.LogInformation(
            "Sunday availability reminder sent to {Count} experts for week {WeekStart}",
            needReminder.Count,
            weekStart);
    }
}
