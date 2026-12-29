/**
 * Smoke + integration test for MONSTER CITY 2031 SURVIVAL.
 *  - validates campaign/mission content structure (4 campaigns × 5 missions, cinematics, objectives)
 *  - boots the real server (dist must be built) and checks static serving + health API
 *  - exercises the private 2-player room system with three real socket.io clients:
 *    create, join by 4-digit code, third player rejected, state/snapshot/event relay,
 *    config + mission start/end broadcasts, leave/close lifecycle.
 */

import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import { io } from 'socket.io-client';
import { CAMPAIGNS, getCampaign } from '../src/game/missions.js';
import { ITEMS, INV_CAPACITY, QUICK_SLOTS, Inventory, STARTER } from '../src/game/items.js';

let passed = 0;
const failures = [];
function ok(cond, name, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* ------------------------------------------------------------------ content */

function testContent() {
  console.log('\n# Content: campaigns, missions, items');
  const keys = ['solo:police', 'solo:rebel', 'mp:police', 'mp:rebel'];
  for (const k of keys) {
    const c = CAMPAIGNS[k];
    ok(!!c, `campaign ${k} exists`);
    ok(Array.isArray(c.missions) && c.missions.length === 5, `${k} has 5 missions`, `got ${c.missions?.length}`);
    ok(!!c.opening && Array.isArray(c.opening.slides) && c.opening.slides.length >= 2, `${k} opening cinematic`);
    const titles = new Set();
    c.missions.forEach((m, i) => {
      const title = m.title || m.name || '';
      titles.add(title);
      ok(Array.isArray(m.objectives) && m.objectives.length >= 1, `${k} m${i + 1} has objectives`);
      const types = new Set(m.objectives.map((o) => o.type));
      ok(types.size >= 2, `${k} m${i + 1} has varied objectives (${[...types].join(',')})`);
      ok(Array.isArray(m.spawns) && m.spawns.length >= 1, `${k} m${i + 1} has enemy spawns`);
      ok(!!m.cutscene && Array.isArray(m.cutscene.slides) && m.cutscene.slides.length >= 1, `${k} m${i + 1} intro cutscene`);
      ok(!!m.outro && Array.isArray(m.outro.slides) && m.outro.slides.length >= 1, `${k} m${i + 1} outro cutscene`);
    });
    ok(titles.size === 5, `${k} all 5 mission titles unique`);
    // distinct objectives across a campaign: every mission differs
    const sigs = new Set(c.missions.map((m) => m.objectives.map((o) => o.type + ':' + o.label).join('|')));
    ok(sigs.size === 5, `${k} mission objectives all different`);
  }
  const p = getCampaign('solo', 'police');
  ok(/two months|grandmother/i.test(p.story), 'police story mentions parents/grandmother');
  const r = getCampaign('solo', 'rebel');
  ok(/rebel family|born into/i.test(r.story), 'rebel story mentions rebel family');

  const itemCount = Object.keys(ITEMS).length;
  ok(itemCount >= 15, `item catalog size >= 15 (${itemCount})`);
  const cats = new Set(Object.values(ITEMS).map((i) => i.cat));
  ok(['weapon', 'tool', 'food', 'drink', 'equipment'].every((c) => cats.has(c)), 'item categories cover weapons/tools/food/drinks/equipment');
  ok(INV_CAPACITY === 50, 'inventory capacity is 50');
  ok(QUICK_SLOTS === 5, '5 quick slots');

  const inv = Inventory.fromStarter(['baton', 'water', 'canned', 'ammo']);
  ok(inv.used === 4 && inv.count('water') === 1 && inv.count('baton') === 1, 'starter inventory add/count');
  ok(inv.quick.includes('baton'), 'weapon auto-equipped into quick slot');
  inv.add('water', 60);
  ok(inv.used === INV_CAPACITY, `inventory capped at ${INV_CAPACITY}`, `used=${inv.used}`);
  ok(inv.add('water', 1) === 0, 'cannot exceed capacity');
  inv.remove('water', 1);
  ok(inv.used === 49, 'remove decrements');
  ok(STARTER && typeof STARTER === 'object', 'STARTER loadout present');
}

/* ------------------------------------------------------------------ helpers */

function waitFor(socket, event, ms = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      socket.off(event, on);
      reject(new Error(`timeout waiting for "${event}"`));
    }, ms);
    const on = (payload) => {
      clearTimeout(t);
      resolve(payload);
    };
    socket.once(event, on);
  });
}
function emitAck(socket, event, payload, ms = 4000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ ok: false, error: 'timeout' }), ms);
    socket.emit(event, payload, (res) => {
      clearTimeout(t);
      resolve(res || { ok: false, error: 'no_ack' });
    });
  });
}
function connect(url) {
  return new Promise((resolve, reject) => {
    const s = io(url, { transports: ['polling'], reconnection: false, timeout: 4000 });
    const t = setTimeout(() => reject(new Error('connect timeout')), 5000);
    s.once('connect', () => {
      clearTimeout(t);
      resolve(s);
    });
    s.once('connect_error', (e) => {
      clearTimeout(t);
      reject(e);
    });
  });
}

async function waitServer(base, ms = 12000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return true;
    } catch { /* retry */ }
    await sleep(200);
  }
  return false;
}

/* ------------------------------------------------------------------ server */

async function testServer() {
  console.log('\n# Static client + health API');
  ok(existsSync('dist/index.html'), 'dist/index.html exists (run npm run build first)');
  if (!existsSync('dist/index.html')) return;

  const PORT = 4300 + Math.floor(Math.random() * 300);
  const base = `http://127.0.0.1:${PORT}`;
  const proc = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });

  try {
    const up = await waitServer(base);
    ok(up, 'server starts and answers /api/health', up ? '' : log.slice(-400));
    if (!up) return;

    const healthRes = await fetch(`${base}/api/health`);
    const health = await healthRes.json();
    ok(health.ok === true && health.service === 'monster-city-2031' && health.transport === 'polling', 'health payload ok (polling transport)');
    ok(/no-store/.test(healthRes.headers.get('cache-control') || ''), 'API responses are not cached');

    const home = await fetch(`${base}/`);
    const html = await home.text();
    ok(home.status === 200 && /MONSTER CITY 2031 SURVIVAL/.test(html), 'GET / serves the built game page');
    ok(/no-store/.test(home.headers.get('cache-control') || ''), 'GET / is never cached (no-store)');
    const m = html.match(/(?:src|href)="\.?(\/assets\/[^"]+\.js)"/);
    ok(!!m, 'built page references a JS bundle');
    if (m) {
      const js = await fetch(`${base}${m[1]}`);
      const txt = await js.text();
      ok(js.status === 200 && txt.length > 1000, `bundle asset served (${m[1]}, ${txt.length} bytes)`);
      ok(/immutable/.test(js.headers.get('cache-control') || ''), 'hashed bundle is immutable-cached');
    }
    const spa = await fetch(`${base}/some/client/route`);
    ok(spa.status === 200, 'SPA fallback serves index.html');
    ok(/no-store/.test(spa.headers.get('cache-control') || ''), 'SPA fallback is never cached');

    console.log('\n# Private rooms (socket.io, 3 live clients)');
    const tempSockets = await Promise.all(Array.from({ length: 6 }, () => connect(base)));
    const tempRooms = await Promise.all(tempSockets.map((s) => emitAck(s, 'create_room', {})));
    const tempCodes = new Set(tempRooms.map((r) => r.code));
    ok(tempRooms.every((r) => r.ok && /^\d{4}$/.test(r.code || '')) && tempCodes.size === 6, '6 concurrent rooms get unique 4-digit codes');
    tempSockets.forEach((s) => s.close());
    await sleep(100);

    const a = await connect(base);
    const b = await connect(base);
    const c = await connect(base);
    ok(a.io.engine.transport.name === 'polling', 'Socket.IO session uses polling transport');

    const created = await emitAck(a, 'create_room', { requestId: 'idem-room-0001' });
    ok(created.ok === true && /^\d{4}$/.test(created.code || ''), 'host creates room with 4-digit code', JSON.stringify(created));
    const code = created.code;
    const retriedCreate = await emitAck(a, 'create_room', { requestId: 'idem-room-0001' });
    ok(retriedCreate.ok === true && retriedCreate.code === code, 'retried create_room with same requestId returns same room');

    const joined = await emitAck(b, 'join_room', { code });
    ok(joined.ok === true && joined.role === 'guest', 'friend joins with the 4-digit code');

    const third = await emitAck(c, 'join_room', { code });
    ok(third.ok === false && third.error === 'room_full', 'third player is rejected (room_full)', JSON.stringify(third));

    const badCode = code === '0000' ? '0001' : '0000';
    const bad = await emitAck(c, 'join_room', { code: badCode });
    ok(bad.ok === false && bad.error === 'not_found', 'wrong code rejected (not_found)', JSON.stringify(bad));
    const malformed = await emitAck(c, 'join_room', { code: '12' });
    ok(malformed.ok === false && malformed.error === 'invalid_code', 'malformed code rejected (invalid_code)');

    const roomInfo = await fetch(`${base}/api/rooms/${code}`);
    const roomJson = await roomInfo.json();
    ok(roomInfo.status === 200 && roomJson.room.full === true && roomJson.room.players.length === 2, 'room API shows 2 players and full');

    // player state relay: host -> guest only
    const bState = waitFor(b, 'player_state');
    a.emit('player_state', { x: 12.5, z: -4, yaw: 1.2, anim: 'run' });
    const gotState = await bState;
    ok(gotState && gotState.x === 12.5 && gotState.z === -4, 'host player_state relayed to guest', JSON.stringify(gotState));

    // host snapshot -> guest only
    const bSnap = waitFor(b, 'enemy_snapshot');
    a.emit('enemy_snapshot', { t: 1, e: [{ id: 1, x: 3, z: 4, hp: 58 }] });
    const gotSnap = await bSnap;
    ok(gotSnap && Array.isArray(gotSnap.e) && gotSnap.e.length === 1, 'host enemy_snapshot relayed to guest');

    // guest snapshot must NOT reach the host (host authoritative)
    let guestSnapLeaked = false;
    a.once('enemy_snapshot', () => { guestSnapLeaked = true; });
    b.emit('enemy_snapshot', { t: 2, e: [] });
    await sleep(200);
    ok(!guestSnapLeaked, 'guest enemy_snapshot is not relayed to host');

    // config relay host -> guest
    const bCfg = waitFor(b, 'room_config');
    a.emit('room_config', { campaign: 'rebel', mission: 2 });
    ok(JSON.stringify(await bCfg) === JSON.stringify({ campaign: 'rebel', mission: 2 }), 'host room_config relayed to guest');

    // mission start broadcast reaches both clients
    const aStart = waitFor(a, 'mission_started');
    const bStart = waitFor(b, 'mission_started');
    a.emit('start_mission', { campaign: 'rebel', mission: 2 });
    const [as, bs] = await Promise.all([aStart, bStart]);
    ok(as.campaign === 'rebel' && as.mission === 2 && bs.campaign === 'rebel' && bs.mission === 2, 'mission_started broadcast to host and guest');

    // game events relay both ways
    const bEvt = waitFor(b, 'game_event');
    a.emit('game_event', { t: 'objective', n: 2 });
    const gotEvt = await bEvt;
    ok(gotEvt && gotEvt.t === 'objective' && gotEvt.n === 2, 'game_event relayed host -> guest');

    // mission end broadcast
    const aEnd = waitFor(a, 'mission_ended');
    a.emit('end_mission', { win: true, mission: 2 });
    const endedPayload = await aEnd;
    ok(endedPayload.win === true && endedPayload.mission === 2, 'mission_ended broadcast to room');

    const updAfterEnd = await (await fetch(`${base}/api/rooms/${code}`)).json();
    ok(updAfterEnd.room.state === 'lobby', 'room returns to lobby state after mission end');

    // guest leaves -> host sees empty slot, room reopens to a new guest
    const hostUpd = waitFor(a, 'room_update');
    b.emit('leave_room', {});
    const upd = await hostUpd;
    ok(upd.full === false && upd.players.length === 1, 'host room_update after guest leaves (slot free again)');

    const joined3 = await emitAck(c, 'join_room', { code });
    ok(joined3.ok === true && joined3.role === 'guest', 'freed room slot accepts a new guest');

    // host leaves -> remaining guest gets room_closed
    const closed = waitFor(c, 'room_closed');
    a.emit('leave_room', {});
    const closedPayload = await closed;
    ok(closedPayload && closedPayload.reason === 'host_left', 'host leaving closes the room for guest');

    const gone = await fetch(`${base}/api/rooms/${code}`);
    ok(gone.status === 404, 'closed room removed from API');

    a.close();
    b.close();
    c.close();
  } catch (err) {
    failures.push(`server tests threw: ${err.message}`);
    console.log(`FAIL  server tests threw — ${err.stack || err.message}`);
  } finally {
    proc.kill('SIGTERM');
    await sleep(150);
  }
}

/* ------------------------------------------------------------------ run */

try {
  testContent();
  await testServer();
} catch (err) {
  failures.push(`fatal: ${err.message}`);
  console.error(err);
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('Failures:');
  for (const f of failures) console.log(` - ${f}`);
  process.exit(1);
}
process.exit(0);
