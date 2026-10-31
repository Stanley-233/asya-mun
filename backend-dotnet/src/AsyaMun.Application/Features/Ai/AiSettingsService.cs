using AsyaMun.Application.Dtos;
using AsyaMun.Core.Data;
using AsyaMun.Core.Errors;
using AsyaMun.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace AsyaMun.Application.Services;

public class AiSettingsService
{
    private const int MaxBaseUrlLength = 500;
    private const int MaxModelLength = 200;
    private const int MaxApiKeyLength = 500;

    private readonly AppDbContext _db;
    private readonly IApiKeyProtector _protector;
    private readonly IAiChatClient _chatClient;
    private readonly AiRateLimiter _rateLimiter;
    private readonly AiDefaults _defaults;

    public AiSettingsService(
        AppDbContext db,
        IApiKeyProtector protector,
        IAiChatClient chatClient,
        AiRateLimiter rateLimiter,
        AiDefaults defaults)
    {
        _db = db;
        _protector = protector;
        _chatClient = chatClient;
        _rateLimiter = rateLimiter;
        _defaults = defaults;
    }

    public async Task<AiSettingsResponse> GetSettingsAsync(User user, CancellationToken ct = default)
    {
        var setting = await _db.UserAiSettings.AsNoTracking()
            .FirstOrDefaultAsync(s => s.UserId == user.Uuid, ct);

        if (setting == null)
        {
            return new AiSettingsResponse(
                false,
                true,
                _defaults.BaseUrl,
                _defaults.Model,
                null,
                null);
        }

        return new AiSettingsResponse(
            !string.IsNullOrWhiteSpace(setting.ApiKeyCiphertext),
            setting.Enabled,
            setting.BaseUrl,
            setting.Model,
            Mask(setting.ApiKeyLast4),
            setting.UpdatedAt);
    }

    public async Task<AiSettingsResponse> UpdateSettingsAsync(
        User user,
        AiSettingsUpdateRequest request,
        CancellationToken ct = default)
    {
        var setting = await _db.UserAiSettings.FirstOrDefaultAsync(s => s.UserId == user.Uuid, ct);
        var baseUrl = NormalizeBaseUrl(request.BaseUrl ?? setting?.BaseUrl ?? _defaults.BaseUrl);
        var model = NormalizeModel(request.Model ?? setting?.Model ?? _defaults.Model);
        var apiKey = request.ApiKey?.Trim();

        if (setting == null && string.IsNullOrEmpty(apiKey))
        {
            throw AsyaBusinessException.ParamError("请填写 API Key");
        }

        if (!string.IsNullOrEmpty(apiKey))
        {
            ValidateApiKey(apiKey);
        }

        var now = NowUtc();

        if (setting == null)
        {
            setting = new UserAiSetting
            {
                UserId = user.Uuid,
                BaseUrl = baseUrl,
                Model = model,
                ApiKeyCiphertext = _protector.Protect(apiKey!),
                ApiKeyLast4 = Last4(apiKey!),
                Enabled = request.Enabled ?? true,
                CreatedAt = now,
                UpdatedAt = now
            };
            _db.UserAiSettings.Add(setting);
        }
        else
        {
            setting.BaseUrl = baseUrl;
            setting.Model = model;
            setting.Enabled = request.Enabled ?? setting.Enabled;

            if (!string.IsNullOrEmpty(apiKey))
            {
                setting.ApiKeyCiphertext = _protector.Protect(apiKey);
                setting.ApiKeyLast4 = Last4(apiKey);
            }

            setting.UpdatedAt = now;
        }

        await _db.SaveChangesAsync(ct);
        return await GetSettingsAsync(user, ct);
    }

    public async Task DeleteSettingsAsync(User user, CancellationToken ct = default)
    {
        var setting = await _db.UserAiSettings.FirstOrDefaultAsync(s => s.UserId == user.Uuid, ct);
        if (setting == null)
        {
            return;
        }

        _db.UserAiSettings.Remove(setting);
        await _db.SaveChangesAsync(ct);
    }

    public async Task<AiConnectionTestResponse> TestConnectionAsync(User user, CancellationToken ct = default)
    {
        if (!_rateLimiter.TryAcquire(user.Uuid, out var retryAfter))
        {
            throw RateLimitError(retryAfter);
        }

        var endpoint = await GetEndpointAsync(user, ct);
        var result = await _chatClient.TestAsync(endpoint, ct);
        return new AiConnectionTestResponse(result.Ok, result.Message, result.LatencyMs);
    }

    public async Task<AiEndpoint> GetEndpointAsync(User user, CancellationToken ct = default)
    {
        var setting = await _db.UserAiSettings.AsNoTracking()
            .FirstOrDefaultAsync(s => s.UserId == user.Uuid, ct)
            ?? throw AsyaBusinessException.ParamError("请先绑定 AI 服务");

        if (!setting.Enabled)
        {
            throw AsyaBusinessException.ParamError("AI 批注功能已停用");
        }

        if (string.IsNullOrWhiteSpace(setting.ApiKeyCiphertext))
        {
            throw AsyaBusinessException.ParamError("请先绑定 API Key");
        }

        var apiKey = _protector.Unprotect(setting.ApiKeyCiphertext);
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            throw AsyaBusinessException.ParamError("API Key 无法解密，请重新绑定");
        }

        return new AiEndpoint(setting.BaseUrl, apiKey, setting.Model);
    }

    public static AsyaBusinessException RateLimitError(TimeSpan retryAfter)
    {
        var minutes = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalMinutes));
        return new AsyaBusinessException(
            BizCode.PARAM_ERROR,
            $"AI 请求过于频繁，请约 {minutes} 分钟后再试",
            429);
    }

    private static string NormalizeBaseUrl(string? value)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrWhiteSpace(trimmed))
        {
            throw AsyaBusinessException.ParamError("请填写 API 地址");
        }

        if (trimmed.Length > MaxBaseUrlLength)
        {
            throw AsyaBusinessException.ParamError($"API 地址不能超过 {MaxBaseUrlLength} 个字符");
        }

        if (trimmed.Any(char.IsWhiteSpace))
        {
            throw AsyaBusinessException.ParamError("API 地址不能包含空白字符");
        }

        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            || string.IsNullOrWhiteSpace(uri.Host))
        {
            throw AsyaBusinessException.ParamError("API 地址必须是 http 或 https 开头的完整 URL");
        }

        if (!string.IsNullOrEmpty(uri.UserInfo))
        {
            throw AsyaBusinessException.ParamError("API 地址不能包含用户名或密码");
        }

        if (IsBlockedHost(uri.Host))
        {
            throw AsyaBusinessException.ParamError("该 API 地址不被允许");
        }

        return trimmed.TrimEnd('/');
    }

    private static string NormalizeModel(string? value)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrWhiteSpace(trimmed))
        {
            throw AsyaBusinessException.ParamError("请填写模型名称");
        }

        if (trimmed.Length > MaxModelLength)
        {
            throw AsyaBusinessException.ParamError($"模型名称不能超过 {MaxModelLength} 个字符");
        }

        if (trimmed.Any(char.IsControl))
        {
            throw AsyaBusinessException.ParamError("模型名称包含非法字符");
        }

        return trimmed;
    }

    private static void ValidateApiKey(string apiKey)
    {
        if (apiKey.Length > MaxApiKeyLength)
        {
            throw AsyaBusinessException.ParamError($"API Key 不能超过 {MaxApiKeyLength} 个字符");
        }

        if (apiKey.Any(char.IsControl))
        {
            throw AsyaBusinessException.ParamError("API Key 包含非法字符");
        }
    }

    private static string Last4(string apiKey)
    {
        return apiKey.Length <= 4 ? "****" : apiKey[^4..];
    }

    private static string? Mask(string? last4)
    {
        return string.IsNullOrWhiteSpace(last4) ? null : $"••••{last4}";
    }

    private static bool IsBlockedHost(string host)
    {
        return host.Equals("169.254.169.254", StringComparison.OrdinalIgnoreCase)
               || host.Equals("metadata.google.internal", StringComparison.OrdinalIgnoreCase)
               || host.Equals("metadata", StringComparison.OrdinalIgnoreCase);
    }

    private static DateTime NowUtc()
    {
        return DateTime.SpecifyKind(DateTime.UtcNow, DateTimeKind.Unspecified);
    }
}
