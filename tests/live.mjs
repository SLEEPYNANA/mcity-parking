// Viewer occupancy (computed on the server before private fields are removed) and live updates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createApp, viewerSpot} from '../server.mjs';
import {addUser} from '../auth.mjs';
import {enrolAndLogin} from './passkey-fixture.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcity-live-'));
const origin = 'http://localhost:3000';
const {server, db} = createApp({dbPath: path.join(dir, 'test.sqlite'), origin, production: false, liveCheckMs: 200});
await addUser(db, 'staff@example.test', 'synthetic-password-only', 'staff');
await addUser(db, 'viewer@example.test', 'viewer-password-only', 'viewer');
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const as = cookie => (route, method = 'GET', body) => fetch(base + route, {method, headers: {origin, 'content-type': 'application/json', cookie}, ...(body ? {body: JSON.stringify(body)} : {})});

// Read Server-Sent Events from a fetch stream.
function openEvents(cookie) {
  const controller = new AbortController();
  const queue = [], waiters = [];
  const ready = fetch(base + '/api/events', {headers: {cookie}, signal: controller.signal}).then(async response => {
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const decoder = new TextDecoder();
    let buffer = '';
    (async () => {
      try {
        for await (const chunk of response.body) {
          buffer += decoder.decode(chunk, {stream: true});
          let end;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = block.split('\n').find(line => line.startsWith('data: '));
            if (!data) continue;
            const value = JSON.parse(data.slice(6));
            const waiter = waiters.shift();
            waiter ? waiter(value) : queue.push(value);
          }
        }
      } catch {}
    })();
  });
  const next = (ms = 3000) => queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('No live update within ' + ms + ' ms')), ms);
    waiters.push(value => { clearTimeout(timer); resolve(value); });
  });
  return {ready, next, close: () => controller.abort()};
}

try {
  const staffLogin = await enrolAndLogin(db, base, origin, 'staff@example.test', 'synthetic-password-only');
  assert.equal(staffLogin.status, 200);
  const staff = as(staffLogin.headers.get('set-cookie').split(';')[0]);
  const viewerLogin = await fetch(base + '/auth/login', {method: 'POST', headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify({email: 'viewer@example.test', password: 'viewer-password-only'})});
  assert.equal(viewerLogin.status, 200);
  const viewerCookie = viewerLogin.headers.get('set-cookie').split(';')[0];
  const viewer = as(viewerCookie);

  // Open both live streams before any change.
  const viewerEvents = openEvents(viewerCookie);
  await viewerEvents.ready;
  const initial = await viewerEvents.next();
  assert.match(initial.version, /:0$/);

  // Staff record an occupied bay, an assigned bay without a vehicle, and a temporary-parking reservation.
  const register = await (await staff('/api/registry')).json();
  const edited = structuredClone(register);
  const bay = n => edited.spots.find(s => s.number === n);
  Object.assign(bay('1C'), {resident: 'Synthetic Resident', apartment: '101', registration: 'TEST-111', carType: 'Hatchback', status: 'assigned'});
  Object.assign(bay('2C'), {resident: 'Another Resident', apartment: '102', status: 'assigned'});
  Object.assign(bay('3C'), {status: 'available'});
  assert.equal((await staff('/api/registry', 'PUT', edited)).status, 200);

  // The viewer is told something changed, with no record data in the message.
  const afterSave = await viewerEvents.next();
  assert.notEqual(afterSave.version, initial.version);
  assert.deepEqual(Object.keys(afterSave), ['version']);
  assert.equal((await (await viewer('/api/changes')).json()).version, afterSave.version);

  // Viewer copy: correct occupancy, no private fields.
  const seen = await (await viewer('/api/registry')).json();
  const spot = n => seen.spots.find(s => s.number === n);
  assert.deepEqual(spot('1C').occupancy, {vehicle: true, reserved: false, potentiallyEmpty: false, empty: false}, 'occupied bay shows as occupied');
  assert.deepEqual(spot('2C').occupancy, {vehicle: false, reserved: false, potentiallyEmpty: true, empty: false}, 'assigned bay without vehicle');
  assert.equal(spot('3C').occupancy.empty, true, 'blank available bay is empty');
  const json = JSON.stringify(seen);
  for (const secret of ['Synthetic Resident', 'TEST-111', 'Hatchback', 'Another Resident'])
    assert(!json.includes(secret), 'viewer response must not include ' + secret);
  for (const s of seen.spots) assert.deepEqual(Object.keys(s).sort(), ['id', 'layout', 'number', 'occupancy', 'status', 'x', 'y']);

  // A case that reserves 3C as temporary parking: pushed live, and 3C is no longer shown as empty.
  const incident = {revision: 0, affectedSpot: '1C', rego: 'TEST-222', reportedDate: '2026-12-11', stage: 'Notice issued', noticeDate: '2026-12-11', nextCheck: '2026-12-12', temporarySpot: '3C', temporaryConfirmed: true};
  assert.equal((await staff('/api/cases/live-case-1', 'PUT', incident)).status, 200);
  assert.notEqual((await viewerEvents.next()).version, afterSave.version);
  const reserved = (await (await viewer('/api/registry')).json()).spots.find(s => s.number === '3C');
  assert.deepEqual(reserved.occupancy, {vehicle: false, reserved: true, potentiallyEmpty: false, empty: false});
  const viewerCases = (await (await viewer('/api/cases')).json()).cases;
  assert(!JSON.stringify(viewerCases).includes('TEST-222'), 'viewer cases must not include the rego');

  // The summary matches what the staff page computes from full records (same shared rules).
  const context = {};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('../public/occupancy.js', import.meta.url), 'utf8'), context);
  const full = await (await staff('/api/registry')).json();
  const cases = (await (await staff('/api/cases')).json()).cases;
  const live = (await (await viewer('/api/registry')).json()).spots;
  for (const s of full.spots) {
    const expected = context.MCITY_OCCUPANCY.summarize(s, cases);
    assert.deepEqual({...live.find(v => v.id === s.id).occupancy}, {...expected}, s.number);
    assert.deepEqual({...viewerSpot(s, cases).occupancy}, live.find(v => v.id === s.id).occupancy);
  }

  // Viewers stay read-only, and the live stream cannot be used to write.
  assert.equal((await viewer('/api/registry', 'PUT', full)).status, 403);
  assert.equal((await fetch(base + '/api/events', {method: 'POST', headers: {origin, cookie: viewerCookie, 'content-type': 'application/json'}, body: '{}'})).status, 405);

  // Signed-out callers get nothing.
  assert.equal((await fetch(base + '/api/events')).status, 401);
  assert.equal((await fetch(base + '/api/changes')).status, 401);

  // Connection limit per user.
  const extra = [];
  for (let i = 0; i < 5; i++) { const e = openEvents(viewerCookie); await e.ready; extra.push(e); }
  assert.equal((await fetch(base + '/api/events', {headers: {cookie: viewerCookie}})).status, 429);
  for (const e of extra) e.close();

  // Logging out closes the stream at the next session check.
  const closed = new Promise(resolve => {
    fetch(base + '/api/events', {headers: {cookie: viewerCookie}}).then(async response => { for await (const _ of response.body); resolve('ended'); }).catch(() => resolve('ended'));
  });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await fetch(base + '/auth/logout', {method: 'POST', headers: {origin, cookie: viewerCookie}})).status, 200);
  assert.equal(await Promise.race([closed, new Promise(resolve => setTimeout(() => resolve('still open'), 2000))]), 'ended');
  viewerEvents.close();
} finally {
  server.closeLiveUpdates();
  server.close();
  db.close();
  fs.rmSync(dir, {recursive: true, force: true});
}
console.log('PASS: viewer occupancy computed before privacy filtering, no private fields to viewers, live change notices for registry and case saves, read-only viewers, stream auth, limits and closing on logout.');
