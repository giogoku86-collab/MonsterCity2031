/**
 * Player avatar: third-person camera, touch/keyboard movement, jumping,
 * collision against the city and procedural animation.
 */

import * as THREE from 'three';
import { buildHumanoid, animateHumanoid } from './actors.js';
import { clamp, angleLerp } from './utils.js';

const LOOKS = {
  police: {
    skin: 0xd9a67c,
    shirt: 0x22314d,
    pants: 0x171f2b,
    shoes: 0x0e1013,
    hat: { color: 0x1b2a47, type: 'cap' },
    vest: 0x0f141d,
    backpack: null,
    bulk: 1.02,
  },
  rebel: {
    skin: 0xc98f62,
    shirt: 0x39442f,
    pants: 0x282a30,
    shoes: 0x141414,
    hat: { color: 0x2b3425, type: 'hood' },
    vest: null,
    backpack: 0x4a3c28,
    bulk: 1,
  },
};

export function playerLook(type) {
  return LOOKS[type] || LOOKS.police;
}

export class Player {
  constructor(world, { type = 'police', x = 0, z = 0 } = {}) {
    this.world = world;
    this.type = type;
    this.pos = new THREE.Vector3(x, 0, z);
    this.velY = 0;
    this.onGround = true;
    this.yaw = 0;
    this.camYaw = 0;
    this.camPitch = 0.3;
    this.radius = 0.46;

    this.hp = 100;
    this.maxHp = 100;
    this.stamina = 100;
    this.maxStamina = 100;
    this.baseSpeed = 5.5;
    this.sprinting = false;
    this._sprintLock = 0;

    this.phase = 0;
    this.moveAmt = 0;
    this.attackT = 0;
    this.attackDur = 0.34;
    this.dead = false;
    this.camDist = 6.6;
    this._camInit = false;

    this.actor = buildHumanoid({ ...playerLook(type), scale: 1 });
    this.group = this.actor.group;
    this.group.position.copy(this.pos);
    this.world.scene.add(this.group);
  }

  /** Direction the avatar is currently facing (unit vector on XZ). */
  facing() {
    return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
  }

  frontPoint(dist = 1.8) {
    const f = this.facing();
    return { x: this.pos.x + f.x * dist, z: this.pos.z + f.z * dist };
  }

  startAttack(duration = 0.34) {
    this.attackDur = duration;
    this.attackT = duration;
  }

  update(dt, input, opts = {}) {
    const { frozen = false, speedMul = 1, playerNoJump = false } = opts;
    if (this.dead) return;

    // ---- camera look (touch swipe drags / mouse drag)
    const look = input.consumeLook();
    if (!opts.lockCamera) {
      this.camYaw -= look.x * 0.0054;
      this.camPitch = clamp(this.camPitch + look.y * 0.0042, -0.2, 1.02);
    }

    // ---- movement
    let speed = 0;
    if (!frozen) {
      const mv = input.getMoveVector();
      const mag = Math.hypot(mv.x, mv.y);
      if (mag > 0.02) {
        const fx = Math.sin(this.camYaw);
        const fz = Math.cos(this.camYaw);
        const rx = -Math.cos(this.camYaw);
        const rz = Math.sin(this.camYaw);
        let dx = fx * mv.y + rx * mv.x;
        let dz = fz * mv.y + rz * mv.x;
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl;
        dz /= dl;

        // sprint when the joystick is fully pushed
        if (this._sprintLock > 0) this._sprintLock -= dt;
        this.sprinting = mag > 0.92 && this.stamina > 1 && this._sprintLock <= 0;
        if (this.sprinting) {
          this.stamina = Math.max(0, this.stamina - 13 * dt);
          if (this.stamina <= 0) this._sprintLock = 2.2;
        } else {
          this.stamina = Math.min(this.maxStamina, this.stamina + 11 * dt);
        }

        speed = this.baseSpeed * speedMul * Math.min(1.15, mag) * (this.sprinting ? 1.34 : 1);
        this.pos.x += dx * speed * dt;
        this.pos.z += dz * speed * dt;
        this.world.city.resolveCollisions(this.pos, this.radius);
        this.yaw = angleLerp(this.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 14));
      } else {
        this.sprinting = false;
        this.stamina = Math.min(this.maxStamina, this.stamina + 13 * dt);
      }
    }

    // ---- jump + gravity
    if (!frozen && !playerNoJump && input.consume('jump') && this.onGround) {
      this.velY = 8.6;
      this.onGround = false;
    }
    this.velY -= 25 * dt;
    this.pos.y += this.velY * dt;
    if (this.pos.y <= 0) {
      this.pos.y = 0;
      this.velY = 0;
      this.onGround = true;
    }

    // ---- animation
    this.moveAmt += ((speed > 0.1 ? 1 : 0) - this.moveAmt) * Math.min(1, dt * 10);
    this.phase += speed * dt * 2.35;
    if (this.attackT > 0) this.attackT = Math.max(0, this.attackT - dt);
    const attackProgress = this.attackT > 0 ? 1 - this.attackT / this.attackDur : 0;

    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    animateHumanoid(this.actor, {
      speed,
      phase: this.phase,
      attack: attackProgress,
      jump: this.onGround ? 0 : clamp(this.velY / 14 + 0.5, 0, 1),
      run: this.sprinting,
    });

    this.updateCamera(dt, opts);
  }

  updateCamera(dt, opts = {}) {
    const cam = this.world.camera;
    const tx = this.pos.x;
    const ty = this.pos.y + 1.42;
    const tz = this.pos.z;

    const fx = Math.sin(this.camYaw);
    const fz = Math.cos(this.camYaw);
    const cp = Math.cos(this.camPitch);
    const sp = Math.sin(this.camPitch);

    // unit direction from target towards the camera
    const bx = -fx * cp;
    const bz = -fz * cp;
    const dist = this.world.city.cameraDistance({ x: tx, z: tz }, bx, bz, this.camDist);

    const px = tx + bx * dist;
    const pz = tz + bz * dist;
    const py = Math.max(0.55, ty + sp * dist + 0.35);

    if (!this._camInit) {
      cam.position.set(px, py, pz);
      this._camInit = true;
    } else {
      const k = 1 - Math.exp(-dt * 20);
      cam.position.x += (px - cam.position.x) * k;
      cam.position.y += (py - cam.position.y) * k;
      cam.position.z += (pz - cam.position.z) * k;
    }
    cam.lookAt(tx + fx * 1.6, ty + 0.2, tz + fz * 1.6);
  }

  teleport(x, z, yaw = null) {
    this.pos.set(x, 0, z);
    this.velY = 0;
    this.onGround = true;
    if (yaw !== null) {
      this.yaw = yaw;
      this.camYaw = yaw;
    }
    this._camInit = false;
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }

  takeDamage(amount) {
    if (this.dead) return false;
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp <= 0) this.dead = true;
    return this.dead;
  }

  heal(amount) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  setVisible(v) {
    this.group.visible = v;
  }

  reset() {
    this.dead = false;
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.velY = 0;
    this.onGround = true;
    this.attackT = 0;
  }

  dispose() {
    this.world.scene.remove(this.group);
  }
}
