/**
 * World-space markers: mission beacons with labels, floating text sprites and
 * pickup meshes.
 */

import * as THREE from 'three';

export function makeLabelSprite(text, { color = '#eaf6ff', bg = 'rgba(6,12,20,0.86)', border = '#35d6ff', fontSize = 46, scale = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 512, 128);
  const r = 22;
  g.beginPath();
  g.moveTo(8 + r, 8);
  g.arcTo(504, 8, 504, 120, r);
  g.arcTo(504, 120, 8, 120, r);
  g.arcTo(8, 120, 8, 8, r);
  g.arcTo(8, 8, 504, 8, r);
  g.closePath();
  g.fillStyle = bg;
  g.fill();
  g.strokeStyle = border;
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = color;
  g.font = `700 ${fontSize}px 'Trebuchet MS', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false });
  const sprite = new THREE.Sprite(mat);
  const w = 5.2 * scale;
  sprite.scale.set(w, w / 4, 1);
  sprite.renderOrder = 990;
  sprite.userData.isLabel = true;
  return sprite;
}

export class Beacon {
  constructor(scene, { color = 0x35d6ff, height = 9, label = '' } = {}) {
    this.scene = scene;
    this.height = height;
    this.group = new THREE.Group();

    const col = new THREE.Color(color);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 2.0, 28), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.12;
    this.group.add(ring);
    this.ring = ring;

    this.beamMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.12, height, 10, 1, true), this.beamMat);
    beam.position.y = height / 2;
    this.group.add(beam);

    this.label = makeLabelSprite(label, { border: `#${col.getHexString()}`, scale: 1.05 });
    this.label.position.y = height + 1.6;
    this.group.add(this.label);

    this._t = 0;
    this.scene.add(this.group);
  }

  setPosition(x, z) {
    this.group.position.set(x, 0, z);
  }

  setLabel(text, color = null) {
    const old = this.label;
    this.label = makeLabelSprite(text, { border: color || '#' + this.ringMat.color.getHexString(), scale: 1.05 });
    this.label.position.copy(old.position);
    this.group.remove(old);
    if (old.material.map) old.material.map.dispose();
    old.material.dispose();
    this.group.add(this.label);
  }

  update(dt) {
    this._t += dt;
    this.ring.rotation.z += dt * 0.9;
    const s = 1 + Math.sin(this._t * 3.2) * 0.1;
    this.ring.scale.setScalar(s);
    this.beamMat.opacity = 0.16 + Math.sin(this._t * 2.4) * 0.06;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }
}

export function makePickupMesh(color = 0x35d6ff, kind = 'box') {
  const g = new THREE.Group();
  const col = new THREE.Color(color);
  const mat = new THREE.MeshStandardMaterial({
    color: col,
    emissive: col,
    emissiveIntensity: 0.65,
    roughness: 0.45,
    metalness: 0.25,
  });
  let geo;
  if (kind === 'weapon') geo = new THREE.BoxGeometry(0.24, 0.9, 0.16);
  else if (kind === 'med') geo = new THREE.BoxGeometry(0.46, 0.46, 0.3);
  else if (kind === 'drink') geo = new THREE.CylinderGeometry(0.17, 0.15, 0.48, 10);
  else geo = new THREE.BoxGeometry(0.42, 0.42, 0.42);

  const item = new THREE.Mesh(geo, mat);
  item.position.y = 0.95;
  item.castShadow = true;
  g.add(item);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.5, 0.78, 20),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, fog: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  g.add(ring);

  g.userData.spin = item;
  g.userData.ring = ring;
  return g;
}
