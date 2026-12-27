namespace FinancialPlanner.Backend.Models;

public sealed class FeedbackSubmission
{
    public const int MessageLimit = 2000;
    public const int EmailLimit = 254;

    public Guid Id { get; init; }
    public required string Message { get; init; }
    public string? ReplyEmail { get; init; }
    public DateTimeOffset ReceivedAt { get; init; }
    public DateTimeOffset? NextNotificationAt { get; set; }
    public DateTimeOffset? NotifiedAt { get; set; }
    public int NotificationAttempts { get; set; }
}
