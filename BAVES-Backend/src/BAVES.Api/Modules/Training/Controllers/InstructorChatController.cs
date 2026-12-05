using System.Security.Claims;
using BAVES.Api.Modules.Training.Models.DTOs;
using BAVES.Api.Modules.Training.Services.Interfaces;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace BAVES.Api.Modules.Training.Controllers;

[ApiController]
[Route("api/instructor-chat")]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme)]
[Tags("Training - Instructor Chat")]
public sealed class InstructorChatController(IInstructorChatService chatService) : ControllerBase
{
    /// <summary>Danh sách hội thoại Learner ↔ Instructor (luôn mở, không cần đặt lịch).</summary>
    [HttpGet("conversations")]
    [ProducesResponseType(typeof(IReadOnlyList<InstructorConversationDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<InstructorConversationDto>>> ListConversations(
        CancellationToken ct)
    {
        var (userId, role) = GetUser();
        var list = await chatService.ListConversationsAsync(userId, role, ct);
        return Ok(list);
    }

    /// <summary>
    /// Mở (hoặc tạo) hội thoại theo lớp.
    /// Learner: body { cohortId }. Instructor: { cohortId, learnerId }.
    /// </summary>
    [HttpPost("conversations/open")]
    [ProducesResponseType(typeof(InstructorConversationDetailDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<InstructorConversationDetailDto>> OpenConversation(
        [FromBody] OpenInstructorConversationRequest request,
        CancellationToken ct)
    {
        var (userId, role) = GetUser();
        try
        {
            var detail = await chatService.OpenConversationAsync(userId, role, request, ct);
            return Ok(detail);
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new ProblemDetails
            {
                Status = StatusCodes.Status404NotFound,
                Title = "Not Found",
                Detail = ex.Message
            });
        }
        catch (UnauthorizedAccessException ex)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ProblemDetails
            {
                Status = StatusCodes.Status403Forbidden,
                Title = "Forbidden",
                Detail = ex.Message
            });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new ProblemDetails
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "Bad Request",
                Detail = ex.Message
            });
        }
    }

    [HttpGet("conversations/{id:int}")]
    [ProducesResponseType(typeof(InstructorConversationDetailDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<InstructorConversationDetailDto>> GetConversation(
        [FromRoute] int id,
        CancellationToken ct)
    {
        var (userId, role) = GetUser();
        try
        {
            var detail = await chatService.GetConversationAsync(userId, role, id, ct);
            if (detail is null)
            {
                return NotFound(new ProblemDetails
                {
                    Status = StatusCodes.Status404NotFound,
                    Title = "Not Found",
                    Detail = $"Không tìm thấy hội thoại ID {id}."
                });
            }

            return Ok(detail);
        }
        catch (UnauthorizedAccessException ex)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ProblemDetails
            {
                Status = StatusCodes.Status403Forbidden,
                Title = "Forbidden",
                Detail = ex.Message
            });
        }
    }

    [HttpPost("conversations/{id:int}/messages")]
    [ProducesResponseType(typeof(InstructorChatMessageDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<InstructorChatMessageDto>> SendMessage(
        [FromRoute] int id,
        [FromBody] SendInstructorChatMessageRequest request,
        CancellationToken ct)
    {
        var (userId, role) = GetUser();
        try
        {
            var msg = await chatService.SendMessageAsync(userId, role, id, request, ct);
            return Ok(msg);
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new ProblemDetails
            {
                Status = StatusCodes.Status404NotFound,
                Title = "Not Found",
                Detail = ex.Message
            });
        }
        catch (UnauthorizedAccessException ex)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ProblemDetails
            {
                Status = StatusCodes.Status403Forbidden,
                Title = "Forbidden",
                Detail = ex.Message
            });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new ProblemDetails
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "Bad Request",
                Detail = ex.Message
            });
        }
    }

    private (int UserId, string Role) GetUser()
    {
        var raw = User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue("sub");
        if (!int.TryParse(raw, out var userId))
        {
            throw new UnauthorizedAccessException("Không xác định được người dùng.");
        }

        var role =
            User.FindFirstValue(ClaimTypes.Role)
            ?? User.FindFirstValue("role")
            ?? "LEARNER";

        return (userId, role);
    }
}
