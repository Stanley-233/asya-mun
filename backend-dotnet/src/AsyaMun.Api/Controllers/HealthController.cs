using AsyaMun.Core.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AsyaMun.Api.Controllers;

[ApiController]
public class HealthController : ControllerBase
{
    private readonly AppDbContext _db;

    public HealthController(AppDbContext db)
    {
        _db = db;
    }

    /// <summary>
    /// Container / reverse-proxy readiness probe. Kept anonymous so Docker and
    /// orchestrators can call it without credentials.
    /// </summary>
    [HttpGet("/healthz")]
    [AllowAnonymous]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));

        try
        {
            if (await _db.Database.CanConnectAsync(timeout.Token))
            {
                return Ok(new { status = "ok" });
            }
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            // Database probe timed out; report unhealthy rather than surfacing a 500.
        }
        catch (Exception)
        {
            // Never expose database details on an anonymous endpoint.
        }

        return StatusCode(StatusCodes.Status503ServiceUnavailable, new { status = "unhealthy" });
    }
}
