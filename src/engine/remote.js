/**
 * Remote peer avatar for private 2-player rooms.
 * Renders the friend's character (police or rebel) and smooths towards the
 * network state; also plays their attack animation.
 */

import * as THREE from 'three';
import { buildHumanoid, animateHumanoid } from './actors.js';
import { playerLook } from './player.js';
import { angleLerp, clamp } from './utils.js';

export class RemotePlayer {
  constructor(world, { type = 'police', x = 0, z = 0 } = {}) {
    this.world = world;
    this.type = type;
    const look = playerLook(type);
    this.actor = buildHumanoid({ ...look, scale: 1 });
    // Tint the outline so the friend is easy to recognise in co-op.
    this.group = this.actor.group;
    this.group.position.set(x, 0, z);
    this.world.scene.add(this.group);

    this.pos = new THREE.Vector3(x, 0, z);
    this.tx = x;
    this.tz = z;
    this.yaw = 0;
    this.tyaw = 0;
    this.camYaw = 0;
    this.hp = 100;
    this.maxHp = 100;
    this.dead = false;
    this.phase = 0;
    this.moveAmt = 0;
    this.attackT = 0;
    this._lastX = x;
    this._lastZ = z;
    this._lastSnap = 0;
    this._visible = true;

    // Ground marker ring under the friend
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.8, 24),
      new THREE.MeshBasicMaterial({ color: 0x57ffb0, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, fog: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    this.ring = ring;
    this.group.add(ring);
  }

  /** Apply a `player_state` payload from the network. */
  applyState(s) {
    if (!s) return;
    const dx = (s.x ?? 0) - this.tx;
    const dz = (s.z ?? 0) - this.tz;
    if (Math.hypot(dx, dz) > 14) {
      // teleport / large correction: snap
      this.pos.x = this.tx = s.x;
      this.pos.z = this.tz = s.z;
      this.yaw = s.yaw ?? 0;
    } else {
      this.tx = s.x ?? this.tx;
      this.tz = s.z ?? this.tz;
    }
    this.tyaw = s.yaw ?? this.tyaw;
    this.camYaw = s.camYaw ?? this.camYaw;
    this.hp = s.hp ?? this.hp;
    this.maxHp = s.m ?? this.maxHp;
    this.dead = !!s.dead;
    if (s.atk && this.attackT <= 0) this.attackT = 0.34;
    this._lastSnap = performance.now();
  }

  update(dt) {
    const k = Math.min(1, dt * 11);
    this.pos.x += (this.tx - this.pos.x) * k;
    this.pos.z += (this.tz - this.pos.z) * k;
    this.yaw = angleLerp(this.yaw, this.tyaw, k);

    const moved = Math.hypot(this.pos.x - this._lastX, this.pos.z - this._lastZ);
    const speed = moved / Math.max(dt, 0.001);
    this._lastX = this.pos.x;
    this._lastZ = this.pos.z;

    this.moveAmt += ((speed > 0.35 && !this.dead ? 1 : 0) - this.moveAmt) * Math.min(1, dt * 9);
    this.phase += Math.min(speed, 7) * dt * 2.35;
    if (this.attackT > 0) this.attackT = Math.max(0, this.attackT - dt);
    const attackProgress = this.attackT > 0 ? 1 - this.attackT / 0.34 : 0;

    this.group.position.set(this.pos.x, 0, this.pos.z);
    this.group.rotation.y = this.yaw;
    this.group.rotation.x = this.dead ? 1.4 : 0;
    animateHumanoid(this.actor, {
      speed: this.moveAmt * 5.2,
      phase: this.phase,
      attack: attackProgress,
      run: this.moveAmt > 0.9,
    });
    this.ring.visible = this._visible && !this.dead;
  }

  dispose() {
    this.world.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}
