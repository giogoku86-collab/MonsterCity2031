/**
 * MONSTER CITY 2031 SURVIVAL — mission runtime.
 * Owns one live mission: player, enemies, pickups, survivors, objectives,
 * survival vitals and the host/guest multiplayer synchronisation.
 *
 * Roles:
 *  - 'solo'  : fully local simulation.
 *  - 'host'  : authoritative simulation; streams enemy snapshots + objective
 *              state to the guest and relays mission end.
 *  - 'guest' : renders its own player, applies host snapshots and forwards its
 *              hits / pickups / rescues to the host.
 */

import * as THREE from 'three';
import { Player } from '../engine/player.js';
import { EnemyManager } from '../engine/enemies.js';
import { RemotePlayer } from '../engine/remote.js';
import { Beacon, makePickupMesh } from '../engine/markers.js';
import { buildHumanoid, animateHumanoid } from '../engine/actors.js';
import { ITEMS } from './items.js';
import { getCampaign } from './missions.js';
import { clamp, angleLerp } from '../engine/utils.js';

const PICKUP_RADIUS = 2.3;
const SURVIVOR_RADIUS = 3.4;
const INTERACT_DEFAULT_R = 5;
const FISTS = { id: 'fists', name: 'Fists', dmg: 13, range: 2.1, maxRange: 2.1, cooldown: 0.46 };
const MP_STATE_INTERVAL = 0.066;
const MP_SNAP_INTERVAL = 0.1;
const MP_SYNC_INTERVAL = 0.45;
const LOOT_TABLE = ['water', 'canned', 'bandage', 'ammo', 'soda', 'bread'];

/* ------------------------------------------------------------------ helpers */

function r2(v) {
  return Math.round(v * 100) / 100;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic PRNG so both multiplayer clients build identical pickups. */
function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function objTotal(o) {
  switch (o.type) {
    case 'collect':
    case 'kill':
    case 'rescue':
      return o.count;
    case 'defend':
    case 'survive':
      return o.secs;
    default:
      return 1;
  }
}

function pickupKind(def) {
  if (def.cat === 'weapon') return 'weapon';
  if (def.heal) return 'med';
  if (def.cat === 'drink') return 'drink';
  return 'box';
}

const SURVIVOR_SHIRTS = [0xd8d2c4, 0x6e8fb5, 0xb57a6e, 0x8f9e6f, 0xc9b26e, 0x7f8d9c];

/* ------------------------------------------------------------------ runtime */

export class MissionRuntime {
  /**
   * @param {object} app  game facade: { world, audio, input, net, ui, toast(), openInventory(), openPause(), onMissionEnd(result) }
   * @param {object} opts { campaignKey: 'solo:police', missionIndex, multiplayer, role: 'solo'|'host'|'guest', inventory?: Inventory }
   */
  constructor(app, opts) {
    this.app = app;
    this.world = app.world;
    this.audio = app.audio;
    this.input = app.input;
    this.net = app.net;

    this.campaignKey = opts.campaignKey;
    const [mode, char] = String(opts.campaignKey).split(':');
    this.char = char || 'police';
    this.multiplayer = !!opts.multiplayer;
    this.role = opts.role || (this.multiplayer ? 'host' : 'solo');
    this.isHost = this.role !== 'guest';
    this.missionIndex = opts.missionIndex ?? 0;

    this.campaign = getCampaign(this.multiplayer ? 'mp' : 'solo', this.char);
    this.mission = this.campaign.missions[this.missionIndex] || this.campaign.missions[0];
    this.inv = opts.inventory;

    this.selected = 0;
    this.ended = null;
    this.paused = false;
    this.disposed = false;

    this.time = 0;
    this.kills = 0;
    this.score = 0;
    this.hunger = 100;
    this.thirst = 100;
    this.night = 0;
    this.prompt = null;
    this.interactTarget = null;

    this.attackCd = 0;
    this.swingT = 0;
    this.hurtFlash = 0;
    this._stepT = 0;
    this._ammoWarnT = 0;
    this._roarT = 0;
    this._interactCd = 0;
    this._fullToastT = 0;
    this._hungerWarned = false;
    this._thirstWarned = false;
    this._defendSpawnT = 0;
    this._surviveSpawnT = 0;
    this._spawnT = 6;

    this.peerHp = { hp: 240, maxHp: 240, dead: false };
    this.remote = null;
    this._unsubs = [];

    this._stateT = 0;
    this._snapT = 0;
    this._syncT = 0;
    this.dirtySync = true;

    this.pickups = [];
    this.survivors = [];
    this.zoneRing = null;
    this._beaconTarget = null;
    this._beaconTimer = 0;
    this._beaconKey = '';

    // deterministic world-object layout (shared by host and guest)
    this._rng = seededRng(hashStr(this.mission.id || 'mission'));

    // ---- world clock & lighting follow the mission hour
    this.world.timeOfDay = ((this.mission.hour % 24) + 24) % 24 / 24;
    this.world.dayLength = 420;

    // ---- player
    this.player = new Player(this.world, {
      type: this.char,
      x: this.mission.start.x,
      z: this.mission.start.z,
    });

    // ---- enemies
    this.enemies = new EnemyManager(this.world.scene, this.world.city, this.audio);

    // ---- objective state
    this.objectives = (this.mission.objectives || []).map((o) => ({
      ...o,
      cur: 0,
      total: objTotal(o),
      done: false,
      active: false,
      period: 0,
    }));
    this.objIndex = 0;

    // ---- guidance beacon
    this.beacon = new Beacon(this.world.scene, { color: 0x35d6ff, height: 8, label: '' });
    this.beacon.group.visible = false;

    // ---- multiplayer peer listener setup
    if (this.multiplayer) this._setupNet();

    // ---- spawn world objects (same on both clients) + mission enemies (host)
    this._buildWorldObjects();
    if (this.isHost) this._spawnMissionEnemies();

    if (this.objectives.length) {
      this.objectives[0].active = true;
      this._onActivate(0);
    } else {
      this._complete();
    }

    this.app.input.setEnabled(true);
  }

  /* ------------------------------------------------------------ setup */

  _setupNet() {
    const net = this.net;
    const sub = (ev, fn) => this._unsubs.push(net.on(ev, fn));

    sub('player_state', (d) => this._onPeerState(d));
    sub('enemy_snapshot', (d) => {
      if (!this.isHost) this.enemies.applySnapshot(d || []);
    });
    sub('game_event', (d) => this._onGameEvent(d));
    sub('peer_left', () => this._onPeerGone('left'));
    sub('room_closed', () => this._onPeerGone('closed'));
    sub('disconnected', () => {
      if (!this.ended) this._onPeerGone('lost');
    });
    sub('mission_ended', (d) => {
      if (this.isHost || this.ended) return;
      if (d && d.win) this._winFromHost(d);
      else this._failFromHost((d && d.reason) || 'Your friend fell in the field.');
    });

    const peerChar = this.char === 'police' ? 'rebel' : 'police';
    this.remote = new RemotePlayer(this.world, {
      type: peerChar,
      x: this.mission.start.x + 2.2,
      z: this.mission.start.z + 1.4,
    });

    // guest announces itself so the host can push objectives + snapshot
    if (!this.isHost) {
      setTimeout(() => {
        if (!this.disposed && !this.ended) this.net.sendEvent({ t: 'hello' });
      }, 80);
    }
  }

  _spawnMissionEnemies() {
    const city = this.world.city;
    for (const entry of this.mission.spawns || []) {
      const [type, count, loc] = entry;
      const n = Math.max(0, Math.round(count));
      for (let k = 0; k < n; k++) {
        const p = city.randomOpenPoint(loc.x, loc.z, 2.5, 9, this._rng);
        this.enemies.spawn(type, p.x, p.z, { tag: 'mission' });
      }
    }
  }

  _addPickup(item, x, z, objIndex) {
    const def = ITEMS[item];
    if (!def) return;
    const mk = this.world.city.nearestOpen(x, z, 1.0);
    const mesh = makePickupMesh(def.color, pickupKind(def));
    mesh.position.set(mk.x, 0, mk.z);
    this.world.scene.add(mesh);
    this.pickups.push({
      pid: this.pickups.length,
      item,
      obj: objIndex,
      x: mk.x,
      z: mk.z,
      mesh,
      taken: false,
    });
  }

  _buildWorldObjects() {
    const city = this.world.city;
    const rng = this._rng;
    const scene = this.world.scene;

    (this.mission.objectives || []).forEach((o, i) => {
      if (o.type === 'collect') {
        const n = Math.max(1, o.count);
        const spread = o.spread || 24;
        for (let k = 0; k < n; k++) {
          const p = city.randomOpenPoint(o.x, o.z, 3, spread, rng);
          this._addPickup(o.item, p.x, p.z, i);
        }
      } else if (o.type === 'rescue') {
        const n = Math.max(1, o.count);
        const spread = o.spread || 22;
        for (let k = 0; k < n; k++) {
          const p = city.randomOpenPoint(o.x, o.z, 2.5, spread, rng);
          const shirt = SURVIVOR_SHIRTS[Math.floor(rng() * SURVIVOR_SHIRTS.length)];
          const gift = rng() < 0.5 ? 'water' : 'bandage';
          const actor = buildHumanoid({
            skin: 0xd2a47e,
            shirt,
            pants: 0x2b3440,
            shoes: 0x15181c,
            bulk: 0.94,
            scale: 0.97,
          });
          actor.group.position.set(p.x, 0, p.z);
          scene.add(actor.group);
          this.survivors.push({
            sid: this.survivors.length,
            obj: i,
            x: p.x,
            z: p.z,
            yaw: Math.random() * Math.PI * 2,
            gift,
            actor,
            rescued: false,
            name: `Survivor ${this.survivors.length + 1}`,
          });
        }
      }
    });

    // ---- extra loot so exploration is rewarded (deterministic layout)
    const collectObjs = (this.mission.objectives || []).filter((o) => o.type === 'collect');
    const anchor = collectObjs[0] || { x: this.mission.start.x, z: this.mission.start.z, spread: 26 };
    for (let k = 0; k < 4; k++) {
      const p = city.randomOpenPoint(anchor.x, anchor.z, 6, anchor.spread || 26, rng);
      const item = LOOT_TABLE[Math.floor(rng() * LOOT_TABLE.length)];
      this._addPickup(item, p.x, p.z, -1);
    }
  }

  _onActivate(i) {
    if (!this.isHost) return;
    const o = this.objectives[i];
    if (!o) return;
    o.active = true;
    if (o.type === 'defend') {
      this._defendSpawnT = 1.0;
      this._spawnPoolAround(o.x, o.z, (o.r || 18) + 10, (o.r || 18) + 22, 3);
      this.dirtySync = true;
    } else if (o.type === 'survive') {
      this._surviveSpawnT = 1.5;
      this.dirtySync = true;
    }
    this._beaconTimer = 0;
  }

  /* ------------------------------------------------------------ HUD snapshot */

  getHud() {
    const p = this.player;
    let targetDist = null;
    if (this._beaconTarget) {
      targetDist = Math.max(0, Math.round(Math.hypot(this._beaconTarget.x - p.pos.x, this._beaconTarget.z - p.pos.z)));
    }
    return {
      hp: Math.max(0, Math.round(p.hp)),
      maxHp: p.maxHp,
      stamina: Math.round(p.stamina),
      staminaMax: p.maxStamina,
      hunger: this.hunger,
      thirst: this.thirst,
      hours: this.world.timeOfDay * 24,
      night: this.night,
      objectives: this.objectives.map((v, i) => ({
        label: v.label,
        cur: Math.floor((v.cur + 1e-6) * 10) / 10,
        total: v.total,
        done: v.done,
        active: i === this.objIndex,
      })),
      targetDist,
      prompt: this.prompt || null,
      selected: this.selected,
      quick: this.inv.quick.map((id) => {
        const c = id ? this.inv.count(id) : 0;
        return id && c > 0 ? { id, count: c, name: ITEMS[id] ? ITEMS[id].name : id } : null;
      }),
      peer: this.multiplayer
        ? {
            hp: Math.max(0, Math.round(this.remote ? this.remote.hp : 240)),
            maxHp: this.remote ? this.remote.maxHp : 240,
            dead: this.remote ? this.remote.dead : false,
          }
        : null,
      kills: this.kills,
      score: this.score,
    };
  }

  result() {
    return {
      win: !!(this.ended && this.ended.win),
      aborted: !!(this.ended && this.ended.aborted),
      reason: this.ended ? this.ended.reason : '',
      campaignKey: this.campaignKey,
      missionIndex: this.missionIndex,
      mission: this.mission,
      campaign: this.campaign,
      time: this.time,
      kills: this.kills,
      score: this.score,
      reward: (this.ended && this.ended.win) ? this.mission.reward || [] : [],
      inventory: this.inv ? this.inv.toSave() : null,
      multiplayer: this.multiplayer,
    };
  }

  /* ------------------------------------------------------------ main loop */

  update(dt) {
    if (this.disposed || this.paused || this.ended) return;
    dt = Math.min(dt, 0.05);

    const input = this.input;
    this.time += dt;

    // ---- movement / camera / jump
    this.player.update(dt, input, {});

    // ---- footstep audio
    if (this.player.moveAmt > 0.5 && this.player.onGround) {
      this._stepT -= dt * (this.player.sprinting ? 1.7 : 1);
      if (this._stepT <= 0) {
        this._stepT = 0.4;
        this.audio.playStep();
      }
    }

    // ---- one-shot actions
    if (input.consume('inventory')) this.app.openInventory();
    if (input.consume('pause')) this.app.openPause();
    if (input.consume('attack') || input.isHeld('attack')) this._attack();
    if (input.consume('interact')) this._interact();
    else if (input.isHeld('interact')) this._interact(true);

    this.attackCd = Math.max(0, this.attackCd - dt);
    this.swingT = Math.max(0, this.swingT - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this._interactCd = Math.max(0, this._interactCd - dt);
    this._ammoWarnT = Math.max(0, this._ammoWarnT - dt);
    this._roarT = Math.max(0, this._roarT - dt);
    this._fullToastT = Math.max(0, this._fullToastT - dt);

    // ---- day/night cycle + lighting
    this.night = this.world.update(dt, { x: this.player.pos.x, z: this.player.pos.z });
    this.audio.setNight(this.night);

    // ---- survival vitals
    this._updateVitals(dt);

    // ---- enemies (host runs AI; guests lerp towards host snapshots)
    const targets = [{ x: this.player.pos.x, z: this.player.pos.z, dead: this.player.dead, isLocal: true }];
    if (this.remote && !this.remote.dead) {
      targets.push({ x: this.remote.pos.x, z: this.remote.pos.z, dead: false, isRemote: true });
    }
    this.enemies.update(dt, {
      targets: this.isHost ? targets : [],
      night: this.night,
      onHit: this.isHost
        ? (e, dmg, target) => {
            if (target.isLocal) this._hurt(dmg, e);
            else if (target.isRemote && this.net) this.net.sendEvent({ t: 'peer_hit', dmg: Math.round(dmg) });
          }
        : null,
      onGrowl: (e) => this._onGrowl(e),
    });
    if (this.isHost) this.enemies.despawnFar(this.player.pos, 115);

    // ---- world objects
    this._updatePickups(dt);
    this._updateSurvivors(dt);
    if (this.remote) this.remote.update(dt);
    if (this.zoneRing) this._updateZoneRing(dt);

    // ---- objectives & guidance
    if (this.isHost) {
      this._updateObjectivesHost(dt);
      this._updateSpawner(dt);
    }
    this._updatePrompt();
    this._updateBeacon(dt);

    // ---- multiplayer sync
    if (this.multiplayer) this._updateNet(dt);

    // ---- death fallback (hp drained by enemies/vitals)
    if (this.player.dead && !this.ended) this._playerDied();
  }

  /* ------------------------------------------------------------ vitals */

  _updateVitals(dt) {
    if (this.player.dead || this.ended) return;
    this.hunger = Math.max(0, this.hunger - 0.16 * dt);
    this.thirst = Math.max(0, this.thirst - 0.22 * dt);

    if (this.hunger < 20 && !this._hungerWarned) {
      this._hungerWarned = true;
      this.app.toast('You are starving — eat something from the Inventory.', 'warn');
    }
    if (this.thirst < 20 && !this._thirstWarned) {
      this._thirstWarned = true;
      this.app.toast('You are dehydrated — drink something from the Inventory.', 'warn');
    }

    if (this.hunger <= 0 || this.thirst <= 0) {
      const died = this.player.takeDamage(0.9 * dt);
      if (died) this._playerDied();
    }
  }

  _hurt(dmg, source = null) {
    if (this.ended || this.player.dead) return;
    // Reinforced resistance: incoming zombie/monster damage is reduced to 55%.
    const died = this.player.takeDamage(dmg * 0.55);
    this._stepT = 0.2;
    this.hurtFlash = 0.55;
    this.audio.playHurt();
    if (this.app.ui && this.app.ui.flashDamage) this.app.ui.flashDamage();
    if (died) this._playerDied();
  }

  _playerDied() {
    if (this.ended) return;
    if (this.multiplayer && !this.isHost) {
      this.net.sendEvent({ t: 'peer_down' });
      this._fail('You were overwhelmed by the horde.', false);
    } else {
      this._fail('You were overwhelmed by the horde.', true);
    }
  }

  _onGrowl(e) {
    const d = Math.hypot(e.pos.x - this.player.pos.x, e.pos.z - this.player.pos.z);
    if (d > 36) return;
    if (e.type === 'monster' || e.type === 'boss') {
      if (this._roarT <= 0) {
        this._roarT = 3.5;
        this.audio.playMonsterRoar();
      }
    } else {
      const vol = clamp(1 - d / 38, 0.05, 0.7);
      this.audio.playGrowl(vol, 0.85 + Math.random() * 0.3);
    }
  }

  /* ------------------------------------------------------------ combat */

  _attack() {
    if (this.player.dead || this.ended || this.attackCd > 0) return;

    const slotId = this.inv.equippedId(this.selected);
    const def = slotId ? ITEMS[slotId] : null;
    const weapon = def && def.dmg ? def : FISTS;

    this.player.startAttack(0.34);
    this.swingT = 0.26;

    const yaw = this.player.yaw;
    const px = this.player.pos.x;
    const pz = this.player.pos.z;
    const hits = [];
    const hasAmmo = this.inv.count('ammo') > 0;

    if (weapon.ranged && hasAmmo) {
      this.inv.remove('ammo', weapon.ammoPerUse || 1);
      this.attackCd = weapon.cooldown || 0.5;
      this.audio.playShot();

      const range = weapon.maxRange || weapon.range || 20;
      const arcCos = Math.cos(weapon.spread ? 0.36 : 0.16);
      const cands = this.enemies.findInArc(px, pz, yaw, range, arcCos);
      cands.sort((a, b) => Math.hypot(a.pos.x - px, a.pos.z - pz) - Math.hypot(b.pos.x - px, b.pos.z - pz));
      const maxHits = weapon.spread ? 3 : 1;
      for (let k = 0; k < Math.min(maxHits, cands.length); k++) {
        hits.push([cands[k].id, k === 0 ? weapon.dmg : weapon.dmg * 0.6]);
      }
    } else {
      // melee swing (also the fallback for an empty ranged weapon: pistol whip)
      this.attackCd = weapon.cooldown || 0.46;
      this.audio.playMelee();
      if (weapon.ranged && !hasAmmo && this._ammoWarnT <= 0) {
        this._ammoWarnT = 2.6;
        this.app.toast('Out of ammo! Collect ammo boxes or use a melee weapon.', 'warn');
      }

      const range = weapon.ranged ? 2.2 : weapon.range || 2.1;
      const arcCos = Math.cos(weapon.ranged ? 0.85 : 0.95);
      const cands = this.enemies.findInArc(px, pz, yaw, range, arcCos);
      cands.sort((a, b) => Math.hypot(a.pos.x - px, a.pos.z - pz) - Math.hypot(b.pos.x - px, b.pos.z - pz));
      const dmg = weapon.ranged ? 8 : weapon.dmg || FISTS.dmg;
      const cleave = weapon.id === 'machete' || weapon.id === 'crowbar' ? 2 : 1;
      for (let k = 0; k < Math.min(cleave, cands.length); k++) {
        hits.push([cands[k].id, k === 0 ? dmg : dmg * 0.6]);
      }
    }

    if (!hits.length) return;

    if (this.isHost) {
      this._applyHits(hits, yaw);
    } else {
      this.audio.playHit();
      this.net.sendEvent({ t: 'hit', hits, yaw });
    }
  }

  /** Host-side application of hit list [[id, dmg], ...]. */
  _applyHits(hits, yaw) {
    let any = false;
    for (const [id, dmg] of hits) {
      const e = this.enemies.list.find((v) => v.id === id);
      if (!e || e.state === 'dead') continue;
      const killed = this.enemies.damage(e, dmg, yaw);
      any = true;
      if (killed) this._onKill(e);
      else this.audio.playHit();
    }
    if (any) this.dirtySync = true;
    return any;
  }

  _onKill(e) {
    this.kills++;
    this.score += (e.def && e.def.score) || 10;
    this.audio.playDeath();

    const o = this.objectives[this.objIndex];
    if (o && o.type === 'kill' && !o.done) {
      const tags = o.tags || ['zombie'];
      if (tags.includes(e.type)) this._advance(1);
    }
    this.dirtySync = true;
  }

  /* ------------------------------------------------------------ interact */

  _interact(silent = false) {
    if (this._interactCd > 0 || this.ended || this.player.dead) return;
    const t = this.interactTarget;
    if (!t) {
      if (!silent) this.app.toast('Nothing to interact with here.', 'warn');
      this._interactCd = 0.25;
      return;
    }
    this._interactCd = 0.55;

    if (t.kind === 'interact') {
      this.audio.playUI();
      if (this.isHost) {
        this._advance(1);
      } else {
        this.net.sendEvent({ t: 'interact', obj: t.index });
      }
    } else if (t.kind === 'rescue') {
      this._rescueSurvivor(t.sid);
    } else if (t.kind === 'pickup') {
      const pk = this.pickups.find((v) => v.pid === t.pid);
      if (pk && !pk.taken) this._tryCollect(pk);
    }
  }

  _rescueSurvivor(sid) {
    const s = this.survivors.find((v) => v.sid === sid);
    if (!s || s.rescued) return;
    const o = this.objectives[s.obj];
    if (!o || o.done || s.obj !== this.objIndex) return;

    s.rescued = true;
    this.world.scene.remove(s.actor.group);
    this.audio.playPickup();
    if (ITEMS[s.gift] && !this.inv.isFull()) this.inv.add(s.gift, 1);
    this.app.toast(`${s.name} rescued and handed you a ${ITEMS[s.gift] ? ITEMS[s.gift].name : 'supply'}!`, 'good');

    if (this.isHost) this._advance(1);
    if (this.multiplayer) this.net.sendEvent({ t: 'rescue', sid: s.sid, obj: s.obj });
  }

  _applyRemoteRescue(d) {
    const s = this.survivors.find((v) => v.sid === d.sid);
    if (s && !s.rescued) {
      s.rescued = true;
      this.world.scene.remove(s.actor.group);
      this._beaconTimer = 0;
    }
    if (this.isHost) {
      const o = d.obj >= 0 ? this.objectives[d.obj] : null;
      if (o && d.obj === this.objIndex && !o.done) this._advance(1);
      this.dirtySync = true;
    }
  }

  _updatePrompt() {
    this.prompt = null;
    this.interactTarget = null;
    if (this.ended || this.player.dead) return;

    const o = this.objectives[this.objIndex];
    const px = this.player.pos.x;
    const pz = this.player.pos.z;

    if (o && !o.done) {
      if (o.type === 'interact') {
        const d = Math.hypot(o.x - px, o.z - pz);
        if (d <= (o.r || INTERACT_DEFAULT_R)) {
          this.interactTarget = { kind: 'interact', index: this.objIndex };
          this.prompt = `INTERACT — ${o.label}`;
        }
      } else if (o.type === 'rescue') {
        let best = null;
        let bd = SURVIVOR_RADIUS;
        for (const s of this.survivors) {
          if (s.rescued || s.obj !== this.objIndex) continue;
          const d = Math.hypot(s.x - px, s.z - pz);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        if (best) {
          this.interactTarget = { kind: 'rescue', sid: best.sid, index: this.objIndex };
          this.prompt = `RESCUE — ${best.name}`;
        }
      }
    }

    // Pickups can also be grabbed with the INTERACT button (works while moving),
    // in addition to the automatic walk-over collection.
    if (!this.interactTarget) {
      let best = null;
      let bd = 3.4;
      for (const pk of this.pickups) {
        if (pk.taken) continue;
        const po = pk.obj >= 0 ? this.objectives[pk.obj] : null;
        if (po && (po.done || pk.obj !== this.objIndex)) continue;
        const d = Math.hypot(pk.x - px, pk.z - pz);
        if (d < bd) {
          bd = d;
          best = pk;
        }
      }
      if (best) {
        this.interactTarget = { kind: 'pickup', pid: best.pid };
        this.prompt = `COLLECT — ${ITEMS[best.item] ? ITEMS[best.item].name : 'supply'}`;
      }
    }
  }

  /* ------------------------------------------------------------ pickups */

  _removePickup(pid) {
    const pk = this.pickups.find((v) => v.pid === pid);
    if (!pk || pk.taken) return;
    pk.taken = true;
    this.world.scene.remove(pk.mesh);
    pk.mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    if (this._beaconTarget && this._beaconTarget.pid === pid) this._beaconTimer = 0;
  }

  _updatePickups(dt) {
    const px = this.player.pos.x;
    const pz = this.player.pos.z;
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      pk.mesh.rotation.y += dt * 1.5;
      if (pk.mesh.userData.spin) {
        pk.mesh.userData.spin.position.y = 0.95 + Math.sin((this.time + pk.pid) * 2.6) * 0.12;
      }
      if (this.player.dead || this.ended) continue;
      if (Math.hypot(pk.x - px, pk.z - pz) < PICKUP_RADIUS) this._tryCollect(pk);
    }
  }

  _tryCollect(pk) {
    if (pk.taken) return;
    const o = pk.obj >= 0 ? this.objectives[pk.obj] : null;
    if (o && (o.done || pk.obj !== this.objIndex)) return;

    if (this.inv.isFull()) {
      if (this._fullToastT <= 0) {
        this._fullToastT = 3;
        this.app.toast('Inventory full (50 items) — drop or use something in the Inventory.', 'warn');
      }
      return;
    }
    const def = ITEMS[pk.item];
    if (!def) return;
    const added = this.inv.add(pk.item, 1);
    if (!added) return;

    this._removePickup(pk.pid);
    this.audio.playPickup();
    this.app.toast(`+1 ${def.name}`, 'good');

    if (this.isHost) {
      if (o && pk.obj === this.objIndex) this._advance(1);
    }
    if (this.multiplayer) this.net.sendEvent({ t: 'pickup', pid: pk.pid, obj: pk.obj });
  }

  /* ------------------------------------------------------------ survivors */

  _updateSurvivors(dt) {
    const px = this.player.pos.x;
    const pz = this.player.pos.z;
    for (const s of this.survivors) {
      if (s.rescued) continue;
      const dx = px - s.x;
      const dz = pz - s.z;
      const d = Math.hypot(dx, dz);
      if (d < 10) {
        const want = Math.atan2(dx, dz);
        s.yaw = angleLerp(s.yaw, want, 1 - Math.exp(-dt * 4));
      }
      s.actor.group.rotation.y = s.yaw;
      // waving idle: reuse walk cycle at low speed
      animateHumanoid(s.actor, {
        speed: 0.9,
        phase: this.time * 1.6 + s.sid * 1.7,
        attack: d < 12 && Math.sin(this.time * 5 + s.sid) > 0.55 ? 0.35 : 0,
        zombieArms: false,
      });
    }
  }

  /* ------------------------------------------------------------ objectives */

  _advance(n) {
    if (!this.isHost) return;
    const o = this.objectives[this.objIndex];
    if (!o || o.done) return;
    o.cur = Math.min(o.total, o.cur + n);
    this.dirtySync = true;
    if (o.cur >= o.total) this._completeObjective();
  }

  _completeObjective() {
    if (!this.isHost || this.ended) return;
    const o = this.objectives[this.objIndex];
    if (!o || o.done) return;

    o.done = true;
    o.active = false;
    o.cur = o.total;
    this.score += 100;
    this.audio.playObjective();
    this.app.toast(`Objective complete: ${o.label}`, 'good');
    this.dirtySync = true;

    let next = -1;
    for (let i = this.objIndex + 1; i < this.objectives.length; i++) {
      if (!this.objectives[i].done) {
        next = i;
        break;
      }
    }

    if (next === -1) {
      this._complete();
      return;
    }
    this.objIndex = next;
    this.objectives[next].active = true;
    this._onActivate(next);
  }

  _updateObjectivesHost(dt) {
    const o = this.objectives[this.objIndex];
    if (!o || o.done || this.ended) return;

    const px = this.player.pos.x;
    const pz = this.player.pos.z;
    const rp = this.remote && !this.remote.dead ? this.remote.pos : null;
    const inZone = (x, z, r) => {
      const rr = r + 1.2;
      if (!this.player.dead && Math.hypot(px - x, pz - z) <= rr) return true;
      if (rp && Math.hypot(rp.x - x, rp.z - z) <= rr) return true;
      return false;
    };

    switch (o.type) {
      case 'reach':
      case 'escape':
        if (inZone(o.x, o.z, o.r || 9)) this._advance(1);
        break;
      case 'defend':
        o.period += dt;
        if (inZone(o.x, o.z, o.r || 18)) {
          o.cur = Math.min(o.total, o.cur + dt);
          this._defendSpawnT -= dt;
          if (this._defendSpawnT <= 0) {
            this._defendSpawnT = Math.max(1.5, 3.2 - this.night * 1.2);
            const r = o.r || 18;
            this._spawnPoolAround(o.x, o.z, r + 8, r + 22, 1 + (this.night > 0.5 ? 1 : 0));
            this.dirtySync = true;
          }
          if (o.cur >= o.total) this._completeObjective();
        }
        break;
      case 'survive':
        o.cur = Math.min(o.total, o.cur + dt);
        this._surviveSpawnT -= dt;
        if (this._surviveSpawnT <= 0) {
          this._surviveSpawnT = Math.max(2.0, 3.4 - this.night * 1.0);
          this._spawnPoolAround(px, pz, 20, 36, 1 + (this.night > 0.4 ? 1 : 0));
          this.dirtySync = true;
        }
        if (o.cur >= o.total) this._completeObjective();
        break;
      default:
        // collect / kill / rescue / interact progress through their triggers
        break;
    }
  }

  /* ------------------------------------------------------------ spawning */

  _spawnPoolAround(cx, cz, rMin, rMax, n) {
    const pool = (this.mission.pool && this.mission.pool.length ? this.mission.pool : ['zombie']);
    const cap = this.multiplayer ? 26 : 18;
    for (let k = 0; k < n && this.enemies.aliveCount < cap; k++) {
      const type = pool[Math.floor(Math.random() * pool.length)];
      const p = this.world.city.randomOpenPoint(cx, cz, rMin, rMax);
      this.enemies.spawn(type, p.x, p.z);
    }
  }

  _updateSpawner(dt) {
    this._spawnT -= dt;
    if (this._spawnT > 0) return;

    const interval = Math.max(2.6, 5.6 - this.night * 2.4);
    this._spawnT = interval * (0.75 + Math.random() * 0.5);
    const cap = this.multiplayer ? 24 : 16;
    if (this.enemies.aliveCount >= cap) return;

    const n = 1 + (Math.random() < 0.35 + this.night * 0.3 ? 1 : 0);
    for (let k = 0; k < n && this.enemies.aliveCount < cap; k++) {
      const pool = (this.mission.pool && this.mission.pool.length ? this.mission.pool : ['zombie']);
      const type = pool[Math.floor(Math.random() * pool.length)];
      const p = this.world.city.randomOpenPoint(this.player.pos.x, this.player.pos.z, 24, 40);
      this.enemies.spawn(type, p.x, p.z);
    }
  }

  /* ------------------------------------------------------------ guidance */

  _findBeaconTarget() {
    const o = this.objectives[this.objIndex];
    if (!o || o.done) return null;

    switch (o.type) {
      case 'reach':
        return { x: o.x, z: o.z, label: 'OBJECTIVE', color: 0x35d6ff, pid: -1 };
      case 'escape':
        return { x: o.x, z: o.z, label: 'ESCAPE ZONE', color: 0xffb02e, pid: -1 };
      case 'interact':
        return { x: o.x, z: o.z, label: 'INTERACT', color: 0x35d6ff, pid: -1 };
      case 'collect': {
        let best = null;
        let bd = Infinity;
        for (const pk of this.pickups) {
          if (pk.taken || pk.obj !== this.objIndex) continue;
          const d = Math.hypot(pk.x - this.player.pos.x, pk.z - this.player.pos.z);
          if (d < bd) {
            bd = d;
            best = pk;
          }
        }
        return best
          ? { x: best.x, z: best.z, label: (ITEMS[o.item] ? ITEMS[o.item].name : o.item).toUpperCase(), color: (ITEMS[o.item] && ITEMS[o.item].color) || 0x35d6ff, pid: best.pid }
          : null;
      }
      case 'rescue': {
        let best = null;
        let bd = Infinity;
        for (const s of this.survivors) {
          if (s.rescued || s.obj !== this.objIndex) continue;
          const d = Math.hypot(s.x - this.player.pos.x, s.z - this.player.pos.z);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        return best ? { x: best.x, z: best.z, label: 'SURVIVOR', color: 0x46e07c, pid: -1 } : null;
      }
      case 'defend':
        return { x: o.x, z: o.z, label: 'DEFEND ZONE', color: 0xff5b4d, pid: -1 };
      case 'kill': {
        const e = this.enemies.nearest(this.player.pos.x, this.player.pos.z, 80);
        return e ? { x: e.pos.x, z: e.pos.z, label: 'HUNT', color: 0xff3b45, pid: -1 } : null;
      }
      default:
        return null;
    }
  }

  _updateBeacon(dt) {
    this._beaconTimer -= dt;
    if (this._beaconTimer <= 0) {
      this._beaconTimer = 0.22;
      const t = this._findBeaconTarget();
      this._beaconTarget = t;
      if (t) {
        const key = `${t.x.toFixed(1)}|${t.z.toFixed(1)}|${t.label}|${t.color}`;
        this.beacon.group.visible = true;
        if (key !== this._beaconKey) {
          this._beaconKey = key;
          this.beacon.setLabel(t.label);
          this.beacon.ringMat.color.setHex(t.color);
          this.beacon.beamMat.color.setHex(t.color);
        }
        this.beacon.group.position.set(t.x, 0, t.z);
      } else {
        this.beacon.group.visible = false;
      }
      this._syncZoneRing();
    }
    if (this.beacon.group.visible) this.beacon.update(dt);
  }

  _syncZoneRing() {
    const o = this.objectives[this.objIndex];
    const want = o && o.type === 'defend' && !o.done && !this.ended ? o : null;
    if (!want) {
      this._removeZoneRing();
      return;
    }
    const r = o.r || 18;
    if (this.zoneRing && this.zoneRing.index === this.objIndex) return;
    this._removeZoneRing();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff5b4d,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(r - 0.45, r, 56), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(o.x, 0.1, o.z);
    this.world.scene.add(mesh);
    this.zoneRing = { mesh, mat, r, index: this.objIndex, x: o.x, z: o.z };
  }

  _updateZoneRing(dt) {
    const z = this.zoneRing;
    if (!z) return;
    z.mat.opacity = 0.26 + Math.sin(this.time * 2.6) * 0.09;
    z.mesh.rotation.z += dt * 0.15;
  }

  _removeZoneRing() {
    if (!this.zoneRing) return;
    this.world.scene.remove(this.zoneRing.mesh);
    if (this.zoneRing.mesh.geometry) this.zoneRing.mesh.geometry.dispose();
    this.zoneRing.mat.dispose();
    this.zoneRing = null;
  }

  /* ------------------------------------------------------------ multiplayer */

  _onPeerState(d) {
    if (!d || !this.remote) return;
    this.remote.applyState(d);
    this.peerHp = {
      hp: d.hp != null ? d.hp : this.peerHp.hp,
      maxHp: d.m != null ? d.m : this.peerHp.maxHp,
      dead: !!d.dead,
    };
  }

  _onGameEvent(d) {
    if (!d || this.disposed || this.ended) return;
    switch (d.t) {
      case 'hello':
        if (this.isHost) {
          this.dirtySync = true;
          this._syncT = 0;
          this._snapT = 0;
        }
        break;

      case 'hit':
        if (this.isHost) {
          this._applyHits(Array.isArray(d.hits) ? d.hits : [], d.yaw || 0);
          this.dirtySync = true;
        }
        break;

      case 'peer_hit':
        if (!this.isHost) this._hurt(Number(d.dmg) || 0, null);
        break;

      case 'peer_down':
        if (this.isHost && !this.ended) {
          this._fail('Your friend was overwhelmed. The mission is lost.', true);
        }
        break;

      case 'interact':
        if (this.isHost) {
          const o = this.objectives[this.objIndex];
          if (o && !o.done && o.type === 'interact' && d.obj === this.objIndex) this._advance(1);
        }
        break;

      case 'pickup': {
        const pk = this.pickups.find((v) => v.pid === d.pid);
        if (this.isHost) {
          if (pk && !pk.taken) this._removePickup(d.pid);
          const o = d.obj >= 0 ? this.objectives[d.obj] : null;
          if (o && d.obj === this.objIndex && !o.done) this._advance(1);
          this.dirtySync = true;
        } else {
          if (pk && !pk.taken) this._removePickup(d.pid);
        }
        break;
      }

      case 'rescue':
        this._applyRemoteRescue(d);
        break;

      case 'sync':
        if (!this.isHost) this._applySync(d);
        break;

      default:
        break;
    }
  }

  _applySync(d) {
    if (!d || !Array.isArray(d.objs)) return;
    let changed = false;

    const prevIdx = this.objIndex;
    d.objs.forEach((pair, i) => {
      const o = this.objectives[i];
      if (!o || !Array.isArray(pair)) return;
      const cur = clamp(Number(pair[0]) || 0, 0, o.total);
      const done = !!pair[1];
      if (!o.done && done) {
        this.audio.playObjective();
        this.app.toast(`Objective complete: ${o.label}`, 'good');
        this.score += 100;
        changed = true;
      }
      if (o.cur !== cur || o.done !== done) {
        o.cur = cur;
        o.done = done;
        changed = true;
      }
    });

    const idx = typeof d.objIndex === 'number' ? d.objIndex : this.objIndex;
    if (idx !== this.objIndex) {
      if (this.objectives[this.objIndex]) this.objectives[this.objIndex].active = false;
      this.objIndex = Math.max(0, Math.min(this.objectives.length - 1, idx));
      if (this.objectives[this.objIndex]) this.objectives[this.objIndex].active = true;
      changed = true;
    }

    if (d.kills != null) this.kills = d.kills;
    if (d.score != null) this.score = d.score;

    if (changed || prevIdx !== this.objIndex) {
      this._beaconTimer = 0;
      this._beaconKey = '';
    }
  }

  _updateNet(dt) {
    const net = this.net;
    if (!net) return;

    // shared: own transform/vitals at ~15 Hz
    this._stateT -= dt;
    if (this._stateT <= 0) {
      this._stateT = MP_STATE_INTERVAL;
      net.sendState({
        x: r2(this.player.pos.x),
        z: r2(this.player.pos.z),
        yaw: r2(this.player.yaw),
        camYaw: r2(this.player.camYaw),
        hp: Math.round(this.player.hp),
        m: this.player.maxHp,
        dead: this.player.dead ? 1 : 0,
        atk: this.swingT > 0 ? 1 : 0,
      });
    }

    if (!this.isHost) return;

    // host: enemy snapshot at 10 Hz
    this._snapT -= dt;
    if (this._snapT <= 0) {
      this._snapT = MP_SNAP_INTERVAL;
      net.sendSnapshot(this.enemies.buildSnapshot());
    }

    // host: objective / kill / score sync
    this._syncT -= dt;
    if (this._syncT <= 0 || this.dirtySync) {
      this._syncT = this.dirtySync ? 0.1 : MP_SYNC_INTERVAL;
      this.dirtySync = false;
      net.sendEvent({
        t: 'sync',
        hp: Math.round(this.player.hp),
        m: this.player.maxHp,
        kills: this.kills,
        score: this.score,
        objIndex: this.objIndex,
        objs: this.objectives.map((o) => [r2(o.cur), o.done ? 1 : 0]),
      });
    }
  }

  _onPeerGone(reason) {
    if (this.ended || this.disposed) return;
    const msg =
      reason === 'lost'
        ? 'Connection lost.'
        : reason === 'closed'
          ? 'The room was closed by the host.'
          : 'Your friend left the mission.';
    this.ended = { win: false, aborted: true, reason: msg };
    this.app.toast(msg, 'warn');
    if (this.app.onMissionEnd) this.app.onMissionEnd(this.result());
  }

  /* ------------------------------------------------------------ endings */

  _complete() {
    if (this.ended || !this.isHost) return;
    this.ended = { win: true, missionIndex: this.missionIndex };
    this.audio.playMissionComplete();
    const payload = { win: true, time: Math.round(this.time), kills: this.kills, score: this.score };
    if (this.multiplayer) this.net.endMission(payload);
    if (this.app.onMissionEnd) this.app.onMissionEnd(this.result());
  }

  _winFromHost(d) {
    if (this.ended) return;
    this.ended = { win: true, missionIndex: this.missionIndex };
    if (d && d.kills != null) this.kills = d.kills;
    if (d && d.score != null) this.score = d.score;
    this.audio.playMissionComplete();
    if (this.app.onMissionEnd) this.app.onMissionEnd(this.result());
  }

  _fail(reason, broadcast = true) {
    if (this.ended) return;
    this.ended = { win: false, reason };
    this.audio.playMissionFail();
    if (broadcast && this.multiplayer && this.isHost) {
      this.net.endMission({ win: false, reason });
    }
    if (this.app.onMissionEnd) this.app.onMissionEnd(this.result());
  }

  _failFromHost(reason) {
    if (this.ended) return;
    this.ended = { win: false, reason };
    this.audio.playMissionFail();
    if (this.app.onMissionEnd) this.app.onMissionEnd(this.result());
  }

  /* ------------------------------------------------------------ inventory API */

  equipSlot(i) {
    if (i < 0 || i >= this.inv.quick.length) return;
    this.selected = i;
    this.audio.playUI();
  }

  /** Tap on a hotbar slot: select it; if already selected and consumable → use it. */
  useSlot(i) {
    const id = this.inv.equippedId(i);
    if (i === this.selected && id) {
      const def = ITEMS[id];
      if (def && (def.heal || def.food || def.thirst || def.stamina)) {
        this.useItem(id);
        return;
      }
    }
    this.equipSlot(i);
  }

  /** Consume or equip an item from the bag. Returns { ok, message }. */
  useItem(id) {
    const def = ITEMS[id];
    if (!def || !this.inv.count(id)) return { ok: false, message: 'Not in inventory.' };
    if (this.ended || this.player.dead) return { ok: false, message: 'Not now.' };

    const consumable = !!(def.heal || def.food || def.thirst || def.stamina);
    if (!consumable) {
      if (def.cat === 'weapon' || (def.cat === 'tool' && def.dmg)) return this.assignQuick(id, null);
      return { ok: false, message: `${def.name} cannot be used right now.` };
    }

    const p = this.player;
    const full =
      (!def.heal || p.hp >= p.maxHp) &&
      (!def.food || this.hunger >= 99.9) &&
      (!def.thirst || this.thirst >= 99.9) &&
      (!def.stamina || p.stamina >= p.maxStamina);
    if (full) return { ok: false, message: 'No effect — you are already at full strength.' };

    const parts = [];
    if (def.heal) {
      p.heal(def.heal);
      parts.push(`+${def.heal} HP`);
    }
    if (def.food) {
      this.hunger = Math.min(100, this.hunger + def.food);
      this._hungerWarned = false;
      parts.push(`+${def.food} hunger`);
    }
    if (def.thirst) {
      this.thirst = Math.min(100, this.thirst + def.thirst);
      this._thirstWarned = false;
      parts.push(`+${def.thirst} thirst`);
    }
    if (def.stamina) {
      p.stamina = Math.min(p.maxStamina, p.stamina + def.stamina);
      parts.push(`+${def.stamina} stamina`);
    }
    this.inv.remove(id, 1);
    this.audio.playEat();
    const msg = `Used ${def.name} (${parts.join(', ')})`;
    this.app.toast(msg, 'good');
    return { ok: true, message: msg };
  }

  /** Put an item into quick slot `slot` (or the first free slot when null). */
  assignQuick(id, slot = null) {
    if (!ITEMS[id] || !this.inv.count(id)) return { ok: false, message: 'Not in inventory.' };
    let idx = slot;
    if (idx == null || idx < 0) {
      idx = this.inv.quick.indexOf(id);
      if (idx < 0) idx = this.inv.quick.findIndex((q) => q === null);
      if (idx < 0) idx = this.selected;
    }
    const ok = this.inv.setQuick(idx, id);
    if (ok) {
      this.selected = idx;
      this.audio.playUI();
      this.app.toast(`${ITEMS[id].name} → quick slot ${idx + 1}`, 'info');
      return { ok: true, message: `Equipped in slot ${idx + 1}` };
    }
    return { ok: false, message: 'Cannot equip that item.' };
  }

  clearQuickSlot(slot) {
    if (slot < 0 || slot >= this.inv.quick.length) return;
    this.inv.quick[slot] = null;
    this.audio.playUI();
  }

  dropItem(id) {
    if (!this.inv.count(id)) return { ok: false, message: 'Not in inventory.' };
    this.inv.remove(id, 1);
    this.audio.playUI();
    return { ok: true, message: `Dropped ${ITEMS[id].name}` };
  }

  /* ------------------------------------------------------------ lifecycle */

  dispose() {
    if (this.disposed) return;
    this.disposed = true;

    for (const u of this._unsubs) {
      try {
        u();
      } catch {
        /* ignore */
      }
    }
    this._unsubs = [];

    this.input.setEnabled(false);

    try {
      this.player.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.enemies.clear();
    } catch {
      /* ignore */
    }
    for (const pk of this.pickups) {
      if (!pk.taken) {
        this.world.scene.remove(pk.mesh);
        pk.mesh.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
      }
    }
    this.pickups = [];
    for (const s of this.survivors) {
      if (!s.rescued) this.world.scene.remove(s.actor.group);
    }
    this.survivors = [];
    try {
      this.beacon.dispose();
    } catch {
      /* ignore */
    }
    this._removeZoneRing();
    if (this.remote) {
      try {
        this.remote.dispose();
      } catch {
        /* ignore */
      }
      this.remote = null;
    }
  }
}
