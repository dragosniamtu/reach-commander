using Microsoft.Extensions.Options;
using ReachCommander.Application.SystemMetrics;
using ReachCommander.Infrastructure.SystemMetrics.Linux;
using ReachCommander.Infrastructure.SystemMetrics.Windows;

namespace ReachCommander.Infrastructure.SystemMetrics;

internal sealed class DiskStorageCollector(
    IOptions<HardwareMetricsOptions> options,
    ITrustedPathResolver resolver,
    BoundedTextFileReader reader) : IHardwareMetricsCollector
{
    public string Name => "disk-storage";
    public bool IsSupported => OperatingSystem.IsLinux() || OperatingSystem.IsWindows();

    public async ValueTask<HardwareMetricsContribution> CollectAsync(CancellationToken cancellationToken)
    {
        if (!IsSupported) return HardwareMetricsContribution.Unsupported(Name);
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            var storage = OperatingSystem.IsWindows()
                ? WindowsDiskInventory.Read(cancellationToken)
                // Only mounts in this process's namespace can be used to query filesystem space.
                : await new LinuxDiskInventory(options.Value.LinuxSysRoot, "/proc/self/mountinfo",
                    resolver, reader, Capacity).ReadAsync(cancellationToken);

            return new HardwareMetricsContribution(
                new HardwareCollectorStatus(Name, HardwareCollectorState.Success, null), Storage: storage);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            return new HardwareMetricsContribution(new HardwareCollectorStatus(
                Name, HardwareCollectorState.Unavailable, "disk_inventory_unavailable"), Storage: []);
        }
    }

    internal static (long Total, long Free)? Capacity(string mount)
    {
        try
        {
            var drive = new DriveInfo(mount);
            var total = drive.TotalSize;
            var free = drive.AvailableFreeSpace;
            if (total is > 0 and <= MetricNormalizer.MaximumSafeJsonInteger && free >= 0 && free <= total)
                return (total, free);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            // Other mounts of this device may still be accessible.
        }
        return null;
    }

    internal static StorageMetrics Row(
        string id, string name, string? parent, long size, (long Total, long Free)? capacity)
    {
        var used = capacity?.Total - capacity?.Free;
        return new StorageMetrics(id, MetricNormalizer.Label(name, id), true,
            used, capacity?.Free, capacity?.Total ?? MetricNormalizer.NonNegative(size),
            capacity is { Total: > 0 } fs ? MetricNormalizer.Percent(100d * used / fs.Total) : null,
            parent);
    }
}
