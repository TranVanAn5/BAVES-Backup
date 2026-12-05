using BAVES.Api.Modules.Notifications.Models.Entities;
using Microsoft.EntityFrameworkCore;

namespace BAVES.Api.Modules.Notifications.Data;

/// <summary>
/// DbContext riêng của module Notification.
/// Mỗi module sở hữu schema riêng để giữ ranh giới dữ liệu (module-owned schema).
/// </summary>
public sealed class NotificationDbContext(DbContextOptions<NotificationDbContext> options)
    : DbContext(options)
{
    public DbSet<Notification> Notifications => Set<Notification>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.HasDefaultSchema("notification");
        modelBuilder.ApplyConfigurationsFromAssembly(
            typeof(NotificationDbContext).Assembly,
            type => type.Namespace == "BAVES.Api.Modules.Notifications.Data.Configurations");
    }
}
