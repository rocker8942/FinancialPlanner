using System.Net;
using System.Net.Mail;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;

namespace FinancialPlanner.Backend.Feedback;

internal sealed record FeedbackSettings(string PublicOrigin, byte[] OwnerCredential, FeedbackSmtpSettings? Smtp);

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
        var origin = config["Feedback:PublicOrigin"];
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var publicUri) || origin != publicUri.GetLeftPart(UriPartial.Authority) ||
            publicUri.UserInfo.Length != 0 || (publicUri.Scheme != Uri.UriSchemeHttps &&
                !(development && publicUri.Scheme == Uri.UriSchemeHttp && publicUri.IsLoopback)))
            throw new InvalidOperationException("Configure Feedback:PublicOrigin as a canonical HTTPS origin.");

        var password = config["Feedback:OwnerPassword"];
        if (password is not { Length: 43 } || password.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-' && c != '_'))
            throw new InvalidOperationException("Configure Feedback:OwnerPassword with a 32-byte random Base64URL credential.");

        var connection = config.GetConnectionString("Feedback");
        if (string.IsNullOrWhiteSpace(connection))
            throw new InvalidOperationException("Configure ConnectionStrings:Feedback with a private SQL Server connection.");

        var smtp = config.GetSection("Feedback:Smtp").Get<FeedbackSmtpSettings>();
        if (smtp is not null && (string.IsNullOrWhiteSpace(smtp.Host) || !smtp.IsValid(development)))
            throw new InvalidOperationException("Configure a complete Feedback:Smtp relay or omit that section to queue mail.");

        builder.Services.AddSingleton(new FeedbackSettings(origin, FeedbackOwnerAuthentication.EncodeCredential(password), smtp));
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddDbContext<FeedbackDbContext>(options => FeedbackDbContext.Configure(options, connection));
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
