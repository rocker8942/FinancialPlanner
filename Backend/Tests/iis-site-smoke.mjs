import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

assert.ok(process.argv[2], 'Pass the staged IIS artifact directory.');
const root = resolve(process.argv[2]);
const logDirectory = join(tmpdir(), `iis-smoke-logs-${randomUUID()}`);
mkdirSync(logDirectory, { recursive: true });
const index = await readFile(join(root, 'wwwroot', 'index.html'), 'utf8');
const notFound = await readFile(join(root, 'wwwroot', '404.html'), 'utf8');
const entryAsset = index.match(/<script[^>]* src="(\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(entryAsset, 'Expected a root-relative Vite entry point.');

// An isolated Production process, using an OS-assigned port and no database or SMTP target.
const env = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(?:ASPNETCORE_|DOTNET_|FEEDBACK|CONNECTIONSTRINGS|JWT|PLANNERHOSTING|(?:SQL|SQLAZURE|MYSQL|CUSTOM)CONNSTR_)/i.test(key)));
const allowedOrigin = 'https://planner.example.test';
const app = spawn('dotnet', ['FinancialPlanner.Backend.dll', '--urls', 'http://127.0.0.1:0'], {
  cwd: root,
  env: {
    ...env,
    ASPNETCORE_ENVIRONMENT: 'Production',
    DOTNET_ENVIRONMENT: 'Production',
    PlannerHosting__SingleSite: 'true',
    Feedback__PublicOrigin: allowedOrigin,
    FINANCIALPLANNER_LOG_DIR: logDirectory,
  },
});
const closed = once(app, 'close');
let output = '';
app.stdout.on('data', data => { output += data; });
app.stderr.on('data', data => { output += data; });

try {
  let origin;
  for (let attempt = 0; attempt < 300 && app.exitCode === null && app.signalCode === null; attempt++) {
    origin = output.match(/Now listening on: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    if (origin) break;
    await delay(100);
  }
  assert.ok(origin, 'The published ASP.NET Core host did not start on loopback.');
  async function request(path, options) {
    return fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(5000), ...options });
  }

  for (const path of ['/', '/kr/retirementplanner']) {
    const res = await request(path);
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), index, path);
    assert.match(res.headers.get('content-security-policy') ?? '', /connect-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  }
  const head = await request('/kr/retirementplanner', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  const script = await request(entryAsset);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type') ?? '', /javascript/);
  assert.deepEqual(Buffer.from(await script.arrayBuffer()), await readFile(join(root, 'wwwroot', entryAsset.slice(1))));

  const api = await request('/api/feedback', { method: 'POST', headers: { Origin: allowedOrigin } });
  assert.equal(api.status, 503, 'Feedback must report unavailable without a configured database.');
  assert.equal(api.headers.get('cache-control'), 'no-store');
  assert.match(api.headers.get('content-type') ?? '', /text\/plain/);
  assert.match(await api.text(), /Feedback is temporarily unavailable/);
  const wrongOrigin = await request('/api/feedback', { method: 'POST', headers: { Origin: 'https://other.example.test' } });
  assert.equal(wrongOrigin.status, 403);
  assert.equal(wrongOrigin.headers.get('cache-control'), 'no-store');
  assert.equal((await request('/api/feedback')).status, 405);
  assert.equal((await request('/api/feedback', { method: 'HEAD', headers: { Origin: allowedOrigin } })).status, 405);

  for (const path of ['/api', '/API/unknown', '/api/feedback/missing', '/api/financialplan']) {
    const res = await request(path);
    assert.equal(res.status, 404, path);
    assert.equal(await res.text(), '', path);
  }
  for (const path of ['/assets/missing.js', '/assets/missing', '/assets/app.js.map', '/.env', '/health', '/diagnostics/ping']) {
    const res = await request(path);
    assert.equal(res.status, 404, path);
    assert.equal(await res.text(), notFound, path);
  }
  // The published host must emit a representative diagnostic into the bounded NLog file.
  const logFile = join(logDirectory, `retire-${new Date().toISOString().slice(0, 10)}.log`);
  let logLines = '';
  for (let attempt = 0; attempt < 20 && !logLines.includes('Now listening on:'); attempt++) {
    try { logLines = await readFile(logFile, 'utf8'); } catch { }
    await delay(500);
  }
  assert.match(logLines, /\|INFO\|Microsoft\.Hosting\.Lifetime\|Now listening on:/,
    'The published host did not record a lifetime diagnostic in the NLog file.');

  console.log('Published site passed SPA, asset, feedback, unknown API and missing-file checks.');
} finally {
  app.kill();
  await closed;
  rmSync(logDirectory, { recursive: true, force: true });
}
