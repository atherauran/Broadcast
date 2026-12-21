using System.Diagnostics;
using System.Text.Json;

namespace Broadcast.Core;

public static class Json
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower, WriteIndented = true };
}

public sealed record TencentTtsConfig(string SecretId = "", string SecretKey = "", string Region = "ap-guangzhou",
    int ModelType = 1, int SampleRate = 16000, int Speed = 0, int Volume = 0)
{
    public bool IsConfigured => !string.IsNullOrWhiteSpace(SecretId) && !string.IsNullOrWhiteSpace(SecretKey)
        && !string.IsNullOrWhiteSpace(Region);
}
public sealed record ServiceConfig(string SupabaseUrl = "", string SupabaseAnonKey = "", string AdminEmail = "admin@broadcast.local",
    TencentTtsConfig? TencentTts = null)
{
    public TencentTtsConfig Tts => TencentTts ?? new();
    public bool IsConfigured => Uri.TryCreate(SupabaseUrl, UriKind.Absolute, out var uri)
        && (uri.Scheme == "https" || (uri.Scheme == "http" && uri.IsLoopback))
        && !string.IsNullOrWhiteSpace(SupabaseAnonKey) && Tts.IsConfigured;
}
public sealed record AuthUser(string Id, Dictionary<string, JsonElement> AppMetadata);
public sealed record AuthSession(string AccessToken, string RefreshToken, long ExpiresAt, AuthUser User, int ExpiresIn = 3600);
public sealed record DeviceCredential(string Id, string Email, string Password);
public sealed record RegisteredDevice(DeviceCredential Credential, string ClassroomId);
public sealed record Classroom(string Id, string? DeviceId, string? DeviceName, string? LastSeenAt, bool Connected);
public sealed record ClassroomStatus(DateTimeOffset ServerNow, Classroom[] Classrooms);
// Schedule is the class's week, Monday first, as subject ids; null when none is set. Birthdays likewise, null when none are set.
// Catalog names those subjects and gives the grade's lesson times; it is null with the schedule, and from a server that predates it.
public sealed record Heartbeat(bool Active, string? ClassroomId, DateTimeOffset ServerNow, DisplayItem[]? Display = null, string[][]? Schedule = null,
    Birthday[]? Birthdays = null, Catalog? Catalog = null, PreviewPlan? Preview = null);
public sealed record PendingBatch(DateTimeOffset ServerNow, Delivery[] Items);
public sealed record RecoveryBatch(PendingBatch Broadcasts, FileTransferBatch Files);
public sealed record Delivery(Guid DeliveryId, Guid BroadcastId, string Body, DateTimeOffset CreatedAt,
    DateTimeOffset ExpiresAt, string TeacherName = "未知老师", int RepeatCount = 1, bool AutoClose = true,
    string Emotion = "normal", int VoiceType = 101001, string Style = "fullscreen", string BannerPosition = "top");
// One record for every kind: board uses Title/Entries/Theme/Flag, note Text/Color, countdown Label/Fullscreen, or Date for a day count.
public sealed record DisplayContent(string? Title = null, string[]? Entries = null,
    string? Text = null, string? Color = null, string? Label = null, bool Fullscreen = false, string? Date = null, string? Theme = null, bool Flag = false,
    double? FontSize = null, bool Duty = false)
{
    public double NoteFontSize => FontSize is { } size && double.IsFinite(size) ? Math.Clamp(size, 18, 28) : 20;
}
public sealed record DisplayItem(Guid Id, string Kind, DisplayContent Content, DateTimeOffset StartsAt, DateTimeOffset EndsAt, string TeacherName);
public sealed record DisplayBatch(DateTimeOffset ServerNow, DisplayItem[] Items, string[][]? Schedule = null, Birthday[]? Birthdays = null, Catalog? Catalog = null, PreviewPlan? Preview = null);
// A rest subject (lunch) takes no lesson number. Bells are, Monday first, each day's "HH:mm-HH:mm" of lesson 1, 2, 3 and so on.
public sealed record Subject(string Label, bool Rest = false);
public sealed record Catalog(Dictionary<string, Subject> Subjects, string[][] Bells, Dictionary<DateOnly, int>? MakeupDays = null);
// One row of today's timetable; the times are missing when no bell covers it.
public sealed record Lesson(string Name, bool Rest, TimeOnly? Start, TimeOnly? End);
public sealed record DaySchedule(DateOnly Date, Lesson[] Lessons);
// Date is "MM-DD"; a celebration is one birthday greeted today, On being the birthday itself (a weekend day when greeted on Friday).
public sealed record Birthday(string Name, string Date);
public sealed record Celebration(string Name, DateOnly On);
public sealed record Receipt(Guid DeliveryId, string Event, DateTimeOffset At, string? Error = null, string Kind = "broadcast", string? SavedName = null);

public sealed class ServerClock
{
    private DateTimeOffset _server = DateTimeOffset.UtcNow;
    private long _stamp = Stopwatch.GetTimestamp();
    private readonly object _lock = new();
    public DateTimeOffset Now { get { lock (_lock) return _server + Stopwatch.GetElapsedTime(_stamp); } }
    public void Sync(DateTimeOffset server) { lock (_lock) { _server = server; _stamp = Stopwatch.GetTimestamp(); } }
}

public interface IBackend
{
    Task<PendingBatch> PendingAsync(CancellationToken ct);
    Task<bool> ClaimAsync(Guid id, CancellationToken ct);
    Task AcknowledgeAsync(Receipt receipt, CancellationToken ct);
}
public interface IDisplay
{
    Task ShowAsync(Delivery delivery, CancellationToken ct);
    Task ShowCloseButtonAsync();
    Task WaitForCloseAsync(CancellationToken ct);
    Task HideAsync();
}
public interface IBannerDisplay
{
    Task ShowAsync(Delivery delivery, CancellationToken ct);
    Task HideAsync();
}
public interface IStateDisplay
{
    Task ApplyAsync(IReadOnlyList<DisplayItem> visible, DaySchedule? today, IReadOnlyList<Celebration> birthdays);
}
public interface IAudioPlayer
{
    Task PlayAsync(byte[] audio, Action started, CancellationToken ct);
}
public interface ISpeechSynthesizer
{
    Task<byte[]> SynthesizeAsync(string text, int voiceType, CancellationToken ct);
}
