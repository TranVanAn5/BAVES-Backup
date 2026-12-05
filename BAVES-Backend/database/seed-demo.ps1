# Standard demo seed for a fresh BAVES database (Docker SQL or local).
# Idempotent enough to re-run on an empty schema. Does not grant All Access to the learner.
# Password for the four demo accounts: antran596
#
#   powershell -File database/seed-demo.ps1

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

# localhost:1433 on this machine is the Windows SQL instance (sa / appsettings).
# Demo data for the Docker stack is loaded inside baves-sqlserver, where ./database is /database.
function Invoke-DockerSqlFile([string]$containerPath) {
  $bash = "/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P `"`$MSSQL_SA_PASSWORD`" -C -I -b -d BAVES -f 65001 -i $containerPath"
  & docker exec baves-sqlserver /bin/bash -c $bash
  if ($LASTEXITCODE -ne 0) { throw "sqlcmd failed: $containerPath" }
}

function Invoke-SqlBatches([string]$sql, [int]$timeout = 180) {
  $tmp = Join-Path $root '_seed-demo-batch.sql'
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllText($tmp, $sql, $utf8)
  try { Invoke-DockerSqlFile '/database/_seed-demo-batch.sql' }
  finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
}

function Invoke-SqlFile([string]$name) {
  Write-Host ">> $name"
  Invoke-DockerSqlFile ("/database/" + ($name -replace '\\','/'))
}

Write-Host '>> schema patches'
Invoke-SqlBatches @'
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

IF COL_LENGTH(N'commerce.Plans', N'ConsultationCredits') IS NULL
  ALTER TABLE [commerce].[Plans] ADD [ConsultationCredits] int NOT NULL CONSTRAINT [DF_Plans_ConsultationCredits] DEFAULT (0);

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_Plans_PlanType')
  ALTER TABLE [commerce].[Plans] DROP CONSTRAINT [CK_Plans_PlanType];

IF COL_LENGTH(N'scenario.ScenarioVersions', N'IsFreeAccess') IS NULL
  ALTER TABLE [scenario].[ScenarioVersions] ADD [IsFreeAccess] bit NOT NULL CONSTRAINT [DF_ScenarioVersions_IsFreeAccess] DEFAULT (0);

IF COL_LENGTH(N'commerce.Orders', N'PaymentBankBin') IS NULL
  ALTER TABLE [commerce].[Orders] ADD [PaymentBankBin] nvarchar(20) NULL;
IF COL_LENGTH(N'commerce.Orders', N'PaymentAccountNumber') IS NULL
  ALTER TABLE [commerce].[Orders] ADD [PaymentAccountNumber] nvarchar(64) NULL;
IF COL_LENGTH(N'commerce.Orders', N'PaymentAccountName') IS NULL
  ALTER TABLE [commerce].[Orders] ADD [PaymentAccountName] nvarchar(255) NULL;
IF COL_LENGTH(N'commerce.Orders', N'PaymentDescription') IS NULL
  ALTER TABLE [commerce].[Orders] ADD [PaymentDescription] nvarchar(100) NULL;

IF COL_LENGTH(N'artifact.ArtifactTemplates', N'DeliverableCode') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [DeliverableCode] nvarchar(20) NULL;
IF COL_LENGTH(N'artifact.ArtifactTemplates', N'Category') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [Category] nvarchar(80) NULL;
IF COL_LENGTH(N'artifact.ArtifactTemplates', N'DefaultTitle') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [DefaultTitle] nvarchar(200) NULL;
IF COL_LENGTH(N'artifact.ArtifactTemplates', N'IssueKeyPrefix') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [IssueKeyPrefix] nvarchar(20) NULL;
IF COL_LENGTH(N'artifact.ArtifactTemplates', N'DisplayOrder') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [DisplayOrder] int NOT NULL CONSTRAINT [DF_ArtifactTemplates_DisplayOrder] DEFAULT (0);
IF COL_LENGTH(N'artifact.ArtifactTemplates', N'SkeletonHtmlContent') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [SkeletonHtmlContent] nvarchar(max) NULL;
IF COL_LENGTH(N'artifact.ArtifactTemplates', N'SampleHtmlContent') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [SampleHtmlContent] nvarchar(max) NULL;
IF COL_LENGTH(N'artifact.ArtifactTemplates', N'ChecklistJson') IS NULL
  ALTER TABLE [artifact].[ArtifactTemplates] ADD [ChecklistJson] nvarchar(max) NULL;

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_ArtifactTemplates_ArtifactType')
  ALTER TABLE [artifact].[ArtifactTemplates] DROP CONSTRAINT [CK_ArtifactTemplates_ArtifactType];

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_KnowledgeItems_Category')
  ALTER TABLE [scenario].[KnowledgeItems] DROP CONSTRAINT [CK_KnowledgeItems_Category];
ALTER TABLE [scenario].[KnowledgeItems] WITH CHECK ADD CONSTRAINT [CK_KnowledgeItems_Category]
  CHECK ([Category] IN (N'BusinessFact', N'Process', N'Data', N'Policy', N'System', N'Constraint', N'Stakeholder', N'BusinessRule', N'Security'));

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_ScenarioEvents_TriggerType')
  ALTER TABLE [scenario].[ScenarioEvents] DROP CONSTRAINT [CK_ScenarioEvents_TriggerType];
ALTER TABLE [scenario].[ScenarioEvents] WITH CHECK ADD CONSTRAINT [CK_ScenarioEvents_TriggerType]
  CHECK ([TriggerType] IN (N'Manual', N'MessageCount', N'TimeElapsed', N'Condition', N'AfterSprintEnds'));

ALTER TABLE [scenario].[StakeholderPersonas] ALTER COLUMN [CommunicationStyle] nvarchar(1000) NULL;

IF COL_LENGTH(N'scenario.ScenarioVersions', N'ReviewComment') IS NULL
  ALTER TABLE [scenario].[ScenarioVersions] ADD [ReviewComment] nvarchar(4000) NULL;
IF COL_LENGTH(N'scenario.ScenarioVersions', N'ReviewedAt') IS NULL
  ALTER TABLE [scenario].[ScenarioVersions] ADD [ReviewedAt] datetimeoffset(3) NULL;
IF COL_LENGTH(N'scenario.ScenarioVersions', N'ReviewedByUserId') IS NULL
  ALTER TABLE [scenario].[ScenarioVersions] ADD [ReviewedByUserId] int NULL;
IF COL_LENGTH(N'scenario.ScenarioVersions', N'SubmittedForReviewAt') IS NULL
  ALTER TABLE [scenario].[ScenarioVersions] ADD [SubmittedForReviewAt] datetimeoffset(3) NULL;

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_ScenarioVersions_Status')
  ALTER TABLE [scenario].[ScenarioVersions] DROP CONSTRAINT [CK_ScenarioVersions_Status];
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_ScenarioVersions_Status')
  ALTER TABLE [scenario].[ScenarioVersions] WITH CHECK ADD CONSTRAINT [CK_ScenarioVersions_Status]
    CHECK ([Status] IN (N'Draft', N'Published', N'Archived', N'PendingReview', N'Rejected'));

IF OBJECT_ID(N'[scenario].[ScenarioSprints]', N'U') IS NULL
BEGIN
  CREATE TABLE [scenario].[ScenarioSprints] (
    [Id] int IDENTITY(1,1) NOT NULL CONSTRAINT [PK_ScenarioSprints] PRIMARY KEY,
    [ScenarioVersionId] int NOT NULL,
    [SprintNo] int NOT NULL,
    [Focus] nvarchar(max) NOT NULL,
    [DurationValue] int NOT NULL,
    [DurationUnit] nvarchar(16) NOT NULL,
    [TemplateCodes] nvarchar(1000) NULL,
    CONSTRAINT [FK_ScenarioSprints_ScenarioVersions_ScenarioVersionId]
      FOREIGN KEY ([ScenarioVersionId]) REFERENCES [scenario].[ScenarioVersions]([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_ScenarioSprints_DurationUnit] CHECK ([DurationUnit] IN (N'days', N'weeks')),
    CONSTRAINT [CK_ScenarioSprints_DurationValue] CHECK ([DurationValue] > 0),
    CONSTRAINT [CK_ScenarioSprints_SprintNo] CHECK ([SprintNo] > 0)
  );
  CREATE UNIQUE INDEX [IX_ScenarioSprints_ScenarioVersionId_SprintNo]
    ON [scenario].[ScenarioSprints]([ScenarioVersionId], [SprintNo]);
END
'@

Invoke-SqlFile 'commerce-schema-and-seed.sql'

$files = @(
  'seed-dev-accounts.sql',
  'seed-babok-v3-catalog.sql',
  'seed-all-scenarios-from-okf.sql',
  'seed-beginner-from-okf.sql',
  'seed-beancounter-cafe-beg-01.sql',
  'seed-learner-plans-v2.sql',
  'seed-consult-addons.sql'
)
foreach ($f in $files) { Invoke-SqlFile $f }

Write-Host '>> DEL-01..08 templates'
function Sql-N([string]$value) {
  if ([string]::IsNullOrEmpty($value)) { return 'NULL' }
  return "N'" + $value.Replace("'", "''") + "'"
}
$templates = Get-Content (Join-Path $root 'doc-templates\del-01-08.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('SET QUOTED_IDENTIFIER ON;')
foreach ($t in $templates) {
  $checklist = 'NULL'
  if ($t.checklist) { $checklist = Sql-N (($t.checklist | ConvertTo-Json -Depth 8 -Compress)) }
  [void]$sb.AppendLine(@"
IF EXISTS (SELECT 1 FROM [artifact].[ArtifactTemplates] WHERE [Code] = $(Sql-N $t.code))
  UPDATE [artifact].[ArtifactTemplates]
  SET [Name]=$(Sql-N $t.name), [ArtifactType]=$(Sql-N $t.artifactType), [Description]=$(Sql-N $t.description), [Status]=N'Published',
      [DeliverableCode]=$(Sql-N $t.deliverableCode), [Category]=$(Sql-N $t.category), [DefaultTitle]=$(Sql-N $t.defaultTitle),
      [IssueKeyPrefix]=$(Sql-N $t.issueKeyPrefix), [DisplayOrder]=$([int]$t.displayOrder),
      [SkeletonHtmlContent]=$(Sql-N $t.skeletonHtmlContent), [SampleHtmlContent]=$(Sql-N $t.sampleHtmlContent),
      [ChecklistJson]=$checklist, [UpdatedAt]=SYSDATETIMEOFFSET()
  WHERE [Code]=$(Sql-N $t.code);
ELSE
  INSERT INTO [artifact].[ArtifactTemplates]
    ([Code],[Name],[ArtifactType],[Description],[Status],[DeliverableCode],[Category],[DefaultTitle],[IssueKeyPrefix],[DisplayOrder],[SkeletonHtmlContent],[SampleHtmlContent],[ChecklistJson],[CreatedAt])
  VALUES
    ($(Sql-N $t.code),$(Sql-N $t.name),$(Sql-N $t.artifactType),$(Sql-N $t.description),N'Published',$(Sql-N $t.deliverableCode),$(Sql-N $t.category),$(Sql-N $t.defaultTitle),$(Sql-N $t.issueKeyPrefix),$([int]$t.displayOrder),$(Sql-N $t.skeletonHtmlContent),$(Sql-N $t.sampleHtmlContent),$checklist,SYSDATETIMEOFFSET());
"@)
}
Invoke-SqlBatches $sb.ToString()

Write-Host '>> demo rules (free starters, instructor owns catalog, learner has no All Access)'
Invoke-SqlBatches @'
SET QUOTED_IDENTIFIER ON;
DECLARE @InstructorId int = (SELECT [Id] FROM [identity].[Users] WHERE [NormalizedEmail] = N'INSTRUCTOR@GMAIL.COM');
DECLARE @LearnerId int = (SELECT [Id] FROM [identity].[Users] WHERE [NormalizedEmail] = N'LEARNER@GMAIL.COM');

UPDATE [scenario].[Scenarios] SET [CreatedByUserId] = @InstructorId WHERE @InstructorId IS NOT NULL;
UPDATE [assessment].[Rubrics] SET [CreatedByUserId] = @InstructorId WHERE @InstructorId IS NOT NULL;

UPDATE [scenario].[ScenarioVersions] SET [IsFreeAccess] = 0;
UPDATE v
SET [IsFreeAccess] = 1
FROM [scenario].[ScenarioVersions] v
INNER JOIN [scenario].[Scenarios] s ON s.[Id] = v.[ScenarioId]
WHERE s.[Code] IN (N'BEG-OMS-01', N'BEG-WMS-01', N'BEG-CAFE-01');

UPDATE [identity].[Users]
SET [FullName] = N'Trần Văn An', [PhoneNumber] = N'0901234567', [PhoneNumberConfirmed] = 1
WHERE [Id] = @LearnerId;

DELETE e
FROM [commerce].[Entitlements] e
WHERE e.[UserId] = @LearnerId AND e.[ScopeType] = N'All';

-- Cohort seed skips a learner once a session exists. Drop OmniMart cohort sessions so artifacts can be rebuilt.
DELETE hr
FROM [assessment].[HumanReviews] hr
INNER JOIN [artifact].[Submissions] sub ON sub.[Id] = hr.[SubmissionId]
INNER JOIN [simulation].[SimulationSessions] s ON s.[Id] = sub.[SessionId]
INNER JOIN [training].[Assignments] a ON a.[Id] = s.[AssignmentId]
INNER JOIN [training].[Cohorts] c ON c.[Id] = a.[CohortId]
WHERE c.[Code] LIKE N'COH-OMNI-%';

DELETE fb
FROM [assessment].[AIPracticeFeedbacks] fb
INNER JOIN [artifact].[Submissions] sub ON sub.[Id] = fb.[SubmissionId]
INNER JOIN [simulation].[SimulationSessions] s ON s.[Id] = sub.[SessionId]
INNER JOIN [training].[Assignments] a ON a.[Id] = s.[AssignmentId]
INNER JOIN [training].[Cohorts] c ON c.[Id] = a.[CohortId]
WHERE c.[Code] LIKE N'COH-OMNI-%';

DELETE rr
FROM [assessment].[ReviewRequests] rr
INNER JOIN [artifact].[Submissions] sub ON sub.[Id] = rr.[SubmissionId]
INNER JOIN [simulation].[SimulationSessions] s ON s.[Id] = sub.[SessionId]
INNER JOIN [training].[Assignments] a ON a.[Id] = s.[AssignmentId]
INNER JOIN [training].[Cohorts] c ON c.[Id] = a.[CohortId]
WHERE c.[Code] LIKE N'COH-OMNI-%';

DELETE sub
FROM [artifact].[Submissions] sub
INNER JOIN [simulation].[SimulationSessions] s ON s.[Id] = sub.[SessionId]
INNER JOIN [training].[Assignments] a ON a.[Id] = s.[AssignmentId]
INNER JOIN [training].[Cohorts] c ON c.[Id] = a.[CohortId]
WHERE c.[Code] LIKE N'COH-OMNI-%';

DELETE s
FROM [simulation].[SimulationSessions] s
INNER JOIN [training].[Assignments] a ON a.[Id] = s.[AssignmentId]
INNER JOIN [training].[Cohorts] c ON c.[Id] = a.[CohortId]
WHERE c.[Code] LIKE N'COH-OMNI-%';
'@

Invoke-SqlFile 'seed-instructor-cohorts-omnimart.sql'

Write-Host '>> counts'
Invoke-SqlBatches @'
SET NOCOUNT ON;
SELECT N'users' AS Kind, COUNT(*) AS N FROM [identity].[Users]
UNION ALL SELECT N'scenarios', COUNT(*) FROM [scenario].[Scenarios]
UNION ALL SELECT N'free versions', COUNT(*) FROM [scenario].[ScenarioVersions] WHERE [IsFreeAccess] = 1
UNION ALL SELECT N'plans published', COUNT(*) FROM [commerce].[Plans] WHERE [Status] = N'Published'
UNION ALL SELECT N'templates', COUNT(*) FROM [artifact].[ArtifactTemplates]
UNION ALL SELECT N'cohorts', COUNT(*) FROM [training].[Cohorts]
UNION ALL SELECT N'learner entitlements', COUNT(*) FROM [commerce].[Entitlements] e
  INNER JOIN [identity].[Users] u ON u.[Id] = e.[UserId] WHERE u.[NormalizedEmail] = N'LEARNER@GMAIL.COM';
'@

Write-Host 'Demo seed done.'
