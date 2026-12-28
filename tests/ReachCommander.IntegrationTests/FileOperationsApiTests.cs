using System.Net;
using System.Net.Http.Json;

namespace ReachCommander.IntegrationTests;

public sealed class FileOperationsApiTests(ReachCommanderApiFactory factory)
    : IClassFixture<ReachCommanderApiFactory>
{
    [Fact]
    public async Task Copy_preview_and_submit_return_logical_terminal_status()
    {
        var name = $"copy-{Guid.NewGuid():N}.txt";
        await File.WriteAllTextAsync(Path.Combine(factory.MediaRoot, name), "copy-data");
        using var client = factory.CreateClient();

        var previewResponse = await client.PostAsJsonAsync(
            "/api/file-operations/preview",
            new
            {
                kind = "copy",
                sourceId = "media",
                logicalPaths = new[] { $"/{name}" },
                destinationSourceId = "downloads",
                destinationLogicalDirectory = "/Complete",
            });
        var preview = await previewResponse.Content.ReadFromJsonAsync<PreviewResponse>();

        Assert.Equal(HttpStatusCode.OK, previewResponse.StatusCode);
        var submit = await client.PostAsJsonAsync(
            "/api/file-operations",
            new { planId = preview!.PlanId, resolutions = Array.Empty<object>() });
        var queued = await submit.Content.ReadFromJsonAsync<StatusResponse>();
        Assert.Equal(HttpStatusCode.Accepted, submit.StatusCode);

        var terminal = await WaitForTerminalAsync(client, queued!.OperationId);
        var body = await (await client.GetAsync($"/api/file-operations/{queued.OperationId}"))
            .Content.ReadAsStringAsync();
        Assert.Equal("completed", terminal.Phase);
        Assert.Equal("copy-data", await File.ReadAllTextAsync(
            Path.Combine(factory.DownloadsRoot, "Complete", name)));
        Assert.DoesNotContain(factory.MediaRoot, body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(factory.DownloadsRoot, body, StringComparison.OrdinalIgnoreCase);

        var acknowledge = await client.DeleteAsync($"/api/file-operations/{queued.OperationId}");
        Assert.Equal(HttpStatusCode.NoContent, acknowledge.StatusCode);
    }

    [Fact]
    public async Task Move_can_create_a_nested_destination_and_rename_in_one_approved_operation()
    {
        var sourceName = $"episode-{Guid.NewGuid():N}.mkv";
        var series = $"Show-{Guid.NewGuid():N}";
        var source = Path.Combine(factory.MediaRoot, sourceName);
        var target = Path.Combine(factory.DownloadsRoot, "Complete", series);
        await File.WriteAllTextAsync(source, "movie data");
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/file-operations/preview", new
        {
            kind = "move", sourceId = "media", logicalPaths = new[] { $"/{sourceName}" },
            destinationSourceId = "downloads", destinationLogicalDirectory = $"/Complete/{series}/Season 1",
            destinationFileName = "Pilot.mkv",
        });
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<PreviewResponse>();
        Assert.True(preview!.WillCreateDestinationDirectory);
        Assert.False(Directory.Exists(target));
        Assert.True(File.Exists(source));

        var submit = await client.PostAsJsonAsync("/api/file-operations",
            new { planId = preview.PlanId, resolutions = Array.Empty<object>() });
        Assert.Equal(HttpStatusCode.Accepted, submit.StatusCode);
        var queued = await submit.Content.ReadFromJsonAsync<StatusResponse>();
        var terminal = await WaitForTerminalAsync(client, queued!.OperationId);
        Assert.Equal("completed", terminal.Phase);
        Assert.False(File.Exists(source));
        Assert.Equal("movie data", await File.ReadAllTextAsync(Path.Combine(target, "Season 1", "Pilot.mkv")));
    }

    [Fact]
    public async Task Move_uses_the_previewed_file_name_without_touching_the_old_name_at_destination()
    {
        var original = $"source-{Guid.NewGuid():N}.txt";
        var renamed = $"Fișier nou-{Guid.NewGuid():N}.srt";
        var source = Path.Combine(factory.MediaRoot, original);
        var existing = Path.Combine(factory.DownloadsRoot, "Complete", original);
        await File.WriteAllTextAsync(source, "move-data");
        await File.WriteAllTextAsync(existing, "keep-data");
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/file-operations/preview", new
        {
            kind = "move",
            sourceId = "media",
            logicalPaths = new[] { $"/{original}" },
            destinationSourceId = "downloads",
            destinationLogicalDirectory = "/Complete",
            destinationFileName = renamed,
        });
        response.EnsureSuccessStatusCode();
        var preview = await response.Content.ReadFromJsonAsync<PreviewResponse>();
        Assert.Equal(renamed, preview!.DestinationFileName);
        Assert.True(File.Exists(source));

        var submit = await client.PostAsJsonAsync("/api/file-operations",
            new { planId = preview.PlanId, resolutions = Array.Empty<object>() });
        Assert.Equal(HttpStatusCode.Accepted, submit.StatusCode);
        var queued = await submit.Content.ReadFromJsonAsync<StatusResponse>();
        var terminal = await WaitForTerminalAsync(client, queued!.OperationId);

        Assert.Equal("completed", terminal.Phase);
        Assert.False(File.Exists(source));
        Assert.Equal("keep-data", await File.ReadAllTextAsync(existing));
        Assert.Equal("move-data", await File.ReadAllTextAsync(
            Path.Combine(factory.DownloadsRoot, "Complete", renamed)));
    }

    [Theory]
    [InlineData("")]
    [InlineData("../escape.txt")]
    [InlineData("folder/file.txt")]
    [InlineData("folder\\file.txt")]
    [InlineData(".reachcommander-trash")]
    [InlineData("CON.txt")]
    public async Task Move_rejects_invalid_destination_file_names(string name)
    {
        var original = $"source-{Guid.NewGuid():N}.txt";
        await File.WriteAllTextAsync(Path.Combine(factory.MediaRoot, original), "move-data");
        using var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/file-operations/preview", new
        {
            kind = "move",
            sourceId = "media",
            logicalPaths = new[] { $"/{original}" },
            destinationSourceId = "downloads",
            destinationLogicalDirectory = "/Complete",
            destinationFileName = name,
        });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ProblemResponse>();
        Assert.Equal("invalid_destination_file_name", problem!.Code);
    }

    [Fact]
    public async Task Missing_conflict_resolution_returns_sanitized_conflict()
    {
        var name = $"conflict-{Guid.NewGuid():N}.txt";
        await File.WriteAllTextAsync(Path.Combine(factory.MediaRoot, name), "source");
        await File.WriteAllTextAsync(Path.Combine(factory.DownloadsRoot, "Complete", name), "destination");
        using var client = factory.CreateClient();
        var preview = await (await client.PostAsJsonAsync(
            "/api/file-operations/preview",
            new
            {
                kind = "copy",
                sourceId = "media",
                logicalPaths = new[] { $"/{name}" },
                destinationSourceId = "downloads",
                destinationLogicalDirectory = "/Complete",
            })).Content.ReadFromJsonAsync<PreviewResponse>();

        var response = await client.PostAsJsonAsync(
            "/api/file-operations",
            new { planId = preview!.PlanId, resolutions = Array.Empty<object>() });
        var problem = await response.Content.ReadFromJsonAsync<ProblemResponse>();

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("destination_conflict", problem!.Code);
        Assert.Equal("destination", await File.ReadAllTextAsync(
            Path.Combine(factory.DownloadsRoot, "Complete", name)));
    }

    internal static async Task<StatusResponse> WaitForTerminalAsync(
        HttpClient client,
        Guid operationId)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        while (true)
        {
            var status = await client.GetFromJsonAsync<StatusResponse>(
                $"/api/file-operations/{operationId}",
                timeout.Token);
            if (status!.Phase is "completed" or "completedWithErrors" or "cancelled" or "failed" or "interrupted")
            {
                return status;
            }

            await Task.Delay(25, timeout.Token);
        }
    }

    internal sealed record PreviewResponse(Guid PlanId, string? DestinationFileName, bool WillCreateDestinationDirectory);
    internal sealed record StatusResponse(Guid OperationId, string Phase);
    private sealed record ProblemResponse(string Code);
}
