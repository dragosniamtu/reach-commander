using System.Globalization;
using System.Text.RegularExpressions;
using ReachCommander.Application.SystemMetrics;

namespace ReachCommander.Infrastructure.SystemMetrics.Linux;

internal sealed partial class LinuxDiskInventory(
    string sysRoot,
    string mountInfoPath,
    ITrustedPathResolver resolver,
    BoundedTextFileReader reader,
    Func<string, (long Total, long Free)?> capacity)
{
    // Do not expose loop, RAM, optical, software RAID or device-mapper nodes as extra disks.
    [GeneratedRegex(@"^(?:(?:sd|hd|vd|xvd)[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+)$")]
    private static partial Regex DiskName();

    [GeneratedRegex(@"^[0-9]+:[0-9]+$")]
    private static partial Regex DeviceNumber();

    public async Task<IReadOnlyList<StorageMetrics>> ReadAsync(CancellationToken token)
    {
        var mounts = await ReadMountsAsync(token);
        var rows = new List<StorageMetrics>();
        var root = Path.Combine(sysRoot, "block");
        if (!Directory.Exists(root) || !resolver.IsWithinRoot(sysRoot, root)) return [];
        var disks = Directory.EnumerateDirectories(root)
            .Where(d => DiskName().IsMatch(Path.GetFileName(d)))
            .Take(MetricNormalizer.MaximumSensorsPerFamily)
            .Order(StringComparer.Ordinal);

        foreach (var disk in disks)
        {
            token.ThrowIfCancellationRequested();
            if (rows.Count >= MetricNormalizer.MaximumSensorsPerFamily) break;
            try
            {
                if (!resolver.IsWithinRoot(sysRoot, disk)) continue;
                var name = Path.GetFileName(disk);
                var model = await ModelAsync(disk, token);
                var row = await ReadRowAsync(disk, model is null ? name : $"{name} · {model}", null, mounts, token);
                if (row is null) continue;
                rows.Add(row);
                var prefix = char.IsAsciiDigit(name[^1]) ? name + "p" : name;
                var partitions = Directory.EnumerateDirectories(disk, prefix + "*")
                    .Where(p => int.TryParse(Path.GetFileName(p).AsSpan(prefix.Length),
                        NumberStyles.None, CultureInfo.InvariantCulture, out _))
                    .Take(MetricNormalizer.MaximumSensorsPerFamily - rows.Count)
                    .OrderBy(p => p.Length).ThenBy(p => p, StringComparer.Ordinal);
                foreach (var partition in partitions)
                {
                    token.ThrowIfCancellationRequested();
                    if (!resolver.IsWithinRoot(sysRoot, partition) ||
                        !File.Exists(Path.Combine(partition, "partition"))) continue;
                    var part = await ReadRowAsync(partition, Path.GetFileName(partition), row.SourceId, mounts, token);
                    if (part is not null) rows.Add(part);
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // A hot-plugged drive may disappear during a sample.
            }
        }
        return rows.AsReadOnly();
    }

    private async Task<StorageMetrics?> ReadRowAsync(string folder, string name, string? parent,
        Dictionary<string, List<string>> mounts, CancellationToken token)
    {
        var size = await AttributeAsync(folder, "size", token);
        if (!long.TryParse(size, NumberStyles.None, CultureInfo.InvariantCulture, out var sectors) ||
            sectors is <= 0 or > MetricNormalizer.MaximumSafeJsonInteger / 512) return null;

        var number = await AttributeAsync(folder, "dev", token);
        (long Total, long Free)? usage = null;
        if (number is not null && mounts.TryGetValue(number, out var paths))
        {
            foreach (var path in paths)
            {
                token.ThrowIfCancellationRequested();
                usage = capacity(path);
                if (usage.HasValue) break;
            }
        }

        // sysfs size is always in 512-byte sectors, including disks with 4K physical sectors.
        var id = (parent is null ? "disk-" : "partition-") + Path.GetFileName(folder);
        return DiskStorageCollector.Row(id, name, parent, sectors * 512, usage);
    }

    private async Task<string?> ModelAsync(string disk, CancellationToken token)
    {
        var device = Path.Combine(disk, "device");
        return Directory.Exists(device) && resolver.IsWithinRoot(sysRoot, device)
            ? await AttributeAsync(device, "model", token) : null;
    }

    private async Task<string?> AttributeAsync(string directory, string field, CancellationToken token)
    {
        var path = Path.Combine(directory, field);
        try
        {
            if (!File.Exists(path) || !resolver.IsWithinRoot(sysRoot, path)) return null;
            return (await reader.ReadRequiredAsync(path, token, 256)).Trim();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            return null;
        }
    }

    private async Task<Dictionary<string, List<string>>> ReadMountsAsync(CancellationToken token)
    {
        var mounts = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        try
        {
            var content = await reader.ReadRequiredAsync(mountInfoPath, token);
            foreach (var line in content.Split('\n'))
            {
                var fields = line.Split(' ', 6);
                if (fields.Length != 6 || !DeviceNumber().IsMatch(fields[2]) || !fields[4].StartsWith('/'))
                    continue;
                var path = fields[4].Replace(@"\040", " ").Replace(@"\011", "\t")
                    .Replace(@"\012", "\n").Replace(@"\134", @"\");
                if (!mounts.TryGetValue(fields[2], out var paths)) mounts[fields[2]] = paths = [];
                if (paths.Count < 32) paths.Add(path);
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            // Unmounted and container-hidden partitions can still report their block size.
        }
        return mounts;
    }
}
