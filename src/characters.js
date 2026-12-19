// ======================================================================
//  第三人称角色模型 + 命中判定盒
//  1) ClassicCharacterModel：完整保留原版经典角色模型（不删除，可在设置中随时切回）
//  2) RealisticCharacterModel：全新写实人体比例解剖模型（曲线躯干、肌肉四肢、脚踝战靴、
//     立体五官头雕与真实眼神、FAST 高切头盔+战术耳机 / 沙漠头巾+裸露小臂、自然持枪侧身姿态）
//  两套模型均按骨骼执行 compactBone 材质合并，保持 400+ FPS 极低 Draw Call
// ======================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MOVE, WEAPONS } from './config.js';
import { buildWorldGun } from './viewmodel.js';
import { fabric, humanFaceTex } from './textures.js';

const matCache = {};
let whiteFab = null;
function teamMats(team) {
  if (matCache[team]) return matCache[team];
  if (!whiteFab) whiteFab = fabric(99, [0.95, 0.95, 0.95], null, 128);
  const F = (seed, base, camo, rough = 0.95) => new THREE.MeshStandardMaterial({ ...fabric(seed, base, camo, 128), roughness: rough, vertexColors: true });
  const gearMat = new THREE.MeshStandardMaterial({ map: whiteFab.map, normalMap: whiteFab.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.8, metalness: 0.05, vertexColors: true });
  const tint = (hex) => ({ mat: gearMat, col: new THREE.Color(hex) });
  const white = new THREE.Color(0xffffff);
  const wrap = (mat) => ({ mat, col: white });
  if (team === 'CT') {
    matCache.CT = {
      top: wrap(F(101, [0.20, 0.25, 0.32], [[0.13, 0.16, 0.21], [0.30, 0.34, 0.38]])),
      pants: wrap(F(102, [0.19, 0.23, 0.29], [[0.12, 0.15, 0.20], [0.28, 0.31, 0.35]])),
      vest: tint(0x1b2028), pouch: tint(0x252a32),
      skin: tint(0xc69a78), boots: tint(0x18161a), gloves: tint(0x1d1f22),
      helmet: tint(0x2a3340), visor: tint(0x090b0e), strap: tint(0x111317), pad: tint(0x15181c),
    };
  } else {
    matCache.T = {
      top: wrap(F(201, [0.42, 0.36, 0.26], [[0.33, 0.27, 0.19], [0.50, 0.44, 0.32]])),
      pants: tint(0x433e34),
      vest: tint(0x4d4531), pouch: tint(0x3d3627),
      skin: tint(0xa77a58), boots: tint(0x2a2018), gloves: tint(0x2e2a24),
      helmet: tint(0x1f1d1a), visor: tint(0x0a0908), strap: tint(0x3a2a18), pad: tint(0x463622),
    };
  }
  return matCache[team];
}

function part(geo, spec, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, spec.mat);
  m.userData.col = spec.col;
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  return m;
}
const rbox = (w, h, d, r, spec, x, y, z, rx = 0, ry = 0, rz = 0) => part(new RoundedBoxGeometry(w, h, d, 1, r), spec, x, y, z, rx, ry, rz);
function limb(r0, len, spec) {
  const g = new THREE.CapsuleGeometry(r0, len, 3, 8);
  g.translate(0, -len / 2, 0);
  return part(g, spec);
}

// 将骨骼 Group 下的直接 Mesh 子节点按材质合并为单个 BufferGeometry
function compactBone(grp) {
  const direct = grp.children.filter(c => c.isMesh);
  if (!direct.length) return;
  const buckets = new Map();
  for (const m of direct) {
    m.updateMatrix();
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(m.matrix);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    const c = m.userData.col || new THREE.Color(0xffffff);
    let b = buckets.get(m.material);
    if (!b) buckets.set(m.material, b = { P: [], N: [], U: [], C: [] });
    for (let i = 0; i < p.count; i++) {
      b.P.push(p.getX(i), p.getY(i), p.getZ(i));
      b.N.push(n.getX(i), n.getY(i), n.getZ(i));
      b.U.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      b.C.push(c.r, c.g, c.b);
    }
    g.dispose();
    if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
    grp.remove(m);
  }
  for (const [mat, b] of buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.C, 3));
    geo.computeBoundingSphere();
    const merged = new THREE.Mesh(geo, mat);
    merged.castShadow = true;
    merged.receiveShadow = true;
    grp.add(merged);
  }
}

// ======================================================================
//  SkinnedMesh 角色合批模板缓存（10 根刚体骨骼 + 同材质合并，每角色 Draw Call 降为 1/5）
//  骨骼编号: 0:hipL, 1:kneeL, 2:hipR, 3:kneeR, 4:torso, 5:neck, 6:armR, 7:foreR, 8:armL, 9:foreL
// ======================================================================
const _IDENTITY_MAT4 = new THREE.Matrix4();
const _CHAR_BOUND_SPHERE = new THREE.Sphere(new THREE.Vector3(0, 36, 0), 86);
const charTemplateCache = new Map();

function buildSkinnedTemplate(key, body, boneObjs, gunMountPos) {
  body.updateMatrixWorld(true);
  const boneInverses = boneObjs.map(b => b.matrixWorld.clone().invert());
  const restPos = boneObjs.map(b => [b.position.x, b.position.y, b.position.z]);
  const buckets = new Map();
  for (let bi = 0; bi < boneObjs.length; bi++) {
    const bone = boneObjs[bi];
    const direct = bone.children.filter(c => c.isMesh);
    for (const m of direct) {
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color;
      let b = buckets.get(m.material);
      if (!b) buckets.set(m.material, b = { P: [], N: [], U: [], C: [], SI: [], SW: [] });
      for (let i = 0; i < p.count; i++) {
        b.P.push(p.getX(i), p.getY(i), p.getZ(i));
        b.N.push(n.getX(i), n.getY(i), n.getZ(i));
        b.U.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
        b.C.push(c ? c.getX(i) : 1, c ? c.getY(i) : 1, c ? c.getZ(i) : 1);
        b.SI.push(bi, 0, 0, 0);
        b.SW.push(1, 0, 0, 0);
      }
      g.dispose();
      if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
      bone.remove(m);
    }
  }
  const meshes = [];
  for (const [mat, b] of buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.C, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.SI, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.SW, 4));
    geo.boundingSphere = _CHAR_BOUND_SPHERE.clone();
    geo.userData.shared = true;
    meshes.push({ geo, mat });
  }
  const tpl = { meshes, boneInverses, restPos, gunMountPos };
  charTemplateCache.set(key, tpl);
  return tpl;
}

function attachSkinnedTemplate(inst, tpl) {
  const b = tpl.restPos.map(([x, y, z]) => {
    const bn = new THREE.Bone();
    bn.position.set(x, y, z);
    return bn;
  });
  const [hipL, kneeL, hipR, kneeR, torso, neck, armR, foreR, armL, foreL] = b;
  hipL.add(kneeL);
  hipR.add(kneeR);
  torso.add(neck);
  armR.add(foreR); torso.add(armR);
  armL.add(foreL); torso.add(armL);
  inst.body.add(hipL, hipR, torso);
  inst.skeleton = new THREE.Skeleton(b, tpl.boneInverses);
  for (const { geo, mat } of tpl.meshes) {
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.renderOrder = 1;
    sm.boundingSphere = _CHAR_BOUND_SPHERE.clone();
    sm.bindMode = THREE.AttachedBindMode;
    sm.bind(inst.skeleton, _IDENTITY_MAT4);
    inst.body.add(sm);
  }
  inst.legs = [{ hip: hipL, knee: kneeL }, { hip: hipR, knee: kneeR }];
  inst.torso = torso;
  inst.neck = neck;
  inst.armR = armR; inst.foreR = foreR;
  inst.armL = armL; inst.foreL = foreL;
  inst.gunMount = new THREE.Group();
  inst.gunMount.position.set(tpl.gunMountPos[0], tpl.gunMountPos[1], tpl.gunMountPos[2]);
  inst.torso.add(inst.gunMount);
}

// ======================================================================
//  1. 原版经典角色模型（完整保留，绝不删除）
// ======================================================================
function getClassicTemplate(team) {
  const key = `${team}|classic`;
  if (charTemplateCache.has(key)) return charTemplateCache.get(key);
  const M = teamMats(team);
  const body = new THREE.Group();
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 4.2, 36, 0);
    hip.add(limb(3.7, 15.5, M.pants));
    if (team === 'CT') hip.add(rbox(3, 6, 5, 1, M.pouch, side * 3.6, -6, 0));
    else if (side > 0) hip.add(rbox(2.5, 7, 5, 1, M.pouch, 3.7, -7, 0.5));
    const knee = new THREE.Group(); knee.position.set(0, -16.5, 0); hip.add(knee);
    knee.add(limb(3.1, 14, M.pants));
    knee.add(rbox(6.4, 4.6, 3, 1.2, M.pad, 0, 0.3, 2.6));
    knee.add(rbox(5.4, 5, 10.5, 1.6, M.boots, 0, -16.6, 1.6));
    knee.add(part(new THREE.CylinderGeometry(3.2, 3.0, 4, 8), M.boots, 0, -13.5, 0));
    compactBone(hip); compactBone(knee);
    body.add(hip);
    legs.push(hip, knee);
  }
  const torso = new THREE.Group(); torso.position.set(0, 36, 0); body.add(torso);
  torso.add(rbox(14, 8, 8.4, 2.5, M.pants, 0, 2.5, 0));
  torso.add(rbox(14.6, 3, 9, 1.2, M.strap, 0, 6, 0));
  torso.add(rbox(15, 17, 9, 3.5, M.top, 0, 15, 0));
  torso.add(rbox(15.8, 13, 11, 2.2, M.vest, 0, 16, 0.2));
  if (team === 'CT') {
    for (let i = -1; i <= 1; i++) torso.add(rbox(4.2, 5.6, 2.4, 0.8, M.pouch, i * 4.8, 12.6, 6.4));
    torso.add(rbox(10, 4, 2, 0.8, M.pouch, 0, 18.5, 6.0));
    torso.add(rbox(3.2, 4, 2, 0.6, M.pouch, -5.5, 19, 6.1));
    torso.add(rbox(12, 10, 3, 1.5, M.pouch, 0, 15, -6.4));
  } else {
    for (let i = -1; i <= 1; i += 2) torso.add(rbox(4, 6, 2.6, 0.9, M.pouch, i * 3.2, 13, 6.3));
    const band = part(new THREE.TorusGeometry(9.5, 0.9, 5, 14, Math.PI * 1.15), M.strap, 0, 16, 0);
    band.rotation.set(0.2, Math.PI / 2, -0.95); torso.add(band);
    torso.add(rbox(10, 9, 4, 2, M.pouch, 0, 13, -6.4));
  }
  for (const s of [-1, 1]) torso.add(part(new THREE.SphereGeometry(3.4, 10, 8), M.top, s * 8, 21.5, 0));
  compactBone(torso);

  const neck = new THREE.Group(); neck.position.set(0, 23, 0); torso.add(neck);
  neck.add(part(new THREE.CylinderGeometry(2.4, 2.8, 4, 8), team === 'T' ? M.helmet : M.skin, 0, 1, 0));
  const headGeo = new THREE.SphereGeometry(1, 14, 12); headGeo.scale(4.2, 5.2, 4.6);
  neck.add(part(headGeo, team === 'T' ? M.helmet : M.skin, 0, 7.4, 0.3));
  const face = (geo, spec, x, y, z) => neck.add(part(geo, spec, x, y, z));
  if (team === 'T') {
    const eyeBand = new THREE.SphereGeometry(1, 12, 6, -0.9, 1.8, 1.25, 0.35); eyeBand.scale(4.35, 5.3, 4.75);
    neck.add(part(eyeBand, M.skin, 0, 7.4, 0.3));
    face(new THREE.SphereGeometry(0.55, 6, 5), M.visor, -1.6, 8.6, 4.6);
    face(new THREE.SphereGeometry(0.55, 6, 5), M.visor, 1.6, 8.6, 4.6);
    face(new THREE.SphereGeometry(1.6, 6, 5), M.helmet, 0, 9, -4.4);
  } else {
    const hg = new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55); hg.scale(5.0, 5.4, 5.4);
    face(hg, M.helmet, 0, 8.6, 0);
    face(new THREE.CylinderGeometry(5.1, 5.3, 1.2, 14, 1, true), M.helmet, 0, 7.7, 0.1);
    face(new RoundedBoxGeometry(7.6, 2.6, 1.6, 1, 0.6), M.visor, 0, 7.6, 4.6);
    face(new RoundedBoxGeometry(8.4, 1, 1, 1, 0.3), M.strap, 0, 7.6, 4.0);
    for (const s of [-1, 1]) face(new THREE.CylinderGeometry(1.9, 1.9, 1.6, 10).rotateZ(Math.PI / 2), M.pad, s * 4.6, 6.6, 0);
    face(new RoundedBoxGeometry(2.4, 1.6, 2.8, 1, 0.4), M.pad, 0, 12.8, -3);
    face(new THREE.BoxGeometry(1, 0.8, 1.8), M.skin, 0, 6.2, 4.6);
  }
  compactBone(neck);

  const arm = (side) => {
    const sh = new THREE.Group(); sh.position.set(side * 8.4, 20.5, 0); torso.add(sh);
    sh.add(limb(2.7, 9.5, M.top));
    const fore = new THREE.Group(); fore.position.set(0, -10, 0); sh.add(fore);
    fore.add(limb(2.35, 9, M.top));
    fore.add(part(new THREE.CylinderGeometry(2.6, 2.6, 2.4, 8), M.gloves, 0, -9, 0));
    fore.add(rbox(3.6, 4.2, 3.2, 1.2, M.gloves, 0, -12, 0.3));
    compactBone(sh); compactBone(fore);
    return [sh, fore];
  };
  const [armR, foreR] = arm(1);
  const [armL, foreL] = arm(-1);
  return buildSkinnedTemplate(key, body, [legs[0], legs[1], legs[2], legs[3], torso, neck, armR, foreR, armL, foreL], [3, 13, 8]);
}

export class ClassicCharacterModel {
  constructor(team) {
    this.team = team;
    this.style = 'classic';
    this.root = new THREE.Group();
    this.body = new THREE.Group(); this.root.add(this.body);
    attachSkinnedTemplate(this, getClassicTemplate(team));
    this.gunKey = null; this.gun = null;
    this.walkPhase = 0;
    this.deathT = -1;
    this.deathDir = 1;
  }

  setWeapon(id, finish = '') {
    const key = id ? `${id}|${finish}` : null;
    if (this.gunKey === key) return;
    this.gunKey = key;
    if (this.gun) this.gunMount.remove(this.gun);
    this.gun = id ? buildWorldGun(id, finish) : null;
    if (this.gun) this.gunMount.add(this.gun);
  }

  update(dt, s) {
    if (!this.root.visible && s.alive) return;
    if (!s.alive) {
      if (this.deathT >= 1) return;
      this.root.position.copy(s.pos);
      this.root.rotation.y = s.yaw + Math.PI;
      if (this.deathT < 0) this.deathT = 0;
      this.deathT = Math.min(1, this.deathT + dt * 2.2);
      const t = this.deathT, e = 1 - (1 - t) * (1 - t);
      this.body.rotation.x = -e * Math.PI / 2 * this.deathDir;
      this.body.position.y = -e * 3;
      this.body.position.z = e * 6 * this.deathDir;
      this.legs.forEach((l, i) => { l.hip.rotation.x = e * 0.3 * (i ? 1 : -1); l.knee.rotation.x = e * 0.5; });
      this.armR.rotation.x = -e * 2.4; this.armL.rotation.x = -e * 2.0;
      this.neck.rotation.x = e * 0.4;
      return;
    }
    this.root.position.copy(s.pos);
    this.root.rotation.y = s.yaw + Math.PI;
    // 存活时无条件复位整体姿态（修复：回合重生时 deathT 被外部直接置 -1，导致上回合阵亡的躺倒姿态被带入新回合）
    this.resetPose();

    const sp = s.speed;
    const moving = sp > 10 && s.onGround;
    this.walkPhase += dt * (moving ? sp / 22 : 0);
    const swing = moving ? Math.sin(this.walkPhase) * Math.min(1, sp / 200) * 0.7 : 0;
    const duck = s.duck;
    const thighA = duck * 1.15, kneeA = duck * 2.0;
    this.legs.forEach((l, i) => {
      const sgn = i ? 1 : -1;
      l.hip.rotation.x = -thighA + swing * sgn * (1 - duck * 0.6);
      l.knee.rotation.x = kneeA + Math.max(0, -swing * sgn) * 0.8;
      l.hip.position.y = 36 - duck * 18;
    });
    this.torso.position.y = 36 - duck * 18;
    const fl = s.flinch || 0;
    this.torso.rotation.x = duck * 0.18 - fl * 0.22;
    if (!s.onGround) { this.legs.forEach(l => { l.hip.rotation.x -= 0.4; l.knee.rotation.x += 0.7; }); }
    const pitch = s.pitch;
    this.armR.rotation.x = -1.25 - pitch * 0.9; this.armR.rotation.z = 0.15;
    this.foreR.rotation.x = -0.25;
    this.armL.rotation.x = -1.35 - pitch * 0.9; this.armL.rotation.z = -0.55; this.armL.rotation.y = -0.35;
    this.foreL.rotation.x = -0.35;
    this.gunMount.rotation.x = -pitch;
    this.gunMount.position.y = 13 + pitch * 4;
    this.neck.rotation.x = -pitch * 0.7 + fl * 0.28;
    this.gunMount.position.z = s.fireKick > 0 ? 8 - s.fireKick * 2 : 8;
  }

  resetPose() {
    this.deathT = -1;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
  }

  dispose() {
    this.setWeapon(null);
    this.skeleton?.dispose?.();
    this.root.traverse(o => { if (o.isMesh && o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); });
  }
}

// ======================================================================
//  2. 写实人体解剖角色模型（曲线躯干放样 + 肌肉四肢 + 立体五官眼神 + 战术装备 + 自然侧身持枪姿态）
// ======================================================================
const realMatCache = {};
function realisticMats(team) {
  if (realMatCache[team]) return realMatCache[team];
  if (!whiteFab) whiteFab = fabric(99, [0.95, 0.95, 0.95], null, 128);
  const F = (seed, base, camo, rough = 0.92) => new THREE.MeshStandardMaterial({ ...fabric(seed, base, camo, 128), roughness: rough, vertexColors: true });
  const gearMat = new THREE.MeshStandardMaterial({
    map: whiteFab.map, normalMap: whiteFab.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.74, metalness: 0.08, vertexColors: true,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: humanFaceTex(team), roughness: 0.62, metalness: 0.02, vertexColors: true,
  });
  const tint = (hex) => ({ mat: gearMat, col: new THREE.Color(hex) });
  const white = new THREE.Color(0xffffff);
  const wrap = (mat) => ({ mat, col: white });

  if (team === 'CT') {
    realMatCache.CT = {
      face: wrap(faceMat),
      skin: { mat: gearMat, col: new THREE.Color(0xd0a282) },
      top: wrap(F(111, [0.19, 0.24, 0.31], [[0.13, 0.17, 0.23], [0.27, 0.32, 0.38]])),
      pants: wrap(F(112, [0.17, 0.21, 0.27], [[0.11, 0.14, 0.19], [0.24, 0.28, 0.34]])),
      vest: tint(0x232830),
      plate: tint(0x2d333c),
      pouch: tint(0x363d47),
      helmet: tint(0x2b343f),
      rail: tint(0x16191e),
      headset: tint(0x1d2228),
      goggleFrame: tint(0x121418),
      goggleLens: tint(0x3b4d5e),
      boots: tint(0x17181c),
      sole: tint(0x0c0d10),
      gloves: tint(0x1a1d22),
      strap: tint(0x14171c),
      patch: tint(0x4b74b8),
    };
  } else {
    realMatCache.T = {
      face: wrap(faceMat),
      skin: { mat: gearMat, col: new THREE.Color(0xbc8c6a) },
      top: wrap(F(211, [0.46, 0.39, 0.29], [[0.37, 0.30, 0.21], [0.54, 0.47, 0.36]])),
      pants: wrap(F(212, [0.24, 0.23, 0.20], [[0.18, 0.17, 0.15], [0.30, 0.28, 0.24]])),
      vest: tint(0x3b3324),
      plate: tint(0x4a402d),
      pouch: tint(0x574a33),
      bandana: tint(0x7d191e),
      shemagh: tint(0x8c7b5c),
      boots: tint(0x2c2118),
      sole: tint(0x120e0b),
      gloves: tint(0x221e1a),
      strap: tint(0x2e2216),
      hair: tint(0x1c1510),
    };
  }
  return realMatCache[team];
}

// 连续解剖曲面放样器：通过多截面椭圆环与局部肌肉/骨骼起伏函数生成平滑人体网格
// theta=0 朝正前方(+Z)，theta=PI/2 朝右侧(+X)，UV 的 u=0.5 精确对齐正脸中线
function loftGeo(rings, segs = 18, modulate = null, capTop = true, capBot = true) {
  const rows = rings.length;
  const cols = segs + 1;
  const P = [], U = [], idx = [];
  const y0 = rings[0].y, y1 = rings[rows - 1].y, dy = Math.max(1e-4, y1 - y0);

  for (let j = 0; j < rows; j++) {
    const r = rings[j];
    const v = Math.max(0, Math.min(1, (r.y - y0) / dy));
    for (let i = 0; i <= segs; i++) {
      const frac = i / segs;
      const th = (frac - 0.5) * Math.PI * 2; // -PI .. +PI, 0 = +Z 正前
      const st = Math.sin(th), ct = Math.cos(th);
      let rx = r.rx, rz = r.rz, ox = r.ox || 0, oz = r.oz || 0, oy = 0;
      if (modulate) {
        const m = modulate(th, v, r, j);
        if (m) {
          if (m.rx !== undefined) rx = m.rx;
          if (m.rz !== undefined) rz = m.rz;
          if (m.dr) { rx += m.dr; rz += m.dr; }
          if (m.ox) ox += m.ox;
          if (m.oz) oz += m.oz;
          if (m.oy) oy += m.oy;
        }
      }
      P.push(ox + st * rx, r.y + oy, oz + ct * rz);
      U.push(frac, v);
    }
  }
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  if (capBot) {
    const r = rings[0];
    const ci = P.length / 3;
    P.push(r.ox || 0, r.y, r.oz || 0); U.push(0.5, 0);
    for (let i = 0; i < segs; i++) idx.push(ci, i + 1, i);
  }
  if (capTop) {
    const r = rings[rows - 1];
    const base = (rows - 1) * cols;
    const ci = P.length / 3;
    P.push(r.ox || 0, r.y, r.oz || 0); U.push(0.5, 1);
    for (let i = 0; i < segs; i++) idx.push(ci, base + i, base + i + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(idx);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.computeVertexNormals();
  return geo;
}

// 塑形解剖头雕几何体（下巴、下颌角、颧骨、眼窝、眉弓、后脑枕骨一体成型）
const headGeoCache = {};
function buildHumanHeadGeo(key = 'std') {
  if (headGeoCache[key]) return headGeoCache[key];
  const rings = [
    { y: 2.3, rx: 1.55, rz: 1.75, oz: 0.95 },  // 下巴尖
    { y: 3.3, rx: 2.75, rz: 3.15, oz: 0.60 },  // 下颌底缘
    { y: 4.8, rx: 3.55, rz: 4.05, oz: 0.30 },  // 下颌角与嘴部
    { y: 6.4, rx: 3.95, rz: 4.45, oz: 0.15 },  // 颧骨与鼻底
    { y: 7.9, rx: 4.02, rz: 4.62, oz: 0.05 },  // 眼眶中部
    { y: 9.2, rx: 4.08, rz: 4.78, oz: 0.10 },  // 眉弓（前突）
    { y: 10.7, rx: 4.00, rz: 4.72, oz: -0.05 }, // 额头与颅顶过渡
    { y: 12.0, rx: 3.35, rz: 3.95, oz: -0.18 }, // 头顶弧面
    { y: 12.9, rx: 1.90, rz: 2.25, oz: -0.25 }, // 颅顶收口
  ];
  const geo = loftGeo(rings, 22, (th, v) => {
    const front = Math.max(0, Math.cos(th));
    // 眉弓微突、眼窝微凹、颧骨自然饱满、下巴前翘
    const brow = Math.exp(-Math.pow((v - 0.65) * 9, 2)) * Math.pow(front, 3) * 0.36;
    const socket = -Math.exp(-Math.pow((v - 0.53) * 11, 2)) * Math.exp(-Math.pow((Math.abs(th) - 0.42) * 4.2, 2)) * 0.32;
    const cheek = Math.exp(-Math.pow((v - 0.40) * 7, 2)) * Math.exp(-Math.pow((Math.abs(th) - 0.72) * 3.0, 2)) * 0.28;
    const chin = Math.exp(-Math.pow((v - 0.08) * 9, 2)) * Math.pow(front, 4) * 0.35;
    return { dr: brow + socket + cheek + chin };
  });
  geo.userData.shared = true;
  headGeoCache[key] = geo;
  return geo;
}

function getRealisticTemplate(team) {
  const key = `${team}|realistic`;
  if (charTemplateCache.has(key)) return charTemplateCache.get(key);
  const M = realisticMats(team);
  const body = new THREE.Group();
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 4.05, 35.5, 0);
    const thighGeo = loftGeo([
      { y: 1.6, rx: 3.7, rz: 3.9, oz: -0.2 },
      { y: -1.5, rx: 4.15, rz: 4.35, oz: -0.1 },
      { y: -6.5, rx: 3.95, rz: 4.15, oz: 0.22 },
      { y: -11.5, rx: 3.45, rz: 3.60, oz: 0.12 },
      { y: -15.8, rx: 2.95, rz: 3.05, oz: 0.0 },
      { y: -17.0, rx: 2.75, rz: 2.85, oz: 0.0 },
    ], 14, (th, v) => ({ dr: Math.sin(v * 22 + th * 2) * 0.08 }));
    hip.add(part(thighGeo, M.pants));
    if (team === 'CT' && side > 0) {
      hip.add(rbox(2.1, 6.2, 4.2, 0.7, M.vest, side * 3.85, -7.2, 0.2));
      hip.add(rbox(8.5, 1.3, 8.7, 0.4, M.strap, 0, -6.8, 0));
    } else {
      hip.add(rbox(1.8, 6.0, 4.6, 0.7, M.pants, side * 3.65, -7.5, 0.1));
    }
    const knee = new THREE.Group(); knee.position.set(0, -16.5, 0); hip.add(knee);
    const calfGeo = loftGeo([
      { y: 1.0, rx: 2.85, rz: 2.95, oz: 0.05 },
      { y: -1.8, rx: 2.95, rz: 3.05, oz: 0.0 },
      { y: -4.8, rx: 3.08, rz: 3.35, oz: -0.36 },
      { y: -8.8, rx: 2.55, rz: 2.75, oz: -0.18 },
      { y: -12.4, rx: 2.12, rz: 2.28, oz: -0.05 },
      { y: -14.2, rx: 2.05, rz: 2.20, oz: 0.0 },
    ], 14, (th, v) => ({ dr: Math.sin(v * 18 - th) * 0.06 }));
    knee.add(part(calfGeo, M.pants));
    knee.add(rbox(5.2, 4.2, 2.2, 0.9, team === 'CT' ? M.vest : M.plate, 0, -0.2, 2.45, 0.08));
    const bootUpper = loftGeo([
      { y: -18.2, rx: 2.55, rz: 4.9, oz: 1.55 },
      { y: -16.6, rx: 2.50, rz: 4.6, oz: 1.35 },
      { y: -14.8, rx: 2.32, rz: 3.1, oz: 0.35 },
      { y: -12.6, rx: 2.38, rz: 2.55, oz: -0.05 },
    ], 14);
    knee.add(part(bootUpper, M.boots));
    knee.add(rbox(5.2, 1.1, 10.2, 0.45, M.sole, 0, -18.45, 1.55));
    compactBone(hip); compactBone(knee);
    body.add(hip);
    legs.push(hip, knee);
  }
  const torso = new THREE.Group(); torso.position.set(0, 36, 0); body.add(torso);
  const pelvisGeo = loftGeo([
    { y: -2.8, rx: 5.4, rz: 4.1, oz: -0.25 },
    { y: 0.0, rx: 7.1, rz: 4.7, oz: -0.15 },
    { y: 3.4, rx: 7.25, rz: 4.75, oz: 0.0 },
    { y: 5.6, rx: 6.65, rz: 4.45, oz: 0.05 },
  ], 16);
  torso.add(part(pelvisGeo, M.pants));
  torso.add(rbox(13.8, 2.1, 9.3, 0.8, M.strap, 0, 5.2, 0.05));
  torso.add(rbox(2.6, 2.3, 1.2, 0.3, M.pouch, 0, 5.2, 4.6));
  const shirtGeo = loftGeo([
    { y: 5.2, rx: 6.55, rz: 4.35, oz: 0.05 },
    { y: 9.2, rx: 7.05, rz: 4.65, oz: 0.12 },
    { y: 14.0, rx: 8.15, rz: 5.25, oz: 0.25 },
    { y: 18.2, rx: 8.85, rz: 5.35, oz: 0.15 },
    { y: 20.8, rx: 7.80, rz: 4.55, oz: -0.05 },
    { y: 22.4, rx: 4.20, rz: 3.35, oz: -0.15 },
    { y: 23.4, rx: 3.05, rz: 2.85, oz: -0.15 },
  ], 18, (th, v) => {
    const pec = Math.exp(-Math.pow((v - 0.58) * 4.5, 2)) * Math.pow(Math.max(0, Math.cos(th)), 2) * 0.45;
    const spine = -Math.exp(-Math.pow((Math.abs(th) - Math.PI) * 3.5, 2)) * 0.28;
    const fold = Math.sin(v * 20 + th * 3) * 0.07;
    return { dr: pec + spine + fold };
  });
  torso.add(part(shirtGeo, M.top));
  if (team === 'CT') {
    torso.add(rbox(11.4, 11.2, 1.8, 0.7, M.plate, 0, 14.5, 5.2, -0.05));
    torso.add(rbox(8.4, 3.0, 1.7, 0.5, M.plate, 0, 19.6, 4.75, -0.18));
    torso.add(rbox(11.2, 11.6, 1.9, 0.7, M.plate, 0, 14.8, -4.9, 0.05));
    torso.add(rbox(16.6, 4.6, 9.8, 1.2, M.vest, 0, 11.6, 0.1));
    for (const s of [-1, 1]) torso.add(rbox(2.5, 2.0, 8.6, 0.6, M.vest, s * 4.6, 21.6, 0.1));
    for (let i = -1; i <= 1; i++) {
      torso.add(rbox(3.4, 5.2, 1.8, 0.5, M.pouch, i * 3.7, 11.8, 6.35));
      torso.add(rbox(2.8, 1.6, 1.3, 0.3, M.strap, i * 3.7, 14.9, 6.35));
    }
    torso.add(rbox(5.6, 2.4, 0.8, 0.25, M.patch, 0, 17.6, 6.1, -0.05));
    torso.add(rbox(2.4, 4.2, 1.6, 0.4, M.rail, -4.8, 18.4, 5.4));
    torso.add(rbox(9.2, 9.4, 2.8, 1.1, M.pouch, 0, 15.2, -6.3));
  } else {
    torso.add(rbox(12.2, 7.2, 1.7, 0.7, M.vest, 0, 12.2, 5.25));
    torso.add(rbox(16.2, 3.6, 9.6, 1.0, M.vest, 0, 11.4, 0.1));
    for (let i = -1; i <= 1; i++) torso.add(rbox(3.5, 5.6, 2.1, 0.6, M.pouch, i * 3.8, 11.8, 6.3));
    torso.add(rbox(2.1, 13.8, 1.1, 0.35, M.strap, -0.4, 15.8, 5.15, -0.06, 0, 0.56));
    torso.add(rbox(2.1, 13.8, 1.1, 0.35, M.strap, -0.4, 15.8, -4.95, 0.06, 0, -0.56));
    const scarf = part(new THREE.TorusGeometry(3.35, 0.95, 7, 16), M.shemagh, 0, 22.4, 0.05);
    scarf.rotation.x = Math.PI / 2 + 0.10; torso.add(scarf);
    torso.add(rbox(4.2, 3.4, 1.1, 0.5, M.shemagh, 0.2, 20.1, 4.75, -0.15, 0, 0.10));
    torso.add(rbox(9.6, 9.2, 3.6, 1.4, M.plate, 0, 14.4, -6.2));
  }
  compactBone(torso);

  const neck = new THREE.Group(); neck.position.set(0, 22.6, -0.1); torso.add(neck);
  const neckGeo = loftGeo([
    { y: -0.8, rx: 2.95, rz: 2.85, oz: -0.05 },
    { y: 1.4, rx: 2.45, rz: 2.45, oz: 0.05 },
    { y: 3.4, rx: 2.35, rz: 2.40, oz: 0.15 },
  ], 14);
  neck.add(part(neckGeo, M.skin));
  neck.add(part(buildHumanHeadGeo('human'), M.face));
  const noseGeo = loftGeo([
    { y: 6.0, rx: 0.68, rz: 0.85, oz: 4.45 },
    { y: 6.5, rx: 0.56, rz: 1.05, oz: 4.72 },
    { y: 7.7, rx: 0.42, rz: 0.72, oz: 4.55 },
    { y: 8.8, rx: 0.46, rz: 0.55, oz: 4.42 },
  ], 10);
  neck.add(part(noseGeo, M.skin));
  for (const s of [-1, 1]) {
    const ear = new THREE.SphereGeometry(1, 8, 8);
    ear.scale(0.45, 1.25, 0.82);
    neck.add(part(ear, M.skin, s * 4.08, 7.4, -0.15));
  }
  if (team === 'CT') {
    const helmDome = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54);
    helmDome.scale(4.55, 4.75, 5.15);
    neck.add(part(helmDome, M.helmet, 0, 9.1, -0.12, -0.10));
    neck.add(rbox(2.0, 1.8, 1.1, 0.3, M.rail, 0, 10.6, 4.75, -0.15));
    for (const s of [-1, 1]) {
      neck.add(rbox(0.7, 1.1, 4.2, 0.25, M.rail, s * 4.35, 9.6, 0.6, 0.12));
      const cup = new THREE.CylinderGeometry(1.55, 1.55, 1.3, 12); cup.rotateZ(Math.PI / 2);
      neck.add(part(cup, M.headset, s * 4.45, 7.35, -0.15));
      neck.add(rbox(0.32, 4.2, 0.45, 0.1, M.strap, s * 3.7, 5.4, 1.2, 0.32, 0, -s * 0.22));
    }
    neck.add(rbox(2.2, 0.55, 0.7, 0.2, M.strap, 0, 2.55, 1.95));
    neck.add(rbox(7.4, 1.9, 1.4, 0.55, M.goggleFrame, 0, 10.55, 4.45, -0.18));
    neck.add(rbox(6.6, 1.3, 0.6, 0.35, M.goggleLens, 0, 10.55, 4.95, -0.18));
    neck.add(rbox(0.3, 0.3, 3.6, 0.1, M.rail, -3.1, 5.4, 2.1, 0.25, 0.48, 0));
    neck.add(rbox(0.65, 0.55, 0.85, 0.2, M.rail, -1.8, 4.8, 3.9));
  } else {
    const hairCap = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.50);
    hairCap.scale(4.34, 4.58, 5.14);
    neck.add(part(hairCap, M.hair, 0, 9.2, -0.14, -0.10));
    const bandRing = new THREE.CylinderGeometry(4.32, 4.36, 1.5, 20, 1, true);
    bandRing.scale(1.02, 1, 1.18);
    neck.add(part(bandRing, M.bandana, 0, 9.85, 0.04, 0.05));
    neck.add(part(new THREE.SphereGeometry(1.05, 8, 7), M.bandana, 0, 9.3, -5.0));
    neck.add(rbox(0.9, 3.4, 0.45, 0.2, M.bandana, -0.7, 7.6, -5.2, 0.22, 0, 0.24));
    neck.add(rbox(0.9, 3.1, 0.45, 0.2, M.bandana, 0.8, 7.8, -5.15, 0.18, 0, -0.26));
  }
  compactBone(neck);

  const makeArm = (side) => {
    const sh = new THREE.Group(); sh.position.set(side * 7.65, 19.6, 0.15); torso.add(sh);
    const deltoid = new THREE.SphereGeometry(1, 12, 10);
    deltoid.scale(2.85, 3.05, 2.95);
    sh.add(part(deltoid, M.top, 0, -0.2, 0));
    const upperGeo = loftGeo([
      { y: -0.2, rx: 2.75, rz: 2.90 },
      { y: -3.2, rx: 2.68, rz: 2.92, oz: 0.14 },
      { y: -6.4, rx: 2.48, rz: 2.72, oz: 0.12 },
      { y: -9.8, rx: 2.15, rz: 2.28 },
    ], 13, (th, v) => ({ dr: Math.sin(v * 16 + th * 2) * 0.05 }));
    sh.add(part(upperGeo, M.top));
    const fore = new THREE.Group(); fore.position.set(0, -9.6, 0); sh.add(fore);
    if (team === 'T') {
      const cuffGeo = loftGeo([{ y: 0.8, rx: 2.55, rz: 2.65 }, { y: -2.1, rx: 2.62, rz: 2.72 }], 12);
      fore.add(part(cuffGeo, M.top));
      const bareFore = loftGeo([
        { y: -1.8, rx: 2.38, rz: 2.50, oz: 0.08 },
        { y: -4.2, rx: 2.32, rz: 2.45, oz: 0.12 },
        { y: -7.2, rx: 1.82, rz: 1.98 },
        { y: -9.5, rx: 1.56, rz: 1.72 },
      ], 12);
      fore.add(part(bareFore, M.skin));
      fore.add(rbox(3.4, 1.3, 3.7, 0.5, M.strap, 0, -8.8, 0));
    } else {
      const sleeveFore = loftGeo([
        { y: 0.8, rx: 2.42, rz: 2.52 },
        { y: -3.2, rx: 2.48, rz: 2.60, oz: 0.08 },
        { y: -6.8, rx: 2.02, rz: 2.15 },
        { y: -9.5, rx: 1.75, rz: 1.88 },
      ], 12, (th, v) => ({ dr: Math.sin(v * 20 + th * 2) * 0.07 }));
      fore.add(part(sleeveFore, M.top));
      fore.add(rbox(3.5, 3.2, 1.6, 0.6, M.vest, 0, -0.8, -1.8));
      fore.add(rbox(3.7, 1.2, 3.9, 0.5, M.gloves, 0, -9.2, 0));
    }
    fore.add(rbox(2.15, 2.85, 2.95, 0.65, M.gloves, 0, -10.8, 0.25));
    const fingerMat = team === 'T' ? M.skin : M.gloves;
    fore.add(rbox(0.85, 2.1, 0.95, 0.35, fingerMat, -side * 0.85, -10.7, 1.55, -0.45, 0, side * 0.25));
    for (let f = 0; f < 4; f++) {
      fore.add(rbox(0.75, 2.15, 0.72, 0.3, fingerMat, 0, -12.35, 1.22 - f * 0.74, 0.35, 0, side * 0.28));
    }
    compactBone(sh); compactBone(fore);
    return [sh, fore];
  };
  const [armR, foreR] = makeArm(1);
  const [armL, foreL] = makeArm(-1);
  return buildSkinnedTemplate(key, body, [legs[0], legs[1], legs[2], legs[3], torso, neck, armR, foreR, armL, foreL], [3.4, 13.4, 8.2]);
}

export class RealisticCharacterModel {
  constructor(team) {
    this.team = team;
    this.style = 'realistic';
    this.root = new THREE.Group();
    this.body = new THREE.Group(); this.root.add(this.body);
    attachSkinnedTemplate(this, getRealisticTemplate(team));
    this.gunKey = null; this.gun = null;
    this.isKnife = false;
    this.walkPhase = Math.random() * 6.28;
    this.breathT = Math.random() * 6.28;
    this.deathT = -1;
    this.deathDir = 1;
  }

  setWeapon(id, finish = '') {
    const key = id ? `${id}|${finish}` : null;
    if (this.gunKey === key) return;
    this.gunKey = key;
    this.isKnife = !!(id && WEAPONS[id]?.slot === 'knife');
    if (this.gun) this.gunMount.remove(this.gun);
    this.gun = id ? buildWorldGun(id, finish) : null;
    if (this.gun) this.gunMount.add(this.gun);
  }

  update(dt, s) {
    if (!this.root.visible && s.alive) return;
    if (!s.alive) {
      if (this.deathT >= 1) return;
      this.root.position.copy(s.pos);
      this.root.rotation.y = s.yaw + Math.PI;
      if (this.deathT < 0) this.deathT = 0;
      this.deathT = Math.min(1, this.deathT + dt * 2.2);
      const t = this.deathT, e = 1 - (1 - t) * (1 - t);
      this.body.rotation.x = -e * Math.PI / 2 * this.deathDir;
      this.body.position.y = -e * 3.2;
      this.body.position.z = e * 6.5 * this.deathDir;
      this.torso.rotation.set(e * 0.15, -0.18 * (1 - e), 0);
      this.legs.forEach((l, i) => { l.hip.rotation.x = e * 0.35 * (i ? 1 : -1); l.knee.rotation.x = e * 0.58; });
      this.armR.rotation.set(-e * 2.2, 0, 0.35 * e);
      this.armL.rotation.set(-e * 1.9, 0, -0.35 * e);
      this.neck.rotation.set(e * 0.42, 0, 0);
      return;
    }

    this.root.position.copy(s.pos);
    this.root.rotation.y = s.yaw + Math.PI;
    this.resetPose();

    this.breathT += dt * 2.1;
    const breath = Math.sin(this.breathT);
    const sp = s.speed;
    const moving = sp > 10 && s.onGround;
    const runAmt = moving ? Math.min(1, sp / 215) : 0;
    this.walkPhase += dt * (moving ? sp / 21 : 0);
    const ph = this.walkPhase;
    const swing = moving ? Math.sin(ph) * runAmt * 0.72 : 0;
    const bounce = moving ? Math.abs(Math.cos(ph)) * runAmt * 1.15 : 0;
    const duck = s.duck;

    // 真实人类跑步/蹲伏步态：支撑腿微屈缓冲、迈步腿自然提膝、骨盆上下起伏
    const thighA = 0.05 + duck * 1.12, kneeA = 0.10 + duck * 1.95;
    this.legs.forEach((l, i) => {
      const sgn = i ? 1 : -1;
      const stepSin = Math.sin(ph + (i ? 0 : Math.PI));
      const lift = moving ? Math.max(0, -Math.cos(ph + (i ? 0 : Math.PI))) * runAmt * 0.92 : 0;
      l.hip.rotation.x = -thighA + stepSin * runAmt * 0.68 * (1 - duck * 0.55) - lift * 0.25;
      l.hip.rotation.z = sgn * (0.025 + duck * 0.04);
      l.knee.rotation.x = kneeA + lift;
      l.hip.position.y = 35.5 - duck * 17.8 + bounce;
    });

    // 真实战术侧身抵肩姿态（Bladed Stance）：胸廓微侧 14°、头部反向回正贴腮瞄准、呼吸微动
    const bladeYaw = this.isKnife ? -0.34 : -0.24;
    const fl = s.flinch || 0;
    this.torso.position.y = 36 - duck * 17.8 + bounce + breath * 0.12;
    this.torso.rotation.x = 0.07 + duck * 0.22 + runAmt * 0.06 + breath * 0.012 - fl * 0.22;
    this.torso.rotation.y = bladeYaw + swing * 0.11;
    this.torso.rotation.z = swing * 0.035;

    if (!s.onGround) {
      this.legs.forEach((l, i) => { l.hip.rotation.x -= 0.42 + (i ? 0.1 : -0.1); l.knee.rotation.x += 0.78; });
    }

    const pitch = s.pitch;
    if (this.isKnife) {
      // 持刀敏捷格斗姿态：双肘自然下收护肋
      this.armR.rotation.set(-0.55 - pitch * 0.6 + swing * 0.22, 0, -0.18);
      this.foreR.rotation.set(-0.92, 0, -0.32);
      this.armL.rotation.set(-0.48 - pitch * 0.45 - swing * 0.22, 0, 0.24);
      this.foreL.rotation.set(-0.95, 0, 0.35);
      this.gunMount.position.set(3.8, 12.0 + pitch * 3, 9.5);
      this.gunMount.rotation.set(-pitch - 0.12, -bladeYaw * 0.6, 0.15);
    } else {
      // 真实双手抵肩据枪姿态（Euler XYZ 正向运动学精确对齐握把与护木，双肘自然下垂内收）
      this.armR.rotation.set(-0.44 - pitch * 0.65 + breath * 0.015, 0, -0.06);
      this.foreR.rotation.set(-1.02 - pitch * 0.25, 0, -0.46);
      this.armL.rotation.set(-0.82 - pitch * 0.65 + breath * 0.015, 0, 0.38);
      this.foreL.rotation.set(-0.76 - pitch * 0.25, 0, 0.56);
      this.gunMount.position.set(2.5, 13.5 + pitch * 4, s.fireKick > 0 ? 7.8 - s.fireKick * 2 : 7.8);
      this.gunMount.rotation.set(-pitch, -bladeYaw * 0.85, 0);
    }

    // 头部反旋回正盯住正前方准星目标，带贴腮微倾与受击仰头硬直
    this.neck.rotation.set(-pitch * 0.72 - 0.05 + fl * 0.28, -bladeYaw * 0.92, -0.04);
  }

  resetPose() {
    this.deathT = -1;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
  }

  dispose() {
    this.setWeapon(null);
    this.skeleton?.dispose?.();
    this.root.traverse(o => { if (o.isMesh && o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); });
  }
}

// 默认使用写实人体模型，同时支持 style === 'classic' 无损切回保留的原版模型
export class CharacterModel {
  constructor(team, style = 'realistic') {
    return style === 'classic' ? new ClassicCharacterModel(team) : new RealisticCharacterModel(team);
  }
}

// ---------------- 命中判定 ----------------
export function hitboxes(p) {
  const h = p.height;
  const d = p.duck;
  const hipY = 36 - d * 18;
  const chestTop = hipY + 26, chestBot = hipY + 12;
  return {
    headY: h - 7 - d * 0.5, headR: 6.2,
    boxes: [
      { g: 'chest', min: [-9.5, chestBot, -6.5], max: [9.5, chestTop, 6.5] },
      { g: 'stomach', min: [-8.5, hipY, -6], max: [8.5, chestBot, 6] },
      { g: 'leg', min: [-8.5, 0, -6], max: [8.5, hipY, 6] },
      { g: 'arm', min: [-13, chestBot - 2, -4], max: [13, chestTop - 2, 18] },
    ],
  };
}

export function rayPlayer(p, ox, oy, oz, dx, dy, dz, maxT) {
  const cx = p.pos.x, cy = p.pos.y + p.height * 0.5, cz = p.pos.z;
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tc = lx * dx + ly * dy + lz * dz;
  const d2 = lx * lx + ly * ly + lz * lz - tc * tc;
  if (d2 > 2500 || tc < -50) return null;
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  const lox = (ox - p.pos.x) * c - (oz - p.pos.z) * s;
  const loz = -((ox - p.pos.x) * s + (oz - p.pos.z) * c);
  const loy = oy - p.pos.y;
  const ldx = dx * c - dz * s, ldz = -(dx * s + dz * c);
  const h = p.height, d = p.duck;
  const hipY = 36 - d * 18;
  const chestTop = hipY + 26, chestBot = hipY + 12;
  const headY = h - 7 - d * 0.5;
  let best = maxT, group = null;
  {
    const hx = -lox, hy = headY - loy, hz = 1 - loz;
    const t = hx * ldx + hy * dy + hz * ldz;
    const dd = hx * hx + hy * hy + hz * hz - t * t;
    if (dd < 38.44) {
      const th = t - Math.sqrt(38.44 - dd);
      if (th > 0 && th < best) { best = th; group = 'head'; }
    }
  }
  let t;
  t = slabBox(lox, loy, loz, ldx, dy, ldz, -9.5, chestBot, -6.5, 9.5, chestTop, 6.5);
  if (t !== null && t < best) { best = t; group = 'chest'; }
  t = slabBox(lox, loy, loz, ldx, dy, ldz, -8.5, hipY, -6, 8.5, chestBot, 6);
  if (t !== null && t < best) { best = t; group = 'stomach'; }
  t = slabBox(lox, loy, loz, ldx, dy, ldz, -8.5, 0, -6, 8.5, hipY, 6);
  if (t !== null && t < best) { best = t; group = 'leg'; }
  t = slabBox(lox, loy, loz, ldx, dy, ldz, -13, chestBot - 2, -4, 13, chestTop - 2, 18);
  if (t !== null && t < best) { best = t; group = 'arm'; }
  return group ? { t: best, group } : null;
}

function slabBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let t0 = -Infinity, t1 = Infinity;
  if (Math.abs(dx) < 1e-9) { if (ox < x0 || ox > x1) return null; }
  else { let a = (x0 - ox) / dx, b = (x1 - ox) / dx; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return null; }
  if (Math.abs(dy) < 1e-9) { if (oy < y0 || oy > y1) return null; }
  else { let a = (y0 - oy) / dy, b = (y1 - oy) / dy; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return null; }
  if (Math.abs(dz) < 1e-9) { if (oz < z0 || oz > z1) return null; }
  else { let a = (z0 - oz) / dz, b = (z1 - oz) / dz; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return null; }
  if (t1 < 0) return null;
  return t0 > 0 ? t0 : 0;
}

export function eyePos(p, out = new THREE.Vector3()) {
  return out.set(p.pos.x, p.pos.y + p.eye, p.pos.z);
}
export function headPos(p, out = new THREE.Vector3()) {
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  const headY = p.height - 7 - p.duck * 0.5;
  return out.set(p.pos.x - s, p.pos.y + headY, p.pos.z - c);
}
export const _unused = MOVE;
