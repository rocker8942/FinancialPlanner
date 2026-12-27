using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace FinancialPlanner.Backend.Feedback;

public sealed class FeedbackDbContextFactory : IDesignTimeDbContextFactory<FeedbackDbContext>
{
    public FeedbackDbContext CreateDbContext(string[] args)
    {
        var builder = new DbContextOptionsBuilder<FeedbackDbContext>();
        FeedbackDbContext.Configure(builder, Environment.GetEnvironmentVariable("ConnectionStrings__Feedback") ?? "");
        return new FeedbackDbContext(builder.Options);
    }
}
