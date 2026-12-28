using System.Management;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using ReachCommander.Application.SystemMetrics;

namespace ReachCommander.Infrastructure.SystemMetrics.Windows;

[SupportedOSPlatform("windows")]
internal static class WindowsDiskInventory
{
    private const string Scope = @"root\Microsoft\Windows\Storage";

    internal static IReadOnlyList<StorageMetrics> Read(CancellationToken token)
    {
        try
        {
            var disks = Query("SELECT Number, FriendlyName, Size FROM MSFT_Disk",
                row => (Number: (uint)row["Number"], Model: row["FriendlyName"] as string,
                    Size: (ulong)row["Size"]), token);
            var partitions = Query("SELECT DiskNumber, PartitionNumber, DriveLetter, Size FROM MSFT_Partition",
                row => (Disk: (uint)row["DiskNumber"], Number: (uint)row["PartitionNumber"],
                    Letter: Convert.ToChar(row["DriveLetter"]), Size: (ulong)row["Size"]), token);

            var rows = new List<StorageMetrics>();
            foreach (var disk in disks.OrderBy(d => d.Number))
            {
                if (rows.Count >= MetricNormalizer.MaximumSensorsPerFamily) break;
                if (disk.Size is 0 or > (ulong)MetricNormalizer.MaximumSafeJsonInteger) continue;
                var id = $"disk-{disk.Number}";
                var name = $"Disk {disk.Number}";
                rows.Add(DiskStorageCollector.Row(id,
                    string.IsNullOrWhiteSpace(disk.Model) ? name : $"{name} · {disk.Model}", null, (long)disk.Size, null));
                foreach (var part in partitions.Where(p => p.Disk == disk.Number).OrderBy(p => p.Number))
                {
                    token.ThrowIfCancellationRequested();
                    if (rows.Count >= MetricNormalizer.MaximumSensorsPerFamily) break;
                    if (part.Size is 0 or > (ulong)MetricNormalizer.MaximumSafeJsonInteger) continue;
                    var letter = char.IsAsciiLetter(part.Letter) ? $"{part.Letter}:" : null;
                    rows.Add(DiskStorageCollector.Row($"{id}-{part.Number}", letter ?? $"Partition {part.Number}",
                        id, (long)part.Size, letter is null ? null : DiskStorageCollector.Capacity(letter + "\\")));
                }
            }
            if (rows.Count > 0) return rows.AsReadOnly();
        }
        catch (Exception ex) when (ex is ManagementException or COMException or UnauthorizedAccessException
            or InvalidCastException or FormatException or OverflowException)
        {
            // The Windows storage provider is not always accessible to a regular user.
        }

        return DriveInfo.GetDrives()
            .Where(d => d.DriveType is DriveType.Fixed or DriveType.Removable)
            .Select(d => (d.Name, Usage: DiskStorageCollector.Capacity(d.Name)))
            .Where(d => d.Usage.HasValue)
            .Select(d => DiskStorageCollector.Row($"volume-{d.Name[0]}", d.Name[..2], null,
                d.Usage!.Value.Total, d.Usage))
            .ToArray();
    }

    private static List<T> Query<T>(string query, Func<ManagementObject, T> map, CancellationToken token)
    {
        using var searcher = new ManagementObjectSearcher(Scope, query);
        using var results = searcher.Get();
        var rows = new List<T>();
        foreach (ManagementObject item in results)
        {
            using (item)
            {
                token.ThrowIfCancellationRequested();
                if (item["Size"] is ulong) rows.Add(map(item));
                if (rows.Count == MetricNormalizer.MaximumSensorsPerFamily) break;
            }
        }
        return rows;
    }
}
