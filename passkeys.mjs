import {randomBytes,randomUUID} from 'node:crypto';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {digest} from './auth.mjs';

export function initPasskeys(db){db.exec(`
CREATE TABLE IF NOT EXISTS admin_passkeys(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id),public_key BLOB NOT NULL,counter INTEGER NOT NULL,origin TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS passkey_pending(request_id TEXT PRIMARY KEY,id TEXT NOT NULL UNIQUE,user_id TEXT NOT NULL REFERENCES auth_users(id),public_key BLOB NOT NULL,counter INTEGER NOT NULL,origin TEXT NOT NULL,password_version TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS passkey_challenges(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id),challenge TEXT NOT NULL,kind TEXT NOT NULL,origin TEXT NOT NULL,password_version TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS passkey_sessions(token_hash TEXT PRIMARY KEY REFERENCES auth_sessions(token_hash) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS admin_passkeys_user ON admin_passkeys(user_id,origin);
`);}
export function credentials(db,userId,origin){return db.prepare('SELECT * FROM admin_passkeys WHERE user_id=? AND origin=?').all(userId,origin);}
export async function beginPasskey(db,user,origin,kind='login'){
 const rpID=new URL(origin).hostname,keys=credentials(db,user.id,origin);
 const registration=kind==='login'&&!keys.length;
 if(kind==='password'&&!keys.length)throw Error('Passkey not enrolled');
 const options=registration?await generateRegistrationOptions({rpName:'mCITY Parking',rpID,userName:user.email,userID:Buffer.from(user.id),attestationType:'none',authenticatorSelection:{residentKey:'preferred',userVerification:'required'},timeout:120000}):await generateAuthenticationOptions({rpID,allowCredentials:keys.map(k=>({id:k.id})),userVerification:'required',timeout:120000});
 const token=randomBytes(32).toString('base64url'),now=Date.now();
 db.prepare('DELETE FROM passkey_challenges WHERE expires_at<=?').run(now);db.prepare('DELETE FROM passkey_pending WHERE expires_at<=?').run(now);
 db.prepare('INSERT INTO passkey_challenges VALUES(?,?,?,?,?,?,?)').run(digest(token),user.id,options.challenge,registration?'register':kind,origin,digest(user.password_hash),now+120000);
 return {passkeyRequired:true,registration,options,token};
}
export async function finishPasskey(db,user,origin,input,purpose='login'){
 if(typeof input.token!=='string'||input.token.length!==43||!input.credential||typeof input.credential!=='object')return null;
 const pending=db.prepare('DELETE FROM passkey_challenges WHERE token_hash=? AND user_id=? RETURNING *').get(digest(input.token),user.id);
 if(!pending||pending.expires_at<=Date.now()||pending.origin!==origin||pending.password_version!==digest(user.password_hash)||!(pending.kind===purpose||(purpose==='login'&&pending.kind==='register')))return null;
 const rpID=new URL(origin).hostname;
 try{
 if(pending.kind==='register'){
   if(credentials(db,user.id,origin).length)return null;
   const verified=await verifyRegistrationResponse({response:input.credential,expectedChallenge:pending.challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true});
   if(!verified.verified||!verified.registrationInfo)return null;
   const k=verified.registrationInfo.credential,requestId=randomUUID();
   db.prepare('INSERT INTO passkey_pending VALUES(?,?,?,?,?,?,?,?)').run(requestId,k.id,user.id,Buffer.from(k.publicKey),k.counter,origin,pending.password_version,Date.now()+600000);
   return {pendingApproval:true,requestId};
 }
 const k=credentials(db,user.id,origin).find(k=>k.id===input.credential.id);if(!k)return null;
 const verified=await verifyAuthenticationResponse({response:input.credential,expectedChallenge:pending.challenge,expectedOrigin:origin,expectedRPID:rpID,credential:{id:k.id,publicKey:new Uint8Array(k.public_key),counter:k.counter},requireUserVerification:true});
 if(!verified.verified)return null;
 const changed=db.prepare('UPDATE admin_passkeys SET counter=? WHERE id=? AND user_id=? AND origin=? AND counter=?').run(verified.authenticationInfo.newCounter,k.id,user.id,origin,k.counter);
 return changed.changes===1?{verified:true}:null;
 }catch{return null;}
}
export function approvePasskey(db,requestId,email,origin){
 db.exec('BEGIN IMMEDIATE');try{
 const p=db.prepare("SELECT p.*,u.password_hash FROM passkey_pending p JOIN auth_users u ON u.id=p.user_id WHERE p.request_id=? AND u.email=? AND u.role IN ('admin','staff') AND u.active=1 AND p.origin=? AND p.expires_at>?").get(requestId,email,origin,Date.now());
 if(!p||p.password_version!==digest(p.password_hash)||credentials(db,p.user_id,origin).length)throw Error('No eligible pending enrollment');
 db.prepare('INSERT INTO admin_passkeys VALUES(?,?,?,?,?)').run(p.id,p.user_id,p.public_key,p.counter,p.origin);
 db.prepare('DELETE FROM passkey_pending WHERE user_id=?').run(p.user_id);db.prepare('DELETE FROM passkey_challenges WHERE user_id=?').run(p.user_id);db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(p.user_id);
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}

export function revokePasskeys(db,email) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const user = db.prepare("SELECT id FROM auth_users WHERE email=? AND role IN ('admin','staff')").get(email);
    if (!user) throw Error('No eligible account');
    // Invalidate the password version as well as any proof already in progress.
    db.prepare('UPDATE auth_users SET password_hash=? WHERE id=?').run('recovery:'+randomUUID(),user.id);
    for (const table of ['auth_sessions','passkey_challenges','passkey_pending','admin_passkeys']) {
      db.prepare('DELETE FROM '+table+' WHERE user_id=?').run(user.id);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
