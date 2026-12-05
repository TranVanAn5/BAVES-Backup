namespace BAVES.Api.Modules.Realtime;

public interface IRealtimePublisher
{
    Task SendToUserAsync(int userId, string eventName, object payload, CancellationToken ct = default);

    Task SendToUsersAsync(
        IEnumerable<int> userIds,
        string eventName,
        object payload,
        CancellationToken ct = default);

    Task SendToGroupAsync(string groupName, string eventName, object payload, CancellationToken ct = default);
}
