/**
 * Socket.IO client for the private 2-player room system.
 * Thin wrapper: room lifecycle, relayed state/snapshots/events.
 */

import { io } from 'socket.io-client';

function makeRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export class Net {
  constructor() {
    this.socket = null;
    this.room = null;
    this.selfId = null;
    this.role = null; // 'host' | 'guest'
    this.code = null;
    this.connected = false;
    this._handlers = new Map();
  }

  on(event, fn) {
    if (!this._handlers.has(event)) this._handlers.set(event, new Set());
    this._handlers.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    const set = this._handlers.get(event);
    if (set) set.delete(fn);
  }

  _emit(event, payload) {
    const set = this._handlers.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error('[net] handler error', event, err);
      }
    }
  }

  connect() {
    if (this.socket) {
      if (!this.socket.connected) this.socket.connect();
      return;
    }
    // HTTP long-polling is real-time and works through the hosting proxy,
    // which rejects direct WebSocket upgrades with HTTP 400.
    this.socket = io({
      transports: ['polling'],
      reconnection: true,
      timeout: 8000,
    });

    this.socket.on('connect', () => {
      this.connected = true;
      this.selfId = this.socket.id;
      this._emit('connected');
    });
    this.socket.on('disconnect', (reason) => {
      this.connected = false;
      this._emit('disconnected', reason);
    });
    this.socket.on('connect_error', (err) => {
      this._emit('error', err?.message || 'connection_error');
    });

    this.socket.on('room_update', (room) => {
      this.room = room;
      this._emit('room_update', room);
    });
    this.socket.on('peer_joined', (d) => this._emit('peer_joined', d));
    this.socket.on('peer_left', (d) => {
      this.room = this.room ? { ...this.room, players: (this.room.players || []).filter((p) => p.id === this.selfId), full: false } : null;
      this._emit('peer_left', d);
    });
    this.socket.on('room_closed', (d) => {
      this.room = null;
      this.code = null;
      this.role = null;
      this._emit('room_closed', d);
    });
    this.socket.on('room_config', (d) => this._emit('room_config', d));
    this.socket.on('mission_started', (d) => this._emit('mission_started', d));
    this.socket.on('mission_ended', (d) => this._emit('mission_ended', d));
    this.socket.on('player_state', (d) => this._emit('player_state', d));
    this.socket.on('enemy_snapshot', (d) => this._emit('enemy_snapshot', d));
    this.socket.on('game_event', (d) => this._emit('game_event', d));
  }

  _waitForConnection(timeoutMs = 12000) {
    if (this.socket && this.socket.connected) return Promise.resolve(true);
    this.connect();
    const socket = this.socket;
    if (!socket) return Promise.resolve(false);
    if (socket.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.off('connect', onConnect);
        resolve(ok);
      };
      const onConnect = () => finish(true);
      const timer = setTimeout(() => {
        // The hosting proxy may reject an optional WebSocket upgrade while
        // polling remains healthy; trust the live Socket.IO session then.
        const transport = socket.io?.engine?.transport?.name;
        finish(socket.connected && (transport === 'polling' || transport === 'websocket'));
      }, timeoutMs);
      socket.on('connect', onConnect);
      if (socket.connected) finish(true);
    });
  }

  _call(event, payload, timeoutMs = 10000) {
    return new Promise((resolve) => {
      if (!this.socket) return resolve({ ok: false, error: 'not_connected' });
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: 'timeout' });
        }
      }, timeoutMs);
      try {
        this.socket.emit(event, payload ?? {}, (res) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res || { ok: false, error: 'no_response' });
        });
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ ok: false, error: 'emit_failed' });
        }
      }
    });
  }

  async createRoom() {
    if (this._createPending) return this._createPending;
    this._createPending = (async () => {
      const online = await this._waitForConnection();
      if (!online) return { ok: false, error: 'connection_error' };
      const requestId = makeRequestId();
      let res = { ok: false, error: 'timeout' };
      for (let attempt = 0; attempt < 2; attempt++) {
        res = await this._call('create_room', { requestId });
        if (res.ok || res.error !== 'timeout') break;
        if (!(await this._waitForConnection(8000))) break;
      }
      if (res.ok) {
        this.code = res.code;
        this.room = res.room;
        this.role = 'host';
        this.selfId = res.selfId || this.socket?.id;
      }
      return res;
    })();
    try {
      return await this._createPending;
    } finally {
      this._createPending = null;
    }
  }

  async joinRoom(code) {
    const online = await this._waitForConnection();
    if (!online) return { ok: false, error: 'connection_error' };
    const cleanCode = String(code || '').trim();
    let res = { ok: false, error: 'timeout' };
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await this._call('join_room', { code: cleanCode });
      if (res.ok || res.error !== 'timeout') break;
      if (!(await this._waitForConnection(8000))) break;
    }
    if (res.ok) {
      this.code = res.code;
      this.room = res.room;
      this.role = res.role || 'guest';
      this.selfId = res.selfId || this.socket?.id;
    }
    return res;
  }

  leaveRoom() {
    if (this.socket && this.code) this.socket.emit('leave_room', {});
    this.code = null;
    this.role = null;
    this.room = null;
    this._createPending = null;
  }

  setConfig(campaign, mission) {
    if (this.socket && this.code) this.socket.emit('room_config', { campaign, mission });
  }

  startMission(campaign, mission) {
    if (this.socket && this.code) this.socket.emit('start_mission', { campaign, mission });
  }

  endMission(payload = {}) {
    if (this.socket && this.code) this.socket.emit('end_mission', payload);
  }

  sendState(data) {
    if (this.socket && this.code) this.socket.volatile.emit('player_state', data);
  }

  sendSnapshot(data) {
    if (this.socket && this.code) this.socket.volatile.emit('enemy_snapshot', data);
  }

  sendEvent(data) {
    if (this.socket && this.code) this.socket.emit('game_event', data);
  }
}
