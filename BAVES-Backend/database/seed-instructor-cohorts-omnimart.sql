-- =====================================================================================
-- Seed: 3 lớp OmniMart × 7 learner — phục vụ quản lý lớp + chấm điểm instructor
-- Prerequisite: seed-dev-accounts.sql, OMNI-001 ScenarioVersion Id=1, Rubric Id=1,
--               ArtifactTemplates DEL-02/DEL-03/DEL-05, StakeholderPersonas cho version 1
-- Password học viên: antran596 (cùng hash demo)
-- Idempotent theo Cohort.Code / Email learner
-- =====================================================================================
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

DECLARE @PasswordHash nvarchar(max) = N'AQAAAAIAAYagAAAAEO2h0JZVkwbiif/jPOH5ZUoBHUnFfmml7Z4V5jeADdqmDOjasOVpe353/TUu29hy/g==';
DECLARE @Now datetimeoffset(3) = SYSDATETIMEOFFSET();
DECLARE @InstructorId int = (SELECT TOP 1 [Id] FROM [identity].[Users] WHERE [NormalizedEmail] = N'INSTRUCTOR@GMAIL.COM');
DECLARE @LearnerRoleId int = (SELECT TOP 1 [Id] FROM [identity].[Roles] WHERE [NormalizedName] = N'LEARNER');
DECLARE @ScenarioVersionId int = (
  SELECT TOP 1 v.[Id]
  FROM [scenario].[ScenarioVersions] v
  INNER JOIN [scenario].[Scenarios] s ON s.[Id] = v.[ScenarioId]
  WHERE s.[Code] = N'OMNI-001'
  ORDER BY v.[VersionNo] DESC
);
DECLARE @RubricId int = (
  SELECT TOP 1 [Id] FROM [assessment].[Rubrics]
  WHERE [ScenarioVersionId] = @ScenarioVersionId AND [Status] = N'Published'
  ORDER BY [Id]
);
DECLARE @TplBap int = (SELECT TOP 1 [Id] FROM [artifact].[ArtifactTemplates] WHERE [Code] = N'DEL-02');
DECLARE @TplStake int = (SELECT TOP 1 [Id] FROM [artifact].[ArtifactTemplates] WHERE [Code] = N'DEL-03');
DECLARE @TplBrd int = (SELECT TOP 1 [Id] FROM [artifact].[ArtifactTemplates] WHERE [Code] = N'DEL-05');
DECLARE @PersonaOps int = (SELECT TOP 1 [Id] FROM [scenario].[StakeholderPersonas] WHERE [ScenarioVersionId] = @ScenarioVersionId AND [Name] LIKE N'%Quân%');
DECLARE @PersonaCs int = (SELECT TOP 1 [Id] FROM [scenario].[StakeholderPersonas] WHERE [ScenarioVersionId] = @ScenarioVersionId AND [Name] LIKE N'%Yến%');
DECLARE @PersonaIt int = (SELECT TOP 1 [Id] FROM [scenario].[StakeholderPersonas] WHERE [ScenarioVersionId] = @ScenarioVersionId AND [Name] LIKE N'%Tuấn%');

IF @InstructorId IS NULL OR @LearnerRoleId IS NULL OR @ScenarioVersionId IS NULL OR @RubricId IS NULL
   OR @TplBap IS NULL OR @TplStake IS NULL OR @TplBrd IS NULL
BEGIN
  RAISERROR(N'Thiếu prerequisite (instructor / OMNI-001 / rubric / templates).', 16, 1);
  RETURN;
END;

IF @PersonaOps IS NULL SET @PersonaOps = (SELECT [Id] FROM [scenario].[StakeholderPersonas] WHERE [ScenarioVersionId] = @ScenarioVersionId ORDER BY [Id] OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY);
IF @PersonaCs IS NULL SET @PersonaCs = (SELECT [Id] FROM [scenario].[StakeholderPersonas] WHERE [ScenarioVersionId] = @ScenarioVersionId ORDER BY [Id] OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY);
IF @PersonaIt IS NULL SET @PersonaIt = (SELECT [Id] FROM [scenario].[StakeholderPersonas] WHERE [ScenarioVersionId] = @ScenarioVersionId ORDER BY [Id] OFFSET 2 ROWS FETCH NEXT 1 ROWS ONLY);
IF @PersonaCs IS NULL SET @PersonaCs = @PersonaOps;
IF @PersonaIt IS NULL SET @PersonaIt = @PersonaOps;

PRINT N'>> Instructor=' + CAST(@InstructorId AS nvarchar(10))
    + N' ScenarioVersion=' + CAST(@ScenarioVersionId AS nvarchar(10))
    + N' Rubric=' + CAST(@RubricId AS nvarchar(10));

-- ---------------------------------------------------------------------------
-- 1) 21 learners + 3 cohorts + members + assignments
-- ---------------------------------------------------------------------------
DECLARE @Learners TABLE (
  Seq int PRIMARY KEY,
  CohortCode nvarchar(40) NOT NULL,
  Email nvarchar(320) NOT NULL,
  FullName nvarchar(200) NOT NULL,
  Quality nvarchar(20) NOT NULL, -- excellent|good|average|weak|thin
  ReviewMode nvarchar(20) NOT NULL -- pending|accepted|completed|none
);

INSERT INTO @Learners (Seq, CohortCode, Email, FullName, Quality, ReviewMode) VALUES
-- Lớp A — nhiều bài chờ chấm
(1,  N'COH-OMNI-A', N'omni.a01@baves.local', N'Nguyễn Minh Anh',   N'excellent', N'pending'),
(2,  N'COH-OMNI-A', N'omni.a02@baves.local', N'Trần Quốc Bảo',     N'good',      N'pending'),
(3,  N'COH-OMNI-A', N'omni.a03@baves.local', N'Lê Thu Hà',         N'average',   N'accepted'),
(4,  N'COH-OMNI-A', N'omni.a04@baves.local', N'Phạm Đức Huy',      N'weak',      N'completed'),
(5,  N'COH-OMNI-A', N'omni.a05@baves.local', N'Hoàng Ngọc Lan',    N'good',      N'completed'),
(6,  N'COH-OMNI-A', N'omni.a06@baves.local', N'Vũ Thành Nam',      N'thin',      N'none'),
(7,  N'COH-OMNI-A', N'omni.a07@baves.local', N'Đặng Mai Phương',   N'average',   N'completed'),
-- Lớp B
(8,  N'COH-OMNI-B', N'omni.b01@baves.local', N'Bùi Gia Khánh',     N'excellent', N'completed'),
(9,  N'COH-OMNI-B', N'omni.b02@baves.local', N'Đỗ Nhật Long',      N'good',      N'accepted'),
(10, N'COH-OMNI-B', N'omni.b03@baves.local', N'Ngô Kim Oanh',      N'average',   N'completed'),
(11, N'COH-OMNI-B', N'omni.b04@baves.local', N'Lý Minh Phong',     N'weak',      N'pending'),
(12, N'COH-OMNI-B', N'omni.b05@baves.local', N'Tạ Thu Quỳnh',      N'good',      N'completed'),
(13, N'COH-OMNI-B', N'omni.b06@baves.local', N'Hồ Văn Sơn',        N'thin',      N'none'),
(14, N'COH-OMNI-B', N'omni.b07@baves.local', N'Phan Thị Trang',    N'average',   N'completed'),
-- Lớp C
(15, N'COH-OMNI-C', N'omni.c01@baves.local', N'Châu Anh Tuấn',     N'excellent', N'completed'),
(16, N'COH-OMNI-C', N'omni.c02@baves.local', N'Dương Bảo Uyên',    N'good',      N'completed'),
(17, N'COH-OMNI-C', N'omni.c03@baves.local', N'Kiều Văn Vũ',       N'average',   N'accepted'),
(18, N'COH-OMNI-C', N'omni.c04@baves.local', N'Lâm Mỹ Xuân',       N'weak',      N'completed'),
(19, N'COH-OMNI-C', N'omni.c05@baves.local', N'Mai Đức Yên',       N'good',      N'completed'),
(20, N'COH-OMNI-C', N'omni.c06@baves.local', N'Ông Thị Ánh',       N'thin',      N'none'),
(21, N'COH-OMNI-C', N'omni.c07@baves.local', N'Quách Bình An',     N'average',   N'completed');

DECLARE @Cohorts TABLE (Code nvarchar(40) PRIMARY KEY, Name nvarchar(200), Description nvarchar(500));
INSERT INTO @Cohorts VALUES
(N'COH-OMNI-A', N'Lớp OmniMart A — Sáng T3', N'Lớp thực hành OmniMart (OMNI-001), nhóm sáng. Có 2–3 bài chờ giảng viên chấm.'),
(N'COH-OMNI-B', N'Lớp OmniMart B — Chiều T5', N'Lớp thực hành OmniMart, nhóm chiều. Chất lượng bài nộp đa dạng.'),
(N'COH-OMNI-C', N'Lớp OmniMart C — Online', N'Lớp online OmniMart. Phần lớn đã chấm, còn ít bài đang nhận.');

-- Upsert learners
DECLARE @Seq int, @Email nvarchar(320), @FullName nvarchar(200), @UserId int;
DECLARE curL CURSOR LOCAL FAST_FORWARD FOR SELECT Seq, Email, FullName FROM @Learners;
OPEN curL;
FETCH NEXT FROM curL INTO @Seq, @Email, @FullName;
WHILE @@FETCH_STATUS = 0
BEGIN
  SELECT @UserId = [Id] FROM [identity].[Users] WHERE [NormalizedEmail] = UPPER(@Email);
  IF @UserId IS NULL
  BEGIN
    INSERT INTO [identity].[Users] (
      [FullName], [Status], [CreatedAt],
      [UserName], [NormalizedUserName], [Email], [NormalizedEmail],
      [EmailConfirmed], [PasswordHash], [SecurityStamp], [ConcurrencyStamp],
      [PhoneNumberConfirmed], [TwoFactorEnabled], [LockoutEnabled], [AccessFailedCount]
    ) VALUES (
      @FullName, N'Active', @Now,
      @Email, UPPER(@Email), @Email, UPPER(@Email),
      1, @PasswordHash, CONVERT(nvarchar(36), NEWID()), CONVERT(nvarchar(36), NEWID()),
      0, 0, 1, 0
    );
    SET @UserId = SCOPE_IDENTITY();
  END
  ELSE
  BEGIN
    UPDATE [identity].[Users]
    SET [FullName] = @FullName, [PasswordHash] = @PasswordHash, [Status] = N'Active', [EmailConfirmed] = 1, [UpdatedAt] = @Now
    WHERE [Id] = @UserId;
  END

  IF NOT EXISTS (SELECT 1 FROM [identity].[UserRoles] WHERE [UserId] = @UserId AND [RoleId] = @LearnerRoleId)
    INSERT INTO [identity].[UserRoles] ([UserId], [RoleId], [AssignedAt], [AssignedByUserId])
    VALUES (@UserId, @LearnerRoleId, @Now, @InstructorId);

  SET @UserId = NULL;
  FETCH NEXT FROM curL INTO @Seq, @Email, @FullName;
END
CLOSE curL; DEALLOCATE curL;

-- Cohorts
DECLARE @CohortCode nvarchar(40), @CohortName nvarchar(200), @CohortDesc nvarchar(500), @CohortId int, @AssignmentId int;
DECLARE curC CURSOR LOCAL FAST_FORWARD FOR SELECT Code, Name, Description FROM @Cohorts;
OPEN curC;
FETCH NEXT FROM curC INTO @CohortCode, @CohortName, @CohortDesc;
WHILE @@FETCH_STATUS = 0
BEGIN
  SELECT @CohortId = [Id] FROM [training].[Cohorts] WHERE [Code] = @CohortCode;
  IF @CohortId IS NULL
  BEGIN
    INSERT INTO [training].[Cohorts]
      ([InstructorId], [Code], [Name], [Description], [StartDate], [EndDate], [Status], [CreatedAt])
    VALUES
      (@InstructorId, @CohortCode, @CohortName, @CohortDesc, CAST(DATEADD(day, -21, SYSUTCDATETIME()) AS date),
       CAST(DATEADD(day, 45, SYSUTCDATETIME()) AS date), N'Active', @Now);
    SET @CohortId = SCOPE_IDENTITY();
  END
  ELSE
  BEGIN
    UPDATE [training].[Cohorts]
    SET [Name] = @CohortName, [Description] = @CohortDesc, [Status] = N'Active', [UpdatedAt] = @Now, [InstructorId] = @InstructorId
    WHERE [Id] = @CohortId;
  END

  -- Members
  INSERT INTO [training].[CohortMembers] ([CohortId], [LearnerId], [JoinedAt], [Status])
  SELECT @CohortId, u.[Id], DATEADD(day, -18, @Now), N'Active'
  FROM @Learners L
  INNER JOIN [identity].[Users] u ON u.[NormalizedEmail] = UPPER(L.Email)
  WHERE L.CohortCode = @CohortCode
    AND NOT EXISTS (
      SELECT 1 FROM [training].[CohortMembers] m
      WHERE m.[CohortId] = @CohortId AND m.[LearnerId] = u.[Id]
    );

  -- Assignment per cohort
  SELECT @AssignmentId = [Id] FROM [training].[Assignments]
  WHERE [CohortId] = @CohortId AND [ScenarioVersionId] = @ScenarioVersionId AND [Title] LIKE N'OmniMart%';
  IF @AssignmentId IS NULL
  BEGIN
    INSERT INTO [training].[Assignments] (
      [ScenarioVersionId], [CohortId], [LearnerId], [RubricId], [AssignedByUserId],
      [Title], [Instructions], [StartAt], [DueAt], [MaxAttempts], [Status], [CreatedAt]
    ) VALUES (
      @ScenarioVersionId, @CohortId, NULL, @RubricId, @InstructorId,
      N'OmniMart — Nộp hồ sơ BA (DEL-02/03/05)',
      N'Thực hành OMNI-001: lập BAP, stakeholder register và BRD dựa trên phỏng vấn. Chất lượng bài sẽ được giảng viên chấm trên cùng hồ sơ như chuyên gia.',
      DATEADD(day, -14, @Now), DATEADD(day, 14, @Now), 3, N'Active', @Now
    );
    SET @AssignmentId = SCOPE_IDENTITY();
  END

  SET @CohortId = NULL;
  SET @AssignmentId = NULL;
  FETCH NEXT FROM curC INTO @CohortCode, @CohortName, @CohortDesc;
END
CLOSE curC; DEALLOCATE curC;

-- ---------------------------------------------------------------------------
-- 2) Per-learner simulation + artifacts + submission + review
-- ---------------------------------------------------------------------------
DECLARE @Quality nvarchar(20), @ReviewMode nvarchar(20);
DECLARE @LearnerId int, @SessionId int, @ArtBap int, @ArtStake int, @ArtBrd int;
DECLARE @VerBap int, @VerStake int, @VerBrd int, @SubmissionId int, @AgentOps int;
DECLARE @PlainBap nvarchar(max), @PlainStake nvarchar(max), @PlainBrd nvarchar(max);
DECLARE @HtmlBap nvarchar(max), @HtmlStake nvarchar(max), @HtmlBrd nvarchar(max);
DECLARE @StructBap nvarchar(max), @StructStake nvarchar(max), @StructBrd nvarchar(max);
DECLARE @Score decimal(9,4), @Feedback nvarchar(max), @FeedbackJson nvarchar(max);
DECLARE @SessionStatus nvarchar(40), @SubStatus nvarchar(40);

DECLARE curS CURSOR LOCAL FAST_FORWARD FOR
  SELECT L.Seq, L.Email, L.FullName, L.Quality, L.ReviewMode, L.CohortCode
  FROM @Learners L
  ORDER BY L.Seq;
OPEN curS;
FETCH NEXT FROM curS INTO @Seq, @Email, @FullName, @Quality, @ReviewMode, @CohortCode;
WHILE @@FETCH_STATUS = 0
BEGIN
  SELECT @LearnerId = u.[Id]
  FROM [identity].[Users] u WHERE u.[NormalizedEmail] = UPPER(@Email);

  SELECT @AssignmentId = a.[Id]
  FROM [training].[Assignments] a
  INNER JOIN [training].[Cohorts] c ON c.[Id] = a.[CohortId]
  WHERE c.[Code] = @CohortCode AND a.[ScenarioVersionId] = @ScenarioVersionId;

  -- Content by quality (khác phiên 11 — rút gọn / lệch chất lượng)
  IF @Quality = N'excellent'
  BEGIN
    SET @PlainBap = N'BAP OmniMart — ' + @FullName + N'
Mục tiêu: giảm hủy đơn do lệch tồn xuống dưới 5%; chuẩn hóa hold/release tồn đa kênh.
Phạm vi: vòng đời đơn online + COD; đồng bộ POS-WMS; thông báo hủy kèm lý do.
Ngoài phạm vi: thay POS/ERP; đàm phán phí cổng thanh toán.
Kế hoạch elicit: Ops (giữ tồn), CS (thông báo/hủy), IT (sync/stale-block).
RACI: BA = R; Ops = A cho rule tồn; IT = C cho kỹ thuật.
Sprint: S1 BAP+stakeholder; S2 elicit; S3 BRD+rules; S4 impact+RTM.';
    SET @PlainStake = N'Stakeholder Register — ' + @FullName + N'
1) Trần Minh Quân — Ops Manager — quan tâm oversell & hold COD.
2) Lê Hoàng Yến — CS Lead — quan tâm thông báo hủy + hotline.
3) Nguyễn Quốc Tuấn — IT Lead — quan tâm sync POS và feature flag.
Xung đột: Ops muốn giữ guard; Sales muốn nới bán flash.';
    SET @PlainBrd = N'BRD OmniMart v1 — ' + @FullName + N'
Vấn đề: web báo còn hàng nhưng kho hết → hủy ảo tăng mạnh khi sync trễ.
Yêu cầu Must: soft-limit % tồn; flash hold timeout = 1/2 ngày thường; không tắt stale/peaking guard.
AC: khi sync>45 phút chặn confirm SKU hot; hủy đơn phải push lý do trong 60s.
Giả định: giữ POS hiện tại. Rủi ro: IT chậm ship cờ stale.';
    SET @Score = 88 + (@Seq % 5);
    SET @Feedback = N'Hồ sơ tốt: có số liệu, rule Must rõ, đối chiếu 3 stakeholder. Cần bổ sung RTM chi tiết hơn.';
    SET @FeedbackJson = N'{"strengths":["Rule Must rõ","Đối chiếu 3 stakeholder","Có ngưỡng số"],"improvements":["Bổ sung RTM","Làm rõ owner config soft-limit"]}';
  END
  ELSE IF @Quality = N'good'
  BEGIN
    SET @PlainBap = N'BAP rút gọn — ' + @FullName + N'
Mục tiêu giảm hủy đơn; phỏng vấn Ops/CS/IT trong 1 tuần.
Phạm vi: trạng thái đơn + thông báo. Chưa nêu rõ COD hold.';
    SET @PlainStake = N'Stakeholder — ' + @FullName + N'
Ops, CS, IT. Mức ảnh hưởng cao/trung bình. Chưa có ma trận xung đột đầy đủ.';
    SET @PlainBrd = N'BRD nháp — ' + @FullName + N'
Cần chặn bán khi tồn nghi ngờ; thông báo hủy cho khách. AC còn chung chung (hệ thống phải nhanh).';
    SET @Score = 72 + (@Seq % 6);
    SET @Feedback = N'Đạt mức khá: đủ deliverable chính nhưng AC và rule còn thiếu định lượng.';
    SET @FeedbackJson = N'{"strengths":["Đủ BAP/BRD cơ bản"],"improvements":["AC định lượng","Bổ sung xung đột stakeholder"]}';
  END
  ELSE IF @Quality = N'average'
  BEGIN
    SET @PlainBap = N'Kế hoạch BA — ' + @FullName + N'
Sẽ phỏng vấn stakeholder OmniMart. Mục tiêu chưa gắn KPI hủy đơn.';
    SET @PlainStake = N'Danh sách bên liên quan: quản lý vận hành, CSKH, IT.';
    SET @PlainBrd = N'Yêu cầu: cải thiện đồng bộ tồn kho và thông báo khách. Chưa tách Must/Should.';
    SET @Score = 58 + (@Seq % 7);
    SET @Feedback = N'Mức trung bình: có khung tài liệu nhưng thiếu bằng chứng phỏng vấn và tiêu chí đo.';
    SET @FeedbackJson = N'{"strengths":["Có đủ 3 loại tài liệu"],"improvements":["Thiếu KPI","Thiếu dẫn chứng interview"]}';
  END
  ELSE IF @Quality = N'weak'
  BEGIN
    SET @PlainBap = N'Plan — ' + @FullName + N': làm bài OmniMart, sẽ hỏi người liên quan.';
    SET @PlainStake = N'Stakeholder: sếp kho, chăm sóc khách hàng.';
    SET @PlainBrd = N'Cần hệ thống tốt hơn, ít hủy đơn hơn.';
    SET @Score = 42 + (@Seq % 5);
    SET @Feedback = N'Yếu: nội dung generic, chưa bám OmniMart (POS sync, COD hold, soft-limit).';
    SET @FeedbackJson = N'{"strengths":["Có nộp đủ file"],"improvements":["Viết lại theo context OmniMart","Thêm rule nghiệp vụ"]}';
  END
  ELSE -- thin / in progress
  BEGIN
    SET @PlainBap = N'Nháp BAP — ' + @FullName + N' (chưa hoàn thiện).';
    SET @PlainStake = N'';
    SET @PlainBrd = N'';
    SET @Score = NULL;
    SET @Feedback = NULL;
    SET @FeedbackJson = NULL;
  END

  SET @HtmlBap = N'<h1>BAP</h1><p>' + REPLACE(REPLACE(@PlainBap, CHAR(13), N''), CHAR(10), N'</p><p>') + N'</p>';
  SET @HtmlStake = CASE WHEN LEN(@PlainStake) > 0 THEN N'<h1>Stakeholder Register</h1><p>' + REPLACE(REPLACE(@PlainStake, CHAR(13), N''), CHAR(10), N'</p><p>') + N'</p>' ELSE N'<p></p>' END;
  SET @HtmlBrd = CASE WHEN LEN(@PlainBrd) > 0 THEN N'<h1>BRD</h1><p>' + REPLACE(REPLACE(@PlainBrd, CHAR(13), N''), CHAR(10), N'</p><p>') + N'</p>' ELSE N'<p></p>' END;
  SET @StructBap = N'{"format":"tiptap-html-v1","html":"' + REPLACE(REPLACE(REPLACE(REPLACE(@HtmlBap, N'\', N'\\'), N'"', N'\"'), CHAR(13), N''), CHAR(10), N'\n') + N'"}';
  SET @StructStake = N'{"format":"tiptap-html-v1","html":"' + REPLACE(REPLACE(REPLACE(REPLACE(@HtmlStake, N'\', N'\\'), N'"', N'\"'), CHAR(13), N''), CHAR(10), N'\n') + N'"}';
  SET @StructBrd = N'{"format":"tiptap-html-v1","html":"' + REPLACE(REPLACE(REPLACE(REPLACE(@HtmlBrd, N'\', N'\\'), N'"', N'\"'), CHAR(13), N''), CHAR(10), N'\n') + N'"}';

  IF @ReviewMode = N'none'
    SET @SessionStatus = N'Active';
  ELSE
    SET @SessionStatus = N'Completed';

  -- Skip if session already seeded for this learner+assignment
  IF EXISTS (
    SELECT 1 FROM [simulation].[SimulationSessions]
    WHERE [LearnerId] = @LearnerId AND [AssignmentId] = @AssignmentId AND [ScenarioVersionId] = @ScenarioVersionId
  )
  BEGIN
    FETCH NEXT FROM curS INTO @Seq, @Email, @FullName, @Quality, @ReviewMode, @CohortCode;
    CONTINUE;
  END

  INSERT INTO [simulation].[SimulationSessions]
    ([ScenarioVersionId], [AssignmentId], [LearnerId], [AttemptNo], [Status], [StartedAt], [SubmittedAt], [CompletedAt])
  VALUES (
    @ScenarioVersionId, @AssignmentId, @LearnerId, 1, @SessionStatus,
    DATEADD(day, -10 + (@Seq % 5), @Now),
    CASE WHEN @ReviewMode = N'none' THEN NULL ELSE DATEADD(day, -3, @Now) END,
    CASE WHEN @SessionStatus = N'Completed' THEN DATEADD(day, -2, @Now) ELSE NULL END
  );
  SET @SessionId = SCOPE_IDENTITY();

  -- Agents + vài câu chat (không clone phiên 11)
  INSERT INTO [simulation].[SessionAgents]
    ([SessionId], [PersonaId], [MemorySummary], [TrustLevel], [PatienceLevel], [CooperationLevel], [IsActive], [LastInteractionAt])
  VALUES
    (@SessionId, @PersonaOps, N'Ops nhấn mạnh hold/release tồn và oversell.', 70 + (@Seq % 20), 60, 70, 1, @Now);
  SET @AgentOps = SCOPE_IDENTITY();
  INSERT INTO [simulation].[SessionAgents]
    ([SessionId], [PersonaId], [MemorySummary], [TrustLevel], [PatienceLevel], [CooperationLevel], [IsActive], [LastInteractionAt])
  VALUES
    (@SessionId, @PersonaCs, N'CS quan tâm thông báo hủy và hotline.', 65, 55, 75, 1, @Now),
    (@SessionId, @PersonaIt, N'IT nói về sync POS và feature flag.', 80, 70, 80, 1, @Now);

  IF @Quality IN (N'excellent', N'good', N'average')
  BEGIN
    INSERT INTO [simulation].[Messages] ([SessionId], [SessionAgentId], [SenderType], [Content], [CreatedAt]) VALUES
    (@SessionId, @AgentOps, N'Learner',
     N'Em chào anh, em đang khảo sát OmniMart. Hiện hold tồn cho đơn online/COD đang xử lý thế nào ạ?',
     DATEADD(hour, -30, @Now)),
    (@SessionId, @AgentOps, N'Stakeholder',
     CASE @Quality
       WHEN N'excellent' THEN N'Đơn online giữ ngay sau thanh toán; COD phải kho xác nhận. Sync POS trễ là oversell.'
       WHEN N'good' THEN N'Có giữ tồn nhưng COD hay treo ảo, tụi anh đang làm tay nhiều.'
       ELSE N'À thì hệ thống có giữ hàng, đôi khi lệch.'
     END,
     DATEADD(hour, -29, @Now)),
    (@SessionId, @AgentOps, N'Learner',
     N'Anh cho em thêm về ngưỡng hoặc rule khi flash sale được không ạ?',
     DATEADD(hour, -28, @Now)),
    (@SessionId, @AgentOps, N'Stakeholder',
     CASE @Quality
       WHEN N'excellent' THEN N'Flash thì hold timeout nên rút còn một nửa; đừng tắt guard peaking SKU.'
       WHEN N'good' THEN N'Giờ cao điểm hay cháy hàng, cần chặn sớm hơn.'
       ELSE N'Bán nhiều thì kho mệt.'
     END,
     DATEADD(hour, -27, @Now));
  END

  -- Artifacts
  INSERT INTO [artifact].[Artifacts]
    ([SessionId], [ArtifactTemplateId], [Title], [DraftStructuredContentJson], [DraftPlainTextContent], [Status], [CurrentVersionNo], [CreatedAt])
  VALUES
    (@SessionId, @TplBap, N'BAP — ' + @FullName, @StructBap, @PlainBap, N'ReadyForSubmission', 1, @Now);
  SET @ArtBap = SCOPE_IDENTITY();
  INSERT INTO [artifact].[ArtifactVersions]
    ([ArtifactId], [VersionNo], [StructuredContentJson], [PlainTextContent], [CreatedByUserId], [ProcessingStatus], [CreatedAt])
  VALUES (@ArtBap, 1, @StructBap, @PlainBap, @LearnerId, N'Ready', @Now);
  SET @VerBap = SCOPE_IDENTITY();

  IF LEN(@PlainStake) > 0
  BEGIN
    INSERT INTO [artifact].[Artifacts]
      ([SessionId], [ArtifactTemplateId], [Title], [DraftStructuredContentJson], [DraftPlainTextContent], [Status], [CurrentVersionNo], [CreatedAt])
    VALUES (@SessionId, @TplStake, N'Stakeholder — ' + @FullName, @StructStake, @PlainStake, N'ReadyForSubmission', 1, @Now);
    SET @ArtStake = SCOPE_IDENTITY();
    INSERT INTO [artifact].[ArtifactVersions]
      ([ArtifactId], [VersionNo], [StructuredContentJson], [PlainTextContent], [CreatedByUserId], [ProcessingStatus], [CreatedAt])
    VALUES (@ArtStake, 1, @StructStake, @PlainStake, @LearnerId, N'Ready', @Now);
    SET @VerStake = SCOPE_IDENTITY();
  END

  IF LEN(@PlainBrd) > 0
  BEGIN
    INSERT INTO [artifact].[Artifacts]
      ([SessionId], [ArtifactTemplateId], [Title], [DraftStructuredContentJson], [DraftPlainTextContent], [Status], [CurrentVersionNo], [CreatedAt])
    VALUES (@SessionId, @TplBrd, N'BRD — ' + @FullName, @StructBrd, @PlainBrd, N'ReadyForSubmission', 1, @Now);
    SET @ArtBrd = SCOPE_IDENTITY();
    INSERT INTO [artifact].[ArtifactVersions]
      ([ArtifactId], [VersionNo], [StructuredContentJson], [PlainTextContent], [CreatedByUserId], [ProcessingStatus], [CreatedAt])
    VALUES (@ArtBrd, 1, @StructBrd, @PlainBrd, @LearnerId, N'Ready', @Now);
    SET @VerBrd = SCOPE_IDENTITY();
  END

  IF @ReviewMode <> N'none'
  BEGIN
    SET @SubStatus = CASE WHEN @ReviewMode = N'completed' THEN N'Finalized' ELSE N'Submitted' END;
    INSERT INTO [artifact].[Submissions]
      ([SessionId], [ArtifactVersionId], [AttemptNo], [Status], [SubmittedAt], [FinalizedAt])
    VALUES (
      @SessionId,
      COALESCE(@VerBrd, @VerBap),
      1,
      @SubStatus,
      DATEADD(day, -3, @Now),
      CASE WHEN @ReviewMode = N'completed' THEN DATEADD(day, -1, @Now) ELSE NULL END
    );
    SET @SubmissionId = SCOPE_IDENTITY();

    IF @Score IS NOT NULL
    BEGIN
      INSERT INTO [assessment].[AIPracticeFeedbacks] (
        [SubmissionId], [Provider], [Model], [Status], [OverallFeedback], [FeedbackItemsJson],
        [SuggestedScore], [Confidence], [StartedAt], [CompletedAt]
      ) VALUES (
        @SubmissionId, N'Gemini', N'gemini-2.0-flash', N'Completed', @Feedback, @FeedbackJson,
        @Score, 0.62, DATEADD(day, -3, @Now), DATEADD(day, -3, @Now)
      );
    END

    IF @ReviewMode = N'pending'
    BEGIN
      INSERT INTO [assessment].[ReviewRequests]
        ([SubmissionId], [LearnerId], [AssignedReviewerId], [RequestNote], [Status], [RequestedAt])
      VALUES (
        @SubmissionId, @LearnerId, NULL,
        N'Học viên lớp ' + @CohortCode + N' gửi yêu cầu giảng viên chấm (chưa nhận).',
        N'Pending', DATEADD(day, -2, @Now)
      );
    END
    ELSE IF @ReviewMode = N'accepted'
    BEGIN
      INSERT INTO [assessment].[ReviewRequests]
        ([SubmissionId], [LearnerId], [AssignedReviewerId], [RequestNote], [Status], [RequestedAt], [AcceptedAt])
      VALUES (
        @SubmissionId, @LearnerId, @InstructorId,
        N'Giảng viên đã nhận chấm — chưa chốt điểm.',
        N'Accepted', DATEADD(day, -2, @Now), DATEADD(day, -1, @Now)
      );
    END
    ELSE IF @ReviewMode = N'completed'
    BEGIN
      INSERT INTO [assessment].[ReviewRequests]
        ([SubmissionId], [LearnerId], [AssignedReviewerId], [RequestNote], [Status], [RequestedAt], [AcceptedAt], [CompletedAt])
      VALUES (
        @SubmissionId, @LearnerId, @InstructorId,
        N'Đã chấm xong bởi giảng viên (seed demo).',
        N'Completed', DATEADD(day, -5, @Now), DATEADD(day, -4, @Now), DATEADD(day, -1, @Now)
      );

      INSERT INTO [assessment].[HumanReviews] (
        [SubmissionId], [RubricId], [ReviewerId], [FinalScore], [CriterionResultsJson], [OverallFeedback], [ReviewedAt]
      ) VALUES (
        @SubmissionId, @RubricId, @InstructorId,
        CASE
          WHEN @Quality = N'excellent' THEN 90
          WHEN @Quality = N'good' THEN 78
          WHEN @Quality = N'average' THEN 65
          ELSE 48
        END,
        N'{"note":"seed-demo-human-review"}',
        N'Điểm giảng viên (seed): phản hồi ngắn theo chất lượng bài ' + @Quality + N'.',
        DATEADD(day, -1, @Now)
      );
    END
  END

  FETCH NEXT FROM curS INTO @Seq, @Email, @FullName, @Quality, @ReviewMode, @CohortCode;
END
CLOSE curS; DEALLOCATE curS;

-- Summary
SELECT c.Code, c.Name, COUNT(DISTINCT m.LearnerId) AS Members, COUNT(DISTINCT a.Id) AS Assignments
FROM [training].[Cohorts] c
LEFT JOIN [training].[CohortMembers] m ON m.CohortId = c.Id AND m.Status = N'Active'
LEFT JOIN [training].[Assignments] a ON a.CohortId = c.Id
WHERE c.Code IN (N'COH-OMNI-A', N'COH-OMNI-B', N'COH-OMNI-C')
GROUP BY c.Code, c.Name;

SELECT rr.Status, COUNT(*) AS Cnt
FROM [assessment].[ReviewRequests] rr
INNER JOIN [artifact].[Submissions] s ON s.Id = rr.SubmissionId
INNER JOIN [simulation].[SimulationSessions] ss ON ss.Id = s.SessionId
INNER JOIN [training].[Assignments] a ON a.Id = ss.AssignmentId
INNER JOIN [training].[Cohorts] c ON c.Id = a.CohortId
WHERE c.Code IN (N'COH-OMNI-A', N'COH-OMNI-B', N'COH-OMNI-C')
GROUP BY rr.Status;

PRINT N'>> Seed instructor cohorts OmniMart xong. Login instructor@gmail.com / antran596 → tab Lớp học & Chấm bài.';
GO
