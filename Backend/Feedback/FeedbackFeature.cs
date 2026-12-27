using System.Net;
using System.Net.Mail;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;

namespace FinancialPlanner.Backend.Feedback;

internal sealed record FeedbackSettings(string? PublicOrigin, byte[]? OwnerCredential, bool StorageConfigured, FeedbackSmtpSettings? Smtp);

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
    internal const string InboxPath = PublicPath + "/owner/inbox";
    internal const string SubmissionLimit = "feedback-submission";
    internal const string InboxLimit = "feedback-inbox";

    internal static void AddFeedback(this WebApplicationBuilder builder)
    {
        var config = builder.Configuration;
        var development = builder.Environment.IsDevelopment();
        var origin = ReadPublicOrigin(config["Feedback:PublicOrigin"], development);
        var password = config["Feedback:OwnerPassword"];
        var credential = password is { Length: 43 } && password.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')
            ? FeedbackOwnerAuthentication.EncodeCredential(password) : null;
        var connection = FeedbackDbContext.ReadConnectionString(config.GetConnectionString("Feedback"));
        var smtp = connection is not null && origin is not null && credential is not null
            ? ReadSmtpSettings(config.GetSection("Feedback:Smtp"), development) : null;

        builder.Services.AddSingleton(new FeedbackSettings(origin, credential, connection is not null, smtp));
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddDbContext<FeedbackDbContext>(options =>
        {
            if (connection is not null) FeedbackDbContext.Configure(options, connection);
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

        if (config.GetValue<bool>("Feedback:UseLoopbackForwardedFor"))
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
