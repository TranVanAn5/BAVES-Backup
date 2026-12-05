using BAVES.Api.Modules.Content.Models.DTOs;
using BAVES.Api.Modules.Content.Models.Requests;
using BAVES.Api.Modules.Content.Services.Interfaces;
using BAVES.Api.Shared.Authorization;
using BAVES.Api.Shared.Pagination;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace BAVES.Api.Modules.Content.Controllers;

[ApiController]
[Route("api/applications")]
[Authorize]
[Produces("application/json")]
public sealed class ApplicationsController(IContentReadService contentRead, IContentCatalogService catalog) : ControllerBase
{
    // Get the list of active business applications, optionally filtered by industry.
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<ApplicationDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<IReadOnlyList<ApplicationDto>>> GetApplications(
        [FromQuery] int? industryId,
        [FromQuery] bool includeInactive,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        CancellationToken cancellationToken)
    {
        var seeAll = includeInactive && User.IsInRole("ADMIN");
        var result = seeAll
            ? await catalog.ListApplicationsAsync(industryId, true, cancellationToken)
            : await contentRead.GetApplicationsAsync(industryId, cancellationToken);
        return this.OkPaged(result, page, pageSize);
    }

    [HttpPost]
    [Authorize(Policy = Policies.InstructorOrAdmin)]
    [ProducesResponseType(typeof(ApplicationDto), StatusCodes.Status201Created)]
    public async Task<ActionResult<ApplicationDto>> CreateApplication(
        [FromBody] UpsertApplicationRequest request,
        CancellationToken cancellationToken)
    {
        var created = await catalog.CreateApplicationAsync(request, cancellationToken);
        return StatusCode(StatusCodes.Status201Created, created);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = "ADMIN")]
    [ProducesResponseType(typeof(ApplicationDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<ApplicationDto>> UpdateApplication(
        int id,
        [FromBody] UpsertApplicationRequest request,
        CancellationToken cancellationToken)
    {
        var updated = await catalog.UpdateApplicationAsync(id, request, cancellationToken);
        return Ok(updated);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "ADMIN")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> DeleteApplication(int id, CancellationToken cancellationToken)
    {
        await catalog.DeleteApplicationAsync(id, cancellationToken);
        return NoContent();
    }
}
