using BAVES.Api.Modules.Assessment.Services.Interfaces;

namespace BAVES.Api.Modules.Assessment.Services;

/// <summary>
/// Tự đóng buổi trao đổi 1-on-1 quá 2 giờ (InProgress) hoặc đã qua ScheduledEndTime (Confirmed).
/// </summary>
public sealed class BookingAutoCloseHostedService(
    IServiceScopeFactory scopeFactory,
    ILogger<BookingAutoCloseHostedService> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("BookingAutoCloseHostedService started (interval {Interval})", Interval);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopeFactory.CreateScope();
                var bookingService = scope.ServiceProvider.GetRequiredService<IBookingService>();
                await bookingService.AutoCloseDueSessionsAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Booking auto-close tick failed");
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
}
