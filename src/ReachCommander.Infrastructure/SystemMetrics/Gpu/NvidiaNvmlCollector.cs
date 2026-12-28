using System.Text.Json;
using Microsoft.Extensions.Options;
using ReachCommander.Application.SystemMetrics;
using ReachCommander.Infrastructure.SystemMetrics.Linux;

namespace ReachCommander.Infrastructure.SystemMetrics.Gpu;

internal sealed class NvidiaNvmlCollector(
    IOptions<HardwareMetricsOptions> options,
    INvidiaNvmlApi nvmlApi,
    IHostPlatform platform) : IHardwareMetricsCollector
{
    public string Name => "nvidia-nvml";
    public bool IsSupported => platform.IsLinux && options.Value.GpusEnabled;

    public ValueTask<HardwareMetricsContribution> CollectAsync(CancellationToken cancellationToken) =>
        CollectAsync(cancellationToken, "/run/reachcommander-updater/nvidia.json",
            DateTimeOffset.UtcNow.ToUnixTimeSeconds());

    internal async ValueTask<HardwareMetricsContribution> CollectAsync(
        CancellationToken cancellationToken, string snapshotPath, long now)
    {
        if (!IsSupported)
        {
            return HardwareMetricsContribution.Unsupported(Name);
        }

        cancellationToken.ThrowIfCancellationRequested();
        IReadOnlyList<NvidiaDeviceSample>? samples = null;
        var failed = false;
        try
        {
            samples = nvmlApi.TryReadDevices();
        }
        catch (Exception exception) when (exception is not OperationCanceledException and not OutOfMemoryException)
        {
            failed = true;
        }

        if (samples is null || !samples.Any(HasReadings))
        {
            samples = await ReadHostSampleAsync(snapshotPath, now, cancellationToken) ?? samples;
        }
        if (samples is null || samples.Count == 0)
        {
            // Explicitly clear any previous sample, even if DRM is also unavailable.
            return failed
                ? new HardwareMetricsContribution(new HardwareCollectorStatus(
                    Name, HardwareCollectorState.Unavailable, "nvidia_metrics_unavailable"), Gpus: [])
                : HardwareMetricsContribution.Unsupported(Name) with { Gpus = [] };
        }

        var gpus = samples.Take(MetricNormalizer.MaximumGpuCount).Select(MapGpu).ToArray();
        return new HardwareMetricsContribution(
            new HardwareCollectorStatus(Name, HardwareCollectorState.Success, null),
            Gpus: Array.AsReadOnly(gpus));
    }

    private sealed record HostSample(long SampledAt, NvidiaDeviceSample[]? Gpus);

    private static bool HasReadings(NvidiaDeviceSample sample) =>
        sample.UtilizationPercent.HasValue || sample.MemoryUsedBytes.HasValue ||
        sample.MemoryTotalBytes.HasValue || sample.TemperatureCelsius.HasValue;

    private static async ValueTask<NvidiaDeviceSample[]?> ReadHostSampleAsync(
        string path, long now, CancellationToken token)
    {
        try
        {
            var file = new FileInfo(path);
            if (!file.Exists || file.Length is <= 0 or > 16384 || file.LinkTarget is not null) return null;
            var json = await new BoundedTextFileReader().ReadRequiredAsync(path, token, 16384);
            var sample = JsonSerializer.Deserialize<HostSample>(json, JsonSerializerOptions.Web);
            if (sample?.Gpus is not { Length: > 0 and <= MetricNormalizer.MaximumGpuCount } gpus ||
                sample.SampledAt < now - 15 || sample.SampledAt > now ||
                gpus.Any(g => g is null || string.IsNullOrWhiteSpace(g.Name) ||
                    g.Name.Length > MetricNormalizer.MaximumLabelLength ||
                    g.Name.Any(c => c is '/' or '\\' || char.IsControl(c)) ||
                    g.UtilizationPercent is < 0 or > 100))
            {
                return null;
            }
            return gpus;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidDataException)
        {
            return null;
        }
    }

    private static GpuMetrics MapGpu(NvidiaDeviceSample sample, int index)
    {
        var used = MetricNormalizer.NonNegative(sample.MemoryUsedBytes);
        var total = MetricNormalizer.NonNegative(sample.MemoryTotalBytes);
        if (used is not null && total is not null && used > total)
        {
            used = null;
        }

        return new GpuMetrics(
            $"gpu-nvidia-{index + 1:D3}",
            "NVIDIA",
            MetricNormalizer.Label(sample.Name, $"NVIDIA GPU {index + 1}"),
            MetricNormalizer.Percent(sample.UtilizationPercent),
            used,
            total,
            MetricNormalizer.Celsius(sample.TemperatureCelsius),
            null,
            null,
            false,
            false);
    }
}
