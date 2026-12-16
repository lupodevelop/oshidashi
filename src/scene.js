// One three.js board: toon-shaded pieces with ink outlines, and comic impact bursts on every push.
import * as THREE from "three";

export const PALETTE = {
  paper: 0xeee9df, ink: 0x1b1b1a, floor: 0xf8f5ee, floorAlt: 0xe4ddd0, wall: 0x8ea2ff,
  target: 0xacd45a, crate: 0xf2a541, crateDone: 0xacd45a, player: 0xff6b8b, burst: 0xffe14d,
};
const WORDS = ["DON!", "BAM!", "ドン!", "POW!", "ズン!", "WHAM!"];
const STEP_MS = 110;

const easeOut = (k) => 1 - (1 - k) ** 3;
const easeBack = (k) => 1 + 2.70158 * (k - 1) ** 3 + 1.70158 * (k - 1) ** 2;

function toonGradient() {
  const tex = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A mesh with an inverted-hull ink outline: a slightly larger black copy that shows only its back faces. */
function inked(geometry, color, gradient, outline = 0.05) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(geometry, new THREE.MeshToonMaterial({ color, gradientMap: gradient }));
  body.castShadow = body.receiveShadow = true;
  const hull = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: PALETTE.ink, side: THREE.BackSide }));
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  hull.scale.set(1 + outline / Math.max(size.x, 1e-3), 1 + outline / Math.max(size.y, 1e-3), 1 + outline / Math.max(size.z, 1e-3));
  group.add(body, hull);
  group.userData.body = body;
  return group;
}

function burstTexture(word) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.translate(128, 128);
  g.beginPath();
  for (let i = 0; i < 24; i++) {
    const r = i % 2 ? 70 : 118 - (i % 4) * 8, a = (i / 24) * Math.PI * 2;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = "#" + PALETTE.burst.toString(16).padStart(6, "0");
  g.strokeStyle = "#1b1b1a";
  g.lineWidth = 10;
  g.lineJoin = "round";
  g.fill();
  g.stroke();
  g.rotate(-0.12);
  g.font = "900 54px ui-sans-serif, system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 9;
  g.strokeText(word, 0, 4);
  g.fillStyle = "#ffffff";
  g.fillText(word, 0, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Board {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    this.gradient = toonGradient();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfbf, 1.3));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(-6, 8, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
    sun.shadow.bias = -0.002;
    sun.shadow.radius = 3;
    this.scene.add(sun);
    this.tweens = [];
    this.shake = 0;
    this.textures = WORDS.map(burstTexture);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  at(cell) {
    const r = Math.floor(cell / this.level.w), c = cell % this.level.w;
    return new THREE.Vector3(c + 0.5 - this.center.x, 0, r + 0.5 - this.center.y);
  }

  setLevel(lv) {
    if (this.root) this.scene.remove(this.root);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.level = lv;
    this.tweens = [];
    const floorish = (i) => !lv.walls.has(i);
    const near = (i) => {
      const r = Math.floor(i / lv.w), c = i % lv.w;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && cc >= 0 && rr < lv.h && cc < lv.w && floorish(rr * lv.w + cc)) return true;
      }
      return false;
    };
    const drawn = [];
    for (let i = 0; i < lv.h * lv.w; i++) if (floorish(i) || near(i)) drawn.push(i);
    const rows = drawn.map((i) => Math.floor(i / lv.w)), cols = drawn.map((i) => i % lv.w);
    this.center = { x: (Math.min(...cols) + Math.max(...cols) + 1) / 2, y: (Math.min(...rows) + Math.max(...rows) + 1) / 2 };
    this.extent = Math.max(Math.max(...cols) - Math.min(...cols), Math.max(...rows) - Math.min(...rows)) + 1;
    const tile = new THREE.BoxGeometry(0.98, 0.12, 0.98);
    const wall = new THREE.BoxGeometry(0.96, 0.55, 0.96);
    const slab = new THREE.BoxGeometry(1, 0.34, 1);
    const slabMat = new THREE.MeshToonMaterial({ color: 0xcfc6b4, gradientMap: this.gradient });
    const ring = new THREE.CylinderGeometry(0.3, 0.3, 0.04, 32);
    for (const i of drawn) {
      const base = new THREE.Mesh(slab, slabMat);
      base.position.copy(this.at(i)).setY(-0.29);
      base.receiveShadow = true;
      this.root.add(base);
    }
    for (let i = 0; i < lv.h * lv.w; i++) {
      const p = this.at(i);
      if (lv.walls.has(i)) {
        if (!near(i)) continue;
        const m = inked(wall, PALETTE.wall, this.gradient);
        m.position.set(p.x, 0.22, p.z);
        this.root.add(m);
        continue;
      }
      const r = Math.floor(i / lv.w), c = i % lv.w;
      const f = new THREE.Mesh(tile, new THREE.MeshToonMaterial({ color: (r + c) % 2 ? PALETTE.floorAlt : PALETTE.floor, gradientMap: this.gradient }));
      f.position.set(p.x, -0.06, p.z);
      f.receiveShadow = true;
      this.root.add(f);
      if (lv.targets.has(i)) {
        const t = inked(ring, PALETTE.target, this.gradient, 0.06);
        t.position.set(p.x, 0.02, p.z);
        this.root.add(t);
      }
    }
    this.crates = new Map();
    const crate = new THREE.BoxGeometry(0.74, 0.74, 0.74);
    const lid = new THREE.BoxGeometry(0.5, 0.05, 0.5);
    for (const b of lv.boxes) {
      const m = inked(crate, lv.targets.has(b) ? PALETTE.crateDone : PALETTE.crate, this.gradient);
      const plate = new THREE.Mesh(lid, new THREE.MeshToonMaterial({ color: 0x000000, gradientMap: this.gradient, transparent: true, opacity: 0.16 }));
      plate.position.y = 0.39;
      m.add(plate);
      m.position.copy(this.at(b)).setY(0.37);
      this.root.add(m);
      this.crates.set(b, m);
    }
    this.player = this.makePlayer();
    this.player.position.copy(this.at(lv.player));
    this.root.add(this.player);
    this.resize();
  }

  makePlayer() {
    const g = new THREE.Group();
    const body = inked(new THREE.CapsuleGeometry(0.26, 0.28, 6, 16), PALETTE.player, this.gradient);
    body.position.y = 0.42;
    g.add(body);
    const eye = new THREE.SphereGeometry(0.055, 12, 12);
    const shine = new THREE.SphereGeometry(0.02, 8, 8);
    for (const x of [-0.1, 0.1]) {
      const e = new THREE.Mesh(eye, new THREE.MeshBasicMaterial({ color: PALETTE.ink }));
      e.position.set(x, 0.58, 0.2);
      const s = new THREE.Mesh(shine, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      s.position.set(x + 0.02, 0.61, 0.25);
      g.add(e, s);
    }
    g.userData.body = body;
    return g;
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    const lv = this.level, span = lv ? this.extent * 0.5 + 0.4 : 6, aspect = w / h;
    Object.assign(this.camera, { left: -span * aspect, right: span * aspect, top: span, bottom: -span });
    this.camera.position.set(0, 10, 8.4);
    this.camera.lookAt(0, 0, 0.3);
    this.camera.updateProjectionMatrix();
  }

  tween(dur, update, done) {
    this.tweens.push({ start: performance.now(), dur, update, done });
  }

  /** Animate the move from level prev to level next made with action a. */
  move(prev, next, a) {
    const dir = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)][a];
    this.player.rotation.y = Math.atan2(dir.x, dir.z);
    const from = this.at(prev.player), to = this.at(next.player);
    const body = this.player.userData.body;
    this.tween(STEP_MS, (k) => {
      this.player.position.lerpVectors(from, to, easeOut(k));
      body.position.y = 0.42 + Math.sin(k * Math.PI) * 0.12;
    });
    if (next.boxes === prev.boxes) return;
    const was = next.player, now = was + [-prev.w, 1, prev.w, -1][a];
    const crate = this.crates.get(was);
    this.crates.delete(was);
    this.crates.set(now, crate);
    const cFrom = this.at(was).setY(0.37), cTo = this.at(now).setY(0.37);
    const onTarget = next.targets.has(now);
    this.tween(STEP_MS, (k) => {
      crate.position.lerpVectors(cFrom, cTo, easeOut(k));
      const squash = 1 - 0.25 * Math.sin(k * Math.PI);
      crate.scale.set(dir.x ? squash : 1 / Math.sqrt(squash), 1 / Math.sqrt(squash), dir.z ? squash : 1 / Math.sqrt(squash));
    }, () => {
      crate.scale.set(1, 1, 1);
      crate.userData.body.material.color.setHex(onTarget ? PALETTE.crateDone : PALETTE.crate);
      if (onTarget) this.pop(crate);
    });
    this.impact(this.at(was).add(dir.clone().multiplyScalar(-0.1)), dir);
  }

  /** Comic burst with a sound word, speed lines behind the crate, and a short screen shake. */
  impact(pos, dir) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.textures[Math.floor(Math.random() * this.textures.length)], transparent: true, depthTest: false }));
    sprite.position.copy(pos).setY(1.25);
    sprite.renderOrder = 10;
    this.root.add(sprite);
    const spin = (Math.random() - 0.5) * 0.5;
    this.tween(480, (k) => {
      const s = (k < 0.35 ? easeBack(k / 0.35) : 1) * 1.7;
      sprite.scale.set(s, s, 1);
      sprite.material.rotation = spin;
      sprite.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    }, () => this.root.remove(sprite));
    const line = new THREE.PlaneGeometry(0.5, 0.035);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(line, new THREE.MeshBasicMaterial({ color: PALETTE.ink, transparent: true }));
      const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar((i - 1.5) * 0.18);
      m.position.copy(pos).add(side).add(dir.clone().multiplyScalar(-0.45)).setY(0.25 + (i % 2) * 0.25);
      m.rotation.set(-Math.PI / 2, 0, Math.atan2(-dir.z, dir.x));
      this.root.add(m);
      this.tween(260, (k) => {
        m.material.opacity = 1 - k;
        m.position.addScaledVector(dir, -0.012);
      }, () => this.root.remove(m));
    }
    this.shake = 1;
  }

  pop(crate) {
    this.tween(260, (k) => crate.scale.setScalar(1 + 0.25 * Math.sin(k * Math.PI)));
  }

  /** Big burst over the board when the level is solved. */
  celebrate(word = "CLEAR!") {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: burstTexture(word), transparent: true, depthTest: false }));
    sprite.position.set(0, 2, 0.4);
    sprite.renderOrder = 11;
    this.root.add(sprite);
    this.tween(700, (k) => {
      const s = easeBack(Math.min(1, k * 1.6)) * 4.2;
      sprite.scale.set(s, s, 1);
    });
  }

  frame(now) {
    for (const t of [...this.tweens]) {
      const k = Math.min(1, (now - t.start) / t.dur);
      t.update(k);
      if (k === 1) {
        this.tweens.splice(this.tweens.indexOf(t), 1);
        t.done?.();
      }
    }
    if (this.root) {
      this.root.position.x = (Math.random() - 0.5) * 0.08 * this.shake;
      this.root.position.z = (Math.random() - 0.5) * 0.08 * this.shake;
      this.shake *= 0.82;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
