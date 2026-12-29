/**
 * MONSTER CITY 2031 SURVIVAL — UI layer (DOM).
 * Main menu (SOLO / MULTIGIOCATORE / POLIZIOTTO / RIBELLE), campaign select,
 * mission select, HUD with touch controls, inventory, pause, results and the
 * private-room multiplayer lobby. All interactive elements are real buttons.
 */

import { ITEMS, INV_CAPACITY, QUICK_SLOTS } from './game/items.js';
import { getCampaign, rewardText } from './game/missions.js';

const ICONS = {
  baton: '🛡️', pistol: '🔫', machete: '🔪', shotgun: '🧨', rifle: '🎯', crowbar: '⛏️',
  flashlight: '🔦', medkit: '💊', bandage: '🩹', canned: '🥫', bread: '🍞', mre: '🍱',
  water: '💧', soda: '🥤', energy: '⚡', ammo: '📦', radio: '📻', keycard: '💳',
  map: '🗺️', fuel: '⛽',
};
const icon = (id) => ICONS[id] || '📦';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtTime(sec) {
  const t = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
const mTitle = (m, i) => (m && (m.title || m.name)) || `Mission ${(i ?? 0) + 1}`;
const mBrief = (m) => (m && (m.brief || m.summary || m.desc)) || '';

export class UIController {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('ui-root');
    this.toastRoot = document.getElementById('toast-root');
    this.screenEl = null;
    this.modalEl = null;
    this.resultEl = null;
    this.hudEl = null;
    this.refs = {};
    this._sig = { obj: '', quick: '', peer: '' };
    this._invSel = null;
    this._invRt = null;
    this._buildHud();
  }

  /* ------------------------------------------------------------------ toast */

  toast(msg, kind = '', ms = 2400) {
    if (!this.toastRoot) return;
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    this.toastRoot.appendChild(el);
    while (this.toastRoot.children.length > 4) this.toastRoot.firstChild.remove();
    setTimeout(() => {
      el.classList.add('fade');
      setTimeout(() => el.remove(), 400);
    }, ms);
  }

  /* ------------------------------------------------------------------ HUD */

  _buildHud() {
    const el = document.createElement('div');
    el.className = 'hud hidden';
    el.id = 'hud';
    el.innerHTML = `
      <div class="crosshair" data-crosshair aria-hidden="true"></div>
      <div class="hud-top">
        <div class="vitals">
          <div class="bar-row"><span style="min-width:22px">HP</span><div class="bar hp" data-hp-bar><i data-hp-fill></i></div><span data-hp-text style="min-width:28px;text-align:right">100</span></div>
          <div class="bar-row"><span style="min-width:22px">STM</span><div class="bar stam"><i data-stam-fill></i></div></div>
          <div class="bar-row"><span style="min-width:22px">FOOD</span><div class="bar"><i data-hunger-fill style="background:linear-gradient(90deg,#ff9f43,#ffd06b)"></i></div></div>
          <div class="bar-row"><span style="min-width:22px">WATER</span><div class="bar"><i data-thirst-fill style="background:linear-gradient(90deg,#35d6ff,#8fe8ff)"></i></div></div>
          <div class="bar-row" data-peer-row style="display:none"><span style="min-width:22px">ALLY</span><div class="bar hp"><i data-peer-fill></i></div><span data-peer-text style="min-width:28px;text-align:right"></span></div>
        </div>
        <div class="clock-panel" data-clock>
          <div class="time" data-clock-time>08:00</div>
          <div class="phase" data-clock-phase>DAY</div>
        </div>
        <div class="objectives" data-objectives style="margin-right:50px"></div>
      </div>
      <button class="hud-reset-btn" type="button" data-pause aria-label="Pause">⏸</button>
      <div class="joystick" data-joystick><div class="knob"></div></div>
      <div data-prompt style="position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--safe-b) + 92px);padding:8px 16px;border-radius:999px;border:1px solid var(--accent);background:rgba(6,16,26,0.86);color:#fff;font-size:13px;font-weight:700;letter-spacing:1px;display:none;white-space:nowrap"></div>
      <div class="hotbar" data-hotbar></div>
      <div class="action-cluster">
        <div class="column">
          <button class="action-btn interact" type="button" data-act="interact" aria-label="Interact"><span class="ico">🤝</span>INTERACT</button>
          <button class="action-btn jump" type="button" data-act="jump" aria-label="Jump"><span class="ico">⤒</span>JUMP</button>
        </div>
        <div class="column">
          <button class="action-btn attack" type="button" data-act="attack" aria-label="Attack"><span class="ico">⚔️</span>ATTACK</button>
          <button class="action-btn" type="button" data-act="inventory" aria-label="Inventory"><span class="ico">🎒</span>BAG</button>
        </div>
      </div>`;
    this.root.appendChild(el);
    this.hudEl = el;
    const r = this.refs;
    r.hpBar = el.querySelector('[data-hp-bar]');
    r.hpFill = el.querySelector('[data-hp-fill]');
    r.hpText = el.querySelector('[data-hp-text]');
    r.stamFill = el.querySelector('[data-stam-fill]');
    r.hungerFill = el.querySelector('[data-hunger-fill]');
    r.thirstFill = el.querySelector('[data-thirst-fill]');
    r.peerRow = el.querySelector('[data-peer-row]');
    r.peerFill = el.querySelector('[data-peer-fill]');
    r.peerText = el.querySelector('[data-peer-text]');
    r.clock = el.querySelector('[data-clock]');
    r.clockTime = el.querySelector('[data-clock-time]');
    r.clockPhase = el.querySelector('[data-clock-phase]');
    r.objectives = el.querySelector('[data-objectives]');
    r.prompt = el.querySelector('[data-prompt]');
    r.hotbar = el.querySelector('[data-hotbar]');

    const input = this.app.input;
    input.bindJoystick(el.querySelector('[data-joystick]'), el.querySelector('[data-joystick] .knob'));
    for (const btn of el.querySelectorAll('[data-act]')) {
      const act = btn.dataset.act;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.app.audio.playUI();
        input.press(act);
        // ATTACK / INTERACT stay active while the finger is held down (and while
        // the other thumb keeps moving or drags the camera).
        if (act === 'attack' || act === 'interact') {
          input.hold(act);
          try {
            btn.setPointerCapture(e.pointerId);
          } catch (_) {}
        }
      });
      const release = (e) => {
        if (act === 'attack' || act === 'interact') input.unhold(act);
        if (e && e.cancelable) e.preventDefault();
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', () => input.unhold(act));
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    el.querySelector('[data-pause]').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.app.audio.playUI();
      this.app.openPause();
    });
    r.hotbar.addEventListener('pointerdown', (e) => {
      const s = e.target.closest('[data-slot]');
      if (!s || !this.app.rt) return;
      e.preventDefault();
      e.stopPropagation();
      this.app.audio.playUI();
      this.app.rt.useSlot(Number(s.dataset.slot));
    });

    // full-screen damage flash overlay
    const hurt = document.createElement('div');
    hurt.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:30;opacity:0;transition:opacity .5s ease;background:radial-gradient(circle at 50% 50%, transparent 35%, rgba(255,30,40,0.55) 100%)';
    this.root.appendChild(hurt);
    this.hurtEl = hurt;
  }

  showHud(show) {
    if (this.hudEl) this.hudEl.classList.toggle('hidden', !show);
  }

  flashDamage() {
    if (!this.hurtEl) return;
    this.hurtEl.style.transition = 'none';
    this.hurtEl.style.opacity = '1';
    void this.hurtEl.offsetWidth;
    this.hurtEl.style.transition = 'opacity .55s ease-out';
    this.hurtEl.style.opacity = '0';
  }

  /** Called every frame by the app while a mission is running. */
  updateHud(rt) {
    if (!rt || !this.hudEl) return;
    // Throttle HUD DOM work (~22 Hz max): the simulation stays 60 fps while
    // text/layout writes no longer trigger a style recalc on every frame.
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!this._hudDirty && now - (this._hudT || 0) < 45) return;
    this._hudT = now;
    this._hudDirty = false;
    const h = rt.getHud();
    const r = this.refs;
    this._refreshLiveInventory(rt, h);

    const hpPct = Math.max(0, Math.min(100, (h.hp / (h.maxHp || 100)) * 100));
    r.hpFill.style.width = `${hpPct}%`;
    r.hpBar.classList.toggle('low', hpPct < 30);
    r.hpText.textContent = `${h.hp} / ${h.maxHp || 100}`;
    r.stamFill.style.width = `${Math.max(0, Math.min(100, (h.stamina / (h.staminaMax || 100)) * 100))}%`;
    r.hungerFill.style.width = `${Math.max(0, Math.min(100, h.hunger))}%`;
    r.thirstFill.style.width = `${Math.max(0, Math.min(100, h.thirst))}%`;

    if (h.peer) {
      r.peerRow.style.display = '';
      r.peerFill.style.width = `${Math.max(0, Math.min(100, (h.peer.hp / (h.peer.maxHp || 100)) * 100))}%`;
      r.peerText.textContent = h.peer.dead ? 'DOWN' : `${h.peer.hp}`;
      r.peerText.style.color = h.peer.dead ? 'var(--danger)' : '';
    } else {
      r.peerRow.style.display = 'none';
    }

    const hrs = ((h.hours % 24) + 24) % 24;
    const hh = Math.floor(hrs);
    const mm = Math.floor((hrs - hh) * 60);
    r.clockTime.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    const isNight = h.night > 0.5;
    r.clock.classList.toggle('night', isNight);
    r.clockPhase.textContent = h.night > 0.62 ? 'NIGHT · MONSTERS ENRAGED' : isNight ? 'NIGHT' : 'DAY';

    // objectives list (rebuild on structural change only)
    const osig = h.objectives.map((o) => `${o.label}|${o.done ? 1 : 0}|${o.active ? 1 : 0}`).join('~');
    if (osig !== this._sig.obj) {
      this._sig.obj = osig;
      const rows = h.objectives.map((o) => {
        const mark = o.done ? '✓' : o.active ? '▸' : '○';
        return `<div class="obj ${o.done ? 'done' : ''} ${o.active ? 'active' : ''}"><span class="marker">${mark}</span><span>${esc(o.label)}</span></div>`;
      });
      rows.push('<div class="progress" data-obj-progress></div>');
      r.objectives.innerHTML = `<h4>OBJECTIVES</h4>${rows.join('')}`;
    }
    const prog = r.objectives.querySelector('[data-obj-progress]');
    if (prog) {
      const act = h.objectives.find((o) => o.active) || h.objectives.find((o) => !o.done);
      let txt = '';
      if (act) {
        if (act.total > 1) {
          const cur = Math.min(act.total, act.cur);
          txt = act.total >= 20 ? `${Math.ceil(cur)}s / ${act.total}s` : `${Math.floor(cur)} / ${act.total}`;
        }
        if (h.targetDist != null) txt += `${txt ? ' · ' : ''}${h.targetDist} m`;
      }
      prog.textContent = txt;
      prog.style.display = txt ? '' : 'none';
    }

    // prompt
    if (h.prompt) {
      r.prompt.textContent = h.prompt;
      r.prompt.style.display = 'block';
    } else if (r.prompt.style.display !== 'none') {
      r.prompt.style.display = 'none';
    }

    // hotbar
    const qsig = h.quick.map((q) => (q ? `${q.id}:${q.count}` : '-')).join('|') + `#${h.selected}`;
    if (qsig !== this._sig.quick) {
      this._sig.quick = qsig;
      r.hotbar.innerHTML = h.quick.map((q, i) => `
        <div class="slot ${i === h.selected ? 'selected' : ''} ${q ? '' : 'empty'}" data-slot="${i}">
          <span class="key">${i + 1}</span>
          <span class="icon">${q ? icon(q.id) : '·'}</span>
          ${q && q.count > 1 ? `<span class="count">${q.count}</span>` : ''}
        </div>`).join('');
    }
  }

  resetHudSigs() {
    this._sig = { obj: '', quick: '', peer: '' };
    if (this.refs.prompt) this.refs.prompt.style.display = 'none';
  }

  /* ------------------------------------------------------------------ screens */

  _clearScreen() {
    if (this.screenEl) {
      this.screenEl.remove();
      this.screenEl = null;
    }
  }

  _setScreen(html, cls = 'screen') {
    this._clearScreen();
    const el = document.createElement('section');
    el.className = cls;
    el.innerHTML = html;
    this.root.appendChild(el);
    this.screenEl = el;
    return el;
  }

  hideScreens() {
    this._clearScreen();
    this._closeModal();
    this.removeResult();
  }

  /* ------------------------------------------------------------------ main menu */

  showMainMenu() {
    this.hideScreens();
    this.showHud(false);
    const save = this.app.save;
    const soundOn = save.settings.sound;
    const el = this._setScreen(`
      <div class="screen-scroll" style="display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;width:100%">
        <h1 class="menu-title">MONSTER CITY<span>2031 SURVIVAL</span></h1>
        <p class="menu-sub">3D open-world survival · Survive the day, fight the night</p>
        <div class="menu-grid">
          <button class="btn menu-btn solo" type="button" data-menu="solo"><span>SOLO</span><span class="sub">2 campaigns · 5 missions each</span></button>
          <button class="btn menu-btn mp" type="button" data-menu="mp"><span>MULTIGIOCATORE</span><span class="sub">Private room · 4-digit code</span></button>
          <button class="btn menu-btn police" type="button" data-menu="police"><span>POLIZIOTTO</span><span class="sub">Campaign: Officer Marco Ferri</span></button>
          <button class="btn menu-btn rebel" type="button" data-menu="rebel"><span>RIBELLE</span><span class="sub">Campaign: Nico Varga</span></button>
        </div>
        <div class="menu-footer" style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap;justify-content:center">
          <button class="btn ghost sound-toggle" type="button" data-menu="sound">${soundOn ? '🔊 SOUND: ON' : '🔇 SOUND: OFF'}</button>
          <button class="btn ghost" type="button" data-menu="reset">RESET PROGRESS</button>
        </div>
        <p class="menu-sub" style="margin-top:12px;font-size:10px">Touch controls on Android · WASD + mouse on desktop</p>
      </div>`, 'screen menu-screen');

    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-menu]');
      if (!b) return;
      this.app.audio.playUI();
      const k = b.dataset.menu;
      if (k === 'solo') this.app.openSoloSelect();
      else if (k === 'mp') this.app.openLobby();
      else if (k === 'police' || k === 'rebel') this.app.openCampaign(k);
      else if (k === 'sound') this.app.toggleSound();
      else if (k === 'reset') this.showResetConfirm();
    });
  }

  showResetConfirm() {
    this._closeModal();
    const el = document.createElement('div');
    el.className = 'modal';
    el.innerHTML = `
      <div class="modal-panel" style="width:min(440px,100%)">
        <div class="modal-head"><h2>RESET PROGRESS?</h2></div>
        <div class="modal-body">
          <p style="color:var(--muted);font-size:13px;line-height:1.5">This deletes all saved mission progress, unlocks and inventory.</p>
          <div style="display:flex;gap:10px;margin-top:12px">
            <button class="btn ghost" type="button" data-reset="no" style="flex:1">CANCEL</button>
            <button class="btn danger" type="button" data-reset="yes" style="flex:1">RESET</button>
          </div>
        </div>
      </div>`;
    this.root.appendChild(el);
    this.modalEl = el;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-reset]');
      if (!b) return;
      this._closeModal();
      if (b.dataset.reset === 'yes') this.app.resetProgress();
    });
  }

  /* ------------------------------------------------------------------ campaign select (SOLO) */

  showCampaignSelect() {
    const save = this.app.save;
    const card = (char) => {
      const c = getCampaign('solo', char);
      const row = save.solo[char] || { unlocked: 1, completed: [] };
      const done = (row.completed || []).length;
      return `
        <button class="card" type="button" data-camp="${char}">
          <span class="badge">${char === 'police' ? '👮' : '🗡️'}</span>
          <span class="body">
            <h3>${esc(c.title)} — ${esc(c.hero)}</h3>
            <p>${esc(c.subtitle)}</p>
            <span class="tag">${done} / 5 MISSIONS COMPLETED</span>
          </span>
        </button>`;
    };
    const el = this._setScreen(`
      <div class="top-bar">
        <button class="back-btn" type="button" data-back aria-label="Back">←</button>
        <h2>SOLO — CHOOSE CAMPAIGN</h2>
        <span style="width:44px"></span>
      </div>
      <div class="screen-scroll">
        <div class="cards">
          ${card('police')}
          ${card('rebel')}
          <p class="menu-sub" style="margin-top:6px;font-size:10px">Each campaign has 5 story missions with objectives, cutscenes and rewards.</p>
        </div>
      </div>`, 'screen');
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-back]')) {
        this.app.audio.playUI();
        this.app.showMainMenu();
        return;
      }
      const c = e.target.closest('[data-camp]');
      if (c) {
        this.app.audio.playUI();
        this.app.openCampaign(c.dataset.camp);
      }
    });
  }

  /* ------------------------------------------------------------------ mission select (solo campaign) */

  showMissionSelect(char, opts = {}) {
    const app = this.app;
    const save = app.save;
    const camp = getCampaign('solo', char);
    const row = save.solo[char] || { unlocked: 1, completed: [] };
    const unlocked = row.unlocked || 1;
    const completed = row.completed || [];
    const cards = camp.missions.map((m, i) => {
      const locked = i + 1 > unlocked;
      const done = completed.includes(i);
      return `
        <button class="card ${locked ? 'locked' : ''} ${done ? 'done' : ''}" type="button" data-mission="${i}">
          <span class="badge">${locked ? '🔒' : done ? '✓' : i + 1}</span>
          <span class="body">
            <h3>MISSION ${i + 1} — ${esc(mTitle(m, i))}</h3>
            <p>${esc(mBrief(m))}</p>
            <span class="tag">${locked ? `LOCKED · CLEAR MISSION ${i}` : done ? 'COMPLETED · REPLAY' : 'PLAY'}</span>
          </span>
        </button>`;
    }).join('');

    const el = this._setScreen(`
      <div class="top-bar">
        <button class="back-btn" type="button" data-back aria-label="Back">←</button>
        <h2>${esc(camp.title)} — SOLO</h2>
        <span style="width:44px"></span>
      </div>
      <div class="screen-scroll">
        <div class="panel" style="margin-bottom:12px">
          <h3>${esc(camp.subtitle)}</h3>
          <p><b style="color:var(--accent-2)">${esc(camp.hero)}</b></p>
          <p>${esc(camp.story)}</p>
          <button class="btn ghost" type="button" data-story style="width:100%">▶ WATCH OPENING STORY</button>
        </div>
        <div class="cards">${cards}</div>
      </div>`, 'screen');

    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-back]')) {
        app.audio.playUI();
        if (opts.backTo === 'main') app.showMainMenu();
        else this.showCampaignSelect();
        return;
      }
      if (e.target.closest('[data-story]')) {
        app.audio.playUI();
        app.playOpening(char);
        return;
      }
      const c = e.target.closest('[data-mission]');
      if (!c) return;
      app.audio.playUI();
      const i = Number(c.dataset.mission);
      if (i + 1 > unlocked) {
        this.toast(`Locked — complete Mission ${i} first.`, 'warn');
        return;
      }
      app.startSoloMission(char, i);
    });
  }

  /* ------------------------------------------------------------------ pause / inventory modals */

  _closeModal() {
    if (this.modalEl) {
      this.modalEl.remove();
      this.modalEl = null;
    }
    this._invRt = null;
  }

  removeResult() {
    if (this.resultEl) {
      this.resultEl.remove();
      this.resultEl = null;
    }
  }

  showPause() {
    this._closeModal();
    const info = this.app.active || {};
    const camp = getCampaign(info.mode === 'mp' ? 'mp' : 'solo', info.char || 'police');
    const mission = camp.missions[info.missionIndex || 0] || camp.missions[0];
    const soundOn = this.app.save.settings.sound;
    const el = document.createElement('div');
    el.className = 'modal';
    el.setAttribute('data-modal', 'pause');
    el.innerHTML = `
      <div class="modal-panel" style="width:min(460px,100%)">
        <div class="modal-head"><h2>PAUSED</h2></div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:10px">
          <p style="margin:0;color:var(--accent);font-size:12px;letter-spacing:1.5px">${esc(camp.title)} · MISSION ${(info.missionIndex || 0) + 1}</p>
          <p style="margin:0;font-weight:700;font-size:17px">${esc(mTitle(mission, info.missionIndex || 0))}</p>
          <p style="margin:0;color:var(--muted);font-size:12px;line-height:1.5">Joystick to move · swipe to look · ATTACK / INTERACT / JUMP / BAG buttons. Desktop: WASD, mouse drag, Space, E, F, I.</p>
          <button class="btn primary" type="button" data-pause-act="resume">▶ RESUME</button>
          ${info.mode === 'mp' ? '' : '<button class="btn" type="button" data-pause-act="restart">↻ RESTART MISSION</button>'}
          <button class="btn ghost sound-toggle" type="button" data-pause-act="sound">${soundOn ? '🔊 SOUND: ON' : '🔇 SOUND: OFF'}</button>
          <button class="btn danger" type="button" data-pause-act="quit">${info.mode === 'mp' ? 'LEAVE ROOM' : 'QUIT TO MENU'}</button>
        </div>
      </div>`;
    this.root.appendChild(el);
    this.modalEl = el;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pause-act]');
      if (!b) return;
      this.app.audio.playUI();
      const act = b.dataset.pauseAct;
      if (act === 'resume') this.app.closeModal();
      else if (act === 'restart') this.app.restartMission();
      else if (act === 'sound') this.app.toggleSound();
      else if (act === 'quit') this.app.quitToMenu();
    });
  }

  showInventory(rt) {
    this._closeModal();
    this._invRt = rt;
    this._invSel = null;
    this._invSig = '';
    const el = document.createElement('div');
    el.className = 'modal inv-live';
    el.setAttribute('data-modal', 'inventory');
    el.innerHTML = `
      <div class="modal-panel">
        <div class="modal-head">
          <h2>INVENTORY</h2>
          <span data-inv-cap style="font-size:11px;color:var(--accent-2);letter-spacing:1px"></span>
          <button class="btn ghost" type="button" data-inv-close style="min-height:40px;padding:6px 14px">CLOSE</button>
        </div>
        <div class="modal-body">
          <div data-inv-quick style="display:flex;gap:8px;justify-content:center;margin-bottom:10px"></div>
          <div class="inv-detail" data-inv-detail></div>
          <div class="inv-grid" data-inv-grid></div>
        </div>
      </div>`;
    this.root.appendChild(el);
    this.modalEl = el;
    // Immediate pointerdown handling: items, quick slots, USE/DROP and CLOSE all
    // respond while another finger is still holding the joystick or dragging the view.
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.target.closest('[data-inv-close]')) {
        this.app.audio.playUI();
        this.app.closeModal();
        return;
      }
      const quick = e.target.closest('[data-quick]');
      if (quick) {
        this.app.audio.playUI();
        rt.useSlot(Number(quick.dataset.quick));
        this._invSel = null;
        this._renderInventory();
        return;
      }
      const cell = e.target.closest('[data-item]');
      if (cell) {
        this.app.audio.playUI();
        this._invSel = cell.dataset.item;
        this._renderInventory();
        return;
      }
      const act = e.target.closest('[data-inv-act]');
      if (act) {
        this.app.audio.playUI();
        this._invAction(act.dataset.invAct);
      }
    });
    this._renderInventory();
  }

  /** Keeps the open inventory sheet in sync while the mission keeps running. */
  _refreshLiveInventory(rt, h) {
    const el = this.modalEl;
    if (!el || el.dataset.modal !== 'inventory' || this._invRt !== rt) return;
    if (rt.disposed || rt.paused || !rt.inv) return;
    const inv = rt.inv;
    const save = typeof inv.toSave === 'function' ? JSON.stringify(inv.toSave()) : '';
    const sig = `${save}|${rt.selected}|${this._invSel || ''}|${h.hp}|${h.hunger}|${h.thirst}|${h.stamina}`;
    if (sig === this._invSig) return;
    this._invSig = sig;
    this._renderInventory();
  }

  _renderInventory() {
    const rt = this._invRt;
    const el = this.modalEl;
    if (!rt || !el || rt.disposed) return;
    const inv = rt.inv;

    el.querySelector('[data-inv-cap]').textContent = `${inv.used} / ${INV_CAPACITY} ITEMS`;

    // quick slots strip
    const qEl = el.querySelector('[data-inv-quick]');
    qEl.innerHTML = inv.quick.map((id, i) => {
      const cnt = id ? inv.count(id) : 0;
      const ok = id && cnt > 0;
      return `<button type="button" data-quick="${i}" class="inv-cell ${ok ? ITEMS[id]?.cat || 'equipment' : 'empty'} ${i === rt.selected ? 'quick' : ''}"
          style="width:52px;height:52px;flex:none" title="Quick slot ${i + 1}">
          <span style="font-size:20px;line-height:1">${ok ? icon(id) : '·'}</span>
          ${ok && cnt > 1 ? `<b style="position:absolute;right:3px;bottom:2px;font-size:10px;color:var(--accent-2)">${cnt}</b>` : ''}
          <b style="position:absolute;left:4px;top:2px;font-size:9px;color:var(--muted)">${i + 1}</b>
        </button>`;
    }).join('');

    // detail panel
    const dEl = el.querySelector('[data-inv-detail]');
    const sel = this._invSel && inv.count(this._invSel) > 0 ? ITEMS[this._invSel] : null;
    if (sel) {
      dEl.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px">
          <span style="font-size:26px">${icon(sel.id)}</span>
          <div style="flex:1;min-width:0">
            <div style="font-weight:800;font-size:15px">${esc(sel.name)} <span style="color:var(--muted);font-weight:500;font-size:11px">×${inv.count(sel.id)} · ${esc(sel.cat)}</span></div>
            <div style="color:var(--muted);font-size:12px;line-height:1.4">${esc(sel.desc || '')}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn primary" type="button" data-inv-act="use" style="flex:1;min-height:44px">${sel.heal || sel.food || sel.thirst || sel.stamina ? 'USE' : 'EQUIP'}</button>
          <button class="btn ghost" type="button" data-inv-act="drop" style="flex:1;min-height:44px">DROP</button>
        </div>`;
    } else {
      dEl.innerHTML = '<div style="color:var(--muted);font-size:12px;text-align:center">Tap an item to inspect it. Weapons &amp; tools go into the 5 quick slots. Food, drinks and meds restore your vitals.</div>';
    }

    // grid: carried items + empty capacity cells
    const gEl = el.querySelector('[data-inv-grid]');
    const quickOf = new Map();
    inv.quick.forEach((id, i) => { if (id && !quickOf.has(id)) quickOf.set(id, i + 1); });
    let cells = '';
    for (const e of inv.bag) {
      const def = ITEMS[e.id] || { name: e.id, cat: 'equipment' };
      const qn = quickOf.get(e.id);
      cells += `<button type="button" data-item="${e.id}" class="inv-cell ${def.cat} ${qn ? 'quick' : ''}"
          style="position:relative${this._invSel === e.id ? ';outline:2px solid var(--accent)' : ''}" title="${esc(def.name)}">
          <span style="font-size:20px;line-height:1">${icon(e.id)}</span>
          <b style="position:absolute;right:3px;bottom:2px;font-size:10px;color:var(--accent-2)">${e.qty}</b>
          ${qn ? `<b style="position:absolute;left:4px;top:2px;font-size:8px;color:var(--accent)">Q${qn}</b>` : ''}
        </button>`;
    }
    const empty = Math.max(0, INV_CAPACITY - inv.used);
    for (let i = 0; i < Math.min(empty, INV_CAPACITY); i++) cells += '<div class="inv-cell empty"></div>';
    gEl.innerHTML = cells;
  }

  _invAction(kind) {
    const rt = this._invRt;
    const id = this._invSel;
    if (!rt || !id || rt.disposed) return;
    const def = ITEMS[id] || { name: id };
    if (kind === 'use') {
      const res = rt.useItem(id) || {};
      this.toast(res.message || (res.ok ? `${def.name} used.` : `Cannot use ${def.name}.`), res.ok ? 'good' : 'warn');
      if (!rt.inv.count(id)) this._invSel = null;
    } else if (kind === 'drop') {
      const res = rt.dropItem(id);
      if (res === false) this.toast(`Can't drop ${def.name}.`, 'warn');
      else this.toast(res && res.message ? res.message : `Dropped ${def.name}.`, '');
      if (!rt.inv.count(id)) this._invSel = null;
    }
    this._renderInventory();
  }

  /* ------------------------------------------------------------------ result screen */

  showResult(result, info, handlers) {
    this.removeResult();
    this.showHud(false);
    const win = !!result.win;
    const camp = getCampaign(info.mode === 'mp' ? 'mp' : 'solo', info.char || 'police');
    const mission = camp.missions[info.missionIndex || 0] || camp.missions[0];
    const isMp = info.mode === 'mp';
    const rewards = (mission.reward || []).map((id) => (ITEMS[id] ? ITEMS[id].name : id));

    const stat = (label, value) => `<div style="flex:1;min-width:84px;text-align:center;border:1px solid var(--line);border-radius:12px;padding:8px 6px;background:rgba(255,255,255,0.04)"><div style="font-size:10px;color:var(--muted);letter-spacing:1.4px">${label}</div><div style="font-size:19px;font-weight:800;color:#fff">${value}</div></div>`;

    const buttons = win
      ? `<button class="btn primary" type="button" data-res="continue">▶ CONTINUE</button>
         ${isMp
            ? '<button class="btn ghost" type="button" data-res="menu">MAIN MENU</button>'
            : '<button class="btn ghost" type="button" data-res="missions">MISSION SELECT</button>'}`
      : `${isMp
            ? `<button class="btn primary" type="button" data-res="lobby">↩ BACK TO ROOM</button>`
            : `<button class="btn primary" type="button" data-res="retry">↻ RETRY MISSION</button>
               <button class="btn ghost" type="button" data-res="missions">MISSION SELECT</button>`}
         <button class="btn danger" type="button" data-res="menu">MAIN MENU</button>`;

    const el = document.createElement('div');
    el.className = 'modal';
    el.setAttribute('data-result', win ? 'win' : 'fail');
    el.innerHTML = `
      <div class="modal-panel" style="width:min(520px,100%)">
        <div class="modal-head">
          <h2 style="color:${win ? 'var(--ok)' : 'var(--danger)'};text-shadow:0 0 18px ${win ? 'rgba(70,224,124,0.45)' : 'rgba(255,59,69,0.45)'}">${win ? 'MISSION COMPLETE' : 'MISSION FAILED'}</h2>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:12px">
          <p style="margin:0;text-align:center;color:var(--accent);font-size:12px;letter-spacing:1.6px">${esc(camp.title)} · MISSION ${(info.missionIndex || 0) + 1}</p>
          <p style="margin:0;text-align:center;font-weight:800;font-size:19px">${esc(mTitle(mission, info.missionIndex || 0))}</p>
          ${win
            ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${stat('TIME', fmtTime(result.time))}${stat('KILLS', result.kills ?? 0)}${stat('SCORE', result.score ?? 0)}</div>
               ${rewards.length ? `<div style="text-align:center;font-size:12px;color:var(--accent-2)">REWARD: ${esc(rewardText(rewards))}</div>` : ''}`
            : `<p style="margin:0;text-align:center;color:var(--muted);font-size:13px;line-height:1.5">${esc(result.reasonText || 'The city claimed you. Regroup and try again — stay moving, eat and drink, and never fight monsters at night without a weapon.')}</p>`}
          <div style="display:flex;flex-direction:column;gap:10px;margin-top:4px">${buttons}</div>
        </div>
      </div>`;
    this.root.appendChild(el);
    this.resultEl = el;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-res]');
      if (!b) return;
      this.app.audio.playUI();
      const k = b.dataset.res;
      if (k === 'continue' && handlers.onContinue) handlers.onContinue();
      else if (k === 'retry' && handlers.onRetry) handlers.onRetry();
      else if (k === 'missions' && handlers.onMissions) handlers.onMissions();
      else if (k === 'lobby' && handlers.onLobby) handlers.onLobby();
      else if (k === 'menu' && handlers.onMenu) handlers.onMenu();
    });
  }

  /* ------------------------------------------------------------------ multiplayer lobby */

  showLobby(opts = {}) {
    this.hideScreens();
    this.showHud(false);
    this.renderLobby(opts);
  }

  _inviteLink(code) {
    try {
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('room', code);
      return url.toString();
    } catch {
      return `${window.location.origin}${window.location.pathname}?room=${code}`;
    }
  }

  async _copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fall through to legacy copy */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  setPreRoomStatus(txt, color = 'var(--accent-2)') {
    if (typeof this._mpStatus === 'function') this._mpStatus(txt, color);
  }

  renderLobby(preRoomOpts = {}) {
    const app = this.app;
    const net = app.net;
    if (!net.code || !net.room) {
      this._renderPreRoom(preRoomOpts);
      return;
    }
    const room = net.room;
    const role = net.role === 'guest' ? 'guest' : 'host';
    const selfId = net.selfId || (net.socket && net.socket.id);
    const players = Array.isArray(room.players) ? room.players : [];
    const peerConnected = players.some((p) => {
      const id = typeof p === 'string' ? p : p.id || p.socketId;
      return id && id !== selfId;
    });
    const cfg = app.lobby;
    const camp = getCampaign('mp', cfg.campaign);
    const mission = camp.missions[cfg.mission] || camp.missions[0];
    const invite = this._inviteLink(net.code);

    let setupHtml = '';
    if (role === 'host') {
      const row = app.save.mp[cfg.campaign] || { unlocked: 1, completed: [] };
      const unlocked = row.unlocked || 1;
      const cards = camp.missions.map((m, i) => {
        const locked = i + 1 > unlocked;
        const sel = i === cfg.mission;
        return `<button class="card ${locked ? 'locked' : ''} ${sel ? 'done' : ''}" type="button" data-mp-mission="${i}" data-locked="${locked ? 1 : 0}">
            <span class="badge">${locked ? '🔒' : i + 1}</span>
            <span class="body"><h3>MISSION ${i + 1} — ${esc(mTitle(m, i))}</h3><p>${esc(mBrief(m))}</p>
            <span class="tag">${locked ? `LOCKED · CLEAR MISSION ${i} FIRST` : sel ? 'SELECTED' : 'SELECT'}</span></span>
          </button>`;
      }).join('');
      setupHtml = `
        <div class="panel">
          <h3>1 · CHOOSE CAMPAIGN</h3>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn ${cfg.campaign === 'police' ? 'primary' : ''}" type="button" data-mp-camp="police" style="flex:1">POLIZIOTTO</button>
            <button class="btn ${cfg.campaign === 'rebel' ? 'primary' : ''}" type="button" data-mp-camp="rebel" style="flex:1">RIBELLE</button>
          </div>
          <h3 style="margin-top:14px">2 · CHOOSE MISSION</h3>
          <div class="cards">${cards}</div>
          <button class="btn primary" type="button" data-mp-start style="width:100%;margin-top:14px" ${peerConnected ? '' : 'disabled'}>
            ${peerConnected ? '▶ START CO-OP MISSION' : 'WAITING FOR YOUR FRIEND TO JOIN…'}
          </button>
        </div>`;
    } else {
      setupHtml = `
        <div class="panel">
          <h3>HOST'S SELECTION</h3>
          <p style="color:var(--accent);font-size:12px;letter-spacing:1.5px">${esc(camp.title)} · MISSION ${cfg.mission + 1}</p>
          <p style="font-weight:800;color:#fff;font-size:17px;margin-bottom:6px">${esc(mTitle(mission, cfg.mission))}</p>
          <p>${esc(mBrief(mission))}</p>
          <p style="color:var(--accent-2)">Waiting for the host to start the mission…</p>
        </div>`;
    }

    const el = this._setScreen(`
      <div class="top-bar">
        <button class="back-btn" type="button" data-mp-leave aria-label="Leave room">←</button>
        <h2>PRIVATE ROOM</h2>
        <span style="width:44px"></span>
      </div>
      <div class="screen-scroll">
        <div class="panel" style="text-align:center">
          <h3>SHARE THIS CODE WITH YOUR FRIEND</h3>
          <div class="room-code-big">${esc(net.code)}</div>
          ${role === 'host' ? `
          <div class="invite-link-row">
            <input class="invite-link-input" type="text" readonly value="${esc(invite)}" aria-label="Invite link" data-mp-invite>
            <button class="btn" type="button" data-mp-copy style="width:auto;flex:0 0 auto;padding:10px 14px">COPY LINK</button>
          </div>
          <p style="margin-bottom:12px;font-size:11px;color:var(--muted)">Your friend can also open this link to join automatically.</p>` : ''}
          <p style="margin-bottom:10px">Private room for exactly two players. Nobody else can join once your friend is in.</p>
          <div class="player-slot"><span><span class="dot"></span>YOU · ${role === 'host' ? 'HOST (POLIZIOTTO)' : 'GUEST (RIBELLE)'}</span><span style="color:var(--accent)">${role.toUpperCase()}</span></div>
          <div class="player-slot ${peerConnected ? '' : 'empty'}"><span><span class="dot"></span>${peerConnected ? 'FRIEND CONNECTED' : 'WAITING FOR FRIEND…'}</span><span>${peerConnected ? 'READY' : 'EMPTY SLOT'}</span></div>
        </div>
        ${setupHtml}
        <button class="btn danger" type="button" data-mp-leave style="width:100%">LEAVE ROOM</button>
        <p class="menu-sub" style="margin-top:10px;font-size:10px">Co-op story: two childhood friends separated by the outbreak, fighting to reunite and survive Monster City.</p>
      </div>`, 'screen');

    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-mp-leave]')) {
        app.audio.playUI();
        app.leaveRoom();
        return;
      }
      if (e.target.closest('[data-mp-copy]')) {
        app.audio.playUI();
        this._copyText(this._inviteLink(net.code)).then((ok) => {
          this.toast(ok ? 'Invite link copied — send it to your friend.' : 'Copy failed — share the 4-digit code instead.', ok ? 'good' : 'warn');
        });
        return;
      }
      if (role !== 'host') return;
      const campBtn = e.target.closest('[data-mp-camp]');
      if (campBtn) {
        app.audio.playUI();
        app.setLobbyConfig(campBtn.dataset.mpCamp, 0);
        return;
      }
      const mCard = e.target.closest('[data-mp-mission]');
      if (mCard) {
        app.audio.playUI();
        if (mCard.dataset.locked === '1') {
          this.toast(`Locked — clear Mission ${Number(mCard.dataset.mpMission)} in co-op first.`, 'warn');
          return;
        }
        app.setLobbyConfig(app.lobby.campaign, Number(mCard.dataset.mpMission));
        return;
      }
      if (e.target.closest('[data-mp-start]')) {
        app.audio.playUI();
        app.startMpFromLobby();
      }
    });
  }

  _renderPreRoom(opts = {}) {
    const soundOn = this.app.save.settings.sound;
    const prefill = String(opts.prefill || '').replace(/\D/g, '').slice(0, 4);
    const el = this._setScreen(`
      <div class="top-bar">
        <button class="back-btn" type="button" data-back aria-label="Back">←</button>
        <h2>MULTIGIOCATORE</h2>
        <span style="width:44px"></span>
      </div>
      <div class="screen-scroll">
        <div class="panel">
          <h3>PRIVATE CO-OP · 2 FRIENDS ONLY</h3>
          <p>Create a private room and share the 4-digit code with your friend. You will both see each other in the same 3D city, with synchronized characters, enemies, objectives and mission events.</p>
          <div class="story-box">Marco and Nico grew up together in Monster City. When the outbreak tore their families apart, they were separated for years. Now they fight side by side to reunite and survive the city — one police officer, one rebel.</div>
          <button class="btn primary" type="button" data-mp="create" style="width:100%;margin-top:14px">CREATE PRIVATE ROOM</button>
          <p style="margin-top:8px;color:var(--accent-2);min-height:16px;font-size:12px" data-mp-status></p>
        </div>
        <div class="panel">
          <h3>JOIN A FRIEND</h3>
          <p>Enter the 4-digit code your friend gave you.</p>
          <div class="code-input-row">
            ${[0, 1, 2, 3].map((i) => `<input class="code-digit" type="tel" inputmode="numeric" pattern="[0-9]*" maxlength="1" autocomplete="off" data-code aria-label="Room code digit" value="${esc(prefill[i] || '')}">`).join('')}
          </div>
          <button class="btn" type="button" data-mp="join" style="width:100%">JOIN WITH CODE</button>
        </div>
        <button class="btn ghost sound-toggle" type="button" data-mp="sound">${soundOn ? '🔊 SOUND: ON' : '🔇 SOUND: OFF'}</button>
      </div>`, 'screen');

    const inputs = [...el.querySelectorAll('[data-code]')];
    const code = () => inputs.map((i) => i.value).join('');

    inputs.forEach((inp, idx) => {
      inp.addEventListener('input', () => {
        inp.value = inp.value.replace(/\D/g, '').slice(-1);
        if (inp.value && idx < inputs.length - 1) inputs[idx + 1].focus();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !inp.value && idx > 0) inputs[idx - 1].focus();
        else if (e.key === 'Enter') el.querySelector('[data-mp="join"]').click();
      });
      inp.addEventListener('focus', () => inp.select());
    });

    const setStatus = (txt, color = 'var(--accent-2)') => {
      const s = el.querySelector('[data-mp-status]');
      if (s) {
        s.textContent = txt;
        s.style.color = color;
      }
    };
    this._mpStatus = setStatus;
    if (opts.status) setStatus(opts.status, opts.statusColor || 'var(--accent-2)');

    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-back]')) {
        this.app.audio.playUI();
        this.app.showMainMenu();
        return;
      }
      const b = e.target.closest('[data-mp]');
      if (!b) return;
      this.app.audio.playUI();
      const act = b.dataset.mp;
      if (act === 'create') {
        setStatus('Creating private room…');
        this.app.createRoom().then((res) => {
          if (res && !res.ok) setStatus(this.friendlyError(res.error), 'var(--danger)');
        });
      } else if (act === 'join') {
        const c = code();
        if (c.length !== 4) {
          this.toast('Enter the 4-digit room code.', 'warn');
          inputs[c.length]?.focus();
          return;
        }
        setStatus('Joining room…');
        this.app.joinRoom(c).then((res) => {
          if (res && !res.ok) setStatus(this.friendlyError(res.error), 'var(--danger)');
        });
      } else if (act === 'sound') {
        this.app.toggleSound();
      }
    });
  }

  friendlyError(err) {
    const map = {
      invalid_code: 'Code must be exactly 4 digits.',
      not_found: 'No private room uses that code. Check it with your friend.',
      room_full: 'That room already has two players. Private rooms are limited to 2 friends.',
      already_host: 'You are already the host of this room.',
      server_full: 'The lobby service is full. Try again in a moment.',
      not_connected: 'No connection to the game server. Check your internet and retry.',
      timeout: 'The server did not answer. Check your connection and retry.',
      connection_error: 'No connection to the game server. Check your internet and retry.',
    };
    return map[err] || `Connection failed (${err || 'unknown'}). Try again.`;
  }

  refreshSoundLabels() {
    const on = this.app.save.settings.sound;
    for (const b of this.root.querySelectorAll('.sound-toggle')) {
      b.textContent = on ? '🔊 SOUND: ON' : '🔇 SOUND: OFF';
    }
  }
}
