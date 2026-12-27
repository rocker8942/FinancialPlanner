using System.Data.Common;
using System.Globalization;
using System.Net.Mail;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace FinancialPlanner.Backend.Feedback;

internal static class FeedbackEndpoints
{
    private const int MaxRequestBytes = 16 * 1024;
    private const int PageSize = 25;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
    };

    internal static void MapFeedback(this WebApplication app)
    {
        app.MapPost(FeedbackFeature.PublicPath, Submit)
            .AllowAnonymous().RequireRateLimiting(FeedbackFeature.SubmissionLimit);
        app.MapGet(FeedbackFeature.InboxPath, ReadInbox)
            .RequireAuthorization(FeedbackOwnerAuthentication.SchemeName).RequireRateLimiting(FeedbackFeature.InboxLimit);
    }

    internal static async Task ApplyPrivacyHeaders(HttpContext context, RequestDelegate next)
    {
        if (context.Request.Path.StartsWithSegments(FeedbackFeature.PublicPath))
        {
            var headers = context.Response.Headers;
            headers.CacheControl = "no-store";
            headers["Referrer-Policy"] = "no-referrer";
            headers["X-Content-Type-Options"] = "nosniff";
            headers["X-Robots-Tag"] = "noindex, nofollow";
            headers.ContentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
        }
        await next(context);
    }

    private sealed record SubmissionRequest(Guid SubmissionId, string? Message, string? ReplyEmail);

    private static async Task<IResult> Submit(HttpRequest request, FeedbackSettings settings, FeedbackDbContext db,
        TimeProvider clock, ILoggerFactory loggers, CancellationToken cancellationToken)
    {
        if (settings.PublicOrigin is null)
            return Unavailable(request.HttpContext.Response);
        if (!string.Equals(request.Headers.Origin, settings.PublicOrigin, StringComparison.Ordinal))
            return Results.StatusCode(StatusCodes.Status403Forbidden);
        if (!settings.StorageConfigured)
            return Unavailable(request.HttpContext.Response);
        if (!request.HasJsonContentType())
            return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);
        if (request.ContentLength > MaxRequestBytes)
            return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);

        var body = new byte[MaxRequestBytes + 1];
        SubmissionRequest? input;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            var length = await request.Body.ReadAtLeastAsync(body, body.Length, false, deadline.Token);
            if (length > MaxRequestBytes)
                return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            input = JsonSerializer.Deserialize<SubmissionRequest>(body.AsSpan(0, length), JsonOptions);
        }
        catch (JsonException)
        {
            return Results.BadRequest();
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return Results.StatusCode(StatusCodes.Status408RequestTimeout);
        }

        if (input is null || input.SubmissionId == Guid.Empty ||
            input.Message is not { Length: > 0 and <= FeedbackSubmission.MessageLimit } rawMessage ||
            string.IsNullOrWhiteSpace(rawMessage) || rawMessage.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t')) ||
            input.ReplyEmail is { Length: > FeedbackSubmission.EmailLimit })
            return Results.BadRequest();

        var email = input.ReplyEmail?.Trim();
        if (email?.Length == 0) email = null;
        if (email is not null && (!MailAddress.TryCreate(email, out var address) || address.Address != email))
            return Results.BadRequest();

        var now = clock.GetUtcNow();
        var submission = new FeedbackSubmission
        {
            Id = input.SubmissionId,
            Message = rawMessage.Trim(),
            ReplyEmail = email,
            ReceivedAt = now,
            NextNotificationAt = now,
        };

        try
        {
            db.Submissions.Add(submission);
            try
            {
                await db.SaveChangesAsync(cancellationToken);
            }
            catch (DbUpdateException error) when (error.InnerException is SqlException { Number: 2601 or 2627 })
            {
                // SQL Server's primary key arbitrates concurrent submissions across processes.
                var saved = await db.Submissions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == submission.Id, cancellationToken);
                if (saved is null) throw;
                if (saved.Message != submission.Message || saved.ReplyEmail != submission.ReplyEmail)
                    return Results.Conflict();
            }
            return Results.NoContent();
        }
        catch (Exception error) when (IsStorageFailure(error))
        {
            loggers.CreateLogger("Feedback").LogWarning("Feedback storage is unavailable.");
            return Unavailable(request.HttpContext.Response);
        }
    }

    private static async Task<IResult> ReadInbox(HttpRequest request, FeedbackSettings settings, FeedbackDbContext db,
        ILoggerFactory loggers, CancellationToken cancellationToken)
    {
        if (!settings.StorageConfigured) return Unavailable(request.HttpContext.Response);
        var page = 1;
        if (request.Query.TryGetValue("page", out var value) && (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out page) ||
            page < 1 || page >= int.MaxValue / PageSize)) return Results.BadRequest();

        List<FeedbackSubmission> rows;
        try
        {
            rows = await db.Submissions.AsNoTracking().OrderByDescending(row => row.ReceivedAt).ThenByDescending(row => row.Id)
                .Skip((page - 1) * PageSize).Take(PageSize + 1).ToListAsync(cancellationToken);
        }
        catch (Exception error) when (IsStorageFailure(error))
        {
            loggers.CreateLogger("Feedback").LogWarning("Feedback inbox storage is unavailable.");
            return Unavailable(request.HttpContext.Response);
        }

        var html = new StringBuilder("""
            <!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
            <title>FinancialPlanner feedback inbox</title>
            <style>body{max-width:44rem;margin:2rem auto;padding:0 1rem;font:1rem/1.5 system-ui;color:#172b2a}
            article{border-top:1px solid #b5c5c2;padding:1rem 0;overflow-wrap:anywhere}.message{white-space:pre-wrap}</style>
            <main><h1>Feedback inbox</h1>
            """);
        if (settings.Smtp is null) html.Append("<p>Notifications are queued until delivery is configured.</p>");
        if (rows.Count == 0) html.Append("<p>No submissions on this page.</p>");
        foreach (var row in rows.Take(PageSize))
        {
            var timestamp = row.ReceivedAt.ToString("yyyy-MM-dd HH:mm:ss 'UTC'", CultureInfo.InvariantCulture);
            var delivery = row.NotifiedAt.HasValue ? "Sent to relay" : row.NotificationAttempts > 0 ? "Pending retry" : "Queued";
            html.Append($"<article><h2>{timestamp}</h2><p>Notification: {delivery}</p>");
            if (row.ReplyEmail is not null) html.Append($"<p>Reply email: {HtmlEncoder.Default.Encode(row.ReplyEmail)}</p>");
            html.Append($"<p class=\"message\">{HtmlEncoder.Default.Encode(row.Message)}</p></article>");
        }
        if (page > 1 || rows.Count > PageSize)
        {
            html.Append("<nav aria-label=\"Inbox pages\">");
            if (page > 1) html.Append($"<p><a href=\"?page={page - 1}\">Newer submissions</a></p>");
            if (rows.Count > PageSize) html.Append($"<p><a href=\"?page={page + 1}\">Older submissions</a></p>");
            html.Append("</nav>");
        }
        return Results.Content(html.Append("</main></html>").ToString(), "text/html; charset=utf-8");
    }

    private static bool IsStorageFailure(Exception error)
    {
        // EF can wrap a provider connection failure in its execution strategy and during SaveChanges.
        while (error is (InvalidOperationException or DbUpdateException) && error.InnerException is { } cause)
            error = cause;

        return error is DbException or TimeoutException;
    }

    internal static IResult Unavailable(HttpResponse response)
    {
        response.Headers.RetryAfter = "30";
        return Results.Text("Feedback is temporarily unavailable. Please try again later.",
            statusCode: StatusCodes.Status503ServiceUnavailable);
    }
}
