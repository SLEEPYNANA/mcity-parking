// Go-live checklist for a hosted instance. Run it in the hosting shell as the app user:
//   node scripts/preflight.mjs
// It reads settings and the database but changes nothing. Exit code 1 means at least one FAIL.
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const env = process.env;
const results = [];
const check = (name, ok, advice, level = 'FAIL') => results.push({name, status: ok ? 'PASS' : level, advice: ok ? '' : advice});

check('NODE_ENV is production', env.NODE_ENV === 'production', 'Set NODE_ENV=production.');

let origin;
try { origin = new URL(env.APP_ORIGIN || ''); } catch {}
check('APP_ORIGIN is an HTTPS origin', origin && origin.protocol === 'https:' && origin.pathname === '/' && !env.APP_ORIGIN.endsWith('/'),
  'Set APP_ORIGIN to the exact public URL, e.g. https://your-app.fly.dev, with no trailing slash.');

const proxyModes = [env.CLIENT_IP_HEADER, env.TRUSTED_PROXY_IPS, env.TRUST_LOCAL_PROXY === '1' ? '1' : ''].filter(Boolean).length;
check('Exactly one proxy mode is set', proxyModes === 1,
  'Set CLIENT_IP_HEADER=fly-client-ip on Fly.io, or TRUSTED_PROXY_IPS / TRUST_LOCAL_PROXY=1 elsewhere. Without it every visitor shares one login limit.');

check('No setup key is configured', !env.AUTH_SETUP_TOKEN,
  'Remove AUTH_SETUP_TOKEN. Hosted administrators are created with scripts/user.mjs in the hosting shell.', 'WARN');

const dbPath = env.DATABASE_PATH || '';
check('DATABASE_PATH is absolute', path.isAbsolute(dbPath), 'Point DATABASE_PATH at the persistent volume, e.g. /app/storage/mcity.sqlite.');

let db;
try {
  fs.accessSync(path.dirname(dbPath), fs.constants.W_OK);
  check('Database folder is writable', true);
} catch {
  check('Database folder is writable', false, 'Run this as the app user, and check the volume is mounted at the database folder.');
}
if (fs.existsSync(dbPath)) {
  try { db = new DatabaseSync(dbPath, {readOnly: true}); } catch {}
}
check('Database exists', Boolean(db), 'Start the app once so it creates the database, then run this again.');

if (db) {
  const one = (sql, ...args) => { try { return db.prepare(sql).get(...args); } catch { return undefined; } };
  check('Database integrity check', one('PRAGMA quick_check')?.quick_check === 'ok', 'Restore from the last good backup before going live.');
  const admins = one("SELECT COUNT(*) AS n FROM auth_users WHERE role='admin' AND active=1")?.n || 0;
  check('At least one active administrator', admins > 0, 'Create one: node scripts/user.mjs add EMAIL admin (password via stdin).');
  check('Two or more administrators (recovery cover)', admins > 1, 'Add a second administrator so one lost device cannot lock everyone out.', 'WARN');
  if (origin) {
    const withKey = one("SELECT COUNT(DISTINCT u.id) AS n FROM auth_users u JOIN admin_passkeys p ON p.user_id=u.id WHERE u.role='admin' AND u.active=1 AND p.origin=?", origin.origin)?.n || 0;
    check('An administrator has an approved passkey for APP_ORIGIN', withKey > 0,
      'Sign in as the administrator, then approve the request ID with scripts/approve-passkey.mjs.');
  }
  const spots = one("SELECT data FROM parking_registry WHERE id='b2'")?.data;
  let filled = 0;
  try { filled = JSON.parse(spots).filter(s => s.resident || s.registration).length; } catch {}
  check('Register holds resident records', filled > 0, 'The register is blank. Import the live data (README: "Transfer the existing live data") before switching staff over.', 'WARN');
  db.close();
}

const backupDir = env.BACKUP_DIR;
const keyOk = /^[a-f0-9]{64}$/i.test(env.BACKUP_KEY || '');
check('Scheduled backups configured', Boolean(backupDir) && keyOk, 'Set BACKUP_DIR and a BACKUP_KEY secret of 64 hex characters (openssl rand -hex 32).');
if (backupDir && fs.existsSync(backupDir)) {
  const newest = fs.readdirSync(backupDir).filter(f => f.startsWith('mcity-auto-') && f.endsWith('.enc'))
    .map(f => fs.statSync(path.join(backupDir, f)).mtimeMs).sort((a, b) => b - a)[0];
  check('A backup was made in the last 26 hours', newest && Date.now() - newest < 26 * 3600e3,
    'Wait for the first scheduled backup (5 minutes after start), or run node scripts/backup-daily.mjs, and check the logs.', 'WARN');
} else if (backupDir) {
  check('A backup was made in the last 26 hours', false, 'No backups yet. The first runs 5 minutes after the app starts.', 'WARN');
}

for (const r of results) console.log(`${r.status.padEnd(4)}  ${r.name}${r.advice ? '\n      → ' + r.advice : ''}`);
const fails = results.filter(r => r.status === 'FAIL').length, warns = results.filter(r => r.status === 'WARN').length;
console.log(`\n${fails} failed, ${warns} warnings, ${results.length - fails - warns} passed.`);
process.exitCode = fails ? 1 : 0;
