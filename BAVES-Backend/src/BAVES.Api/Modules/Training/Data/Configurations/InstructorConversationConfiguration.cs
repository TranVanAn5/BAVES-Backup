using Entity = BAVES.Api.Modules.Training.Models.Entities.InstructorConversation;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace BAVES.Api.Modules.Training.Data.Configurations;

public sealed class InstructorConversationConfiguration : IEntityTypeConfiguration<Entity>
{
    public void Configure(EntityTypeBuilder<Entity> builder)
    {
        builder.ToTable("InstructorConversations", "training");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedOnAdd();
        builder.Property(x => x.CreatedAt).HasPrecision(3);
        builder.Property(x => x.LastMessageAt).HasPrecision(3);
        builder.HasIndex(x => new { x.InstructorId, x.LearnerId }).IsUnique();
        builder.HasIndex(x => x.LearnerId);
        builder.HasIndex(x => x.InstructorId);
        builder.HasOne(x => x.Cohort)
            .WithMany()
            .HasForeignKey(x => x.CohortId)
            .OnDelete(DeleteBehavior.SetNull);
    }
}
