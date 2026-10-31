using AsyaMun.Application.Services;
using Microsoft.AspNetCore.DataProtection;

namespace AsyaMun.Api.Services;

public sealed class DataProtectionApiKeyProtector : IApiKeyProtector
{
    private readonly IDataProtector _protector;

    public DataProtectionApiKeyProtector(IDataProtectionProvider provider)
    {
        _protector = provider.CreateProtector("AsyaMun.UserAiSettings.ApiKey.v1");
    }

    public string Protect(string plaintext)
    {
        return _protector.Protect(plaintext);
    }

    public string? Unprotect(string ciphertext)
    {
        try
        {
            return _protector.Unprotect(ciphertext);
        }
        catch
        {
            return null;
        }
    }
}
