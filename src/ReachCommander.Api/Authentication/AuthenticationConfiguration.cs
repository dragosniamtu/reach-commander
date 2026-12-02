using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using ReachCommander.Infrastructure.Authentication;

namespace ReachCommander.Api.Authentication;

public static class AuthenticationConfiguration
{
    public const string SetupPolicy = "authentication-setup";
    public const string LoginPolicy = "authentication-login";
    public const string SupportBundlePolicy = "system-update-support-bundle";
    public const string SourceManagementPolicy = "source-management";
    public const string MediaPreviewPolicy = "media-preview";
    public const string MediaPreviewAssetPolicy = "media-preview-assets";
    public const string TextEncodingPolicy = "text-encoding";
    public const string TextEncodingStatusPolicy = "text-encoding-status";
    public const string SubtitleGenerationPolicy = "subtitle-generation";
    public const string AntiforgeryHeaderName = "X-ReachCommander-CSRF";

    public static IServiceCollection AddReachCommanderAuthentication(
        this IServiceCollection services,
        IConfiguration configuration,
        IHostEnvironment environment)
    {
        services
            .AddDataProtection()
            .SetApplicationName("ReachCommander");
        services.AddSingleton<IConfigureOptions<KeyManagementOptions>,
            AuthenticationKeyRingOptionsSetup>();

        services.AddScoped<AccountCookieEvents>();
        services
            .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(options =>
            {
                options.Cookie.Name = "ReachCommander.Session";
                options.Cookie.Path = CookiePath(configuration);
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Strict;
                options.Cookie.SecurePolicy = CookieSecurePolicy(configuration, environment);
                options.ExpireTimeSpan = TimeSpan.FromHours(12);
                options.SlidingExpiration = true;
                options.EventsType = typeof(AccountCookieEvents);
                options.LoginPath = PathString.Empty;
                options.AccessDeniedPath = PathString.Empty;
            });

        services.AddAuthorizationBuilder().SetFallbackPolicy(
            new AuthorizationPolicyBuilder()
                .RequireAuthenticatedUser()
                .Build());

        services.AddAntiforgery(options =>
        {
            options.HeaderName = AntiforgeryHeaderName;
            options.Cookie.Name = "ReachCommander.Antiforgery";
            options.Cookie.Path = CookiePath(configuration);
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.Cookie.SecurePolicy = CookieSecurePolicy(configuration, environment);
        });
        services.Configure<MvcOptions>(options =>
            options.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()));

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.OnRejected = async (context, cancellationToken) =>
            {
                var response = context.HttpContext.Response;
                response.StatusCode = StatusCodes.Status429TooManyRequests;
                var supportBundle = context.HttpContext.Request.Path.Equals(
                    "/api/system-update/support-bundle",
                    StringComparison.OrdinalIgnoreCase);
                var sourceManagement = IsSourceManagementAddPath(
                    context.HttpContext.Request.Path);
                var mediaPreview = context.HttpContext.Request.Path.StartsWithSegments(
                    "/api/media-previews",
                    StringComparison.OrdinalIgnoreCase);
                var textEncoding = context.HttpContext.Request.Path.StartsWithSegments(
                    "/api/text-encodings",
                    StringComparison.OrdinalIgnoreCase);
                var subtitles = context.HttpContext.Request.Path.StartsWithSegments("/api/subtitle-jobs");
                var problem = new ProblemDetails
                {
                    Status = StatusCodes.Status429TooManyRequests,
                    Title = subtitles ? "Subtitle-generation rate limit exceeded" : textEncoding
                        ? "Text-encoding rate limit exceeded"
                        : mediaPreview
                        ? "Media-preview rate limit exceeded"
                        : sourceManagement
                        ? "Source-management rate limit exceeded"
                        : supportBundle
                            ? "Support bundle rate limit exceeded"
                            : "Authentication rate limit exceeded",
                    Detail = subtitles ? "Too many subtitle jobs were submitted. Try again later." : textEncoding
                        ? "Too many text-encoding requests were submitted. Try again later."
                        : mediaPreview
                        ? "Too many media-preview requests were submitted. Try again later."
                        : sourceManagement
                        ? "Too many source changes were requested. Try again later."
                        : supportBundle
                            ? "Too many support bundles were requested. Try again later."
                            : "Too many authentication attempts were submitted. Try again later.",
                    Type = "https://httpstatuses.io/429",
                    Instance = context.HttpContext.Request.Path,
                };
                problem.Extensions["code"] = subtitles ? "subtitle_generation_rate_limited" : textEncoding
                    ? "text_encoding_rate_limited"
                    : mediaPreview
                    ? "media_preview_rate_limited"
                    : sourceManagement
                    ? "source_management_rate_limited"
                    : supportBundle
                        ? "support_bundle_rate_limited"
                        : "authentication_rate_limited";
                await response.WriteAsJsonAsync(
                    problem,
                    options: (System.Text.Json.JsonSerializerOptions?)null,
                    contentType: "application/problem+json",
                    cancellationToken: cancellationToken);
            };
            options.AddPolicy(SetupPolicy, context =>
                FixedWindowPartition(context, permitLimit: 5));
            options.AddPolicy(LoginPolicy, context =>
                FixedWindowPartition(context, permitLimit: 10));
            options.AddPolicy(SupportBundlePolicy, context =>
                FixedWindowPartition(context, permitLimit: 3));
            options.AddPolicy(SourceManagementPolicy, context =>
                FixedWindowPartition(context, permitLimit: 3));
            options.AddPolicy(MediaPreviewPolicy, context =>
                FixedWindowPartition(context, permitLimit: 20));
            options.AddPolicy(MediaPreviewAssetPolicy, context =>
                FixedWindowPartition(context, permitLimit: 600));
            options.AddPolicy(TextEncodingPolicy, context =>
                FixedWindowPartition(context, permitLimit: 20));
            options.AddPolicy(TextEncodingStatusPolicy, context =>
                FixedWindowPartition(context, permitLimit: 300));
            options.AddPolicy(SubtitleGenerationPolicy, context =>
                FixedWindowPartition(context, permitLimit: 6));
        });

        return services;
    }

    private static RateLimitPartition<string> FixedWindowPartition(
        HttpContext context,
        int permitLimit) =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = permitLimit,
                QueueLimit = 0,
                Window = TimeSpan.FromMinutes(1),
            });

    private static bool IsSourceManagementAddPath(PathString path) =>
        path.StartsWithSegments(
            "/api/source-management/sources",
            StringComparison.OrdinalIgnoreCase,
            out var remaining) &&
        (remaining == PathString.Empty || remaining == "/");

    private static string CookiePath(IConfiguration configuration)
    {
        var pathBase = PathBaseConfiguration.ReadPathBase(configuration);
        return pathBase.Length == 0 ? "/" : pathBase;
    }

    private static CookieSecurePolicy CookieSecurePolicy(
        IConfiguration configuration,
        IHostEnvironment environment) =>
        environment.IsDevelopment() ||
        environment.IsEnvironment("Testing") ||
        configuration.GetValue<bool>("Authentication:AllowInsecureHttp")
            ? Microsoft.AspNetCore.Http.CookieSecurePolicy.SameAsRequest
            : Microsoft.AspNetCore.Http.CookieSecurePolicy.Always;
}

internal sealed class AuthenticationKeyRingOptionsSetup(
    AuthenticationDataPaths paths,
    ILoggerFactory loggerFactory) : IConfigureOptions<KeyManagementOptions>
{
    public void Configure(KeyManagementOptions options)
    {
        paths.EnsureDirectories();
        options.XmlRepository = new FileSystemXmlRepository(
            new DirectoryInfo(paths.KeysDirectory),
            loggerFactory);
    }
}
