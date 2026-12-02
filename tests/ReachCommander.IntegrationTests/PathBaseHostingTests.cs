using System.Net;
using System.Net.Http.Json;

namespace ReachCommander.IntegrationTests;

public sealed class PathBaseHostingTests
{
    [Theory]
    [InlineData("/rc/")]
    [InlineData("/rc/settings")]
    public async Task Configured_base_serves_the_shell(string path)
    {
        await using var factory = CreateFactory();
        using var client = factory.CreateCookieClient();
        var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("ReachCommander test shell", await response.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/settings")]
    [InlineData("/api/auth/session")]
    [InlineData("/health")]
    [InlineData("/rc-other/")]
    [InlineData("/RC/")]
    public async Task Paths_outside_the_configured_base_are_not_served(string path)
    {
        await using var factory = CreateFactory();
        using var client = factory.CreateCookieClient();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(path)).StatusCode);
    }

    [Fact]
    public async Task Base_without_trailing_slash_redirects_to_the_canonical_shell_url()
    {
        await using var factory = CreateFactory();
        using var client = factory.CreateCookieClient();
        var response = await client.GetAsync("/rc?view=files");
        Assert.Equal(HttpStatusCode.PermanentRedirect, response.StatusCode);
        Assert.Equal("/rc/?view=files", response.Headers.Location?.OriginalString);
    }

    [Fact]
    public async Task Prefixed_static_files_health_and_api_keep_their_boundaries()
    {
        await using var factory = CreateFactory();
        await File.WriteAllTextAsync(Path.Combine(factory.WebRoot, "main.js"), "window.test = true;");
        using var client = factory.CreateCookieClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/rc/main.js")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/rc/health")).StatusCode);
        var protectedResponse = await client.GetAsync("/rc/api/sources");
        Assert.Equal(HttpStatusCode.Unauthorized, protectedResponse.StatusCode);
        Assert.True(protectedResponse.Headers.CacheControl?.NoStore);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/rc/api/unknown")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/main.js")).StatusCode);
    }

    [Fact]
    public async Task Setup_and_logout_use_scoped_cookies_and_require_antiforgery()
    {
        await using var factory = CreateFactory();
        using var client = factory.CreateClient(new()
        {
            BaseAddress = new Uri("https://localhost"),
            AllowAutoRedirect = false,
        });
        var bootstrap = await client.GetAsync("/rc/api/auth/antiforgery");
        Assert.Equal(HttpStatusCode.OK, bootstrap.StatusCode);
        var cookie = Assert.Single(bootstrap.Headers.GetValues("Set-Cookie"));
        Assert.Contains("path=/rc;", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        var token = await bootstrap.Content.ReadFromJsonAsync<AntiforgeryResponse>();
        var setup = new
        {
            setupCode = await factory.GetFreshSetupCodeAsync(),
            username = "admin",
            password = "a-long-test-password",
        };
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.PostAsJsonAsync("/rc/api/auth/setup", setup)).StatusCode);
        client.DefaultRequestHeaders.Add("X-ReachCommander-CSRF", token!.RequestToken);
        var response = await client.PostAsJsonAsync("/rc/api/auth/setup", setup);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var sessionCookie = Assert.Single(response.Headers.GetValues("Set-Cookie"),
            value => value.StartsWith("ReachCommander.Session=", StringComparison.Ordinal));
        Assert.Contains("path=/rc;", sessionCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/rc/api/sources")).StatusCode);
        var unknown = await client.GetAsync("/rc/api/unknown");
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.NotEqual("text/html", unknown.Content.Headers.ContentType?.MediaType);
        client.DefaultRequestHeaders.Remove("X-ReachCommander-CSRF");
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.PostAsync("/rc/api/auth/logout", null)).StatusCode);
        token = await client.GetFromJsonAsync<AntiforgeryResponse>("/rc/api/auth/antiforgery");
        client.DefaultRequestHeaders.Add("X-ReachCommander-CSRF", token!.RequestToken);
        var logout = await client.PostAsync("/rc/api/auth/logout", null);
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Contains(logout.Headers.GetValues("Set-Cookie"), value =>
            value.StartsWith("ReachCommander.Session=", StringComparison.Ordinal) &&
            value.Contains("path=/rc;", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/rc/api/sources")).StatusCode);
    }

    [Theory]
    [InlineData("rc")]
    [InlineData("/")]
    [InlineData("/rc/")]
    [InlineData("//rc")]
    [InlineData("/rc/..")]
    [InlineData("/rc?x=1")]
    public async Task Invalid_base_configuration_fails_startup(string pathBase)
    {
        await using var factory = CreateFactory(pathBase);
        var exception = Assert.Throws<InvalidOperationException>(() => factory.CreateClient());
        Assert.Contains("ReachCommander:PathBase", exception.Message);
    }

    private static ReachCommanderApiFactory CreateFactory(string pathBase = "/rc") => new(
        useRealSecurity: true,
        configurationOverrides: new Dictionary<string, string?>
        {
            ["ReachCommander:PathBase"] = pathBase,
        });

    private sealed record AntiforgeryResponse(string RequestToken);
}
