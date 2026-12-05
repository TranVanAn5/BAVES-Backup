using Entity = BAVES.Api.Modules.Notifications.Models.Entities.Notification;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace BAVES.Api.Modules.Notifications.Data.Configurations;

public sealed class NotificationConfiguration : IEntityTypeConfiguration<Entity>
{
    public void Configure(EntityTypeBuilder<Entity> builder)
    {
        builder.ToTable("Notifications", "notification");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedOnAdd();
        builder.Property(x => x.Type).HasConversion<string>().HasMaxLength(40);
        builder.Property(x => x.Title).HasMaxLength(200).IsRequired();
        builder.Property(x => x.Body).IsRequired();
        builder.Property(x => x.ActionUrl).HasMaxLength(500);
        builder.Property(x => x.CreatedAt).HasPrecision(3);
        builder.Property(x => x.ReadAt).HasPrecision(3);

        // Truy vấn chính: danh sách thông báo của 1 người dùng, mới nhất trước.
        builder.HasIndex(x => new { x.UserId, x.CreatedAt });
        // Truy vấn badge "N thông báo chưa đọc".
        builder.HasIndex(x => new { x.UserId, x.IsRead });
    }
}
