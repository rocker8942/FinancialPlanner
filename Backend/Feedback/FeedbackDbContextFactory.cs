using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace FinancialPlanner.Backend.Feedback;

public sealed class FeedbackDbContextFactory : IDesignTimeDbContextFactory<FeedbackDbContext>
{
    public FeedbackDbContext CreateDbContext(string[] args)
    {
        var builder = new DbContextOptionsBuilder<FeedbackDbContext>();
        var connection = FeedbackDbContext.ReadConnectionString(Environment.GetEnvironmentVariable("ConnectionStrings__Feedback"));
        FeedbackDbContext.Configure(builder, connection);
        return new FeedbackDbContext(builder.Options);
    }
}
