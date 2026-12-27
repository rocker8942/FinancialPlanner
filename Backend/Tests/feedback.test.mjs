// Exercises the deployed entry point, SQL Server migration, and a loopback SMTP sink.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const backend = fileURLToPath(new URL('../', import.meta.url));
const database = `FinancialPlannerFeedbackTest_${randomUUID().replaceAll('-', '')}`;
const previousAppMigration = '20250719120847_AddSuperannuationFields';
const origin = 'https://planner.example.test';
const ownerPassword = randomBytes(32).toString('base64url');
const owner = `Basic ${Buffer.from(`owner:${ownerPassword}`).toString('base64')}`;
const baseEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(feedback(__|:)|connectionstrings(__|:)(defaultconnection|feedback)$)/i.test(key))),
  ASPNETCORE_ENVIRONMENT: 'Development',
  DOTNET_ENVIRONMENT: 'Development',
  ConnectionStrings__DefaultConnection: '',
  'Logging__LogLevel__Microsoft.Hosting.Lifetime': 'Information',
};
const env = {
  ...baseEnv,
  ConnectionStrings__DefaultConnection: `Server=(localdb)\\MSSQLLocalDB;Database=${database};Integrated Security=true;TrustServerCertificate=true`,
  Feedback__PublicOrigin: origin,
  Feedback__OwnerPassword: ownerPassword,
  Feedback__UseLoopbackForwardedFor: 'true',
  Feedback__Smtp__Host: '127.0.0.1',
  Feedback__Smtp__From: 'planner-from@example.test',
  Feedback__Smtp__Recipient: 'planner-owner@example.test',
  Feedback__Smtp__StartTls: 'false',
  Feedback__Smtp__Username: '',
  Feedback__Smtp__Password: '',
};
const inbox = '/api/feedback/owner/inbox';
const messages = [];
const recipients = [];
const connections = new Set();
let attempted = 0;
let rejectNextMessage = false;
let app;
let baseUrl;
let appOutput = '';
let migrationAttempted = false;

const smtp = createServer(socket => {
  connections.add(socket);
  socket.once('close', () => connections.delete(socket));
  socket.on('error', () => socket.destroy());
  let buffer = '';
  let data = null;
  socket.setEncoding('utf8');
  socket.write('220 local feedback test sink\r\n');
  socket.on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\r\n')) {
      const end = buffer.indexOf('\r\n');
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (data !== null) {
        if (line === '.') {
          attempted++;
          if (rejectNextMessage) {
            rejectNextMessage = false;
            socket.write('451 synthetic temporary mail failure\r\n');
          } else {
            messages.push(data.join('\r\n'));
            socket.write('250 stored in local sink\r\n');
          }
          data = null;
        } else data.push(line);
      } else if (/^(EHLO|HELO) /i.test(line)) socket.write('250 local test sink\r\n');
      else if (/^MAIL FROM:/i.test(line)) socket.write('250 ok\r\n');
      else if (/^RCPT TO:/i.test(line)) {
        recipients.push(line);
        socket.write('250 ok\r\n');
      } else if (line === 'DATA') {
        data = [];
        socket.write('354 end with a dot\r\n');
      } else if (line === 'QUIT') socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
});

async function startApp(settings = env) {
  app = spawn('dotnet', ['bin/Debug/net8.0/FinancialPlanner.Backend.dll', '--urls', 'https://127.0.0.1:0'], { cwd: backend, env: settings });
  baseUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Backend did not listen in time.')), 30000);
    app.stdout.on('data', chunk => {
      appOutput += chunk.toString();
      const url = /Now listening on: (https:\/\/127\.0\.0\.1:\d+)/.exec(chunk.toString())?.[1];
      if (url) {
        clearTimeout(timer);
        resolve(url);
      }
    });
    app.stderr.on('data', chunk => { appOutput += chunk.toString(); });
    app.once('error', error => { clearTimeout(timer); reject(error); });
    app.once('exit', code => { clearTimeout(timer); reject(new Error(`Backend exited with code ${code}.\n${appOutput}`)); });
  });
}

async function stopApp() {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const exit = once(app, 'exit');
  app.kill();
  await exit;
}

function http(path, { method = 'GET', body, headers } = {}) {
  return new Promise((resolve, reject) => {
    // The test process connects only to the Kestrel loopback listener it just created.
    const req = request(baseUrl + path, { method, headers, rejectUnauthorized: false }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.setTimeout(10000, () => req.destroy(new Error('HTTP test request timed out.')));
    req.on('error', reject);
    req.end(body);
  });
}

function submit(payload, suppliedOrigin = origin, clientIp = '192.0.2.1') {
  return http('/api/feedback', {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json', Origin: suppliedOrigin, 'X-Feedback-Client-IP': clientIp },
  });
}

function postJson(path, payload) {
  return http(path, { method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } });
}

function openInbox(authorization = owner) {
  return http(inbox, { headers: { Authorization: authorization } });
}

function assertUnavailable(reply) {
  assert.equal(reply.status, 503);
  assert.equal(reply.headers['cache-control'], 'no-store');
  assert.equal(reply.headers['referrer-policy'], 'no-referrer');
  assert.equal(reply.headers['retry-after'], '30');
  assert.equal(reply.body, 'Feedback is temporarily unavailable. Please try again later.');
}

function runDatabaseCommand(settings, action, ...args) {
  execFileSync('dotnet', ['ef', 'database', action, '--context', 'AppDbContext', '--no-build', ...args], {
    cwd: backend, stdio: 'inherit', env: settings,
  });
}

function querySql(catalog, statement) {
  const result = spawnSync('sqlcmd', ['-S', '(localdb)\\MSSQLLocalDB', '-d', catalog, '-E', '-C', '-b', '-h', '-1', '-W'],
    { input: `SET NOCOUNT ON;\n${statement}\nGO\n`, encoding: 'utf8' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout.trim();
}

async function waitForInbox(predicate, timeoutMs, intervalMs) {
  const deadline = Date.now() + timeoutMs;
  do {
    const result = await openInbox();
    if (predicate(result)) return result;
    await delay(intervalMs);
  } while (Date.now() < deadline);
  assert.fail(`Inbox did not reach the expected state.\n${appOutput}`);
}

before(async () => {
  assert.equal(process.platform, 'win32', 'The feedback integration suite requires SQL Server LocalDB on Windows.');
  const listening = once(smtp, 'listening');
  smtp.listen(0, '127.0.0.1');
  await listening;
  env.Feedback__Smtp__Port = String(smtp.address().port);
  execFileSync('dotnet', ['build', 'FinancialPlanner.Backend.csproj', '--nologo', '-v:q'], { cwd: backend, stdio: 'inherit', env });
  migrationAttempted = true;
  runDatabaseCommand(env, 'update');
  await startApp();
});

after(async () => {
  await stopApp();
  for (const socket of connections) socket.destroy();
  if (smtp.listening) await new Promise(resolve => smtp.close(resolve));
  if (migrationAttempted) runDatabaseCommand(env, 'drop', '--force');
});

test('concurrent retries save once, inbox is private, and mail recovers after restart', { timeout: 125000 }, async () => {
  rejectNextMessage = true;
  const payload = { submissionId: randomUUID(), message: 'Private feedback <script>example</script>', replyEmail: 'visitor@example.test' };
  const responses = await Promise.all(Array.from({ length: 4 }, () => submit(payload)));
  assert.deepEqual(responses.map(res => res.status), [204, 204, 204, 204]);
  assert.ok(responses.every(res => res.headers['cache-control'] === 'no-store' && res.body === ''));
  assert.equal((await submit({ ...payload, message: 'Different payload' })).status, 409);
  assert.equal((await http('/api/feedback')).status, 405);

  const anonymous = await http(inbox);
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.headers['www-authenticate'], /^Basic /);
  assert.equal(anonymous.headers['cache-control'], 'no-store');
  assert.doesNotMatch(anonymous.body, /Private feedback|visitor@example\.test/);
  assert.equal((await openInbox('Basic ' + Buffer.from('other:' + ownerPassword).toString('base64'))).status, 401);
  assert.equal((await openInbox('Bearer public-account-token')).status, 401);

  const retained = await waitForInbox(res => res.status === 200 && res.body.includes('Pending retry'), 22000, 2000);
  assert.equal(retained.headers['cache-control'], 'no-store');
  assert.equal(retained.headers['referrer-policy'], 'no-referrer');
  assert.equal(retained.body.match(/Private feedback/g)?.length, 1);
  assert.match(retained.body, /Private feedback &lt;script&gt;example&lt;\/script&gt;/);
  assert.match(retained.body, /visitor@example\.test/);
  assert.match(retained.body, /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC/);
  assert.equal(messages.length, 0);

  await stopApp();
  await startApp();
  assert.equal((await submit(payload)).status, 204);
  const recovered = await waitForInbox(res => res.status === 200 && res.body.includes('Sent to relay'), 88000, 4000);
  assert.equal(recovered.body.match(/Private feedback/g)?.length, 1);
  assert.equal(attempted, 2);
  assert.equal(messages.length, 1);
  assert.ok(recipients.every(line => /<planner-owner@example\.test>/i.test(line)));
  const decodedMail = messages[0].replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  assert.match(decodedMail, /New FinancialPlanner feedback/);
  assert.match(decodedMail, /https:\/\/planner\.example\.test\/api\/feedback\/owner\/inbox/);
  assert.doesNotMatch(decodedMail, /Private feedback|visitor@example\.test/);
  assert.doesNotMatch(appOutput, /Private feedback|visitor@example\.test/);
});

test('input limits, origin checks and per-client throttling fail without echoing input', async () => {
  await stopApp();
  await startApp();
  const input = { submissionId: randomUUID(), message: ' ', replyEmail: null };
  const post = (overrides) => submit({ ...input, ...overrides });
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ message: 'x'.repeat(2001) })).status, 400);
  assert.equal((await post({ message: 'Valid text', replyEmail: 'a'.repeat(250) + '@example.test' })).status, 400);
  assert.equal((await post({ message: 'Valid text', replyEmail: 'not-an-email' })).status, 400);
  const unknown = await post({ message: 'Valid text', savings: 'never_echo_this_plan_value' });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body, '');
  assert.equal((await post({ message: 'x'.repeat(17000) })).status, 413);
  assert.equal((await submit({ ...input, message: 'Cross-origin text' }, 'https://different.example.test')).status, 403);
  const accepted = await post({ message: '한'.repeat(2000) });
  assert.equal(accepted.status, 204);
  const throttled = await post({ message: 'Extra attempt' });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers['cache-control'], 'no-store');
  assert.equal(throttled.body, '');
  const html = (await openInbox()).body;
  assert.doesNotMatch(html, /Cross-origin text|never_echo_this_plan_value|Extra attempt/);
  assert.doesNotMatch(appOutput, /never_echo_this_plan_value/);

  // Requests above one client's allowance do not drain the shared budget.
  for (let count = 0; count < 120; count++) {
    assert.equal((await post({})).status, 429);
  }
  for (let count = 0; count < 112; count++) {
    assert.equal((await submit(input, origin, `192.0.2.${count + 2}`)).status, 400);
  }
  assert.equal((await submit(input, origin, '192.0.2.114')).status, 429);
});

test('a missing SQL catalog in Production returns private 503s and the same submission can be retried', { timeout: 50000 }, async () => {
  await stopApp();
  const outageDatabase = `${database}_Outage`;
  const settings = {
    ...Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('Feedback__Smtp__'))),
    ASPNETCORE_ENVIRONMENT: 'Production',
    DOTNET_ENVIRONMENT: 'Production',
    ConnectionStrings__DefaultConnection: env.ConnectionStrings__DefaultConnection.replace(database, outageDatabase),
  };
  const payload = { submissionId: randomUUID(), message: 'Private outage retry', replyEmail: 'outage-reply@example.test' };
  let createAttempted = false;
  try {
    const productionLogStart = appOutput.length;
    await startApp(settings);
    const replies = await Promise.all([submit(payload), openInbox()]);
    assert.match(appOutput.slice(productionLogStart), /Hosting environment: Production/);
    assert.deepEqual(replies.map(reply => reply.status), [503, 503]);
    for (const reply of replies) assertUnavailable(reply);
    assert.doesNotMatch(appOutput.slice(productionLogStart), /Private outage retry|outage-reply@example\.test/);

    createAttempted = true;
    runDatabaseCommand(settings, 'update');
    const deadline = Date.now() + 20000;
    let retry;
    do {
      retry = await submit(payload);
      if (retry.status !== 503) break;
      await delay(5000);
    } while (Date.now() < deadline);
    assert.equal(retry.status, 204);
    assert.equal((await submit(payload)).status, 204);
    const saved = await openInbox();
    assert.equal(saved.status, 200);
    assert.equal(saved.body.match(/<article>/g)?.length, 1);
    assert.match(saved.body, /Private outage retry/);
    assert.match(saved.body, /outage-reply@example\.test/);
  } finally {
    await stopApp();
    if (createAttempted) runDatabaseCommand(settings, 'drop', '--force');
  }
});

test('Production starts and keeps feedback and legacy routes available without feedback settings', async () => {
  await stopApp();
  const settings = { ...baseEnv, ASPNETCORE_ENVIRONMENT: 'Production', DOTNET_ENVIRONMENT: 'Production' };
  await startApp(settings);
  const payload = { submissionId: randomUUID(), message: 'Draft during setup' };
  assertUnavailable(await submit(payload));
  const unconfiguredInbox = await http(inbox);
  assertUnavailable(unconfiguredInbox);
  assert.equal(unconfiguredInbox.headers['www-authenticate'], undefined);
  const legacy = await http('/api/financialplan');
  assert.equal(legacy.status, 401);
  assert.match(legacy.headers['www-authenticate'], /^Bearer/);
  assert.equal(legacy.headers['referrer-policy'], undefined);

  await stopApp();
  await startApp({ ...settings, Feedback__PublicOrigin: origin, Feedback__OwnerPassword: ownerPassword,
    ConnectionStrings__DefaultConnection: 'invalid application SQL connection string' });
  assert.equal((await submit(payload, 'https://different.example.test')).status, 403);
  assertUnavailable(await submit(payload));
  assert.equal((await http(inbox)).status, 401);
  assertUnavailable(await openInbox());
});

test('Production without enabled loopback forwarding starts and limits by the direct peer', async () => {
  const settings = { ...baseEnv, ASPNETCORE_ENVIRONMENT: 'Production', DOTNET_ENVIRONMENT: 'Production' };
  for (const value of [undefined, 'false', 'yes']) {
    await stopApp();
    await startApp(value === undefined ? settings : { ...settings, Feedback__UseLoopbackForwardedFor: value });
    const payload = { submissionId: randomUUID(), message: 'Direct-peer limit during setup' };
    for (let client = 1; client <= 8; client++) {
      assertUnavailable(await submit(payload, origin, `192.0.2.${client}`));
    }
    const throttled = await submit(payload, origin, '192.0.2.9');
    assert.equal(throttled.status, 429);
    assert.equal(throttled.headers['cache-control'], 'no-store');
    assert.equal(throttled.headers['referrer-policy'], 'no-referrer');
    assertUnavailable(await http(inbox));

    for (const path of ['/api/financialplan', '/api/financialprofile']) {
      const legacy = await http(path);
      assert.equal(legacy.status, 401);
      assert.match(legacy.headers['www-authenticate'], /^Bearer/);
      assert.equal(legacy.headers['referrer-policy'], undefined);
    }
  }
});

test('message-only feedback is saved with the origin and private SQL configured and an incomplete relay stays idle', async () => {
  await stopApp();
  const settings = {
    ...baseEnv,
    ConnectionStrings__DefaultConnection: env.ConnectionStrings__DefaultConnection.replace(database, `${database}_Setup`),
    Feedback__PublicOrigin: origin,
    Feedback__Smtp__Host: env.Feedback__Smtp__Host,
    Feedback__Smtp__StartTls: 'false',
    Feedback__Smtp__From: env.Feedback__Smtp__From,
    Feedback__Smtp__Port: 'invalid port',
  };
  try {
    runDatabaseCommand(settings, 'update');
    await startApp(settings);
    const payload = { submissionId: randomUUID(), message: 'Message-only setup check' };
    assertUnavailable(await openInbox());
    assert.equal((await submit(payload)).status, 204);
    assert.equal((await submit(payload)).status, 204);

    await stopApp();
    const sinkAttempts = attempted;
    await startApp({ ...settings, Feedback__OwnerPassword: ownerPassword });
    const saved = await openInbox();
    assert.equal(saved.status, 200);
    assert.equal(saved.headers['cache-control'], 'no-store');
    assert.equal(saved.body.match(/<article>/g)?.length, 1);
    assert.match(saved.body, /Message-only setup check/);
    assert.match(saved.body, /Notifications are queued until delivery is configured/);
    assert.match(saved.body, /Notification: Queued/);
    assert.doesNotMatch(saved.body, /Reply email:/);
    assert.equal(attempted, sinkAttempts);
  } finally {
    await stopApp();
    runDatabaseCommand(settings, 'drop', '--force');
  }
});

test('AppDbContext upgrades old planner records and imports sent and pending feedback from a separate catalog', { timeout: 60000 }, async () => {
  await stopApp();
  const upgraded = `${database}_Upgrade`;
  const legacy = `${database}_Legacy`;
  const settings = {
    ...baseEnv,
    ConnectionStrings__DefaultConnection: env.ConnectionStrings__DefaultConnection.replace(database, upgraded),
    Feedback__PublicOrigin: origin,
    Feedback__OwnerPassword: ownerPassword,
  };
  const account = { email: 'existing-planner-user@example.test', password: randomUUID() };
  const pendingId = randomUUID();
  const sentId = randomUUID();
  let legacyCreated = false;
  try {
    runDatabaseCommand(settings, 'update', previousAppMigration);
    await startApp(settings);
    assert.equal((await postJson('/api/auth/register', { ...account, confirmPassword: account.password, name: 'Existing user' })).status, 200);
    const pendingTable = await submit({ submissionId: pendingId, message: 'Submit before migration' });
    assertUnavailable(pendingTable);
    assertUnavailable(await openInbox());
    await stopApp();

    querySql(upgraded, `
      INSERT INTO dbo.FinancialProfiles (UserId, FinancialAssets, FinancialAssetGrowthRate, Salary, Expenses, CurrentAge, DeathAge, InflationRate)
      SELECT Id, 76543.21, 0.032145, 86000.00, 32100.00, 48, 96, 0.025 FROM dbo.Users WHERE Email = N'${account.email}';`);
    runDatabaseCommand(settings, 'update');
    assert.equal(querySql(upgraded, `SELECT CONCAT(Savings, '|', SavingsGrowthRate, '|', RelationshipStatus, '|', IsHomeowner) FROM dbo.FinancialProfiles;`),
      '76543.21|0.032145|single|1');
    querySql('master', `CREATE DATABASE [${legacy}];`);
    legacyCreated = true;
    querySql(legacy, `
      CREATE TABLE dbo.FeedbackSubmissions (Id uniqueidentifier PRIMARY KEY, Message nvarchar(2000) NOT NULL,
        ReplyEmail nvarchar(254) NULL, ReceivedAt datetimeoffset NOT NULL, NextNotificationAt datetimeoffset NULL,
        NotifiedAt datetimeoffset NULL, NotificationAttempts int NOT NULL);
      INSERT INTO dbo.FeedbackSubmissions VALUES
        ('${pendingId}', N'Legacy pending message', N'legacy-reply@example.test', '2025-07-20T10:00:00+00:00', '2025-07-20T10:15:00+00:00', NULL, 3),
        ('${sentId}', N'Legacy sent message', NULL, '2025-07-20T10:01:00+00:00', NULL, '2025-07-20T10:02:00+00:00', 1);`);

    const copy = readFileSync(new URL('../Documentation/ImportLegacyFeedback.sql', import.meta.url), 'utf8')
      .replace('@LegacyDatabase sysname = NULL', `@LegacyDatabase sysname = N'${legacy}'`)
      .replace('@AppDatabase sysname = NULL', `@AppDatabase sysname = N'${upgraded}'`);
    assert.equal(querySql(upgraded, copy), '2');
    assert.equal(querySql(upgraded, copy), '0');
    const rowState = `SELECT CONCAT(Id, '|', Message, '|', ReplyEmail, '|', ReceivedAt, '|', NextNotificationAt, '|', NotifiedAt, '|', NotificationAttempts)`;
    assert.equal(querySql(upgraded, `${rowState} FROM dbo.PlannerFeedback ORDER BY Id;`),
      querySql(legacy, `${rowState} FROM dbo.FeedbackSubmissions ORDER BY Id;`));
    querySql(legacy, `UPDATE dbo.FeedbackSubmissions SET Message = N'legacy sent message' WHERE Id = '${sentId}';`);
    assert.throws(() => querySql(upgraded, copy), /A feedback ID has different content or delivery state/);
    assert.equal(querySql(upgraded, `SELECT Message FROM dbo.PlannerFeedback WHERE Id = '${sentId}';`), 'Legacy sent message');
    querySql(legacy, `UPDATE dbo.FeedbackSubmissions SET Message = N'Legacy sent message' WHERE Id = '${sentId}';`);

    const sendsBefore = messages.length;
    await startApp({ ...env, ...settings });
    const login = await postJson('/api/auth/login', account);
    assert.equal(login.status, 200);
    const profile = await http('/api/financialprofile', { headers: { Authorization: `Bearer ${JSON.parse(login.body).token}` } });
    assert.equal(profile.status, 200);
    assert.equal(JSON.parse(profile.body).savings, 76543.21);
    assert.equal(JSON.parse(profile.body).expenses, 32100);
    assert.equal((await submit({ submissionId: pendingId, message: 'Legacy pending message', replyEmail: 'legacy-reply@example.test' })).status, 204);
    const inboxAfter = await waitForInbox(reply => reply.body.match(/Sent to relay/g)?.length === 2, 22000, 2000);
    assert.match(inboxAfter.body, /Legacy pending message/);
    assert.match(inboxAfter.body, /Legacy sent message/);
    assert.equal(inboxAfter.body.match(/<article>/g)?.length, 2);
    assert.equal(messages.length, sendsBefore + 1);
    assert.equal(querySql(legacy, 'SELECT COUNT(*) FROM dbo.FeedbackSubmissions;'), '2');
  } finally {
    await stopApp();
    if (legacyCreated) querySql('master', `DROP DATABASE [${legacy}];`);
    runDatabaseCommand(settings, 'drop', '--force');
  }
});
