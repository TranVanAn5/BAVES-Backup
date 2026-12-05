-- ==============================================================================================
-- BA-VES: Add-on mua lượt booking cố vấn 1-on-1 (Consultation credits)
-- Idempotent — chạy độc lập trên DB đã có learner plans v2
-- ==============================================================================================
SET NOCOUNT ON;

IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = N'commerce')
BEGIN
    RAISERROR(N'Schema commerce chưa tồn tại. Chạy commerce-schema-and-seed.sql trước.', 16, 1);
    RETURN;
END
GO

IF EXISTS (SELECT 1 FROM [commerce].[Plans] WHERE [Code] = N'PLAN-CONSULT-1')
BEGIN
    UPDATE [commerce].[Plans]
    SET [Name] = N'Add-on — 1 buổi cố vấn 1-on-1',
        [Description] = N'Mua thêm 1 lượt đặt lịch trao đổi 1-on-1 với chuyên gia đã chấm bài. Không mở thêm kịch bản, không kèm lượt chấm hồ sơ.',
        [PlanType] = N'Consultation',
        [Price] = 199000,
        [Currency] = N'VND',
        [DurationDays] = NULL,
        [SessionQuota] = NULL,
        [ReviewCredits] = 0,
        [ConsultationCredits] = 1,
        [Status] = N'Published',
        [DisplayOrder] = 12
    WHERE [Code] = N'PLAN-CONSULT-1';
END
ELSE
BEGIN
    INSERT INTO [commerce].[Plans]
        ([Code], [Name], [Description], [PlanType], [Price], [Currency], [DurationDays], [SessionQuota], [ReviewCredits], [ConsultationCredits], [Status], [DisplayOrder])
    VALUES
        (N'PLAN-CONSULT-1', N'Add-on — 1 buổi cố vấn 1-on-1',
         N'Mua thêm 1 lượt đặt lịch trao đổi 1-on-1 với chuyên gia đã chấm bài. Không mở thêm kịch bản, không kèm lượt chấm hồ sơ.',
         N'Consultation', 199000, N'VND', NULL, NULL, 0, 1, N'Published', 12);
END
GO

IF EXISTS (SELECT 1 FROM [commerce].[Plans] WHERE [Code] = N'PLAN-CONSULT-3')
BEGIN
    UPDATE [commerce].[Plans]
    SET [Name] = N'Add-on — 3 buổi cố vấn 1-on-1',
        [Description] = N'Gói 3 buổi cố vấn 1-on-1 (~15% rẻ hơn mua lẻ). Dùng để đặt lịch với chuyên gia sau khi hồ sơ đã được chấm.',
        [PlanType] = N'Consultation',
        [Price] = 499000,
        [Currency] = N'VND',
        [DurationDays] = NULL,
        [SessionQuota] = NULL,
        [ReviewCredits] = 0,
        [ConsultationCredits] = 3,
        [Status] = N'Published',
        [DisplayOrder] = 13
    WHERE [Code] = N'PLAN-CONSULT-3';
END
ELSE
BEGIN
    INSERT INTO [commerce].[Plans]
        ([Code], [Name], [Description], [PlanType], [Price], [Currency], [DurationDays], [SessionQuota], [ReviewCredits], [ConsultationCredits], [Status], [DisplayOrder])
    VALUES
        (N'PLAN-CONSULT-3', N'Add-on — 3 buổi cố vấn 1-on-1',
         N'Gói 3 buổi cố vấn 1-on-1 (~15% rẻ hơn mua lẻ). Dùng để đặt lịch với chuyên gia sau khi hồ sơ đã được chấm.',
         N'Consultation', 499000, N'VND', NULL, NULL, 0, 3, N'Published', 13);
END
GO

PRINT N'>> Consultation booking add-ons seeded (PLAN-CONSULT-1 / PLAN-CONSULT-3).';
GO
