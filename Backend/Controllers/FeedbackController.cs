using System.Data.Common;
using System.Globalization;
using System.Net.Mail;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using FinancialPlanner.Backend.Data;
using FinancialPlanner.Backend.Feedback;
using FinancialPlanner.Backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace FinancialPlanner.Backend.Controllers;

[ApiController]
[Route(FeedbackFeature.PublicPath)]
public class FeedbackController(
    [FromKeyedServices(FeedbackFeature.PrivateDatabase)] AppDbContext db,
    FeedbackSettings settings, TimeProvider clock, ILogger<FeedbackController> logger) : ControllerBase
{
    private const int MaxRequestBytes = 16 * 1024;
    private const int PageSize = 25;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
    };

    private sealed record SubmissionRequest(Guid SubmissionId, string? Message, string? ReplyEmail);

    [HttpPost]
    [AllowAnonymous]
    [EnableRateLimiting(FeedbackFeature.SubmissionLimit)]
    public async Task<IActionResult> Submit(CancellationToken cancellationToken)
    {
        if (settings.PublicOrigin is null)
            return await UnavailableAsync();
        if (!string.Equals(Request.Headers.Origin, settings.PublicOrigin, StringComparison.Ordinal))
            return EmptyStatus(StatusCodes.Status403Forbidden);
        if (!settings.StorageConfigured)
            return await UnavailableAsync();
        if (!Request.HasJsonContentType())
            return EmptyStatus(StatusCodes.Status415UnsupportedMediaType);
        if (Request.ContentLength > MaxRequestBytes)
            return EmptyStatus(StatusCodes.Status413PayloadTooLarge);

        var body = new byte[MaxRequestBytes + 1];
        SubmissionRequest? input;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            // Bound body reads and reject unknown fields without reflecting submitted values in errors.
            var length = await Request.Body.ReadAtLeastAsync(body, body.Length, false, deadline.Token);
            if (length > MaxRequestBytes)
                return EmptyStatus(StatusCodes.Status413PayloadTooLarge);
            input = JsonSerializer.Deserialize<SubmissionRequest>(body.AsSpan(0, length), JsonOptions);
        }
        catch (JsonException)
        {
            return EmptyStatus(StatusCodes.Status400BadRequest);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return EmptyStatus(StatusCodes.Status408RequestTimeout);
        }

        if (input is null || input.SubmissionId == Guid.Empty ||
            input.Message is not { Length: > 0 and <= FeedbackSubmission.MessageLimit } rawMessage ||
            string.IsNullOrWhiteSpace(rawMessage) || rawMessage.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t')) ||
            input.ReplyEmail is { Length: > FeedbackSubmission.EmailLimit })
            return EmptyStatus(StatusCodes.Status400BadRequest);

        var email = input.ReplyEmail?.Trim();
        if (email?.Length == 0) email = null;
        if (email is not null && (!MailAddress.TryCreate(email, out var address) || address.Address != email))
            return EmptyStatus(StatusCodes.Status400BadRequest);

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
            db.FeedbackSubmissions.Add(submission);
            try
            {
                await db.SaveChangesAsync(cancellationToken);
            }
            catch (DbUpdateException error) when (error.InnerException is SqlException { Number: 2601 or 2627 })
            {
                // SQL Server's primary key arbitrates concurrent submissions across processes.
                var saved = await db.FeedbackSubmissions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == submission.Id, cancellationToken);
                if (saved is null) throw;
                if (saved.Message != submission.Message || saved.ReplyEmail != submission.ReplyEmail)
                    return EmptyStatus(StatusCodes.Status409Conflict);
            }
            return NoContent();
        }
        catch (Exception error) when (IsStorageFailure(error))
        {
            logger.LogWarning("Feedback storage is unavailable.");
            return await UnavailableAsync();
        }
    }

    [HttpGet(FeedbackFeature.InboxRoute)]
    [Authorize(Policy = FeedbackOwnerAuthentication.SchemeName)]
    [EnableRateLimiting(FeedbackFeature.InboxLimit)]
    public async Task<IActionResult> ReadInbox(CancellationToken cancellationToken)
    {
        if (!settings.StorageConfigured) return await UnavailableAsync();
        var page = 1;
        if (Request.Query.TryGetValue("page", out var value) && (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out page) ||
            page < 1 || page >= int.MaxValue / PageSize)) return EmptyStatus(StatusCodes.Status400BadRequest);

        List<FeedbackSubmission> rows;
        try
        {
            rows = await db.FeedbackSubmissions.AsNoTracking().OrderByDescending(row => row.ReceivedAt).ThenByDescending(row => row.Id)
                .Skip((page - 1) * PageSize).Take(PageSize + 1).ToListAsync(cancellationToken);
        }
        catch (Exception error) when (IsStorageFailure(error))
        {
            logger.LogWarning("Feedback inbox storage is unavailable.");
            return await UnavailableAsync();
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
        return Content(html.Append("</main></html>").ToString(), "text/html; charset=utf-8");
    }

    private static bool IsStorageFailure(Exception error)
    {
        // EF can wrap a provider connection failure in its execution strategy and during SaveChanges.
        while (error is (InvalidOperationException or DbUpdateException) && error.InnerException is { } cause)
            error = cause;

        return error is DbException or TimeoutException;
    }

    private async Task<IActionResult> UnavailableAsync()
    {
        await FeedbackFeature.WriteUnavailableAsync(Response);
        return new EmptyResult();
    }

    private IActionResult EmptyStatus(int statusCode)
    {
        Response.StatusCode = statusCode;
        return new EmptyResult();
    }
}
