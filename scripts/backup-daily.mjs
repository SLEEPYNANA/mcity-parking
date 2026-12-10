import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const pattern=/^mcity-auto-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9-]{36}\.enc$/;
const log=(event,details={})=>console.log(JSON.stringify({type:'security_event',event,time:new Date().toISOString(),...details}));
let stage='configuration',temp;
try{
 process.umask(0o077);
 const source=process.env.DATABASE_PATH,configured=process.env.BACKUP_DIR;
 if(!source||!configured||!path.isAbsolute(source)||!path.isAbsolute(configured))throw Error('Absolute paths required');
 if(!/^[a-f0-9]{64}$/i.test(process.env.BACKUP_KEY||''))throw Error('Invalid key');
 const days=Number(process.env.BACKUP_RETENTION_DAYS||30);
 if(!Number.isInteger(days)||days<1||days>3650||!fs.statSync(source).isFile())throw Error('Invalid configuration');
 fs.mkdirSync(configured,{recursive:true,mode:0o700});
 const dir=fs.realpathSync(configured);
 if(fs.statSync(dir).mode&0o077)throw Error('Private directory required');
 const volume=fs.statfsSync(source);
 if(volume.blocks>0 && volume.bavail/volume.blocks<=0.2) {
   log('database_disk_low',{availableBytes:volume.bavail*volume.bsize});
 }
 stage='backup';
 const name='mcity-auto-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID()+'.enc';
 temp=path.join(dir,'.'+name+'.partial');
 const target=path.join(dir,name);
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('./backup.mjs',import.meta.url)),'backup',source,temp],{stdio:'ignore',timeout:1800000});
 if(result.error||result.status!==0)throw Error('Backup failed');
 const fd=fs.openSync(temp,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 fs.linkSync(temp,target);fs.unlinkSync(temp);temp=undefined;
 log('backup_completed',{bytes:fs.statSync(target).size,backup:name});
 stage='retention';
 let deleted=0;const cutoff=Date.now()-days*86400000;
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
 if(!entry.isFile()||!pattern.test(entry.name)||entry.name===name)continue;
 const filename=path.join(dir,entry.name),info=fs.lstatSync(filename);
 if(info.isFile()&&info.mtimeMs<cutoff){fs.unlinkSync(filename);deleted++;}
 }
 log('backup_retention_completed',{deleted,retentionDays:days});
}catch{if(temp){try{fs.unlinkSync(temp);}catch{}}log('backup_failed',{stage});process.exitCode=1;}
