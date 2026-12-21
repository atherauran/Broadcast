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
    private FileTransferBatch? _recoveredFiles;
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
        var syncing = RunWorkAsync(_work, queue.SyncAsync, life.Token);
        var flushing = RunWorkAsync(_flushWork, token => outbox.FlushAsync(backend, token), life.Token);
        var showing = display.RunAsync(life.Token);
        var displaySyncing = RunWorkAsync(_displayWork, RefreshDisplayAsync, life.Token);
        files.Error += Report;
        var fileSyncing = RunWorkAsync(_fileWork, ApplyFilesAsync, life.Token);
        var recovering = RunWorkAsync(_recoveryWork, RecoverAsync, life.Token);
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

    private static void Signal(SemaphoreSlim work) { lock (work) if (work.CurrentCount == 0) work.Release(); }
    private void Signal() => Signal(_work);
    private void SignalFlush() => Signal(_flushWork);
    private void SignalRecovery() => Signal(_recoveryWork);
    private void SignalFiles() { Interlocked.Exchange(ref _filesChanged, 1); Signal(_fileWork); }
    private void SignalDisplay() => Signal(_displayWork);
    private void Report(Exception e) => Error?.Invoke(e);

    private async Task RunWorkAsync(SemaphoreSlim work, Func<CancellationToken, Task> action, CancellationToken ct)
    {
        while (true)
        {
            await work.WaitAsync(ct);
            try { await action(ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { return; }
            catch (Exception e) { Report(e); }
        }
    }

    private async Task RecoverAsync(CancellationToken ct)
    {
        try
        {
            var batch = await backend.PendingDeliveriesAsync(ct);
            await queue.ApplyAsync(batch.Broadcasts, ct);
            Interlocked.Exchange(ref _recoveredFiles, batch.Files);
            Signal(_fileWork);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            // Deployed servers may still expose only the individual RPCs.
            Signal();
            SignalFiles();
            throw;
        }
        finally { SignalFlush(); }
    }

    private async Task ApplyFilesAsync(CancellationToken ct)
    {
        // Snapshots are complete. Only keep the newest one while a download is in flight.
        var batch = Interlocked.Exchange(ref _recoveredFiles, null);
        if (Interlocked.Exchange(ref _filesChanged, 0) != 0) await files.SyncAsync(ct);
        else if (batch is not null) await files.ApplyAsync(batch, ct);
    }

    private async Task RefreshDisplayAsync(CancellationToken ct)
    {
        var state = await backend.RpcAsync<DisplayBatch>("display_state", new { }, ct);
        clock.Sync(state.ServerNow);
        _preview = state.Preview;
        await display.UpdateAsync(state.Items, state.Schedule, state.Birthdays, ct, state.Catalog);
    }
}
