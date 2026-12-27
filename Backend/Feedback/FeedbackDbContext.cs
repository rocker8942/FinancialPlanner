using Microsoft.EntityFrameworkCore;

namespace FinancialPlanner.Backend.Feedback;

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

public sealed class FeedbackDbContext(DbContextOptions<FeedbackDbContext> options) : DbContext(options)
{
    public DbSet<FeedbackSubmission> Submissions => Set<FeedbackSubmission>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var submissions = modelBuilder.Entity<FeedbackSubmission>().ToTable("FeedbackSubmissions");
        submissions.Property(row => row.Id).ValueGeneratedNever();
        submissions.Property(row => row.Message).HasMaxLength(FeedbackSubmission.MessageLimit);
        submissions.Property(row => row.ReplyEmail).HasMaxLength(FeedbackSubmission.EmailLimit);
        submissions.HasIndex(row => new { row.ReceivedAt, row.Id });
        submissions.HasIndex(row => row.NextNotificationAt).HasFilter("[NextNotificationAt] IS NOT NULL");
    }

    public static void Configure(DbContextOptionsBuilder options, string connectionString) => options
        .UseSqlServer(connectionString, sql => sql.MigrationsHistoryTable("__FeedbackMigrationsHistory"))
        // Report operation failures with application-owned messages. Provider error details can contain row values.
        .ConfigureWarnings(warnings => warnings.Ignore(
            Microsoft.EntityFrameworkCore.Diagnostics.RelationalEventId.CommandError,
            Microsoft.EntityFrameworkCore.Diagnostics.CoreEventId.SaveChangesFailed,
            Microsoft.EntityFrameworkCore.Diagnostics.CoreEventId.QueryIterationFailed));
}
