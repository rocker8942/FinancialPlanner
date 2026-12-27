using System.Net;
using System.Net.Mail;
using System.Threading.RateLimiting;
using FinancialPlanner.Backend.Data;
using FinancialPlanner.Backend.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace FinancialPlanner.Backend.Feedback;

public sealed class FeedbackSettings
{
    internal FeedbackSettings(string? publicOrigin, byte[]? ownerCredential, bool storageConfigured, FeedbackSmtpSettings? smtp)
    {
        PublicOrigin = publicOrigin;
        OwnerCredential = ownerCredential;
        StorageConfigured = storageConfigured;
        Smtp = smtp;
    }

    internal string? PublicOrigin { get; }
    internal byte[]? OwnerCredential { get; }
    internal bool StorageConfigured { get; }
    internal FeedbackSmtpSettings? Smtp { get; }
}

internal sealed class FeedbackSmtpSettings
{
    public string Host { get; init; } = "";
    public int Port { get; init; } = 587;
    public bool StartTls { get; init; } = true;
    public string From { get; init; } = "";
    public string Recipient { get; init; } = "";
    public string? Username { get; init; }
    public string? Password { get; init; }

    internal bool IsValid(bool development) =>
        !string.IsNullOrWhiteSpace(Host) &&
        Port is > 0 and <= 65535 &&
        (StartTls || (development && (Host == "localhost" || (IPAddress.TryParse(Host, out var ip) && IPAddress.IsLoopback(ip))))) &&
        MailAddress.TryCreate(From, out _) && MailAddress.TryCreate(Recipient, out _) &&
        (string.IsNullOrEmpty(Username) == string.IsNullOrEmpty(Password));
}

internal static class FeedbackFeature
{
    internal const string PublicPath = "/api/feedback";
    internal const string InboxRoute = "owner/inbox";
    internal const string InboxPath = PublicPath + "/" + InboxRoute;
    internal const string SubmissionLimit = "feedback-submission";
    internal const string InboxLimit = "feedback-inbox";
    internal const string PrivateDatabase = "feedback";

    internal static Task ApplyPrivacyHeaders(HttpContext context, RequestDelegate next)
    {
        if (context.Request.Path.StartsWithSegments(PublicPath))
        {
            var headers = context.Response.Headers;
            headers.CacheControl = "no-store";
            headers["Referrer-Policy"] = "no-referrer";
            headers["X-Content-Type-Options"] = "nosniff";
            headers["X-Robots-Tag"] = "noindex, nofollow";
            headers.ContentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
        }
        return next(context);
    }

    internal static Task WriteUnavailableAsync(HttpResponse response)
    {
        response.Headers.RetryAfter = "30";
        response.StatusCode = StatusCodes.Status503ServiceUnavailable;
        response.ContentType = "text/plain; charset=utf-8";
        return response.WriteAsync("Feedback is temporarily unavailable. Please try again later.");
    }

    internal static void AddFeedback(this WebApplicationBuilder builder, bool useLoopbackForwardedFor)
    {
        var config = builder.Configuration;
        var development = builder.Environment.IsDevelopment();
        var origin = ReadPublicOrigin(config["Feedback:PublicOrigin"], development);
        var password = config["Feedback:OwnerPassword"];
        var credential = password is { Length: 43 } && password.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')
            ? FeedbackOwnerAuthentication.EncodeCredential(password) : null;
        var storageConfigured = HasSqlTarget(config.GetConnectionString("DefaultConnection"));
        var smtp = storageConfigured && origin is not null && credential is not null
            ? ReadSmtpSettings(config.GetSection("Feedback:Smtp"), development) : null;

        builder.Services.AddSingleton(new FeedbackSettings(origin, credential, storageConfigured, smtp));
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddKeyedScoped<AppDbContext>(PrivateDatabase, (services, _) =>
        {
            // Reuse the app model and connection. Feedback reports failures without provider details or row values.
            var options = new DbContextOptionsBuilder<AppDbContext>(services.GetRequiredService<DbContextOptions<AppDbContext>>());
            options.ConfigureWarnings(warnings => warnings.Ignore(RelationalEventId.CommandError,
                CoreEventId.SaveChangesFailed, CoreEventId.QueryIterationFailed));
            return new AppDbContext(options.Options);
        });
        builder.Services.AddAuthentication().AddScheme<AuthenticationSchemeOptions, FeedbackOwnerAuthentication>(FeedbackOwnerAuthentication.SchemeName, _ => { });
        builder.Services.AddAuthorizationBuilder().AddPolicy(FeedbackOwnerAuthentication.SchemeName, policy => policy
            .AddAuthenticationSchemes(FeedbackOwnerAuthentication.SchemeName).RequireAuthenticatedUser());

        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.GlobalLimiter = PartitionedRateLimiter.CreateChained(
                PartitionedRateLimiter.Create<HttpContext, string>(context => IsSubmission(context)
                    ? Limiter(ClientKey(context), 8, TimeSpan.FromMinutes(5)) : RateLimitPartition.GetNoLimiter("other")),
                PartitionedRateLimiter.Create<HttpContext, string>(context => IsSubmission(context)
                    ? Limiter("all-submissions", 120, TimeSpan.FromMinutes(5)) : RateLimitPartition.GetNoLimiter("other")));
            options.AddPolicy(SubmissionLimit, _ => RateLimitPartition.GetNoLimiter(SubmissionLimit));
            options.AddPolicy(InboxLimit, context => Limiter(ClientKey(context), 30, TimeSpan.FromMinutes(1)));
        });

        if (useLoopbackForwardedFor)
        {
            builder.Services.Configure<ForwardedHeadersOptions>(options =>
            {
                // Loopback is the only trusted upstream. The proxy must replace this header.
                options.ForwardedHeaders = ForwardedHeaders.XForwardedFor;
                options.ForwardedForHeaderName = "X-Feedback-Client-IP";
                options.ForwardLimit = 1;
            });
        }

        if (smtp is not null)
        {
            builder.Services.AddSingleton<IFeedbackMailer, FeedbackSmtpMailer>();
            builder.Services.AddScoped<FeedbackNotificationDelivery>();
            builder.Services.AddHostedService<FeedbackNotificationWorker>();
        }
    }

    private static bool HasSqlTarget(string? connection)
    {
        if (string.IsNullOrWhiteSpace(connection)) return false;
        try
        {
            var sql = new SqlConnectionStringBuilder(connection);
            return !string.IsNullOrWhiteSpace(sql.DataSource) && !string.IsNullOrWhiteSpace(sql.InitialCatalog);
        }
        catch (Exception error) when (error is ArgumentException or FormatException)
        {
            return false;
        }
    }

    private static string? ReadPublicOrigin(string? origin, bool development) =>
        Uri.TryCreate(origin, UriKind.Absolute, out var uri) && origin == uri.GetLeftPart(UriPartial.Authority) &&
        uri.UserInfo.Length == 0 && (uri.Scheme == Uri.UriSchemeHttps ||
            (development && uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback)) ? origin : null;

    private static FeedbackSmtpSettings? ReadSmtpSettings(IConfigurationSection section, bool development)
    {
        try
        {
            var relay = section.Get<FeedbackSmtpSettings>();
            return relay?.IsValid(development) == true ? relay : null;
        }
        catch (InvalidOperationException)
        {
            // A malformed typed setting such as the port must leave notifications queued.
            return null;
        }
    }

    private static bool IsSubmission(HttpContext context) =>
        context.GetEndpoint()?.Metadata.GetMetadata<EnableRateLimitingAttribute>()?.PolicyName == SubmissionLimit;

    private static RateLimitPartition<string> Limiter(string key, int limit, TimeSpan window) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = limit,
            Window = window,
        });

    private static string ClientKey(HttpContext context)
    {
        var ip = context.Connection.RemoteIpAddress;
        if (ip is null) return "unknown";
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        // IPv6 users can otherwise rotate addresses within a single delegated subnet.
        return ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6
            ? Convert.ToHexString(ip.GetAddressBytes().AsSpan(0, 8)) : ip.ToString();
    }
}
