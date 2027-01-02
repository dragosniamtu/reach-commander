using Microsoft.Extensions.Options;
using ReachCommander.Application.Diagnostics;
using ReachCommander.Application.MediaPreviews;
using ReachCommander.Infrastructure.MediaPreviews;

namespace ReachCommander.UnitTests.MediaPreviews;

public sealed class SubtitleRepairServiceTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Shutdown_cancels_alignment_and_allows_stop_after_disposal(bool disposeBeforeStop)
    {
        using var fixture = new SubtitleSaveTests.Fixture();
        var session = await fixture.OpenAsync();
        var engine = new SyncEngine(block: true);
        using var service = new SubtitleRepairService(fixture.Sessions, fixture.PathSecurity, engine,
            Options.Create(new MediaPreviewOptions()), new());
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        await service.StartAsync(default(CancellationToken));
        await service.StartAsync(session.SessionId, timeout.Token);
        await engine.Started.Task.WaitAsync(timeout.Token);

        if (disposeBeforeStop) service.Dispose();
        await service.StopAsync(timeout.Token);
        service.Dispose();
        await service.StopAsync(timeout.Token);

        Assert.True(engine.Cancelled.Task.IsCompletedSuccessfully);
        Assert.False(service.HasActiveOperations);
        Assert.Equal(fixture.OriginalBytes, File.ReadAllBytes(fixture.SubtitlePath));
    }

    [Fact]
    public async Task Automatic_repair_only_proposes_timing_and_never_changes_original()
    {
        using var fixture = new SubtitleSaveTests.Fixture();
        var session = await fixture.OpenAsync();
        using var service = new SubtitleRepairService(fixture.Sessions, fixture.PathSecurity, new SyncEngine(),
            Options.Create(new MediaPreviewOptions()), new());
        await service.StartAsync(default(CancellationToken));
        await service.StartAsync(session.SessionId, default);
        var status = await WaitAsync(service, session.SessionId);
        Assert.Equal("completed", status.State);
        Assert.Equal(700, status.OffsetMilliseconds);
        Assert.Equal(1.04, status.TimeScale);
        Assert.Equal(fixture.OriginalBytes, File.ReadAllBytes(fixture.SubtitlePath));
        Assert.False(File.Exists(fixture.BackupPath));
        await service.StopAsync(default);
    }

    [Fact]
    public async Task Completed_estimate_is_invalidated_by_switch_reselection_and_save()
    {
        using var fixture = new SubtitleSaveTests.Fixture();
        var session = await fixture.OpenAsync();
        using var service = new SubtitleRepairService(fixture.Sessions, fixture.PathSecurity, new SyncEngine(),
            Options.Create(new MediaPreviewOptions()), new());
        await service.StartAsync(default(CancellationToken));
        File.Copy(fixture.SubtitlePath, Path.Combine(fixture.MoviesPath, "alternate.srt"));

        await service.StartAsync(session.SessionId, default);
        Assert.Equal("completed", (await WaitAsync(service, session.SessionId)).State);
        await fixture.Service.SelectSubtitleAsync(session.SessionId, "/Movies/alternate.srt", default);
        await AssertIdleAsync();

        await service.StartAsync(session.SessionId, default);
        Assert.Equal("completed", (await WaitAsync(service, session.SessionId)).State);
        await fixture.Service.SelectSubtitleAsync(session.SessionId, "/Movies/alternate.srt", default);
        await AssertIdleAsync();

        await service.StartAsync(session.SessionId, default);
        Assert.Equal("completed", (await WaitAsync(service, session.SessionId)).State);
        var plan = await fixture.Service.PlanSubtitleSaveAsync(session.SessionId, 1000, default);
        await fixture.Service.ExecuteSubtitleSaveAsync(plan.PlanId, default);
        await AssertIdleAsync();
        await service.StopAsync(default);

        async Task AssertIdleAsync()
        {
            var status = await service.GetAsync(session.SessionId, default);
            Assert.Equal("idle", status.State);
            Assert.Null(status.OffsetMilliseconds);
            Assert.Null(status.TimeScale);
            Assert.Equal("idle", (await service.CancelAsync(session.SessionId, default)).State);
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Changing_subtitle_input_cancels_running_alignment(bool save)
    {
        using var fixture = new SubtitleSaveTests.Fixture();
        var session = await fixture.OpenAsync();
        var engine = new SyncEngine(block: true);
        using var service = new SubtitleRepairService(fixture.Sessions, fixture.PathSecurity, engine,
            Options.Create(new MediaPreviewOptions()), new());
        await service.StartAsync(default(CancellationToken));
        await service.StartAsync(session.SessionId, default);
        await engine.Started.Task.WaitAsync(TimeSpan.FromSeconds(3));
        if (save)
        {
            var plan = await fixture.Service.PlanSubtitleSaveAsync(session.SessionId, 1000, default);
            await fixture.Service.ExecuteSubtitleSaveAsync(plan.PlanId, default);
        }
        else
        {
            File.Copy(fixture.SubtitlePath, Path.Combine(fixture.MoviesPath, "alternate.srt"));
            await fixture.Service.SelectSubtitleAsync(session.SessionId, "/Movies/alternate.srt", default);
        }

        await engine.Cancelled.Task.WaitAsync(TimeSpan.FromSeconds(3));
        var status = await service.GetAsync(session.SessionId, default);
        Assert.Equal("idle", status.State);
        Assert.Null(status.OffsetMilliseconds);
        Assert.Null(status.TimeScale);
        await service.StopAsync(default);
    }

    [Fact]
    public async Task Closing_preview_cancels_alignment()
    {
        using var fixture = new SubtitleSaveTests.Fixture();
        var session = await fixture.OpenAsync();
        var engine = new SyncEngine(block: true);
        using var service = new SubtitleRepairService(fixture.Sessions, fixture.PathSecurity, engine,
            Options.Create(new MediaPreviewOptions()), new());
        await service.StartAsync(default(CancellationToken));
        await service.StartAsync(session.SessionId, default);
        await engine.Started.Task.WaitAsync(TimeSpan.FromSeconds(3));
        await fixture.Service.CloseAsync(session.SessionId, default);
        await engine.Cancelled.Task.WaitAsync(TimeSpan.FromSeconds(3));
        Assert.Equal(fixture.OriginalBytes, File.ReadAllBytes(fixture.SubtitlePath));
        await service.StopAsync(default);
    }

    private static async Task<SubtitleRepairStatus> WaitAsync(SubtitleRepairService service, Guid session)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        while (true)
        {
            var status = await service.GetAsync(session, timeout.Token);
            if (status.State is not ("queued" or "running" or "cancelling")) return status;
            await Task.Delay(10, timeout.Token);
        }
    }

    [Fact]
    public void Log_snapshots_retain_only_the_newest_200_events_in_reverse_order()
    {
        var log = new RecentApplicationLog();
        for (var i = 0; i < 205; i++) log.Info("System", "test", $"Event {i}");
        var result = log.Snapshot();
        Assert.Equal(200, result.Length);
        Assert.Equal("Event 204", result[0].Message);
        Assert.Equal("Event 5", result[^1].Message);
    }

    [Theory]
    [InlineData("subtitle_no_audio", "subtitle_no_audio")]
    [InlineData("private-worker-detail", "subtitle_repair_failed")]
    public async Task Records_one_safe_background_failure_even_when_status_is_read_repeatedly(string code, string expected)
    {
        using var fixture = new SubtitleSaveTests.Fixture();
        var session = await fixture.OpenAsync();
        var log = new RecentApplicationLog();
        using var service = new SubtitleRepairService(fixture.Sessions, fixture.PathSecurity,
            new SyncEngine(failure: code), Options.Create(new MediaPreviewOptions()), log);
        await service.StartAsync(default(CancellationToken));
        await service.StartAsync(session.SessionId, default);
        Assert.Equal("failed", (await WaitAsync(service, session.SessionId)).State);
        _ = await service.GetAsync(session.SessionId, default);
        var entry = Assert.Single(log.Snapshot(), e => e.Level == "error");
        Assert.Equal(expected, entry.Code);
        Assert.DoesNotContain("private", entry.ToString());
        await service.StopAsync(default);
    }

    private sealed class SyncEngine(bool block = false, string? failure = null) : ISubtitleSyncEngine
    {
        public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Cancelled { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public Task<SubtitleRepairCapabilities> GetCapabilitiesAsync(CancellationToken token) => Task.FromResult(new SubtitleRepairCapabilities(true, true));
        public Task RecoverAsync(CancellationToken token) => Task.CompletedTask;
        public async Task<SubtitleSyncResult> SynchronizeAsync(string videoPath, string subtitleSrt, Func<SubtitleRepairStatus, Task> progress, CancellationToken token)
        {
            Assert.DoesNotContain("Hello", subtitleSrt);
            Assert.Contains("00:00:01,000", subtitleSrt);
            Started.TrySetResult();
            if (failure is not null) throw new MediaPreviewException(failure, "private description");
            if (block)
            {
                try { await Task.Delay(Timeout.Infinite, token); }
                catch (OperationCanceledException) { Cancelled.TrySetResult(); throw; }
            }
            return new(700, 1.04);
        }
    }
}
