using System.Data.Common;
using System.Net;
using System.Net.Mail;
using System.Text.Json;
using System.Text.Json.Serialization;
using FinancialPlanner.Backend.Data;
using FinancialPlanner.Backend.Feedback;
using FinancialPlanner.Backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace FinancialPlanner.Backend.Controllers;

[ApiController]
[Route(FeedbackFeature.PublicPath)]
public class FeedbackController(
    [FromKeyedServices(FeedbackFeature.PrivateDatabase)] AppDbContext db,
    FeedbackSettings settings, TimeProvider clock, ILogger<FeedbackController> logger,
    IConfiguration configuration) : ControllerBase
{
    private const int MaxRequestBytes = 16 * 1024;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
    };

    private sealed record SubmissionRequest(Guid SubmissionId, string? Message, string? ReplyEmail);

    [HttpHead]
    [AllowAnonymous]
    public async Task<IActionResult> Readiness(CancellationToken cancellationToken)
    {
        var probePort = configuration["PlannerHosting:ProbePort"];
        var serverPort = HttpContext.Features.Get<IServerVariablesFeature>()?["SERVER_PORT"];
        if (!configuration.GetValue<bool>("PlannerHosting:SingleSite") ||
            !int.TryParse(probePort, out var port) || port is < 1 or > 65535 ||
            serverPort != probePort || HttpContext.Connection.LocalPort != port ||
            HttpContext.Connection.RemoteIpAddress is not { } peer ||
            !IPAddress.IsLoopback(peer.IsIPv4MappedToIPv6 ? peer.MapToIPv4() : peer))
            return EmptyStatus(StatusCodes.Status404NotFound);

        if (settings.PublicOrigin is null || !settings.StorageConfigured)
            return EmptyStatus(StatusCodes.Status503ServiceUnavailable);
        if (!string.Equals(Request.Headers.Origin, settings.PublicOrigin, StringComparison.Ordinal))
            return EmptyStatus(StatusCodes.Status403Forbidden);

        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            // Check the deployed table with the app identity, without reading feedback or writing a row.
            await db.FeedbackSubmissions.AnyAsync(deadline.Token);
            return NoContent();
        }
        catch (Exception error) when (IsStorageFailure(error) || error is OperationCanceledException)
        {
            return EmptyStatus(StatusCodes.Status503ServiceUnavailable);
        }
    }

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
