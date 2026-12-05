using BAVES.Api.Modules.Content.Models.DTOs;
using BAVES.Api.Modules.Content.Models.Requests;

namespace BAVES.Api.Modules.Content.Services.Interfaces;

public interface IContentCatalogService
{
    Task<IReadOnlyList<IndustryDto>> ListIndustriesAsync(
        bool includeInactive,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<ApplicationDto>> ListApplicationsAsync(
        int? industryId,
        bool includeInactive,
        CancellationToken cancellationToken = default);

    Task<IndustryDto> CreateIndustryAsync(
        UpsertIndustryRequest request,
        CancellationToken cancellationToken = default);

    Task<IndustryDto> UpdateIndustryAsync(
        int id,
        UpsertIndustryRequest request,
        CancellationToken cancellationToken = default);

    Task DeleteIndustryAsync(int id, CancellationToken cancellationToken = default);

    Task<ApplicationDto> CreateApplicationAsync(
        UpsertApplicationRequest request,
        CancellationToken cancellationToken = default);

    Task<ApplicationDto> UpdateApplicationAsync(
        int id,
        UpsertApplicationRequest request,
        CancellationToken cancellationToken = default);

    Task DeleteApplicationAsync(int id, CancellationToken cancellationToken = default);
}
