using BAVES.Api.Modules.Assessment.Models.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace BAVES.Api.Modules.Assessment.Data.Configurations;

public class ExpertAvailabilitySlotConfiguration : IEntityTypeConfiguration<ExpertAvailabilitySlot>
{
    public void Configure(EntityTypeBuilder<ExpertAvailabilitySlot> builder)
    {
        builder.ToTable("ExpertAvailabilitySlots", "assessment", table =>
        {
            table.HasCheckConstraint(
                "CK_ExpertAvailabilitySlots_Duration",
                "DATEDIFF(minute, [StartsAt], [EndsAt]) > 0 AND DATEDIFF(minute, [StartsAt], [EndsAt]) <= 120");
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Status).HasConversion<string>().HasMaxLength(20);
        builder.Property(x => x.WeekStartDate);
        builder.Property(x => x.StartsAt).HasPrecision(3);
        builder.Property(x => x.EndsAt).HasPrecision(3);
        builder.Property(x => x.CreatedAt).HasPrecision(3);

        builder.HasIndex(x => x.ExpertId);
        builder.HasIndex(x => new { x.ExpertId, x.WeekStartDate });
        builder.HasIndex(x => x.StartsAt);
        builder.HasIndex(x => x.BookingId);

        builder.HasOne(x => x.Booking)
            .WithMany()
            .HasForeignKey(x => x.BookingId)
            .OnDelete(DeleteBehavior.SetNull);
    }
}
