using AsyaMun.Application.Services;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace AsyaMun.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddAsyaApplication(this IServiceCollection services)
    {
        services.TryAddSingleton(new AiDefaults(
            "https://api.openai.com/v1",
            "gpt-4.1-mini",
            60,
            90));
        services.AddSingleton<AiRateLimiter>();

        services.AddScoped<AuditLogService>();
        services.AddScoped<SystemConfigService>();
        services.AddScoped<UserService>();
        services.AddScoped<ConferenceService>();
        services.AddScoped<UserGroupService>();
        services.AddScoped<RoundService>();
        services.AddScoped<TimeService>();
        services.AddScoped<MessageService>();
        services.AddScoped<InstructionService>();
        services.AddScoped<AiSettingsService>();
        services.AddScoped<AiAssistantService>();
        services.AddScoped<AttachmentService>();
        services.AddScoped<AnnouncementService>();
        services.AddScoped<DelegateAttrService>();
        services.AddScoped<NotificationService>();
        services.AddScoped<TestDataService>();
        return services;
    }
}
