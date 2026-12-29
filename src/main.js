/**
 * MONSTER CITY 2031 SURVIVAL — application bootstrap & game flow.
 * Owns the world/input/audio/net singletons, the mission runtime lifecycle,
 * campaign progression, solo/multiplayer flows and the master frame loop.
 */

import { World } from './engine/world.js';
import { InputController } from './engine/input.js';
import { AudioEngine } from './engine/audio.js';
import { Net } from './game/net.js';
import { loadSave, writeSave, resetSave } from './game/save.js';
import { Inventory, STARTER, ITEMS } from './game/items.js';
import { getCampaign } from './game/missions.js';
import { MissionRuntime } from './game/runtime.js';
import { playCinematic } from './game/cinematics.js';
import { UIController } from './ui.js';

function starterList(char) {
  if (Array.isArray(STARTER)) return STARTER.slice();
  const list = STARTER && (STARTER[char] || STARTER.common);
  if (Array.isArray(list)) return list.slice();
  if (list && Array.isArray(list.items)) return list.items.slice();
  return char === 'police'
    ? ['baton', 'pistol', 'ammo', 'ammo', 'ammo', 'bandage', 'medkit', 'water', 'water', 'canned', 'canned', 'radio']
    : ['machete', 'crowbar', 'ammo', 'bandage', 'medkit', 'water', 'water', 'soda', 'canned', 'bread', 'energy', 'map'];
}

class App {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.root = document.getElementById('ui-root');
    this.save = loadSave();

    this.world = new World(this.canvas);
    this.input = new InputController(this.canvas);
    try { this.input.bindCanvasLook(); } catch { /* already bound by constructor */ }
    this.audio = new AudioEngine();
    this.audio.setMuted(!this.save.settings.sound);

    this.net = new Net();
    this.ui = new UIController(this);

    this.rt = null;
    this.active = null; // { mode:'solo'|'mp', char, missionIndex, campaignKey, role }
    this.state = 'menu'; // menu | lobby | cinematic | playing | result
    this.modal = null; // 'pause' | 'inventory' | null
    this.lobby = { campaign: 'police', mission: 0 };
    this._mpStarting = false;
    this._menuT = 0;
    this._last = 0;

    this._bindNet();
    window.addEventListener('resize', () => this.world.resize());
    window.addEventListener('pointerdown', () => this._wakeAudio(), { passive: true });
  }

  /* ------------------------------------------------------------- plumbing */

  _wakeAudio() {
    try {
      this.audio.start();
      this.audio.setMuted(!this.save.settings.sound);
    } catch { /* ignore */ }
  }

  persist() {
    writeSave(this.save);
  }

  toast(msg, kind = '', ms = 2400) {
    this.ui.toast(msg, kind, ms);
  }

  toggleSound() {
    this.save.settings.sound = !this.save.settings.sound;
    this.audio.setMuted(!this.save.settings.sound);
    if (this.save.settings.sound) this._wakeAudio();
    this.persist();
    this.ui.refreshSoundLabels();
    this.toast(this.save.settings.sound ? 'Sound on' : 'Sound off', '');
  }

  resetProgress() {
    this._disposeRuntime();
    this.save = resetSave();
    this.persist();
    this.toast('Progress reset', 'good');
    this.showMainMenu();
  }

  _disposeRuntime() {
    this._closeModalSilent();
    if (this.rt) {
      try { this.rt.dispose(); } catch { /* ignore */ }
      this.rt = null;
    }
    this.input.setEnabled(false);
    this.rt = null;
  }

  _closeModalSilent() {
    this.modal = null;
    this.ui._closeModal();
  }

  _showScreenState(state) {
    this.state = state;
    this._disposeRuntime();
    this.ui.hideScreens();
  }

  showMainMenu() {
    this._showScreenState('menu');
    this.ui.showMainMenu();
  }

  /* ------------------------------------------------------------- solo flow */

  openSoloSelect() {
    this._showScreenState('menu');
    this.ui.showCampaignSelect();
  }

  async openCampaign(char) {
    const camp = getCampaign('solo', char);
    const key = `solo:${char}`;
    this.save.lastCampaign = char;
    this.persist();
    this._disposeRuntime();
    this.ui.hideScreens();
    if (!this.save.introSeen[key] && camp.opening) {
      this.save.introSeen[key] = true;
      this.persist();
      this.state = 'cinematic';
      this._wakeAudio();
      try {
        await playCinematic(this.root, camp.opening, { onSting: () => this.audio.playCineSting() });
      } catch { /* ignore cine errors */ }
    }
    this.state = 'menu';
    this.ui.showMissionSelect(char, { backTo: 'main' });
  }

  async playOpening(char) {
    const camp = getCampaign('solo', char);
    if (!camp.opening) return;
    this._disposeRuntime();
    this.ui.hideScreens();
    this.state = 'cinematic';
    this._wakeAudio();
    try {
      await playCinematic(this.root, camp.opening, { onSting: () => this.audio.playCineSting() });
    } catch { /* ignore */ }
    this.state = 'menu';
    this.ui.showMissionSelect(char, { backTo: 'main' });
  }

  _soloInventory(char) {
    const saved = this.save.solo[char] && this.save.solo[char].inventory;
    if (saved && Array.isArray(saved.quick)) {
      try {
        return new Inventory({ quick: saved.quick, items: saved.items || [] });
      } catch { /* fall through to starter */ }
    }
    return Inventory.fromStarter(starterList(char));
  }

  async startSoloMission(char, missionIndex, opts = {}) {
    const camp = getCampaign('solo', char);
    const mission = camp.missions[missionIndex] || camp.missions[0];
    this._disposeRuntime();
    this.ui.hideScreens();
    this.state = 'cinematic';
    this._wakeAudio();
    this.active = { mode: 'solo', char, missionIndex, campaignKey: `solo:${char}`, role: 'solo' };

    if (!opts.skipCine && mission.cutscene) {
      try {
        await playCinematic(this.root, mission.cutscene, { onSting: () => this.audio.playCineSting() });
      } catch { /* ignore */ }
    }
    if (this.state !== 'cinematic') return; // user backed out

    const inv = this._soloInventory(char);
    this.rt = new MissionRuntime(this, {
      campaignKey: `solo:${char}`,
      missionIndex,
      multiplayer: false,
      role: 'solo',
      inventory: inv,
    });
    this.input.setEnabled(true);
    this.ui.resetHudSigs();
    this.ui.enterGame?.(this.rt);
    this.ui.showHud(true);
    this.modal = null;
    this.state = 'playing';
    this._wakeAudio();
    this.toast(`MISSION ${missionIndex + 1} — ${mission.title || mission.name || ''}`, 'good', 2800);
  }

  /* ------------------------------------------------------------- modals */

  openInventory() {
    if (this.state !== 'playing' || !this.rt) return;
    // BAG acts as a toggle: tapping it again closes the overlay.
    if (this.modal === 'inventory') {
      this.closeModal();
      return;
    }
    if (this.modal) return;
    this.modal = 'inventory';
    // Live overlay: the mission keeps running and controls stay enabled so items
    // can be selected and used while walking, running and rotating the camera.
    this.ui.showInventory(this.rt);
  }

  openPause() {
    if (this.state !== 'playing' || !this.rt) return;
    if (this.modal === 'inventory') {
      this.modal = null;
      this.ui._closeModal();
      if (this.active && this.active.mode === 'solo') this._saveSoloInventory();
    } else if (this.modal) {
      return;
    }
    this.modal = 'pause';
    this.rt.paused = true;
    this.input.setEnabled(false);
    this.ui.showPause();
  }

  closeModal() {
    if (!this.modal) return;
    const was = this.modal;
    this.modal = null;
    this.ui._closeModal();
    if (was === 'inventory' && this.rt && this.active && this.active.mode === 'solo') {
      this._saveSoloInventory();
    }
    if (this.rt && !this.rt.disposed && this.state === 'playing') {
      this.rt.paused = false;
      this.input.setEnabled(true);
    }
  }

  _saveSoloInventory() {
    if (!this.rt || !this.active || this.active.mode !== 'solo') return;
    const row = this.save.solo[this.active.char];
    if (row) row.inventory = this.rt.inv.toSave();
    this.persist();
  }

  restartMission() {
    if (!this.active) return;
    const { mode, char, missionIndex } = this.active;
    this._disposeRuntime();
    if (mode === 'mp') {
      // Host restarts via the room so both players stay in sync.
      if (this.net.role === 'host' && this.net.code) this.net.startMission(char, missionIndex);
      else this.returnToLobby();
      return;
    }
    this.startSoloMission(char, missionIndex, { skipCine: true });
  }

  quitToMenu() {
    const wasMp = this.active && this.active.mode === 'mp';
    if (wasMp) {
      try { if (this.rt && this.rt.multiplayer && this.net.role === 'host') this.net.endMission({ win: false, left: true }); } catch { /* ignore */ }
      this.net.leaveRoom();
    }
    this.active = null;
    this.showMainMenu();
  }

  /* ------------------------------------------------------------- results */

  onMissionEnd(result) {
    if (this.state !== 'playing' || !this.active) return;
    this.state = 'result';
    this.modal = null;
    this.ui._closeModal();
    this.input.setEnabled(false);
    const r = result || {};
    if (this.rt) {
      r.time = r.time ?? this.rt.time;
      r.kills = r.kills ?? this.rt.kills;
      r.score = r.score ?? this.rt.score;
    }
    this.ui.showResult(r, this.active, {
      onContinue: () => this._continueAfterMission(r),
      onRetry: () => this.restartMission(),
      onMissions: () => this._backToMissions(),
      onLobby: () => this.returnToLobby(),
      onMenu: () => this.quitToMenu(),
    });
  }

  _rewardWin(r) {
    const info = this.active;
    if (!info) return;
    const mode = info.mode === 'mp' ? 'mp' : 'solo';
    const row = this.save[mode][info.char] || (this.save[mode][info.char] = { unlocked: 1, completed: [] });
    if (r.win) {
      const camp = getCampaign(mode, info.char);
      const mission = camp.missions[info.missionIndex] || camp.missions[0];
      // grant mission reward items (solo inventory persists; co-op reward comes back to the room)
      if (this.rt && this.rt.inv) {
        for (const id of mission.reward || []) {
          if (!ITEMS[id]) continue;
          const qty = ITEMS[id].ammo ? 2 : 1;
          this.rt.inv.add(id, qty);
        }
      }
      if (!Array.isArray(row.completed)) row.completed = [];
      if (!row.completed.includes(info.missionIndex)) row.completed.push(info.missionIndex);
      row.unlocked = Math.max(row.unlocked || 1, Math.min(5, info.missionIndex + 2));
      if (mode === 'solo') {
        row.inventory = this.rt ? this.rt.inv.toSave() : row.inventory;
        row.hp = 240;
      }
      this.save.stats.missions = (this.save.stats.missions || 0) + 1;
      this.save.stats.kills = (this.save.stats.kills || 0) + (r.kills || 0);
    } else if (mode === 'solo') {
      row.deaths = (row.deaths || 0) + 1;
      if (this.rt) row.inventory = this.rt.inv.toSave();
    }
    this.persist();
  }

  async _continueAfterMission(r) {
    const info = this.active;
    if (!info) return;
    this._rewardWin(r);
    const mode = info.mode === 'mp' ? 'mp' : 'solo';
    const camp = getCampaign(mode, info.char);
    const mission = camp.missions[info.missionIndex] || camp.missions[0];
    const winner = !!r.win;

    const isMp = info.mode === 'mp';
    const roleHost = this.net.role === 'host';
    this._disposeRuntime();
    this.ui.hideScreens();
    this.state = 'cinematic';
    if (mission.outro) {
      try {
        await playCinematic(this.root, mission.outro, { onSting: () => this.audio.playCineSting() });
      } catch { /* ignore */ }
    }

    if (isMp) {
      if (!this.net.code) {
        // Room disappeared meanwhile
        this.active = null;
        this.state = 'menu';
        this.ui.showMainMenu();
        return;
      }
      if (winner && roleHost) {
        try { this.net.endMission({ win: true, mission: info.missionIndex }); } catch { /* ignore */ }
      }
      this.returnToLobby();
      if (winner) {
        const next = info.missionIndex + 2;
        this.toast(info.missionIndex < 4 ? `Co-op Mission ${info.missionIndex + 2} unlocked in this room.` : 'Co-op campaign complete — the city is free!', 'good', 3000);
      }
      return;
    }

    this.state = 'menu';
    const isLast = info.missionIndex >= camp.missions.length - 1;
    if (winner && isLast) {
      this.toast(`${camp.title} campaign complete — the city survives!`, 'good', 3600);
    } else if (winner) {
      this.toast(`Mission ${info.missionIndex + 2} unlocked!`, 'good', 3200);
    }
    this.active = null;
    this.ui.showMissionSelect(info.char, { backTo: 'main' });
  }

  _backToMissions() {
    const info = this.active;
    this._disposeRuntime();
    this.state = 'menu';
    if (info && info.mode === 'solo') {
      this.active = null;
      this.ui.showMissionSelect(info.char, { backTo: 'main' });
    } else {
      this.returnToLobby();
    }
  }

  /* ------------------------------------------------------------- lobby / multiplayer */

  _bindNet() {
    const net = this.net;
    net.on('room_update', (room) => {
      if (this.state === 'lobby') this.ui.renderLobby();
    });
    net.on('peer_joined', () => {
      if (this.state === 'lobby') {
        this.toast('Your friend joined the room!', 'good');
        this.ui.renderLobby();
      }
    });
    net.on('peer_left', () => {
      if (this.state === 'lobby') {
        this.toast('Your friend left the room.', 'warn');
        this.ui.renderLobby();
      }
    });
    net.on('room_config', (d) => {
      if (d && typeof d === 'object') {
        if (d.campaign === 'police' || d.campaign === 'rebel') this.lobby.campaign = d.campaign;
        if (Number.isFinite(Number(d.mission))) this.lobby.mission = Math.max(0, Math.min(4, Number(d.mission)));
      }
      if (this.state === 'lobby') this.ui.renderLobby();
    });
    net.on('mission_started', (d) => {
      if (!this.net.code) return;
      if (this.state === 'playing' || this.state === 'cinematic' || this.state === 'result' || this._mpStarting) return;
      const char = d && (d.campaign === 'rebel' || d.campaign === 'police') ? d.campaign : this.lobby.campaign;
      const mi = d && Number.isFinite(Number(d.mission)) ? Math.max(0, Math.min(4, Number(d.mission))) : this.lobby.mission;
      this.lobby.campaign = char;
      this.lobby.mission = mi;
      this.startMpMission(char, mi);
    });
    net.on('room_closed', () => {
      if (this.state === 'lobby') {
        this.toast('The room was closed.', 'warn');
        this.showMainMenu();
      } else if (this.state === 'cinematic' || this.state === 'result') {
        this.toast('The room was closed.', 'warn');
        this.active = null;
        this.showMainMenu();
      }
    });
    net.on('disconnected', () => {
      if (this.state === 'lobby' || this.state === 'menu') this.toast('Connection lost — reconnecting…', 'warn');
    });
    net.on('error', (msg) => {
      if (this.state === 'lobby') this.toast(this.ui.friendlyError(msg), 'danger');
    });
  }

  openLobby(opts = {}) {
    this._showScreenState('lobby');
    this.lobby = { campaign: 'police', mission: 0 };
    this.ui.showLobby(opts);
  }

  _readLobbyFromRoom(room) {
    if (!room) return;
    if (room.campaign === 'police' || room.campaign === 'rebel') this.lobby.campaign = room.campaign;
    if (Number.isFinite(Number(room.mission)) && room.mission !== null) {
      this.lobby.mission = Math.max(0, Math.min(4, Number(room.mission)));
    }
  }

  async createRoom() {
    this._wakeAudio();
    const res = await this.net.createRoom();
    if (!res || !res.ok) return res || { ok: false, error: 'not_connected' };
    this.lobby = { campaign: 'police', mission: 0 };
    this._readLobbyFromRoom(this.net.room);
    this.net.setConfig(this.lobby.campaign, this.lobby.mission);
    this.state = 'lobby';
    this.ui.renderLobby();
    this.toast(`Private room created — code ${res.code}`, 'good', 3000);
    return res;
  }

  async joinRoom(code) {
    this._wakeAudio();
    const res = await this.net.joinRoom(code);
    if (!res || !res.ok) return res || { ok: false, error: 'not_connected' };
    this.lobby = { campaign: 'police', mission: 0 };
    this._readLobbyFromRoom(res.room);
    this.state = 'lobby';
    this.ui.renderLobby();
    this.toast(`Joined room ${res.code}!`, 'good', 2600);
    return res;
  }

  leaveRoom() {
    try { this.net.leaveRoom(); } catch { /* ignore */ }
    this.active = null;
    this.showMainMenu();
  }

  setLobbyConfig(campaign, mission) {
    const c = campaign === 'rebel' ? 'rebel' : 'police';
    const m = Math.max(0, Math.min(4, Number(mission) || 0));
    this.lobby = { campaign: c, mission: m };
    if (this.net.code) this.net.setConfig(c, m);
    this.ui.renderLobby();
  }

  startMpFromLobby() {
    if (this.net.role !== 'host' || !this.net.code) return;
    const room = this.net.room;
    const players = (room && Array.isArray(room.players)) ? room.players : [];
    const selfId = this.net.selfId || (this.net.socket && this.net.socket.id);
    const hasPeer = players.some((p) => {
      const id = typeof p === 'string' ? p : p && (p.id || p.socketId);
      return id && id !== selfId;
    });
    if (!hasPeer) {
      this.toast(`Waiting for your friend — share code ${this.net.code}.`, 'warn');
      return;
    }
    this._wakeAudio();
    this.net.startMission(this.lobby.campaign, this.lobby.mission);
  }

  async startMpMission(char, missionIndex) {
    if (this._mpStarting) return;
    this._mpStarting = true;
    const role = this.net.role === 'guest' ? 'guest' : 'host';
    const camp = getCampaign('mp', char);
    const mission = camp.missions[missionIndex] || camp.missions[0];
    try {
      this._disposeRuntime();
      this.ui.hideScreens();
      this.state = 'cinematic';
      this._wakeAudio();
      this.active = {
        mode: 'mp',
        char,
        missionIndex,
        campaignKey: `mp:${char}`,
        role,
        multiplayer: true,
      };
      if (mission.cutscene) {
        try {
          await playCinematic(this.root, mission.cutscene, { onSting: () => this.audio.playCineSting() });
        } catch { /* ignore */ }
      }
      if (!this.net.code) {
        this.active = null;
        this.showMainMenu();
        return;
      }
      const inv = Inventory.fromStarter(starterList(char));
      this.rt = new MissionRuntime(this, {
        campaignKey: `mp:${char}`,
        missionIndex,
        multiplayer: true,
        role,
        inventory: inv,
      });
      this.input.setEnabled(true);
      this.ui.resetHudSigs();
      this.ui.showHud(true);
      this.modal = null;
      this.state = 'playing';
      this.toast(role === 'host' ? 'Co-op mission started — protect each other!' : 'Co-op mission started — find your friend!', 'good', 3000);
    } finally {
      this._mpStarting = false;
    }
  }

  returnToLobby() {
    this._disposeRuntime();
    this.active = null;
    if (!this.net.code) {
      this.showMainMenu();
      return;
    }
    this.state = 'lobby';
    this._readLobbyFromRoom(this.net.room);
    this.ui.showLobby();
  }

  /* ------------------------------------------------------------- frame loop */

  async _handleInviteLink() {
    let url;
    try {
      url = new URL(window.location.href);
    } catch {
      return;
    }
    const raw = url.searchParams.get('room');
    if (!raw) return;
    const code = String(raw).replace(/\D/g, '');
    // Remove the invite parameter so leaving/refreshing does not auto-join again.
    try {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch { /* ignore */ }
    if (!/^\d{4}$/.test(code)) {
      this.openLobby({ prefill: code.slice(0, 4), status: 'Invalid invite link — check the 4-digit code.', statusColor: 'var(--danger)' });
      return;
    }
    this.openLobby({ prefill: code, status: 'Joining private room…' });
    const res = await this.joinRoom(code);
    if (!res || !res.ok) {
      this.ui.setPreRoomStatus(this.ui.friendlyError(res && res.error), 'var(--danger)');
    }
  }

  start() {
    this.ui.showMainMenu();
    this._handleInviteLink();
    this._last = performance.now();
    const loop = (now) => {
      this._frame(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  _frame(now) {
    // Measure the real frame interval before clamping so the adaptive quality
    // controller can detect sustained mobile slowdowns accurately.
    const rawDt = (now - this._last) / 1000;
    const dt = Math.min(0.05, Math.max(0.0001, rawDt));
    this._last = now;

    if (this.rt && !this.rt.disposed) {
      this.rt.update(dt);
      this.ui.updateHud(this.rt);
    } else {
      // Menu backdrop: slow helicopter orbit over the 3D city.
      this._menuT += dt;
      const cam = this.world.camera;
      if (cam) {
        const a = this._menuT * 0.045 + 0.7;
        const r = 105;
        const y = 44 + Math.sin(this._menuT * 0.11) * 8;
        cam.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
        cam.lookAt(0, 8, 0);
        if (cam.fov && cam.fov !== 60) {
          cam.fov = 60;
          cam.updateProjectionMatrix();
        }
      }
      try { this.world.update(dt, { x: cam ? cam.position.x * 0.2 : 0, z: cam ? cam.position.z * 0.2 : 0 }); } catch { /* ignore */ }
    }
    try { this.world.render(); } catch (err) { console.error('[world] render error', err); }
    if (this.world.recordFrame) this.world.recordFrame(rawDt);
  }
}

function boot() {
  try {
    const app = new App();
    window.__MC = app;
    app.start();
  } catch (err) {
    console.error('[boot] failed to start game', err);
    const root = document.getElementById('ui-root');
    if (root) {
      root.innerHTML = `<div class="screen" style="padding:24px"><div class="panel"><h3>Unable to start 3D engine</h3><p>Your browser could not create a WebGL renderer. Try Chrome on Android with hardware acceleration enabled.</p><p style="color:var(--danger)">${String(err && err.message ? err.message : err)}</p></div></div>`;
    }
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
