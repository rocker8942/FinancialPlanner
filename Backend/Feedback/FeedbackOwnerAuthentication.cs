using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace FinancialPlanner.Backend.Feedback;

internal sealed class FeedbackOwnerAuthentication(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    FeedbackSettings settings) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    internal const string SchemeName = "FeedbackOwner";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var valid = Request.IsHttps && settings.OwnerCredential is { } credential &&
            MatchesOwnerCredential(Request.Headers.Authorization, credential);
        if (!valid)
            return Task.FromResult(AuthenticateResult.NoResult());

        var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, "owner")], SchemeName);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName)));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        if (settings.OwnerCredential is null)
            return FeedbackEndpoints.Unavailable(Response).ExecuteAsync(Context);

        Response.StatusCode = StatusCodes.Status401Unauthorized;
        if (Request.IsHttps)
            Response.Headers.WWWAuthenticate = "Basic realm=\"FinancialPlanner feedback\"";
        return Task.CompletedTask;
    }

    private static bool MatchesOwnerCredential(string? value, byte[] ownerCredential)
    {
        if (!AuthenticationHeaderValue.TryParse(value, out var header) ||
            !header.Scheme.Equals("Basic", StringComparison.OrdinalIgnoreCase) || header.Parameter is not { Length: <= 128 })
            return false;

        Span<byte> decoded = stackalloc byte[96];
        return Convert.TryFromBase64String(header.Parameter, decoded, out var length) &&
            CryptographicOperations.FixedTimeEquals(decoded[..length], ownerCredential);
    }

    internal static byte[] EncodeCredential(string password) => Encoding.ASCII.GetBytes($"owner:{password}");
}
