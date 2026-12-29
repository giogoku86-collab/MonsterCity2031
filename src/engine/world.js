/**
 * 3D world: renderer, camera, sky dome, sun/moon lighting, shadows and the
 * full day/night cycle. One World instance drives the whole game.
 */

import * as THREE from 'three';
import { City } from './city.js';
import { clamp, lerp } from './utils.js';

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = `
uniform vec3 topColor;
uniform vec3 bottomColor;
uniform float offset;
varying vec3 vDir;
void main() {
  float h = normalize(vDir).y;
  float t = clamp((h + offset) * 1.35, 0.0, 1.0);
  vec3 col = mix(bottomColor, topColor, t);
  gl_FragColor = vec4(col, 1.0);
}`;

const C = (hex) => new THREE.Color(hex);

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
    this.mobile = mobile;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !mobile,
      powerPreference: 'high-performance',
      stencil: false,
    });
    // Adaptive resolution caps: lower on phones, and the frame-time monitor can
    // scale down further when real devices cannot hold a playable frame rate.
    this.maxPixelRatio = mobile ? 1.05 : 1.45;
    this.minPixelRatio = mobile ? 0.62 : 0.8;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, mobile ? 0.9 : 1.15);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x9fb2c6, 35, 240);

    // First-person FOV (eye-level view).
    this.camera = new THREE.PerspectiveCamera(78, 1, 0.1, 600);
    this.camera.position.set(0, 6, -10);

    // ---------- lights
    this.hemi = new THREE.HemisphereLight(0xa7c8ee, 0x33343a, 0.9);
    this.scene.add(this.hemi);

    this.ambient = new THREE.AmbientLight(0x556677, 0.25);
    this.scene.add(this.ambient);

    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(mobile ? 512 : 1024, mobile ? 512 : 1024);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 190;
    const s = mobile ? 34 : 44;
    this.sun.shadow.camera.left = -s;
    this.sun.shadow.camera.right = s;
    this.sun.shadow.camera.top = s;
    this.sun.shadow.camera.bottom = -s;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.sun.target.position.set(0, 0, 0);
    this.scene.add(this.sun.target);

    this.moon = new THREE.DirectionalLight(0x93b2ff, 0);
    this.moon.position.set(-60, 80, -40);
    this.scene.add(this.moon);

    // ---------- sky dome
    this.skyUniforms = {
      topColor: { value: C(0x3f7fc4) },
      bottomColor: { value: C(0xa9c6e2) },
      offset: { value: 0.05 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(420, 20, 14), skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // ---------- stars (visible at night)
    const starCount = 520;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const y = 0.08 + Math.random() * 0.9;
      const r = Math.sqrt(1 - y * y);
      pos[i * 3] = Math.cos(a) * r * 400;
      pos[i * 3 + 1] = y * 400;
      pos[i * 3 + 2] = Math.sin(a) * r * 400;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xdbe8ff,
      size: 2.2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    // sun + moon discs
    this.sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(9, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff0c0, fog: false, depthWrite: false })
    );
    this.moonDisc = new THREE.Mesh(
      new THREE.SphereGeometry(6, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xdfe8ff, fog: false, depthWrite: false })
    );
    this.scene.add(this.sunDisc);
    this.scene.add(this.moonDisc);

    // ---------- city
    this.city = new City({ mobile });
    this.scene.add(this.city.group);

    // ---------- time of day
    this.timeOfDay = 0.36; // 0 = midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset
    this.dayLength = 420; // seconds for a full 24h cycle
    this.nightFactor = 0;
    this.nightBoost = 1;
    this._tmpColor = new THREE.Color();
  }

  setPixelRatio(r) {
    const next = Math.max(this.minPixelRatio, Math.min(this.maxPixelRatio, r));
    if (Math.abs(next - this.pixelRatio) < 0.02) return;
    this.pixelRatio = next;
    this.renderer.setPixelRatio(next);
    this.resize();
  }

  setShadows(enabled) {
    if (this.renderer.shadowMap.enabled === enabled) return;
    this.renderer.shadowMap.enabled = enabled;
    this.sun.castShadow = enabled && this.sun.visible;
  }

  /** Adaptive quality monitor driven by real frame times (not FPS spikes). */
  recordFrame(dt) {
    if (!this._perf) this._perf = { acc: 0, frames: 0, cooldown: 0, good: 0 };
    if (!(dt > 0.001) || dt > 0.5) return;
    const p = this._perf;
    p.acc += dt;
    p.frames++;
    if (p.acc < 0.9) return;
    const avg = p.acc / p.frames;
    p.acc = 0;
    p.frames = 0;
    if (p.cooldown > 0) {
      p.cooldown--;
      return;
    }
    if (avg > 1 / 34) {
      // Sustained below ~34 fps: lower resolution first, then shadows/lamps.
      p.good = 0;
      if (this.pixelRatio > this.minPixelRatio + 0.01) {
        this.setPixelRatio(this.pixelRatio - 0.12);
        p.cooldown = 1;
      } else if (this.renderer.shadowMap.enabled) {
        this.setShadows(false);
        p.cooldown = 2;
      } else if (this.city) {
        this.city.setQuality('low');
      }
    } else if (avg < 1 / 54) {
      p.good++;
      if (p.good >= 3 && this.pixelRatio < this.maxPixelRatio - 0.01) {
        this.setPixelRatio(this.pixelRatio + 0.05);
        this.good = 0;
        p.cooldown = 2;
      }
    }
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  /** Current in-game clock as "HH:MM". */
  get clock() {
    const totalMin = Math.floor(this.timeOfDay * 24 * 60);
    const hh = Math.floor(totalMin / 60) % 24;
    const mm = totalMin % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  /** Advance time and update all lighting; returns nightFactor (0..1). */
  update(dt, focus, opts = {}) {
    this.timeOfDay = (this.timeOfDay + dt / this.dayLength) % 1;
    const t = this.timeOfDay;
    const ang = (t - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang) * 0.92 + 0.06; // slightly biased upward for playable nights
    const dirX = Math.cos(ang);
    const dirZ = 0.38;
    const len = Math.hypot(dirX, elev, dirZ) || 1;
    const sx = dirX / len;
    const sy = elev / len;
    const sz = dirZ / len;

    // day factor: 0 deep night → 1 full day
    const dayF = clamp((elev + 0.14) / 0.34, 0, 1);
    const smoothDay = dayF * dayF * (3 - 2 * dayF);
    const nightF = 1 - smoothDay;
    this.nightFactor = nightF * (opts.nightBoost ?? this.nightBoost);

    // dusk glow around the horizon at sunrise/sunset
    const dusk = clamp(1 - Math.abs(elev) / 0.26, 0, 1) * clamp(elev + 0.25, 0, 1) * 2.2;

    // ---- sky colors
    const top = this._tmpColor.copy(C(0x050a18)).lerp(C(0x2f6fb8), smoothDay).lerp(C(0x6d4a7a), dusk * 0.45).clone();
    const bottom = C(0x0c1422).lerp(C(0x9ec0e0), smoothDay).lerp(C(0xdd8a54), dusk * 0.8).clone();
    this.skyUniforms.topColor.value.copy(top);
    this.skyUniforms.bottomColor.value.copy(bottom);
    this.skyUniforms.offset.value = lerp(0.02, 0.08, smoothDay);

    let fogColor = C(0x07101c).lerp(C(0x9fb4c8), smoothDay).lerp(C(0xc4875e), dusk * 0.55);
    if (opts.fogColor !== undefined) {
      fogColor = fogColor.clone().lerp(C(opts.fogColor), 0.75);
    }
    this.scene.fog.color.copy(fogColor);
    const fogFar = lerp(150, 265, smoothDay);
    this.scene.fog.near = lerp(18, 42, smoothDay);
    this.scene.fog.far = fogFar * (opts.fogRange ?? 1);
    if (opts.fogDensityMult) this.scene.fog.far *= opts.fogDensityMult;

    // ---- sun / moon
    const fx = focus?.x ?? 0;
    const fz = focus?.z ?? 0;
    this.sun.position.set(fx + sx * 105, Math.max(6, sy * 105), fz + sz * 105);
    this.sun.target.position.set(fx, 0, fz);
    this.sun.target.updateMatrixWorld();

    const sunHeight = clamp(sy * 1.5, 0, 1);
    this.sun.intensity = 3.1 * smoothDay * (0.55 + 0.45 * sunHeight);
    this.sun.color.copy(C(0xffb070)).lerp(C(0xfff3e0), clamp(elev / 0.35, 0, 1));
    this.sun.visible = smoothDay > 0.02;
    this.sun.castShadow = this.sun.visible && this.renderer.shadowMap.enabled;

    this.moon.intensity = 0.85 * nightF;
    this.moon.visible = nightF > 0.05;
    this.moon.position.set(fx - sx * 80, 90, fz - sz * 80);

    this.hemi.intensity = lerp(0.3, 1.05, smoothDay) * (opts.lightBoost ?? 1);
    this.hemi.color.copy(C(0x24365c)).lerp(C(0xb2d0f0), smoothDay);
    this.hemi.groundColor.copy(C(0x12141c)).lerp(C(0x3c3d42), smoothDay);
    this.ambient.intensity = lerp(0.32, 0.2, smoothDay);

    // sun disc / moon disc
    const camPos = this.camera.position;
    this.sky.position.copy(camPos);
    this.stars.position.copy(camPos);
    this.stars.rotation.y = t * Math.PI * 2;
    this.starMat.opacity = clamp(nightF * 1.3 - 0.15, 0, 0.9);

    this.sunDisc.position.set(camPos.x + sx * 380, camPos.y + sy * 380, camPos.z + sz * 380);
    this.sunDisc.visible = sy > -0.05;
    this.sunDisc.material.color.copy(C(0xff9c4a)).lerp(C(0xfff6d8), smoothDay);
    this.moonDisc.position.set(camPos.x - sx * 380, camPos.y - sy * 380, camPos.z - sz * 380);
    this.moonDisc.visible = sy < 0.15;
    this.moonDisc.material.opacity = 1;

    // ---- city emissive lights
    this.city.setNight(clamp(nightF, 0, 1));

    return this.nightFactor;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
