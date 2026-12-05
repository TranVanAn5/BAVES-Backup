using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace BAVES.Api.Modules.Realtime;

[Authorize]
public sealed class AppRealtimeHub : Hub
{
    public override async Task OnConnectedAsync()
    {
        var userId = ResolveUserId(Context.User);
        if (userId is int id)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, RealtimeEvents.UserGroup(id));
        }

        await base.OnConnectedAsync();
    }

    /// <summary>Learner theo dõi slot trống của expert khi đang chọn lịch.</summary>
    public Task WatchAvailability(int expertId)
    {
        if (expertId <= 0) return Task.CompletedTask;
        return Groups.AddToGroupAsync(Context.ConnectionId, RealtimeEvents.AvailabilityGroup(expertId));
    }

    public Task UnwatchAvailability(int expertId)
    {
        if (expertId <= 0) return Task.CompletedTask;
        return Groups.RemoveFromGroupAsync(Context.ConnectionId, RealtimeEvents.AvailabilityGroup(expertId));
    }

    private static int? ResolveUserId(ClaimsPrincipal? user)
    {
        if (user is null) return null;
        var raw =
            user.FindFirstValue("sub")
            ?? user.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? user.FindFirstValue(ClaimTypes.Name);
        return int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var id) && id > 0
            ? id
            : null;
    }
}
