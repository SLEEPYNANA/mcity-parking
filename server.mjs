import {createHash} from 'node:crypto';
import {initPasskeys,beginPasskey,finishPasskey} from './passkeys.mjs';
import {isIP} from 'node:net';
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {pathToFileURL,fileURLToPath} from 'node:url';import {spawn} from 'node:child_process';import vm from 'node:vm';import {randomUUID} from 'node:crypto';import {openDB} from './db.mjs';import {addUser,passwordMatches,passwordHash,createSession,getSession,normalizeEmail,rateLimit,safeEqual,digest} from './auth.mjs';import worker from './dist/server/index.js';
// Same occupancy rules the browser uses (public/occupancy.js), so viewers see the same bay colours as staff.
const occupancy=(()=>{const context={};vm.createContext(context);vm.runInContext(fs.readFileSync(new URL('./public/occupancy.js',import.meta.url),'utf8'),context);return context.MCITY_OCCUPANCY;})();
export const viewerSpot=(s,cases)=>({id:s.id,number:s.number,x:s.x,y:s.y,layout:s.layout,status:s.status,occupancy:occupancy.summarize(s,cases)});
function canonicalIP(value) {
  if (typeof value !== 'string' || value.includes('%') || !isIP(value)) return null;
  if (isIP(value) === 4) return value;
  const address = new URL('http://[' + value + ']').hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(address);
  if (!mapped) return address;
  const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
  return [high >>> 8, high & 255, low >>> 8, low & 255].join('.');
}

function forwardedClient(peer, header, trusted) {
  let address = canonicalIP(peer);
  if (!trusted.has(address) || typeof header !== 'string') return null;
  const hops = header.split(',');
  for (let i = hops.length - 1; i >= 0; i--) {
    address = canonicalIP(hops[i].trim());
    if (!address || !trusted.has(address)) return address;
  }
  return null;
}

export function createApp({dbPath=process.env.DATABASE_PATH||'./storage/mcity.sqlite',origin=process.env.APP_ORIGIN||'http://localhost:3000',setupToken=process.env.AUTH_SETUP_TOKEN||'',trustedProxyIPs=process.env.TRUSTED_PROXY_IPS||'',trustLocalProxy=process.env.TRUST_LOCAL_PROXY==='1',clientIpHeader=process.env.CLIENT_IP_HEADER||'',liveCheckMs=25000,production=process.env.NODE_ENV==='production'}={}){
const trusted = new Set(trustedProxyIPs ? trustedProxyIPs.split(',').map(ip => canonicalIP(ip.trim())) : []);
if (trusted.has(null)) throw Error('TRUSTED_PROXY_IPS requires comma-separated IP addresses');
if (trusted.size && trustLocalProxy) throw Error('Choose one proxy mode');
clientIpHeader = String(clientIpHeader).trim().toLowerCase();
if (clientIpHeader && !/^[a-z0-9-]{1,64}$/.test(clientIpHeader)) throw Error('CLIENT_IP_HEADER must be a header name');
if (clientIpHeader && (trusted.size || trustLocalProxy)) throw Error('Choose one proxy mode');
if (production && !clientIpHeader && !trusted.size && !trustLocalProxy) console.warn('Warning: no proxy mode is set. Behind a hosting proxy every visitor shares one login limit. Set CLIENT_IP_HEADER (for example fly-client-ip), TRUSTED_PROXY_IPS or TRUST_LOCAL_PROXY=1.');
const configured=new URL(origin);if(configured.username||configured.password||configured.pathname!=='/'||configured.search||configured.hash||origin.endsWith('/'))throw Error('APP_ORIGIN must be an origin only, for example https://example.fly.dev (no path or trailing slash)');if(production&&configured.protocol!=='https:')throw Error('APP_ORIGIN must use HTTPS in production');const {db,env}=openDB(dbPath);initPasskeys(db);const login=fs.readFileSync(new URL('./login.html',import.meta.url),'utf8'),account=fs.readFileSync(new URL('./account.html',import.meta.url),'utf8');
const cookie=token=>`mcity_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${production?'; Secure':''}`;
const scriptHashes=[login,account].flatMap(html=>[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'"));const csp="default-src 'self'; script-src 'self' "+scriptHashes.join(' ')+"; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
// Live updates: a change notice (never record data) is pushed to open pages over Server-Sent Events.
// Pages then re-fetch through the normal routes, so role filtering and read-only rules still apply.
const bootId=randomUUID();let changeSeq=0;const streams=new Set();const MAX_STREAMS_PER_USER=6,MAX_STREAMS=300;
const changeVersion=()=>bootId+':'+changeSeq;
const publishChange=()=>{changeSeq++;const message='data: '+JSON.stringify({version:changeVersion()})+'\n\n';for(const c of streams)c.res.write(message);};
const endStream=c=>{streams.delete(c);try{c.res.end();}catch{}};
const heartbeat=setInterval(()=>{for(const c of [...streams]){const current=getSession(db,c.cookie);if(!current||current.id!==c.userId||current.role!==c.role){endStream(c);continue;}c.res.write(': ping\n\n');}},liveCheckMs);heartbeat.unref();
const server=http.createServer({requestTimeout:30000,headersTimeout:10000,maxHeaderSize:16384},async(req,res)=>{const reply=(status,value,headers={})=>{if([401,403,429].includes(status))console.warn(JSON.stringify({type:'security_event',status,time:new Date().toISOString()}));res.writeHead(status,{'content-type':'application/json',...headers,'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin','x-frame-options':'DENY','content-security-policy':csp,'permissions-policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()','cross-origin-opener-policy':'same-origin',...(production?{'strict-transport-security':'max-age=31536000'}:{})});res.end(typeof value==='string'?value:JSON.stringify(value));};try{const url=new URL(req.url,configured.origin),method=req.method||'GET';if(url.pathname==='/health'&&method==='GET')return reply(200,{status:'ok'});if(production&&['/setup','/auth/setup'].includes(url.pathname))return reply(404,{error:'Not found'});if(['GET','HEAD'].includes(method)&&['/login','/setup'].includes(url.pathname))return reply(200,method==='HEAD'?'':login,{'content-type':'text/html; charset=utf-8'});
if(!['GET','HEAD'].includes(method)&&req.headers.origin!==configured.origin)return reply(403,{error:'Request origin not allowed'});const user=getSession(db,req.headers.cookie);
if(url.pathname.startsWith('/api/') && !user)return reply(401,{error:'Sign in to access your parking workspace'});
if(url.pathname.startsWith('/api/') && user && !rateLimit(db,'api:'+user.id+':'+(method==='PUT'?'write':'read'),method==='PUT'?120:900))return reply(429,{error:'Too many requests'},{'retry-after':'900'});
const authWrite=method==='POST' && url.pathname.startsWith('/auth/');
let body='';if(!['GET','HEAD'].includes(method)){if(url.pathname!=='/auth/logout'&&!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return reply(415,{error:'JSON required'});const limit=authWrite?16000:url.pathname.startsWith('/api/cases/')?15000:1900000;if(Number(req.headers['content-length']||0)>limit)return reply(413,{error:'Request too large'});const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)return reply(413,{error:'Request too large'});chunks.push(chunk);}body=Buffer.concat(chunks).toString('utf8');}
let loginNetwork;
if (method === 'POST' && url.pathname === '/auth/login') {
  const peer = req.socket.remoteAddress;
  let client = peer;
  if (trusted.size) {
    client = forwardedClient(peer, req.headers['x-forwarded-for'], trusted);
    if (!client) return reply(403, {error: 'Verified client address required'});
  } else if (clientIpHeader) {
    client = canonicalIP(String(req.headers[clientIpHeader] || '').trim());
    if (!client) return reply(400, {error: 'Client address unavailable'});
  } else if (trustLocalProxy) {
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)) return reply(403, {error: 'Trusted proxy required'});
    client = req.headers['x-real-ip'];
    if (typeof client !== 'string' || !isIP(client)) return reply(400, {error: 'Invalid proxy configuration'});
  }
  loginNetwork = client;
  if (!rateLimit(db, 'login-ip:' + digest(client), 120)) {
    return reply(429, {error: 'Too many login attempts from this network. Try again later.'});
  }
}
const jsonBody=()=>{if(body.length>16000)throw Error('Request too large');const value=JSON.parse(body||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw new SyntaxError('Invalid JSON object');return value;};
if(url.pathname==='/auth/setup'&&method==='POST'){const input=jsonBody();if(!setupToken||setupToken.length<32||!rateLimit(db,'setup')||!safeEqual(input.setupToken||'',setupToken))return reply(403,{error:'Setup is unavailable or the setup key is incorrect'});if(db.prepare('SELECT COUNT(*) AS n FROM auth_users').get().n)return reply(409,{error:'Setup is already complete'});await addUser(db,input.email,input.password,'admin',true);return reply(200,{ok:true});}
if(url.pathname==='/auth/login'&&method==='POST'){const input=jsonBody(),email=normalizeEmail(input.email);if(!rateLimit(db,'login:'+digest(JSON.stringify([loginNetwork,email]))))return reply(429,{error:'Too many attempts. Try again in 15 minutes.'});const row=db.prepare('SELECT * FROM auth_users WHERE email=? AND active=1').get(email);const fallback='scrypt1:00000000000000000000000000000000:'+('00'.repeat(64));if(!await passwordMatches(input.password,row?.password_hash||fallback)||!row)return reply(401,{error:'Email or password is incorrect'});const privileged = row.role === 'staff' || row.role === 'admin';
if (privileged) {
  if (!input.token) return reply(200, await beginPasskey(db,row,configured.origin));
  const proof = await finishPasskey(db,row,configured.origin,input);
  if (!proof) return reply(401,{error:'Passkey verification failed'});
  if (proof.pendingApproval) return reply(200,proof);
}
const current = db.prepare('SELECT role,password_hash FROM auth_users WHERE id=? AND active=1').get(row.id);
if (!current || current.password_hash !== row.password_hash || current.role !== row.role) return reply(401,{error:'Sign in again'});
db.prepare('DELETE FROM auth_attempts WHERE key=?').run('login:'+digest(JSON.stringify([loginNetwork,email])));return reply(200,{ok:true},{'set-cookie':cookie(createSession(db,row.id,privileged))});}
if(!user){if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/auth/'))return reply(401,{error:'Sign in to access your parking workspace'});return reply(303,'',{'location':'/login'});}
if(url.pathname==='/api/events'&&method==='GET'){
  if([...streams].filter(c=>c.userId===user.id).length>=MAX_STREAMS_PER_USER||streams.size>=MAX_STREAMS)return reply(429,{error:'Too many live connections'},{'retry-after':'60'});
  res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-accel-buffering':'no'});
  const c={res,userId:user.id,role:user.role,cookie:req.headers.cookie};streams.add(c);
  res.write('retry: 5000\ndata: '+JSON.stringify({version:changeVersion()})+'\n\n');
  req.on('close',()=>streams.delete(c));return;
}
if(url.pathname==='/api/changes'&&method==='GET')return reply(200,{version:changeVersion()});
if(url.pathname==='/api/me'&&method==='GET')return reply(200,{...user,draftScope:digest('draft:'+String(req.headers.cookie).split(';').map(v=>v.trim()).find(v=>v.startsWith('mcity_session=')))});
if(url.pathname==='/account'&&method==='GET')return reply(200,account,{'content-type':'text/html; charset=utf-8'});
if(url.pathname==='/auth/logout'&&method==='POST'){const token=String(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('mcity_session='))?.slice(14);if(token)db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(digest(token));return reply(200,{ok:true},{'set-cookie':`mcity_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${production?'; Secure':''}`});}
if(url.pathname==='/auth/password'&&method==='POST'){if(!rateLimit(db,'password:'+user.id))return reply(429,{error:'Too many attempts'});const input=jsonBody(),row=db.prepare('SELECT password_hash FROM auth_users WHERE id=?').get(user.id);if(!await passwordMatches(input.currentPassword,row.password_hash))return reply(401,{error:'Current password is incorrect'});const hash=await passwordHash(input.newPassword);db.exec('BEGIN');try{db.prepare('UPDATE auth_users SET password_hash=? WHERE id=?').run(hash,user.id);db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(user.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return reply(200,{ok:true},{'set-cookie':cookie(createSession(db,user.id,user.role==='admin'||user.role==='staff'))});}
if(!['GET','HEAD','PUT'].includes(method))return reply(405,{error:'Method not allowed'});if(method==='PUT'&&url.pathname!=='/api/registry'&&!/^\/api\/cases\/[A-Za-z0-9-]{1,80}$/.test(url.pathname))return reply(405,{error:'Method not allowed'});if(user.role==='viewer'&&!['GET','HEAD'].includes(method))return reply(403,{error:'Your account is read-only. Contact management to request editing access.'});
if(user.role==='viewer'){
  if(url.pathname.startsWith('/api/archives/') || url.pathname.startsWith('/api/cases/')) return reply(403,{error:'Staff access required'});
  if(url.pathname==='/register-data.js') return reply(200,'const REGISTRATION_SOURCE={version:"viewer",sheet:"",spots:{},review:[]};',{'content-type':'text/javascript'});
}
const headers=new Headers(req.headers);for(const key of [...headers.keys()])if(key.startsWith('oai-')||key==='cookie'||key==='authorization')headers.delete(key);headers.set('oai-authenticated-user-id',user.id);headers.set('oai-authenticated-user-email',user.email);const response=await worker.fetch(new Request(configured.origin+url.pathname+url.search,{method,headers,...(!['GET','HEAD'].includes(method)?{body}:{})}),env);if(user.role==='viewer' && method==='GET' && response.ok && ['/api/registry','/api/cases'].includes(url.pathname)){
  const data=await response.json();
  // Work out occupancy from the full record first, then send only the safe summary.
  if(data.spots){const caseResponse=await worker.fetch(new Request(configured.origin+'/api/cases',{headers}),env);if(!caseResponse.ok)return reply(503,{error:'Online records unavailable. Try again shortly.'});const cases=(await caseResponse.json()).cases||[];data.spots=data.spots.map(s=>viewerSpot(s,cases));}
  if(data.cases) data.cases=data.cases.map(({id,affectedSpot,stage,nextCheck})=>({id,affectedSpot,stage,nextCheck}));
  return reply(200,data);
}
if(method==='PUT'&&response.ok)publishChange();
return reply(response.status,method==='HEAD'?'':await response.text(),Object.fromEntries(response.headers));
}catch(error){if(error instanceof SyntaxError)return reply(400,{error:'Invalid request'});if(/password|valid email|role/i.test(error.message))return reply(400,{error:error.message});console.error('Request failed:',error.name);return reply(500,{error:'Unable to complete request'});}});
server.closeLiveUpdates=()=>{clearInterval(heartbeat);for(const c of [...streams])endStream(c);};server.on('close',()=>clearInterval(heartbeat));
return{server,db};}
// Daily encrypted backups inside the running service, for hosts without cron (such as Fly.io).
// Enabled only when BACKUP_DIR and BACKUP_KEY are set; the job itself is scripts/backup-daily.mjs.
export function scheduleBackups({env=process.env,run=runBackupJob,hours=Number(env.BACKUP_INTERVAL_HOURS||24)}={}){
  if(!env.BACKUP_DIR||!env.BACKUP_KEY)return null;
  if(!Number.isFinite(hours)||hours<1||hours>168)throw Error('BACKUP_INTERVAL_HOURS must be between 1 and 168');
  let running=false;
  const tick=()=>{if(running)return;running=true;run().finally(()=>{running=false;});};
  const first=setTimeout(tick,5*60*1000);const timer=setInterval(tick,hours*60*60*1000);first.unref();timer.unref();
  return {stop(){clearTimeout(first);clearInterval(timer);}};
}
function runBackupJob(){return new Promise(resolve=>{const child=spawn(process.execPath,[fileURLToPath(new URL('./scripts/backup-daily.mjs',import.meta.url))],{stdio:'inherit',env:process.env});child.on('exit',resolve);child.on('error',()=>{console.error(JSON.stringify({type:'security_event',event:'backup_failed',stage:'spawn',time:new Date().toISOString()}));resolve();});});}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  if(process.env.TMPDIR)fs.mkdirSync(process.env.TMPDIR,{recursive:true,mode:0o700});
  const {server,db}=createApp();
  const backups=scheduleBackups();
  if(!backups&&process.env.NODE_ENV==='production')console.warn('Warning: scheduled backups are off. Set BACKUP_DIR and BACKUP_KEY to enable them.');
  server.listen(Number(process.env.PORT)||3000,process.env.TRUST_LOCAL_PROXY==='1'?'127.0.0.1':'0.0.0.0',()=>console.log('mCITY server started'));
  let stopping=false;
  const stop=signal=>{if(stopping)return;stopping=true;console.log('mCITY server stopping ('+signal+')');backups?.stop();server.closeLiveUpdates();server.close(()=>{try{db.close();}catch{}process.exit(0);});server.closeIdleConnections?.();setTimeout(()=>{try{db.close();}catch{}process.exit(0);},10000).unref();};
  process.on('SIGTERM',()=>stop('SIGTERM'));process.on('SIGINT',()=>stop('SIGINT'));
}
