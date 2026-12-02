using System.Text.RegularExpressions;

namespace ReachCommander.Api;

public static partial class PathBaseConfiguration
{
    public static string ReadPathBase(IConfiguration configuration)
    {
        var pathBase = configuration["ReachCommander:PathBase"] ?? string.Empty;
        if (pathBase.Length > 0 && !ValidPathBase().IsMatch(pathBase))
        {
            throw new InvalidOperationException(
                "ReachCommander:PathBase must be empty for root hosting or a path such as /rc " +
                "using letters, digits, hyphens and underscores, without a trailing slash.");
        }

        return pathBase;
    }

    public static IApplicationBuilder UseReachCommanderPathBase(
        this IApplicationBuilder app,
        IConfiguration configuration)
    {
        var pathBase = ReadPathBase(configuration);
        if (pathBase.Length == 0)
        {
            return app;
        }

        // UsePathBase alone also accepts unprefixed requests. Reject those before
        // static files, API routing, or the SPA fallback can serve another app's URL.
        app.Use(async (context, next) =>
        {
            if (!context.Request.Path.StartsWithSegments(pathBase, StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                return;
            }

            if (context.Request.Path.Equals(pathBase, StringComparison.Ordinal))
            {
                context.Response.Redirect(pathBase + "/" + context.Request.QueryString,
                    permanent: true, preserveMethod: true);
                return;
            }

            await next(context);
        });
        return app.UsePathBase(pathBase);
    }

    [GeneratedRegex(@"\A(/[A-Za-z0-9_-]+)+\z", RegexOptions.CultureInvariant)]
    private static partial Regex ValidPathBase();
}
