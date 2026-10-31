namespace AsyaMun.Application.Services;

public sealed record AiDefaults(
    string BaseUrl,
    string Model,
    int MaxRequestsPerHour,
    int TimeoutSeconds);

public interface IApiKeyProtector
{
    string Protect(string plaintext);

    string? Unprotect(string ciphertext);
}

public sealed record AiEndpoint(
    string BaseUrl,
    string ApiKey,
    string Model);

public sealed record AiChatTurn(
    string Role,
    string Content);

public sealed record AiConnectionTestResult(
    bool Ok,
    string Message,
    int? LatencyMs);

public enum AiUpstreamErrorKind
{
    Unauthorized,
    Forbidden,
    RateLimited,
    Timeout,
    BadRequest,
    BadResponse,
    Unavailable,
    ContentFiltered
}

public sealed class AiUpstreamException : Exception
{
    public AiUpstreamException(
        AiUpstreamErrorKind kind,
        string userMessage,
        int? statusCode = null,
        Exception? innerException = null)
        : base(userMessage, innerException)
    {
        Kind = kind;
        StatusCode = statusCode;
        UserMessage = userMessage;
    }

    public AiUpstreamErrorKind Kind { get; }

    public int? StatusCode { get; }

    public string UserMessage { get; }
}

public interface IAiChatClient
{
    IAsyncEnumerable<string> StreamChatAsync(
        AiEndpoint endpoint,
        IReadOnlyList<AiChatTurn> messages,
        CancellationToken ct = default);

    Task<string> CompleteAsync(
        AiEndpoint endpoint,
        IReadOnlyList<AiChatTurn> messages,
        CancellationToken ct = default);

    Task<AiConnectionTestResult> TestAsync(
        AiEndpoint endpoint,
        CancellationToken ct = default);
}
