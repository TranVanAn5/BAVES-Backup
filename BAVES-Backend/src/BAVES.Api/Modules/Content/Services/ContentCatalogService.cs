using System.Text.RegularExpressions;
using BAVES.Api.Modules.Content.Data;
using BAVES.Api.Modules.Content.Models.DTOs;
using BAVES.Api.Modules.Content.Models.Enums;
using BAVES.Api.Modules.Content.Models.Requests;
using BAVES.Api.Modules.Content.Services.Interfaces;
using BAVES.Api.Modules.Scenario.Data;
using BAVES.Api.Shared.Exceptions;
using Microsoft.EntityFrameworkCore;
using IndustryEntity = BAVES.Api.Modules.Content.Models.Entities.Industry;
using ApplicationEntity = BAVES.Api.Modules.Content.Models.Entities.BusinessApplication;

namespace BAVES.Api.Modules.Content.Services;

public sealed class ContentCatalogService(ContentDbContext db, ScenarioDbContext scenarios) : IContentCatalogService
{
    private static readonly Regex CodePattern = new("^[A-Z0-9_-]+$", RegexOptions.Compiled);

    public async Task<IReadOnlyList<IndustryDto>> ListIndustriesAsync(
        bool includeInactive,
        CancellationToken cancellationToken = default)
    {
        var query = db.Industries.AsNoTracking();
        if (!includeInactive)
        {
            query = query.Where(x => x.Status == ContentStatus.Active);
        }

        return await query
            .OrderBy(x => x.DisplayOrder)
            .ThenBy(x => x.Name)
            .Select(x => new IndustryDto
            {
                Id = x.Id,
                Code = x.Code,
                Name = x.Name,
                Description = x.Description,
                Status = x.Status,
                DisplayOrder = x.DisplayOrder
            })
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<ApplicationDto>> ListApplicationsAsync(
        int? industryId,
        bool includeInactive,
        CancellationToken cancellationToken = default)
    {
        var query = db.Applications.AsNoTracking();
        if (!includeInactive)
        {
            query = query.Where(x => x.Status == ContentStatus.Active);
        }

        if (industryId.HasValue)
        {
            query = query.Where(x => x.IndustryId == industryId.Value);
        }

        return await query
            .OrderBy(x => x.IndustryId)
            .ThenBy(x => x.DisplayOrder)
            .ThenBy(x => x.Name)
            .Select(x => new ApplicationDto
            {
                Id = x.Id,
                Code = x.Code,
                Name = x.Name,
                Description = x.Description,
                Status = x.Status,
                DisplayOrder = x.DisplayOrder,
                CreatedAt = x.CreatedAt,
                UpdatedAt = x.UpdatedAt,
                Industry = new ApplicationIndustryDto
                {
                    Id = x.Industry.Id,
                    Code = x.Industry.Code,
                    Name = x.Industry.Name
                }
            })
            .ToListAsync(cancellationToken);
    }

    public async Task<IndustryDto> CreateIndustryAsync(
        UpsertIndustryRequest request,
        CancellationToken cancellationToken = default)
    {
        var code = NormalizeCode(request.Code);
        var name = NormalizeName(request.Name);
        if (await db.Industries.AnyAsync(x => x.Code == code, cancellationToken))
        {
            throw new ConflictException($"Mã ngành {code} đã tồn tại.");
        }

        var entity = new IndustryEntity
        {
            Code = code,
            Name = name,
            Description = NormalizeDescription(request.Description),
            Status = request.Status,
            DisplayOrder = Math.Max(0, request.DisplayOrder),
            CreatedAt = DateTimeOffset.UtcNow
        };
        db.Industries.Add(entity);
        await db.SaveChangesAsync(cancellationToken);
        return ToIndustryDto(entity);
    }

    public async Task<IndustryDto> UpdateIndustryAsync(
        int id,
        UpsertIndustryRequest request,
        CancellationToken cancellationToken = default)
    {
        var entity = await db.Industries.FirstOrDefaultAsync(x => x.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy ngành #{id}.");

        var code = NormalizeCode(request.Code);
        if (await db.Industries.AnyAsync(x => x.Id != id && x.Code == code, cancellationToken))
        {
            throw new ConflictException($"Mã ngành {code} đã tồn tại.");
        }

        entity.Code = code;
        entity.Name = NormalizeName(request.Name);
        entity.Description = NormalizeDescription(request.Description);
        entity.Status = request.Status;
        entity.DisplayOrder = Math.Max(0, request.DisplayOrder);
        entity.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        return ToIndustryDto(entity);
    }

    public async Task DeleteIndustryAsync(int id, CancellationToken cancellationToken = default)
    {
        var entity = await db.Industries
            .Include(x => x.Applications)
            .FirstOrDefaultAsync(x => x.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy ngành #{id}.");

        if (entity.Applications.Count > 0)
        {
            throw new ConflictException("Ngành còn ứng dụng. Hãy xóa hoặc chuyển các ứng dụng trước.");
        }

        db.Industries.Remove(entity);
        await db.SaveChangesAsync(cancellationToken);
    }

    public async Task<ApplicationDto> CreateApplicationAsync(
        UpsertApplicationRequest request,
        CancellationToken cancellationToken = default)
    {
        var industry = await RequireIndustryAsync(request.IndustryId, cancellationToken);
        var code = NormalizeCode(request.Code);
        if (await db.Applications.AnyAsync(x => x.IndustryId == industry.Id && x.Code == code, cancellationToken))
        {
            throw new ConflictException($"Mã ứng dụng {code} đã tồn tại trong ngành {industry.Code}.");
        }

        var entity = new ApplicationEntity
        {
            IndustryId = industry.Id,
            Code = code,
            Name = NormalizeName(request.Name),
            Description = NormalizeDescription(request.Description),
            Status = request.Status,
            DisplayOrder = Math.Max(0, request.DisplayOrder),
            CreatedAt = DateTimeOffset.UtcNow
        };
        db.Applications.Add(entity);
        await db.SaveChangesAsync(cancellationToken);
        entity.Industry = industry;
        return ToApplicationDto(entity);
    }

    public async Task<ApplicationDto> UpdateApplicationAsync(
        int id,
        UpsertApplicationRequest request,
        CancellationToken cancellationToken = default)
    {
        var entity = await db.Applications
            .Include(x => x.Industry)
            .FirstOrDefaultAsync(x => x.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy ứng dụng #{id}.");

        var industry = await RequireIndustryAsync(request.IndustryId, cancellationToken);
        var code = NormalizeCode(request.Code);
        if (await db.Applications.AnyAsync(
                x => x.Id != id && x.IndustryId == industry.Id && x.Code == code,
                cancellationToken))
        {
            throw new ConflictException($"Mã ứng dụng {code} đã tồn tại trong ngành {industry.Code}.");
        }

        entity.IndustryId = industry.Id;
        entity.Industry = industry;
        entity.Code = code;
        entity.Name = NormalizeName(request.Name);
        entity.Description = NormalizeDescription(request.Description);
        entity.Status = request.Status;
        entity.DisplayOrder = Math.Max(0, request.DisplayOrder);
        entity.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        return ToApplicationDto(entity);
    }

    public async Task DeleteApplicationAsync(int id, CancellationToken cancellationToken = default)
    {
        var entity = await db.Applications.FirstOrDefaultAsync(x => x.Id == id, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy ứng dụng #{id}.");

        var usedByScenarios = await scenarios.Scenarios.AnyAsync(x => x.ApplicationId == id, cancellationToken);
        if (usedByScenarios)
        {
            throw new ConflictException("Ứng dụng đang được kịch bản sử dụng nên không xóa được. Hãy chuyển ứng dụng sang trạng thái tạm ẩn.");
        }

        db.Applications.Remove(entity);
        await db.SaveChangesAsync(cancellationToken);
    }

    private async Task<IndustryEntity> RequireIndustryAsync(int industryId, CancellationToken cancellationToken)
    {
        return await db.Industries.FirstOrDefaultAsync(x => x.Id == industryId, cancellationToken)
            ?? throw new NotFoundException($"Không tìm thấy ngành #{industryId}.");
    }

    private static string NormalizeCode(string code)
    {
        var value = (code ?? "").Trim().ToUpperInvariant();
        if (value.Length is < 1 or > 80 || !CodePattern.IsMatch(value))
        {
            throw new ArgumentException("Mã gồm 1–80 ký tự: chữ, số, gạch ngang hoặc gạch dưới.");
        }

        return value;
    }

    private static string NormalizeName(string name)
    {
        var value = (name ?? "").Trim();
        if (value.Length is < 1 or > 200)
        {
            throw new ArgumentException("Tên phải từ 1 đến 200 ký tự.");
        }

        return value;
    }

    private static string? NormalizeDescription(string? description)
    {
        var value = (description ?? "").Trim();
        return value.Length == 0 ? null : value;
    }

    private static IndustryDto ToIndustryDto(IndustryEntity entity) => new()
    {
        Id = entity.Id,
        Code = entity.Code,
        Name = entity.Name,
        Description = entity.Description,
        Status = entity.Status,
        DisplayOrder = entity.DisplayOrder
    };

    private static ApplicationDto ToApplicationDto(ApplicationEntity entity) => new()
    {
        Id = entity.Id,
        Code = entity.Code,
        Name = entity.Name,
        Description = entity.Description,
        Status = entity.Status,
        DisplayOrder = entity.DisplayOrder,
        CreatedAt = entity.CreatedAt,
        UpdatedAt = entity.UpdatedAt,
        Industry = new ApplicationIndustryDto
        {
            Id = entity.Industry.Id,
            Code = entity.Industry.Code,
            Name = entity.Industry.Name
        }
    };
}
