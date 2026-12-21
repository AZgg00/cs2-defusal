// 视觉特效（高性能版：实例化弹孔/血迹 + 零分配粒子池 + 固定光源防着色器重编译）
import * as THREE from 'three';
import { softParticle, smokeParticle, flashStar, bulletHole, bloodSplat } from './textures.js';

const _dummy = new THREE.Object3D();
const _look = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _n = new THREE.Vector3();

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.parts = [];
    this.freeNormal = [];
    this.freeAdd = [];
    this.tracers = [];
    this.freeTracers = [];
    this.lights = [];
    this.tex = { soft: softParticle(), smoke: smokeParticle(), star: flashStar(), hole: bulletHole(), blood: bloodSplat() };

    // 实例化弹孔与血迹（2 次 Draw Call 替代原来的 220+ 次）
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    this.holeMat = new THREE.MeshBasicMaterial({ map: this.tex.hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.bloodMat = new THREE.MeshBasicMaterial({ map: this.tex.blood, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.MAX_HOLES = 180;
    this.MAX_BLOODS = 220;
    this.holes = new THREE.InstancedMesh(this.decalGeo, this.holeMat, this.MAX_HOLES);
    this.holes.count = 0; this.holes.frustumCulled = false; this.holes.renderOrder = 1;
    this.holeIdx = 0;
    scene.add(this.holes);

    this.bloods = new THREE.InstancedMesh(this.decalGeo, this.bloodMat, this.MAX_BLOODS);
    this.bloods.count = 0; this.bloods.frustumCulled = false; this.bloods.renderOrder = 1;
    this.bloodIdx = 0;
    scene.add(this.bloods);

    this.tracerGeo = new THREE.BoxGeometry(0.5, 0.5, 1);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });

    // 预分配粒子池与弹道拖尾池，避免战斗中创建/销毁材质或几何体触发 GC 与着色器卡顿
    for (let i = 0; i < 90; i++) this.freeNormal.push(this._makePoolSprite(false));
    for (let i = 0; i < 60; i++) this.freeAdd.push(this._makePoolSprite(true));
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(this.tracerGeo, this.tracerMat);
      m.visible = false;
      scene.add(m);
      this.freeTracers.push(m);
    }

    // 固定 1 盏共享动态点光源常驻场景（火光优先、空闲供燃烧区域复用），NUM_POINT_LIGHTS 减半且零着色器重编译
    const dynL = new THREE.PointLight(0xffb060, 0, 480, 2);
    dynL.userData.t = 0;
    dynL.userData.frameActive = false;
    scene.add(dynL);
    this.lights.push(dynL);
    this.fireLight = dynL;
  }

  warmupForCompile() {
    if (this.freeNormal[0]?.s) { this.freeNormal[0].s.position.set(0, -9000, 0); this.freeNormal[0].s.visible = true; }
    if (this.freeAdd[0]?.s) { this.freeAdd[0].s.position.set(0, -9000, 0); this.freeAdd[0].s.visible = true; }
    if (this.freeTracers[0]) { this.freeTracers[0].position.set(0, -9000, 0); this.freeTracers[0].visible = true; }
    this.holes.count = 1;
    this.bloods.count = 1;
  }

  endWarmup() {
    if (this.freeNormal[0]?.s) this.freeNormal[0].s.visible = false;
    if (this.freeAdd[0]?.s) this.freeAdd[0].s.visible = false;
    if (this.freeTracers[0]) this.freeTracers[0].visible = false;
    this.holes.count = 0;
    this.bloods.count = 0;
  }

  // 兼容旧测试读取 decals.length
  get decals() { return { length: this.holes.count + this.bloods.count }; }

  _makePoolSprite(additive) {
    const mat = new THREE.SpriteMaterial({
      map: this.tex.soft, color: 0xffffff, transparent: true, opacity: 1,
      depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const s = new THREE.Sprite(mat);
    s.visible = false;
    s.matrixAutoUpdate = false;
    this.scene.add(s);
    return { s, additive, vel: new THREE.Vector3(), life: 1, t: 0, size0: 1, size1: 1, op0: 1, grav: 0, drag: 1 };
  }

  sprite(opts) {
    const additive = !!opts.additive;
    const pool = additive ? this.freeAdd : this.freeNormal;
    let p = pool.pop();
    if (!p) {
      // 池满时回收最早的同类粒子
      const idx = this.parts.findIndex(x => x.additive === additive);
      if (idx >= 0) p = this.parts.splice(idx, 1)[0];
      else return null;
    }
    const mat = p.s.material;
    const tex = opts.tex || this.tex.soft;
    if (mat.map !== tex) mat.map = tex;
    mat.color.setHex(opts.color ?? 0xffffff);
    mat.opacity = opts.opacity ?? 1;
    mat.rotation = Math.random() * 6.28;
    p.s.position.copy(opts.pos);
    p.s.scale.setScalar(opts.size);
    p.s.updateMatrix();
    p.s.renderOrder = opts.order || 2;
    p.s.visible = true;
    if (opts.vel) p.vel.copy(opts.vel); else p.vel.set(0, 0, 0);
    p.life = opts.life; p.t = 0;
    p.size0 = opts.size; p.size1 = opts.size1 ?? opts.size;
    p.op0 = opts.opacity ?? 1; p.grav = opts.grav || 0; p.drag = opts.drag ?? 1;
    this.parts.push(p);
    return p;
  }

  flashLight(pos, intensity = 30000, dur = 0.05) {
    const l = this.lights[0];
    l.color.setHex(0xffb060);
    l.position.copy(pos); l.intensity = intensity; l.userData.t = dur; l.userData.i = intensity; l.userData.d = dur;
  }

  tracer(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz); if (len < 50) return;
    let m = this.freeTracers.pop();
    if (!m) { m = new THREE.Mesh(this.tracerGeo, this.tracerMat); this.scene.add(m); }
    m.visible = true;
    m.position.copy(from); m.lookAt(to);
    const seg = Math.min(140, len * 0.4);
    m.scale.set(1, 1, seg);
    this.tracers.push({ m, from: from.clone(), dir: new THREE.Vector3(dx / len, dy / len, dz / len), len, t: 0, seg, speed: 9000 });
  }

  addDecal(pos, n, isBlood, size) {
    _dummy.position.copy(pos).addScaledVector(n, 0.16);
    _look.copy(pos).add(n);
    _dummy.lookAt(_look);
    _dummy.rotateZ(Math.random() * 6.28);
    _dummy.scale.setScalar(size);
    _dummy.updateMatrix();
    if (isBlood) {
      this.bloods.setMatrixAt(this.bloodIdx, _dummy.matrix);
      this.bloodIdx = (this.bloodIdx + 1) % this.MAX_BLOODS;
      if (this.bloods.count < this.MAX_BLOODS) this.bloods.count++;
      this.bloods.instanceMatrix.needsUpdate = true;
    } else {
      this.holes.setMatrixAt(this.holeIdx, _dummy.matrix);
      this.holeIdx = (this.holeIdx + 1) % this.MAX_HOLES;
      if (this.holes.count < this.MAX_HOLES) this.holes.count++;
      this.holes.instanceMatrix.needsUpdate = true;
    }
  }

  impact(pos, hit, mat, exit = false) {
    _n.set(hit.nx, hit.ny, hit.nz);
    if (!hit.box?.noDecal) this.addDecal(pos, _n, false, mat === 'wood' ? 4 : 3.2);
    const col = mat === 'wood' ? 0x8a6a45 : mat === 'sand' ? 0xc2a676 : mat === 'metal' ? 0x999999 : 0xb9a07a;
    const cnt = exit ? 2 : 4;
    for (let i = 0; i < cnt; i++) {
      _dir.copy(_n).multiplyScalar(40 + Math.random() * 70);
      _dir.x += (Math.random() - 0.5) * 60; _dir.y += Math.random() * 50; _dir.z += (Math.random() - 0.5) * 60;
      _look.copy(pos).addScaledVector(_n, 2);
      this.sprite({ pos: _look, vel: _dir, size: 6 + Math.random() * 6, size1: 22 + Math.random() * 16, life: 0.5 + Math.random() * 0.4, color: col, opacity: 0.52, drag: 2.5, tex: this.tex.smoke });
    }
    if (mat === 'metal' || mat === 'stone') {
      for (let i = 0; i < 2; i++) {
        _dir.copy(_n).multiplyScalar(150);
        _dir.x += (Math.random() - 0.5) * 200; _dir.y += Math.random() * 150; _dir.z += (Math.random() - 0.5) * 200;
        this.sprite({ pos, vel: _dir, size: 1.6, size1: 0.4, life: 0.22, color: 0xffd080, additive: true, grav: 600 });
      }
    }
  }

  blood(pos, dir, head, noSpray = false) {
    const cnt = noSpray ? 0 : head ? 9 : 5;
    for (let i = 0; i < cnt; i++) {
      _dir.copy(dir).multiplyScalar(60 + Math.random() * 90);
      _dir.x += (Math.random() - 0.5) * 70; _dir.y += Math.random() * 50; _dir.z += (Math.random() - 0.5) * 70;
      this.sprite({ pos, vel: _dir, size: 4 + Math.random() * 4, size1: 14 + Math.random() * (head ? 20 : 10), life: 0.4 + Math.random() * 0.3, color: 0x7a0808, opacity: 0.9, drag: 3, grav: 260, tex: this.tex.smoke });
    }
    this.bloodHits = (this.bloodHits || 0) + 1;
    (this.pendingBlood || (this.pendingBlood = [])).push({ pos: pos.clone(), dir: dir.clone(), head });
    if (this.pendingBlood.length > 8) this.pendingBlood.shift();
  }

  // 阵亡身体下方的血泊
  bloodPool(pos, world) {
    (this.pendingPools || (this.pendingPools = [])).push({ pos: pos.clone(), t: 0.35 });
  }

  // 每帧把本帧命中处理成血迹贴花：身后墙面喷溅 + 脚下地面滴落
  bloodWall(world, dt = 0.016) {
    if (this.pendingPools?.length) {
      for (let i = this.pendingPools.length - 1; i >= 0; i--) {
        const pl = this.pendingPools[i]; pl.t -= dt;
        if (pl.t > 0) continue;
        this.pendingPools.splice(i, 1);
        const g = world.raycast(pl.pos.x, pl.pos.y + 30, pl.pos.z, 0, -1, 0, 120);
        if (g && !g.box.noDecal) {
          _look.set(pl.pos.x, pl.pos.y + 30 - g.t, pl.pos.z); _n.set(0, 1, 0);
          this.addDecal(_look, _n, true, 46 + Math.random() * 18);
        }
      }
    }
    const list = this.pendingBlood;
    if (!list || !list.length) return;
    for (const { pos, dir, head } of list) {
      // 身后墙面：沿子弹方向稍向下
      _dir.set(dir.x, dir.y - 0.15, dir.z).normalize();
      const h = world.raycast(pos.x, pos.y, pos.z, _dir.x, _dir.y, _dir.z, 220);
      if (h && !h.box.noDecal) {
        _look.copy(pos).addScaledVector(_dir, h.t);
        _n.set(h.nx, h.ny, h.nz);
        const fall = 1 - h.t / 220;
        this.addDecal(_look, _n, true, (head ? 30 : 22) + Math.random() * 16 * fall + 8 * fall);
      }
      // 地面滴落：命中点稍往前的地面
      const fx = pos.x + dir.x * (20 + Math.random() * 40), fz = pos.z + dir.z * (20 + Math.random() * 40);
      const g = world.raycast(fx, pos.y, fz, 0, -1, 0, 160);
      if (g && !g.box.noDecal) {
        _look.set(fx, pos.y - g.t, fz); _n.set(0, 1, 0);
        this.addDecal(_look, _n, true, (head ? 18 : 12) + Math.random() * 10);
      }
    }
    list.length = 0;
  }

  muzzle(pos, silenced) {
    if (silenced) return;
    this.sprite({ pos, size: 14 + Math.random() * 6, size1: 8, life: 0.05, color: 0xffd090, additive: true, tex: this.tex.star, order: 5 });
    this.flashLight(pos, 18000, 0.05);
  }

  explosion(pos) {
    _look.copy(pos); _look.y += 30;
    this.flashLight(_look, 3e6, 0.25);
    _look.y = pos.y + 20;
    this.sprite({ pos: _look, size: 60, size1: 260, life: 0.35, color: 0xffc070, additive: true, tex: this.tex.star, order: 6 });
    _look.y = pos.y + 10;
    for (let i = 0; i < 18; i++) {
      _dir.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(200 + Math.random() * 300);
      this.sprite({ pos: _look, vel: _dir, size: 30, size1: 120 + Math.random() * 80, life: 1.1 + Math.random() * 1.0, color: i < 6 ? 0xff9944 : 0x4a4038, opacity: i < 6 ? 0.9 : 0.6, additive: i < 6, drag: 2.2, tex: this.tex.smoke });
    }
    for (let i = 0; i < 12; i++) {
      _dir.set(Math.random() - 0.5, Math.random(), Math.random() - 0.5).normalize().multiplyScalar(500 + Math.random() * 500);
      this.sprite({ pos, vel: _dir, size: 3, size1: 1, life: 0.55, color: 0xffcc66, additive: true, grav: 800 });
    }
  }

  bombExplosion(pos) {
    _look.copy(pos); _look.y += 80;
    this.flashLight(_look, 2e7, 0.8);
    _look.y = pos.y + 20;
    for (let i = 0; i < 36; i++) {
      _dir.set(Math.random() - 0.5, Math.random() * 1.2, Math.random() - 0.5).normalize().multiplyScalar(400 + Math.random() * 900);
      this.sprite({ pos: _look, vel: _dir, size: 80, size1: 500 + Math.random() * 300, life: 1.8 + Math.random() * 1.6, color: i < 15 ? 0xff8833 : 0x3a322a, opacity: 0.85, additive: i < 15, drag: 1.6, tex: this.tex.smoke });
    }
  }

  flashPop(pos) {
    this.flashLight(pos, 8e6, 0.12);
    this.sprite({ pos, size: 40, size1: 200, life: 0.18, color: 0xffffff, additive: true, tex: this.tex.star, order: 6 });
  }

  update(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) {
        p.s.visible = false;
        (p.additive ? this.freeAdd : this.freeNormal).push(p);
        const last = this.parts.pop();
        if (i < this.parts.length) this.parts[i] = last;
        continue;
      }
      p.vel.y -= p.grav * dt;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.setScalar(p.size0 + (p.size1 - p.size0) * Math.sqrt(k));
      p.s.updateMatrix();
      p.s.material.opacity = p.op0 * (1 - k * k);
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t += dt;
      const head = t.t * t.speed;
      if (head - t.seg > t.len) {
        t.m.visible = false;
        this.freeTracers.push(t.m);
        const last = this.tracers.pop();
        if (i < this.tracers.length) this.tracers[i] = last;
        continue;
      }
      const h = Math.min(head, t.len), tail = Math.max(0, head - t.seg);
      const mid = (h + tail) / 2;
      t.m.position.copy(t.from).addScaledVector(t.dir, mid);
      t.m.scale.z = Math.max(1, h - tail);
    }
    for (const l of this.lights) {
      if (l.userData.t > 0) {
        l.userData.t -= dt;
        l.intensity = l.userData.i * Math.max(0, l.userData.t / l.userData.d);
        if (l.userData.t <= 0) {
          l.userData.t = 0;
          if (!l.userData.frameActive) l.intensity = 0;
        }
      } else if (!l.userData.frameActive && l.intensity > 0) {
        l.intensity = 0;
      }
      l.userData.frameActive = false;
    }
  }

  clearRound() {
    this.holes.count = 0; this.holeIdx = 0; this.holes.instanceMatrix.needsUpdate = true;
    this.bloods.count = 0; this.bloodIdx = 0; this.bloods.instanceMatrix.needsUpdate = true;
    if (this.pendingBlood) this.pendingBlood.length = 0;
    if (this.pendingPools) this.pendingPools.length = 0;
    this.fireLight.userData.t = 0;
    this.fireLight.userData.frameActive = false;
    this.fireLight.intensity = 0;
  }
}

// ---------------- 烟雾弹（零分配射线遮挡 + 低重绘高覆盖体积粒子，防止近距烟雾掉帧）----------------
// 性能关键：每个烟团都是全屏级半透明大精灵，镜头进入烟中时 12~16 层全屏混合 × Retina 600 万像素会压垮 GPU 填充率。
// 解决：贴近镜头的烟团按距离淡出并隐藏，镜头在烟内时改用一层 CSS 灰幕（几乎零开销），外观与 CS2 进烟一致。
const _smokeCam = new THREE.Vector3(0, -1e6, 0);
export function setSmokeCamera(v) { _smokeCam.copy(v); }
export class SmokeCloud {
  constructor(scene, tex, pos, world) {
    this.scene = scene; this.pos = pos.clone(); this.t = 0; this.life = 18; this.radius = 0; this.maxR = 150;
    this.group = new THREE.Group(); scene.add(this.group);
    this.puffs = [];
    const N = 12;
    for (let i = 0; i < N; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color().setHSL(0.08, 0.05, 0.62 + Math.random() * 0.12), transparent: true, opacity: 0, depthWrite: false, rotation: Math.random() * 6.28 });
      const s = new THREE.Sprite(mat);
      const u = Math.random(), v = Math.random(), th = u * Math.PI * 2, ph = Math.acos(2 * v - 1);
      const r = Math.cbrt(Math.random());
      const off = new THREE.Vector3(Math.sin(ph) * Math.cos(th) * r, Math.abs(Math.cos(ph)) * r * 0.7 + 0.15, Math.sin(ph) * Math.sin(th) * r);
      const len = off.length() || 1;
      const h = world.raycast(pos.x, pos.y + 20, pos.z, off.x / len, off.y / len, off.z / len, this.maxR * len + 10);
      const lim = h ? Math.max(0, h.t - 40) / this.maxR : len;
      off.setLength(Math.min(len, lim));
      s.userData.off = off; s.userData.size = 172 + Math.random() * 86; s.userData.spin = (Math.random() - 0.5) * 0.18;
      this.group.add(s); this.puffs.push(s);
    }
  }
  update(dt) {
    this.t += dt;
    const grow = Math.min(1, this.t / 1.4);
    const e = 1 - Math.pow(1 - grow, 3);
    const fade = this.t > this.life - 2.5 ? Math.max(0, (this.life - this.t) / 2.5) : 1;
    this.radius = this.maxR * e * (fade > 0.25 ? 1 : fade * 4);
    const op = 0.93 * fade * Math.min(1, this.t * 3);
    const sc = 0.4 + 0.6 * e;
    // 镜头处于烟体内部的深度（0~1），供全屏灰幕使用；越深入，烟团精灵越淡（灰幕接管视觉），彻底消除多层全屏透明混合
    this.camInside = 0;
    if (this.radius > 40) {
      const cy = this.pos.y + this.radius * 0.45;
      const dd = Math.hypot(_smokeCam.x - this.pos.x, (_smokeCam.y - cy) * 1.3, _smokeCam.z - this.pos.z);
      const R = this.radius * 1.05;
      if (dd < R) this.camInside = Math.min(1, (1 - dd / R) * 2.2) * fade;
    }
    const inK = Math.max(0, 1 - this.camInside * 1.15);
    for (const s of this.puffs) {
      s.position.copy(this.pos).addScaledVector(s.userData.off, this.maxR * e);
      s.position.y += 10;
      const size = s.userData.size * sc;
      s.scale.setScalar(size);
      // 镜头越靠近该烟团越透明：贴脸的大精灵会铺满整个屏幕，是掉帧主因
      const d = s.position.distanceTo(_smokeCam), r = size * 0.5;
      let near = 1;
      if (d < r * 1.4) near = Math.max(0, Math.min(1, (d - r * 0.45) / (r * 0.95)));
      const o = op * near * inK;
      s.visible = o > 0.01;
      s.material.opacity = o;
      s.material.rotation += s.userData.spin * dt;
    }
    return this.t < this.life;
  }
  // 纯标量几何计算，0 对象分配
  blocks(a, b) {
    if (this.radius < 40) return false;
    const r = this.radius * 0.9;
    const cx = this.pos.x, cy = this.pos.y + this.radius * 0.45, cz = this.pos.z;
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const len2 = abx * abx + aby * aby + abz * abz;
    if (len2 < 1e-6) return false;
    let t = ((cx - a.x) * abx + (cy - a.y) * aby + (cz - a.z) * abz) / len2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const dx = a.x + abx * t - cx, dy = a.y + aby * t - cy, dz = a.z + abz * t - cz;
    return dx * dx + dy * dy + dz * dz < r * r;
  }
  contains(p) {
    if (this.radius <= 40) return false;
    const dx = p.x - this.pos.x, dy = p.y - (this.pos.y + this.radius * 0.45), dz = p.z - this.pos.z;
    const r = this.radius * 0.85;
    return dx * dx + dy * dy + dz * dz < r * r;
  }
  dispose() { this.scene.remove(this.group); this.puffs.forEach(s => s.material.dispose()); }
}

// ---------------- 燃烧区域（复用常驻光源，避免新增光源卡顿）----------------
export class FireArea {
  constructor(scene, tex, pos, world, effects = null) {
    this.scene = scene; this.pos = pos.clone(); this.t = 0; this.life = 7; this.radius = 130;
    this.effects = effects;
    this.group = new THREE.Group(); scene.add(this.group);
    this.flames = [];
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * this.radius;
      const px = pos.x + Math.cos(a) * r, pz = pos.z + Math.sin(a) * r;
      const h = world.raycast(px, pos.y + 40, pz, 0, -1, 0, 120);
      if (!h) continue;
      const py = pos.y + 40 - h.t;
      if (Math.abs(py - pos.y) > 40) continue;
      const mat = new THREE.SpriteMaterial({ map: tex, color: i % 2 ? 0xff8a30 : 0xff5e1a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const s = new THREE.Sprite(mat);
      s.position.set(px, py, pz);
      s.userData.by = py; s.userData.ph = Math.random() * 10;
      this.group.add(s); this.flames.push(s);
    }
  }
  update(dt) {
    this.t += dt;
    const fade = this.t > this.life - 1 ? Math.max(0, this.life - this.t) : Math.min(1, this.t * 4);
    for (const s of this.flames) {
      const ph = s.userData.ph + this.t * 9;
      const h = 22 + Math.sin(ph) * 8 + Math.sin(ph * 2.3) * 5;
      s.position.y = s.userData.by + h * 0.5;
      s.scale.set(30 + Math.sin(ph * 1.3) * 7, h * 1.85, 1);
      s.material.opacity = 0.85 * fade;
    }
    if (this.effects?.fireLight) {
      const fl = this.effects.fireLight;
      if (!(fl.userData.t > 0)) {
        fl.color?.setHex?.(0xff7a30);
        fl.position.set(this.pos.x, this.pos.y + 40, this.pos.z);
        fl.intensity = 1.8e5 * fade * (0.85 + Math.random() * 0.3);
        fl.userData.frameActive = true;
      }
    }
    return this.t < this.life;
  }
  contains(p) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < this.radius && Math.abs(p.y - this.pos.y) < 60; }
  dispose() {
    if (this.snd) { try { this.snd.src.stop(); } catch (e) { /* ignore */ } this.snd = null; }
    this.scene.remove(this.group);
    this.flames.forEach(s => s.material.dispose());
  }
}
