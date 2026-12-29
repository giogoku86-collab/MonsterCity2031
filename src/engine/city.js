/**
 * Procedural 3D city for MONSTER CITY 2031 SURVIVAL.
 * Deterministic (fixed seed) so solo games and both multiplayer peers share
 * the exact same layout. Everything is built from lightweight geometry and
 * canvas-generated textures for good Android performance.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, clamp } from './utils.js';

export const CITY = { cells: 6, cell: 52, block: 38, road: 14, half: 156, size: 312 };

export function blockCenter(i, j) {
  const o = (CITY.cells - 1) / 2;
  return { x: (i - o) * CITY.cell, z: (j - o) * CITY.cell };
}

/** Named mission locations on the street grid. */
export const DISTRICTS = {
  precinct: { name: 'Precinct 12', x: -26, z: 52 },
  hospital: { name: 'St. Mercy Hospital', x: 34, z: 0 },
  market: { name: 'Market Row', x: 0, z: -52 },
  plaza: { name: 'Downtown Plaza', x: 0, z: 0 },
  docks: { name: 'Old Docks', x: -104, z: -104 },
  residential: { name: 'Residential Quarter', x: 104, z: 104 },
  gate: { name: 'Quarantine Gate', x: 104, z: -104 },
  northgate: { name: 'North Checkpoint', x: -104, z: 104 },
};

// block type per grid cell [j][i]  (i -> x, j -> z)
const LAYOUT = [
  ['warehouse', 'warehouse', 'tower', 'tower', 'houses', 'houses'],
  ['shops', 'shops', 'shops', 'shops', 'shops', 'shops'],
  ['tower', 'tower', 'tower', 'hospital', 'tower', 'houses'],
  ['houses', 'tower', 'police', 'tower', 'tower', 'houses'],
  ['tower', 'tower', 'tower', 'tower', 'houses', 'houses'],
  ['warehouse', 'warehouse', 'houses', 'houses', 'houses', 'houses'],
];

const ROAD_LINES = [-104, -52, 0, 52, 104];

/* ------------------------------------------------------------------ */
/* Canvas texture helpers                                              */
/* ------------------------------------------------------------------ */

function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') };
}

function toTexture(canvas, repX = 1, repY = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}

function asphaltCanvas(seed) {
  const { c, g } = canvas2d(256, 256);
  const rng = mulberry32(seed);
  g.fillStyle = '#23262b';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const v = Math.floor(22 + rng() * 50);
    g.fillStyle = `rgba(${v},${v + 2},${v + 6},${0.18 + rng() * 0.4})`;
    g.fillRect(x, y, 1 + rng() * 2, 1 + rng() * 2);
  }
  g.strokeStyle = 'rgba(8,9,12,0.5)';
  g.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    g.beginPath();
    let x = rng() * 256;
    let y = rng() * 256;
    g.moveTo(x, y);
    for (let k = 0; k < 9; k++) {
      x += (rng() - 0.5) * 46;
      y += (rng() - 0.5) * 46;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return c;
}

function roadCanvas() {
  const { c, g } = canvas2d(128, 256);
  g.drawImage(asphaltCanvas(11), 0, 0, 128, 256);
  // dashed centre line (yellow, worn)
  g.fillStyle = 'rgba(214,196,120,0.62)';
  g.fillRect(62, 26, 4, 76);
  g.fillRect(62, 154, 4, 76);
  // edge grime
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 0, 9, 256);
  g.fillRect(119, 0, 9, 256);
  return c;
}

function concreteCanvas(seed = 5) {
  const { c, g } = canvas2d(128, 128);
  const rng = mulberry32(seed);
  g.fillStyle = '#7c7f83';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1600; i++) {
    const v = Math.floor(90 + rng() * 60);
    g.fillStyle = `rgba(${v},${v},${v + 3},${0.1 + rng() * 0.25})`;
    g.fillRect(rng() * 128, rng() * 128, 1 + rng() * 2, 1 + rng() * 2);
  }
  g.strokeStyle = 'rgba(40,42,46,0.5)';
  g.lineWidth = 1;
  g.strokeRect(0.5, 0.5, 127, 127);
  g.beginPath();
  g.moveTo(64, 0);
  g.lineTo(64, 128);
  g.moveTo(0, 64);
  g.lineTo(128, 64);
  g.stroke();
  return c;
}

function facadeCanvases({ base, glass = '#0b1620', cols = 4, rows = 4, lit = 0.12, seed = 1, band = null, groundFloor = false }) {
  const W = 256;
  const H = 256;
  const albedo = canvas2d(W, H);
  const emissive = canvas2d(W, H);
  const rng = mulberry32(seed);

  albedo.g.fillStyle = base;
  albedo.g.fillRect(0, 0, W, H);
  emissive.g.fillStyle = '#000';
  emissive.g.fillRect(0, 0, W, H);

  // grime streaks
  for (let i = 0; i < 46; i++) {
    albedo.g.fillStyle = `rgba(0,0,0,${0.03 + rng() * 0.09})`;
    albedo.g.fillRect(rng() * W, 0, 1 + rng() * 9, H);
  }
  // concrete floor lines
  const cw = W / cols;
  const ch = H / rows;
  for (let r = 0; r < rows; r++) {
    albedo.g.fillStyle = 'rgba(0,0,0,0.22)';
    albedo.g.fillRect(0, r * ch, W, 2);
  }

  for (let r = 0; r < rows; r++) {
    for (let cc = 0; cc < cols; cc++) {
      let x = cc * cw + cw * 0.2;
      let y = r * ch + ch * 0.24;
      let w = cw * 0.6;
      let h = ch * 0.52;
      const isGround = groundFloor && r === rows - 1;
      if (isGround) {
        x = cc * cw + cw * 0.1;
        y = r * ch + ch * 0.2;
        w = cw * 0.8;
        h = ch * 0.66;
      }
      const on = rng() < lit;
      if (on) {
        albedo.g.fillStyle = isGround ? '#ffe2b0' : '#ffd79a';
        emissive.g.fillStyle = rng() < 0.55 ? '#ffab44' : '#8ad4ff';
        emissive.g.fillRect(x, y, w, h);
      } else {
        albedo.g.fillStyle = glass;
      }
      albedo.g.fillRect(x, y, w, h);
      albedo.g.strokeStyle = 'rgba(0,0,0,0.6)';
      albedo.g.lineWidth = 1;
      albedo.g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      albedo.g.fillStyle = 'rgba(255,255,255,0.07)';
      albedo.g.fillRect(x, y + h, w, 2);
      if (!on && rng() < 0.28) {
        albedo.g.fillStyle = 'rgba(0,0,0,0.55)';
        albedo.g.fillRect(x + w * 0.2, y + h * 0.25, w * 0.45, h * 0.55);
      }
      if (on) {
        albedo.g.fillStyle = 'rgba(10,14,20,0.5)';
        albedo.g.fillRect(x + w * 0.44, y, w * 0.1, h);
      }
    }
  }
  if (band) {
    albedo.g.fillStyle = band;
    albedo.g.fillRect(0, 0, W, 8);
    albedo.g.fillRect(0, H - 8, W, 8);
  }
  return { mapCanvas: albedo.c, emissiveCanvas: emissive.c };
}

function stripeCanvas() {
  const { c, g } = canvas2d(64, 64);
  g.fillStyle = '#c9c2a8';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#1d1f22';
  for (let i = -64; i < 64; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 12, 0);
    g.lineTo(i + 44, 64);
    g.lineTo(i + 32, 64);
    g.closePath();
    g.fill();
  }
  return c;
}

function makeLabelCanvas(text, { fg = '#eaf6ff', bg = 'rgba(6,12,20,0.92)', border = '#35d6ff', font = 700 } = {}) {
  const { c, g } = canvas2d(512, 128);
  g.fillStyle = bg;
  roundRect(g, 4, 4, 504, 120, 16);
  g.fill();
  g.strokeStyle = border;
  g.lineWidth = 4;
  roundRect(g, 4, 4, 504, 120, 16);
  g.stroke();
  g.fillStyle = fg;
  g.font = `${font} 62px 'Trebuchet MS', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  return c;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function signCanvas(text, { bg = '#0a1420', fg = '#7fe3ff', size = 74, sub = null, accent = '#ff5252' } = {}) {
  const { c, g } = canvas2d(512, 128);
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = accent;
  g.lineWidth = 6;
  g.strokeRect(3, 3, 506, 122);
  g.fillStyle = fg;
  g.font = `800 ${size}px 'Trebuchet MS', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, sub ? 52 : 68);
  if (sub) {
    g.font = `600 26px 'Trebuchet MS', sans-serif`;
    g.fillStyle = '#cfe0f0';
    g.fillText(sub, 256, 100);
  }
  return c;
}

function crossCanvas() {
  const { c, g } = canvas2d(512, 128);
  g.fillStyle = '#f2f4f7';
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#d6232b';
  g.fillRect(120, 52, 44, 24);
  g.fillRect(130, 42, 24, 44);
  g.font = `800 64px 'Trebuchet MS', sans-serif`;
  g.fillStyle = '#b81f26';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText('HOSPITAL', 184, 70);
  return c;
}

/* ------------------------------------------------------------------ */
/* City                                                                */
/* ------------------------------------------------------------------ */

export class City {
  constructor(opts = {}) {
    this.group = new THREE.Group();
    this.group.name = 'City';
    this.colliders = [];
    this.nightEmitters = []; // { mat, day, night }
    this.nightLights = []; // { light, intensity }
    this.spawnPoints = [];
    this.lootPoints = [];
    this.rng = mulberry32(20310);
    this.mobile = !!opts.mobile;
    this.maxNightLights = this.mobile ? 5 : 9;
    this.lightBudget = this.maxNightLights;
    this._nightF = 0;

    this._initSharedMaterials();
    this._buildGround();
    this._buildRoads();
    this._buildBlocks();
    this._buildProps();
    this._mergeStatic();
    this._collectNavPoints();
    this.setNight(0);
  }

  /**
   * Merge every static mesh sharing a material into one draw call. The city is
   * fully procedural and static, so this keeps the same visuals while removing
   * hundreds of per-object draw calls on mobile GPUs.
   */
  _mergeStatic() {
    this.group.updateMatrixWorld(true);
    const buckets = new Map();
    this.group.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      if (!o.material || Array.isArray(o.material) || o.material.transparent) return;
      if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
      const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) {
        b = { material: o.material, castShadow: o.castShadow, receiveShadow: o.receiveShadow, meshes: [] };
        buckets.set(key, b);
      }
      b.meshes.push(o);
    });

    for (const b of buckets.values()) {
      if (b.meshes.length < 2) continue;
      const geos = [];
      for (const o of b.meshes) {
        const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        for (const name of Object.keys(g.attributes)) {
          if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
        }
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv) {
          const n = g.attributes.position.count;
          g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
        }
        g.applyMatrix4(o.matrixWorld);
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, b.material);
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = b.receiveShadow;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      for (const o of b.meshes) {
        if (o.parent) o.parent.remove(o);
      }
    }
  }

  /** Runtime quality fallback: drop or reduce expensive night point lights. */
  setQuality(level) {
    if (level === 'low') this.lightBudget = 0;
    else if (level === 'medium') this.lightBudget = Math.min(4, this.maxNightLights);
    else this.lightBudget = this.maxNightLights;
    this.setNight(this._nightF);
  }

  _initSharedMaterials() {
    this.roofMat = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 0.95, metalness: 0.05 });
    this.metalMat = new THREE.MeshStandardMaterial({ color: 0x4a4f56, roughness: 0.6, metalness: 0.55 });

    const concreteTex = toTexture(concreteCanvas(5), 6, 6);
    this.sidewalkMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.92 });

    const asphaltTex = toTexture(asphaltCanvas(7), 70, 70);
    this.groundMat = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.96 });

    const roadTexH = toTexture(roadCanvas(), 1, 20);
    this.roadMatH = new THREE.MeshStandardMaterial({ map: roadTexH, roughness: 0.9 });
    const roadTexV = toTexture(roadCanvas(), 1, 20);
    this.roadMatV = new THREE.MeshStandardMaterial({ map: roadTexV, roughness: 0.9 });

    this._stripeMat = new THREE.MeshStandardMaterial({ map: toTexture(stripeCanvas(), 1, 1), roughness: 0.8 });
    this._darkMat = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.9 });
    this._tireMat = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.95 });
  }

  /* ------------------------------------------------------------ ground */

  _buildGround() {
    const geo = new THREE.PlaneGeometry(460, 460);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, this.groundMat);
    mesh.position.set(0, 0, 0);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // outer boundary colliders (invisible city walls)
    this.colliders.push({ minX: -175, maxX: -150, minZ: -175, maxZ: 175 });
    this.colliders.push({ minX: 150, maxX: 175, minZ: -175, maxZ: 175 });
    this.colliders.push({ minX: -175, maxX: 175, minZ: -175, maxZ: -150 });
    this.colliders.push({ minX: -175, maxX: 175, minZ: 150, maxZ: 175 });
  }

  _buildRoads() {
    const roadGeo = new THREE.PlaneGeometry(CITY.road, CITY.size);
    roadGeo.rotateX(-Math.PI / 2);
    for (const p of ROAD_LINES) {
      const h = new THREE.Mesh(roadGeo, this.roadMatH);
      h.rotation.y = Math.PI / 2;
      h.position.set(p, 0.06, 0);
      h.receiveShadow = true;
      this.group.add(h);

      const v = new THREE.Mesh(roadGeo, this.roadMatV);
      v.position.set(0, 0.085, p);
      v.receiveShadow = true;
      this.group.add(v);
    }
  }

  /* ------------------------------------------------------------ blocks */

  _buildBlocks() {
    for (let j = 0; j < CITY.cells; j++) {
      for (let i = 0; i < CITY.cells; i++) {
        const c = blockCenter(i, j);
        // sidewalk slab
        const slab = new THREE.Mesh(new THREE.BoxGeometry(CITY.block, 0.18, CITY.block), this.sidewalkMat);
        slab.position.set(c.x, 0.09, c.z);
        slab.receiveShadow = true;
        this.group.add(slab);

        const type = LAYOUT[j][i];
        switch (type) {
          case 'tower':
            this._buildTower(c.x, c.z);
            break;
          case 'shops':
            this._buildShops(c.x, c.z);
            break;
          case 'houses':
            this._buildHouses(c.x, c.z);
            break;
          case 'warehouse':
            this._buildWarehouse(c.x, c.z);
            break;
          case 'police':
            this._buildPoliceStation(c.x, c.z);
            break;
          case 'hospital':
            this._buildHospital(c.x, c.z);
            break;
          default:
            this._buildTower(c.x, c.z);
        }
      }
    }
  }

  _box({ x, z, w, h, d, y = 0, material, roofMat = null, collide = false, cast = true, receive = true, rotY = 0 }) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(
      geo,
      roofMat ? [material, material, roofMat, roofMat, material, material] : material
    );
    mesh.position.set(x, y + h / 2, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    this.group.add(mesh);
    if (collide) this._collider(x, z, w, d, rotY);
    return mesh;
  }

  _collider(x, z, w, d, rotY = 0) {
    let hw = w / 2;
    let hd = d / 2;
    if (Math.abs(Math.sin(rotY)) > 0.5) {
      hw = d / 2;
      hd = w / 2;
    }
    this.colliders.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });
  }

  _facadeMat({ base, glass, cols, rows, lit, seed, band, groundFloor, w, h, metal = 0.05 }) {
    const f = facadeCanvases({ base, glass, cols, rows, lit, seed, band, groundFloor });
    const repX = clamp(Math.round(w / 9), 1, 4);
    const repY = clamp(Math.round(h / 9), 1, 8);
    const map = toTexture(f.mapCanvas, repX, repY);
    const em = toTexture(f.emissiveCanvas, repX, repY);
    const mat = new THREE.MeshStandardMaterial({
      map,
      emissiveMap: em,
      emissive: 0xffffff,
      emissiveIntensity: 0.15,
      roughness: 0.86,
      metalness: metal,
      color: 0xffffff,
    });
    this.nightEmitters.push({ mat, day: 0.14, night: 1.25 });
    return mat;
  }

  _sign(text, x, y, z, { w = 7, h = 1.75, rotY = 0, canvas = null, day = 0.55, night = 1.6 } = {}) {
    const tex = toTexture(canvas || signCanvas(text), 1, 1);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: day,
      roughness: 0.6,
      metalness: 0.1,
    });
    this.nightEmitters.push({ mat, day, night });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.group.add(mesh);
    return mesh;
  }

  _buildTower(cx, cz) {
    const rng = this.rng;
    const palettes = ['#2b3644', '#364351', '#26303c', '#3a3d46', '#2f3a3c', '#404a58'];
    const base = palettes[Math.floor(rng() * palettes.length)];
    const h = 30 + Math.floor(rng() * 36);
    const w = 26;
    const d = 26;
    const mat = this._facadeMat({
      base,
      glass: '#0b1a24',
      cols: 6,
      rows: 6,
      lit: 0.07,
      seed: Math.floor(rng() * 99999),
      band: '#1b222b',
      w,
      h,
      metal: 0.25,
    });
    this._box({ x: cx, z: cz, w, h, d, material: mat, roofMat: this.roofMat, collide: true });

    // setback crown
    if (rng() < 0.75) {
      const h2 = 6 + Math.floor(rng() * 10);
      this._box({
        x: cx + (rng() - 0.5) * 4,
        z: cz + (rng() - 0.5) * 4,
        w: w * 0.55,
        h: h2,
        d: d * 0.55,
        y: h,
        material: mat,
        roofMat: this.roofMat,
        collide: false,
      });
    }
    // antenna
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 9, 6), this.metalMat);
    ant.position.set(cx + 4, h + 8, cz - 4);
    this.group.add(ant);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff3344,
      emissive: 0xff2233,
      emissiveIntensity: 0.4,
      roughness: 0.5,
    });
    this.nightEmitters.push({ mat: beaconMat, day: 0.3, night: 3.2 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), beaconMat);
    beacon.position.set(cx + 4, h + 12.7, cz - 4);
    this.group.add(beacon);
  }

  _buildShops(cx, cz) {
    const rng = this.rng;
    const names = ['MARKET', 'PHARMACY', '24H STORE', 'CITY GRILL', 'HARDWARE', 'PAWN SHOP', 'NOODLES', 'LIQUOR'];
    const awnings = [0xb0333a, 0x2f6d9e, 0x2f8f5e, 0xb8862b, 0x6b3f95];
    for (let k = 0; k < 3; k++) {
      const w = 11.2;
      const d = 20 + Math.floor(rng() * 4);
      const h = 7 + Math.floor(rng() * 5);
      const x = cx + (k - 1) * 12.4;
      const z = cz + (rng() - 0.5) * 3;
      const mat = this._facadeMat({
        base: ['#5a4a3d', '#4a5158', '#585044', '#3f4a46'][Math.floor(rng() * 4)],
        glass: '#101c24',
        cols: 3,
        rows: 3,
        lit: 0.3,
        seed: Math.floor(rng() * 99999),
        groundFloor: true,
        w,
        h,
      });
      this._box({ x, z, w, h, d, material: mat, roofMat: this.roofMat, collide: true });

      // awning over the shop front
      const aw = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.9, 0.28, 1.8),
        new THREE.MeshStandardMaterial({
          color: awnings[Math.floor(rng() * awnings.length)],
          roughness: 0.8,
        })
      );
      aw.position.set(x, 3.3, z + d / 2 + 0.9);
      aw.rotation.x = 0.16;
      aw.castShadow = true;
      this.group.add(aw);

      // sign
      const label = names[Math.floor(rng() * names.length)];
      this._sign(label, x, h - 1.4, z + d / 2 + 0.12, { w: 7.6, h: 1.5, canvas: signCanvas(label, { size: 58 }) });
    }
  }

  _buildHouses(cx, cz) {
    const rng = this.rng;
    const walls = ['#8a6a52', '#7d7468', '#6f5a4a', '#8c8478', '#5f6f6a'];
    const roofs = [0x5a2a24, 0x3a3f4a, 0x4a3a2c, 0x2f3b3f];
    for (let k = 0; k < 3; k++) {
      const w = 11;
      const d = 10.5;
      const h = 6 + rng() * 2.6;
      const x = cx + (k - 1) * 12.6;
      const z = cz + (rng() - 0.5) * 8;
      const mat = this._facadeMat({
        base: walls[Math.floor(rng() * walls.length)],
        glass: '#141c22',
        cols: 3,
        rows: 2,
        lit: 0.16,
        seed: Math.floor(rng() * 99999),
        w,
        h,
      });
      this._box({ x, z, w, h, d, material: mat, roofMat: this.roofMat, collide: true });

      // pitched roof
      const roofH = 3 + rng() * 1.6;
      const roofGeo = new THREE.ConeGeometry(Math.hypot(w / 2, d / 2), roofH, 4, 1);
      const roof = new THREE.Mesh(
        roofGeo,
        new THREE.MeshStandardMaterial({ color: roofs[Math.floor(rng() * roofs.length)], roughness: 0.9 })
      );
      roof.position.set(x, h + roofH / 2 - 0.05, z);
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      this.group.add(roof);

      // chimney
      const ch = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 2.2, 0.9),
        new THREE.MeshStandardMaterial({ color: 0x5c4438, roughness: 0.95 })
      );
      ch.position.set(x + w * 0.28, h + roofH * 0.75, z - d * 0.2);
      this.group.add(ch);
    }
  }

  _buildWarehouse(cx, cz) {
    const rng = this.rng;
    const w = 32;
    const d = 18;
    const h = 11 + Math.floor(rng() * 3);
    const mat = this._facadeMat({
      base: ['#4a5049', '#444a52', '#52483f'][Math.floor(rng() * 3)],
      glass: '#12202a',
      cols: 8,
      rows: 3,
      lit: 0.05,
      seed: Math.floor(rng() * 99999),
      w,
      h,
      metal: 0.4,
    });
    this._box({ x: cx, z: cz - 2, w, h, d, material: mat, roofMat: this.roofMat, collide: true });

    // loading dock door
    const door = new THREE.Mesh(new THREE.PlaneGeometry(9, h * 0.62), this._darkMat);
    door.position.set(cx - 5, h * 0.32, cz - 2 + d / 2 + 0.06);
    this.group.add(door);

    // small office annex
    const annexMat = this._facadeMat({
      base: '#5a5f66',
      glass: '#111a22',
      cols: 2,
      rows: 2,
      lit: 0.2,
      seed: Math.floor(rng() * 99999),
      w: 9,
      h: 7,
    });
    this._box({ x: cx + 12, z: cz + 8, w: 9, h: 7, d: 7, material: annexMat, roofMat: this.roofMat, collide: true });
  }

  _buildPoliceStation(cx, cz) {
    const rng = this.rng;
    const w = 28;
    const d = 22;
    const h = 16;
    const mat = this._facadeMat({
      base: '#35465c',
      glass: '#0e1a26',
      cols: 5,
      rows: 4,
      lit: 0.22,
      seed: 4242,
      groundFloor: true,
      w,
      h,
      metal: 0.2,
    });
    this._box({ x: cx, z: cz - 2, w, h, d, material: mat, roofMat: this.roofMat, collide: true });

    // blue stripe + entrance canopy
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.1, 0.7, d + 0.1),
      new THREE.MeshStandardMaterial({ color: 0x2b5fa8, roughness: 0.7 })
    );
    stripe.position.set(cx, 5.2, cz - 2);
    this.group.add(stripe);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 4), this.metalMat);
    canopy.position.set(cx, 4.2, cz + d / 2 - 2 + 1.9);
    canopy.castShadow = true;
    this.group.add(canopy);

    // big POLICE sign above entrance, facing the street (+z)
    this._sign('POLICE', cx, 7.6, cz - 2 + d / 2 + 0.12, {
      w: 12,
      h: 2.8,
      canvas: signCanvas('POLICE', { bg: '#0d1d36', fg: '#e9f4ff', size: 84, accent: '#3f8de0', sub: 'PRECINCT 12' }),
    });

    // rooftop emergency lights
    const lightMat = new THREE.MeshStandardMaterial({ color: 0x1c3d75, emissive: 0x2a6dff, emissiveIntensity: 0.3 });
    this.nightEmitters.push({ mat: lightMat, day: 0.3, night: 2.6 });
    for (const sx of [-1, 1]) {
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.6, 0.7), lightMat);
      bulb.position.set(cx + sx * 8, h + 0.4, cz - 2 + d / 2 - 2);
      this.group.add(bulb);
    }

    // parked police cruisers in front on the plaza
    this._car(cx - 8, cz + d / 2 + 6, 0, 0x1b2b48, true);
    this._car(cx + 8, cz + d / 2 + 6, 0, 0x1b2b48, true);
    // barricade
    this._barrier(cx, cz + d / 2 + 9.5, 10, 0);
  }

  _buildHospital(cx, cz) {
    const rng = this.rng;
    const w = 24;
    const d = 24;
    const h = 21;
    const mat = this._facadeMat({
      base: '#c9cfd6',
      glass: '#1b2c38',
      cols: 5,
      rows: 5,
      lit: 0.3,
      seed: 7771,
      groundFloor: true,
      w,
      h,
    });
    this._box({ x: cx, z: cz, w, h, d, material: mat, roofMat: this.roofMat, collide: true });

    // red cross + HOSPITAL sign on the street side (+z -> road at z=0 for the block at (26,-26))
    this._sign('HOSPITAL', cx, h - 3.5, cz + d / 2 + 0.14, {
      w: 14,
      h: 3.5,
      canvas: crossCanvas(),
      day: 0.9,
      night: 1.2,
    });

    // emergency canopy + ambulance
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(12, 0.35, 5),
      new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.7 })
    );
    canopy.position.set(cx, 4.4, cz + d / 2 + 2.2);
    canopy.castShadow = true;
    this.group.add(canopy);

    // ambulance
    this._car(cx - 6, cz + d / 2 + 7.5, 0, 0xeef1f4, false);

    // helicopter pad lamp ring
    const padMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, emissive: 0x35d6ff, emissiveIntensity: 0.2 });
    this.nightEmitters.push({ mat: padMat, day: 0.2, night: 2.2 });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.25, 0.6), padMat);
      lamp.position.set(cx + Math.cos(a) * 5.5, h + 0.25, cz + Math.sin(a) * 5.5);
      this.group.add(lamp);
    }
  }

  /* ------------------------------------------------------------ props */

  _car(x, z, rotY, color, police = false) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.72,
      metalness: 0.35,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.0, 1.9), bodyMat);
    body.position.y = 0.82;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.86, 1.7),
      new THREE.MeshStandardMaterial({ color: 0x0f151c, roughness: 0.35, metalness: 0.5 })
    );
    cabin.position.set(-0.15, 1.68, 0);
    cabin.castShadow = true;
    g.add(cabin);

    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 8);
    wheelGeo.rotateX(Math.PI / 2);
    for (const [wx, wz] of [
      [1.3, 0.92],
      [1.3, -0.92],
      [-1.35, 0.92],
      [-1.35, -0.92],
    ]) {
      const w = new THREE.Mesh(wheelGeo, this._tireMat);
      w.position.set(wx, 0.36, wz);
      g.add(w);
    }

    if (police) {
      const barMat = new THREE.MeshStandardMaterial({ color: 0x224488, emissive: 0x3f8dff, emissiveIntensity: 0.4 });
      this.nightEmitters.push({ mat: barMat, day: 0.4, night: 2.6 });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.2, 1.1), barMat);
      bar.position.set(-0.15, 2.2, 0);
      g.add(bar);
    }

    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.group.add(g);
    this._collider(x, z, 4.4, 2.1, rotY);
  }

  _barrier(x, z, w, rotY) {
    const geo = new THREE.BoxGeometry(w, 1.1, 0.9);
    const mesh = new THREE.Mesh(geo, this._stripeMat);
    mesh.position.set(x, 0.55, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this._collider(x, z, w, 0.9, rotY);
  }

  _lamp(x, z, addLight) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 6.2, 6), this.metalMat);
    pole.position.set(x, 3.1, z);
    pole.castShadow = false;
    this.group.add(pole);

    const headMat = new THREE.MeshStandardMaterial({
      color: 0x2a2f36,
      emissive: 0xffcf88,
      emissiveIntensity: 0.1,
      roughness: 0.5,
    });
    this.nightEmitters.push({ mat: headMat, day: 0.06, night: 3.6 });
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.3, 0.6), headMat);
    head.position.set(x, 6.15, z);
    this.group.add(head);

    if (addLight) {
      const light = new THREE.PointLight(0xffc97a, 0, 26, 1.8);
      light.position.set(x, 5.9, z);
      this.group.add(light);
      this.nightLights.push({ light, intensity: 48 });
    }
  }

  _buildProps() {
    const rng = this.rng;

    // ---- street lamps (light only on the central ones for mobile perf)
    const lamps = [];
    for (const line of ROAD_LINES) {
      for (let t = -132; t <= 132; t += 44) {
        // lamps stand on the sidewalk edge next to each road
        lamps.push({ x: t + 8, z: line + 9.6 });
        lamps.push({ x: t - 8, z: line - 9.6 });
      }
    }
    let litCount = 0;
    for (const p of lamps) {
      if (this.pointBlocked(p.x, p.z, 0.6)) continue;
      const near = Math.hypot(p.x, p.z) < 95;
      this._lamp(p.x, p.z, near && litCount < this.maxNightLights);
      if (near && litCount < this.maxNightLights) litCount++;
    }

    // ---- wrecked cars on the roads
    const carColors = [0x7a2b25, 0x2b4a6b, 0x8a8d92, 0x3d3f45, 0xb99a2c, 0x2f5e4a, 0x151719];
    for (let k = 0; k < 40; k++) {
      const line = ROAD_LINES[Math.floor(rng() * ROAD_LINES.length)];
      const alongX = rng() < 0.5;
      const t = -132 + rng() * 264;
      // keep intersections clear
      if (ROAD_LINES.some((l) => Math.abs(t - l) < 11)) continue;
      const lane = rng() < 0.5 ? -3.4 : 3.4;
      const x = alongX ? t : line + lane;
      const z = alongX ? line + lane : t;
      const rotY = alongX ? (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.16 : (rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2) + (rng() - 0.5) * 0.16;
      this._car(x, z, rotY, carColors[Math.floor(rng() * carColors.length)], false);
    }

    // ---- quarantine checkpoints
    this._checkpoint(DISTRICTS.gate.x, DISTRICTS.gate.z, 0);
    this._checkpoint(DISTRICTS.northgate.x, DISTRICTS.northgate.z, Math.PI / 2);

    // ---- dumpsters, debris, crates
    const dumpMat = new THREE.MeshStandardMaterial({ color: 0x2e4a3a, roughness: 0.85 });
    for (let k = 0; k < 18; k++) {
      const i = Math.floor(rng() * 6);
      const j = Math.floor(rng() * 6);
      const c = blockCenter(i, j);
      const x = c.x + (rng() < 0.5 ? -1 : 1) * (CITY.block / 2 - 1.5);
      const z = c.z + (rng() - 0.5) * 20;
      if (this.pointBlocked(x, z, 1)) continue;
      const bin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.3, 1.3), dumpMat);
      bin.position.set(x, 0.75, z);
      bin.castShadow = true;
      this.group.add(bin);
      this._collider(x, z, 2.2, 1.3, 0);
    }

    const debrisMat = new THREE.MeshStandardMaterial({ color: 0x54585e, roughness: 0.95 });
    const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let k = 0; k < 90; k++) {
      const x = -145 + rng() * 290;
      const z = -145 + rng() * 290;
      if (this.pointBlocked(x, z, 0.8)) continue;
      const d = new THREE.Mesh(debrisGeo, debrisMat);
      const s = 0.25 + rng() * 0.7;
      d.scale.set(s, s * 0.6, s);
      d.position.set(x, s * 0.3, z);
      d.rotation.set(rng() * 0.4, rng() * 3, rng() * 0.4);
      this.group.add(d);
    }

    // ---- warning beacons at checkpoints
    for (const p of [DISTRICTS.gate, DISTRICTS.northgate]) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x552222, emissive: 0xff3322, emissiveIntensity: 0.4 });
      this.nightEmitters.push({ mat, day: 0.6, night: 3 });
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), mat);
      b.position.set(p.x, 2.5, p.z);
      this.group.add(b);
    }
  }

  _checkpoint(x, z, rotY) {
    for (let k = -2; k <= 2; k++) {
      if (k === 0) continue; // leave a gap to walk through
      const bx = x + Math.cos(rotY) * k * 3.4;
      const bz = z - Math.sin(rotY) * k * 3.4;
      this._barrier(bx, bz, 2.6, rotY);
    }
  }

  /* ------------------------------------------------------------ navigation helpers */

  _collectNavPoints() {
    // Open sidewalk & road points used to spawn loot and roaming enemies.
    const rng = mulberry32(9911);
    for (let k = 0; k < 260; k++) {
      const x = -140 + rng() * 280;
      const z = -140 + rng() * 280;
      if (this.pointBlocked(x, z, 1.2)) continue;
      this.lootPoints.push({ x, z });
    }
    for (let k = 0; k < 260; k++) {
      const x = -140 + rng() * 280;
      const z = -140 + rng() * 280;
      if (this.pointBlocked(x, z, 1.6)) continue;
      this.spawnPoints.push({ x, z });
    }
  }

  pointBlocked(x, z, pad = 0.4) {
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) return true;
    }
    return false;
  }

  /** Push a circle (x,z,radius) out of every building/prop collider it overlaps. */
  resolveCollisions(pos, radius) {
    let hit = false;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const minX = c.minX - radius;
      const maxX = c.maxX + radius;
      const minZ = c.minZ - radius;
      const maxZ = c.maxZ + radius;
      if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
        const dl = pos.x - minX;
        const dr = maxX - pos.x;
        const dt = pos.z - minZ;
        const db = maxZ - pos.z;
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) pos.x = minX;
        else if (m === dr) pos.x = maxX;
        else if (m === dt) pos.z = minZ;
        else pos.z = maxZ;
        hit = true;
      }
    }
    return hit;
  }

  /** Find a walkable point in a ring around (cx,cz). */
  randomOpenPoint(cx, cz, rMin, rMax, rng = Math.random) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const a = rng() * Math.PI * 2;
      const r = rMin + rng() * (rMax - rMin);
      const x = clamp(cx + Math.cos(a) * r, -146, 146);
      const z = clamp(cz + Math.sin(a) * r, -146, 146);
      if (!this.pointBlocked(x, z, 1.2)) return { x, z };
    }
    return { x: clamp(cx + rMin, -146, 146), z: cz };
  }

  /** Nearest free position to (x,z), spiralling outwards. */
  nearestOpen(x, z, pad = 1.2) {
    if (!this.pointBlocked(x, z, pad)) return { x, z };
    for (let r = 2; r < 40; r += 2) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const px = clamp(x + Math.cos(a) * r, -146, 146);
        const pz = clamp(z + Math.sin(a) * r, -146, 146);
        if (!this.pointBlocked(px, pz, pad)) return { x: px, z: pz };
      }
    }
    return { x: 0, z: 0 };
  }

  /** How far the camera can pull back from a target before entering a wall. */
  cameraDistance(target, dirX, dirZ, maxDist) {
    for (let s = 1; s <= maxDist; s += 0.5) {
      if (this.pointBlocked(target.x + dirX * s, target.z + dirZ * s, 0.35)) {
        return Math.max(1.4, s - 0.6);
      }
    }
    return maxDist;
  }

  /* ------------------------------------------------------------ day/night */

  setNight(f) {
    const n = clamp(f, 0, 1);
    this._nightF = n;
    for (let i = 0; i < this.nightEmitters.length; i++) {
      const e = this.nightEmitters[i];
      e.mat.emissiveIntensity = e.day + (e.night - e.day) * n;
    }
    const budget = Math.min(this.lightBudget, this.nightLights.length);
    for (let i = 0; i < this.nightLights.length; i++) {
      const l = this.nightLights[i];
      l.light.intensity = i < budget ? l.intensity * n : 0;
    }
  }
}
