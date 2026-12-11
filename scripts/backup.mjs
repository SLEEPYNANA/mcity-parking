import { DatabaseSync, backup } from 'node:sqlite';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const magic = Buffer.from('MCITYBK1');
const ivBytes = 12;
const tagBytes = 16;
const headerBytes = magic.length + ivBytes;
const parkingTables = ['parking_registry', 'parking_archive', 'parking_audit', 'parking_cases', 'parking_case_events', 'auth_users', 'auth_sessions'];

function exists(filename) {
  try { fs.lstatSync(filename); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

function syncFile(filename) {
  const fd = fs.openSync(filename, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

async function encrypt(source, target, key, workdir) {
  const snapshot = path.join(workdir, 'snapshot.sqlite');
  const db = new DatabaseSync(source, { readOnly: true });
  try { await backup(db, snapshot); } finally { db.close(); }
  const iv = randomBytes(ivBytes);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: tagBytes });
  cipher.setAAD(magic);
  fs.writeFileSync(target, Buffer.concat([magic, iv]), { flag: 'wx', mode: 0o600 });
  await pipeline(fs.createReadStream(snapshot), cipher, fs.createWriteStream(target, { flags: 'a' }));
  fs.appendFileSync(target, cipher.getAuthTag());
}

async function decrypt(source, target, key) {
  const fd = fs.openSync(source, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const header = Buffer.alloc(headerBytes);
    const tag = Buffer.alloc(tagBytes);
    if (size <= headerBytes + tagBytes ||
        fs.readSync(fd, header, 0, header.length, 0) !== header.length ||
        !header.subarray(0, magic.length).equals(magic) ||
        fs.readSync(fd, tag, 0, tag.length, size - tag.length) !== tag.length) {
      throw Error('Invalid backup format');
    }
    const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(magic.length), { authTagLength: tagBytes });
    decipher.setAAD(magic);
    decipher.setAuthTag(tag);
    await pipeline(
      fs.createReadStream(source, { fd, autoClose: false, start: header.length, end: size - tag.length - 1 }),
      decipher,
      fs.createWriteStream(target, { flags: 'wx', mode: 0o600 }),
    );
  } finally { fs.closeSync(fd); }
}

function verifyAndClearSessions(filename) {
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE;');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
    if (!parkingTables.every(table => tables.has(table))) throw Error('Not an M-City database');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').get()) throw Error('Database integrity check failed');
    db.exec('BEGIN');
    try {
      for (const table of ['passkey_sessions', 'passkey_challenges', 'passkey_pending', 'auth_sessions']) {
        if (tables.has(table)) db.exec('DELETE FROM ' + table);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  } finally { db.close(); }
}

async function main() {
  process.umask(0o077);
  const [mode, input, output, ...extra] = process.argv.slice(2);
  if (!['backup', 'restore'].includes(mode) || !input || !output || extra.length) {
    throw Error('Usage: node scripts/backup.mjs backup|restore INPUT OUTPUT');
  }
  if (!/^[a-f0-9]{64}$/i.test(process.env.BACKUP_KEY || '')) throw Error('BACKUP_KEY must contain 32 random bytes encoded as hex');
  const source = path.resolve(input);
  const target = path.resolve(output);
  if (source === target || exists(target)) throw Error('Refusing to overwrite an existing path');
  if (!fs.statSync(source).isFile()) throw Error('Input must be a regular file');
  if (mode === 'restore' && ['-wal', '-shm', '-journal'].some(suffix => exists(target + suffix))) {
    throw Error('Restore target has existing SQLite sidecars; choose an empty destination');
  }

  const key = Buffer.from(process.env.BACKUP_KEY, 'hex');
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcity-backup-'));
  let outputTemp;
  try {
    // A sibling directory lets us publish the completed file atomically without clobbering.
    outputTemp = fs.mkdtempSync(path.join(path.dirname(target), '.mcity-output-'));
    const pending = path.join(outputTemp, 'complete');
    if (mode === 'backup') await encrypt(source, pending, key, workdir);
    else {
      const restored = path.join(workdir, 'restore.sqlite');
      await decrypt(source, restored, key);
      verifyAndClearSessions(restored);
      fs.copyFileSync(restored, pending, fs.constants.COPYFILE_EXCL);
    }
    fs.chmodSync(pending, 0o600);
    syncFile(pending);
    fs.linkSync(pending, target);
    console.log(mode + ' completed');
  } finally {
    key.fill(0);
    fs.rmSync(workdir, { recursive: true, force: true });
    if (outputTemp) fs.rmSync(outputTemp, { recursive: true, force: true });
  }
}

try { await main(); }
catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
