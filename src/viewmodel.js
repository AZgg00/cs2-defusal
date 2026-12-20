// ======================================================================
//  第一人称武器与 CS2 刀具模型 + 动画（切刀转刀 / 蝴蝶刀扇形甩刀 / 检视 / 换弹）
//  同时提供按材质合并并缓存的第三人称武器模型，大幅减少 Draw Call
// ======================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WEAPONS } from './config.js';
import { flashStar, gunMetal, gunWood, fabric, knifeFinishMat, gunSkinMats } from './textures.js';

const M = {};
let _sharedMetalTex = null, _sharedWoodTex = null;
function texOf(kind) {
  if (kind === 'wood') {
    if (!_sharedWoodTex) _sharedWoodTex = gunWood(7);
    return _sharedWoodTex;
  }
  if (!_sharedMetalTex) _sharedMetalTex = gunMetal(19, [0.92, 0.92, 0.92], 256);
  return _sharedMetalTex;
}
function m(name, color, rough = 0.6, metal = 0.3, kind = 'metal') {
  if (!M[name]) {
    const t = texOf(kind);
    M[name] = new THREE.MeshStandardMaterial({
      map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.62, 0.62),
      color, roughness: rough, metalness: metal,
    });
  }
  return M[name];
}
const steel = () => m('steel', 0x52565c, 0.30, 0.76);
const black = () => m('black', 0x282b30, 0.36, 0.58);
const polymer = () => m('poly', 0x272a2e, 0.68, 0.08);
const woodM = () => m('wood', 0xffe8d2, 0.44, 0.02, 'wood');
const olive = () => m('olive', 0x4c5a38, 0.56, 0.16);
const chrome = () => m('chrome', 0xc8ccd2, 0.16, 0.96);
const gripDark = () => m('gripDark', 0x181a1e, 0.76, 0.08);
const brass = () => m('brass', 0xd2a84e, 0.26, 0.90);
const sightDot = () => {
  if (!M.sightDot) M.sightDot = new THREE.MeshStandardMaterial({ color: 0xeaffea, emissive: 0x6dff7e, emissiveIntensity: 0.75, roughness: 0.3, metalness: 0.0 });
  return M.sightDot;
};

const geoCache = new Map();
function B(w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const key = `${w}|${h}|${d}`;
  let geo = geoCache.get(key);
  if (!geo) { const r = Math.min(w, h, d) * 0.22; geo = new RoundedBoxGeometry(w, h, d, 1, r); geoCache.set(key, geo); }
  const g = new THREE.Mesh(geo, mat);
  g.position.set(x, y, z); g.rotation.set(rx, ry, rz);
  return g;
}
function Cyl(r, l, mat, x = 0, y = 0, z = 0, seg = 14) {
  const key = `cyl|${r}|${l}|${seg}`;
  let geo = geoCache.get(key);
  if (!geo) { geo = new THREE.CylinderGeometry(r, r, l, seg); geoCache.set(key, geo); }
  const g = new THREE.Mesh(geo, mat);
  g.rotation.x = Math.PI / 2; g.position.set(x, y, z);
  return g;
}
function CylGeo(rt, rb, h, seg = 10, rotX = false) {
  const key = `cylg|${rt}|${rb}|${h}|${seg}|${rotX ? 1 : 0}`;
  let geo = geoCache.get(key);
  if (!geo) { geo = new THREE.CylinderGeometry(rt, rb, h, seg); if (rotX) geo.rotateX(Math.PI / 2); geoCache.set(key, geo); }
  return geo;
}
function TorGeo(r, tube, rs = 8, ts = 20) {
  const key = `tor|${r}|${tube}|${rs}|${ts}`;
  let geo = geoCache.get(key);
  if (!geo) { geo = new THREE.TorusGeometry(r, tube, rs, ts); geoCache.set(key, geo); }
  return geo;
}
function SphGeo(r, ws = 10, hs = 8) {
  const key = `sph|${r}|${ws}|${hs}`;
  let geo = geoCache.get(key);
  if (!geo) { geo = new THREE.SphereGeometry(r, ws, hs); geoCache.set(key, geo); }
  return geo;
}
function CapGeo(r, len, cs = 2, rs = 6) {
  const key = `cap|${r}|${len}|${cs}|${rs}`;
  let geo = geoCache.get(key);
  if (!geo) { geo = new THREE.CapsuleGeometry(r, len, cs, rs); geoCache.set(key, geo); }
  return geo;
}
function RBoxGeo(w, h, d, s = 1, r = 0.8) {
  const key = `rbox|${w}|${h}|${d}|${s}|${r}`;
  let geo = geoCache.get(key);
  if (!geo) { geo = new RoundedBoxGeometry(w, h, d, s, r); geoCache.set(key, geo); }
  return geo;
}

// ----------------------------------------------------------------------
//  CS2 刀刃挤出几何缓存（2D 轮廓 sX=向前(-Z), sY=向上(+Y)，自动归一化涂装 UV）
// ----------------------------------------------------------------------
const bladeGeoCache = new Map();
function makeBladeGeo(key, buildShapeFn, thickness = 0.18, bevel = 0.09) {
  if (bladeGeoCache.has(key)) return bladeGeoCache.get(key);
  const shape = new THREE.Shape();
  buildShapeFn(shape);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: true, bevelThickness: thickness * 0.45, bevelSize: bevel, bevelSegments: 1, curveSegments: 10,
  });
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const dx = Math.max(1e-4, bb.max.x - bb.min.x), dy = Math.max(1e-4, bb.max.y - bb.min.y);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - bb.min.x) / dx, (pos.getY(i) - bb.min.y) / dy);
  }
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  bladeGeoCache.set(key, geo);
  return geo;
}

function buildCS2Knife(model, finish = 'vanilla') {
  const root = new THREE.Group();
  const spinPivot = new THREE.Group();
  root.add(spinPivot);
  const bladeMat = knifeFinishMat(finish || 'vanilla');
  const hMat = finish === 'crimson' ? m('crimsonGrip', 0x161416, 0.85, 0.05) : gripDark();
  const meta = { spinPivot, kind: model };

  if (model === 'karambit') {
    // 爪子刀：反握虎爪弧刃 + 顶部食指指环（旋转支点位于指环中心）
    spinPivot.position.set(0, 1.7, -0.4);
    const body = new THREE.Group();
    body.position.set(0, -1.7, 0.4);
    spinPivot.add(body);
    // 顶部食指圆环
    const ringMat = finish === 'vanilla' ? steel() : bladeMat;
    const ring = new THREE.Mesh(TorGeo(0.95, 0.22, 8, 20), ringMat);
    ring.rotation.y = Math.PI / 2; ring.position.set(0, 1.7, -0.4);
    body.add(ring);
    // 弧形人体工学握把（带三道指槽）
    body.add(B(0.88, 3.2, 1.35, hMat, 0, 0.0, -0.2, 0.18));
    for (let i = 0; i < 3; i++) body.add(Cyl(0.22, 0.94, steel(), 0, 0.7 - i * 0.85, -0.75, 8));
    // 虎爪弯刃（从拳底向前下方探出并内钩成锐利鹰爪尖）
    const bGeo = makeBladeGeo('karambit', s => {
      s.moveTo(0.4, -1.3);
      s.quadraticCurveTo(2.6, -2.5, 5.4, -1.5);
      s.quadraticCurveTo(7.3, -0.4, 7.6, 1.55); // 锋利爪尖
      s.quadraticCurveTo(6.1, -0.1, 4.2, -0.55); // 内弧刃口
      s.quadraticCurveTo(2.2, -0.95, 0.5, -0.35);
      s.closePath();
    }, 0.16, 0.08);
    const blade = new THREE.Mesh(bGeo, bladeMat);
    body.add(blade);
    return { group: root, meta };
  }

  if (model === 'butterfly') {
    // 蝴蝶刀：双柄绕刀根轴承扇形开合 + 镂空柄孔
    const tangZ = -2.1;
    const pivA = new THREE.Group(); pivA.position.set(0, 0.42, tangZ);
    const pivB = new THREE.Group(); pivB.position.set(0, -0.42, tangZ);
    const makeHandle = (sgn) => {
      const hg = new THREE.Group();
      // 打开状态向后(+Z)延伸至握把处
      hg.add(B(0.72, 0.62, 5.2, hMat, 0, 0, 2.7));
      hg.add(B(0.78, 0.68, 0.8, steel(), 0, 0, 0.35)); // 金属护头
      // 镂空装饰槽与彩色内衬
      for (let k = 0; k < 3; k++) hg.add(B(0.80, 0.24, 0.75, bladeMat, 0, 0, 1.45 + k * 1.15));
      if (sgn < 0) hg.add(B(0.32, 0.28, 0.9, chrome(), 0, -0.2, 5.5)); // 尾扣 Latch
      return hg;
    };
    pivA.add(makeHandle(1));
    pivB.add(makeHandle(-1));
    spinPivot.add(pivA); spinPivot.add(pivB);
    // 轴承销钉
    const pinA = new THREE.Mesh(CylGeo(0.18, 0.18, 0.9, 8), chrome());
    pinA.rotation.z = Math.PI / 2; pinA.position.set(0, 0.42, tangZ); spinPivot.add(pinA);
    const pinB = pinA.clone(); pinB.position.y = -0.42; spinPivot.add(pinB);
    // 矛形刀刃
    const bGeo = makeBladeGeo('butterfly', s => {
      s.moveTo(2.0, -0.58);
      s.lineTo(6.2, -0.62);
      s.quadraticCurveTo(8.1, -0.35, 9.0, 0.18);
      s.lineTo(6.8, 0.62);
      s.lineTo(2.0, 0.56);
      s.closePath();
    }, 0.15, 0.08);
    spinPivot.add(new THREE.Mesh(bGeo, bladeMat));
    spinPivot.add(B(0.24, 0.18, 3.6, gripDark(), 0, 0.12, -4.6)); // 血槽暗线
    meta.pivA = pivA; meta.pivB = pivB;
    return { group: root, meta };
  }

  if (model === 'm9') {
    // M9 刺刀：圆柱防滑螺纹握把 + 枪口环护手 + 宽厚锯齿背刺刀刃
    spinPivot.add(Cyl(0.68, 4.8, hMat, 0, 0.1, 0.5, 14));
    for (let i = 0; i < 4; i++) spinPivot.add(Cyl(0.73, 0.22, gripDark(), 0, 0.1, -1.1 + i * 1.0, 12));
    spinPivot.add(B(1.1, 1.5, 0.65, steel(), 0, 0.15, 3.1)); // 尾座
    // 护手 + 枪管套环
    spinPivot.add(B(1.25, 2.7, 0.48, steel(), 0, 0.45, -2.0));
    const mRing = new THREE.Mesh(TorGeo(0.52, 0.15, 6, 14), steel());
    mRing.position.set(0, 1.95, -2.0); spinPivot.add(mRing);
    // 宽刃 + 背部锯齿
    const bGeo = makeBladeGeo('m9', s => {
      s.moveTo(2.1, -0.78);
      s.lineTo(7.4, -0.82);
      s.quadraticCurveTo(9.4, -0.55, 10.6, 0.42); // 刀尖
      s.lineTo(8.5, 1.12);
      // 背部 6 颗锯齿
      for (let t = 0; t < 6; t++) {
        const x0 = 6.9 - t * 0.65;
        s.lineTo(x0 + 0.25, 1.12);
        s.lineTo(x0, 0.84);
        s.lineTo(x0 - 0.15, 1.12);
      }
      s.lineTo(2.1, 1.08);
      s.closePath();
    }, 0.20, 0.10);
    spinPivot.add(new THREE.Mesh(bGeo, bladeMat));
    spinPivot.add(B(0.30, 0.26, 3.8, gripDark(), 0, 0.35, -5.2)); // 血槽
    spinPivot.add(B(0.32, 0.34, 0.75, gripDark(), 0, 0.25, -8.3)); // 剪线孔
    return { group: root, meta };
  }

  if (model === 'bayonet') {
    // 经典刺刀：修长矛尖刀身 + 护手枪口环
    spinPivot.add(Cyl(0.60, 4.7, m('bayoGrip', 0x3b352c, 0.75, 0.05), 0, 0.1, 0.5, 14));
    spinPivot.add(B(1.0, 1.35, 0.55, steel(), 0, 0.1, 3.0));
    spinPivot.add(B(1.1, 2.4, 0.42, steel(), 0, 0.35, -1.95));
    const mRing = new THREE.Mesh(TorGeo(0.46, 0.13, 6, 14), steel());
    mRing.position.set(0, 1.72, -1.95); spinPivot.add(mRing);
    const bGeo = makeBladeGeo('bayonet', s => {
      s.moveTo(2.0, -0.58);
      s.lineTo(7.8, -0.56);
      s.quadraticCurveTo(9.7, -0.30, 10.9, 0.24);
      s.lineTo(8.6, 0.84);
      s.lineTo(2.0, 0.84);
      s.closePath();
    }, 0.16, 0.09);
    spinPivot.add(new THREE.Mesh(bGeo, bladeMat));
    spinPivot.add(B(0.25, 0.20, 4.8, steel(), 0, 0.28, -5.4));
    return { group: root, meta };
  }

  if (model === 'skeleton') {
    // 骷髅匕首：中央大指孔为旋转中心 + 一体全龙骨双刃 + 绑带握把
    spinPivot.position.set(0, 0.25, -1.6);
    const body = new THREE.Group();
    body.position.set(0, -0.25, 1.6);
    spinPivot.add(body);
    // 中央指环
    const ring = new THREE.Mesh(TorGeo(0.95, 0.26, 8, 20), bladeMat);
    ring.rotation.y = Math.PI / 2; ring.position.set(0, 0.25, -1.6);
    body.add(ring);
    // 镂空尾柄 + 战术绑带
    body.add(B(0.32, 1.15, 3.8, bladeMat, 0, 0.1, 1.3));
    for (let i = 0; i < 4; i++) body.add(B(0.54, 1.22, 0.52, hMat, 0, 0.1, 0.1 + i * 0.72, 0, 0, 0.1));
    const pomRing = new THREE.Mesh(TorGeo(0.45, 0.14, 6, 14), bladeMat);
    pomRing.rotation.y = Math.PI / 2; pomRing.position.set(0, 0.1, 3.4); body.add(pomRing);
    // 对称矛形镂空刀刃
    const bGeo = makeBladeGeo('skeleton', s => {
      s.moveTo(2.4, -0.78);
      s.lineTo(5.6, -0.66);
      s.lineTo(9.4, 0.25);
      s.lineTo(5.6, 1.16);
      s.lineTo(2.4, 1.28);
      s.lineTo(2.75, 0.25);
      s.closePath();
    }, 0.15, 0.09);
    body.add(new THREE.Mesh(bGeo, bladeMat));
    body.add(B(0.28, 0.28, 2.2, gripDark(), 0, 0.25, -4.5)); // 刀身镂空槽
    return { group: root, meta };
  }

  if (model === 'kukri') {
    // 廓尔喀刀：前倾反曲宽腹重刃 + 黄铜护箍
    spinPivot.add(B(0.92, 1.25, 4.5, hMat, 0, 0.05, 0.6, -0.06));
    spinPivot.add(B(1.08, 1.65, 0.6, brass(), 0, -0.05, 2.95)); // 尾帽
    spinPivot.add(B(1.05, 1.55, 0.7, brass(), 0, 0.2, -1.8));   // 黄铜护箍
    const bGeo = makeBladeGeo('kukri', s => {
      s.moveTo(2.0, -0.35);
      s.lineTo(2.5, -0.15); // 传统凹口 Kaudi
      s.lineTo(2.85, -0.52);
      s.quadraticCurveTo(5.6, -1.65, 8.2, -0.95); // 宽阔前倾劈砍刀腹
      s.quadraticCurveTo(9.8, -0.35, 10.4, 0.55); // 前倾刀尖
      s.quadraticCurveTo(7.4, 1.55, 4.8, 1.18);   // 反曲刀背折角
      s.lineTo(2.0, 0.92);
      s.closePath();
    }, 0.20, 0.10);
    spinPivot.add(new THREE.Mesh(bGeo, bladeMat));
    return { group: root, meta };
  }

  // 默认战术匕首 ('knife')
  spinPivot.add(B(0.95, 1.2, 4.6, hMat, 0, 0.05, 0.45));
  spinPivot.add(B(1.35, 1.85, 0.45, steel(), 0, 0.25, -1.95));
  const bGeo = makeBladeGeo('knife', s => {
    s.moveTo(2.0, -0.55);
    s.lineTo(6.6, -0.58);
    s.quadraticCurveTo(8.3, -0.32, 9.3, 0.35);
    s.lineTo(7.4, 0.95);
    s.lineTo(2.0, 0.92);
    s.closePath();
  }, 0.17, 0.08);
  spinPivot.add(new THREE.Mesh(bGeo, bladeMat));
  spinPivot.add(B(0.26, 0.20, 3.6, gripDark(), 0, 0.38, -4.6));
  return { group: root, meta };
}

const KNIFE_MODELS = new Set(['knife', 'karambit', 'butterfly', 'm9', 'bayonet', 'skeleton', 'kukri']);
const planarGeoCache = new Map();
const _uvPos = new THREE.Vector3();

// 将枪身主体零件按侧视轮廓投影连续 UV，使隐秘级（红皮）图案完整横贯机匣、护木与枪托
function projectGunBodyUVs(model, group, bodyMat) {
  group.updateMatrixWorld(true);
  const parts = [];
  let zMin = Infinity, zMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  group.traverse(o => {
    if (!o.isMesh || o.material !== bodyMat) return;
    parts.push(o);
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      _uvPos.fromBufferAttribute(p, i).applyMatrix4(o.matrix);
      if (_uvPos.z < zMin) zMin = _uvPos.z;
      if (_uvPos.z > zMax) zMax = _uvPos.z;
      if (_uvPos.y < yMin) yMin = _uvPos.y;
      if (_uvPos.y > yMax) yMax = _uvPos.y;
    }
  });
  const dz = Math.max(1e-3, zMax - zMin), dy = Math.max(1e-3, yMax - yMin);
  parts.forEach((o, idx) => {
    const cKey = `${model}#${idx}`;
    let cg = planarGeoCache.get(cKey);
    if (!cg) {
      cg = o.geometry.clone();
      const p = cg.attributes.position, uv = cg.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        _uvPos.fromBufferAttribute(p, i).applyMatrix4(o.matrix);
        const u = Math.max(0, Math.min(1, (zMax - _uvPos.z) / dz));
        const v = Math.max(0, Math.min(1, (_uvPos.y - yMin) / dy));
        uv.setXY(i, u, v);
      }
      uv.needsUpdate = true;
      planarGeoCache.set(cKey, cg);
    }
    o.geometry = cg;
  });
}

// 每个模型返回 { group, muzzle(Vector3), mag(Object3D), leftHand(Vector3), knifeMeta? }
export function buildGun(model, finish = 'vanilla') {
  if (KNIFE_MODELS.has(model)) {
    const k = buildCS2Knife(model, finish);
    const mag = new THREE.Group();
    k.group.add(mag);
    return { group: k.group, muzzle: new THREE.Vector3(0, 0.3, -9), mag, leftHand: new THREE.Vector3(-3, -3, 3), knifeMeta: k.meta };
  }
  const sk = gunSkinMats(finish);
  const g = new THREE.Group();
  let muzzle = new THREE.Vector3(0, 2, -30), leftHand = new THREE.Vector3(0, 0, -14);
  const mag = new THREE.Group();
  switch (model) {
    case 'ak': {
      const mBody = sk ? sk.body : steel();
      const mWood = sk ? sk.body : woodM();
      const mAcc = sk ? sk.accent : woodM();
      const mMag = sk ? sk.accent : steel();
      const mTrim = sk ? sk.trim : steel();
      // 冲压钢机匣 + 拱形加强筋防尘盖
      g.add(B(1.96, 2.55, 12.6, mBody, 0, 2.35, -3.8));
      g.add(B(1.88, 0.55, 10.6, mBody, 0, 3.65, -2.5));
      g.add(Cyl(0.86, 10.4, mBody, 0, 3.72, -2.4, 12));
      for (let i = 0; i < 3; i++) g.add(B(1.78, 0.22, 0.32, mTrim, 0, 4.46, -0.4 - i * 2.2));
      // 保险快慢机片 + 右侧银色拉机柄球头
      g.add(B(0.18, 0.72, 4.4, mTrim, 1.06, 2.65, -2.8, 0.06));
      g.add(B(0.95, 0.34, 0.65, chrome(), 1.25, 3.35, -4.6));
      g.add(Cyl(0.28, 0.55, chrome(), 1.72, 3.35, -4.6, 10));
      // 标尺缺口照门座
      g.add(B(1.36, 1.15, 2.8, mTrim, 0, 3.95, -9.2));
      g.add(B(0.92, 0.38, 2.1, chrome(), 0, 4.58, -9.1));
      // 上下实木护木 + 散热导气管槽 + 金属护箍
      g.add(B(2.26, 1.95, 7.2, mWood, 0, 1.92, -13.8));
      g.add(B(1.92, 0.55, 6.8, mWood, 0, 1.15, -13.8));
      g.add(B(1.56, 1.05, 6.4, mWood, 0, 3.38, -13.7));
      g.add(B(2.38, 2.15, 0.58, mTrim, 0, 2.0, -10.3));
      g.add(B(2.30, 1.95, 0.62, mTrim, 0, 2.0, -17.3));
      // 枪管 + 导气管 + 通条 + 护翼准星座 + 斜切制退器
      g.add(Cyl(0.42, 13.5, mTrim, 0, 2.55, -22.2));
      g.add(Cyl(0.32, 8.6, mTrim, 0, 3.52, -18.8));
      g.add(B(0.95, 1.35, 1.25, mTrim, 0, 3.05, -20.5)); // 导气箍
      g.add(Cyl(0.14, 10.5, mTrim, 0, 1.92, -22.2, 8)); // 枪管下通条
      g.add(B(0.55, 1.8, 0.9, mTrim, 0, 3.65, -27.2));
      g.add(B(0.95, 0.72, 0.75, mTrim, 0, 4.35, -27.2)); // 准星护翼
      g.add(B(0.22, 0.55, 0.25, sightDot(), 0, 4.32, -27.0));
      g.add(Cyl(0.54, 2.5, mTrim, 0, 2.55, -29.2));
      // 扳机护圈 + 弧形扳机 + 弹匣卡榫 + 倾斜防滑握把
      g.add(B(0.55, 0.22, 2.9, mTrim, 0, 0.15, -1.6));
      g.add(B(0.52, 0.95, 0.26, mTrim, 0, 0.65, -0.3, -0.25));
      g.add(B(0.24, 0.95, 0.22, chrome(), 0, 0.75, -1.1, 0.32));
      g.add(B(0.46, 1.15, 0.34, mTrim, 0, 0.65, -3.5));
      g.add(B(1.42, 3.45, 2.05, mAcc, 0, -0.55, 0.75, -0.32));
      g.add(B(1.52, 0.45, 2.2, mTrim, 0, -2.1, 1.35, -0.32));
      // 经典下斜实木枪托 + 冲压钢托底板
      g.add(B(1.62, 2.55, 8.8, mWood, 0, 1.72, 6.9, 0.14));
      g.add(B(1.70, 3.55, 2.5, mAcc, 0, 0.95, 11.2, 0.14));
      g.add(B(1.76, 3.95, 0.48, mTrim, 0, 0.85, 12.6, 0.14));
      // 经典香蕉弯弹匣 + 加强筋 + 底板
      mag.add(B(1.38, 4.1, 2.55, mMag, 0, -1.75, 0.05, 0.22));
      mag.add(B(1.34, 3.55, 2.38, mMag, 0, -5.2, -0.82, 0.42));
      mag.add(B(1.50, 0.45, 2.65, mTrim, 0, -6.85, -1.48, 0.42));
      mag.add(B(1.46, 3.4, 0.34, mTrim, 0, -3.4, -1.35, 0.32));
      mag.position.set(0, 1.2, -6.5);
      muzzle.set(0, 2.6, -30.5); leftHand.set(0, 1.2, -14);
      break;
    }
    case 'rifleT2': {
      const mBody = sk ? sk.body : black();
      const mGuard = sk ? sk.body : polymer();
      const mAcc = sk ? sk.accent : polymer();
      const mMag = sk ? sk.accent : black();
      const mTrim = sk ? sk.trim : steel();
      g.add(B(1.98, 2.75, 13.6, mBody, 0, 2.35, -3.9));
      g.add(B(1.12, 0.42, 11.5, mTrim, 0, 3.85, -3.6));
      for (let i = 0; i < 6; i++) g.add(B(1.22, 0.22, 0.42, mTrim, 0, 4.12, 0.8 - i * 1.6));
      g.add(B(0.85, 0.35, 0.6, chrome(), 1.18, 3.05, -2.5)); // 拉机柄
      g.add(B(1.05, 0.95, 0.9, mTrim, 0, 4.35, 1.2)); // 后照门
      g.add(B(2.18, 2.25, 8.2, mGuard, 0, 1.98, -14.5));
      for (let i = 0; i < 4; i++) g.add(B(2.38, 0.42, 0.48, mTrim, 0, 2.15, -11.4 - i * 1.8));
      g.add(Cyl(0.42, 12.2, mTrim, 0, 2.58, -22.2));
      g.add(B(0.55, 2.25, 0.65, mTrim, 0, 4.1, -24.8));
      g.add(B(0.22, 0.5, 0.22, sightDot(), 0, 4.65, -24.8));
      g.add(Cyl(0.58, 2.6, mTrim, 0, 2.58, -28.6));
      g.add(B(0.52, 0.22, 2.8, mTrim, 0, 0.15, -1.6));
      g.add(B(0.22, 0.85, 0.22, chrome(), 0, 0.72, -1.0, 0.28));
      g.add(B(1.45, 3.45, 2.02, mAcc, 0, -0.5, 0.65, -0.3));
      // 骨架折叠枪托
      g.add(B(0.58, 0.68, 10.6, mTrim, 0, 2.82, 7.2));
      g.add(B(0.52, 0.58, 10.2, mTrim, 0, 1.45, 7.0, 0.08));
      g.add(B(0.85, 3.85, 1.28, mAcc, 0, 1.2, 12.8));
      mag.add(B(1.38, 5.1, 2.55, mMag, 0, -2.15, 0, 0.28));
      mag.add(B(1.48, 0.45, 2.68, mTrim, 0, -4.65, -0.68, 0.28));
      mag.position.set(0, 1.2, -6.5);
      muzzle.set(0, 2.6, -30); leftHand.set(0, 1.2, -14.5);
      break;
    }
    case 'm4': case 'm4s': {
      const mBody = sk ? sk.body : black();
      const mGuard = sk ? sk.body : polymer();
      const mAcc = sk ? sk.accent : polymer();
      const mMag = sk ? sk.accent : black();
      const mTrim = sk ? sk.trim : black();
      const mBrl = sk ? sk.trim : steel();
      // AR-15 上下机匣 + 喇叭状弹匣井 + 抛壳窗盖 + 辅助推机柄 + T 型拉机柄
      g.add(B(1.98, 2.32, 9.2, mBody, 0, 2.4, -3.0));
      g.add(B(2.14, 1.35, 3.1, mBody, 0, 1.45, -5.5));
      g.add(B(1.88, 1.55, 10.2, mBody, 0, 4.12, -3.4));
      g.add(B(0.28, 0.92, 3.2, mTrim, 1.06, 3.72, -2.3)); // 抛壳窗防尘盖
      g.add(Cyl(0.32, 1.5, mBrl, 1.12, 3.95, 0.85, 8)); // Forward assist
      g.add(B(1.65, 0.36, 0.72, mBrl, 0, 4.88, 1.65)); // T 型拉机柄
      // 顶部皮卡汀尼全长导轨齿 + 后折叠机械照门
      g.add(B(1.06, 0.45, 22.0, mTrim, 0, 5.2, -8.8));
      for (let i = 0; i < 11; i++) g.add(B(1.24, 0.28, 0.44, mTrim, 0, 5.52, 0.4 - i * 1.9));
      g.add(B(1.05, 1.45, 1.35, mTrim, 0, 6.08, 0.5));
      g.add(B(0.22, 0.32, 0.22, sightDot(), 0, 6.32, 0.95));
      // 四面导轨 RIS 护木（m4）/ 经典圆筒散热护木（m4s）
      if (model === 'm4s') {
        g.add(Cyl(1.18, 10.6, mGuard, 0, 3.2, -13.6, 14));
        for (let i = 0; i < 5; i++) g.add(Cyl(1.25, 0.35, mTrim, 0, 3.2, -9.4 - i * 2.1, 14));
      } else {
        g.add(B(2.48, 2.65, 10.2, mGuard, 0, 3.18, -13.5));
        for (let i = 0; i < 5; i++) {
          g.add(B(2.74, 0.48, 0.45, mTrim, 0, 3.18, -9.6 - i * 1.95));
          g.add(B(0.95, 0.32, 0.45, mTrim, 0, 1.72, -9.6 - i * 1.95));
        }
      }
      // 自由浮动枪管 + 经典 A 型三角准星座 FSP
      g.add(Cyl(0.40, 10.8, mBrl, 0, 3.2, -22.2));
      g.add(B(0.55, 2.55, 1.05, mBrl, 0, 4.95, -18.8));
      g.add(B(0.48, 2.35, 0.58, mBrl, 0, 4.92, -17.9, 0.35)); // A 字斜撑
      g.add(B(0.20, 0.48, 0.20, sightDot(), 0, 6.28, -18.6));
      // 扳机护圈 + 扳机 + 战术握把 + 缓冲管 + Crane 伸缩托
      g.add(B(0.52, 0.22, 2.6, mTrim, 0, 0.42, -1.6));
      g.add(B(0.24, 0.88, 0.22, chrome(), 0, 0.96, -1.0, 0.28));
      g.add(B(1.38, 3.38, 2.0, mAcc, 0, -0.45, 1.45, -0.35));
      g.add(Cyl(0.68, 8.8, mBrl, 0, 3.45, 5.8, 12));
      g.add(B(1.82, 3.15, 4.8, mGuard, 0, 2.55, 9.6));
      g.add(B(2.05, 1.05, 4.4, mAcc, 0, 3.45, 9.5)); // 贴腮坡脊
      g.add(B(1.86, 3.85, 0.65, gripDark(), 0, 2.35, 12.1)); // 橡胶托底垫
      if (model === 'm4s') {
        g.add(Cyl(0.84, 10.6, mMag, 0, 3.2, -31.2, 16));
        for (let i = 0; i < 3; i++) g.add(Cyl(0.89, 0.32, mTrim, 0, 3.2, -27.2 - i * 3.8, 16));
        muzzle.set(0, 3.2, -36.5);
      } else {
        g.add(Cyl(0.56, 2.8, mBrl, 0, 3.2, -28.0, 12));
        for (let i = 0; i < 2; i++) g.add(B(0.75, 0.22, 1.6, mTrim, 0, 3.2, -28.4, 0, 0, i * Math.PI / 2));
        muzzle.set(0, 3.2, -29.5);
      }
      mag.add(B(1.28, 4.95, 2.28, mMag, 0, -2.0, 0, 0.12));
      mag.add(B(1.38, 0.36, 2.42, mTrim, 0, -4.45, -0.32, 0.12));
      mag.add(B(1.35, 0.24, 2.32, mTrim, 0, -1.65, 0.05, 0.12));
      mag.position.set(0, 1.4, -5.5);
      leftHand.set(0, 2.0, -14);
      break;
    }
    case 'bullpup': {
      const mBody = sk ? sk.body : polymer();
      const mAcc = sk ? sk.accent : polymer();
      const mMag = sk ? sk.accent : black();
      const mTrim = sk ? sk.trim : steel();
      g.add(B(2.38, 3.25, 22.0, mBody, 0, 2.55, -3.0));
      g.add(B(0.95, 2.95, 16.0, mBody, 0, 5.45, -6.0));
      g.add(B(1.08, 0.42, 14.2, mTrim, 0, 6.95, -5.8));
      for (let i = 0; i < 6; i++) g.add(B(1.18, 0.22, 0.42, mTrim, 0, 7.22, -0.4 - i * 2.1));
      g.add(B(0.95, 0.85, 0.8, mTrim, 0, 7.55, 0.5));
      g.add(B(0.22, 0.42, 0.22, sightDot(), 0, 7.58, -12.6));
      g.add(Cyl(0.42, 8.2, mTrim, 0, 2.6, -18.0));
      g.add(Cyl(0.60, 2.2, mTrim, 0, 2.6, -22.5));
      g.add(B(0.55, 0.24, 3.1, mTrim, 0, 0.15, -3.0));
      g.add(B(1.48, 3.4, 2.0, mAcc, 0, -0.45, -2.0, -0.3));
      g.add(B(2.42, 4.15, 0.72, gripDark(), 0, 2.4, 8.2));
      mag.add(B(1.38, 4.1, 2.38, mMag, 0, -2.0, 0, 0.1));
      mag.add(B(1.48, 0.4, 2.5, mTrim, 0, -4.05, -0.2, 0.1));
      mag.position.set(0, 1.4, 4);
      muzzle.set(0, 2.6, -23.5); leftHand.set(0, 1.0, -10);
      break;
    }
    case 'awp': case 'scout': {
      const big = model === 'awp';
      const baseBody = big ? olive() : m('scoutbody', 0x3b4d56, 0.54, 0.22);
      const mBody = sk ? sk.body : baseBody;
      const mAcc = sk ? sk.accent : black();
      const mTrim = sk ? sk.trim : steel();
      // Accuracy International 拇指孔战术底盘 + 前托折叠双脚架
      g.add(B(2.55, 3.25, big ? 23.5 : 19.5, mBody, 0, 2.0, -4.2));
      g.add(B(2.05, 1.95, 10.6, mTrim, 0, 3.7, -2.0));
      g.add(Cyl(big ? 0.58 : 0.44, big ? 24.5 : 20.5, mTrim, 0, 3.45, big ? -28 : -24, 14));
      if (big) {
        // 经典 AWP 矩形三腔重型制退器
        g.add(B(1.42, 1.48, 4.2, mTrim, 0, 3.45, -40.8));
        g.add(B(1.52, 0.42, 0.55, mBody, 0, 3.45, -39.4));
        g.add(B(1.52, 0.42, 0.55, mBody, 0, 3.45, -41.6));
      } else {
        g.add(Cyl(0.56, 2.2, mTrim, 0, 3.45, -33.6, 12));
      }
      // 折叠战术双脚架腿
      for (const sx of [-0.75, 0.75]) g.add(Cyl(0.24, 9.2, mTrim, sx, 0.45, big ? -18.5 : -15.5, 8));
      g.add(B(1.85, 0.85, 1.6, mTrim, 0, 0.65, big ? -14.2 : -11.4));
      // 高精度战术狙击镜：镜筒 + 物镜/目镜扩口 + 高低/风偏调节鼓 + 双镜环 + 蓝膜镜片
      const scLens = m('opticLens', 0x0f1d2e, 0.10, 0.92);
      g.add(Cyl(big ? 1.18 : 0.96, 12.4, mAcc, 0, 7.05, -2.0, 16));
      g.add(Cyl(big ? 1.64 : 1.32, 3.4, mAcc, 0, 7.05, -8.8, 16));
      g.add(Cyl(big ? 1.48 : 1.20, 2.6, mAcc, 0, 7.05, 4.3, 16));
      g.add(Cyl(big ? 1.28 : 0.98, 0.28, scLens, 0, 7.05, 5.56, 16));
      g.add(Cyl(big ? 1.42 : 1.12, 0.28, scLens, 0, 7.05, -10.42, 16));
      g.add(Cyl(0.52, 0.95, mTrim, 0, 8.35, -2.1, 10)); // 高低调节鼓
      const windT = new THREE.Mesh(CylGeo(0.48, 0.48, 1.1, 10), mTrim);
      windT.rotation.z = Math.PI / 2; windT.position.set(big ? 1.35 : 1.1, 7.05, -2.1); g.add(windT); // 风偏调节鼓
      g.add(B(1.15, 2.25, 1.25, mTrim, 0, 5.1, -4.4)); g.add(B(1.15, 2.25, 1.25, mTrim, 0, 5.1, 1.1));
      // 扳机护圈 + 握把 + 抬高可调贴腮托 + 橡胶厚垫
      g.add(B(0.58, 0.24, 2.8, mTrim, 0, -0.05, -0.8));
      g.add(B(1.58, 3.4, 2.2, sk ? sk.accent : baseBody, 0, -0.6, 1.5, -0.3));
      g.add(B(2.35, 3.9, 8.8, mBody, 0, 1.6, 10.6));
      g.add(B(2.05, 1.15, 5.2, gripDark(), 0, 3.95, 9.8)); // 可调贴腮块
      g.add(B(2.42, 4.45, 0.95, gripDark(), 0, 1.6, 15.2)); // 橡胶减震托底
      // 镀铬拉栓 + 加大战术球头拉机柄
      g.add(Cyl(0.38, 4.6, chrome(), 0.72, 3.85, 2.2, 10));
      g.add(B(1.25, 0.42, 0.65, chrome(), 1.55, 3.85, 3.3, 0, 0, -0.32));
      const bKnob = new THREE.Mesh(SphGeo(0.48, 10, 8), chrome());
      bKnob.position.set(2.15, 3.48, 3.45); g.add(bKnob);
      mag.add(B(1.58, 2.55, 3.4, mAcc, 0, -1.2, 0));
      mag.add(B(1.68, 0.35, 3.6, mTrim, 0, -2.55, 0));
      mag.position.set(0, 0.6, -3);
      muzzle.set(0, 3.4, big ? -43 : -34.5); leftHand.set(0, 0.6, -14);
      break;
    }
    case 'smg': {
      const mBody = sk ? sk.body : polymer();
      const mAcc = sk ? sk.accent : polymer();
      const mMag = sk ? sk.accent : black();
      const mTrim = sk ? sk.trim : black();
      g.add(B(1.98, 2.95, 11.2, mBody, 0, 2.38, -4.0));
      g.add(B(1.05, 0.55, 9.4, mTrim, 0, 4.05, -3.8));
      for (let i = 0; i < 5; i++) g.add(B(1.18, 0.22, 0.4, mTrim, 0, 4.35, -0.2 - i * 1.6));
      g.add(B(0.85, 0.35, 0.5, chrome(), 1.12, 3.1, -6.2));
      g.add(B(0.88, 0.82, 0.82, mTrim, 0, 4.42, 0.6));
      g.add(B(0.22, 0.42, 0.22, sightDot(), 0, 4.45, -8.8));
      g.add(Cyl(0.38, 5.2, sk ? sk.trim : steel(), 0, 2.6, -12.2, 12));
      g.add(Cyl(0.50, 1.4, mTrim, 0, 2.6, -14.2, 12));
      g.add(B(0.48, 0.22, 2.5, mTrim, 0, 0.12, -1.6));
      g.add(B(1.58, 2.05, 1.65, mAcc, 0, 0.2, -8.0, 0.2));
      g.add(B(1.38, 3.6, 2.0, mAcc, 0, -0.6, 0.6, -0.15));
      g.add(B(0.48, 0.5, 9.2, mTrim, 0.82, 2.4, 6.0)); g.add(B(0.48, 0.5, 9.2, mTrim, -0.82, 2.4, 6.0));
      g.add(B(2.05, 2.6, 0.72, gripDark(), 0, 2.0, 10.6));
      mag.add(B(1.18, 4.95, 1.78, mMag, 0, -2.55, 0));
      mag.add(B(1.28, 0.35, 1.9, mTrim, 0, -5.0, 0));
      mag.position.set(0, -0.6, 0.6);
      muzzle.set(0, 2.6, -14.8); leftHand.set(0, 0.0, -8);
      break;
    }
    case 'smgCompact': {
      const mBody = sk ? sk.body : steel();
      const mAcc = sk ? sk.accent : steel();
      const mMag = sk ? sk.accent : black();
      const mTrim = sk ? sk.trim : steel();
      g.add(B(1.98, 2.95, 9.2, mBody, 0, 2.38, -3.0));
      g.add(B(0.95, 0.38, 7.2, mTrim, 0, 3.96, -2.8));
      g.add(B(0.24, 0.55, 0.45, mTrim, 0, 4.35, 0.4));
      g.add(B(0.22, 0.42, 0.22, sightDot(), 0, 4.35, -6.8));
      g.add(Cyl(0.32, 0.65, chrome(), 0, 4.2, -3.8, 8));
      g.add(Cyl(0.40, 4.2, mTrim, 0, 2.8, -9.6, 12));
      g.add(B(0.48, 0.22, 2.4, mTrim, 0, 0.12, -2.0));
      g.add(B(1.38, 3.8, 2.0, mAcc, 0, -0.8, -0.4, -0.05));
      g.add(B(0.35, 0.35, 5.2, mTrim, 0, 3.0, 3.8));
      mag.add(B(1.18, 5.05, 1.78, mMag, 0, -2.6, 0));
      mag.add(B(1.28, 0.35, 1.9, mTrim, 0, -5.08, 0));
      mag.position.set(0, -1.2, -0.4);
      muzzle.set(0, 2.8, -11.8); leftHand.set(0, -2, -2);
      break;
    }
    case 'pistol': case 'pistolLong': case 'deagle': {
      const dg = model === 'deagle';
      const slide = sk ? sk.body : (dg ? chrome() : black());
      const frame = sk ? sk.body : polymer();
      const grip = sk ? sk.accent : (dg ? gripDark() : polymer());
      const mMag = sk ? sk.accent : black();
      const mTrim = sk ? sk.trim : (dg ? chrome() : black());
      const len = dg ? 10.2 : 7.6;
      // 雕塑套筒 + 后部防滑锯齿 + 抛壳口凹槽 + 外露击锤
      g.add(B(dg ? 1.54 : 1.22, dg ? 1.72 : 1.38, len, slide, 0, 2.32, -len / 2 + 2));
      if (dg) {
        // 沙鹰标志性三角切面枪管与顶部全长导轨肋
        g.add(B(1.12, 0.45, len - 0.6, slide, 0, 3.25, -len / 2 + 2.1));
        g.add(B(1.62, 0.32, 2.2, mTrim, 0, 2.38, 0.2));
      }
      for (let i = 0; i < 4; i++) g.add(B(dg ? 1.62 : 1.28, dg ? 1.15 : 0.92, 0.22, mTrim, 0, 2.32, 1.3 - i * 0.48));
      g.add(B(0.18, 0.72, 1.65, gripDark(), dg ? 0.74 : 0.58, 2.55, -1.0)); // 抛壳窗
      if (dg || model === 'pistolLong') g.add(B(0.36, 0.78, 0.55, mTrim, 0, 2.65, 2.28, 0.45)); // 击锤
      // 下机匣 + 战术前导轨 + 扳机护圈 + 弧形扳机 + 三点夜光准星照门
      g.add(B(dg ? 1.26 : 1.12, 0.98, len - 1.3, frame, 0, 1.22, -len / 2 + 2.4));
      g.add(B(dg ? 1.48 : 1.2, 3.62, 2.04, grip, 0, -0.52, 1.22, -0.22));
      g.add(B(0.45, 0.22, 2.35, frame, 0, 0.08, -1.15));
      g.add(B(0.44, 0.88, 0.24, frame, 0, 0.55, -2.25, -0.15));
      g.add(B(0.20, 0.68, 0.20, chrome(), 0, 0.65, -0.65, 0.25));
      // 后两点 & 前一点夜光瞄具
      g.add(B(0.75, 0.42, 0.42, mTrim, 0, dg ? 3.55 : 3.16, 1.55));
      g.add(B(0.18, 0.18, 0.16, sightDot(), -0.24, dg ? 3.58 : 3.18, 1.72));
      g.add(B(0.18, 0.18, 0.16, sightDot(), 0.24, dg ? 3.58 : 3.18, 1.72));
      g.add(B(0.26, 0.48, 0.42, mTrim, 0, dg ? 3.58 : 3.18, -len + 2.5));
      g.add(B(0.16, 0.18, 0.16, sightDot(), 0, dg ? 3.62 : 3.22, -len + 2.66));
      if (model === 'pistolLong') {
        g.add(Cyl(0.58, 6.2, mMag, 0, 2.22, -len + 1.9 - 3.0, 14));
        for (let i = 0; i < 3; i++) g.add(Cyl(0.62, 0.24, mTrim, 0, 2.22, -len - 0.1 - i * 2.0, 14));
        muzzle.set(0, 2.2, -len - 4.2);
      } else {
        muzzle.set(0, 2.2, -len + 1.6);
      }
      mag.add(B(1.0, 3.2, 1.6, mMag, 0, -1.4, 0));
      mag.add(B(1.16, 0.34, 1.84, mTrim, 0, -3.0, 0));
      mag.position.set(0, -0.3, 1.2); mag.rotation.x = -0.22;
      leftHand.set(0, -0.8, 1.2);
      break;
    }
    case 'he': {
      const s = new THREE.Mesh(SphGeo(1.5, 10, 8), m('he', 0x3f4a2c, 0.7, 0.2)); s.scale.set(1, 1.15, 1); g.add(s);
      g.add(B(0.8, 1.0, 0.8, steel(), 0, 1.9, 0)); g.add(B(0.3, 0.3, 2.4, steel(), 0.5, 1.6, 0.8, 0.4));
      muzzle.set(0, 0, 0); leftHand.set(-2, -1, 0); break;
    }
    case 'flash': case 'smoke': case 'inc': {
      const col = model === 'flash' ? 0x7d8288 : model === 'smoke' ? 0x5e6560 : 0x7a2d22;
      const c = new THREE.Mesh(CylGeo(1.1, 1.1, 4.2, 10), m(model, col, 0.6, 0.4)); g.add(c);
      g.add(B(0.8, 1.0, 0.8, steel(), 0, 2.5, 0)); g.add(B(0.3, 0.3, 2.4, steel(), 0.5, 2.2, 0.8, 0.4));
      muzzle.set(0, 0, 0); leftHand.set(-2, -1, 0); break;
    }
    case 'molotov': {
      const glass = m('molGlass', 0x6b8a3a, 0.18, 0.1);
      const c = new THREE.Mesh(CylGeo(1.2, 1.3, 4.0, 10), glass); g.add(c);
      const n = new THREE.Mesh(CylGeo(0.45, 0.7, 2.4, 8), glass); n.position.y = 3.0; g.add(n);
      g.add(B(0.9, 1.6, 0.9, m('rag', 0xc9b48a, 1, 0), 0, 4.6, 0));
      muzzle.set(0, 0, 0); leftHand.set(-2, -1, 0); break;
    }
    case 'c4': {
      g.add(B(5, 2.4, 3.6, m('c4', 0x8a7a55, 0.8, 0.05), 0, 0, 0));
      g.add(B(3.2, 0.3, 2.4, black(), 0, 1.3, 0));
      g.add(B(1.2, 0.2, 0.6, m('lcd', 0x55aa55, 0.3, 0), 0, 1.5, -0.6));
      for (let i = 0; i < 3; i++) g.add(B(0.5, 2.5, 3.7, m('wire' + i, [0xaa2222, 0x2255aa, 0xcccc33][i], 0.6, 0), -1.8 + i * 1.8, 0, 0));
      muzzle.set(0, 0, 0); leftHand.set(-3, 0, 0); break;
    }
  }
  if (sk) projectGunBodyUVs(model, g, sk.body);
  g.add(mag);
  return { group: g, muzzle, mag, leftHand };
}

// 第三人称用枪（将所有零件按材质合并并缓存，单把武器仅 1-3 个 Draw Call，支持枪械红皮与刀具涂装）
const worldCache = new Map();
export function buildWorldGun(id, finish = '') {
  const w = WEAPONS[id]; if (!w) return null;
  const skinable = w.slot === 'knife' || w.slot === 'primary' || w.slot === 'secondary';
  const key = `${w.model}|${skinable ? (finish || 'vanilla') : ''}`;
  let proto = worldCache.get(key);
  if (!proto) {
    const { group } = buildGun(w.model, finish || 'vanilla');
    group.rotation.y = Math.PI;
    group.updateMatrixWorld(true);
    const buckets = new Map();
    group.traverse(o => {
      if (!o.isMesh) return;
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
      let b = buckets.get(o.material);
      if (!b) buckets.set(o.material, b = { P: [], N: [], U: [] });
      for (let i = 0; i < p.count; i++) {
        b.P.push(p.getX(i), p.getY(i), p.getZ(i));
        b.N.push(n.getX(i), n.getY(i), n.getZ(i));
        b.U.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      }
      g.dispose();
    });
    proto = new THREE.Group();
    for (const [mat, b] of buckets) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = false;
      proto.add(mesh);
    }
    worldCache.set(key, proto);
  }
  return proto.clone();
}

// 预热常用第三人称武器与基础几何体缓存，避免回合开始机器人集体买枪时瞬时构建卡顿
// 生成细腻自然的人类皮肤纹理（暖肤色微血色渐变 + 极细微毛孔肌理，彻底告别布纹网格感）
function makeSkinTexture(ct) {
  const S = 128;
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, S, S);
  if (ct) {
    g.addColorStop(0, '#dba988'); g.addColorStop(0.5, '#d29e7c'); g.addColorStop(1, '#c58e6c');
  } else {
    g.addColorStop(0, '#cf9a75'); g.addColorStop(0.5, '#c48e69'); g.addColorStop(1, '#b67f5b');
  }
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // 极轻微的自然肤色冷暖变化，无任何网格条纹
  let seed = ct ? 71 : 137;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 180; i++) {
    const x = rnd() * S, y = rnd() * S, r = 4 + rnd() * 14;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, rnd() > 0.5 ? 'rgba(195,115,92,0.045)' : 'rgba(245,210,180,0.035)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const armMatCache = {};
function getArmMats(team) {
  if (!armMatCache[team]) {
    const ct = team === 'CT';
    const slvTex = fabric(ct ? 301 : 302, ct ? [0.21, 0.27, 0.35] : [0.46, 0.39, 0.28], ct ? [[0.15, 0.20, 0.27], [0.28, 0.34, 0.42]] : [[0.37, 0.30, 0.21], [0.53, 0.46, 0.34]], 128);
    slvTex.map.wrapS = slvTex.map.wrapT = THREE.RepeatWrapping;
    slvTex.normalMap.wrapS = slvTex.normalMap.wrapT = THREE.RepeatWrapping;
    armMatCache[team] = {
      team,
      ct,
      sleeve: new THREE.MeshStandardMaterial({
        ...slvTex, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.88,
      }),
      skin: new THREE.MeshStandardMaterial({
        map: makeSkinTexture(ct), roughness: 0.52, metalness: 0.01,
      }),
      nail: new THREE.MeshStandardMaterial({
        color: 0xe2baa0, roughness: 0.30, metalness: 0.04,
      }),
      gloveBack: new THREE.MeshStandardMaterial({
        ...fabric(ct ? 303 : 304, ct ? [0.23, 0.27, 0.33] : [0.26, 0.19, 0.14], null, 128),
        normalScale: new THREE.Vector2(0.32, 0.32), roughness: ct ? 0.66 : 0.62, metalness: 0.05,
      }),
      glovePalm: new THREE.MeshStandardMaterial({
        ...fabric(ct ? 305 : 306, ct ? [0.13, 0.14, 0.16] : [0.16, 0.13, 0.10], null, 128),
        normalScale: new THREE.Vector2(0.28, 0.28), roughness: 0.80, metalness: 0.02,
      }),
      knuckle: new THREE.MeshStandardMaterial({
        color: ct ? 0x1a1f27 : 0x201712, roughness: 0.38, metalness: 0.18,
      }),
      cuff: new THREE.MeshStandardMaterial({
        color: ct ? 0x171c23 : 0x362316, roughness: 0.70, metalness: 0.06,
      }),
      accent: new THREE.MeshStandardMaterial({
        color: ct ? 0x4b74aa : 0x735236, roughness: 0.52, metalness: 0.15,
      }),
      watchCase: new THREE.MeshStandardMaterial({
        color: 0x22262e, roughness: 0.30, metalness: 0.68,
      }),
      watchDial: new THREE.MeshStandardMaterial({
        color: 0x122b33, emissive: 0x0a2026, emissiveIntensity: 0.45, roughness: 0.48, metalness: 0.12,
      }),
    };
  }
  return armMatCache[team];
}

// ----------------------------------------------------------------------
//  第一人称写实解剖手部 + 战术手套 + 肌肉小臂放样与骨骼关节系统
//  局部手部坐标系（未旋转前）：
//    原点 (0,0,0) = 腕关节中心；-Z = 沿手背向前延伸至指尖；
//    +Y = 手背（指节护甲朝上），-Y = 掌心（握持内侧朝下）；
//    side = +1 为右手（拇指/食指在 -X，小指在 +X），side = -1 为左手（拇指/食指在 +X，小指在 -X）；
//    手指关节 rotation.x = -curl 时自然向掌心(-Y)再向手腕(+Z)弯曲握拳。
// ----------------------------------------------------------------------
const handGeoCache = new Map();

// 沿任意轴向截面序列平滑放样（rings: [{ z, rx, ry, ox?, oy?, rzTwist? }] 或沿 Z/Y 轴）
function loftAlongZ(key, rings, segs = 16, modulate = null, vTile = 1) {
  if (key && handGeoCache.has(key)) return handGeoCache.get(key);
  const rows = rings.length, cols = segs + 1;
  const P = [], U = [], idx = [];
  const z0 = rings[0].z, z1 = rings[rows - 1].z, dz = Math.max(1e-4, Math.abs(z1 - z0));
  for (let j = 0; j < rows; j++) {
    const r = rings[j];
    const v = Math.abs(r.z - z0) / dz;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const th = u * Math.PI * 2;
      const ct = Math.cos(th), st = Math.sin(th); // th=0 -> +X, PI/2 -> +Y (手背), -PI/2 -> -Y (掌心)
      let rx = r.rx, ry = r.ry, ox = r.ox || 0, oy = r.oy || 0, oz = 0;
      if (modulate) {
        const md = modulate(th, v, r, j);
        if (md) {
          if (md.dr) { rx += md.dr; ry += md.dr; }
          if (md.drx) rx += md.drx;
          if (md.dry) ry += md.dry;
          if (md.ox) ox += md.ox;
          if (md.oy) oy += md.oy;
          if (md.oz) oz += md.oz;
        }
      }
      P.push(ox + ct * rx, oy + st * ry, r.z + oz);
      U.push(u, v * vTile);
    }
  }
  const flip = z1 < z0;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  // 两端封口
  const c0 = P.length / 3;
  P.push(rings[0].ox || 0, rings[0].oy || 0, rings[0].z); U.push(0.5, 0);
  for (let i = 0; i < segs; i++) idx.push(c0, flip ? i : i + 1, flip ? i + 1 : i);
  const c1 = P.length / 3, base = (rows - 1) * cols;
  P.push(rings[rows - 1].ox || 0, rings[rows - 1].oy || 0, rings[rows - 1].z); U.push(0.5, 1);
  for (let i = 0; i < segs; i++) idx.push(c1, flip ? base + i + 1 : base + i, flip ? base + i : base + i + 1);

  const geo = new THREE.BufferGeometry();
  geo.setIndex(idx);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.computeVertexNormals();
  geo.userData.shared = true;
  if (key) handGeoCache.set(key, geo);
  return geo;
}

function getPalmGeo(side) {
  const key = `palm|${side}`;
  if (handGeoCache.has(key)) return handGeoCache.get(key);
  // 解剖掌骨放样：椭圆形腕部 -> 掌中横向足弓微拱 -> 四指掌指关节（MCP）自然展开，食指侧略微前探
  return loftAlongZ(key, [
    { z: 0.32, rx: 1.04, ry: 0.72, ox: 0, oy: 0.02 },
    { z: -0.25, rx: 1.12, ry: 0.68, ox: -side * 0.03, oy: 0.02 },
    { z: -0.95, rx: 1.28, ry: 0.62, ox: -side * 0.05, oy: 0.04 },
    { z: -1.68, rx: 1.38, ry: 0.57, ox: -side * 0.04, oy: 0.05 },
    { z: -2.28, rx: 1.36, ry: 0.52, ox: -side * 0.02, oy: 0.03 },
    { z: -2.52, rx: 1.24, ry: 0.42, ox: -side * 0.02, oy: 0.01 },
  ], 18, (th, v) => {
    // 手背(+Y, sin>0)微拱肌腱起伏，掌心(-Y, sin<0)中央微凹形成真实掌窝，食指侧(-side*cos)略微前伸
    const st = Math.sin(th), ct = Math.cos(th);
    const archY = (1 - ct * ct) * (st > 0 ? 0.08 : 0.06) * Math.sin(v * Math.PI);
    const slantZ = (ct * side) * 0.14 * v; // 小指侧略靠后，食指侧略靠前
    return { oy: archY, oz: slantZ };
  });
}

function getPhalanxGeo(len, r0, r1) {
  const key = `phx|${len.toFixed(2)}|${r0.toFixed(2)}|${r1.toFixed(2)}`;
  if (handGeoCache.has(key)) return handGeoCache.get(key);
  // 指节几何：横向略宽于纵向（真实手指截面椭圆比 ~1.08:0.92），指腹(-Y)饱满微鼓，指背(+Y)平顺收窄
  return loftAlongZ(key, [
    { z: 0.06, rx: r0 * 0.92, ry: r0 * 0.84, oy: 0 },
    { z: -len * 0.22, rx: r0 * 1.04, ry: r0 * 0.93, oy: -0.015 },
    { z: -len * 0.58, rx: (r0 + r1) * 0.51, ry: (r0 + r1) * 0.46, oy: -0.02 },
    { z: -len * 0.88, rx: r1 * 0.98, ry: r1 * 0.88, oy: -0.01 },
    { z: -len * 1.03, rx: r1 * 0.72, ry: r1 * 0.64, oy: 0 },
  ], 12);
}

// 将枪身静态零件（排除移动弹匣 magGroup）按材质合并为极少 Draw Call
function compactGunStatic(gunGroup, magGroup) {
  const inMag = new Set();
  if (magGroup) magGroup.traverse(o => inMag.add(o));
  gunGroup.updateMatrixWorld(true);
  const invRoot = gunGroup.matrixWorld.clone().invert();
  const buckets = new Map();
  const toRemove = [];
  gunGroup.traverse(o => {
    if (!o.isMesh || inMag.has(o)) return;
    if (o.isSprite) return;
    toRemove.push(o);
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld).applyMatrix4(invRoot);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    let b = buckets.get(o.material);
    if (!b) buckets.set(o.material, b = { P: [], N: [], U: [] });
    for (let i = 0; i < p.count; i++) {
      b.P.push(p.getX(i), p.getY(i), p.getZ(i));
      b.N.push(n.getX(i), n.getY(i), n.getZ(i));
      b.U.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    g.dispose();
  });
  if (toRemove.length <= buckets.size) return [];
  for (const m of toRemove) m.parent?.remove(m);
  const created = [];
  for (const [mat, b] of buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2));
    geo.computeBoundingSphere();
    created.push(geo);
    gunGroup.add(new THREE.Mesh(geo, mat));
  }
  return created;
}

// 将手+小臂静态骨骼按材质合并为极少 Draw Call（每只手+前臂仅 4~6 个 Mesh，保持 120Hz 零负担）
function compactRigGroup(grp) {
  grp.updateMatrixWorld(true);
  const invRoot = grp.matrixWorld.clone().invert();
  const buckets = new Map();
  const toRemove = [];
  grp.traverse(o => {
    if (!o.isMesh) return;
    toRemove.push(o);
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld).applyMatrix4(invRoot);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    let b = buckets.get(o.material);
    if (!b) buckets.set(o.material, b = { P: [], N: [], U: [] });
    for (let i = 0; i < p.count; i++) {
      b.P.push(p.getX(i), p.getY(i), p.getZ(i));
      b.N.push(n.getX(i), n.getY(i), n.getZ(i));
      b.U.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    g.dispose();
  });
  grp.clear();
  for (const [mat, b] of buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2));
    geo.computeBoundingSphere();
    grp.add(new THREE.Mesh(geo, mat));
  }
  return grp;
}

const FINGER_SPECS = [
  // [xNorm (拇指侧=-1 .. 小指侧=+1), zKnuckle, [L1, L2, L3], [r0, r1, r2, r3]]
  [-0.96, -2.48, [1.14, 0.76, 0.54], [0.34, 0.29, 0.25, 0.20]], // 食指 Index
  [-0.32, -2.56, [1.26, 0.84, 0.58], [0.36, 0.31, 0.26, 0.21]], // 中指 Middle
  [0.33, -2.47, [1.16, 0.78, 0.54], [0.34, 0.29, 0.24, 0.20]],  // 无名指 Ring
  [0.94, -2.32, [0.92, 0.62, 0.46], [0.29, 0.25, 0.21, 0.17]],  // 小指 Little
];

// 构建解剖级手掌 + 15 节可动指骨 + 肌肉小臂/战术袖口与腕表
function buildTacticalArmRig(mats, side, pose) {
  const root = new THREE.Group();
  const fingerless = !mats.ct; // T 阵营采用 CS2 经典半指战术皮手套 + 真实裸露手指与肌肉小臂，CT 采用全指双拼战术专业手套

  // ---------------- 1. 腕部连接与解剖手掌 ----------------
  const hand = new THREE.Group();
  hand.position.copy(pose.pos);
  hand.rotation.order = pose.order || 'XYZ';
  hand.rotation.set(pose.rot[0], pose.rot[1], pose.rot[2]);
  root.add(hand);

  // 手掌主体与掌心防滑内衬垫
  hand.add(new THREE.Mesh(getPalmGeo(side), mats.gloveBack));
  const palmPad = new THREE.Mesh(RBoxGeo(2.15, 0.34, 1.92, 1, 0.16), mats.glovePalm);
  palmPad.position.set(-side * 0.04, -0.44, -1.36);
  hand.add(palmPad);

  // 大鱼际肌（Thenar Eminence：拇指根部饱满肌肉隆起，消除拇指生硬插接感）与小鱼际垫
  const thenar = new THREE.Mesh(SphGeo(0.68, 10, 8), mats.glovePalm);
  thenar.scale.set(0.95, 0.72, 1.42);
  thenar.position.set(-side * 0.76, -0.32, -1.02);
  thenar.rotation.set(0.15, side * 0.32, 0);
  hand.add(thenar);

  const hypothenar = new THREE.Mesh(SphGeo(0.52, 8, 7), mats.glovePalm);
  hypothenar.scale.set(0.75, 0.68, 1.55);
  hypothenar.position.set(side * 0.86, -0.28, -1.18);
  hand.add(hypothenar);

  // 手背贴合式低剖面护甲板（自然嵌入掌背流线，不再突兀鼓出圆球）
  const guardPlate = new THREE.Mesh(RBoxGeo(2.26, 0.16, 1.05, 1, 0.08), mats.knuckle);
  guardPlate.position.set(0, 0.44, -1.90);
  guardPlate.rotation.set(0.06, -side * 0.04, 0);
  hand.add(guardPlate);

  // 手套腕部魔术贴收口箍带与扣具
  const wristStrap = new THREE.Mesh(loftAlongZ('wstrap', [
    { z: 0.62, rx: 1.15, ry: 0.82 },
    { z: -0.02, rx: 1.10, ry: 0.76 },
  ], 16), mats.cuff);
  hand.add(wristStrap);
  const velcroTab = new THREE.Mesh(RBoxGeo(1.35, 0.16, 0.44, 1, 0.06), mats.accent);
  velcroTab.position.set(side * 0.22, 0.74, 0.28);
  velcroTab.rotation.z = -side * 0.10;
  hand.add(velcroTab);

  // ---------------- 2. 四根三节铰接手指（MCP -> PIP -> DIP）----------------
  const fCurls = pose.fingers;
  for (let f = 0; f < 4; f++) {
    const [xN, zK, lens, rads] = FINGER_SPECS[f];
    const fc = fCurls[f] || [0.8, 0.9, 0.6, 0];
    const xPos = side * xN;

    // 低剖面贴合 MCP 指节护垫
    const dome = new THREE.Mesh(SphGeo(rads[0] * 0.98, 8, 6), mats.knuckle);
    dome.scale.set(1.02, 0.42, 1.10);
    dome.position.set(xPos, 0.44, zK + 0.16);
    hand.add(dome);

    // 近节指骨（Proximal Phalanx）
    const p1 = new THREE.Group();
    p1.position.set(xPos, 0.04, zK);
    p1.rotation.order = 'YXZ';
    p1.rotation.y = (fc[3] || 0) * -side;
    p1.rotation.x = -fc[0];
    hand.add(p1);

    if (fingerless) {
      // 半指皮手套：近节根部保留皮革切口包边，前半截露出真实人类皮肤手指
      p1.add(new THREE.Mesh(getPhalanxGeo(lens[0] * 0.48, rads[0] * 1.07, rads[0] * 1.01), mats.gloveBack));
      const bare1 = new THREE.Mesh(getPhalanxGeo(lens[0] * 0.62, rads[0] * 0.97, rads[1]), mats.skin);
      bare1.position.z = -lens[0] * 0.40;
      p1.add(bare1);
    } else {
      p1.add(new THREE.Mesh(getPhalanxGeo(lens[0], rads[0], rads[1]), mats.gloveBack));
      // CT 手套指背橡胶防撞条与指腹防滑层
      const rib = new THREE.Mesh(RBoxGeo(rads[0] * 1.15, 0.10, lens[0] * 0.52, 1, 0.04), mats.knuckle);
      rib.position.set(0, rads[0] * 0.78, -lens[0] * 0.48);
      p1.add(rib);
      const pad1 = new THREE.Mesh(RBoxGeo(rads[0] * 1.3, 0.10, lens[0] * 0.68, 1, 0.04), mats.glovePalm);
      pad1.position.set(0, -rads[0] * 0.74, -lens[0] * 0.50);
      p1.add(pad1);
    }

    // 中节指骨（Middle Phalanx）
    const p2 = new THREE.Group();
    p2.position.set(0, 0, -lens[0]);
    p2.rotation.x = -fc[1];
    p1.add(p2);
    const j2 = new THREE.Mesh(SphGeo(rads[1] * 0.90, 8, 6), fingerless ? mats.skin : mats.gloveBack);
    p2.add(j2);
    p2.add(new THREE.Mesh(getPhalanxGeo(lens[1], rads[1], rads[2]), fingerless ? mats.skin : mats.gloveBack));
    if (!fingerless) {
      const pad2 = new THREE.Mesh(RBoxGeo(rads[1] * 1.25, 0.09, lens[1] * 0.66, 1, 0.04), mats.glovePalm);
      pad2.position.set(0, -rads[1] * 0.72, -lens[1] * 0.50);
      p2.add(pad2);
    }

    // 远节指骨与指尖（Distal Phalanx + Fingertip / Nail）
    const p3 = new THREE.Group();
    p3.position.set(0, 0, -lens[1]);
    p3.rotation.x = -fc[2];
    p2.add(p3);
    p3.add(new THREE.Mesh(SphGeo(rads[2] * 0.88, 7, 6), fingerless ? mats.skin : mats.gloveBack));
    p3.add(new THREE.Mesh(getPhalanxGeo(lens[2], rads[2], rads[3]), fingerless ? mats.skin : mats.glovePalm));
    if (fingerless) {
      const nail = new THREE.Mesh(RBoxGeo(rads[3] * 1.35, 0.05, lens[2] * 0.48, 1, 0.02), mats.nail);
      nail.position.set(0, rads[3] * 0.62, -lens[2] * 0.62);
      nail.rotation.x = 0.08;
      p3.add(nail);
    }
  }

  // ---------------- 3. 三节对生拇指（CMC 掌骨 -> MCP 近节 -> IP 远节）----------------
  const tc = pose.thumb || { rot: [-0.35, 0.55, -0.55], mcp: 0.35, ip: 0.42 };
  const thCmc = new THREE.Group();
  thCmc.position.set(-side * 0.96, -0.16, -0.76);
  thCmc.rotation.order = 'YXZ';
  thCmc.rotation.set(tc.rot[0], tc.rot[1] * side, tc.rot[2] * side);
  hand.add(thCmc);

  thCmc.add(new THREE.Mesh(getPhalanxGeo(1.12, 0.42, 0.35), mats.gloveBack));
  const thMcp = new THREE.Group();
  thMcp.position.set(0, 0, -1.10);
  thMcp.rotation.x = -tc.mcp;
  thCmc.add(thMcp);
  thMcp.add(new THREE.Mesh(SphGeo(0.32, 8, 6), fingerless ? mats.skin : mats.gloveBack));
  thMcp.add(new THREE.Mesh(getPhalanxGeo(0.88, 0.34, 0.29), fingerless ? mats.skin : mats.gloveBack));

  const thIp = new THREE.Group();
  thIp.position.set(0, 0, -0.86);
  thIp.rotation.x = -tc.ip;
  thMcp.add(thIp);
  thIp.add(new THREE.Mesh(SphGeo(0.27, 7, 6), fingerless ? mats.skin : mats.gloveBack));
  thIp.add(new THREE.Mesh(getPhalanxGeo(0.68, 0.28, 0.22), fingerless ? mats.skin : mats.glovePalm));
  if (fingerless) {
    const tNail = new THREE.Mesh(RBoxGeo(0.32, 0.05, 0.32, 1, 0.02), mats.nail);
    tNail.position.set(0, 0.16, -0.42);
    thIp.add(tNail);
  }

  // ---------------- 4. 写实肌肉前臂 / 战术作战袖与左腕战术腕表 ----------------
  // 计算手腕后端连接点（手掌局部 z = +0.42 变换到枪械空间）至肘部起点 elbow 的精确向量与手背上方向对齐
  hand.updateMatrixWorld(true);
  const wristWorld = new THREE.Vector3(0, 0.02, 0.38).applyMatrix4(hand.matrix);
  const dorsalDir = new THREE.Vector3(0, 1, 0).transformDirection(hand.matrix);
  const elbow = pose.elbow;
  const armVec = new THREE.Vector3().subVectors(elbow, wristWorld);
  const armLen = Math.max(4, armVec.length());

  const foreGrp = new THREE.Group();
  foreGrp.position.copy(wristWorld);
  // 让前臂局部 +Z 指向肘部，且局部 +Y 与手背法线平滑过渡（真实桡尺骨旋前/旋后解剖连续性，绝不拧麻花）
  const zAxis = armVec.clone().divideScalar(armLen);
  let yAxis = dorsalDir.clone().addScaledVector(zAxis, -dorsalDir.dot(zAxis));
  if (yAxis.lengthSq() < 1e-4) yAxis.set(0, 1, 0);
  else yAxis.normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  yAxis.crossVectors(zAxis, xAxis).normalize();
  const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  foreGrp.quaternion.setFromRotationMatrix(basis);
  root.add(foreGrp);

  if (mats.ct) {
    // CT：内衬袖口伸入手套腕箍内部（大角度屈腕也绝不露缝），腕部露出魔术贴与战术腕表后再衔接迷彩长袖
    const wristGap = side === -1 ? 1.48 : 0.72;
    const underSleeve = loftAlongZ(`ct_under|${side}`, [
      { z: -0.22, rx: 0.92, ry: 0.65 },
      { z: 0.18, rx: 1.06, ry: 0.76 },
      { z: wristGap + 0.22, rx: 1.20, ry: 0.90 },
    ], 14);
    foreGrp.add(new THREE.Mesh(underSleeve, mats.cuff));
    const sleeveGeo = loftAlongZ(`ct_slv|${side}|${armLen.toFixed(1)}`, [
      { z: wristGap, rx: 1.32, ry: 1.02 },
      { z: wristGap + 0.55, rx: 1.44, ry: 1.14 },
      { z: armLen * 0.32, rx: 1.68, ry: 1.46, oy: -0.06 },
      { z: armLen * 0.65, rx: 1.94, ry: 1.76, oy: -0.10 },
      { z: armLen, rx: 2.08, ry: 1.92, oy: -0.12 },
    ], 16, (th, v) => ({ dr: Math.sin(th * 5 + v * 12) * 0.045 * Math.sin(v * Math.PI) }), 2.4);
    foreGrp.add(new THREE.Mesh(sleeveGeo, mats.sleeve));
  } else {
    // T：手腕根部圆滑探入皮手套护腕内部（屈腕无缝），向后过渡至饱满肱桡肌与挽起袖口
    const skinEnd = Math.min(armLen * 0.58, 11.2);
    const bareGeo = loftAlongZ(`t_bare|${skinEnd.toFixed(1)}`, [
      { z: -0.24, rx: 0.90, ry: 0.64 },
      { z: 0.20, rx: 1.04, ry: 0.75 },
      { z: 1.30, rx: 1.13, ry: 0.86 },
      { z: skinEnd * 0.38, rx: 1.42, ry: 1.22, oy: -0.05 },
      { z: skinEnd * 0.74, rx: 1.68, ry: 1.50, oy: -0.08 },
      { z: skinEnd, rx: 1.72, ry: 1.56, oy: -0.08 },
    ], 16, (th, v) => {
      const br = Math.exp(-Math.pow((v - 0.68) * 3.2, 2)) * Math.max(0, Math.sin(th - side * 0.6)) * 0.11;
      return { dr: br };
    });
    foreGrp.add(new THREE.Mesh(bareGeo, mats.skin));

    const rollGeo = loftAlongZ(`t_roll|${armLen.toFixed(1)}`, [
      { z: skinEnd - 0.35, rx: 1.84, ry: 1.68, oy: -0.08 },
      { z: skinEnd + 0.55, rx: 2.04, ry: 1.88, oy: -0.09 },
      { z: skinEnd + 1.85, rx: 1.98, ry: 1.82, oy: -0.09 },
      { z: skinEnd + 2.40, rx: 1.88, ry: 1.74, oy: -0.10 },
      { z: armLen, rx: 2.08, ry: 1.92, oy: -0.12 },
    ], 16, (th, v) => ({ dr: Math.sin(th * 6 + v * 9) * 0.05 }), 1.8);
    foreGrp.add(new THREE.Mesh(rollGeo, mats.sleeve));
  }

  // 左手腕佩戴战术计时腕表（自动朝向玩家镜头一侧，无论正握或反托护木均可清晰看到表盘）
  if (side === -1) {
    const band = new THREE.Mesh(loftAlongZ('watch_band', [
      { z: 0.52, rx: 1.18, ry: 0.88 },
      { z: 1.22, rx: 1.22, ry: 0.92 },
    ], 16), mats.cuff);
    foreGrp.add(band);
    const camDirLocal = new THREE.Vector3(-0.35, 0.88, 0.32).applyQuaternion(foreGrp.quaternion.clone().invert());
    const ang = Math.atan2(camDirLocal.y, camDirLocal.x);
    const wx = Math.cos(ang) * 1.12, wy = Math.sin(ang) * 0.86;
    const wCase = new THREE.Mesh(CylGeo(0.60, 0.64, 0.26, 14), mats.watchCase);
    wCase.position.set(wx, wy, 0.88);
    wCase.rotation.z = ang - Math.PI / 2;
    foreGrp.add(wCase);
    const wDial = new THREE.Mesh(CylGeo(0.46, 0.46, 0.28, 14), mats.watchDial);
    wDial.position.copy(wCase.position);
    wDial.rotation.copy(wCase.rotation);
    foreGrp.add(wDial);
  }

  return compactRigGroup(root);
}

// 针对每类武器的真实人体工学双手握持姿态表
function resolveWeaponHandPoses(w, gun) {
  const model = w.model;
  // 默认右手扳机握把姿态：食指精准落入扳机护圈轻搭扳机（绝不穿出枪身左侧），中/无名/小指紧密环抱握把前缘
  const stdTriggerFingers = [
    [0.52, 1.22, 0.98, -0.06], // 食指弯曲扣入扳机护圈内侧（不穿出枪身左壁）
    [1.30, 1.46, 1.08, 0.0],   // 中指紧贴护圈下方环抱握把
    [1.38, 1.50, 1.12, 0.03],  // 无名指环抱握把中段
    [1.46, 1.54, 1.15, 0.06],  // 小指收紧握把下缘
  ];
  const stdTriggerThumb = { rot: [-0.42, 0.62, -0.58], mcp: 0.38, ip: 0.36 };

  // 1) 刀具（单右手持握：爪子刀反握食指穿环，其余名刀正握斜抱刀柄）
  if (w.slot === 'knife') {
    if (model === 'karambit') {
      return {
        right: {
          pos: new THREE.Vector3(0.76, 0.15, 1.65),
          rot: [-0.14, 0.18, -Math.PI / 2],
          elbow: new THREE.Vector3(7.5, -8.5, 20),
          fingers: [
            [0.88, 1.18, 0.85, -0.14], // 食指穿过顶部安全指环
            [1.32, 1.46, 1.08, 0.0],
            [1.38, 1.50, 1.12, 0.03],
            [1.45, 1.52, 1.14, 0.06],
          ],
          thumb: { rot: [-0.30, 0.58, -0.45], mcp: 0.45, ip: 0.48 },
        },
        left: null,
      };
    }
    return {
      right: {
        // 正握刀柄（刀柄沿 Z 轴 z=-1.8..+3.0）：手掌紧贴刀柄中段，四指自下而上完整包拢刀柄，拇指按压护手后缘
        pos: new THREE.Vector3(0.84, -0.22, 1.82),
        rot: [-0.52, 0.24, -1.36],
        elbow: new THREE.Vector3(7.4, -8.2, 19),
        fingers: [
          [1.22, 1.42, 1.06, -0.04],
          [1.30, 1.46, 1.10, 0.0],
          [1.38, 1.50, 1.14, 0.03],
          [1.45, 1.52, 1.16, 0.06],
        ],
        thumb: { rot: [-0.18, 0.42, -0.36], mcp: 0.28, ip: 0.32 },
      },
      left: null,
    };
  }

  // 2) 投掷物（右手托持雷体/瓶身外周绝不穿模，四指与拇指沿球体/圆柱外表面贴合环抱）
  if (w.slot === 'grenade') {
    const rOff = model === 'he' ? 1.66 : model === 'molotov' ? 1.46 : 1.32;
    const c = model === 'he' ? 0.82 : 0.98;
    return {
      right: {
        pos: new THREE.Vector3(rOff, -0.55, 1.98),
        rot: [-0.18, 0.30, -1.42],
        elbow: new THREE.Vector3(7.6, -8.4, 19),
        fingers: [
          [c * 0.88, c * 1.00, 0.58, -0.06],
          [c * 0.96, c * 1.06, 0.64, 0.0],
          [c * 1.02, c * 1.08, 0.68, 0.03],
          [c * 1.06, c * 1.12, 0.72, 0.05],
        ],
        thumb: { rot: [-0.28, 0.30, -0.44], mcp: 0.24, ip: 0.22 },
      },
      left: null,
    };
  }

  // 3) C4 炸弹（双手左右对称夹持炸弹两侧边缘，拇指搭在顶面两侧，完全露出密码盘、屏幕与三色引线）
  if (w.slot === 'c4') {
    const c4Fingers = [
      [1.02, 1.20, 0.78, -0.04],
      [1.08, 1.24, 0.80, 0.0],
      [1.12, 1.26, 0.82, 0.03],
      [1.16, 1.28, 0.84, 0.06],
    ];
    return {
      right: {
        pos: new THREE.Vector3(2.68, -0.35, 1.95),
        rot: [-0.24, 0.16, -1.32],
        elbow: new THREE.Vector3(8.8, -8.4, 18),
        fingers: c4Fingers,
        thumb: { rot: [-0.32, 0.52, -0.42], mcp: 0.28, ip: 0.26 },
      },
      left: {
        pos: new THREE.Vector3(-2.68, -0.35, 1.95),
        rot: [-0.24, -0.16, 1.32],
        elbow: new THREE.Vector3(-10.2, -8.6, 17),
        fingers: c4Fingers,
        thumb: { rot: [-0.32, 0.52, -0.42], mcp: 0.28, ip: 0.26 },
      },
    };
  }

  // 4) 手枪与紧凑冲锋枪（CS2 标准双手双拇指朝前现代战术握姿：左手紧贴包覆右手手指外侧，左拇指沿套筒座左侧平伸朝前）
  if (w.slot === 'secondary' || model === 'smgCompact') {
    const gz = model === 'smgCompact' ? -0.4 : 1.2;
    const gy = model === 'smgCompact' ? -0.8 : -0.5;
    return {
      right: {
        pos: new THREE.Vector3(0.92, gy - 0.15, gz + 2.05),
        rot: [-0.22, 0.14, -Math.PI / 2],
        elbow: new THREE.Vector3(6.8, -8.8, 22),
        fingers: stdTriggerFingers,
        thumb: stdTriggerThumb,
      },
      left: {
        pos: new THREE.Vector3(-0.92, gy - 0.38, gz + 1.78),
        rot: [-0.20, -0.26, 1.44],
        elbow: new THREE.Vector3(-11.4, -9.2, 18.5),
        fingers: [
          [1.24, 1.40, 1.02, -0.04],
          [1.30, 1.44, 1.06, 0.0],
          [1.36, 1.48, 1.08, 0.03],
          [1.42, 1.50, 1.10, 0.06],
        ],
        thumb: { rot: [-0.06, 0.28, -0.22], mcp: 0.10, ip: 0.08 },
      },
    };
  }

  // 5) 步枪 / 狙击枪 / MP9（右手握持各自精确位置的握把；左手 C-Clamp 托护木或握垂直前握把）
  const gripZ = model === 'bullpup' ? -2.0 : (model === 'm4' || model === 'm4s') ? 1.4 : (model === 'awp' || model === 'scout') ? 1.5 : 0.6;
  const gripY = (model === 'awp' || model === 'scout' || model === 'smg') ? -0.6 : -0.4;
  const rightPose = {
    pos: new THREE.Vector3(0.94, gripY - 0.12, gripZ + 2.08),
    rot: [-0.26, 0.14, -Math.PI / 2],
    elbow: new THREE.Vector3(6.8, -9.2, 22),
    fingers: stdTriggerFingers,
    thumb: stdTriggerThumb,
  };

  if (model === 'smg') {
    // MP9 带有前垂直小握把 (0, 0.2, -8)：左手竖直环抱前握把
    return {
      right: rightPose,
      left: {
        pos: new THREE.Vector3(-0.88, -0.15, -6.05),
        rot: [-0.12, -0.16, Math.PI / 2],
        elbow: new THREE.Vector3(-10.5, -10.2, 15),
        fingers: [
          [1.22, 1.38, 0.98, -0.04],
          [1.28, 1.44, 1.04, 0.0],
          [1.34, 1.48, 1.08, 0.03],
          [1.40, 1.50, 1.10, 0.05],
        ],
        thumb: { rot: [-0.22, 0.48, -0.38], mcp: 0.28, ip: 0.25 },
      },
    };
  }

  // 标准步枪与狙击枪护木 C-Clamp 战术托持：左肘自屏幕左下外侧斜向伸入，露出腕表与手套袖口，左拇指清晰抵在护木左侧朝前
  const lh = gun.leftHand;
  const hgY = (model === 'm4' || model === 'm4s') ? 2.25 : (model === 'awp' || model === 'scout') ? 1.15 : model === 'bullpup' ? 1.25 : 1.45;
  const wideHg = (model === 'awp' || model === 'scout' || model === 'm4' || model === 'm4s');
  const c = wideHg ? 1.05 : 1.15;
  return {
    right: rightPose,
    left: {
      order: 'YXZ',
      pos: new THREE.Vector3(wideHg ? -1.52 : -1.38, hgY - 0.38, lh.z + 1.05),
      rot: [0.16, -0.92, 2.28],
      elbow: new THREE.Vector3(-15.6, -8.8, 11.5),
      fingers: [
        [c * 0.96, c * 1.14, 0.76, -0.05],
        [c * 1.04, c * 1.18, 0.80, 0.0],
        [c * 1.08, c * 1.22, 0.82, 0.03],
        [c * 1.14, c * 1.24, 0.84, 0.06],
      ],
      thumb: { rot: [0.22, 0.46, -0.62], mcp: 0.16, ip: 0.12 },
    },
  };
}

const _worldGunQueue = [
  () => { getArmMats('CT'); getArmMats('T'); },
  ['glock', 'fade'], ['usp', 'killconfirmed'], ['deagle', 'printstream'],
  ['ak47', 'bloodsport'], ['m4a4', 'howl'], ['m4a1s', 'printstream'], ['awp', 'wildfire'],
  ['karambit', 'fade'], ['hegrenade', ''], ['smokegrenade', ''], ['flashbang', ''], ['molotov', ''], ['incgrenade', ''], ['c4', ''],
];
let _worldGunWarmIdx = 0;
export function warmupWorldGuns() {
  for (const item of _worldGunQueue) {
    if (typeof item === 'function') item();
    else buildWorldGun(item[0], item[1]);
  }
  _worldGunWarmIdx = _worldGunQueue.length;
}
export function warmupWorldGunsStep() {
  if (_worldGunWarmIdx >= _worldGunQueue.length) return true;
  const item = _worldGunQueue[_worldGunWarmIdx++];
  if (typeof item === 'function') item();
  else buildWorldGun(item[0], item[1]);
  return _worldGunWarmIdx >= _worldGunQueue.length;
}

// ---------------- 第一人称视图模型 ----------------
export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 400);
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x4a3f30, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.6); sun.position.set(-3, 6, 2); this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xd6e6ff, 0.85); fill.position.set(5, 3, 6); this.scene.add(fill);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.holder = new THREE.Group(); this.root.add(this.holder);
    this.team = 'CT';
    this.id = null;
    this.finish = 'vanilla';
    this.t = 0;
    this.drawT = 1; this.reloadT = -1; this.reloadDur = 1; this.inspectT = -1;
    this.kick = 0; this.kickRot = 0; this.swayX = 0; this.swayY = 0; this.bob = 0; this.knifeT = -1; this.knifeHeavy = false;
    this.throwT = -1; this.pinT = -1;
    this.flashTex = flashStar();
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, color: 0xffd28a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.flash.scale.set(9, 9, 9); this.flash.visible = false; this.flash.renderOrder = 10;
    this.flashT = 0;
    this.light = new THREE.PointLight(0xffb060, 0, 60, 2); this.root.add(this.light);
    this.visible = true;
    this._muzzleTmp = new THREE.Vector3();
  }

  setTeam(team) { if (this.team !== team) { this.team = team; const id = this.id; this.id = null; if (id) this.setWeapon(id, false, this.finish); } }

  initEnv(renderer, skyTex, sharedEnvTex = null) {
    if (sharedEnvTex) {
      this.scene.environment = sharedEnvTex;
      this.scene.environmentIntensity = 0.92;
      return;
    }
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })));
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: 0x9a8058 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -20; env.add(ground);
    const sunM = new THREE.Mesh(new THREE.SphereGeometry(10, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    sunM.position.set(-40, 70, 30); env.add(sunM);
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(env, 0.02).texture;
    this.scene.environmentIntensity = 0.92;
    pm.dispose();
  }

  setWeapon(id, draw = true, finish = this.finish) {
    const w = id ? WEAPONS[id] : null;
    const skinable = w && (w.slot === 'knife' || w.slot === 'primary' || w.slot === 'secondary');
    const fin = skinable ? (finish || 'vanilla') : '';
    if (this.id === id && this._activeFin === fin) return;
    this.id = id;
    this.finish = finish || this.finish;
    this._activeFin = fin;
    if (this._armMeshes?.length) {
      for (const g0 of this._armMeshes) g0.dispose();
      this._armMeshes.length = 0;
    } else this._armMeshes = [];
    this.holder.clear();
    this.leftArm = null;
    this.reloadT = -1; this.inspectT = -1; this.knifeT = -1; this.throwT = -1;
    if (!id || !w) return;
    const gun = buildGun(w.model, fin);
    this.gun = gun;
    if (!gun.knifeMeta) {
      const mergedGeos = compactGunStatic(gun.group, gun.mag);
      for (const g0 of mergedGeos) this._armMeshes.push(g0);
    }
    const pistol = w.slot === 'secondary' || w.model === 'smgCompact';
    const c4 = w.slot === 'c4';
    const nade = w.slot === 'grenade';
    const knife = w.slot === 'knife';
    this.base = knife
      ? (w.model === 'karambit' ? new THREE.Vector3(7.0, -6.7, -16.6) : new THREE.Vector3(6.8, -5.9, -16.8))
      : c4 ? new THREE.Vector3(5.0, -5.6, -17.4)
      : nade ? new THREE.Vector3(7.0, -6.1, -17.4)
      : pistol ? new THREE.Vector3(7.8, -8.0, -20.8) : new THREE.Vector3(8.6, -9.2, -20.5);
    this.baseRot = knife
      ? (w.model === 'karambit' ? new THREE.Euler(0.22, 0.36, 0.12) : new THREE.Euler(0.28, 0.40, 0.10))
      : c4 ? new THREE.Euler(0.32, 0.16, 0.02)
      : nade ? new THREE.Euler(0.10, 0.24, 0.04)
      : new THREE.Euler(0.02, 0.04, 0);
    this.holder.add(gun.group);
    gun.group.add(this.flash);
    this.flash.position.copy(gun.muzzle);

    const mats = getArmMats(this.team);
    const poses = resolveWeaponHandPoses(w, gun);
    const trackArm = (rig) => {
      rig.traverse(o => { if (o.isMesh && o.geometry && !o.geometry.userData?.shared) this._armMeshes.push(o.geometry); });
      return rig;
    };
    if (poses.right) gun.group.add(trackArm(buildTacticalArmRig(mats, 1, poses.right)));
    if (poses.left) {
      this.leftArm = trackArm(buildTacticalArmRig(mats, -1, poses.left));
      this._leftMagDelta = new THREE.Vector3().subVectors(gun.mag.position, poses.left.pos);
      gun.group.add(this.leftArm);
    }
    if (draw) this.drawT = 0; else this.drawT = 1;
    this.drawDur = knife ? (w.model === 'butterfly' || w.model === 'm9' ? 0.68 : 0.58) : w.slot === 'primary' ? 0.9 : 0.6;
  }

  fire() {
    const w = WEAPONS[this.id]; if (!w) return;
    const strong = w.dmg > 60 ? 2.2 : w.slot === 'primary' ? 1 : 0.8;
    this.kick = Math.min(this.kick + 1.4 * strong, 4);
    this.kickRot = Math.min(this.kickRot + 0.06 * strong, 0.25);
    if (!w.silenced) { this.flash.visible = true; this.flashT = 0.045; this.flash.material.rotation = Math.random() * 6; const s = 6 + Math.random() * 5; this.flash.scale.set(s, s, s); this.light.intensity = 40; }
    this.inspectT = -1;
  }
  reload(dur) { this.reloadT = 0; this.reloadDur = dur; this.inspectT = -1; }
  inspect() { if (this.reloadT < 0 && this.drawT >= 1) this.inspectT = 0; }
  knife(heavy) { this.knifeT = 0; this.knifeHeavy = heavy; this.slashAlt = !this.slashAlt; this.inspectT = -1; }
  throwAnim() { this.throwT = 0; }

  update(dt, s) {
    this.t += dt;
    if (!this.id || !this.gun) return;
    const g = this.gun.group;
    const km = this.gun.knifeMeta;
    let px = this.base.x, py = this.base.y, pz = this.base.z;
    let rx = this.baseRot.x, ry = this.baseRot.y, rz = this.baseRot.z;

    // 重置刀具特技关节
    if (km) {
      km.spinPivot.rotation.set(0, 0, 0);
      km.spinPivot.position.y = km.kind === 'karambit' ? 1.7 : km.kind === 'skeleton' ? 0.25 : 0;
      if (km.pivA) { km.pivA.rotation.set(0, 0, 0); km.pivB.rotation.set(0, 0, 0); }
    }

    // 移动晃动（bob）
    const sp = Math.min(1, s.speed / 250);
    if (s.onGround) this.bob += dt * (6 + sp * 5) * (sp > 0.05 ? 1 : 0.2);
    const bobA = s.onGround ? sp : 0.1;
    px += Math.sin(this.bob) * 0.45 * bobA;
    py += -Math.abs(Math.cos(this.bob)) * 0.35 * bobA + Math.sin(this.t * 1.6) * 0.06;
    if (!s.onGround) py += Math.max(-1.2, Math.min(1.2, -s.vy / 300));
    // 鼠标惯性（基于帧率无关角速度与指数阻尼平滑，消除蓝牙鼠标/高刷帧间包数波动造成的枪模微颤）
    const invDt = 1 / Math.max(0.004, dt);
    const tx = Math.max(-1.5, Math.min(1.5, -s.mouseDX * invDt * 0.00022));
    const ty = Math.max(-1.5, Math.min(1.5, s.mouseDY * invDt * 0.00022));
    const kSway = 1 - Math.exp(-dt * 14);
    this.swayX += (tx - this.swayX) * kSway;
    this.swayY += (ty - this.swayY) * kSway;
    px += this.swayX; py += this.swayY; ry += this.swayX * 0.04; rx += this.swayY * 0.03;
    py -= s.duck * 0.4;

    // 后坐
    this.kick = Math.max(0, this.kick - dt * 22 * (0.4 + this.kick * 0.3));
    this.kickRot = Math.max(0, this.kickRot - dt * 1.6);
    pz += this.kick; rx += this.kickRot; py += this.kick * 0.1;

    // 拔枪 / CS2 切刀特技动画
    if (this.drawT < 1) {
      this.drawT = Math.min(1, this.drawT + dt / this.drawDur);
      const t = this.drawT;
      const e = 1 - Math.pow(1 - t, 3);
      if (km) {
        if (km.kind === 'karambit' || km.kind === 'skeleton') {
          // 绕食指/中央指环高速旋转一周入掌
          py -= (1 - e) * 6; px += (1 - e) * 2;
          km.spinPivot.rotation.x = -(1 - e) * Math.PI * 2;
          rz += Math.sin(t * Math.PI) * 0.35;
        } else if (km.kind === 'butterfly') {
          // 蝴蝶刀：双柄从闭合(-PI)扇形甩开到握持位(0)
          py -= (1 - e) * 5;
          const swing = (1 - e) * Math.PI + Math.sin(t * Math.PI * 2) * 0.35 * (1 - t);
          km.pivA.rotation.x = swing;
          km.pivB.rotation.x = -swing;
          km.spinPivot.rotation.x = (1 - e) * 1.1;
          ry += Math.sin(t * Math.PI) * 0.45;
        } else if (km.kind === 'm9' || km.kind === 'bayonet') {
          // M9 / 刺刀：空中翻转一周落入掌心
          py -= (1 - e) * 7 + Math.sin(t * Math.PI) * -2.2;
          km.spinPivot.position.y = Math.sin(t * Math.PI) * 2.8;
          km.spinPivot.rotation.x = -(1 - e) * Math.PI * 2;
          rz += (1 - e) * 0.5;
        } else if (km.kind === 'kukri') {
          // 廓尔喀刀：重刃上扬劈落定格
          py -= (1 - e) * 8; rx += Math.sin(t * Math.PI) * 0.7 - (1 - e) * 0.8;
          ry -= (1 - e) * 0.6;
        } else {
          py -= (1 - e) * 9; rx -= (1 - e) * 0.85; rz += (1 - e) * 0.4;
        }
      } else {
        py -= (1 - e) * 10; rx -= (1 - e) * 0.9; rz += (1 - e) * 0.4;
      }
    }

    // 换弹（弹匣与左手协同动作：左手离开护木抓住弹匣拔出 -> 探入弹药袋取新匣装入 -> 拉栓复位）
    const mag = this.gun.mag;
    const magBase = mag.userData.base || (mag.userData.base = mag.position.clone());
    mag.position.copy(magBase);
    mag.visible = true;
    if (this.leftArm) {
      this.leftArm.position.set(0, 0, 0);
      this.leftArm.rotation.set(0, 0, 0);
    }
    if (this.reloadT >= 0) {
      this.reloadT += dt;
      const t = this.reloadT / this.reloadDur;
      if (t >= 1) this.reloadT = -1;
      else {
        const tilt = Math.sin(Math.min(1, t * 1.2) * Math.PI);
        rz += tilt * 0.55; rx += tilt * 0.25; py -= tilt * 1.6; px -= tilt * 1.2;
        let magDrop = 0;
        if (t > 0.15 && t < 0.35) magDrop = (t - 0.15) / 0.2 * 14;
        else if (t >= 0.35 && t < 0.5) { mag.visible = false; magDrop = 14; }
        else if (t >= 0.5 && t < 0.68) magDrop = (1 - (t - 0.5) / 0.18) * 10;
        mag.position.y -= magDrop;
        if (t > 0.78 && t < 0.9) pz += Math.sin((t - 0.78) / 0.12 * Math.PI) * 1.4;

        if (this.leftArm && this._leftMagDelta) {
          const d = this._leftMagDelta;
          let reach = 0, boltPull = 0;
          if (t < 0.15) reach = t / 0.15;
          else if (t < 0.68) reach = 1;
          else if (t < 0.78) reach = 1 - (t - 0.68) / 0.10;
          if (t >= 0.76 && t < 0.92) boltPull = Math.sin(((t - 0.76) / 0.16) * Math.PI);
          const sm = reach * reach * (3 - 2 * reach);
          this.leftArm.position.set(
            d.x * 0.65 * sm + boltPull * 0.6,
            (d.y - 2.2 - magDrop) * sm + boltPull * 1.4,
            d.z * sm + boltPull * 4.2
          );
        }
      }
    }

    // 检视（F 键：CS2 各款名刀专属转刀 / 扇柄检视）
    if (this.inspectT >= 0) {
      const dur = km ? (km.kind === 'karambit' || km.kind === 'skeleton' ? 2.4 : km.kind === 'butterfly' ? 3.2 : 3.6) : 4.5;
      this.inspectT += dt;
      const t = this.inspectT / dur;
      if (t >= 1) this.inspectT = -1;
      else if (km && (km.kind === 'karambit' || km.kind === 'skeleton')) {
        // 爪子刀 / 骷髅匕首：绕指环连续炫技旋转两周 + 亮面展示
        const env = Math.sin(Math.min(1, t * 4) * Math.PI / 2) * (1 - Math.max(0, (t - 0.82) / 0.18));
        px -= env * 2.2; py += env * 1.6; ry += env * 0.45;
        const spT = Math.min(1, t / 0.78);
        const ease = spT < 0.5 ? 2 * spT * spT : 1 - Math.pow(-2 * spT + 2, 2) / 2;
        km.spinPivot.rotation.x = -ease * Math.PI * 4;
      } else if (km && km.kind === 'butterfly') {
        // 蝴蝶刀：双柄交替扇形甩动 + 翻转亮出涂装
        const env = Math.sin(Math.min(1, t * 3.5) * Math.PI / 2) * (1 - Math.max(0, (t - 0.84) / 0.16));
        px -= env * 2.8; py += env * 1.5;
        const fan = Math.sin(t * Math.PI * 4) * env;
        km.pivA.rotation.x = Math.max(0, fan) * 2.4;
        km.pivB.rotation.x = -Math.max(0, -fan) * 2.4;
        km.spinPivot.rotation.z = Math.sin(t * Math.PI * 2) * 0.55 * env;
        ry += Math.sin(t * Math.PI * 2) * 0.85 * env;
      } else if (km && (km.kind === 'm9' || km.kind === 'bayonet' || km.kind === 'kukri')) {
        // M9 / 刺刀 / 廓尔喀：抛转半圈后正反两面展示刀身涂装
        const a = Math.sin(Math.min(1, t * 3) * Math.PI / 2) * (1 - Math.max(0, (t - 0.82) / 0.18));
        const flip = Math.min(1, t / 0.32);
        km.spinPivot.rotation.x = -(1 - Math.pow(1 - flip, 3)) * Math.PI * 2;
        const show = t > 0.32 ? Math.sin(((t - 0.32) / 0.5) * Math.PI) : 0;
        ry += a * 0.95 - show * 1.65; rz += a * 0.45 + show * 0.35;
        px -= a * 3.2; py += a * 1.6;
      } else {
        const a = Math.sin(Math.min(1, t * 3) * Math.PI / 2) * (1 - Math.max(0, (t - 0.8) / 0.2));
        const b = Math.sin(Math.max(0, Math.min(1, (t - 0.35) * 2.5)) * Math.PI);
        ry += a * 0.9 - b * 1.5; rz += a * 0.5 + b * 0.4; px -= a * 3; py += a * 1.5;
        rx += b * 0.3;
      }
    }

    // 刀挥砍（轻击左右交替挥砍，重击蓄力突刺/反手猛劈）
    if (this.knifeT >= 0) {
      this.knifeT += dt;
      const dur = this.knifeHeavy ? 0.65 : 0.34;
      const t = this.knifeT / dur;
      if (t >= 1) this.knifeT = -1;
      else {
        const e = Math.sin(t * Math.PI);
        if (this.knifeHeavy) {
          if (km && km.kind === 'karambit') { px -= e * 5; py += e * 3; pz -= e * 7; rx += e * 0.9; ry += e * 0.6; }
          else { pz -= e * 8.5; rx -= e * 0.65; py += e * 2.2; }
        } else {
          const dir = this.slashAlt ? 1 : -1;
          px -= e * 7.5 * dir; ry += e * 1.05 * dir; rz += e * 0.55 * dir; pz -= e * 3.2;
        }
      }
    }

    // 投掷
    if (this.throwT >= 0) {
      this.throwT += dt;
      const t = this.throwT / 0.5;
      if (t >= 1) this.throwT = -1;
      else { const e = Math.sin(t * Math.PI); pz -= e * 6; py += e * 3; rx -= e * 0.8; }
    }
    if (s.pinPulled) { py += 1.5; pz += 2; rx += 0.25; }

    g.position.set(px, py, pz);
    g.rotation.set(rx, ry, rz);

    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.visible = false; this.light.intensity = 0; } }
    this.light.position.set(px - 2, py + 4, pz - 22);
    this.root.visible = this.visible;
  }

  muzzleWorld(cam, out) {
    if (!this.gun) return out.copy(cam.position);
    const v = this._muzzleTmp.copy(this.gun.muzzle);
    this.gun.group.localToWorld(v);
    v.applyQuaternion(cam.quaternion);
    return out.copy(cam.position).add(v);
  }
}
