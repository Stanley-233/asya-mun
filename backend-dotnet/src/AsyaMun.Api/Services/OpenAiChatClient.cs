using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using AsyaMun.Application.Services;

namespace AsyaMun.Api.Services;

public sealed class OpenAiChatClient : IAiChatClient
{
    private const int MaxErrorMessageLength = 300;

    private readonly HttpClient _http;
    private readonly AiDefaults _defaults;

    public OpenAiChatClient(HttpClient http, AiDefaults defaults)
    {
        _http = http;
        _defaults = defaults;
    }

    public async IAsyncEnumerable<string> StreamChatAsync(
        AiEndpoint endpoint,
        IReadOnlyList<AiChatTurn> messages,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        using var timeout = CreateTimeoutToken(ct, _defaults.TimeoutSeconds);
        using var request = CreateChatRequest(endpoint, messages, stream: true);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));

        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
        }
        catch (HttpRequestException ex)
        {
            throw new AiUpstreamException(
                AiUpstreamErrorKind.Unavailable,
                "无法连接 AI 服务，请检查 API 地址或网络",
                innerException: ex);
        }
        catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new AiUpstreamException(
                AiUpstreamErrorKind.Timeout,
                "AI 服务响应超时，请稍后重试",
                innerException: ex);
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                throw await CreateUpstreamExceptionAsync(response, timeout.Token);
            }

            var mediaType = response.Content.Headers.ContentType?.MediaType;
            if (string.Equals(mediaType, "application/json", StringComparison.OrdinalIgnoreCase))
            {
                var body = await response.Content.ReadAsStringAsync(timeout.Token);
                var content = ExtractCompletionText(body);
                if (string.IsNullOrWhiteSpace(content))
                {
                    throw new AiUpstreamException(
                        AiUpstreamErrorKind.BadResponse,
                        "AI 未返回有效内容，请重试");
                }

                yield return content;
                yield break;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var reader = new StreamReader(stream, Encoding.UTF8);
            var yielded = false;
            string? pendingError = null;

            while (true)
            {
                var line = await reader.ReadLineAsync(timeout.Token);
                if (line == null)
                {
                    break;
                }

                if (line.StartsWith("event:", StringComparison.OrdinalIgnoreCase))
                {
                    if (line.Contains("error", StringComparison.OrdinalIgnoreCase))
                    {
                        pendingError = "AI 服务返回错误，请稍后重试";
                    }

                    continue;
                }

                if (!line.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                var data = line["data:".Length..].Trim();
                if (data.Length == 0)
                {
                    continue;
                }

                if (data == "[DONE]")
                {
                    break;
                }

                if (pendingError != null)
                {
                    throw new AiUpstreamException(AiUpstreamErrorKind.BadResponse, pendingError);
                }

                var chunk = ParseStreamChunk(data);
                if (chunk.Error != null)
                {
                    throw chunk.Error;
                }

                if (!string.IsNullOrEmpty(chunk.Content))
                {
                    yielded = true;
                    yield return chunk.Content;
                }
            }

            if (!yielded)
            {
                throw new AiUpstreamException(
                    AiUpstreamErrorKind.BadResponse,
                    "AI 未返回有效内容，请重试");
            }
        }
    }

    public async Task<string> CompleteAsync(
        AiEndpoint endpoint,
        IReadOnlyList<AiChatTurn> messages,
        CancellationToken ct = default)
    {
        using var timeout = CreateTimeoutToken(ct, _defaults.TimeoutSeconds);
        using var request = CreateChatRequest(endpoint, messages, stream: false);

        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
        }
        catch (HttpRequestException ex)
        {
            throw new AiUpstreamException(
                AiUpstreamErrorKind.Unavailable,
                "无法连接 AI 服务，请检查 API 地址或网络",
                innerException: ex);
        }
        catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new AiUpstreamException(
                AiUpstreamErrorKind.Timeout,
                "AI 服务响应超时，请稍后重试",
                innerException: ex);
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                throw await CreateUpstreamExceptionAsync(response, timeout.Token);
            }

            string body;
            try
            {
                body = await response.Content.ReadAsStringAsync(timeout.Token);
            }
            catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
            {
                throw new AiUpstreamException(
                    AiUpstreamErrorKind.Timeout,
                    "AI 服务响应超时，请稍后重试",
                    innerException: ex);
            }

            var content = ExtractCompletionText(body);
            if (string.IsNullOrWhiteSpace(content))
            {
                throw new AiUpstreamException(
                    AiUpstreamErrorKind.BadResponse,
                    "AI 未返回有效内容，请重试");
            }

            return content;
        }
    }

    public async Task<AiConnectionTestResult> TestAsync(
        AiEndpoint endpoint,
        CancellationToken ct = default)
    {
        var stopwatch = Stopwatch.StartNew();
        using var timeout = CreateTimeoutToken(ct, 30);

        try
        {
            // A tiny chat validates the address, the key and the model in one go.
            var content = await CompleteAsync(
                endpoint,
                [new AiChatTurn("user", "Reply with OK only.")],
                timeout.Token);

            stopwatch.Stop();
            return string.IsNullOrWhiteSpace(content)
                ? new AiConnectionTestResult(false, "AI 未返回内容，请检查模型", (int)stopwatch.ElapsedMilliseconds)
                : new AiConnectionTestResult(true, "连接成功", (int)stopwatch.ElapsedMilliseconds);
        }
        catch (AiUpstreamException ex)
        {
            stopwatch.Stop();
            return new AiConnectionTestResult(false, ex.UserMessage, (int)stopwatch.ElapsedMilliseconds);
        }
        catch (HttpRequestException)
        {
            stopwatch.Stop();
            return new AiConnectionTestResult(false, "无法连接该地址，请检查 URL 或网络", (int)stopwatch.ElapsedMilliseconds);
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            stopwatch.Stop();
            return new AiConnectionTestResult(false, "连接超时，请检查地址或网络", (int)stopwatch.ElapsedMilliseconds);
        }
    }

    private static HttpRequestMessage CreateChatRequest(
        AiEndpoint endpoint,
        IReadOnlyList<AiChatTurn> messages,
        bool stream)
    {
        var payload = new Dictionary<string, object?>
        {
            ["model"] = endpoint.Model,
            ["messages"] = messages.Select(message => new
            {
                role = message.Role,
                content = message.Content
            }).ToArray(),
            ["stream"] = stream
        };

        var request = new HttpRequestMessage(HttpMethod.Post, BuildChatUrl(endpoint.BaseUrl))
        {
            Content = new StringContent(
                JsonSerializer.Serialize(payload),
                Encoding.UTF8,
                "application/json")
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", endpoint.ApiKey);
        return request;
    }

    private static string BuildChatUrl(string baseUrl)
    {
        var trimmed = NormalizeBaseUrl(baseUrl);
        return trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : $"{trimmed}/chat/completions";
    }

    private static string NormalizeBaseUrl(string baseUrl)
    {
        var trimmed = baseUrl?.Trim().TrimEnd('/');
        if (string.IsNullOrWhiteSpace(trimmed)
            || !Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            throw new AiUpstreamException(AiUpstreamErrorKind.BadRequest, "API 地址无效");
        }

        return trimmed;
    }

    private static CancellationTokenSource CreateTimeoutToken(CancellationToken ct, int seconds)
    {
        var source = CancellationTokenSource.CreateLinkedTokenSource(ct);
        source.CancelAfter(TimeSpan.FromSeconds(Math.Max(1, seconds)));
        return source;
    }

    private static async Task<AiUpstreamException> CreateUpstreamExceptionAsync(
        HttpResponseMessage response,
        CancellationToken ct)
    {
        var message = await ReadErrorMessageAsync(response, ct);
        var status = (int)response.StatusCode;

        return response.StatusCode switch
        {
            HttpStatusCode.Unauthorized => new AiUpstreamException(
                AiUpstreamErrorKind.Unauthorized,
                "API Key 无效或已失效，请更新绑定",
                status),
            HttpStatusCode.Forbidden => new AiUpstreamException(
                AiUpstreamErrorKind.Forbidden,
                "当前 API Key 无权访问该模型",
                status),
            HttpStatusCode.TooManyRequests => new AiUpstreamException(
                AiUpstreamErrorKind.RateLimited,
                "AI 服务限流或额度不足，请稍后重试",
                status),
            HttpStatusCode.NotFound => new AiUpstreamException(
                AiUpstreamErrorKind.BadRequest,
                "API 地址或模型不存在，请检查配置",
                status),
            HttpStatusCode.RequestTimeout or HttpStatusCode.GatewayTimeout => new AiUpstreamException(
                AiUpstreamErrorKind.Timeout,
                "AI 服务响应超时，请稍后重试",
                status),
            HttpStatusCode.BadRequest => new AiUpstreamException(
                AiUpstreamErrorKind.BadRequest,
                string.IsNullOrWhiteSpace(message) ? "AI 服务拒绝了请求，请检查模型名称" : message,
                status),
            _ when status >= 500 => new AiUpstreamException(
                AiUpstreamErrorKind.Unavailable,
                "AI 服务暂时不可用，请稍后重试",
                status),
            _ => new AiUpstreamException(
                AiUpstreamErrorKind.BadResponse,
                "AI 服务返回异常，请稍后重试",
                status)
        };
    }

    private static async Task<string?> ReadErrorMessageAsync(
        HttpResponseMessage response,
        CancellationToken ct)
    {
        try
        {
            var body = await response.Content.ReadAsStringAsync(ct);
            if (string.IsNullOrWhiteSpace(body))
            {
                return null;
            }

            using var document = JsonDocument.Parse(body);
            if (document.RootElement.ValueKind == JsonValueKind.Object
                && document.RootElement.TryGetProperty("error", out var error)
                && error.ValueKind == JsonValueKind.Object
                && error.TryGetProperty("message", out var messageElement)
                && messageElement.ValueKind == JsonValueKind.String)
            {
                var message = messageElement.GetString()?.Trim();
                if (string.IsNullOrEmpty(message))
                {
                    return null;
                }

                return message.Length > MaxErrorMessageLength
                    ? message[..MaxErrorMessageLength]
                    : message;
            }
        }
        catch (JsonException)
        {
            // Ignore non-JSON upstream error bodies.
        }
        catch (OperationCanceledException)
        {
            // Ignore cancellation while reading an error body.
        }

        return null;
    }

    private static (string? Content, AiUpstreamException? Error) ParseStreamChunk(string data)
    {
        try
        {
            using var document = JsonDocument.Parse(data);
            var root = document.RootElement;

            if (root.ValueKind == JsonValueKind.Object
                && root.TryGetProperty("error", out var error))
            {
                var message = error.ValueKind == JsonValueKind.Object
                    && error.TryGetProperty("message", out var messageElement)
                    && messageElement.ValueKind == JsonValueKind.String
                    ? messageElement.GetString()
                    : null;
                return (null, new AiUpstreamException(
                    AiUpstreamErrorKind.BadResponse,
                    string.IsNullOrWhiteSpace(message) ? "AI 服务返回错误，请稍后重试" : message));
            }

            if (!root.TryGetProperty("choices", out var choices)
                || choices.ValueKind != JsonValueKind.Array
                || choices.GetArrayLength() == 0)
            {
                return (null, null);
            }

            var choice = choices[0];
            if (choice.TryGetProperty("finish_reason", out var finishReason)
                && finishReason.ValueKind == JsonValueKind.String
                && string.Equals(finishReason.GetString(), "content_filter", StringComparison.OrdinalIgnoreCase))
            {
                return (null, new AiUpstreamException(
                    AiUpstreamErrorKind.ContentFiltered,
                    "AI 未能生成内容，请调整指令或手动撰写"));
            }

            if (choice.TryGetProperty("delta", out var delta)
                && delta.ValueKind == JsonValueKind.Object
                && delta.TryGetProperty("content", out var content)
                && content.ValueKind == JsonValueKind.String)
            {
                return (content.GetString(), null);
            }

            if (choice.TryGetProperty("text", out var text)
                && text.ValueKind == JsonValueKind.String)
            {
                return (text.GetString(), null);
            }

            return (null, null);
        }
        catch (JsonException)
        {
            return (null, null);
        }
    }

    private static string? ExtractCompletionText(string body)
    {
        try
        {
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            if (!root.TryGetProperty("choices", out var choices)
                || choices.ValueKind != JsonValueKind.Array
                || choices.GetArrayLength() == 0)
            {
                return null;
            }

            var choice = choices[0];
            if (choice.TryGetProperty("finish_reason", out var finishReason)
                && finishReason.ValueKind == JsonValueKind.String
                && string.Equals(finishReason.GetString(), "content_filter", StringComparison.OrdinalIgnoreCase))
            {
                throw new AiUpstreamException(
                    AiUpstreamErrorKind.ContentFiltered,
                    "AI 未能生成内容，请调整指令或手动撰写");
            }

            if (choice.TryGetProperty("message", out var message)
                && message.ValueKind == JsonValueKind.Object
                && message.TryGetProperty("content", out var content)
                && content.ValueKind == JsonValueKind.String)
            {
                return content.GetString();
            }

            if (choice.TryGetProperty("text", out var text)
                && text.ValueKind == JsonValueKind.String)
            {
                return text.GetString();
            }

            return null;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
