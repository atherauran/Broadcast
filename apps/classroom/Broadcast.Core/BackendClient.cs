using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Broadcast.Core;

public sealed class BackendException(string message, HttpStatusCode status) : Exception(message)
{
    public HttpStatusCode Status { get; } = status;
}
public sealed class SessionExpiredException() : Exception("设备登录已失效，请重新绑定");

// Device sessions stay in memory: a restored disk would otherwise replay an already rotated refresh token.
public sealed class BackendClient(ServiceConfig config, AuthSession? session = null, DeviceCredential? device = null) : IBackend, IFileTransferBackend, IDisposable
{
    // A broadcast is valid for only 30 seconds, so a stalled request gives up after 8; registering a device runs several steps and gets longer.
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(8), RegisterTimeout = TimeSpan.FromSeconds(30);
    private readonly HttpClient _http = new() { Timeout = Timeout.InfiniteTimeSpan };
    private readonly SemaphoreSlim _refresh = new(1, 1);
    public ServiceConfig Config { get; } = config;
    public AuthSession? Session { get; private set; } = session;
    public DeviceCredential? Device { get; } = device;

    public async Task LoginAdminAsync(string password, CancellationToken ct = default)
    {
        var result = await RequestAsync<AuthSession>("auth/v1/token?grant_type=password", new { email = Config.AdminEmail, password }, null, ct);
        if (!result.User.AppMetadata.TryGetValue("role", out var role) || role.GetString() != "admin")
            throw new InvalidOperationException("此账号没有管理员权限");
        Session = Normalize(result);
    }

    private static AuthSession Normalize(AuthSession value) => value.ExpiresAt > 0 ? value : value with
    { ExpiresAt = DateTimeOffset.UtcNow.ToUnixTimeSeconds() + value.ExpiresIn };

    public async Task<string> AccessTokenAsync(CancellationToken ct)
    {
        await _refresh.WaitAsync(ct);
        try
        {
            if (Session is null) Session = await SignInDeviceAsync(ct);
            else if (Session.ExpiresAt < DateTimeOffset.UtcNow.ToUnixTimeSeconds() + 120)
            {
                try
                {
                    Session = Normalize(await RequestAsync<AuthSession>("auth/v1/token?grant_type=refresh_token",
                        new { refresh_token = Session.RefreshToken }, null, ct));
                }
                catch (BackendException e) when (e.Status is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized)
                { Session = await SignInDeviceAsync(ct); }
            }
            return Session.AccessToken;
        }
        finally { _refresh.Release(); }
    }

    private async Task<AuthSession> SignInDeviceAsync(CancellationToken ct)
    {
        if (Device is null) throw new SessionExpiredException();
        try
        {
            return Normalize(await RequestAsync<AuthSession>("auth/v1/token?grant_type=password",
                new { email = Device.Email, password = Device.Password }, null, ct));
        }
        catch (BackendException e) when (e.Status is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized)
        { throw new SessionExpiredException(); }
    }

    public async Task<T> RpcAsync<T>(string name, object input, CancellationToken ct = default) =>
        await RequestAsync<T>("rest/v1/rpc/" + name, input, await AccessTokenAsync(ct), ct);
    // For functions that return void: the server answers with an empty body, which is not JSON.
    public async Task RpcAsync(string name, object input, CancellationToken ct = default) =>
        await SendAsync("rest/v1/rpc/" + name, input, await AccessTokenAsync(ct), ct);
    public async Task<T> ApiAsync<T>(object input, CancellationToken ct = default) =>
        await RequestAsync<T>("functions/v1/broadcast-api", input, await AccessTokenAsync(ct), ct, RegisterTimeout);
    public Task<RecoveryBatch> PendingDeliveriesAsync(CancellationToken ct) => RpcAsync<RecoveryBatch>("pending_deliveries", new { }, ct);
    public Task<PendingBatch> PendingAsync(CancellationToken ct) => RpcAsync<PendingBatch>("pending_broadcasts", new { }, ct);
    public Task<bool> ClaimAsync(Guid id, CancellationToken ct) => RpcAsync<bool>("start_delivery", new { p_delivery = id }, ct);
    public Task AcknowledgeAsync(Receipt receipt, CancellationToken ct) => receipt.Kind == "file"
        ? RpcAsync("ack_file_delivery", new { p_delivery = receipt.DeliveryId, p_event = receipt.Event, p_at = receipt.At, p_error = receipt.Error, p_saved_name = receipt.SavedName }, ct)
        : RpcAsync("ack_delivery", new { p_delivery = receipt.DeliveryId, p_event = receipt.Event, p_at = receipt.At, p_error = receipt.Error }, ct);
    public Task<FileTransferBatch> PendingFilesAsync(CancellationToken ct) => RpcAsync<FileTransferBatch>("pending_file_transfers", new { }, ct);
    public async Task UploadPreviewAsync(string classroom, byte[] jpeg, CancellationToken ct)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(RequestTimeout);
        var path = "/storage/v1/object/screen-previews/" + Uri.EscapeDataString(classroom) + ".jpg";
        using var request = new HttpRequestMessage(HttpMethod.Post, Config.SupabaseUrl.TrimEnd('/') + path);
        request.Headers.Add("apikey", Config.SupabaseAnonKey);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessTokenAsync(limit.Token));
        request.Headers.Add("x-upsert", "true");
        request.Headers.CacheControl = new CacheControlHeaderValue { MaxAge = TimeSpan.Zero };
        request.Content = new ByteArrayContent(jpeg);
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        using var response = await _http.SendAsync(request, limit.Token);
        response.EnsureSuccessStatusCode();
    }

    public async Task DownloadFileAsync(FileTransfer file, string destination, CancellationToken ct)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromMinutes(5));
        using var request = new HttpRequestMessage(HttpMethod.Get, Config.SupabaseUrl.TrimEnd('/') + "/storage/v1/object/authenticated/classroom-files/" + file.ObjectPath);
        request.Headers.Add("apikey", Config.SupabaseAnonKey);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessTokenAsync(limit.Token));
        using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, limit.Token);
        response.EnsureSuccessStatusCode();
        if (response.Content.Headers.ContentLength is { } size && size != file.SizeBytes) throw new IOException("文件大小与发送记录不符");
        await using var input = await response.Content.ReadAsStreamAsync(limit.Token);
        await using var output = new FileStream(destination, FileMode.Create, FileAccess.Write, FileShare.None, 81920, true);
        var buffer = new byte[81920];
        long total = 0;
        int count;
        while ((count = await input.ReadAsync(buffer, limit.Token)) > 0)
        {
            total += count;
            if (total > file.SizeBytes) throw new IOException("文件大小超出发送记录");
            await output.WriteAsync(buffer.AsMemory(0, count), limit.Token);
        }
        if (total != file.SizeBytes) throw new IOException("文件下载不完整");
    }

    private async Task<T> RequestAsync<T>(string path, object input, string? token, CancellationToken ct, TimeSpan? timeout = null) =>
        JsonSerializer.Deserialize<T>(await SendAsync(path, input, token, ct, timeout), Json.Options)!;

    private async Task<string> SendAsync(string path, object input, string? token, CancellationToken ct, TimeSpan? timeout = null)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(timeout ?? RequestTimeout); ct = limit.Token;
        using var request = new HttpRequestMessage(HttpMethod.Post, Config.SupabaseUrl.TrimEnd('/') + "/" + path);
        request.Headers.Add("apikey", Config.SupabaseAnonKey);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Content = new StringContent(JsonSerializer.Serialize(input, Json.Options), Encoding.UTF8, "application/json");
        using var response = await _http.SendAsync(request, ct);
        var text = await response.Content.ReadAsStringAsync(ct);
        if (response.IsSuccessStatusCode) return text;
        var detail = "连接服务失败，请稍后重试";
        try
        {
            using var error = JsonDocument.Parse(text);
            foreach (var field in new[] { "error_description", "msg", "message", "error" })
                if (error.RootElement.TryGetProperty(field, out var value) && value.ValueKind == JsonValueKind.String)
                { detail = value.GetString()!; break; }
        }
        catch (JsonException) { }
        if (detail == "Invalid login credentials") detail = "管理员密码错误";
        throw new BackendException(detail, response.StatusCode);
    }

    public void Dispose() { _http.Dispose(); _refresh.Dispose(); }
}
