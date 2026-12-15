namespace ReachCommander.Infrastructure.SubtitleGeneration;

internal sealed record SubtitleVideo(
    string SourceId, string LogicalPath, string PhysicalPath, string DirectoryLogicalPath,
    long Length, long LastWriteTimeUtcTicks);

internal sealed record SubtitleEngineResult(string EnglishSrt, string? RomanianSrt);
internal sealed record SubtitleEngineProgress(string Stage, int Percent);

internal interface ISubtitleEngine
{
    Task<SubtitleEngineResult> GenerateAsync(SubtitleVideo video, bool romanian, string transcriptionModel,
        Func<SubtitleEngineProgress, Task> progress, CancellationToken cancellationToken);
    Task CancelAbandonedAsync(CancellationToken cancellationToken);
}

internal sealed record SubtitleOutputSettings(bool English, bool Romanian, string TranscriptionModel = "small");

internal interface ISubtitleInstaller
{
    Task<bool> IsAlreadyGeneratedAsync(SubtitleVideo video, SubtitleOutputSettings settings,
        CancellationToken cancellationToken);
    Task InstallAsync(SubtitleVideo video, SubtitleOutputSettings settings, SubtitleEngineResult result,
        CancellationToken cancellationToken);
    Task RecoverAsync(CancellationToken cancellationToken);
}
