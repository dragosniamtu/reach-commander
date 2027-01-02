namespace ReachCommander.Application.Diagnostics;

public sealed record ApplicationLogEntry(
    DateTimeOffset Timestamp, string Level, string Area, string Code, string Message);

// Separate from console output, which may contain secrets, paths and exception details.
public sealed class RecentApplicationLog
{
    private const int Capacity = 200;
    private readonly Queue<ApplicationLogEntry> _entries = new(Capacity);

    public ApplicationLogEntry[] Snapshot()
    {
        lock (_entries) return _entries.Reverse().ToArray();
    }

    public void Info(string area, string code, string message) => Add("info", area, code, message);

    public void Failure(string area, string? mediaCode = null, int? httpStatus = null)
    {
        // Even a worker-supplied error code must be recognized before it can leave the server.
        var reason = mediaCode switch
        {
            "subtitle_no_audio" => "No usable audio was found.",
            "subtitle_repair_disabled" => "Subtitle repair is disabled.",
            "subtitle_repair_unavailable" => "The subtitle repair worker is unavailable.",
            "subtitle_repair_limit" => "The media exceeds the timing repair limits.",
            "subtitle_repair_busy" => "Another repair is already running.",
            "subtitle_encoding_review_required" => "The subtitle encoding needs confirmation.",
            "subtitle_encoding_unsupported" => "The subtitle encoding is unsupported.",
            "subtitle_invalid" => "The subtitle format is invalid.",
            "subtitle_missing" => "No subtitle was selected.",
            "subtitle_offset_invalid" => "The timing adjustment is outside the allowed range.",
            "subtitle_save_failed" => "The subtitle could not be saved.",
            "subtitle_recovery_required" => "The original subtitle needs manual recovery.",
            "subtitle_save_plan_stale" => "The subtitle changed after review.",
            "subtitle_save_plan_expired" => "The save review expired.",
            "preview_session_expired" => "The video preview expired.",
            "preview_session_stale" => "The video changed during preview.",
            "preview_not_ready" => "The video preview is still being prepared.",
            "media_transcode_failed" => "Video conversion failed.",
            "media_probe_failed" => "The video could not be inspected.",
            _ => null,
        };
        var code = reason is not null ? mediaCode! : httpStatus is null ? "subtitle_repair_failed" : "request_failed";
        var message = reason ?? (httpStatus is null ? "Automatic timing repair failed." : "Request failed.");
        if (httpStatus is not null) message += $" (HTTP {httpStatus})";
        Add(httpStatus is < 500 ? "warning" : "error", area, code, message);
    }

    private void Add(string level, string area, string code, string message)
    {
        lock (_entries)
        {
            if (_entries.Count == Capacity) _entries.Dequeue();
            _entries.Enqueue(new(DateTimeOffset.UtcNow, level, area, code, message));
        }
    }
}
