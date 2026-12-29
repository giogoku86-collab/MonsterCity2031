/**
 * Shared humanoid / creature builders + simple procedural limb animation.
 * All characters in the game (players, zombies, monsters, survivors) are
 * assembled from these parts. Models face +Z at rotation.y = 0.
 */

import * as THREE from 'three';

const materialCache = new Map();
const geometryCache = new Map();

// Shared primitive geometry cache: actors are spawned/despawned constantly, so
// reusing buffers avoids allocations and GPU uploads on every zombie.
function cachedGeo(key, factory) {
  if (!geometryCache.has(key)) geometryCache.set(key, factory());
  return geometryCache.get(key);
}
function boxGeo(w, h, d) {
  return cachedGeo(`b:${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`, () => new THREE.BoxGeometry(w, h, d));
}
function coneGeo(r, h, seg) {
  return cachedGeo(`c:${r.toFixed(3)}|${h.toFixed(3)}|${seg}`, () => new THREE.ConeGeometry(r, h, seg));
}

export function plainMat(color, roughness = 0.82, metalness = 0.05, extra = {}) {
  const key = `${color}|${roughness}|${metalness}|${JSON.stringify(extra)}`;
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  }
  return materialCache.get(key);
}

function emissiveMat(color, emissive, intensity = 1.4) {
  const key = `e:${color}|${emissive}|${intensity}`;
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: intensity, roughness: 0.4 }));
  }
  return materialCache.get(key);
}

function mesh(geo, mat, x = 0, y = 0, z = 0, cast = false) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  // Only core body parts cast shadows; small details are skipped to keep the
  // shadow pass cheap during horde fights and on mobile GPUs.
  m.castShadow = cast;
  return m;
}

/**
 * Build a humanoid actor.
 * @returns {{ group: THREE.Group, body: THREE.Group, legL: THREE.Group, legR: THREE.Group,
 *   armL: THREE.Group, armR: THREE.Group, head: THREE.Group, baseScale: number,
 *   hunch: number, materials: THREE.Material[], height: number }}
 */
export function buildHumanoid(cfg = {}) {
  const {
    skin = 0xd8a57a,
    shirt = 0x27364f,
    pants = 0x20242c,
    shoes = 0x111317,
    scale = 1,
    bulk = 1,
    hunch = 0,
    eyeColor = null,
    eyeEmissive = null,
    hat = null, // { color, type: 'cap' | 'helmet' | 'hood' }
    backpack = null, // color
    spikes = false,
    vest = null, // color
    longArms = false,
    torn = false,
  } = cfg;

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skinMat = plainMat(skin, 0.8);
  const shirtMat = plainMat(shirt, 0.85);
  const pantsMat = plainMat(pants, 0.88);
  const shoeMat = plainMat(shoes, 0.6, 0.1);
  const mats = [skinMat, shirtMat, pantsMat, shoeMat];

  // torso
  const torso = mesh(boxGeo(0.6 * bulk, 0.74, 0.32 * bulk), shirtMat, 0, 1.16, 0, true);
  body.add(torso);
  if (vest !== null) {
    const vestMat = plainMat(vest, 0.7, 0.15);
    mats.push(vestMat);
    body.add(mesh(boxGeo(0.66 * bulk, 0.5, 0.38 * bulk), vestMat, 0, 1.2, 0));
  }
  // hips
  body.add(mesh(boxGeo(0.56 * bulk, 0.22, 0.3 * bulk), pantsMat, 0, 0.83, 0));

  // head group
  const head = new THREE.Group();
  head.position.set(0, 1.62, 0);
  body.add(head);
  const headMesh = mesh(boxGeo(0.3, 0.3, 0.3), skinMat, 0, 0.12, 0, true);
  head.add(headMesh);
  // neck
  body.add(mesh(boxGeo(0.16, 0.12, 0.16), skinMat, 0, 1.5, 0));

  // eyes
  if (eyeEmissive !== null) {
    const em = emissiveMat(0x111111, eyeEmissive, 2.6);
    const eyeGeo = boxGeo(0.07, 0.05, 0.04);
    head.add(mesh(eyeGeo, em, -0.085, 0.15, 0.155));
    head.add(mesh(eyeGeo, em, 0.085, 0.15, 0.155));
  } else {
    const eyeMat = plainMat(eyeColor ?? 0x16181c, 0.4);
    const eyeGeo = boxGeo(0.055, 0.045, 0.03);
    head.add(mesh(eyeGeo, eyeMat, -0.08, 0.14, 0.155));
    head.add(mesh(eyeGeo, eyeMat, 0.08, 0.14, 0.155));
  }

  // hats / hoods
  if (hat) {
    const hm = plainMat(hat.color ?? 0x1c2740, 0.8);
    mats.push(hm);
    if (hat.type === 'cap') {
      head.add(mesh(boxGeo(0.34, 0.1, 0.34), hm, 0, 0.29, 0));
      head.add(mesh(boxGeo(0.3, 0.04, 0.18), hm, 0, 0.24, 0.2));
    } else if (hat.type === 'helmet') {
      head.add(mesh(boxGeo(0.37, 0.17, 0.37), hm, 0, 0.3, 0));
    } else if (hat.type === 'hood') {
      head.add(mesh(boxGeo(0.36, 0.2, 0.36), hm, 0, 0.2, -0.04));
      body.add(mesh(boxGeo(0.5, 0.24, 0.16), hm, 0, 1.46, -0.13));
    }
  }

  if (backpack !== null) {
    const bm = plainMat(backpack, 0.85);
    mats.push(bm);
    body.add(mesh(boxGeo(0.44, 0.52, 0.2), bm, 0, 1.2, -0.28));
  }

  // arms
  const armLen = longArms ? 0.82 : 0.64;
  const armX = 0.4 * bulk;
  const armL = new THREE.Group();
  armL.position.set(-armX - 0.04, 1.46, 0);
  const armR = new THREE.Group();
  armR.position.set(armX + 0.04, 1.46, 0);
  for (const [arm, side] of [
    [armL, -1],
    [armR, 1],
  ]) {
    const upper = mesh(boxGeo(0.16, armLen, 0.18), shirtMat, 0, -armLen / 2, 0, true);
    arm.add(upper);
    const hand = mesh(boxGeo(0.17, 0.16, 0.19), skinMat, 0, -armLen - 0.06, 0);
    arm.add(hand);
    if (spikes) {
      const sm = plainMat(0x5a1f22, 0.6, 0.2);
      const cone = mesh(coneGeo(0.1, 0.42, 5), sm, side * 0.06, 0.08, 0);
      cone.rotation.z = side * 0.4;
      arm.add(cone);
    }
    body.add(arm);
  }

  // legs
  const legL = new THREE.Group();
  legL.position.set(-0.17 * bulk, 0.8, 0);
  const legR = new THREE.Group();
  legR.position.set(0.17 * bulk, 0.8, 0);
  for (const leg of [legL, legR]) {
    leg.add(mesh(boxGeo(0.22 * bulk, 0.66, 0.24 * bulk), pantsMat, 0, -0.33, 0, true));
    leg.add(mesh(boxGeo(0.24 * bulk, 0.14, 0.32 * bulk), shoeMat, 0, -0.7, 0.04));
    body.add(leg);
  }

  if (torn) {
    const tm = plainMat(0x4a5550, 0.95);
    body.add(mesh(boxGeo(0.5, 0.12, 0.34), tm, 0.05, 1.36, 0));
  }

  root.scale.setScalar(scale);
  body.rotation.x = hunch;

  return {
    group: root,
    body,
    legL,
    legR,
    armL,
    armR,
    head,
    baseScale: scale,
    hunch,
    materials: mats,
    height: 1.85 * scale,
  };
}

/**
 * Procedural animation. Attack/zombie-arm poses override the normal arm swing.
 */
export function animateHumanoid(actor, { speed = 0, phase = 0, attack = 0, zombieArms = false, jump = 0, run = false }) {
  const amp = Math.min(1, speed / 5.5);
  const swing = Math.sin(phase) * (0.55 + (run ? 0.2 : 0)) * amp;

  actor.legL.rotation.x = swing + jump * 0.4;
  actor.legR.rotation.x = -swing + jump * 0.4;

  const bob = Math.abs(Math.sin(phase)) * 0.05 * amp;
  actor.body.position.y = bob - jump * 0.08;

  if (zombieArms) {
    actor.armL.rotation.x = -1.35 + Math.sin(phase) * 0.08;
    actor.armR.rotation.x = -1.35 - Math.sin(phase) * 0.08;
    actor.armL.rotation.z = 0.12;
    actor.armR.rotation.z = -0.12;
  } else {
    actor.armL.rotation.x = -swing * 0.85;
    actor.armR.rotation.x = swing * 0.85;
    actor.armL.rotation.z = 0.06;
    actor.armR.rotation.z = -0.06;
  }

  if (attack > 0) {
    const a = Math.sin(Math.min(1, attack) * Math.PI);
    actor.armR.rotation.x = -2.1 * a;
    actor.armL.rotation.x = -0.8 * a;
  }
  actor.head.rotation.x = zombieArms ? -0.18 : 0;
}
