-- Run in the migrated application database with both feedback writers and notification workers paused.
-- Set both names explicitly. Both catalogs must be on the same SQL Server instance.
DECLARE @LegacyDatabase sysname = NULL;
DECLARE @AppDatabase sysname = NULL;

SET NOCOUNT ON;
SET XACT_ABORT ON;
-- Required when inserting into the filtered notification index.
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;

IF @LegacyDatabase IS NULL OR @AppDatabase IS NULL OR @AppDatabase <> DB_NAME()
    THROW 50001, 'Set both database names and connect to the target application database.', 1;

IF OBJECT_ID(QUOTENAME(@LegacyDatabase) + N'.dbo.FeedbackSubmissions', 'U') IS NULL
    OR OBJECT_ID(N'dbo.PlannerFeedback', 'U') IS NULL
    THROW 50002, 'The legacy or migrated feedback table is missing or inaccessible.', 1;

DECLARE @LegacyTable nvarchar(300) = QUOTENAME(@LegacyDatabase) + N'.dbo.FeedbackSubmissions';
DECLARE @Copies int;

DECLARE @CopySql nvarchar(max) = N'
IF EXISTS (
    SELECT 1 FROM ' + @LegacyTable + N' AS old
    JOIN dbo.PlannerFeedback AS currentRow WITH (UPDLOCK, HOLDLOCK) ON currentRow.Id = old.Id
    WHERE EXISTS (
        SELECT CONVERT(varbinary(max), old.Message), CONVERT(varbinary(max), old.ReplyEmail), old.ReceivedAt,
            old.NextNotificationAt, old.NotifiedAt, old.NotificationAttempts
        EXCEPT
        SELECT CONVERT(varbinary(max), currentRow.Message), CONVERT(varbinary(max), currentRow.ReplyEmail), currentRow.ReceivedAt,
            currentRow.NextNotificationAt, currentRow.NotifiedAt, currentRow.NotificationAttempts
    )
)
    THROW 50003, ''A feedback ID has different content or delivery state in the target. Review before copying.'', 1;

INSERT INTO dbo.PlannerFeedback (Id, Message, ReplyEmail, ReceivedAt, NextNotificationAt, NotifiedAt, NotificationAttempts)
SELECT old.Id, old.Message, old.ReplyEmail, old.ReceivedAt, old.NextNotificationAt, old.NotifiedAt, old.NotificationAttempts
FROM ' + @LegacyTable + N' AS old
WHERE NOT EXISTS (SELECT 1 FROM dbo.PlannerFeedback AS currentRow WITH (UPDLOCK, HOLDLOCK) WHERE currentRow.Id = old.Id);
SET @Copies = @@ROWCOUNT;';

BEGIN TRY
    BEGIN TRANSACTION;
    EXEC sys.sp_executesql @CopySql, N'@Copies int OUTPUT', @Copies OUTPUT;
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;

SELECT @Copies AS CopiedRows;
