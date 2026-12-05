using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using BAVES.Api.Modules.Artifact.Models.DTOs;
using BAVES.Api.Modules.Artifact.Services;
using BAVES.Api.Modules.Artifact.Services.Interfaces;
using BAVES.Api.Modules.Simulation.Services.Interfaces;
using BAVES.Api.Shared.Authorization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace BAVES.Api.Modules.Artifact.Controllers;

/// <summary>
/// Upload ảnh Docs: lưu file vào wwwroot/uploads/docs/{sessionId}/, TipTap chỉ giữ URL.
/// </summary>
[ApiController]
[Route("api/sessions/{sessionId:int}/doc-images")]
[Authorize(
    AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme,
    Policy = Policies.LearnerOnly)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class DocImagesController(
    IDocImageStorageService docImageStorage,
    ISimulationSessionService sessionService) : ControllerBase
{
    private int GetLearnerIdOrThrow()
    {
        if (!int.TryParse(
                User.FindFirstValue(JwtRegisteredClaimNames.Sub),
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var learnerId))
        {
            throw new UnauthorizedAccessException();
        }

        return learnerId;
    }

    /// <summary>
    /// Upload một ảnh diagram/Docs. Trả về URL tĩnh dưới /uploads/...
    /// </summary>
    [HttpPost]
    [RequestSizeLimit(DocImageStorageService.MaxBytes + 64_000)]
    [ProducesResponseType<DocImageUploadDto>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<DocImageUploadDto>> Upload(
        [FromRoute] int sessionId,
        IFormFile file,
        CancellationToken cancellationToken)
    {
        var learnerId = GetLearnerIdOrThrow();
        var session = await sessionService.GetSessionByIdAsync(learnerId, sessionId, cancellationToken);
        if (session is null)
        {
            return NotFound(new ProblemDetails
            {
                Status = StatusCodes.Status404NotFound,
                Title = "Not Found",
                Detail = $"Không tìm thấy phiên #{sessionId}."
            });
        }

        if (file is null)
        {
            return BadRequest(new ProblemDetails
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "Bad Request",
                Detail = "Thiếu tệp ảnh (field name: file)."
            });
        }

        try
        {
            var saved = await docImageStorage.SaveAsync(sessionId, file, cancellationToken);
            return Created(saved.Url, saved);
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new ProblemDetails
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "Bad Request",
                Detail = ex.Message
            });
        }
    }
}
