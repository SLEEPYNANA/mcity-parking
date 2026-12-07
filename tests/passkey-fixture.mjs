import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, randomBytes, sign} from 'node:crypto';
import {isoCBOR} from '@simplewebauthn/server/helpers';
import {approvePasskey} from '../passkeys.mjs';
import {createSession} from '../auth.mjs';

const hash = data => createHash('sha256').update(data).digest();
const encode = data => Buffer.from(data).toString('base64url');

// Exercise the HTTP ceremony with an ephemeral software authenticator.
export async function enrolAndLogin(db, base, origin, email, password) {
  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve:'P-256'});
  const jwk = publicKey.export({format:'jwk'});
  const key = isoCBOR.encode(new Map([[1,2],[3,-7],[-1,1],[-2,Buffer.from(jwk.x,'base64url')],[-3,Buffer.from(jwk.y,'base64url')]]));
  const id = randomBytes(32), rp = hash(new URL(origin).hostname);
  const login = (fields = {}) => fetch(base+'/auth/login', {
    method:'POST', headers:{origin,'content-type':'application/json'}, body:JSON.stringify({email,password,...fields})
  });
  const first = await login();
  assert.equal(first.headers.get('set-cookie'), null);
  const start = await first.json();
  assert.equal(start.registration, true);
  const oldCookie = 'mcity_session='+createSession(db,db.prepare('SELECT id FROM auth_users WHERE email=?').get(email).id);
  for (const method of ['GET','PUT']) {
    for (const cookie of ['',oldCookie]) {
      assert.equal((await fetch(base+'/api/registry',{method,headers:{origin,cookie}})).status,401);
    }
  }
  const clientData = (type, challenge) => Buffer.from(JSON.stringify({type,challenge,origin}));
  const regData = Buffer.concat([rp,Buffer.from([69,0,0,0,0]),Buffer.alloc(16),Buffer.from([0,id.length]),id,key]);
  const attestation = isoCBOR.encode(new Map([['fmt','none'],['attStmt',new Map()],['authData',regData]]));
  const credential = {id:encode(id),rawId:encode(id),type:'public-key',clientExtensionResults:{}};
  const registered = await login({token:start.token,credential:{...credential,response:{
    clientDataJSON:encode(clientData('webauthn.create',start.options.challenge)),attestationObject:encode(attestation)
  }}});
  assert.equal(registered.headers.get('set-cookie'),null);
  const pending = await registered.json();
  assert.equal(pending.pendingApproval,true);
  assert.throws(() => approvePasskey(db,pending.requestId,'other@example.test',origin));
  approvePasskey(db,pending.requestId,email,origin);
  const challenge = await (await login()).json();
  const data = clientData('webauthn.get',challenge.options.challenge);
  const authData = Buffer.concat([rp,Buffer.from([5,0,0,0,1])]);
  const assertion = {token:challenge.token,credential:{...credential,response:{
    clientDataJSON:encode(data),authenticatorData:encode(authData),
    signature:encode(sign('sha256',Buffer.concat([authData,hash(data)]),privateKey))
  }}};
  const session = await login(assertion);
  assert.equal(session.status,200);
  assert.ok(session.headers.get('set-cookie'));
  assert.equal((await login(assertion)).status,401);
  return session;
}
