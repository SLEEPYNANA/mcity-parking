import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDB} from '../db.mjs';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mcity-daily-test-'));
try{
 const source=path.join(dir,'source.sqlite'),dest=path.join(dir,'backups');
 fs.mkdirSync(dest,{mode:0o700});
 const {db}=openDB(source);db.exec("CREATE TABLE demo(value TEXT); INSERT INTO demo VALUES ('test');");db.close();
 const env={...process.env,DATABASE_PATH:source,BACKUP_DIR:dest,BACKUP_KEY:randomBytes(32).toString('hex'),BACKUP_RETENTION_DAYS:'30'};
 const old=path.join(dest,'mcity-auto-2020-01-01T00-00-00-000Z-'+randomUUID()+'.enc');
 const manual=path.join(dest,'manual.enc');
 for(const file of [old,manual]){fs.writeFileSync(file,'fixture');fs.utimesSync(file,1,1);}
 const run=e=>spawnSync(process.execPath,['scripts/backup-daily.mjs'],{env:e,encoding:'utf8'});
 let r=run({...env,BACKUP_KEY:''});assert.equal(r.status,1);assert.match(r.stdout,/backup_failed/);assert.ok(fs.existsSync(old));
 r=run(env);assert.equal(r.status,0,r.stderr+r.stdout);assert.match(r.stdout,/backup_completed/);assert.match(r.stdout,/backup_retention_completed/);
 assert.ok(!fs.existsSync(old));assert.ok(fs.existsSync(manual));
 const backups=fs.readdirSync(dest).filter(x=>x.startsWith('mcity-auto-'));assert.equal(backups.length,1);
 const encrypted=path.join(dest,backups[0]);assert.equal(fs.statSync(encrypted).mode&0o777,0o600);
 const restored=path.join(dir,'restored.sqlite');
 r=spawnSync(process.execPath,['scripts/backup.mjs','restore',encrypted,restored],{env,encoding:'utf8'});assert.equal(r.status,0,r.stderr);
 const check=new DatabaseSync(restored);assert.equal(check.prepare('SELECT value FROM demo').get().value,'test');check.close();
 console.log('PASS: daily backup, recovery, retention scope and failure reporting');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
