namespace Broadcast.Core;

public sealed class DeliveryQueue(IBackend backend, IDisplay display, ISpeechSynthesizer speech, IAudioPlayer audio, ReceiptOutbox outbox,
    ServerClock clock, BannerLane banners, Func<TimeSpan, CancellationToken, Task>? delay = null)
{
    private readonly SemaphoreSlim _signal = new(0, 1);
    private readonly SemaphoreSlim _sync = new(1, 1);
    private readonly Dictionary<Guid, Delivery> _waiting = [];
    private readonly HashSet<Guid> _handled = [];
    private readonly object _lock = new();
    private readonly Func<TimeSpan, CancellationToken, Task> _delay = delay ?? Task.Delay;
    private TaskCompletionSource _arrived = NewArrival();
    public event Action<Exception>? Error;

    private static TaskCompletionSource NewArrival() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    public async Task SyncAsync(CancellationToken ct) => await ApplyAsync(await backend.PendingAsync(ct), ct);

    public async Task ApplyAsync(PendingBatch batch, CancellationToken ct)
    {
        await _sync.WaitAsync(ct);
        try
        {
            clock.Sync(batch.ServerNow);
            lock (_lock)
            {
                foreach (var item in batch.Items)
                {
                    // Banners have their own lane so they never delay a fullscreen broadcast.
                    if (item.Style == "banner") { banners.Offer(item, ct); continue; }
                    if (_handled.Contains(item.DeliveryId) || item.ExpiresAt <= clock.Now || _waiting.ContainsKey(item.DeliveryId)) continue;
                    _waiting.Add(item.DeliveryId, item);
                    outbox.Enqueue(new Receipt(item.DeliveryId, "received", clock.Now));
                    _arrived.TrySetResult();
                }
                foreach (var id in _waiting.Where(p => p.Value.ExpiresAt <= clock.Now).Select(p => p.Key).ToArray()) _waiting.Remove(id);
                if (_waiting.Count > 0 && _signal.CurrentCount == 0) _signal.Release();
            }
        }
        finally { _sync.Release(); }
    }

    public async Task RunAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await _signal.WaitAsync(ct);
            await DrainAsync(ct);
        }
    }

    private async Task DrainAsync(CancellationToken ct)
    {
        while (await RunNextAsync(ct)) { }
    }

    // Plays the oldest waiting broadcast; false when nothing is waiting.
    private async Task<bool> RunNextAsync(CancellationToken ct)
    {
        Delivery? item;
        lock (_lock)
        {
            item = _waiting.Values.OrderBy(d => d.CreatedAt).ThenBy(d => d.BroadcastId).FirstOrDefault();
            if (item is not null) { _waiting.Remove(item.DeliveryId); _handled.Add(item.DeliveryId); }
        }
        if (item is null) return false;
        if (item.ExpiresAt <= clock.Now) return true;
        var claimed = false;
        try
        {
            claimed = await backend.ClaimAsync(item.DeliveryId, ct);
            if (!claimed) return true;
            if (item.ExpiresAt <= clock.Now)
            {
                outbox.Enqueue(new Receipt(item.DeliveryId, "failed", clock.Now, "开始前广播已过期"));
                return true;
            }
            await PlayAsync(item, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception e)
        {
            if (!claimed) { lock (_lock) _handled.Remove(item.DeliveryId); }
            else outbox.Enqueue(new Receipt(item.DeliveryId, "failed", clock.Now, "广播显示未完成"));
            Error?.Invoke(e);
        }
        return true;
    }

    // A finished broadcast waiting for its close button steps aside for a newer one and comes back when that one is done.
    private async Task WaitForCloseAsync(Delivery item, CancellationToken ct)
    {
        while (true)
        {
            await display.ShowCloseButtonAsync();
            var closed = display.WaitForCloseAsync(ct);
            if (await Task.WhenAny(closed, NextArrival()) == closed) { await closed; return; }
            await display.HideAsync();
            await DrainAsync(ct);
            await display.ShowAsync(item, ct);
        }
    }

    private Task NextArrival()
    {
        lock (_lock)
        {
            if (_waiting.Values.Any(d => d.ExpiresAt > clock.Now)) return Task.CompletedTask;
            if (_arrived.Task.IsCompleted) _arrived = NewArrival();
            return _arrived.Task;
        }
    }

    private async Task PlayAsync(Delivery item, CancellationToken ct)
    {
        try
        {
            await display.ShowAsync(item, ct);
            Report("displayed");
            var shownAt = System.Diagnostics.Stopwatch.GetTimestamp();
            var played = false;
            if (item.RepeatCount > 0)
            {
                try
                {
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    timeout.CancelAfter(TimeSpan.FromSeconds(10));
                    var bytes = await speech.SynthesizeAsync(item.Body, item.VoiceType, timeout.Token);
                    var started = false;
                    for (var repeat = 0; repeat < item.RepeatCount; repeat++)
                        await audio.PlayAsync(bytes, () => { if (!started) { Report("playing"); started = true; } }, ct);
                    Report("played"); played = true;
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch (Exception) { Report("audio_failed", "语音合成或播放失败"); }
            }
            if (item.AutoClose)
            {
                var remaining = played ? TimeSpan.FromSeconds(3) : TimeSpan.FromSeconds(10) - System.Diagnostics.Stopwatch.GetElapsedTime(shownAt);
                if (remaining > TimeSpan.Zero) await _delay(remaining, ct);
            }
            else await WaitForCloseAsync(item, ct);
            Report("finished");
        }
        finally { await display.HideAsync(); }
        void Report(string kind, string? error = null) => outbox.Enqueue(new Receipt(item.DeliveryId, kind, clock.Now, error));
    }
}
