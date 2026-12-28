using ReachCommander.Infrastructure.SystemMetrics;
using ReachCommander.Infrastructure.SystemMetrics.Linux;
using ReachCommander.UnitTests.Support;

namespace ReachCommander.UnitTests.SystemMetrics;

public sealed class DiskStorageCollectorTests : IDisposable
{
    private readonly TemporaryDirectory _temporary = new();

    [Fact]
    public void Native_windows_inventory_contains_local_drives_with_unique_device_ids()
    {
        if (!OperatingSystem.IsWindows()) return;

        var rows = ReachCommander.Infrastructure.SystemMetrics.Windows.WindowsDiskInventory.Read(default);
        Assert.NotEmpty(rows);
        Assert.Equal(rows.Count, rows.DistinctBy(row => row.SourceId).Count());
        Assert.All(rows, row =>
        {
            Assert.True(row.TotalBytes > 0);
            Assert.DoesNotContain(@"\", row.Name);
            if (row.ParentDiskId is not null)
                Assert.Contains(rows, disk => disk.SourceId == row.ParentDiskId && disk.ParentDiskId is null);
        });
    }

    [Fact]
    public async Task Maps_partitions_by_device_even_when_several_directories_share_the_same_disk()
    {
        Device("sda", "8:0", 4000);
        Write("block/sda/device/model", "ADATA SU650\n");
        Device("sda/sda2", "8:2", 2000, 2);
        Device("sda/sda1", "8:1", 100, 1);
        Device("nvme0n1", "259:0", 4000);
        Device("nvme0n1/nvme0n1p1", "259:1", 2000, 1);
        Device("loop0", "7:0", 100);
        Device("dm-0", "253:0", 100);
        Device("sr0", "11:0", 100);
        Device("ram0", "1:0", 100);
        Write("self/mountinfo", """
            15 1 0:32 / / rw - overlay overlay rw
            16 1 8:2 /private/media /sources/media rw - ext4 /dev/sda2 rw
            17 1 8:2 /downloads /sources/downloads rw - ext4 /dev/sda2 rw
            18 1 259:1 / /My\040Drive rw - ext4 /dev/nvme0n1p1 rw
            19 1 0:39 / /remote rw - nfs remote:/files rw
            """);
        var probes = new List<string>();
        var rows = await Read(path => { probes.Add(path); return (1000, 250); });
        Assert.Equal(5, rows.Count);
        Assert.Equal(2, probes.Count);
        Assert.Contains("/My Drive", probes);
        var disk = Assert.Single(rows, row => row.SourceId == "disk-sda");
        Assert.Contains("ADATA SU650", disk.Name);
        Assert.Equal(4000 * 512, disk.TotalBytes);
        Assert.Null(disk.UsedBytes);
        var parts = rows.Where(row => row.ParentDiskId == disk.SourceId).ToArray();
        Assert.Equal(["sda1", "sda2"], parts.Select(p => p.Name));
        Assert.Equal(100 * 512, parts[0].TotalBytes);
        Assert.Null(parts[0].UtilizationPercent);
        Assert.Equal(750, parts[1].UsedBytes);
        Assert.Equal(250, parts[1].FreeBytes);
        Assert.Equal(75, parts[1].UtilizationPercent);
        Assert.Equal(2, rows.Count(row => row.UsedBytes == 750));
        Assert.DoesNotContain("private", string.Join('|', rows));
        Assert.DoesNotContain("downloads", string.Join('|', rows));
    }

    [Fact]
    public async Task Whole_disk_with_no_partition_table_can_report_usage_and_duplicate_mounts_are_retried()
    {
        Device("mmcblk0", "179:0", 4000);
        Device("sdb", "8:16", 0);
        Write("self/mountinfo", "1 0 179:0 / /hidden ro - ext4 /dev/mmcblk0 ro\n2 0 179:0 / /visible ro - ext4 /dev/mmcblk0 ro");
        var disk = Assert.Single(await Read(path => path == "/visible" ? (200, 80) : null));
        Assert.Equal(120, disk.UsedBytes);
        Assert.Null(disk.ParentDiskId);
    }

    [Fact]
    public async Task Missing_mount_table_and_malformed_device_do_not_hide_valid_disks()
    {
        Device("sda", "8:0", long.MaxValue);
        Device("sdb", "8:16", 100);
        Device("sdb/sdb1", "8:17", 80, 1);
        var rows = await Read(_ => throw new InvalidOperationException());
        Assert.Equal(2, rows.Count);
        Assert.All(rows, row => Assert.Null(row.FreeBytes));
    }

    private Task<IReadOnlyList<ReachCommander.Application.SystemMetrics.StorageMetrics>> Read(
        Func<string, (long Total, long Free)?> capacity) =>
        new LinuxDiskInventory(_temporary.Path, Path.Combine(_temporary.Path, "self", "mountinfo"),
            new TrustedPathResolver(StubHostPlatform.Linux), new BoundedTextFileReader(), capacity)
            .ReadAsync(default);

    private void Device(string path, string dev, long sectors, int? partition = null)
    {
        Write($"block/{path}/dev", dev);
        Write($"block/{path}/size", sectors.ToString());
        if (partition.HasValue) Write($"block/{path}/partition", partition.Value.ToString());
    }

    private void Write(string relative, string value)
    {
        var path = Path.Combine(_temporary.Path, relative);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, value);
    }

    public void Dispose() => _temporary.Dispose();
}
