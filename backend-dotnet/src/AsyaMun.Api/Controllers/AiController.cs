using System.Text.Json;
using AsyaMun.Api.Auth;
using AsyaMun.Api.Dtos;
using AsyaMun.Application.Dtos;
using AsyaMun.Application.Services;
using AsyaMun.Core.Auth;
using AsyaMun.Core.Errors;
using AsyaMun.Core.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AsyaMun.Api.Controllers;

[ApiController]
[Route("api/ai")]
public class AiController : ControllerBase
{
    private readonly AiSettingsService _settingsService;
    private readonly AiAssistantService _assistantService;
    private readonly ILogger<AiController> _logger;

    public AiController(
        AiSettingsService settingsService,
        AiAssistantService assistantService,
        ILogger<AiController> logger)
    {
        _settingsService = settingsService;
        _assistantService = assistantService;
        _logger = logger;
    }

    [HttpGet("settings")]
    [Authorize]
    public async Task<IActionResult> GetSettings(CancellationToken ct)
    {
        var requester = RequireReviewer();
        var response = await _settingsService.GetSettingsAsync(requester, ct);
        return ApiResp.Ok(response);
    }

    [HttpPut("settings")]
    [Authorize]
    public async Task<IActionResult> UpdateSettings(
        [FromBody] AiSettingsUpdateRequest? request,
        CancellationToken ct)
    {
        var requester = RequireReviewer();
        var response = await _settingsService.UpdateSettingsAsync(
            requester,
            request ?? new AiSettingsUpdateRequest(),
            ct);
        return ApiResp.Ok(response);
    }

    [HttpDelete("settings")]
    [Authorize]
    public async Task<IActionResult> DeleteSettings(CancellationToken ct)
    {
        var requester = RequireReviewer();
        await _settingsService.DeleteSettingsAsync(requester, ct);
        return ApiResp.OkUnit();
    }

    [HttpPost("settings/test")]
    [Authorize]
    public async Task<IActionResult> TestSettings(CancellationToken ct)
    {
        var requester = RequireReviewer();
        var result = await _settingsService.TestConnectionAsync(requester, ct);
        return ApiResp.Ok(result);
    }

    [HttpPost("instructions/{uuid:guid}/draft")]
    [Authorize]
    public async Task<IActionResult> CreateInstructionDraft(
        Guid uuid,
        [FromBody] AiInstructionDraftRequest? request,
        CancellationToken ct)
    {
        var requester = RequireReviewer();
        var response = await _assistantService.CreateDraftAsync(requester, uuid, request, ct);
        return ApiResp.Ok(response);
    }

    [HttpPost("chat")]
    [Authorize]
    public Task<IActionResult> StreamGeneralChat(
        [FromBody] AiChatRequest? request,
        CancellationToken ct)
    {
        return StreamChatCoreAsync(request, null, ct);
    }

    [HttpPost("instructions/{uuid:guid}/chat")]
    [Authorize]
    public Task<IActionResult> StreamInstructionChat(
        Guid uuid,
        [FromBody] AiChatRequest? request,
        CancellationToken ct)
    {
        return StreamChatCoreAsync(request, uuid, ct);
    }

    private async Task<IActionResult> StreamChatCoreAsync(
        AiChatRequest? request,
        Guid? instructionUuid,
        CancellationToken ct)
    {
        if (request == null)
        {
            return ApiResp.Fail(BizCode.PARAM_ERROR, "请求体不能为空");
        }

        var requester = RequireReviewer();

        Response.StatusCode = StatusCodes.Status200OK;
        Response.ContentType = "text/event-stream; charset=utf-8";
        Response.Headers["Cache-Control"] = "no-cache";
        Response.Headers["X-Accel-Buffering"] = "no";
        await Response.StartAsync(ct);

        try
        {
            var stream = instructionUuid.HasValue
                ? _assistantService.StreamChatAsync(requester, instructionUuid.Value, request, ct)
                : _assistantService.StreamGeneralChatAsync(requester, request, ct);

            await foreach (var delta in stream)
            {
                await WriteEventAsync(null, new { text = delta }, ct);
            }

            await Response.WriteAsync("data: [DONE]\n\n", ct);
            await Response.Body.FlushAsync(ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Client closed the connection.
        }
        catch (OperationCanceledException)
        {
            await TryWriteErrorEventAsync("AI 服务响应超时，请稍后重试", ct);
        }
        catch (AiUpstreamException ex)
        {
            await TryWriteErrorEventAsync(ex.UserMessage, ct);
        }
        catch (AsyaBusinessException ex)
        {
            await TryWriteErrorEventAsync(ex.Message, ct);
        }
        catch (ForbiddenException ex)
        {
            await TryWriteErrorEventAsync(ex.Message, ct);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "AI chat failed for instruction {InstructionUuid}", instructionUuid?.ToString() ?? "general");
            await TryWriteErrorEventAsync("AI 服务暂时不可用，请稍后重试", ct);
        }

        return new EmptyResult();
    }

    private User RequireReviewer()
    {
        var user = HttpContext.GetCurrentUser()
            ?? throw new TokenInvalidException("登录状态已失效，请重新登录");

        if (user.Role is not (UserRole.DH or UserRole.DM or UserRole.SYS_ADMIN))
        {
            throw new ForbiddenException("仅学团成员可使用 AI 批注");
        }

        return user;
    }

    private async Task WriteEventAsync(string? eventName, object payload, CancellationToken ct)
    {
        if (!string.IsNullOrEmpty(eventName))
        {
            await Response.WriteAsync($"event: {eventName}\n", ct);
        }

        await Response.WriteAsync($"data: {JsonSerializer.Serialize(payload)}\n\n", ct);
        await Response.Body.FlushAsync(ct);
    }

    private async Task TryWriteErrorEventAsync(string message, CancellationToken ct)
    {
        try
        {
            if (!ct.IsCancellationRequested && !HttpContext.RequestAborted.IsCancellationRequested)
            {
                await WriteEventAsync("error", new { message }, ct);
                await Response.WriteAsync("data: [DONE]\n\n", ct);
                await Response.Body.FlushAsync(ct);
            }
        }
        catch
        {
            // The client may already have gone away.
        }
    }
}
