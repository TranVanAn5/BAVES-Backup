using CohortEntity = BAVES.Api.Modules.Training.Models.Entities.Cohort;
using CohortMemberEntity = BAVES.Api.Modules.Training.Models.Entities.CohortMember;
using AssignmentEntity = BAVES.Api.Modules.Training.Models.Entities.Assignment;
using InstructorConversationEntity = BAVES.Api.Modules.Training.Models.Entities.InstructorConversation;
using InstructorChatMessageEntity = BAVES.Api.Modules.Training.Models.Entities.InstructorChatMessage;
using Microsoft.EntityFrameworkCore;

namespace BAVES.Api.Modules.Training.Data;

public sealed class TrainingDbContext(DbContextOptions<TrainingDbContext> options) : DbContext(options)
{
    public DbSet<CohortEntity> Cohorts => Set<CohortEntity>();
    public DbSet<CohortMemberEntity> CohortMembers => Set<CohortMemberEntity>();
    public DbSet<AssignmentEntity> Assignments => Set<AssignmentEntity>();
    public DbSet<InstructorConversationEntity> InstructorConversations => Set<InstructorConversationEntity>();
    public DbSet<InstructorChatMessageEntity> InstructorChatMessages => Set<InstructorChatMessageEntity>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.HasDefaultSchema("training");
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(TrainingDbContext).Assembly,
            type => type.Namespace == "BAVES.Api.Modules.Training.Data.Configurations");
    }
}
