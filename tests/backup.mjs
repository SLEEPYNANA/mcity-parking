import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDB } from '../db.mjs';

const backup = fileURLToPath(new URL('../scripts/backup.mjs', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcity-recovery-test-'));
const source = path.join(dir, 'source.sqlite');
const encrypted = path.join(dir, 'snapshot.enc');
const restored = path.join(dir, 'restored.sqlite');
const scratch = path.join(dir, 'scratch');
fs.mkdirSync(scratch);
const env = { ...process.env, TMPDIR: scratch, BACKUP_KEY: randomBytes(32).toString('hex') };
const run = (mode, input, dest, overrides = {}) => spawnSync(process.execPath, [backup, mode, input, dest], {
  env: { ...env, ...overrides }, encoding: 'utf8', timeout: 15000,
});
const tables = {
  parking_registry: 'id',
  parking_archive: 'revision',
  parking_audit: 'id',
  parking_cases: 'id',
  parking_case_events: 'id',
};
const select = (db, table, field) => db.prepare('SELECT * FROM ' + table + ' ORDER BY ' + field).all();
const marker = 'Synthetic parking-incident rehearsal record';
const stamp = '2026-12-01T00:00:00.000Z';
const { db } = openDB(source);

try {
  db.prepare('INSERT INTO parking_registry VALUES (?, ?, ?, ?)').run('registry', JSON.stringify({ marker, spot: '1C', status: 'returned' }), 2, stamp);
  db.prepare('INSERT INTO parking_archive VALUES (?, ?, ?, ?, ?)').run(1, JSON.stringify({ marker, spot: '1C', status: 'pending' }), stamp, stamp, 'fixture');
  db.prepare('INSERT INTO parking_audit (revision, actor, action, spot_count, created_at) VALUES (?, ?, ?, ?, ?)').run(2, 'fixture', 'save', 1, stamp);
  db.prepare('INSERT INTO parking_cases VALUES (?, ?, ?, ?, ?, ?, ?)').run('case-test', '1C', '', 0, JSON.stringify({ marker, stage: 'Closed' }), 2, stamp);
  const event = db.prepare('INSERT INTO parking_case_events (case_id, revision, data, actor, created_at) VALUES (?, ?, ?, ?, ?)');
  event.run('case-test', 1, JSON.stringify({ marker, stage: 'Notice issued', temporarySpot: '4C' }), 'fixture', stamp);
  event.run('case-test', 2, JSON.stringify({ marker, stage: 'Closed', returned: true }), 'fixture', stamp);
  db.prepare('INSERT INTO auth_users VALUES (?, ?, ?, ?, ?, ?)').run('fixture', 'fixture@example.test', 'mock-hash', 'staff', 1, stamp);
  db.prepare('INSERT INTO auth_sessions VALUES (?, ?, ?)').run('fixture-session', 'fixture', 4102444800);
  db.exec('CREATE TABLE passkey_sessions(token_hash TEXT PRIMARY KEY REFERENCES auth_sessions(token_hash) ON DELETE CASCADE); CREATE TABLE passkey_pending(id TEXT PRIMARY KEY); CREATE TABLE passkey_challenges(id TEXT PRIMARY KEY); CREATE TABLE admin_passkeys(id TEXT PRIMARY KEY);');
  for (const [table, value] of [['passkey_sessions', 'fixture-session'], ['passkey_pending', 'fixture'], ['passkey_challenges', 'fixture'], ['admin_passkeys', 'fixture']]) {
    db.prepare('INSERT INTO ' + table + ' VALUES (?)').run(value);
  }
  let result = run('backup', source, encrypted);
  assert.equal(result.status, 0, result.stderr);
  const encryptedData = fs.readFileSync(encrypted);
  assert.equal(encryptedData.subarray(0, 8).toString(), 'MCITYBK1');
  assert(!encryptedData.includes(Buffer.from(marker)));
  assert.equal(fs.statSync(encrypted).mode & 0o777, 0o600);
  assert.notEqual(run('backup', source, encrypted).status, 0);
  assert.deepEqual(fs.readFileSync(encrypted), encryptedData);

  result = run('restore', encrypted, restored);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.statSync(restored).mode & 0o777, 0o600);
  const target = new DatabaseSync(restored);
  try {
    for (const [table, field] of Object.entries(tables)) assert.deepEqual(select(target, table, field), select(db, table, field), table);
    for (const table of ['auth_sessions', 'passkey_sessions', 'passkey_pending', 'passkey_challenges']) {
      assert.equal(target.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0, table);
    }
    assert.equal(target.prepare('SELECT count(*) AS n FROM auth_users').get().n, 1);
    assert.equal(target.prepare('SELECT count(*) AS n FROM admin_passkeys').get().n, 1);
    assert.throws(() => target.exec('DELETE FROM parking_archive'));
    assert.throws(() => target.exec('DELETE FROM parking_case_events'));
  } finally { target.close(); }
  assert.equal(db.prepare('SELECT count(*) AS n FROM auth_sessions').get().n, 1);
  const previous = fs.readFileSync(restored);
  assert.notEqual(run('restore', encrypted, restored).status, 0);
  assert.deepEqual(fs.readFileSync(restored), previous);

  const rejected = path.join(dir, 'rejected.sqlite');
  assert.notEqual(run('restore', encrypted, rejected, { BACKUP_KEY: randomBytes(32).toString('hex') }).status, 0);
  assert(!fs.existsSync(rejected));
  const corrupt = path.join(dir, 'corrupt.enc');
  const modified = Buffer.from(encryptedData);
  modified[modified.length - 17] ^= 1;
  fs.writeFileSync(corrupt, modified);
  assert.notEqual(run('restore', corrupt, rejected).status, 0);
  assert(!fs.existsSync(rejected));
  fs.writeFileSync(rejected + '-wal', 'fixture sidecar');
  assert.notEqual(run('restore', encrypted, rejected).status, 0);
  assert(!fs.existsSync(rejected));
  assert.equal(fs.readFileSync(rejected + '-wal', 'utf8'), 'fixture sidecar');
  assert.deepEqual(fs.readdirSync(scratch), []);
  assert(!fs.readdirSync(dir).some(name => name.startsWith('.mcity-output-')));
  console.log('PASS: authenticated backup and restore; all five parking tables, immutable history, session invalidation, rejection and cleanup.');
} finally {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
