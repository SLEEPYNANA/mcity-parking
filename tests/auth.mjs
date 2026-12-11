import {enrolAndLogin} from './passkey-fixture.mjs';
import {digest} from '../auth.mjs';
import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createApp} from '../server.mjs';import {addUser} from '../auth.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mcity-auth-'));const origin='http://127.0.0.1:3000',setupToken='test-only-setup-key-32-characters-long';const {server,db}=createApp({dbPath:path.join(dir,'test.sqlite'),origin,setupToken,production:false});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
async function request(route,method='GET',body,cookie,sendOrigin=true){return fetch(base+route,{method,redirect:'manual',headers:{...(sendOrigin?{origin}:{}),'content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});}const cookieOf=r=>r.headers.get('set-cookie')?.split(';')[0];
try{assert.equal((await request('/')).status,303);assert.equal((await request('/register-data.js')).status,303);assert.equal((await fetch(base+'/api/registry',{headers:{'oai-authenticated-user-id':'spoof'}})).status,401);
assert.equal((await request('/auth/setup','POST',{setupToken:'wrong',email:'admin@example.test',password:'test-password-one'})).status,403);
let r=await request('/auth/setup','POST',{setupToken,email:'admin@example.test',password:'test-password-one'});assert.equal(r.status,200);assert.equal(cookieOf(r),undefined);r=await enrolAndLogin(db,base,origin,'admin@example.test','test-password-one');const admin=cookieOf(r);assert(admin);assert(r.headers.get('set-cookie').includes('HttpOnly'));
assert.equal((await request('/auth/setup','POST',{setupToken,email:'second@example.test',password:'test-password-one'})).status,409);
assert.equal((await request('/api/registry','GET',null,admin)).status,200);let registry=await(await request('/api/registry','GET',null,admin)).json();assert.equal(registry.spots.length,557);assert(registry.spots.every(s=>!s.resident&&!s.registration));
await addUser(db,'viewer@example.test','viewer-password-one','viewer');r=await request('/auth/login','POST',{email:'viewer@example.test',password:'viewer-password-one'});assert.equal(r.status,200);const viewer=cookieOf(r);
const view = await request('/api/registry','GET',null,viewer);
assert.ok(view.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
const viewBay = (await view.json()).spots[0];
assert.deepEqual(Object.keys(viewBay).sort(),['id','layout','number','occupancy','status','x','y']);
assert.deepEqual(Object.keys(viewBay.occupancy).sort(),['empty','potentiallyEmpty','reserved','vehicle']);
assert.ok(Object.values(viewBay.occupancy).every(v=>typeof v==='boolean'));
assert.equal((await request('/api/archives/1','GET',null,viewer)).status,403);
assert.equal((await request('/api/cases/test/history','GET',null,viewer)).status,403);
assert.equal((await request('/api/registry','GET',null,viewer)).status,200);assert.equal((await request('/api/registry','PUT',registry,viewer)).status,403);assert.equal((await request('/api/cases/test','PUT',{},viewer)).status,403);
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

// Seed the source counter locally so this check needs only two requests.
db.prepare('UPDATE auth_attempts SET attempts=120 WHERE key=?').run('login-ip:' + digest('127.0.0.1'));
const credentials = JSON.stringify({email: 'viewer@example.test', password: 'viewer-password-one'});
function loginFrom(localAddress) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(base + '/auth/login', {
      method: 'POST', localAddress, agent: false,
      headers: {origin, 'content-type': 'application/json', 'x-real-ip': '192.0.2.99', 'x-forwarded-for': '192.0.2.99'}
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end(credentials);
  });
}
assert.equal(await loginFrom('127.0.0.1'), 429);
if (process.platform === 'linux') assert.equal(await loginFrom('127.0.0.2'), 200);
const proxyApp = createApp({dbPath: path.join(dir, 'proxy.sqlite'), origin, production: false, trustLocalProxy: true});
await new Promise(resolve => proxyApp.server.listen(0, '127.0.0.1', resolve));
try {
  await addUser(proxyApp.db, 'viewer@example.test', 'viewer-password-one', 'viewer');
  proxyApp.db.prepare('INSERT INTO auth_attempts (key, attempts, expires_at) VALUES (?, 120, ?)').run(
    'login-ip:' + digest('192.0.2.1'), Date.now() + 900000
  );
  const proxyLogin = ip => fetch('http://127.0.0.1:' + proxyApp.server.address().port + '/auth/login', {
    method: 'POST', headers: {origin, 'content-type':'application/json', ...(ip ? {'x-real-ip': ip} : {})}, body: credentials
  });
  assert.equal((await proxyLogin()).status, 400);
  assert.equal((await proxyLogin('192.0.2.1')).status, 429);
  assert.equal((await proxyLogin('192.0.2.2')).status, 200);
} finally {
  await new Promise(resolve => proxyApp.server.close(resolve));
  proxyApp.db.close();
}
const managed = createApp({
  dbPath: path.join(dir, 'managed.sqlite'), origin, production: false,
  trustedProxyIPs: '127.0.0.1,192.0.2.10'
});
await new Promise(resolve => managed.server.listen(0, '127.0.0.1', resolve));
try {
  await addUser(managed.db, 'viewer@example.test', 'viewer-password-one', 'viewer');
  managed.db.prepare('INSERT INTO auth_attempts (key, attempts, expires_at) VALUES (?, 120, ?)').run(
    'login-ip:' + digest('192.0.2.1'), Date.now() + 900000
  );
  const loginViaEdge = chain => fetch('http://127.0.0.1:' + managed.server.address().port + '/auth/login', {
    method: 'POST', headers: {origin, 'content-type':'application/json', ...(chain ? {'x-forwarded-for': chain} : {})}, body: credentials
  });
  assert.equal((await loginViaEdge('192.0.2.99, ::ffff:192.0.2.1, 192.0.2.10')).status, 429);
  assert.equal((await loginViaEdge('192.0.2.2, 192.0.2.10')).status, 200);
  for (const chain of ['', '192.0.2.10', '192.0.2.2, invalid']) {
    assert.equal((await loginViaEdge(chain)).status, 403);
  }
} finally {
  await new Promise(resolve => managed.server.close(resolve));
  managed.db.close();
}
const prodDb = path.join(dir, 'production.sqlite');
const prodOrigin = 'https://parking.example.test';
const prod = createApp({dbPath: prodDb, origin: prodOrigin, setupToken, production: true});
await new Promise(resolve => prod.server.listen(0, '127.0.0.1', resolve));
try {
  const prodBase = 'http://127.0.0.1:' + prod.server.address().port;
  const post = (route, body) => fetch(prodBase + route, {
    method: 'POST', headers: {origin: prodOrigin, 'content-type':'application/json'},
    body: JSON.stringify(body)
  });
  assert.equal((await fetch(prodBase + '/setup')).status, 404);
  assert.equal((await post('/auth/setup', {setupToken, email:'prod-admin@example.test', password:'test-password-one'})).status, 404);
  assert.equal(prod.db.prepare('SELECT COUNT(*) n FROM auth_users').get().n, 0);
  await addUser(prod.db, 'prod-admin@example.test', 'test-password-one', 'admin');
  const login = await post('/auth/login', {email:'prod-admin@example.test', password:'test-password-one'});
  assert.equal(login.status, 200);
  assert.equal((await login.json()).passkeyRequired, true);
  assert.equal(cookieOf(login), undefined);
} finally {
  await new Promise(resolve => prod.server.close(resolve));
  prod.db.close();
}
console.log('PASS: standalone admin setup, email/password login, no public resident data, spoofed-header protection, viewer read-only enforcement, origin checks, password change/session revocation, logout and rate limits.');
}finally{await new Promise(resolve=>server.close(resolve));db.close();fs.rmSync(dir,{recursive:true,force:true});}
