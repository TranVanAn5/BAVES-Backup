using Microsoft.AspNetCore.SignalR;

namespace BAVES.Api.Modules.Realtime;

public sealed class RealtimePublisher(
    IHubContext<AppRealtimeHub> hub,
    ILogger<RealtimePublisher> logger
) : IRealtimePublisher
{
    public async Task SendToUserAsync(
        int userId,
        string eventName,
        object payload,
        CancellationToken ct = default)
    {
        if (userId <= 0 || string.IsNullOrWhiteSpace(eventName))
        {
            return;
        }

        try
        {
            await hub.Clients
                .Group(RealtimeEvents.UserGroup(userId))
                .SendAsync(eventName, payload, ct);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "SignalR push {Event} → user {UserId} thất bại.", eventName, userId);
        }
    }

    public async Task SendToUsersAsync(
        IEnumerable<int> userIds,
        string eventName,
        object payload,
        CancellationToken ct = default)
    {
        foreach (var userId in userIds.Distinct().Where(id => id > 0))
        {
            await SendToUserAsync(userId, eventName, payload, ct);
        }
    }

    public async Task SendToGroupAsync(
        string groupName,
        string eventName,
        object payload,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(groupName) || string.IsNullOrWhiteSpace(eventName))
        {
            return;
        }

        try
        {
            await hub.Clients.Group(groupName).SendAsync(eventName, payload, ct);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "SignalR push {Event} → group {Group} thất bại.", eventName, groupName);
        }
    }
}
