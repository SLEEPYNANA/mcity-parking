import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createApp} from '../server.mjs';import {addUser} from '../auth.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mcity-auth-'));const origin='http://127.0.0.1:3000',setupToken='test-only-setup-key-32-characters-long';const {server,db}=createApp({dbPath:path.join(dir,'test.sqlite'),origin,setupToken,production:false});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
async function request(route,method='GET',body,cookie,sendOrigin=true){return fetch(base+route,{method,redirect:'manual',headers:{...(sendOrigin?{origin}:{}),'content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});}const cookieOf=r=>r.headers.get('set-cookie')?.split(';')[0];
try{assert.equal((await request('/')).status,303);assert.equal((await request('/register-data.js')).status,303);assert.equal((await fetch(base+'/api/registry',{headers:{'oai-authenticated-user-id':'spoof'}})).status,401);
assert.equal((await request('/auth/setup','POST',{setupToken:'wrong',email:'admin@example.test',password:'test-password-one'})).status,403);
let r=await request('/auth/setup','POST',{setupToken,email:'admin@example.test',password:'test-password-one'});assert.equal(r.status,200);const admin=cookieOf(r);assert(admin);assert(r.headers.get('set-cookie').includes('HttpOnly'));
assert.equal((await request('/auth/setup','POST',{setupToken,email:'second@example.test',password:'test-password-one'})).status,409);
assert.equal((await request('/api/registry','GET',null,admin)).status,200);let registry=await(await request('/api/registry','GET',null,admin)).json();assert.equal(registry.spots.length,557);assert(registry.spots.every(s=>!s.resident&&!s.registration));
await addUser(db,'viewer@example.test','viewer-password-one','viewer');r=await request('/auth/login','POST',{email:'viewer@example.test',password:'viewer-password-one'});assert.equal(r.status,200);const viewer=cookieOf(r);assert.equal((await request('/api/registry','GET',null,viewer)).status,200);assert.equal((await request('/api/registry','PUT',registry,viewer)).status,403);assert.equal((await request('/api/cases/test','PUT',{},viewer)).status,403);
assert.equal((await request('/api/registry','PUT',registry,admin,false)).status,403);assert.equal((await request('/auth/login','POST',{email:'admin@example.test',password:'wrong'})).status,401);
assert.equal((await request('/auth/password','POST',{currentPassword:'wrong',newPassword:'replacement-password'},admin)).status,401);r=await request('/auth/password','POST',{currentPassword:'test-password-one',newPassword:'replacement-password'},admin);assert.equal(r.status,200);const newAdmin=cookieOf(r);assert.equal((await request('/api/me','GET',null,admin)).status,401);assert.equal((await request('/api/me','GET',null,newAdmin)).status,200);assert.equal((await request('/auth/logout','POST',{},newAdmin)).status,200);assert.equal((await request('/api/me','GET',null,newAdmin)).status,401);
for(let i=0;i<11;i++)r=await request('/auth/login','POST',{email:'unknown@example.test',password:'wrong'});assert.equal(r.status,429);
// An existing saturated counter from an older installation must not block another account.
db.prepare('INSERT OR REPLACE INTO auth_attempts (key, attempts, expires_at) VALUES (?, ?, ?)').run(
  'login-global', 120, Date.now() + 15 * 60 * 1000
);
const unaffectedLogin = await request('/auth/login', 'POST', {
  email: 'viewer@example.test',
  password: 'viewer-password-one'
});
assert.equal(unaffectedLogin.status, 200);

console.log('PASS: standalone admin setup, email/password login, no public resident data, spoofed-header protection, viewer read-only enforcement, origin checks, password change/session revocation, logout and rate limits.');
}finally{await new Promise(resolve=>server.close(resolve));db.close();fs.rmSync(dir,{recursive:true,force:true});}
