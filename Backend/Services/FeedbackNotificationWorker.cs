using System.Net;
using System.Net.Mail;
using FinancialPlanner.Backend.Data;
using FinancialPlanner.Backend.Feedback;
using Microsoft.EntityFrameworkCore;

namespace FinancialPlanner.Backend.Services;

internal interface IFeedbackMailer
{
    Task SendAsync(string message, string? replyEmail, CancellationToken cancellationToken);
}

internal sealed class FeedbackSmtpMailer(FeedbackSettings settings) : IFeedbackMailer
{
    // Fixed subject. Submitted text only ever reaches the body or a validated Reply-To.
    private const string Subject = "New FinancialPlanner feedback";

    public async Task SendAsync(string message, string? replyEmail, CancellationToken cancellationToken)
    {
        var smtp = settings.Smtp!;
        var body = NormalizeBreaks(replyEmail is null ? message : $"{message}\r\n\r\nReply to: {replyEmail}");
        using var mailMessage = new MailMessage(smtp.From, smtp.Recipient, Subject, body);
        // Stored addresses were validated on submission; TryCreate only guards rows imported from a legacy catalog.
        if (replyEmail is not null && MailAddress.TryCreate(replyEmail, out var replyTo))
            mailMessage.ReplyToList.Add(replyTo);
        using var client = new SmtpClient(smtp.Host, smtp.Port)
        {
            EnableSsl = smtp.StartTls,
            Credentials = smtp.Username is null ? null : new NetworkCredential(smtp.Username, smtp.Password),
        };
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(15));
        await client.SendMailAsync(mailMessage, deadline.Token);
    }

    // Submitted messages may contain LF or CR breaks, and SMTP DATA requires CRLF.
    private static string NormalizeBreaks(string text) =>
        text.Replace("\r\n", "\n").Replace('\r', '\n').Replace("\n", "\r\n");
}

internal sealed class FeedbackNotificationDelivery([FromKeyedServices(FeedbackFeature.PrivateDatabase)] AppDbContext db,
    IFeedbackMailer mailer, TimeProvider clock,
    ILogger<FeedbackNotificationDelivery> logger)
{
    internal async Task<bool> DeliverNextAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var due = db.FeedbackSubmissions.Where(row => row.NextNotificationAt <= now);
        var submission = await due.OrderBy(row => row.NextNotificationAt).Select(row => new
        {
            row.Id,
            row.Message,
            row.ReplyEmail,
            row.NotificationAttempts,
            row.NextNotificationAt,
        }).FirstOrDefaultAsync(cancellationToken);
        if (submission is null) return false;

        var leaseUntil = now.AddMinutes(2);
        var claimed = await due.Where(row => row.Id == submission.Id && row.NextNotificationAt == submission.NextNotificationAt)
            .ExecuteUpdateAsync(update => update
                .SetProperty(row => row.NextNotificationAt, leaseUntil)
                .SetProperty(row => row.NotificationAttempts, row => row.NotificationAttempts + 1), cancellationToken);
        if (claimed == 0) return true;

        DateTimeOffset? sentAt = null;
        DateTimeOffset? retryAt = null;
        try
        {
            await mailer.SendAsync(submission.Message, submission.ReplyEmail, cancellationToken);
            sentAt = clock.GetUtcNow();
        }
        catch (Exception) when (!cancellationToken.IsCancellationRequested)
        {
            var delay = Math.Min(60, 1 << Math.Min(6, submission.NotificationAttempts));
            retryAt = clock.GetUtcNow().AddMinutes(delay);
            logger.LogWarning("Feedback notification could not reach the relay. A retry is scheduled.");
        }

        await db.FeedbackSubmissions.Where(row => row.Id == submission.Id && row.NextNotificationAt == leaseUntil)
            .ExecuteUpdateAsync(update => update.SetProperty(row => row.NotifiedAt, sentAt)
                .SetProperty(row => row.NextNotificationAt, retryAt), cancellationToken);
        return true;
    }
}

internal sealed class FeedbackNotificationWorker(IServiceScopeFactory scopeFactory, ILogger<FeedbackNotificationWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        do
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var delivery = scope.ServiceProvider.GetRequiredService<FeedbackNotificationDelivery>();
                for (var i = 0; i < 10 && await delivery.DeliverNextAsync(stoppingToken); i++) { }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Feedback notification queue is unavailable. The worker will retry.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
