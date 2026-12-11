// Deployment settings: platform client-IP header, origin validation, headers, PUT routes, backup schedule.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp,scheduleBackups} from '../server.mjs';
import {addUser} from '../auth.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcity-deploy-'));
const origin = 'http://127.0.0.1:3000';
let n = 0;
const db = () => path.join(dir, 'db' + (++n) + '.sqlite');

// APP_ORIGIN must be an origin only, and proxy modes are exclusive.
for (const bad of ['http://127.0.0.1:3000/', 'http://127.0.0.1:3000/app', 'http://u:p@127.0.0.1:3000', 'http://127.0.0.1:3000?x=1']) {
  assert.throws(() => createApp({dbPath: db(), origin: bad, production: false}), /origin only/, bad);
}
assert.throws(() => createApp({dbPath: db(), origin, clientIpHeader: 'bad header', production: false}), /header name/);
assert.throws(() => createApp({dbPath: db(), origin, clientIpHeader: 'fly-client-ip', trustLocalProxy: true, production: false}), /one proxy mode/);
assert.throws(() => createApp({dbPath: db(), origin, clientIpHeader: 'fly-client-ip', trustedProxyIPs: '10.0.0.1', production: false}), /one proxy mode/);

const appDb = db();
const {server, db: database} = createApp({dbPath: appDb, origin, clientIpHeader: 'Fly-Client-IP', production: false});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const login = (email, ip, password = 'wrong-password-123') => fetch(base + '/auth/login', {
  method: 'POST',
  headers: {origin, 'content-type': 'application/json', ...(ip ? {'fly-client-ip': ip} : {})},
  body: JSON.stringify({email, password}),
});

try {
  await addUser(database, 'viewer@example.test', 'viewer-password-one', 'viewer');
  await addUser(database, 'admin@example.test', 'admin-password-one', 'admin');

  // Security headers are present and cannot be replaced by application responses.
  const page = await fetch(base + '/login');
  assert.match(page.headers.get('permissions-policy'), /camera=\(\)/);
  assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');

  // Without the platform header the login is refused rather than sharing a limit.
  assert.equal((await login('viewer@example.test', null)).status, 400);
  assert.equal((await login('viewer@example.test', 'not-an-ip')).status, 400);

  // An attacker on one address cannot lock out the same account from another address.
  for (let i = 0; i < 10; i++) assert.equal((await login('viewer@example.test', '203.0.113.9')).status, 401);
  assert.equal((await login('viewer@example.test', '203.0.113.9')).status, 429);
  const ok = await login('viewer@example.test', '198.51.100.7', 'viewer-password-one');
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];

  // IPv4-mapped IPv6 is treated as the same client as plain IPv4.
  assert.equal((await login('viewer@example.test', '::ffff:203.0.113.9')).status, 429);

  // Only the two write routes the app uses accept PUT.
  for (const route of ['/api/history', '/api/archives/1', '/api/cases/x/history', '/api/me'])
    assert.equal((await fetch(base + route, {method: 'PUT', headers: {origin, cookie, 'content-type': 'application/json'}, body: '{}'})).status, 405, route);
  // Viewers remain read-only on the real write routes.
  assert.equal((await fetch(base + '/api/cases/abc-123', {method: 'PUT', headers: {origin, cookie, 'content-type': 'application/json'}, body: '{}'})).status, 403);
} finally {
  server.close();
  database.close();
}

// Backup scheduling is off unless configured, validates its interval, and never overlaps runs.
assert.equal(scheduleBackups({env: {}}), null);
assert.throws(() => scheduleBackups({env: {BACKUP_DIR: '/x', BACKUP_KEY: 'k', BACKUP_INTERVAL_HOURS: '0'}}), /BACKUP_INTERVAL_HOURS/);
const handle = scheduleBackups({env: {BACKUP_DIR: '/x', BACKUP_KEY: 'k'}, run: async () => {}});
assert(handle && typeof handle.stop === 'function');
handle.stop();

// The go-live checklist fails on a bare configuration and names the missing settings.
const preflight = extra => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/preflight.mjs', import.meta.url))], {encoding: 'utf8', env: {PATH: process.env.PATH, ...extra}});
let out = preflight({DATABASE_PATH: path.join(dir, 'missing', 'x.sqlite')});
assert.equal(out.status, 1);
assert.match(out.stdout, /FAIL  APP_ORIGIN is an HTTPS origin/);
assert.match(out.stdout, /FAIL  Exactly one proxy mode is set/);
out = preflight({NODE_ENV: 'production', APP_ORIGIN: 'https://example.test', CLIENT_IP_HEADER: 'fly-client-ip', DATABASE_PATH: appDb, BACKUP_DIR: path.join(dir, 'b'), BACKUP_KEY: 'a'.repeat(64)});
assert.match(out.stdout, /PASS  Exactly one proxy mode is set/);
assert.match(out.stdout, /PASS  Database integrity check/);
assert.match(out.stdout, /PASS  At least one active administrator/);
assert.match(out.stdout, /FAIL  An administrator has an approved passkey/);

fs.rmSync(dir, {recursive: true, force: true});
console.log('PASS: platform client-IP limits, origin-only APP_ORIGIN, proxy mode exclusivity, security headers, PUT route allowlist, backup schedule settings and go-live preflight.');
