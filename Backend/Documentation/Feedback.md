# Planner feedback operations

The footer posts to `POST /api/feedback` on the planner origin. A `204` confirms the SQL commit or an identical retry. Submissions are anonymous; there is no feedback login, inbox page or owner credential. Each saved message is delivered by email to the owner's relay-approved address.

## Provision before deploying the footer to production

The Azure pipeline publishes the static frontend to an IIS webroot with `robocopy /MIR`. Provision the ASP.NET Core API as a separately managed service outside that webroot. Keep the API listener private behind the same-origin proxy. Validate the proxy and service in a non-production environment before approving a merge, since the master pipeline deploys the footer.

The backend registers the submission route at startup. Feedback uses `AppDbContext` and the application's SQL Server connection. Without a configured planner origin or usable application database, the submission route returns a retryable `503`. The rest of the API can start without feedback settings. Supply these settings from the service's protected configuration. `__` represents the section separator in environment variables.

| Setting | Value |
| --- | --- |
| `Feedback__PublicOrigin` | Canonical planner origin, e.g. `https://planner.example.test`. Use HTTPS with the exact public host and no trailing slash or path. |
| `ConnectionStrings__DefaultConnection` | Existing application SQL Server connection. Use an explicit server and database name, encrypted transport and certificate validation. Grant the runtime identity read, insert and update access on `dbo.PlannerFeedback` in addition to existing app permissions. |
| `Feedback__Smtp__Host` | Owner-approved existing SMTP relay. Feedback stays queued while relay settings are absent, incomplete or invalid. |
| `Feedback__Smtp__Port` | STARTTLS relay port, default `587`. |
| `Feedback__Smtp__StartTls` | `true` by default. `false` is accepted only for a loopback sink in Development. Use STARTTLS for the relay. |
| `Feedback__Smtp__From` | Relay-authorized sender address. |
| `Feedback__Smtp__Recipient` | The owner-approved destination address, currently `help@moneystock.net`. |
| `Feedback__Smtp__Username`, `Feedback__Smtp__Password` | Relay credentials, if required. Configure both or omit both. |
| `Feedback__UseLoopbackForwardedFor` | Set to `true` only when a loopback proxy strips incoming `X-Feedback-Client-IP` and replaces it with the verified client IP. An absent, false or malformed value limits requests by the direct peer. |

Use a migration identity and the existing `AppDbContext` migration history (`__EFMigrationsHistory`). Set and verify `ConnectionStrings__DefaultConnection` for the migration process and run this from the repository root using EF CLI 8.

```powershell
dotnet ef database update --project Backend/FinancialPlanner.Backend.csproj --context AppDbContext
```

The migration creates `dbo.PlannerFeedback`. It also reconciles the older schema with the current app model. It renames the old savings and savings-growth columns in place, and supplies the model's `single` and homeowner defaults where those columns are missing. It stops if both names for either savings column exist or both are missing. For an existing catalog, verify that the history already includes `20250719120847_AddSuperannuationFields` and back it up before updating. If it is older or was created outside EF migrations, review the schema and upgrade separately first. In particular, the historical `20250714115758_SeparateAssetTypesWithPrecision` migration dropped `Assets`, so a catalog predating it needs a plan to preserve those values. Schema rollback for the feedback migration requires a verified backup. Any legacy `dbo.FeedbackSubmissions` table remains intact.

At the same-origin proxy, route precisely `POST /api/feedback` before the static IIS site's deny rules. Preserve the `Origin` request header and the backend status codes. For IIS ARR, install and enable ARR reverse proxy and use an `applicationHost.config` global rewrite scoped to the planner host and this method/path pair. Forward to a trusted HTTPS backend binding. Keep the site's existing denies in place for remaining `/api`, diagnostics, and health routes. Keep tracing of request and response bodies, auth headers, and HTTP caching disabled at every layer for the route. Verify responses carry `Cache-Control: no-store` on success, validation failure, and rate limits. Restrict the Cloudflare Tunnel/IIS ingress to trusted proxy traffic before deriving a client IP from the edge.

Requests must use the configured browser origin and JSON. The service allows eight attempts per five minutes per client (IPv6 `/64`) and 120 per five minutes across the backend process. Keep edge volume limits in place if deploying multiple replicas or seeing sustained abuse. The service does not persist IP addresses. Restrict direct access to the application database and backups, encrypt them at rest, and agree with the owner on retention and deletion before provisioning. Users can omit the reply email, and should omit financial and other sensitive information from the message.

## Move existing feedback

If an earlier build wrote feedback, identify its actual SQL server and catalog from the old `ConnectionStrings__Feedback` setting. The old table is `dbo.FeedbackSubmissions`, with its standalone migration recorded in `__FeedbackMigrationsHistory`. The new app uses `dbo.PlannerFeedback` and leaves the old database and history untouched. This applies even when both tables reside in the same database.

1. Back up both catalogs and verify the restore plan. Pause the old feedback routes and wait for any in-flight mail send to settle. Keep the new feedback routes and worker out of service until the copy is verified.
2. Apply the `AppDbContext` migration to the app catalog. For catalogs on the same SQL Server instance, set both catalog names in a private copy of [ImportLegacyFeedback.sql](ImportLegacyFeedback.sql) and run it while connected to the app catalog. Use a transfer identity with read access to the legacy table and read and insert access to the new table. The copy preserves IDs, UTC times, reply email and all delivery fields, reports only the copied count, and refuses a conflicting ID. Identical rows can be retried while delivery is paused.
3. Verify the counts and pending versus sent state on both sides before opening the new route and starting its notification worker. Preserve the old catalog under the approved retention policy. For separate SQL Server instances, approve a private transfer channel or restore a protected backup of the legacy catalog alongside the app catalog and use the same copy procedure. Staging, duplicate delivery decisions and any cross-instance transfer require operator approval.

## Notification recovery

Each saved row doubles as a durable queue item. The worker checks every 15 seconds. Each notice carries a fixed subject, the submitted message as plain text preserving its line breaks, and the optional reply address in the `Reply-To` header and a body footer; submitted text never appears in the subject, sender or recipient. Failed sends are retried with increasing delays up to one hour. When a worker stops mid-attempt, the claim expires after two minutes. Backend warnings indicate failures without quoting the request, addresses or relay response. After correcting the relay settings, restart the service. A restart retains the queue. SMTP delivery is at least once. A relay acceptance followed by a crash or database outage can repeat a feedback email.

## Local checks

The integration suite starts the actual backend over HTTPS, migrates uniquely named app databases on Windows SQL Server LocalDB, rehearses the legacy copy, and opens a loopback SMTP sink on a dynamic port. It uses synthetic messages and `planner-from@example.test` / `planner-owner@example.test`, with `Feedback__Smtp__StartTls=false` and `Feedback__PublicOrigin=https://planner.example.test`. The sink rejects the first send and records the retry after the backend restarts. The test tears down the processes, sink and synthetic databases. Install the .NET 8 runtime, EF CLI 8, a local ASP.NET development certificate, Node, SQL Server LocalDB and `sqlcmd` first.

```powershell
node --test Backend/Tests/feedback.test.mjs
npm run test:e2e --workspace Frontend -- feedback.spec.ts --reporter=list
```

For interactive local testing, set `Feedback__PublicOrigin=http://localhost:5173` (or the exact local Vite origin) and point `ConnectionStrings__DefaultConnection` at a disposable, migrated LocalDB database. Configure a loopback SMTP sink only when testing delivery. Start the backend using its HTTPS launch profile on port `60471`. Start Vite from the root with `npm run dev --workspace Frontend`. Vite proxies `/api` to that backend listener.
