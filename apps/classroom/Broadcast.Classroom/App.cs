using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Platform;
using Avalonia.Styling;
using Avalonia.Themes.Fluent;
using Avalonia.Threading;
using Broadcast.Core;
using System.IO.Pipes;

namespace Broadcast.Classroom;

public sealed class App : Application
{
    private IClassicDesktopStyleApplicationLifetime _desktop = null!;
    private ServiceConfig _config = new();
    private BackendClient? _backend;
    private TencentSpeechSynthesizer? _speech;
    private SetupWindow? _settings;
    private TrayIcon? _tray;
    private CancellationTokenSource? _receiverLife;
    private Task? _receiverTask;
    private readonly CancellationTokenSource _appLife = new();
    private readonly SemaphoreSlim _transition = new(1, 1);
    public override void Initialize() { Styles.Add(new FluentTheme()); RequestedThemeVariant = ThemeVariant.Light; }
    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop)
        {
            _desktop = desktop; desktop.ShutdownMode = ShutdownMode.OnExplicitShutdown;
            try { _config = LocalState.Config(); } catch (Exception e) { LocalState.Log(e); }
            var menu = new NativeMenu();
            var setup = new NativeMenuItem("教室设置"); setup.Click += (_, _) => ShowSettings();
            var exit = new NativeMenuItem("退出广播"); exit.Click += (_, _) => ShowSettings(true);
            menu.Add(setup); menu.Add(new NativeMenuItemSeparator()); menu.Add(exit);
            _tray = new TrayIcon { ToolTipText = "校园广播 · 尚未绑定", Menu = menu,
                Icon = new WindowIcon(AssetLoader.Open(new Uri("avares://Broadcast.Classroom/Assets/icon.png"))) };
            _tray.Clicked += (_, _) => ShowSettings(); TrayIcon.SetIcons(this, [_tray]);
            desktop.Exit += (_, _) => { _appLife.Cancel(); _receiverLife?.Cancel(); GoOffline(); _tray.Dispose(); };
            _ = ListenForSecondInstance();
            Dispatcher.UIThread.Post(async () =>
            {
                try
                {
                    var device = LocalState.LoadDevice();
                    if (device is not null && _config.IsConfigured) { LocalState.EnableAutoStart(); await StartAsync(device); }
                    else ShowSettings();
                }
                catch (Exception e) { LocalState.Log(e); ShowSettings(notice: "设备登录信息无法读取，请重新绑定。"); }
            });
        }
        base.OnFrameworkInitializationCompleted();
    }

    private void ShowSettings(bool exitOnly = false, string? notice = null)
    {
        if (_settings is not null) { _settings.Activate(); return; }
        _settings = new SetupWindow(_config, _backend?.Device, exitOnly, notice);
        _settings.Closed += (_, _) => { _settings = null; if (!_config.IsConfigured && _backend is null) _desktop.Shutdown(); };
        _settings.Bound += result => Dispatcher.UIThread.Post(async () => await TransitionAsync(() => StartAsync(result.Credential)));
        _settings.ExitAuthorized += () => Dispatcher.UIThread.Post(async () => await TransitionAsync(async () => { await StopAsync(); _desktop.Shutdown(); }));
        _settings.Show(); _settings.Activate();
    }

    private async Task TransitionAsync(Func<Task> action)
    {
        await _transition.WaitAsync();
        try { await action(); }
        catch (Exception e) { LocalState.Log(e); ShowSettings(notice: e.Message); }
        finally { _transition.Release(); }
    }

    private async Task StartAsync(DeviceCredential device)
    {
        await StopAsync();
        var backend = _backend = new BackendClient(_config, device: device);
        var clock = new ServerClock();
        _speech = new TencentSpeechSynthesizer(_config.Tts, clock);
        var outbox = new ReceiptOutbox(Path.Combine(LocalState.Folder, "receipts-" + device.Id + ".json"));
        var audio = new AudioPlayer();
        var alerts = new BroadcastDisplay();
        var banners = new BannerLane(backend, new BannerDisplay(alerts), outbox, clock);
        banners.Error += LocalState.Log;
        var queue = new DeliveryQueue(backend, alerts, _speech, audio, outbox, clock, banners);
        var screen = new StateDisplay(clock, alerts, audio);
        screen.Error += LocalState.Log;
        var display = new DisplayState(screen, clock);
        display.Error += LocalState.Log;
        var files = new FileTransferReceiver(backend, outbox, clock, Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            Path.Combine(LocalState.Folder, "files-" + device.Id));
        _receiverLife = CancellationTokenSource.CreateLinkedTokenSource(_appLife.Token);
        var receiver = new ReceiverService(backend, queue, outbox, clock, display, files, ScreenCapture.Jpeg);
        receiver.StatusChanged += state => Dispatcher.UIThread.Post(() =>
        {
            if (_tray is not null) _tray.ToolTipText = "校园广播 · " + state;
        });
        receiver.Error += LocalState.Log;
        receiver.BindingRevoked += () => Dispatcher.UIThread.Post(async () => await TransitionAsync(async () =>
        {
            if (_backend != backend) return;
            await StopAsync();
            LocalState.ForgetDevice();
            ShowSettings(notice: "设备已解绑或登录失效，请重新绑定。");
        }));
        var token = _receiverLife.Token;
        _receiverTask = Task.Run(() => receiver.RunAsync(token));
    }

    private async Task StopAsync()
    {
        if (_receiverLife is not null) await _receiverLife.CancelAsync();
        if (_receiverTask is not null)
        {
            try { await _receiverTask; } catch (OperationCanceledException) { } catch (Exception e) { LocalState.Log(e); }
        }
        _receiverLife?.Dispose(); _receiverLife = null; _receiverTask = null;
        _speech?.Dispose(); _speech = null;
        _backend?.Dispose(); _backend = null;
        if (_tray is not null) _tray.ToolTipText = "校园广播 · 尚未绑定";
    }

    // Exiting without going through StopAsync (Windows shutdown or logoff) must still tell the server this PC is leaving.
    private void GoOffline()
    {
        if (_backend is not { } backend) return;
        try { Task.Run(() => backend.RpcAsync<Heartbeat>("device_heartbeat", new { p_connected = false }, new CancellationTokenSource(TimeSpan.FromSeconds(2)).Token)).Wait(TimeSpan.FromSeconds(3)); }
        catch (Exception) { }
    }

    private async Task ListenForSecondInstance()
    {
        while (!_appLife.IsCancellationRequested)
        {
            try
            {
                using var pipe = new NamedPipeServerStream(Program.InstanceName, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(_appLife.Token);
                var buffer = new byte[1]; await pipe.ReadExactlyAsync(buffer, _appLife.Token);
                Dispatcher.UIThread.Post(() => ShowSettings());
            }
            catch (OperationCanceledException) { return; }
            catch (Exception e) { LocalState.Log(e); return; }
        }
    }
}
