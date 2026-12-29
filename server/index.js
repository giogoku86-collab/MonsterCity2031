import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { randomInt } from 'node:crypto';
import { Server } from 'socket.io';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, methods: ['GET', 'POST'] },
  maxHttpBufferSize: 1e6,
  pingInterval: 10000,
  pingTimeout: 20000,
});

/* ------------------------------------------------------------------ */
/* Private rooms: 4-digit code, strictly two players per room          */
/* ------------------------------------------------------------------ */

/** @type {Map<string, {code:string, hostId:string, guestId:string|null, state:string, campaign:string|null, mission:number|null, createdAt:number, updatedAt:number}>} */
const rooms = new Map();
/** @type {Map<string, string>} socketId -> room code */
const socketRoom = new Map();

const ROOM_TTL_MS = 1000 * 60 * 60 * 3; // 3 hours without gameplay activity
const MAX_PLAYERS = 2;

function makeRoomCode() {
  for (let attempt = 0; attempt < 500; attempt++) {
    const code = String(randomInt(1000, 10000));
    if (!rooms.has(code)) return code;
  }
  // Fallback: linear scan (never reached in practice)
  for (let n = 1000; n <= 9999; n++) {
    const code = String(n);
    if (!rooms.has(code)) return code;
  }
  return null;
}

function publicRoom(room) {
  return {
    code: room.code,
    players: [
      { id: room.hostId, role: 'host' },
      ...(room.guestId ? [{ id: room.guestId, role: 'guest' }] : []),
    ].map((p) => ({ ...p, name: p.role === 'host' ? 'Host' : 'Guest' })),
    state: room.state,
    campaign: room.campaign,
    mission: room.mission,
    full: Boolean(room.guestId),
  };
}

function peerOf(socket) {
  const code = socketRoom.get(socket.id);
  if (!code) return null;
  const room = rooms.get(code);
  if (!room) return null;
  const peerId = room.hostId === socket.id ? room.guestId : room.hostId;
  if (!peerId) return null;
  return io.sockets.sockets.get(peerId) || null;
}

function cleanupRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  rooms.delete(code);
  for (const id of [room.hostId, room.guestId]) {
    if (id) socketRoom.delete(id);
  }
}

function leaveCurrentRoom(socket) {
  const code = socketRoom.get(socket.id);
  if (!code) return;
  const room = rooms.get(code);
  // Resolve the peer BEFORE removing our mapping, otherwise peerOf() returns null.
  const peer = peerOf(socket);
  socketRoom.delete(socket.id);
  socket.leave(`room:${code}`);
  if (!room) return;

  if (room.hostId === socket.id) {
    // Host left: the room closes for everyone.
    if (peer) {
      socketRoom.delete(peer.id);
      peer.leave(`room:${code}`);
      peer.emit('room_closed', { reason: 'host_left' });
    }
    cleanupRoom(code);
  } else if (room.guestId === socket.id) {
    room.guestId = null;
    room.state = 'lobby';
    room.updatedAt = Date.now();
    if (peer) {
      socket.to(`room:${code}`).emit('peer_left', { reason: 'guest_left' });
      peer.emit('room_update', publicRoom(room));
    }
  }
}

io.on('connection', (socket) => {
  socket.on('create_room', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    leaveCurrentRoom(socket);
    const code = makeRoomCode();
    if (!code) {
      reply({ ok: false, error: 'server_full' });
      return;
    }
    const now = Date.now();
    const room = {
      code,
      hostId: socket.id,
      guestId: null,
      state: 'lobby',
      campaign: null,
      mission: null,
      createdAt: now,
      updatedAt: now,
    };
    rooms.set(code, room);
    socketRoom.set(socket.id, code);
    socket.join(`room:${code}`);
    reply({ ok: true, code, room: publicRoom(room), selfId: socket.id });
  });

  socket.on('join_room', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const code = String(payload?.code ?? '').trim();
    if (!/^\d{4}$/.test(code)) {
      reply({ ok: false, error: 'invalid_code' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      reply({ ok: false, error: 'not_found' });
      return;
    }
    if (room.guestId && room.guestId !== socket.id) {
      // Private room for two friends only: reject any third player.
      reply({ ok: false, error: 'room_full' });
      return;
    }
    if (room.hostId === socket.id) {
      reply({ ok: false, error: 'already_host' });
      return;
    }
    leaveCurrentRoom(socket);
    room.guestId = socket.id;
    room.state = 'lobby';
    room.updatedAt = Date.now();
    socketRoom.set(socket.id, code);
    socket.join(`room:${code}`);
    reply({ ok: true, code, room: publicRoom(room), selfId: socket.id, role: 'guest' });

    // Tell the host someone joined, and hand the guest the current setup.
    const host = io.sockets.sockets.get(room.hostId);
    if (host) {
      host.emit('room_update', publicRoom(room));
      host.emit('peer_joined', { id: socket.id });
    }
    socket.emit('room_update', publicRoom(room));
  });

  socket.on('leave_room', (_payload, ack) => {
    leaveCurrentRoom(socket);
    if (typeof ack === 'function') ack({ ok: true });
  });

  // Host configures campaign/mission in the lobby -> relayed to guest.
  socket.on('room_config', (payload) => {
    const code = socketRoom.get(socket.id);
    const room = code && rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    room.campaign = String(payload?.campaign ?? '').slice(0, 32) || null;
    room.mission = Number.isFinite(payload?.mission) ? Number(payload.mission) : null;
    room.updatedAt = Date.now();
    socket.to(`room:${code}`).emit('room_config', { campaign: room.campaign, mission: room.mission });
    io.to(`room:${code}`).emit('room_update', publicRoom(room));
  });

  socket.on('start_mission', (payload) => {
    const code = socketRoom.get(socket.id);
    const room = code && rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    room.state = 'playing';
    room.campaign = payload?.campaign ?? room.campaign;
    room.mission = Number.isFinite(payload?.mission) ? Number(payload.mission) : room.mission;
    room.updatedAt = Date.now();
    io.to(`room:${code}`).emit('mission_started', {
      campaign: room.campaign,
      mission: room.mission,
      by: 'host',
    });
  });

  socket.on('end_mission', (payload) => {
    const code = socketRoom.get(socket.id);
    const room = code && rooms.get(code);
    if (!room) return;
    room.state = 'lobby';
    room.updatedAt = Date.now();
    io.to(`room:${code}`).emit('mission_ended', payload || {});
  });

  // Real-time transforms: host<->guest only.
  socket.on('player_state', (data) => {
    const peer = peerOf(socket);
    if (peer) peer.volatile.emit('player_state', data);
  });

  // Host-authoritative enemy snapshots -> guest only.
  socket.on('enemy_snapshot', (data) => {
    const code = socketRoom.get(socket.id);
    const room = code && rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    if (room.guestId) io.to(room.guestId).volatile.emit('enemy_snapshot', data);
  });

  // Mission objectives / pickups / combat / dialogue events relayed to peer.
  socket.on('game_event', (data) => {
    const peer = peerOf(socket);
    if (peer) peer.emit('game_event', data);
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket);
  });
});

// Periodic cleanup of stale rooms
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.updatedAt > ROOM_TTL_MS) cleanupRoom(code);
  }
}, 60_000).unref();

/* ------------------------------------------------------------------ */
/* HTTP API + static client                                            */
/* ------------------------------------------------------------------ */

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'monster-city-2031', rooms: rooms.size, uptime: Math.round(process.uptime()) });
});

app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.get(String(req.params.code));
  if (!room) return res.status(404).json({ ok: false, error: 'not_found' });
  res.json({ ok: true, room: publicRoom(room) });
});

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { maxAge: '1h', index: 'index.html' }));
  // SPA fallback (Express 5 wildcard syntax)
  app.get('/*splat', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(DIST, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(503).type('text/plain').send('Client not built yet. Run: npm run build');
  });
}

server.listen(PORT, HOST, () => {
  console.log(`[monster-city-2031] listening on http://${HOST}:${PORT}`);
});

export { app, server, io, rooms };
