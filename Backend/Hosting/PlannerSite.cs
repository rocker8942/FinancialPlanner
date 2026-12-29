using System.Xml.Linq;
using FinancialPlanner.Backend.Feedback;

namespace FinancialPlanner.Backend.Hosting;

internal static class PlannerSite
{
    internal static void UsePlannerSite(this WebApplication app)
    {
        // The public planner exposes only the feedback controller. Other controllers remain
        // available when running the API without the planner webroot.
        app.Use(async (context, next) =>
        {
            var path = context.Request.Path;
            if (path.StartsWithSegments("/api") &&
                !string.Equals(path.Value?.TrimEnd('/'), FeedbackFeature.PublicPath, StringComparison.OrdinalIgnoreCase))
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                return;
            }
            await next(context);
        });

        var headers = ReadStaticHeaders();
        var files = app.Environment.WebRootFileProvider;
        app.MapWhen(context => !context.Request.Path.StartsWithSegments("/api"), site =>
        {
            site.Use(async (context, next) =>
            {
                foreach (var header in headers)
                    context.Response.Headers[header.Key] = header.Value;

                var path = context.Request.Path;
                var value = path.Value ?? string.Empty;
                if (path.StartsWithSegments("/health") || path.StartsWithSegments("/diagnostics") ||
                    value.EndsWith(".map", StringComparison.OrdinalIgnoreCase) ||
                    value.Split('/').Any(segment => segment.StartsWith('.')))
                {
                    await SendPageAsync(context, "404.html", StatusCodes.Status404NotFound);
                    return;
                }
                await next(context);
            });
            site.UseDefaultFiles();
            site.UseStaticFiles();
            site.Run(context =>
            {
                var isNavigation = (HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method))
                    && !Path.HasExtension(context.Request.Path.Value)
                    && !context.Request.Path.StartsWithSegments("/assets");
                return isNavigation
                    ? SendPageAsync(context, "index.html", StatusCodes.Status200OK)
                    : SendPageAsync(context, "404.html", StatusCodes.Status404NotFound);
            });
        });

        Task SendPageAsync(HttpContext context, string name, int status)
        {
            context.Response.StatusCode = status;
            if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method))
                return Task.CompletedTask;

            var file = files.GetFileInfo(name);
            context.Response.ContentType = "text/html; charset=utf-8";
            context.Response.ContentLength = file.Length;
            return HttpMethods.IsHead(context.Request.Method)
                ? Task.CompletedTask
                : context.Response.SendFileAsync(file, context.RequestAborted);
        }
    }

    private static Dictionary<string, string> ReadStaticHeaders()
    {
        // Reuse the static site's policy and its existing CSP regression tests.
        using var policy = typeof(PlannerSite).Assembly.GetManifestResourceStream("Planner.StaticHostingPolicy")!;
        return XDocument.Load(policy).Descendants("customHeaders").Single().Elements("add")
            .ToDictionary(header => (string)header.Attribute("name")!, header => (string)header.Attribute("value")!);
    }
}
