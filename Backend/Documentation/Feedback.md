# Planner feedback operations

The footer posts to `POST /api/feedback` on the planner origin. A `204` confirms the SQL commit or an identical retry. `GET /api/feedback/owner/inbox` is a standalone, paginated HTML inbox with no analytics or external assets. Sign in with the username `owner` and the separate owner credential. Enter it in the browser prompt over HTTPS and use a private browser session on a shared machine.

## Provision before deploying the footer to production

The Azure pipeline publishes the static frontend to an IIS webroot with `robocopy /MIR`. Provision the ASP.NET Core API as a separately managed service outside that webroot. Keep the API listener private behind the same-origin proxy. Validate the proxy and service in a non-production environment before approving a merge, since the master pipeline deploys the footer.

The backend registers both routes at startup. Without a configured planner origin and dedicated feedback SQL connection, the submission route returns a retryable `503`. The inbox returns a retryable `503` when the service has no owner credential configured or when an authenticated owner cannot reach storage. The rest of the API can start without feedback settings. Supply these settings from the service's protected configuration. `__` represents the section separator in environment variables.

| Setting | Value |
| --- | --- |
| `Feedback__PublicOrigin` | Canonical planner origin, e.g. `https://planner.example.test`. Use HTTPS with the exact public host and no trailing slash or path. |
| `Feedback__OwnerPassword` | Owner-only Base64URL secret generated from 32 random bytes with no padding (43 characters). Required for the inbox and notification delivery. Rotate via protected configuration and restart the backend. |
| `ConnectionStrings__Feedback` | SQL Server connection with an explicit server and database name, encrypted transport and certificate validation. Use a private feedback database and a restricted runtime identity that can read, insert and update `dbo.FeedbackSubmissions`. |
| `Feedback__Smtp__Host` | Owner-approved existing SMTP relay. Feedback stays queued while relay settings are absent, incomplete or invalid. |
| `Feedback__Smtp__Port` | STARTTLS relay port, default `587`. |
| `Feedback__Smtp__StartTls` | `true` by default. `false` is accepted only for a loopback sink in Development. Use STARTTLS for the relay. |
| `Feedback__Smtp__From` | Relay-authorized sender address. |
| `Feedback__Smtp__Recipient` | The owner-approved destination address. |
| `Feedback__Smtp__Username`, `Feedback__Smtp__Password` | Relay credentials, if required. Configure both or omit both. |
| `Feedback__UseLoopbackForwardedFor` | Set to `true` only when a loopback proxy strips incoming `X-Feedback-Client-IP` and replaces it with the verified client IP. An absent, false or malformed value limits requests by the direct peer. |

Use a migration identity to provision the table and the separate `__FeedbackMigrationsHistory` history. Set `ConnectionStrings__Feedback` for the migration process and run this from the repository root using EF CLI 8.

```powershell
dotnet ef database update --project Backend/FinancialPlanner.Backend.csproj --context FeedbackDbContext
```

At the same-origin proxy, route precisely `POST /api/feedback` and `GET /api/feedback/owner/inbox` before the static IIS site's deny rules. Preserve the `Origin` and `Authorization` request headers, the owner's `page` query parameter, and the backend status and `WWW-Authenticate` response. For IIS ARR, install and enable ARR reverse proxy and use an `applicationHost.config` global rewrite scoped to the planner host and these two method/path pairs. Forward to a trusted HTTPS backend binding. Keep the site's existing denies in place for remaining `/api`, diagnostics, and health routes. Keep tracing of request and response bodies, auth headers, and HTTP caching disabled at every layer for both routes. Verify responses carry `Cache-Control: no-store` on success, validation failure, rate limits, and the inbox challenge. Restrict the Cloudflare Tunnel/IIS ingress to trusted proxy traffic before deriving a client IP from the edge.

Requests must use the configured browser origin and JSON. The service allows eight attempts per five minutes per client (IPv6 `/64`) and 120 per five minutes across the backend process. The inbox has a separate request limit. Keep edge volume limits in place if deploying multiple replicas or seeing sustained abuse. The service does not persist IP addresses. Restrict direct access to the database and backups, encrypt them at rest, and agree with the owner on retention and deletion before provisioning. The text and reply email are stored only in the feedback database and its backups. Users can omit the reply email, and should omit financial and other sensitive information from the message.

## Notification recovery

Each saved row doubles as a durable queue item. The worker checks every 15 seconds. Failed sends are retried with increasing delays up to one hour. When a worker stops mid-attempt, the claim expires after two minutes. The private inbox shows queued items, pending retries, and items accepted by the SMTP relay. Backend warnings indicate failures without quoting the request, addresses or relay response. After correcting the relay settings or credentials, restart the service and watch the inbox state. A restart retains the queue. SMTP delivery is at least once. A relay acceptance followed by a crash or database outage can repeat the generic notification. Each notice contains only a fixed subject, a short prompt and the inbox URL.

## Local checks

The integration suite starts the actual backend over HTTPS, migrates a uniquely named database on Windows SQL Server LocalDB, and opens a loopback SMTP sink on a dynamic port. It uses synthetic messages, a fresh credential and `planner-from@example.test` / `planner-owner@example.test`, with `Feedback__Smtp__StartTls=false` and `Feedback__PublicOrigin=https://planner.example.test`. The sink rejects the first send and records the retry after the backend restarts. The test tears down the process, sink and synthetic database. Install the .NET 8 runtime, EF CLI 8, a local ASP.NET development certificate, Node and SQL Server LocalDB first.

```powershell
node --test Backend/Tests/feedback.test.mjs
npm run test:e2e --workspace Frontend -- feedback.spec.ts --reporter=list
```

For interactive local testing, set `Feedback__PublicOrigin=http://localhost:5173` (or the exact local Vite origin) and point `ConnectionStrings__Feedback` at a disposable, migrated LocalDB database. Set an owner credential to open the inbox, and configure a loopback SMTP sink only when testing delivery. Start the backend using its HTTPS launch profile on port `60471`. Start Vite from the root with `npm run dev --workspace Frontend`. Vite proxies `/api` to that backend listener.
