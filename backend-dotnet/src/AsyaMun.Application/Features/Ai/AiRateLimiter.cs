using System.Collections.Concurrent;

namespace AsyaMun.Application.Services;

public sealed class AiRateLimiter
{
    private static readonly TimeSpan Window = TimeSpan.FromHours(1);

    private readonly AiDefaults _defaults;
    private readonly ConcurrentDictionary<Guid, Queue<DateTime>> _requests = new();

    public AiRateLimiter(AiDefaults defaults)
    {
        _defaults = defaults;
    }

    public bool TryAcquire(Guid userId, out TimeSpan retryAfter)
    {
        retryAfter = TimeSpan.Zero;
        var now = DateTime.UtcNow;
        var queue = _requests.GetOrAdd(userId, _ => new Queue<DateTime>());

        lock (queue)
        {
            while (queue.Count > 0 && now - queue.Peek() >= Window)
            {
                queue.Dequeue();
            }

            if (queue.Count >= Math.Max(1, _defaults.MaxRequestsPerHour))
            {
                retryAfter = queue.Peek() + Window - now;
                return false;
            }

            queue.Enqueue(now);
            return true;
        }
    }
}
