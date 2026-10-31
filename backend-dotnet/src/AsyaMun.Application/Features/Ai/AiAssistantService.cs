using System.Text.Json;
using AsyaMun.Application.Dtos;
using AsyaMun.Core.Data;
using AsyaMun.Core.Errors;
using AsyaMun.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace AsyaMun.Application.Services;

public class AiAssistantService
{
    private const int MaxHistoryMessages = 12;
    private const int MaxHistoryMessageCharacters = 4000;
    private const int MaxDraftCommentCharacters = 4000;

    private readonly AppDbContext _db;
    private readonly AiSettingsService _settingsService;
    private readonly IAiChatClient _chatClient;
    private readonly TimeService _timeService;
    private readonly AiRateLimiter _rateLimiter;

    public AiAssistantService(
        AppDbContext db,
        AiSettingsService settingsService,
        IAiChatClient chatClient,
        TimeService timeService,
        AiRateLimiter rateLimiter)
    {
        _db = db;
        _settingsService = settingsService;
        _chatClient = chatClient;
        _timeService = timeService;
        _rateLimiter = rateLimiter;
    }

    public async Task<AiInstructionDraftResponse> CreateDraftAsync(
        User requester,
        Guid instructionUuid,
        AiInstructionDraftRequest? request,
        CancellationToken ct = default)
    {
        EnsureReviewer(requester);
        AcquireRateLimit(requester);
        var context = await BuildContextAsync(requester, instructionUuid, ct);
        var endpoint = await _settingsService.GetEndpointAsync(requester, ct);
        var messages = AiPromptBuilder.BuildDraftMessages(
            context,
            request?.DraftComment,
            request?.ExtraInstruction);

        var raw = await _chatClient.CompleteAsync(endpoint, messages, ct);
        return ParseDraft(raw);
    }

    public async IAsyncEnumerable<string> StreamChatAsync(
        User requester,
        Guid instructionUuid,
        AiChatRequest? request,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        EnsureReviewer(requester);
        AcquireRateLimit(requester);
        var context = await BuildContextAsync(requester, instructionUuid, ct);
        var endpoint = await _settingsService.GetEndpointAsync(requester, ct);
        var history = NormalizeHistory(request?.Messages);
        var messages = AiPromptBuilder.BuildChatMessages(
            context,
            NormalizeDraftComment(request?.DraftComment),
            history);

        await foreach (var chunk in _chatClient.StreamChatAsync(endpoint, messages, ct))
        {
            yield return chunk;
        }
    }

    public async IAsyncEnumerable<string> StreamGeneralChatAsync(
        User requester,
        AiChatRequest? request,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        EnsureReviewer(requester);
        AcquireRateLimit(requester);
        var endpoint = await _settingsService.GetEndpointAsync(requester, ct);
        var history = NormalizeHistory(request?.Messages);
        var messages = AiPromptBuilder.BuildGeneralChatMessages(history);

        await foreach (var chunk in _chatClient.StreamChatAsync(endpoint, messages, ct))
        {
            yield return chunk;
        }
    }

    private static void EnsureReviewer(User requester)
    {
        if (requester.Role is not (UserRole.DH or UserRole.DM or UserRole.SYS_ADMIN))
        {
            throw new ForbiddenException("仅学团成员可使用 AI 批注");
        }
    }

    private void AcquireRateLimit(User requester)
    {
        if (!_rateLimiter.TryAcquire(requester.Uuid, out var retryAfter))
        {
            throw AiSettingsService.RateLimitError(retryAfter);
        }
    }

    private async Task<AiInstructionContext> BuildContextAsync(
        User requester,
        Guid instructionUuid,
        CancellationToken ct)
    {
        var instruction = await _db.Instructions.AsNoTracking()
            .Include(i => i.Submitter)
            .FirstOrDefaultAsync(i => i.Uuid == instructionUuid, ct)
            ?? throw AsyaBusinessException.ParamError($"指令不存在: {instructionUuid}");

        if (requester.ConferenceId == null || requester.ConferenceId != instruction.ConferenceId)
        {
            throw new ForbiddenException("Access denied");
        }

        var conferenceName = await _db.Conferences.AsNoTracking()
            .Where(c => c.Uuid == instruction.ConferenceId)
            .Select(c => c.Name)
            .FirstOrDefaultAsync(ct) ?? string.Empty;

        var groupNames = await _db.UserGroups.AsNoTracking()
            .Where(g => g.UserUus.Any(u => u.Uuid == instruction.SubmitterId))
            .OrderBy(g => g.GroupName)
            .Select(g => g.GroupName)
            .ToListAsync(ct);

        var currentGameTime = await _timeService.GetCurrentGameTimeAsync(instruction.ConferenceId);

        return new AiInstructionContext(
            conferenceName,
            currentGameTime,
            instruction.Title,
            instruction.InstructionType,
            instruction.Status,
            instruction.InstructionContent,
            instruction.Submitter.Name,
            groupNames);
    }

    private static IReadOnlyList<AiChatTurn> NormalizeHistory(IReadOnlyList<AiChatMessage>? messages)
    {
        if (messages == null || messages.Count == 0)
        {
            throw AsyaBusinessException.ParamError("请输入要发送给 AI 的内容");
        }

        if (messages.Count > 40)
        {
            throw AsyaBusinessException.ParamError("对话消息过多，请清空后重试");
        }

        var normalized = new List<AiChatTurn>();
        foreach (var message in messages.TakeLast(MaxHistoryMessages))
        {
            var role = message.Role?.Trim().ToLowerInvariant();
            if (role is not ("user" or "assistant"))
            {
                throw AsyaBusinessException.ParamError("对话消息角色无效");
            }

            var content = message.Content?.Trim();
            if (string.IsNullOrEmpty(content))
            {
                continue;
            }

            if (content.Length > MaxHistoryMessageCharacters)
            {
                content = content[..MaxHistoryMessageCharacters];
            }

            normalized.Add(new AiChatTurn(role, content));
        }

        if (normalized.Count == 0)
        {
            throw AsyaBusinessException.ParamError("请输入要发送给 AI 的内容");
        }

        return normalized;
    }

    private static string? NormalizeDraftComment(string? draftComment)
    {
        var trimmed = draftComment?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return null;
        }

        return trimmed.Length > MaxDraftCommentCharacters
            ? trimmed[..MaxDraftCommentCharacters]
            : trimmed;
    }

    private static AiInstructionDraftResponse ParseDraft(string raw)
    {
        var text = raw?.Trim() ?? string.Empty;
        if (text.Length == 0)
        {
            throw AsyaBusinessException.ParamError("AI 未返回有效评语，请重试");
        }

        var jsonStart = text.IndexOf('{');
        var jsonEnd = text.LastIndexOf('}');
        var parsedJson = false;
        if (jsonStart >= 0 && jsonEnd > jsonStart)
        {
            try
            {
                using var document = JsonDocument.Parse(text[jsonStart..(jsonEnd + 1)]);
                parsedJson = true;
                var root = document.RootElement;
                var comment = TryGetString(root, "comment")?.Trim();
                if (!string.IsNullOrWhiteSpace(comment))
                {
                    var status = ParseSuggestedStatus(TryGetString(root, "suggestedStatus"));
                    var rationale = TryGetString(root, "rationale")?.Trim();
                    return new AiInstructionDraftResponse(comment, status, rationale);
                }
            }
            catch (JsonException)
            {
                // Fall back to the raw model output below.
            }
        }

        if (parsedJson)
        {
            throw AsyaBusinessException.ParamError("AI 返回的评语为空，请重试");
        }

        var fallback = StripCodeFence(text);
        if (string.IsNullOrWhiteSpace(fallback))
        {
            throw AsyaBusinessException.ParamError("AI 未返回有效评语，请重试");
        }

        return new AiInstructionDraftResponse(fallback, null, null);
    }

    private static string? TryGetString(JsonElement root, string propertyName)
    {
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty(propertyName, out var value)
            || value.ValueKind != JsonValueKind.String)
        {
            return null;
        }

        return value.GetString();
    }

    private static InstructionStatus? ParseSuggestedStatus(string? value)
    {
        var normalized = value?.Trim();
        if (string.IsNullOrEmpty(normalized))
        {
            return null;
        }

        if (Enum.TryParse<InstructionStatus>(normalized, true, out var status)
            && status != InstructionStatus.SUBMITTED)
        {
            return status;
        }

        return normalized switch
        {
            "退回补充" or "退回修改" or "反馈修改" or "反馈" => InstructionStatus.FEEDBACKED,
            "不予受理" or "拒绝" or "驳回" => InstructionStatus.REJECTED,
            "受理" or "通过" or "执行中" or "进行中" => InstructionStatus.IN_PROGRESS,
            _ => null
        };
    }

    private static string StripCodeFence(string text)
    {
        var trimmed = text.Trim();
        if (!trimmed.StartsWith("```", StringComparison.Ordinal))
        {
            return trimmed;
        }

        var firstLineEnd = trimmed.IndexOf('\n');
        if (firstLineEnd < 0)
        {
            return string.Empty;
        }

        var body = trimmed[(firstLineEnd + 1)..];
        var lastFence = body.LastIndexOf("```", StringComparison.Ordinal);
        return lastFence >= 0 ? body[..lastFence].Trim() : body.Trim();
    }
}
