namespace Broadcast.Core;

public sealed record PreviewWindow(DateTimeOffset StartsAt, DateTimeOffset EndsAt);
public sealed record PreviewPlan(string Classroom, DateTimeOffset Since, PreviewWindow[] Windows);

public sealed class PreviewUploader(Func<byte[]> capture, Func<string, byte[], CancellationToken, Task> upload)
{
    private (string Classroom, DateTimeOffset Since) _destination;
    private byte[]? _last;

    public async Task TickAsync(PreviewPlan? plan, DateTimeOffset now, CancellationToken ct)
    {
        if (plan is null || !plan.Windows.Any(w => now >= w.StartsAt && now < w.EndsAt)) return;
        var destination = (plan.Classroom, plan.Since);
        var jpeg = capture();
        if (_destination == destination && jpeg.AsSpan().SequenceEqual(_last)) return;
        await upload(plan.Classroom, jpeg, ct);
        _destination = destination;
        _last = jpeg;
    }
}
