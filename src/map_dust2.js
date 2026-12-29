// ======================================================================
//  地图「沙城 Dust2 (de_dust2)」—— Route A 100% Valve 官方 CS2 数据驱动版
//  · 几何来源：Valve CS2 官方 de_dust2.mesh (CS2M v2, 95.4k 三角, 24 射线烘焙 AO, 99.25% LOS)
//  · 导航来源：Valve CS2 官方 de_dust2.nav  (CS2N v1, 2,242 凸多边形, 24 官方报点, 100% IoU)
//  · 美术呈现：突尼斯北非正午暖阳 PBR 材质表（<=12 主材质合批 <=22 Mesh，零锯齿切缝）
//             + 门外标志性工业蓝箱 + A门/中门/B门斜开风化双扇木门 + Xbox/包点木箱 + 烧毁车辆
//             + B1/B2 阴凉石砌通道 + 室内暖色吊灯 + A/B 贴地/贴墙红漆喷涂 + 外围沙漠棕榈与空中电线
// ======================================================================
import * as THREE from 'three';
import { siteDecal, grimeDecal } from './textures.js';

export const valve = true;
export { CS2M_GZ_B64 as cs2mB64, CS2N_GZ_B64 as cs2nB64 } from './maps_data/de_dust2.b64.js';
export const seed = 20261229;
export const skyPreset = 'dust2';
export const aoRange = [0.48, 0.96];

// ----------------------------------------------------------------------
//  1. Valve 官方 24 个 de_dust2 报点 → 中文经典竞技报点映射
// ----------------------------------------------------------------------
export const calloutDisplay = {
  ARamp: 'A 斜坡',
  BDoors: 'B 门',
  BombsiteA: 'A 包点',
  BombsiteB: 'B 包点',
  Catwalk: 'A 小',
  CTSpawn: '警家',
  ExtendedA: 'A 平台',
  Hole: 'B 狗洞',
  LongA: 'A 大',
  LongDoors: 'A 门',
  LowerTunnel: 'B1',
  MidDoors: '中门',
  Middle: '中路',
  OutsideLong: 'A 门外',
  OutsideTunnel: '后花园',
  Pit: 'A 大坑',
  ShortStairs: 'A 小楼梯',
  Side: 'A 大坑侧台',
  TRamp: '匪坡',
  TSpawn: '匪家',
  TopofMid: '暗道',
  TunnelStairs: 'B 通楼梯',
  UnderA: 'A 台下',
  UpperTunnel: 'B2 (B通)',
};

export const siteAreas = {
  A: ['A 包点', 'A 平台', 'A 斜坡', 'A 大', 'A 门', 'A 大坑', 'A 大坑侧台', 'A 小', 'A 小楼梯', 'A 台下'],
  B: ['B 包点', 'B 门', 'B 狗洞', 'B2 (B通)', 'B 通楼梯'],
};

export const midAreas = ['中路', '中门', '暗道', 'B1', '后花园', 'A 门外', '匪坡'];

// ----------------------------------------------------------------------
//  2. CS2 Source 2 沙城 PBR 分面材质路由（严守零空间棋盘/零墙中段高度切缝原则！）
//     surf = raw CS2M v2 tri_surf:
//       0 = floor, 1 = ceiling, 2 = wall, 3 = cover_box, 4 = ramp_stairs, 5 = upper_facade_roof
// ----------------------------------------------------------------------
const TUNNEL_CO = new Set(['UpperTunnel', 'LowerTunnel', 'TunnelStairs']);

// 突尼斯暖阳建筑外墙：明亮奶油白灰泥 vs 暖砂岩石砌 vs 阴凉石砌隧道
const WALL_MAT = {
  BombsiteA: 'dust2PlasterCream',
  ARamp: 'dust2PlasterCream',
  ExtendedA: 'dust2PlasterCream',
  LongA: 'dust2PlasterCream',
  LongDoors: 'dust2PlasterCream',
  OutsideLong: 'dust2PlasterCream',
  TSpawn: 'dust2PlasterCream',
  TopofMid: 'dust2PlasterCream',
  Catwalk: 'dust2PlasterCream',
  ShortStairs: 'dust2PlasterCream',
  Middle: 'dust2PlasterCream',
  OutsideTunnel: 'dust2PlasterCream',
  BombsiteB: 'dust2Sandstone',
  BDoors: 'dust2Sandstone',
  Hole: 'dust2Sandstone',
  MidDoors: 'dust2Sandstone',
  CTSpawn: 'dust2Sandstone',
  UnderA: 'dust2Sandstone',
  Pit: 'dust2Sandstone',
  Side: 'dust2Sandstone',
  TRamp: 'dust2Sandstone',
  UpperTunnel: 'dust2Tunnel',
  LowerTunnel: 'dust2Tunnel',
  TunnelStairs: 'dust2Tunnel',
};

// 户外细沙车道 vs 铺装灰石/柏油平台 vs 隧道阴凉石地
const SAND_FLOOR_CO = new Set([
  'LongA', 'Pit', 'Side', 'OutsideLong', 'TSpawn', 'TRamp', 'OutsideTunnel', 'TopofMid', 'Middle',
]);

// 4 组经典斜开风化双扇木门（精确匹配斜向竖直门板法线，绝不沾染正交墙框与拱门倒角！）
function isDoubleWoodDoor(nx, ny, nz, cx, cy, cz) {
  if (Math.abs(ny) >= 0.24) return false;
  const ax = Math.abs(nx), az = Math.abs(nz);
  // B 门双木门（斜角稍缓，单独放宽至 0.14 并精确限定在门洞 Z=[966..1152] 内，零门框外溢）
  if (cx >= 965 && cx <= 1065 && cz >= 966 && cz <= 1152 && cy >= 220 && cy <= 378) {
    return ax > 0.14 && az > 0.14;
  }
  if (ax <= 0.20 || az <= 0.20) return false;
  // A 门北扇双木门
  if (cx >= 2862 && cx <= 3112 && cz >= 2470 && cz <= 2568 && cy >= 224 && cy <= 370) return true;
  // A 门南扇双木门
  if (cx >= 2862 && cx <= 3122 && cz >= 2920 && cz <= 3016 && cy >= 224 && cy <= 370) return true;
  // 中路标志性中门双木门
  if (cx >= 1812 && cx <= 2024 && cz >= 1592 && cz <= 1732 && cy >= 96 && cy <= 254) return true;
  return false;
}

// 精确 3D 地标整体包围盒（避免跨大三角面锯齿切分）
function matchLandmark(co, surf, nx, ny, nz, cx, cy, cz) {
  // 1) A 门外标志性工业蓝箱 (Blue Container, 严格 Z > 2056 避开北侧贴壁建筑外墙!)
  if (cx >= 3050 && cx <= 3242 && cz >= 2057 && cz <= 2174 && cy >= 230 && cy <= 376) {
    if (surf !== 0 || cy > 238) return 'dust2Blue';
  }

  // 2) 四组经典双扇木门（A 门北/南、中门、B 门）
  if (isDoubleWoodDoor(nx, ny, nz, cx, cy, cz)) return 'dust2WoodDoor';

  // 3) 中路 Xbox 巨型跳箱（真实独立连通组件 X=[1981..2088] Y=[91..197] Z=[1788..1897]）
  if (cx >= 1979 && cx <= 2090 && cz >= 1786 && cz <= 1899 && cy >= 92 && cy <= 199) {
    if (surf !== 0 || cy > 112) return 'crate';
  }

  // 4) A 包点默认木箱 & A 侧三箱 & A 小平台木箱
  if (cx >= 3339 && cx <= 3422 && cz >= 689 && cz <= 835 && cy >= 324 && cy <= 397) {
    if (surf !== 0 || cy > 330) return 'crate';
  }
  if (cx >= 3523 && cx <= 3593 && cz >= 718 && cz <= 789 && cy >= 324 && cy <= 398) {
    if (surf !== 0 || cy > 330) return 'crate';
  }
  if (cx >= 2763 && cx <= 2840 && cz >= 1227 && cz <= 1303 && cy >= 323 && cy <= 359) {
    if (surf !== 0 || cy > 327) return 'crate';
  }

  // 5) A 门房内掩体木箱 & 警家双架箱 & 匪坡木箱
  if (cx >= 2975 && cx <= 3106 && cz >= 2558 && cz <= 2684 && cy >= 229 && cy <= 340) {
    if (surf !== 0 || cy > 235) return 'crate';
  }
  if (cx >= 2112 && cx <= 2188 && cz >= 981 && cz <= 1057 && cy >= 100 && cy <= 171) {
    if (surf !== 0 || cy > 106) return 'crate';
  }
  if (cx >= 298 && cx <= 481 && cz >= 4126 && cz <= 4209 && cy >= 340 && cy <= 409) {
    if (surf !== 0 || cy > 346) return 'crate';
  }

  // 6) B 包点双层箱 / 中央包点箱 / 后点大箱
  if (cx >= 474 && cx <= 580 && cz >= 803 && cz <= 942 && cy >= 236 && cy <= 342) {
    if (surf !== 0 || cy > 246) return 'crate';
  }
  if (cx >= 680 && cx <= 792 && cz >= 692 && cz <= 768 && cy >= 232 && cy <= 368) {
    if (surf !== 0 || cy > 242) return 'crate';
  }
  if (cx >= 630 && cx <= 712 && cz >= 476 && cz <= 556 && cy >= 232 && cy <= 342) {
    if (surf !== 0 || cy > 242) return 'crate';
  }
  if (cx >= 220 && cx <= 308 && cz >= 344 && cz <= 444 && cy >= 262 && cy <= 362) {
    if (surf !== 0 || cy > 266) return 'crate';
  }

  // 7) A 大烧毁车辆 (Long A Car) & B 包点烧毁车辆 (B Car)
  if (cx >= 3954 && cx <= 4082 && cz >= 1130 && cz <= 1342 && cy >= 228 && cy <= 306) {
    if (surf !== 0 || cy > 236) return 'metal';
  }
  if (cx >= 632 && cx <= 824 && cz >= 1326 && cz <= 1460 && cy >= 228 && cy <= 316) {
    if (surf !== 0 || cy > 238) return 'metal';
  }

  return null;
}

export function resolveMaterial(co, surf, nx, ny, nz, cx, cy, cz) {
  // 优先匹配标志性 3D 整体地标（蓝箱、双扇木门、Xbox、包点木箱、烧车）
  const lm = matchLandmark(co, surf, nx, ny, nz, cx, cy, cz);
  if (lm) return lm;

  // 0: 地面（含 CS2M 翻转法线后朝上的地面三角 surf===1 && ny>0.55，彻底消除道具脚底白块！）
  if (surf === 0 || (surf === 1 && ny > 0.55)) {
    if (TUNNEL_CO.has(co)) return 'floorDark';
    if (SAND_FLOOR_CO.has(co)) return 'dust2Sand';
    return 'dust2Road';
  }

  // 4: 斜坡与石阶
  if (surf === 4) {
    if (TUNNEL_CO.has(co)) return 'dust2Tunnel';
    if (co === 'Pit' || co === 'LongA' || co === 'TRamp') return 'dust2Sand';
    return 'dust2Sandstone';
  }

  // 1: 室内顶棚与高架桥底面
  if (surf === 1) {
    if (TUNNEL_CO.has(co)) return 'dust2Tunnel';
    if (co === 'CTSpawn' || co === 'UnderA') return 'dust2Sandstone';
    return 'dust2PlasterCream';
  }

  // 5: 屋顶与建筑上层外立面
  if (surf === 5) {
    if (Math.abs(ny) > 0.55) return 'dust2Sandstone';
    return WALL_MAT[co] || 'dust2PlasterCream';
  }

  // 2 & 3: 主墙面与非木箱类石砌矮墙/石柱（保持墙面浑然一体，彻底杜绝锯齿接缝！）
  return WALL_MAT[co] || 'dust2PlasterCream';
}

export function resolvePhysicsMat(co, surf, matKey) {
  if (matKey === 'dust2WoodDoor') return { mat: 'wood', pen: true };
  if (matKey === 'crate') return { mat: 'wood', pen: true };
  if (matKey === 'dust2Blue' || matKey === 'metal') return { mat: 'metal', pen: false };
  if (matKey === 'dust2Sand') return { mat: 'sand', pen: false };
  return { mat: 'stone', pen: false };
}

// ----------------------------------------------------------------------
//  3. 纯视觉亮点装饰（绝不添加 ray 碰撞体，100% 保持 99.25% Valve 3D LOS！）
//     · 贴地/贴墙 A & B 红漆包点标志 + 户外微风沙尘贴花
//     · B1/B2 隧道、B通楼梯、A 门房、警家桥下暖色吊灯（射线精确对齐真实 Valve 顶棚）
//     · 外围沙漠棕榈树天际线（全部位于可行走区外 >=160u，零阻挡）
//     · 高空北非老城电线（1 个 LineSegments，y=590..660 绝不遮挡视野）
// ----------------------------------------------------------------------
function makeFrondGeo(len, droop) {
  const P = [], N = [];
  const seg = 8;
  const spine = t => [0, -droop * len * t * t + len * 0.25 * t, len * t];
  for (let s = 0; s < seg; s++) {
    const t0 = s / seg, t1 = (s + 1) / seg;
    const a = spine(t0), b = spine(t1);
    const w = Math.sin(Math.PI * Math.min(1, t0 * 1.2 + 0.1)) * len * 0.19;
    for (const side of [-1, 1]) {
      const tip = [side * w, a[1] - w * 0.55, (a[2] + b[2]) * 0.5 + w * 0.28];
      P.push(...a, ...b, ...tip);
      N.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((P.length / 3) * 2).fill(0), 2));
  return g;
}

export function decorateHeroProps(map, B, world, M, r) {
  const nav = map.valveNav;
  if (!nav) return;

  // 1) 室内暖色吊灯（向上射线精确对齐真实 Valve 拱顶/桥底，杜绝悬空）
  const lampSites = [
    [365, 255, 1479], [598, 267, 1900], [751, 263, 2039], [760, 261, 2277], [1018, 298, 2078], // B2 上通道
    [1171, 208, 2151],                                                                         // B 通楼梯
    [1279, 115, 1875], [1431, 115, 1886], [1648, 115, 1795],                                   // B1 下通道
    [2966, 228, 2690], [2954, 227, 2994],                                                      // A 门大房
    [2257, 99, 1003], [2694, 109, 729], [2778, 108, 953],                                      // 警家 A 小高架桥下
  ];
  for (const [lx, ly, lz] of lampSites) {
    const h = world.raycast(lx, ly + 32, lz, 0, 1, 0, 440);
    if (!h || h.ny > -0.45) continue;
    const ceilY = ly + 32 + h.t;
    const clear = ceilY - ly;
    if (clear < 100) continue;
    const drop = Math.min(28, Math.max(12, (clear - 96) * 0.14));
    B.box('dark', [lx - 1.2, ceilY - drop, lz - 1.2], [lx + 1.2, ceilY, lz + 1.2]);
    B.box('lamp', [lx - 5.5, ceilY - drop - 6, lz - 5.5], [lx + 5.5, ceilY - drop, lz + 5.5], { bottom: true });
  }

  // 2) 外围天际线突尼斯沙漠棕榈树（全部经实测位于可行走区外 >=160u，零碰撞零 LOS 遮挡）
  const M4 = () => new THREE.Matrix4();
  const palmAnchors = [
    [4180, 240, 200, 340],   // A 包点东北背景
    [4210, 230, 1850, 360],  // A 大东侧沙漠外景
    [4200, 230, 3150, 340],  // A 大坑东南外景
    [2980, 240, 4460, 350],  // 匪家东南庭院
    [900, 310, 4500, 330],   // 匪家南侧背景
    [40, 250, 2900, 340],    // 后花园西侧外景
    [60, 230, 750, 330],     // B 包点西侧外景
    [1850, 140, 200, 360],   // 中门北侧远景天际线
  ];
  const frond = makeFrondGeo(118, 0.44);
  for (let pi = 0; pi < palmAnchors.length; pi++) {
    const [px, py, pz, hgt] = palmAnchors[pi];
    const leanX = ((pi % 3) - 1) * 24, leanZ = (((pi + 1) % 3) - 1) * 24;
    let prev = [px, py, pz];
    for (let s = 0; s < 6; s++) {
      const t = (s + 1) / 6;
      const nx = px + leanX * t * t, nz = pz + leanZ * t * t, ny = py + hgt * t;
      const len = Math.hypot(nx - prev[0], ny - prev[1], nz - prev[2]);
      const geo = new THREE.CylinderGeometry(7 - t * 2.5, 8 - t * 2.5, len, 7);
      const m = M4().lookAt(new THREE.Vector3(...prev), new THREE.Vector3(nx, ny, nz), new THREE.Vector3(0, 0, 1));
      m.multiply(M4().makeRotationX(Math.PI / 2));
      m.setPosition((prev[0] + nx) * 0.5, (prev[1] + ny) * 0.5, (prev[2] + nz) * 0.5);
      B.geo('bark', geo, m, s === 0 ? 0.72 : 1.0);
      geo.dispose();
      prev = [nx, ny, nz];
    }
    const top = new THREE.Vector3(...prev);
    for (let k = 0; k < 9; k++) {
      const ang = (k / 9) * Math.PI * 2 + pi * 0.65;
      B.geo('foliage', frond, M4().makeRotationY(ang).setPosition(top), 0.94);
    }
  }
  frond.dispose();

  // 3) 高空北非老城电线（1 个 LineSegments，y=590..660 绝不遮挡视线）
  const wireSpans = [
    [[3160, 620, 480], [3860, 635, 920]],    // A 包点上空
    [[3240, 600, 1680], [4080, 615, 2240]],  // A 大道上空
    [[1680, 595, 1960], [2380, 605, 2640]],  // 中路与暗道上空
    [[320, 590, 540], [1220, 600, 1080]],    // B 包点与 B 门上空
    [[960, 625, 3620], [2280, 615, 4120]],   // 匪家与后花园上空
  ];
  const wPts = [];
  for (const [p0, p1] of wireSpans) {
    const segs = 10, sag = 28;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const pt = t => [
        p0[0] + (p1[0] - p0[0]) * t,
        p0[1] + (p1[1] - p0[1]) * t - sag * 4 * t * (1 - t),
        p0[2] + (p1[2] - p0[2]) * t,
      ];
      wPts.push(...pt(t0), ...pt(t1));
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wPts, 3));
  const wLine = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1612 }));
  wLine.userData.disposeMat = true;
  wLine.matrixAutoUpdate = false;
  map.group.add(wLine);

  // 4) 贴地/贴墙 A & B 红漆喷标 + 户外细腻沙尘风化贴花（合批仅 3 个 Mesh）
  const decalBatches = new Map();
  const tmpObj = new THREE.Object3D();
  const addDecal = (tex, x, y, z, rx, ry, rz, w, h = w) => {
    let list = decalBatches.get(tex);
    if (!list) decalBatches.set(tex, list = { P: [], N: [], U: [] });
    const g = new THREE.PlaneGeometry(w, h);
    tmpObj.position.set(x, y, z);
    tmpObj.rotation.set(rx, ry, rz);
    tmpObj.updateMatrix();
    g.applyMatrix4(tmpObj.matrix);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, idx = g.index.array;
    for (let i = 0; i < idx.length; i++) {
      const vi = idx[i];
      list.P.push(p.getX(vi), p.getY(vi), p.getZ(vi));
      list.N.push(n.getX(vi), n.getY(vi), n.getZ(vi));
      list.U.push(u.getX(vi), u.getY(vi));
    }
    g.dispose();
  };

  const tA = siteDecal('A'), tB = siteDecal('B');
  // 地面红漆 A / B（射线精确贴合真实 Valve 地面 + 0.65u 防 Z-fighting）
  const hitAF = world.raycast(3440, 384, 640, 0, -1, 0, 120);
  if (hitAF && hitAF.ny > 0.9) addDecal(tA, 3440, 384 - hitAF.t + 0.65, 640, -Math.PI / 2, 0, 0, 118, 118);
  const hitBF = world.raycast(760, 295, 580, 0, -1, 0, 120);
  if (hitBF && hitBF.ny > 0.9) addDecal(tB, 760, 295 - hitBF.t + 0.65, 580, -Math.PI / 2, 0, 0, 118, 118);

  // 墙面红漆 A / B（射线精确贴合 A 鹅位北墙、A 东墙与 B 北墙/西墙/B门侧墙）
  const wallDecals = [
    [tA, 3460, 412, 420, 0, -1, 420, 116],   // A 包点鹅位北墙
    [tA, 3460, 404, 560, 1, 0, 560, 110],    // A 包点东侧墙
    [tB, 740, 314, 560, 0, -1, 360, 112],    // B 包点北墙
    [tB, 500, 318, 560, -1, 0, 400, 110],    // B 包点西墙
    [tB, 680, 318, 1280, 0, 1, 520, 108],    // B 包点南墙（B2/B通口旁，从包点可见）
  ];
  for (const [tex, ox, oy, oz, dx, dz, maxD, sz] of wallDecals) {
    const h = world.raycast(ox, oy, oz, dx, 0, dz, maxD);
    if (!h || Math.abs(h.ny) > 0.25) continue;
    const hx = ox + dx * h.t + h.nx * 0.95;
    const hz = oz + dz * h.t + h.nz * 0.95;
    addDecal(tex, hx, oy, hz, 0, Math.atan2(h.nx, h.nz), 0, sz, sz);
  }

  // 户外风化沙尘贴花（仅 1 个合并 Mesh）
  const grime = grimeDecal(29, [118, 96, 68]);
  const nA = nav.nAreas;
  const step = Math.max(1, Math.floor(nA / 26));
  for (let a = 5; a < nA; a += step) {
    if (nav.cs2n.areaCeil[a] > 0 || (nav.cs2n.areaFlags[a] & 2)) continue;
    const x = nav.cx[a], y = nav.cy[a], z = nav.cz[a];
    const h = world.raycast(x, y + 24, z, 0, -1, 0, 48);
    if (!h || h.ny < 0.94) continue;
    const s = 110 + r() * 145;
    addDecal(grime, x, y + 24 - h.t + 0.45, z, -Math.PI / 2, 0, r() * 6.28, s, s);
  }

  for (const [tex, d] of decalBatches) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(d.U, 2));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1,
    }));
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.userData.disposeMat = true;
    map.group.add(m);
  }
  // 5) 4 组经典双扇木门重型深木门框/过梁与锻铁合页饰条（紧贴既有石砌门框外缘，零碰撞零 LOS 遮挡）
  const addDoorFrameX = (xW, xE, zC, y0, y1) => {
    const t = 8, d = 14;
    B.box('dust2WoodDoor', [xW - t, y0, zC - d * 0.5], [xW, y1 + 8, zC + d * 0.5], { uv: 96, color: 0.78 });
    B.box('dust2WoodDoor', [xE, y0, zC - d * 0.5], [xE + t, y1 + 8, zC + d * 0.5], { uv: 96, color: 0.78 });
    B.box('dust2WoodDoor', [xW - t - 2, y1, zC - d * 0.5 - 2], [xE + t + 2, y1 + 10, zC + d * 0.5 + 2], { uv: 96, color: 0.72, bottom: true });
    for (const fy of [y0 + 24, y0 + 72, y1 - 24]) {
      B.box('dark', [xW - t - 1, fy - 3, zC - d * 0.5 - 1], [xW + 2, fy + 3, zC + d * 0.5 + 1]);
      B.box('dark', [xE - 2, fy - 3, zC - d * 0.5 - 1], [xE + t + 1, fy + 3, zC + d * 0.5 + 1]);
    }
  };
  const addDoorFrameZ = (zN, zS, xC, y0, y1) => {
    const t = 8, d = 14;
    B.box('dust2WoodDoor', [xC - d * 0.5, y0, zN - t], [xC + d * 0.5, y1 + 8, zN], { uv: 96, color: 0.78 });
    B.box('dust2WoodDoor', [xC - d * 0.5, y0, zS], [xC + d * 0.5, y1 + 8, zS + t], { uv: 96, color: 0.78 });
    B.box('dust2WoodDoor', [xC - d * 0.5 - 2, y1, zN - t - 2], [xC + d * 0.5 + 2, y1 + 10, zS + t + 2], { uv: 96, color: 0.72, bottom: true });
    for (const fy of [y0 + 24, y0 + 74, y1 - 24]) {
      B.box('dark', [xC - d * 0.5 - 1, fy - 3, zN - t - 1], [xC + d * 0.5 + 1, fy + 3, zN + 2]);
      B.box('dark', [xC - d * 0.5 - 1, fy - 3, zS - 2], [xC + d * 0.5 + 1, fy + 3, zS + t + 1]);
    }
  };
  addDoorFrameX(2854, 3112, 2512, 224, 372); // A 门北双扇木门门框
  addDoorFrameX(2854, 3112, 2968, 224, 372); // A 门南双扇木门门框
  addDoorFrameX(1824, 2008, 1632, 97, 252);  // 中路中门双扇木门门框
  addDoorFrameZ(968, 1152, 1014, 226, 386);  // B 门双扇木门门框

  // 6) 突尼斯老城立面深木凹门 & 暗木百叶窗（全部经射线精确贴合既有实心平墙，0 额外 DrawCall，0 LOS 影响）
  //    6a) A 门蓝箱右侧经典深凹双扇木店门（精确嵌入 11u 凹龛 X=[3324..3444], Y=[224..356], Z=2038）
  {
    const x0 = 3324, x1 = 3444, xm = (x0 + x1) * 0.5, y0 = 224, y1 = 356, zBack = 2038;
    B.box('dust2WoodDoor', [x0, y0, zBack], [x1, y1, zBack + 5], { uv: 96, color: 0.86 });
    B.box('dark', [x0, y0, zBack + 4.5], [x0 + 6, y1, zBack + 7.5]);
    B.box('dark', [x1 - 6, y0, zBack + 4.5], [x1, y1, zBack + 7.5]);
    B.box('dark', [x0, y1 - 7, zBack + 4.5], [x1, y1, zBack + 8]);
    B.box('dark', [xm - 1.5, y0, zBack + 4.5], [xm + 1.5, y1 - 6, zBack + 6.5]);
    for (const fy of [y0 + 34, y0 + 96]) {
      B.box('dark', [x0 + 6, fy - 2.5, zBack + 4.5], [xm - 2, fy + 2.5, zBack + 6.5]);
      B.box('dark', [xm + 2, fy - 2.5, zBack + 4.5], [x1 - 6, fy + 2.5, zBack + 6.5]);
    }
    B.box('metal', [xm - 9, y0 + 58, zBack + 5], [xm - 5, y0 + 68, zBack + 8]);
    B.box('metal', [xm + 5, y0 + 58, zBack + 5], [xm + 9, y0 + 68, zBack + 8]);
  }
  //    6b) 沿街实心墙面凹陷木门（4 角射线全贴面校验，杜绝悬空或伸出墙顶！）
  const addFacadeDoor = (ox, oy, oz, dx, dz, maxD, w = 64, h = 116) => {
    const hit = world.raycast(ox, oy, oz, dx, 0, dz, maxD);
    if (!hit || Math.abs(hit.ny) > 0.15) return;
    const hx = ox + dx * hit.t, hz = oz + dz * hit.t;
    const fh = world.raycast(hx + hit.nx * 14, oy, hz + hit.nz * 14, 0, -1, 0, 220);
    const y0 = fh ? (oy - fh.t) : (oy - h * 0.55);
    const y1 = y0 + h;
    const hw = w * 0.5;
    const tx = -dz, tz = dx;
    for (const su of [-hw, hw]) {
      for (const sy of [y0 + 10, y1 + 4]) {
        const ch = world.raycast(ox + tx * su, sy, oz + tz * su, dx, 0, dz, maxD);
        if (!ch || Math.abs(ch.t - hit.t) > 5 || Math.abs(ch.ny) > 0.18) return;
      }
    }
    const isZ = Math.abs(hit.nz) > 0.7;
    const nSign = isZ ? Math.sign(hit.nz) : Math.sign(hit.nx);
    const mk = (mat, u0, u1, v0, v1, d0, d1, col = 1) => {
      if (isZ) {
        const za = hz + nSign * d0, zb = hz + nSign * d1;
        B.box(mat, [hx + u0, v0, Math.min(za, zb)], [hx + u1, v1, Math.max(za, zb)], { uv: 96, color: col });
      } else {
        const xa = hx + nSign * d0, xb = hx + nSign * d1;
        B.box(mat, [Math.min(xa, xb), v0, hz + u0], [Math.max(xa, xb), v1, hz + u1], { uv: 96, color: col });
      }
    };
    mk('dust2WoodDoor', -hw, hw, y0, y1, 0.5, 4.5, 0.88);
    mk('dark', -hw - 4, -hw, y0, y1 + 4, 0.5, 6.5);
    mk('dark', hw, hw + 4, y0, y1 + 4, 0.5, 6.5);
    mk('dark', -hw - 4, hw + 4, y1, y1 + 6, 0.5, 7.0);
    mk('dark', -1.2, 1.2, y0, y1, 4.2, 5.4);
    mk('metal', -hw + 8, -hw + 13, y0 + 52, y0 + 62, 4.5, 6.5);
  };
  addFacadeDoor(3700, 290, 1780, -1, 0, 250, 68, 118); // A 大西侧街门
  addFacadeDoor(3820, 290, 1680, 1, 0, 320, 68, 118);  // A 大东侧街门
  addFacadeDoor(1420, 415, 4200, 0, 1, 300, 74, 122);  // 匪家南侧庭院木门 1
  addFacadeDoor(1820, 415, 4200, 0, 1, 300, 74, 122);  // 匪家南侧庭院木门 2
  addFacadeDoor(340, 320, 740, -1, 0, 260, 64, 114);   // B 包点西墙木门

  //    6c) 高处突尼斯暗木百叶窗（4 角射线全贴实心立面校验，100% 杜绝越过屋檐悬空！）
  const addShutterWindow = (ox, oy, oz, dx, dz, maxD, w = 52, h = 68) => {
    const hit = world.raycast(ox, oy, oz, dx, 0, dz, maxD);
    if (!hit || Math.abs(hit.ny) > 0.15) return;
    const hw = w * 0.5, hh = h * 0.5;
    const tx = -dz, tz = dx;
    for (const su of [-hw - 16, hw + 16]) {
      for (const sv of [-hh - 6, hh + 6]) {
        const ch = world.raycast(ox + tx * su, oy + sv, oz + tz * su, dx, 0, dz, maxD);
        if (!ch || Math.abs(ch.t - hit.t) > 5 || Math.abs(ch.ny) > 0.18) return;
      }
    }
    const hx = ox + dx * hit.t, hz = oz + dz * hit.t;
    const isZ = Math.abs(hit.nz) > 0.7;
    const nSign = isZ ? Math.sign(hit.nz) : Math.sign(hit.nx);
    const mk = (mat, u0, u1, v0, v1, d0, d1, col = 1) => {
      if (isZ) {
        const za = hz + nSign * d0, zb = hz + nSign * d1;
        B.box(mat, [hx + u0, v0, Math.min(za, zb)], [hx + u1, v1, Math.max(za, zb)], { uv: 96, color: col });
      } else {
        const xa = hx + nSign * d0, xb = hx + nSign * d1;
        B.box(mat, [Math.min(xa, xb), v0, hz + u0], [Math.max(xa, xb), v1, hz + u1], { uv: 96, color: col });
      }
    };
    mk('dark', -hw, hw, oy - hh, oy + hh, 0.5, 3.0);
    mk('dust2WoodDoor', -hw - 16, -hw, oy - hh, oy + hh, 0.8, 4.8, 0.85);
    mk('dust2WoodDoor', hw, hw + 16, oy - hh, oy + hh, 0.8, 4.8, 0.85);
    mk('dust2Sandstone', -hw - 6, hw + 6, oy - hh - 6, oy - hh, 0.5, 7.5, 0.90);
    mk('dark', -hw - 4, hw + 4, oy + hh, oy + hh + 5, 0.5, 6.0);
  };
  addShutterWindow(2960, 345, 2250, 0, -1, 350, 52, 64); // A 门外北立面百叶窗
  addShutterWindow(3700, 340, 1340, -1, 0, 250, 52, 64); // A 大西侧高窗
  addShutterWindow(3820, 365, 1940, 1, 0, 320, 52, 64);  // A 大东侧高窗
  addShutterWindow(1930, 290, 1920, -1, 0, 220, 48, 60); // 中路西侧高窗
  addShutterWindow(600, 380, 450, 0, -1, 320, 52, 62);   // B 包北墙高窗
  addShutterWindow(860, 375, 760, 1, 0, 320, 52, 62);    // B 包东墙高窗
}

// ----------------------------------------------------------------------
//  4. CS2 Source 2 沙城写实突尼斯沙漠日光照明与高清雷达配色（无过曝刺眼白）
// ----------------------------------------------------------------------
export const radarTheme = {
  bg: '#10151c',
  outdoor: [210, 194, 162],
  indoor: [128, 120, 108],
  lower: [94, 146, 178],
  wallStroke: 'rgba(255,250,238,0.80)',
};

export const lightingHint = {
  skyPreset: 'dust2',
  exposure: 0.94,
  envIntensity: 0.44,
  sunColor: 0xffe6c0,
  sunIntensity: 2.45,
  sunOffset: [-1500, 4100, 1600],
  hemiSky: 0x92b4d6,
  hemiGround: 0x9c8260,
  hemiIntensity: 0.78,
  fillColor: 0xead4b2,
  fillIntensity: 0.34,
  fogColor: 0xc2b298,
  fogNear: 8500,
  fogFar: 16000,
  aoRange: [0.48, 0.96],
};

// ----------------------------------------------------------------------
//  5. 真实 Valve 3D 世界坐标战术点位 (全部实测落于 Valve .nav 凸多边形 + hullFits + 双向寻路!)
// ----------------------------------------------------------------------
export const DUST2_BOT_SPOTS = {
  saveSpot: [2601, 108, 951],
  holdA: [
    { c: [3543, 354, 398],  look: [3805, 222, 1528], alt: [2870, 322, 751] },  // 鹅位/A包高台直架 A 大 + A 小
    { c: [3619, 354, 563],  look: [3805, 222, 1528], alt: [2868, 354, 665] },  // A 斜坡顶/油桶架 A 大
    { c: [2868, 354, 665],  look: [2701, 266, 1585], alt: [3698, 271, 803] },  // A 平台架 A 小楼梯 + A 大
    { c: [3883, 221, 1224], look: [3664, 222, 2208], alt: [3009, 228, 2496] }, // A 大烧车位前压架 A 门
    { c: [3122, 175, 1089], look: [3805, 222, 1528], alt: [2870, 322, 751] },  // 警家斜坡/A 台下交叉补防
  ],
  holdB: [
    { c: [425, 259, 373],   look: [372, 260, 1613],  alt: [940, 228, 1052] },  // B 后点高台架 B2 通口 + B 门
    { c: [823, 235, 572],   look: [372, 260, 1613],  alt: [940, 228, 1052] },  // B 包点默认箱位
    { c: [976, 353, 592],   look: [1332, 182, 1050], alt: [372, 260, 1613] },  // B 狗洞高架中路来敌 + B 通
    { c: [559, 225, 1273],  look: [372, 260, 1613],  alt: [940, 228, 1052] },  // B 车位近点架 B2 出洞
    { c: [1177, 228, 1032], look: [1855, 105, 1506], alt: [808, 234, 581] },   // B 门外协防中门 + 回防 B 包
  ],
  holdMid: [
    { c: [1884, 103, 1364], look: [1974, 226, 2552], alt: [1944, 121, 2064] }, // 中门后直架中路/暗道
    { c: [2139, 101, 1123], look: [1855, 105, 1506], alt: [1332, 182, 1050] }, // 警家中路过点架中门缝
    { c: [2701, 266, 1585], look: [2167, 228, 1991], alt: [2466, 227, 1805] }, // A 小楼梯反架 A 小栈道
  ],
  routes: {
    A_long: {
      site: 'A',
      rally: [2953, 225, 3138],
      next: [[3009, 228, 2496], [3664, 222, 2208], [3805, 222, 1528], [3698, 271, 803], [3471, 324, 696]],
      looks: [[3664, 222, 2208], [3883, 221, 1224], [3619, 354, 563], [3543, 354, 398], [2868, 354, 665]],
      smoke: [3122, 175, 1089],
      flash: [3664, 222, 2208],
    },
    A_short: {
      site: 'A',
      rally: [2025, 227, 2651],
      next: [[2167, 228, 1991], [2466, 227, 1805], [2701, 266, 1585], [2870, 322, 751], [3375, 323, 640]],
      looks: [[2466, 227, 1805], [2701, 266, 1585], [2868, 354, 665], [3543, 354, 398], [3619, 354, 563]],
      smoke: [2868, 354, 665],
      flash: [2701, 266, 1585],
    },
    B_rush: {
      site: 'B',
      rally: [629, 260, 2709],
      next: [[671, 258, 2281], [672, 261, 2010], [372, 260, 1613], [640, 224, 1056], [808, 234, 581]],
      looks: [[672, 261, 2010], [372, 260, 1613], [559, 225, 1273], [425, 259, 373], [976, 353, 592]],
      smoke: [940, 228, 1052],
      flash: [640, 224, 1056],
    },
    Mid_to_B: {
      site: 'B',
      rally: [1974, 226, 2552],
      next: [[1944, 121, 2064], [1855, 105, 1506], [1332, 182, 1050], [940, 228, 1052], [772, 232, 612]],
      looks: [[1884, 103, 1364], [2139, 101, 1123], [1177, 228, 1032], [976, 353, 592], [425, 259, 373]],
      smoke: [2139, 101, 1123],
      flash: [1332, 182, 1050],
    },
  },
  plantA: [
    [3461, 323, 710],
    [3289, 323, 633],
    [3520, 324, 638],
    [3354, 326, 538],
  ],
  plantB: [
    [808, 234, 581],
    [672, 241, 477],
    [645, 235, 648],
    [809, 230, 690],
  ],
  postA: [
    { c: [3488, 355, 328],  look: [3461, 323, 710], alt: [2870, 322, 751] },  // 鹅位守包
    { c: [3769, 281, 728],  look: [3461, 323, 710], alt: [3122, 175, 1089] }, // A 斜坡守包
    { c: [2839, 322, 758],  look: [3461, 323, 710], alt: [2701, 266, 1585] }, // A 小平台守包
    { c: [3857, 50, 3015],  look: [3461, 323, 710], alt: [3805, 222, 1528] }, // A 大坑狙击位守包
  ],
  postB: [
    { c: [361, 258, 465],   look: [808, 234, 581],  alt: [976, 353, 592] },   // B 后点平台守包
    { c: [363, 251, 780],   look: [808, 234, 581],  alt: [940, 228, 1052] },  // B 大箱侧守包
    { c: [372, 260, 1613],  look: [808, 234, 581],  alt: [940, 228, 1052] },  // B2 洞口守包
    { c: [656, 224, 1232],  look: [940, 228, 1052], alt: [808, 234, 581] },   // B 车位守 B 门回防
  ],
};

export const botSpots = DUST2_BOT_SPOTS;

// ----------------------------------------------------------------------
//  6. 阵营出生区 / 路线 / 分路判定（直接基于真实 Valve rawCo 报点 + 坐标兜底）
// ----------------------------------------------------------------------
const A_SHORT_CO = new Set(['Catwalk', 'ShortStairs', 'ExtendedA']);
const A_LONG_CO = new Set(['BombsiteA', 'ARamp', 'LongA', 'LongDoors', 'OutsideLong', 'Pit', 'Side', 'UnderA']);
const B_RUSH_CO = new Set(['BombsiteB', 'UpperTunnel', 'OutsideTunnel', 'TRamp', 'TunnelStairs']);
const MID_CO = new Set(['Middle', 'MidDoors', 'TopofMid', 'LowerTunnel', 'BDoors', 'Hole']);

export function isSpawnCell(cx, cz, y = 0, rawCo = '') {
  if (rawCo) return rawCo === 'CTSpawn' || rawCo === 'TSpawn';
  return (cx >= 62 && cx <= 91 && cz >= 22 && cz <= 40 && y < 220) || (cx >= 16 && cx <= 87 && cz >= 106);
}

export function classifyLane(cx, cz, y = 0, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo) {
    if (A_SHORT_CO.has(rawCo) || A_LONG_CO.has(rawCo)) return 'A';
    if (B_RUSH_CO.has(rawCo) || rawCo === 'BDoors' || rawCo === 'Hole') return 'B';
    if (MID_CO.has(rawCo)) return 'mid';
  }
  if (cx >= 80) return 'A';
  if (cx <= 42) return 'B';
  return 'mid';
}

export function classifyRoute(cx, cz, y = 0, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo) {
    if (A_SHORT_CO.has(rawCo)) return 'A_short';
    if (A_LONG_CO.has(rawCo)) return 'A_long';
    if (B_RUSH_CO.has(rawCo)) return 'B_rush';
    if (MID_CO.has(rawCo)) return 'Mid_to_B';
  }
  if (cx >= 65 && cx <= 94 && cz >= 18 && cz <= 78 && y >= 215) return 'A_short';
  if (cx >= 80) return 'A_long';
  if (cx <= 38) return 'B_rush';
  return 'Mid_to_B';
}
