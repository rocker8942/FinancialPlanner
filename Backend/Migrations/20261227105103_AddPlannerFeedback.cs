using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FinancialPlanner.Backend.Migrations
{
    /// <inheritdoc />
    public partial class AddPlannerFeedback : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "dbo");

            // The historical SQL migrations lagged behind the existing AppDbContext profile model.
            // Preserve balances and accommodate databases already reconciled to the current column names.
            migrationBuilder.Sql("""
                IF (IIF(COL_LENGTH('dbo.FinancialProfiles', 'FinancialAssets') IS NULL, 0, 1)
                  + IIF(COL_LENGTH('dbo.FinancialProfiles', 'Savings') IS NULL, 0, 1)) <> 1
                    THROW 50010, 'Expected exactly one of FinancialAssets and Savings. Review the app schema.', 1;

                IF (IIF(COL_LENGTH('dbo.FinancialProfiles', 'FinancialAssetGrowthRate') IS NULL, 0, 1)
                  + IIF(COL_LENGTH('dbo.FinancialProfiles', 'SavingsGrowthRate') IS NULL, 0, 1)) <> 1
                    THROW 50011, 'Expected exactly one of FinancialAssetGrowthRate and SavingsGrowthRate. Review the app schema.', 1;

                IF COL_LENGTH('dbo.FinancialProfiles', 'Savings') IS NULL
                    EXEC sp_rename N'dbo.FinancialProfiles.FinancialAssets', N'Savings', N'COLUMN';
                IF COL_LENGTH('dbo.FinancialProfiles', 'SavingsGrowthRate') IS NULL
                    EXEC sp_rename N'dbo.FinancialProfiles.FinancialAssetGrowthRate', N'SavingsGrowthRate', N'COLUMN';

                IF COL_LENGTH('dbo.FinancialProfiles', 'IsHomeowner') IS NULL
                    ALTER TABLE dbo.FinancialProfiles ADD IsHomeowner bit NOT NULL DEFAULT (1);
                IF COL_LENGTH('dbo.FinancialProfiles', 'RelationshipStatus') IS NULL
                    ALTER TABLE dbo.FinancialProfiles ADD RelationshipStatus nvarchar(max) NOT NULL DEFAULT (N'single');
                """);

            migrationBuilder.CreateTable(
                name: "PlannerFeedback",
                schema: "dbo",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Message = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    ReplyEmail = table.Column<string>(type: "nvarchar(254)", maxLength: 254, nullable: true),
                    ReceivedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    NextNotificationAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    NotifiedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    NotificationAttempts = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlannerFeedback", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PlannerFeedback_NextNotificationAt",
                schema: "dbo",
                table: "PlannerFeedback",
                column: "NextNotificationAt",
                filter: "[NextNotificationAt] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_PlannerFeedback_ReceivedAt_Id",
                schema: "dbo",
                table: "PlannerFeedback",
                columns: new[] { "ReceivedAt", "Id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            throw new NotSupportedException("This migration preserves application and feedback data. Restore a verified backup to roll back the schema.");
        }
    }
}
