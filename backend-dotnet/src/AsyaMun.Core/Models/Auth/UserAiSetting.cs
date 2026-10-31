namespace AsyaMun.Core.Models;

public class UserAiSetting
{
    public Guid UserId { get; set; }

    public string BaseUrl { get; set; } = null!;

    public string Model { get; set; } = null!;

    public string ApiKeyCiphertext { get; set; } = null!;

    public string ApiKeyLast4 { get; set; } = null!;

    public bool Enabled { get; set; } = true;

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }

    public virtual User User { get; set; } = null!;
}
