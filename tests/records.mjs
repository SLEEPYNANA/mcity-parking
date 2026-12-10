import {revokePasskeys} from '../passkeys.mjs';
import {enrolAndLogin} from './passkey-fixture.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createApp} from '../server.mjs';import {addUser} from '../auth.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mcity-records-'));
const origin='http://localhost:3000';const {server,db}=createApp({dbPath:path.join(dir,'test.sqlite'),origin,production:false});
await addUser(db,'staff@example.test','synthetic-password-only','staff');
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
let cookie='';async function request(route,method='GET',body){return fetch(base+route,{method,headers:{origin,'content-type':'application/json',cookie},...(body?{body:JSON.stringify(body)}:{})});}
try{
 const login=await enrolAndLogin(db,base,origin,'staff@example.test','synthetic-password-only');assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
 const first=await(await request('/api/registry')).json();const edited=structuredClone(first);edited.spots[0].notes='Synthetic edit';
 assert.equal((await request('/api/registry','PUT',edited)).status,200);
 assert.equal((await request('/api/registry','PUT',edited)).status,409);
 const archive=await(await request('/api/archives/1')).json();assert.equal(archive.spots[0].notes,'');
 assert.throws(()=>db.exec('DELETE FROM parking_archive'));
 const current=await(await request('/api/registry')).json();assert.equal(current.spots[0].notes,'Synthetic edit');
 assert.equal((await request('/api/registry','PUT',{...current,spots:current.spots.slice(1)})).status,400);
 const incident={revision:0,affectedSpot:'1C',rego:'TEST-001',reportedDate:'2026-11-19',stage:'Notice issued',noticeDate:'2026-11-19',nextCheck:'2026-11-20',temporarySpot:'4C',temporaryConfirmed:true};
 assert.equal((await request('/api/cases/a','PUT',incident)).status,200);
 assert.equal((await request('/api/cases/b','PUT',{...incident,affectedSpot:'2C'})).status,409);
 assert.equal((await request('/api/cases/a','PUT',incident)).status,409);
 assert.equal((await request('/api/cases/a','PUT',{...incident,revision:1,stage:'Closed',residentReturned:true})).status,200);
 assert.equal((await request('/api/cases/b','PUT',{...incident,affectedSpot:'2C'})).status,200);
 const location='Unnumbered space beside the B2 lift';
 const unnumbered={...incident,affectedSpot:'5C',temporarySpot:location};
 assert.equal((await request('/api/cases/c','PUT',unnumbered)).status,200);
 const savedCases=await(await request('/api/cases')).json();
 assert.ok(savedCases.cases.some(c=>c.affectedSpot==='5C'&&c.temporarySpot===location));
 assert.equal((await request('/api/cases/d','PUT',{...unnumbered,affectedSpot:'6C',temporarySpot:location.toLowerCase()})).status,409);
 const history=await(await request('/api/cases/a/history')).json();assert.equal(history.history.length,2);assert.throws(()=>db.exec('DELETE FROM parking_case_events'));
 console.log('PASS: staff save, archive preservation, stale revisions, register validation, incident conflict, closure/release and immutable incident history.');
 revokePasskeys(db,'staff@example.test');
 assert.equal((await request('/api/registry')).status,401);
 assert.equal((await request('/auth/login','POST',{email:'staff@example.test',password:'synthetic-password-only'})).status,401);
}finally{await new Promise(r=>server.close(r));db.close();fs.rmSync(dir,{recursive:true,force:true});}
