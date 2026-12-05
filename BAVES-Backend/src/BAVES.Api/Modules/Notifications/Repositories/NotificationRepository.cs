using BAVES.Api.Modules.Notifications.Data;
using BAVES.Api.Modules.Notifications.Models.DTOs;
using BAVES.Api.Modules.Notifications.Models.Entities;
using BAVES.Api.Modules.Notifications.Repositories.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace BAVES.Api.Modules.Notifications.Repositories;

/// <summary>
/// Hiện thực truy vấn Notification trên NotificationDbContext.
/// </summary>
public sealed class NotificationRepository(NotificationDbContext db) : INotificationRepository
{
    public async Task<(IReadOnlyList<NotificationDto> Items, int Total)> GetNotificationsAsync(
        int userId,
        bool unreadOnly,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var query = db.Notifications
            .AsNoTracking()
            .Where(n => n.UserId == userId);

        if (unreadOnly)
        {
            query = query.Where(n => !n.IsRead);
        }

        var total = await query.CountAsync(cancellationToken);

        // Projection thẳng ra DTO trong SQL: chỉ lấy đúng cột cần.
        // Sắp mới nhất trước; CreatedAt trùng thì Id lớn hơn đứng trước (giao thức ổn định).
        var items = await query
            .OrderByDescending(n => n.CreatedAt)
            .ThenByDescending(n => n.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(n => new NotificationDto(
                n.Id,
                n.Type,
                n.Title,
                n.Body,
                n.ActionUrl,
                n.IsRead,
                n.ReadAt,
                n.CreatedAt))
            .ToListAsync(cancellationToken);

        return (items, total);
    }

    public Task<int> CountUnreadAsync(
        int userId,
        CancellationToken cancellationToken = default)
    {
        return db.Notifications
            .AsNoTracking()
            .CountAsync(n => n.UserId == userId && !n.IsRead, cancellationToken);
    }

    public Task<Notification?> GetNotificationByIdAsync(
        int userId,
        int notificationId,
        CancellationToken cancellationToken = default)
    {
        // Không AsNoTracking: cần theo dõi entity để đánh dấu đã đọc.
        return db.Notifications
            .FirstOrDefaultAsync(
                n => n.Id == notificationId && n.UserId == userId,
                cancellationToken);
    }

    public async Task<int> MarkAllAsReadAsync(
        int userId,
        DateTimeOffset readAt,
        CancellationToken cancellationToken = default)
    {
        // ExecuteUpdate: 1 câu UPDATE gọn, không load entity vào memory.
        // Điều kiện !n.IsRead bảo đảm chỉ đánh dấu thông báo chưa đọc
        // và số bản ghi trả về = số thông báo thực sự được đánh dấu.
        return await db.Notifications
            .Where(n => n.UserId == userId && !n.IsRead)
            .ExecuteUpdateAsync(
                setters => setters
                    .SetProperty(n => n.IsRead, true)
                    .SetProperty(n => n.ReadAt, readAt),
                cancellationToken);
    }

    public void AddNotification(Notification notification)
    {
        db.Notifications.Add(notification);
    }

    public Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        return db.SaveChangesAsync(cancellationToken);
    }
}
