using System.Collections.Concurrent;

namespace Broadcast.Core;

public sealed class BindingRevokedException() : Exception("设备已解绑，请重新设置");

public sealed class ReceiverService(BackendClient backend, DeliveryQueue queue, ReceiptOutbox outbox, ServerClock clock, DisplayState display, FileTransferReceiver files, Func<byte[]>? capture = null)
{
    private volatile PreviewPlan? _preview;

    private async Task PreviewLoop(Func<byte[]> screenshot, CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30));
        var uploader = new PreviewUploader(screenshot, backend.UploadPreviewAsync);
        while (await timer.WaitForNextTickAsync(ct))
        {
            try { await uploader.TickAsync(_preview, clock.Now, ct); }
            catch (Exception e) when (!ct.IsCancellationRequested) { Report(e); }
        }
    }

    private readonly SemaphoreSlim _work = new(0, 1);
    private readonly SemaphoreSlim _flushWork = new(0, 1);
    private readonly SemaphoreSlim _displayWork = new(0, 1);
    private readonly SemaphoreSlim _fileWork = new(0, 1);
    private readonly SemaphoreSlim _recoveryWork = new(0, 1);
    private readonly ConcurrentQueue<FileTransferBatch> _recoveredFiles = new();
    private int _filesChanged;
    public event Action<string>? StatusChanged;
    public event Action? BindingRevoked;
    public event Action<Exception>? Error;
    public async Task RunAsync(CancellationToken ct)
    {
        using var life = CancellationTokenSource.CreateLinkedTokenSource(ct);
        outbox.Changed += SignalFlush;
        queue.Error += Report;
        var previews = capture is null ? Task.CompletedTask : PreviewLoop(capture, life.Token);
        var playback = queue.RunAsync(life.Token);
        var syncing = SyncLoop(life.Token);
        var flushing = FlushLoop(life.Token);
        var showing = display.RunAsync(life.Token);
        var displaySyncing = DisplayLoop(life.Token);
        files.Error += Report;
        var fileSyncing = FileLoop(life.Token);
        var recovering = RecoveryLoop(life.Token);
        try
        {
            var attempt = 0;
            while (!life.IsCancellationRequested)
            {
                try
                {
                    _preview = null;
                    StatusChanged?.Invoke("正在连接");
                    await new RealtimeConnection(backend).RunAsync(Signal, SignalDisplay, async token =>
                    {
                        var state = await backend.RpcAsync<Heartbeat>("device_heartbeat", new { p_connected = true }, token);
                        clock.Sync(state.ServerNow);
                        if (!state.Active) throw new BindingRevokedException();
                        _preview = state.Preview;
                        if (state.Display is not null) await display.UpdateAsync(state.Display, state.Schedule, state.Birthdays, token, state.Catalog);
                        attempt = 0;
                        StatusChanged?.Invoke(state.ClassroomId + " · 在线");
                    }, life.Token, SignalFiles, SignalRecovery);
                }
                catch (Exception e) when (e is BindingRevokedException or SessionExpiredException
                    or BackendException { Status: System.Net.HttpStatusCode.Unauthorized })
                { BindingRevoked?.Invoke(); return; }
                catch (OperationCanceledException) when (life.IsCancellationRequested) { return; }
                catch (Exception e)
                {
                    Report(e); StatusChanged?.Invoke("连接中断，正在重连");
                    await Task.Delay(TimeSpan.FromMilliseconds(Math.Min(10_000, 1000 * Math.Pow(2, Math.Min(attempt++, 4))) + Random.Shared.Next(300)), life.Token);
                }
            }
        }
        finally
        {
            outbox.Changed -= SignalFlush; queue.Error -= Report;
            files.Error -= Report;
            await life.CancelAsync();
            try { await Task.WhenAll(previews, playback, syncing, flushing, showing, displaySyncing, fileSyncing, recovering); } catch (OperationCanceledException) { }
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            try { await backend.RpcAsync<Heartbeat>("device_heartbeat", new { p_connected = false }, timeout.Token); } catch (Exception) { }
        }
    }

    private void Signal() { lock (_work) if (_work.CurrentCount == 0) _work.Release(); }
    private void SignalFlush() { lock (_flushWork) if (_flushWork.CurrentCount == 0) _flushWork.Release(); }
    private void SignalRecovery() { lock (_recoveryWork) if (_recoveryWork.CurrentCount == 0) _recoveryWork.Release(); }
    private void WakeFiles() { lock (_fileWork) if (_fileWork.CurrentCount == 0) _fileWork.Release(); }
    private void SignalFiles() { Interlocked.Exchange(ref _filesChanged, 1); WakeFiles(); }
    private void SignalDisplay() { lock (_displayWork) if (_displayWork.CurrentCount == 0) _displayWork.Release(); }
    private void Report(Exception e) => Error?.Invoke(e);
    private async Task RecoveryLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await _recoveryWork.WaitAsync(ct);
            try
            {
                var batch = await backend.PendingDeliveriesAsync(ct);
                await queue.ApplyAsync(batch.Broadcasts, ct);
                _recoveredFiles.Enqueue(batch.Files);
                WakeFiles();
                SignalFlush();
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception e) { Report(e); Signal(); SignalFiles(); SignalFlush(); }
        }
    }

    private async Task FileLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await _fileWork.WaitAsync(ct);
            try
            {
                if (_recoveredFiles.TryDequeue(out var batch))
                {
                    await files.ApplyAsync(batch, ct);
                    while (_recoveredFiles.TryDequeue(out batch)) await files.ApplyAsync(batch, ct);
                }
                if (Interlocked.Exchange(ref _filesChanged, 0) != 0) await files.SyncAsync(ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception e) { Report(e); }
        }
    }
    private async Task SyncLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await _work.WaitAsync(ct);
            try { await queue.SyncAsync(ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception e) { Report(e); }
        }
    }

    // Receipts have their own loop, so a new receipt never triggers a broadcast query and a slow upload never delays one.
    private async Task FlushLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await _flushWork.WaitAsync(ct);
            try { await outbox.FlushAsync(backend, ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception e) { Report(e); }
        }
    }

    // Only a display_items, schedules, subjects or lesson_bells change fetches display state; the periodic check rides on the status heartbeat.
    private async Task DisplayLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            await _displayWork.WaitAsync(ct);
            try
            {
                var state = await backend.RpcAsync<DisplayBatch>("display_state", new { }, ct);
                clock.Sync(state.ServerNow);
                _preview = state.Preview;
                await display.UpdateAsync(state.Items, state.Schedule, state.Birthdays, ct, state.Catalog);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception e) { Report(e); }
        }
    }
}
