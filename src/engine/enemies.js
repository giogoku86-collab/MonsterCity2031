/**
 * Enemy system: zombies, runners, monsters and bosses with chase/attack AI,
 * night-time buffs, host-authoritative multiplayer snapshots and death anims.
 */

import * as THREE from 'three';
import { buildHumanoid, animateHumanoid } from './actors.js';
import { clamp, angleLerp } from './utils.js';

export const TYPE_ORDER = ['zombie', 'runner', 'monster', 'boss'];

export const ENEMY_TYPES = {
  zombie: { label: 'Zombie', hp: 58, speed: 2.35, damage: 9, range: 1.55, cooldown: 1.15, aggro: 19, score: 10, radius: 0.5, scale: 1 },
  runner: { label: 'Infected Runner', hp: 42, speed: 3.9, damage: 7, range: 1.5, cooldown: 0.9, aggro: 24, score: 15, radius: 0.46, scale: 0.95 },
  monster: { label: 'Monster', hp: 210, speed: 3.05, damage: 19, range: 2.2, cooldown: 1.25, aggro: 27, score: 45, radius: 0.8, scale: 1.6 },
  boss: { label: 'Behemoth', hp: 1050, speed: 3.2, damage: 27, range: 2.7, cooldown: 1.1, aggro: 36, score: 300, radius: 1.1, scale: 2.25 },
};

const LOOKS = {
  zombie: { skin: 0x7fa26a, shirt: 0x3a3f48, pants: 0x2c3037, shoes: 0x191b1e, torn: true, bulk: 0.95, eyeColor: 0x1a1c1e },
  runner: { skin: 0x93b07a, shirt: 0x5c2c2c, pants: 0x25282e, shoes: 0x15161a, bulk: 0.88, eyeEmissive: 0xff7a2a, hunch: 0.12 },
  monster: {
    skin: 0x53222a,
    shirt: 0x1b1416,
    pants: 0x1a1315,
    shoes: 0x0c0c0e,
    eyeEmissive: 0xff2626,
    spikes: true,
    longArms: true,
    bulk: 1.34,
    hunch: 0.24,
    scale: 1.6,
  },
  boss: {
    skin: 0x3d161c,
    shirt: 0x130c0f,
    pants: 0x120c10,
    shoes: 0x09090b,
    eyeEmissive: 0xff5a1e,
    spikes: true,
    longArms: true,
    bulk: 1.5,
    hunch: 0.16,
    scale: 2.25,
  },
};

let nextEnemyId = 1;

export class EnemyManager {
  constructor(scene, city, audio) {
    this.scene = scene;
    this.city = city;
    this.audio = audio;
    this.list = [];
  }

  get aliveCount() {
    let n = 0;
    for (const e of this.list) if (e.state !== 'dead') n++;
    return n;
  }

  spawn(type, x, z, opts = {}) {
    const def = ENEMY_TYPES[type] || ENEMY_TYPES.zombie;
    const actor = buildHumanoid({ ...(LOOKS[type] || LOOKS.zombie), scale: opts.scale ?? def.scale });
    actor.group.position.set(x, 0, z);
    actor.group.rotation.y = opts.yaw || 0;
    this.scene.add(actor.group);

    const e = {
      id: opts.id ?? nextEnemyId++,
      type,
      def,
      actor,
      group: actor.group,
      pos: new THREE.Vector3(x, 0, z),
      yaw: opts.yaw || 0,
      hp: opts.hp ?? def.hp,
      maxHp: opts.maxHp ?? opts.hp ?? def.hp,
      state: 'idle',
      cd: Math.random() * 0.8,
      phase: Math.random() * 6.28,
      deadT: 0,
      staggerT: 0,
      aggroT: 0,
      remote: Boolean(opts.remote),
      tx: x,
      tz: z,
      tyaw: opts.yaw || 0,
      lastSnap: performance.now(),
      missionTag: opts.tag || null,
      moveAmt: 0,
      prevX: x,
      prevZ: z,
      attackAnim: 0,
    };
    if (e.remote) e.state = opts.state || 'chase';
    this.list.push(e);
    return e;
  }

  remove(e) {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    this.scene.remove(e.group);
  }

  clear() {
    for (const e of this.list) this.scene.remove(e.group);
    this.list = [];
  }

  /** Remove roaming enemies that fell far behind the action. */
  despawnFar(focus, maxDist = 125) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.deadT > 2 || e.remote) continue;
      const d = Math.hypot(e.pos.x - focus.x, e.pos.z - focus.z);
      if (d > maxDist && !e.aggroT) this.remove(e);
    }
  }

  /** Apply damage; returns true when this hit killed the enemy. */
  damage(e, amount, fromYaw = null) {
    if (!e || e.state === 'dead') return false;
    e.hp -= amount;
    e.staggerT = 0.16;
    e.aggroT = 14;
    e.attackAnim = 0;
    if (e.hp <= 0) {
      e.hp = 0;
      e.state = 'dead';
      e.deadT = 0;
      return true;
    }
    if (fromYaw !== null && e.def.radius < 0.9) {
      // knockback away from the attacker (heavy monsters resist)
      e.pos.x -= Math.sin(fromYaw) * 0.55;
      e.pos.z -= Math.cos(fromYaw) * 0.55;
      this.city.resolveCollisions(e.pos, e.def.radius);
    }
    return false;
  }

  /* ------------------------------------------------------------ host AI */

  update(dt, ctx) {
    const { targets = [], night = 0, onHit, onGrowl } = ctx;
    const nightSpeed = 1 + night * 0.55;
    const nightDmg = 1 + night * 0.85;
    const nightAggro = 1 + night * 0.7;
    const growlChance = dt * 0.55;

    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];

      if (e.state === 'dead') {
        e.deadT += dt;
        const k = Math.min(1, e.deadT / 0.45);
        const s = e.actor.baseScale;
        e.group.rotation.x = k * 1.42;
        e.group.position.y = 0.18 * s * k;
        if (e.deadT > 1.9 || (e.remote && e.deadT > 1.2)) {
          this.remove(e);
          if (e.remote) continue;
        }
        if (!e.remote || e.deadT < 0.8) continue;
        continue;
      }

      if (e.remote) {
        // interpolate towards the last host snapshot
        const k = Math.min(1, dt * 12);
        e.pos.x += (e.tx - e.pos.x) * k;
        e.pos.z += (e.tz - e.pos.z) * k;
        e.yaw = angleLerp(e.yaw, e.tyaw, k);
        const dist = Math.hypot(e.tx - e.prevX, e.tz - e.prevZ);
        const speed = dist / Math.max(dt, 0.001);
        e.prevX = e.tx;
        e.prevZ = e.tz;
        e.moveAmt += ((speed > 0.3 ? 1 : 0) - e.moveAmt) * Math.min(1, dt * 8);
        e.phase += Math.min(speed, 6) * dt * 2.6;
        e.group.position.copy(e.pos);
        e.group.rotation.y = e.yaw;
        animateHumanoid(e.actor, {
          speed: e.moveAmt * 4,
          phase: e.phase,
          attack: e.attackAnim > 0 ? (e.attackAnim -= dt) > 0 ? 0.6 : 0 : 0,
          zombieArms: e.type === 'zombie' || e.type === 'runner',
        });
        // remote entries vanish when the host stops sending them
        if (performance.now() - e.lastSnap > 1600) {
          e.state = 'dead';
          e.deadT = 1.0;
        }
        continue;
      }

      // ---- pick nearest living target
      let target = null;
      let best = Infinity;
      const aggroRange = e.def.aggro * nightAggro * (e.aggroT > 0 ? 2.2 : 1);
      for (const t of targets) {
        if (!t || t.dead) continue;
        const d = Math.hypot(t.x - e.pos.x, t.z - e.pos.z);
        if (d < best) {
          best = d;
          target = t;
        }
      }

      if (e.aggroT > 0) e.aggroT -= dt;
      if (e.attackAnim > 5) e.attackAnim = 0;
      if (e.staggerT > 0) e.staggerT -= dt;
      if (e.cd > 0) e.cd -= dt;

      let moving = false;
      let speed = 0;

      if (target && (best < aggroRange || e.aggroT > 0)) {
        const dx = target.x - e.pos.x;
        const dz = target.z - e.pos.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        e.yaw = angleLerp(e.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 8));

        if (dist <= e.def.range) {
          if (e.cd <= 0 && e.staggerT <= 0) {
            e.cd = e.def.cooldown;
            e.attackAnim = 0.55;
            if (onHit) onHit(e, e.def.damage * nightDmg, target);
            if (onGrowl) onGrowl(e);
          }
        } else if (e.staggerT <= 0) {
          const spd = Math.min(e.def.speed * nightSpeed, dist * 4 + 0.6);
          e.pos.x += (dx / dist) * spd * dt;
          e.pos.z += (dz / dist) * spd * dt;
          moving = true;
          speed = spd;
          if (Math.random() < growlChance && onGrowl) onGrowl(e);
        }
        e.state = 'chase';
      } else {
        e.state = 'idle';
        // lazy wander
        if (Math.random() < dt * 0.25) {
          e.wanderT = 1.5 + Math.random() * 2.5;
          e.wanderYaw = Math.random() * Math.PI * 2;
        }
        if (e.wanderT > 0) {
          e.wanderT -= dt;
          e.yaw = angleLerp(e.yaw, e.wanderYaw, 1 - Math.exp(-dt * 3));
          const spd = e.def.speed * 0.4 * nightSpeed;
          e.pos.x += Math.sin(e.yaw) * spd * dt;
          e.pos.z += Math.cos(e.yaw) * spd * dt;
          moving = true;
          speed = spd;
        }
      }

      this.city.resolveCollisions(e.pos, e.def.radius);

      // ---- keep enemies from stacking on each other
      for (let j = 0; j < this.list.length; j++) {
        if (j === i) continue;
        const o = this.list[j];
        if (o.state === 'dead') continue;
        const dx = e.pos.x - o.pos.x;
        const dz = e.pos.z - o.pos.z;
        const minD = e.def.radius + o.def.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = ((minD - d) / d) * 0.5;
          e.pos.x += dx * push;
          e.pos.z += dz * push;
        }
      }

      // ---- animate
      e.moveAmt += ((moving ? 1 : 0) - e.moveAmt) * Math.min(1, dt * 9);
      e.phase += speed * dt * 2.7;
      const atk = e.attackAnim > 0 ? (e.attackAnim -= dt) > 0 ? 0.7 : 0 : 0;
      e.group.position.copy(e.pos);
      e.group.rotation.y = e.yaw;
      animateHumanoid(e.actor, {
        speed: e.moveAmt * 4.2,
        phase: e.phase,
        attack: atk,
        zombieArms: e.type === 'zombie' || e.type === 'runner',
        run: e.type === 'runner' || e.type === 'monster' || e.type === 'boss',
      });
    }
  }

  /* ------------------------------------------------------------ snapshots */

  /** Host: compact snapshot of every enemy for the guest. */
  buildSnapshot() {
    const out = [];
    for (const e of this.list) {
      out.push([
        e.id,
        TYPE_ORDER.indexOf(e.type),
        Math.round(e.pos.x * 10) / 10,
        Math.round(e.pos.z * 10) / 10,
        Math.round(e.yaw * 100) / 100,
        Math.round(e.hp),
        Math.round(e.maxHp),
        e.state === 'dead' ? 1 : 0,
      ]);
    }
    return out;
  }

  /** Guest: create/update remote enemies from the host snapshot. */
  applySnapshot(items) {
    const now = performance.now();
    const seen = new Set();
    for (const it of items) {
      const [id, typeIdx, x, z, yaw, hp, maxHp, dead] = it;
      seen.add(id);
      let e = this.list.find((v) => v.id === id);
      if (!e) {
        const type = TYPE_ORDER[typeIdx] || 'zombie';
        e = this.spawn(type, x, z, { id, remote: true, hp, maxHp, yaw });
      }
      e.tx = x;
      e.tz = z;
      e.tyaw = yaw;
      e.hp = hp;
      e.maxHp = maxHp || e.maxHp;
      e.lastSnap = now;
      if (dead && e.state !== 'dead') {
        e.state = 'dead';
        e.deadT = 0;
      }
    }
    // enemies removed on host (not in snapshot) fade out after grace
    for (const e of this.list) {
      if (e.remote && !seen.has(e.id) && now - e.lastSnap > 700 && e.state !== 'dead') {
        e.state = 'dead';
        e.deadT = 0.8;
      }
    }
  }

  /** Attack test: returns enemies inside an arc in front of (x,z,yaw). */
  findInArc(x, z, yaw, range, arcCos) {
    const res = [];
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    for (const e of this.list) {
      if (e.state === 'dead') continue;
      const dx = e.pos.x - x;
      const dz = e.pos.z - z;
      const d = Math.hypot(dx, dz);
      const eff = range + e.def.radius;
      if (d > eff) continue;
      if (d < 1.6) {
        res.push(e);
        continue;
      }
      const dot = (dx * fx + dz * fz) / d;
      if (dot >= arcCos) res.push(e);
    }
    return res;
  }

  /** Nearest living enemy to a point within maxDist (used for soft-lock aiming). */
  nearest(x, z, maxDist = 9) {
    let best = null;
    let bd = maxDist;
    for (const e of this.list) {
      if (e.state === 'dead') continue;
      const d = Math.hypot(e.pos.x - x, e.pos.z - z);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  countAliveOfTag(tag) {
    let n = 0;
    for (const e of this.list) if (e.state !== 'dead' && e.missionTag === tag) n++;
    return n;
  }
}
