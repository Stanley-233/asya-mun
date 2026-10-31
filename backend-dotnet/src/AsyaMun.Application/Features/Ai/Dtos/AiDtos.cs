using AsyaMun.Core.Models;

namespace AsyaMun.Application.Dtos;

public record AiSettingsResponse(
    bool Configured,
    bool Enabled,
    string BaseUrl,
    string Model,
    string? MaskedApiKey,
    DateTime? UpdatedAt);

public record AiSettingsUpdateRequest(
    string? BaseUrl = null,
    string? Model = null,
    string? ApiKey = null,
    bool? Enabled = null);

public record AiConnectionTestResponse(
    bool Ok,
    string Message,
    int? LatencyMs);

public record AiInstructionDraftRequest(
    string? ExtraInstruction = null,
    string? DraftComment = null);

public record AiInstructionDraftResponse(
    string Comment,
    InstructionStatus? SuggestedStatus,
    string? Rationale);

public record AiChatMessage(
    string Role,
    string Content);

public record AiChatRequest(
    IReadOnlyList<AiChatMessage>? Messages = null,
    string? DraftComment = null);
