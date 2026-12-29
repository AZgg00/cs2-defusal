// ======================================================================
//  地图「远古遗迹 Ancient (de_ancient)」—— Route A 100% Valve CS2 官方数据驱动版
//  · 数据源：Valve CS2 ClientVersion 2000955 官方 .mesh (CS2M v2, 101,408 tris, 24-ray AO, 99.25% LOS)
//            + 官方 .nav (CS2N v1, 1,969 凸多边形, 18 报点, 100% Walkable IoU)
//  · 美术主题：中美洲玛雅丛林神庙遗迹 —— A 包暖橙砂岩 / B 包青灰苔石与黄金雕纹中心巨柱 /
//              红屋陶红砖墙 / 丛林浅水池反光水面 / 热带棕榈天际线 / 室内石殿火把柔光
// ======================================================================
import * as THREE from 'three';
import { siteDecal, grimeDecal } from './textures.js';
export { CS2M_GZ_B64 as cs2mB64, CS2N_GZ_B64 as cs2nB64 } from './maps_data/de_ancient.b64.js';

export const valve = true;
export const seed = 20261229;
export const skyPreset = 'ancient';
export const aoRange = [0.54, 0.98];

// 18 个 Valve 官方 de_ancient 报点 → 精炼清晰的中文战术显示名
export const calloutDisplay = {
  Alley: 'B小/B长',
  BombsiteA: 'A 包点',
  BombsiteB: 'B 包点',
  CTSpawn: '警家/神庙',
  House: '红屋',
  MainHall: 'A 主道',
  Middle: '中路',
  Outside: 'A 外院',
  Ramp: 'B 坡',
  Ruins: '遗迹',
  SideEntrance: '黑屋',
  SideHall: '甜甜圈',
  TSideLower: 'B 门',
  TSideUpper: '猎豹通道',
  TSpawn: '匪家',
  TopofMid: '中路坡顶',
  Tunnel: '水下石洞',
  Water: '水池',
};

export const siteAreas = {
  A: ['A 包点', 'A 主道', 'A 外院', '甜甜圈'],
  B: ['B 包点', 'B小/B长', '黑屋', 'B 坡', 'B 门', '遗迹'],
};

export const midAreas = [
  '中路', '中路坡顶', '红屋', '猎豹通道', '水池', '水下石洞',
];

export const radarTheme = {
  bg: '#0b100e',
  outdoor: [124, 136, 108],
  indoor: [72, 82, 68],
  lower: [52, 118, 118],
  wallStroke: 'rgba(222, 232, 212, 0.80)',
};

// CS2 Source 2 远古遗迹写实阴天雨林光照：阴云天空 + 柔和强漫射阴天穹光 + 潮湿迷雾
// （阴天云层下直射光减弱、四周漫射半球光与环境补光增强，使潮湿石材 #6c7168 保持真实阴郁写实基调，
//   同时 B 中心柱/黑屋口/甜甜圈/红屋暗部层次清晰可索敌，绝无死黑或惨白）
export const lightingHint = {
  skyPreset: 'ancient',
  exposure: 1.00,
  envIntensity: 0.56,
  sunColor: 0xd6e0da,
  sunIntensity: 2.05,
  sunOffset: [-1400, 3900, 1600],
  hemiSky: 0x9ab0b8,
  hemiGround: 0x62705c,
  hemiIntensity: 1.32,
  fillColor: 0x9eb2ac,
  fillIntensity: 0.62,
  fogColor: 0x647472,
  fogNear: 2800,
  fogFar: 9800,
  aoRange: [0.54, 0.98],
};

// ----------------------------------------------------------------------
//  CS2M v2 逐三角面 PBR 材质路由（严格遵循 manifest.json triSurf:
//  0=floor, 1=ceiling, 2=wall, 3=cover_box, 4=ramp_stairs, 5=upper_facade_roof）
//  正宗 CS2 Source 2 阴郁写实玛雅雨林配色（全低反照率潮湿石材，零锯齿切缝）：
//    · 主建筑立面：潮湿中深灰玛雅石灰岩 (ancientStone) + 苔藓神庙檐顶 (ancientMossStone)
//    · 黑屋 / 甜甜圈 / 神庙内厅 / 隧道：深暗潮湿青岩 (ancientWallDark)
//    · A 包点与 A 主道：风化暗砂岩 (ancientOchre)；红屋：做旧陶红砖 (ancientRedWall)
//    · B 坡与 T 出生点木棚：潮湿古木 (ancientWood)；水床与外院泥地：湿润雨林土石 (ancientDirt)
// ----------------------------------------------------------------------
export function resolveMaterial(co, surf, nx, ny, nz, cx, cy, cz) {
  // 5 = 上层神庙屋檐与雨林苔石顶
  if (surf === 5) {
    if (co === 'House' || co === 'TopofMid') return 'ancientRedWall';
    if (co === 'BombsiteA' || co === 'MainHall') return 'ancientOchre';
    return 'ancientMossStone';
  }

  // 1 = 室内顶棚与木棚
  if (surf === 1) {
    if (co === 'House') return 'ancientRedWall';
    if (co === 'TSpawn' || co === 'TSideLower' || co === 'Ramp') return 'ancientWood';
    return 'ancientWallDark';
  }

  // 0 = 地面，4 = 阶梯 / 斜坡
  if (surf === 0 || surf === 4) {
    if ((co === 'Water' || co === 'TSpawn' || co === 'Tunnel') && cy < 47) return 'ancientDirt';
    if (co === 'Ramp' && surf === 4) return 'ancientWood';
    if (co === 'BombsiteA') return surf === 4 ? 'ancientStone' : 'ancientOchre';
    if (co === 'TopofMid') return 'ancientOchre';
    if (co === 'SideEntrance' || co === 'Tunnel') return 'ancientWallDark';
    if (co === 'Outside' || co === 'Ruins' || co === 'TSideLower' || co === 'TSideUpper' || co === 'Water') {
      return surf === 4 ? 'ancientStone' : 'ancientDirt';
    }
    return 'ancientStone';
  }

  // 3 = 掩体/支柱/低墙（仅对真实 CS2 木箱/木屋赋予木质，石墙下半部与主体保持完全一致，零锯齿）
  if (surf === 3) {
    // A 包点三箱 / 默认木箱群
    if (co === 'BombsiteA' && cx >= 1110 && cx <= 1295 && cz >= 1030 && cz <= 1230 && cy < 385) return 'crate';
    // A 包点大箱（风化砂岩祭坛石箱）
    if (co === 'BombsiteA' && cx >= 740 && cx <= 930 && cz >= 860 && cz <= 1050 && cy < 380) return 'ancientOchre';
    // B 包点标志性中心玛雅巨柱（潮湿石灰岩巨柱）
    if (co === 'BombsiteB' && cx >= 3164 && cx <= 3320 && cz >= 1776 && cz <= 1908) return 'ancientStone';
    // B 门 / B 坡木屋与脚手架隔板
    if (co === 'TSideLower' && cx >= 3180 && cx <= 3460 && cz >= 2420 && cz <= 2640 && cy < 410) return 'ancientWood';
    // 遗迹低矮军用木箱
    if (co === 'Ruins' && cx >= 3320 && cx <= 3500 && cz >= 3160 && cz <= 3340 && cy < 285) return 'crate';
  }

  // 2 = 建筑立面（纯按报点写实低反照率配色，零锯齿切缝）
  if (co === 'House' || co === 'TopofMid') return 'ancientRedWall';     // 做旧暗陶红「红屋」
  if (co === 'SideEntrance' || co === 'Tunnel') return 'ancientWallDark'; // 阴暗潮湿「黑屋 / 隧道」
  if (co === 'BombsiteA' || co === 'MainHall') return 'ancientOchre';   // A 包与 A 主道风化暖砂岩
  if (co === 'Ruins' || co === 'Water') return 'ancientMossStone';      // 遗迹与水岸雨林苔石
  // BombsiteB / Alley / Ramp / Middle / SideHall(Donut) / CTSpawn / Outside / TSpawn / TSideLower / TSideUpper
  return 'ancientStone';                                                // 潮湿中深灰玛雅石灰岩
}

// 脚步声与穿墙物理材质判定（木箱与 B 门木屋可真实穿射！）
export function resolvePhysicsMat(co, surf, matKey) {
  if (matKey === 'crate' || matKey === 'ancientWood') {
    return { mat: 'wood', pen: surf === 3 || co === 'TSideLower' || co === 'Ramp' };
  }
  if (matKey === 'ancientDirt') return { mat: 'sand', pen: false };
  return { mat: 'stone', pen: false };
}

// ----------------------------------------------------------------------
//  纯视觉英雄装饰层（零碰撞/零射线改动，100% 保持 99.25% Valve 3D 视线精度！）
//  · T 出生点与东水池真实海拔透明反光水面 (y=43.2) + 丛林浮萍
//  · 外围神庙悬崖与 B 中庭巨型热带棕榈树（合批至 bark / ancientFoliage）
//  · 室内神庙/甜甜圈/红屋/黑屋/A主道/石洞顶棚暖光火把灯（合批至 lamp）
//  · 贴合 Valve 精确地面高度的 A / B 包点红漆标识与苔藓地渍贴花
// ----------------------------------------------------------------------
function makePalmFrond(len, droop) {
  const P = [], N = [], U = [];
  const seg = 8;
  const spine = t => [0, -droop * len * t * t + len * 0.28 * t, len * t];
  for (let s = 0; s < seg; s++) {
    const t0 = s / seg, t1 = (s + 1) / seg;
    const a = spine(t0), b = spine(t1);
    const w = Math.sin(Math.PI * Math.min(1, t0 * 1.15 + 0.12)) * len * 0.20;
    for (const side of [-1, 1]) {
      const tip = [side * w, a[1] - w * 0.55, (a[2] + b[2]) * 0.5 + w * 0.25];
      P.push(...a, ...b, ...tip);
      N.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      U.push(0, t0, 0, t1, 1, (t0 + t1) * 0.5);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}

export function decorateHeroProps(map, B, world, M, r) {
  const nav = map.valveNav;

  // 1. 标志性丛林浅水池透明波纹水面 (y=43.2，自动贴合 Valve 真实河床 y=35..43 并在干台阶下自然收边)
  const wy = 43.2;
  // T 出生点北侧涉水浅潭
  B.wquad('ancientWater',
    [1720, wy, 3570], [2235, wy, 3570], [2235, wy, 3945], [1720, wy, 3945],
    [0, 1, 0], 224, [0.94, 0.98, 0.96, 0.92]);
  // 东侧 Water 丛林池塘（连接 Tunnel 与 Ruins）
  B.wquad('ancientWater',
    [2885, wy, 3715], [3195, wy, 3715], [3195, wy, 4120], [2885, wy, 4120],
    [0, 1, 0], 224, [0.94, 0.98, 0.96, 0.92]);

  // 2. 热带丛林棕榈树（仅栽种在经验证的非可行走外围神庙高台/悬崖，绝不挡视线与走位）
  const M4 = () => new THREE.Matrix4();
  const palmAnchors = [
    [1620, 138, 4120, 310],  // T 出生点西侧丛林高台
    [2300, 124, 4180, 320],  // T 出生点东侧丛林高台
    [3260, 67, 3960, 340],   // 水池东岸热带雨林
    [340, 288, 2960, 290],   // A 外院西崖
    [1560, 407, 2500, 260],  // 中路西侧神庙城垛
    [2520, 275, 1480, 320],  // 中路-B 间遗迹中庭
    [3440, 496, 1240, 270],  // B 小 / B 长中央标志性丛林中庭树冠
    [2460, 356, 560, 290],   // 警家东侧神庙崖壁
    [1620, 494, 420, 240],   // 警家西侧神庙屋顶
    [3860, 361, 2320, 290],  // B 坡东侧丛林山脊
    [3860, 463, 1520, 260],  // B 包点东侧丛林山脊
    [180, 423, 1240, 270],   // A 包点西侧雨林悬崖
  ];
  const frondGeoA = makePalmFrond(118, 0.44);
  const frondGeoB = makePalmFrond(98, 0.56);
  const trunkSegs = 6;
  for (let pi = 0; pi < palmAnchors.length; pi++) {
    const [bx, by, bz, hgt] = palmAnchors[pi];
    const leanX = ((pi * 37 % 11) - 5) * 6;
    const leanZ = ((pi * 53 % 11) - 5) * 6;
    let prev = [bx, by, bz];
    for (let s = 0; s < trunkSegs; s++) {
      const t = (s + 1) / trunkSegs;
      const nx = bx + leanX * t * t, nz = bz + leanZ * t * t, ny = by + hgt * t;
      const len = Math.hypot(nx - prev[0], ny - prev[1], nz - prev[2]);
      const cyl = new THREE.CylinderGeometry(7.2 - t * 2.6, 8.4 - t * 2.6, len, 7);
      const m = M4().lookAt(new THREE.Vector3(...prev), new THREE.Vector3(nx, ny, nz), new THREE.Vector3(0, 0, 1));
      m.multiply(M4().makeRotationX(Math.PI / 2));
      m.setPosition((prev[0] + nx) * 0.5, (prev[1] + ny) * 0.5, (prev[2] + nz) * 0.5);
      B.geo('bark', cyl, m, 0.72 + t * 0.25);
      cyl.dispose();
      prev = [nx, ny, nz];
    }
    const top = new THREE.Vector3(...prev);
    for (let k = 0; k < 9; k++) {
      const ang = (k / 9) * Math.PI * 2 + pi * 0.5;
      B.geo('ancientFoliage', k % 2 ? frondGeoA : frondGeoB, M4().makeRotationY(ang).setPosition(top), 0.86 + (k % 3) * 0.06);
    }
  }
  frondGeoA.dispose();
  frondGeoB.dispose();

  // 3. 玛雅神庙雕刻石门楣与黄金纹饰框（严格贴合实测 Valve .mesh 门洞尺寸，纯视觉零 LOS/碰撞影响）
  const portals = [
    ['z', 1648, 1846, 1976, 368, 501, 18, 'ancientStone'],  // 红屋正面拱门 (House <-> Mid)
    ['x', 1368, 2005, 2166, 310, 423, 18, 'ancientStone'],  // 甜甜圈东拱门 (Donut <-> Mid)
    ['z', 1496, 994, 1152, 290, 411, 18, 'ancientOchre'],   // 甜甜圈北拱门 (Donut <-> A Site)
    ['z', 1632, 310, 468, 292, 395, 18, 'ancientOchre'],    // A 主道入口石门 (A Main <-> A Site)
    ['x', 3024, 1674, 1805, 338, 520, 18, 'ancientStone'],  // 黑屋北出口石门 (Cave <-> B Site)
    ['x', 1292, 649, 738, 298, 483, 16, 'ancientOchre'],    // 神庙 / CT 石门 (Temple <-> A Site)
    ['x', 2268, 3692, 3832, 44, 168, 18, 'ancientStone'],   // 水下石洞西门 (T Spawn <-> Tunnel)
  ];
  for (const [axis, pos, span0, span1, floorY, ceilY, depth, stoneMat] of portals) {
    const jw = 10, lh = 14, hd = depth * 0.5;
    if (axis === 'z') {
      B.box(stoneMat, [span0 - 2, floorY, pos - hd], [span0 + jw, ceilY, pos + hd], { uv: 128, ao: floorY, color: 0.92 });
      B.box(stoneMat, [span1 - jw, floorY, pos - hd], [span1 + 2, ceilY, pos + hd], { uv: 128, ao: floorY, color: 0.92 });
      B.box(stoneMat, [span0 - 6, ceilY - lh, pos - hd - 3], [span1 + 6, ceilY + 5, pos + hd + 3], { uv: 128, bottom: true, color: 0.86 });
      B.box('ancientTempleGold', [span0 - 2, ceilY - lh - 4, pos - hd - 4], [span1 + 2, ceilY - lh + 1, pos + hd + 4], { uv: 96, bottom: true, color: 1.0 });
    } else {
      B.box(stoneMat, [pos - hd, floorY, span0 - 2], [pos + hd, ceilY, span0 + jw], { uv: 128, ao: floorY, color: 0.92 });
      B.box(stoneMat, [pos - hd, floorY, span1 - jw], [pos + hd, ceilY, span1 + 2], { uv: 128, ao: floorY, color: 0.92 });
      B.box(stoneMat, [pos - hd - 3, ceilY - lh, span0 - 6], [pos + hd + 3, ceilY + 5, span1 + 6], { uv: 128, bottom: true, color: 0.86 });
      B.box('ancientTempleGold', [pos - hd - 4, ceilY - lh - 4, span0 - 2], [pos + hd + 4, ceilY - lh + 1, span1 + 2], { uv: 96, bottom: true, color: 1.0 });
    }
  }

  // 4. 室内石殿暖光神庙火盆/石灯（先在核心石殿中轴对称布置，再按 Valve .nav 顶棚补充，避开门框防偏心）
  const placedLamps = [];
  const addLantern = (lx, ceilY, lz) => {
    placedLamps.push([lx, ceilY, lz]);
    const lampY = ceilY - 7;
    B.box('ancientStone', [lx - 9, lampY + 2, lz - 9], [lx + 9, ceilY, lz + 9], { uv: 64, color: 0.72 });
    B.box('ancientTempleGold', [lx - 8.5, lampY + 0.5, lz - 8.5], [lx + 8.5, lampY + 3.5, lz + 8.5], { uv: 48, color: 0.95 });
    B.box('lamp', [lx - 6, lampY - 4, lz - 6], [lx + 6, lampY + 1, lz + 6], { bottom: true, color: 0.96 });
  };
  // 核心石殿对称中轴暖光灯（精准贴合实测 Valve .nav 顶棚）
  addLantern(1911, 604, 1545); // 红屋中轴顶灯
  addLantern(1275, 470, 2085); // 甜甜圈东厅中轴顶灯
  addLantern(1073, 534, 1785); // 甜甜圈中心中轴顶灯
  addLantern(2950, 583, 1740); // 黑屋北厅中轴顶灯
  addLantern(390, 518, 1860);  // A 主道中轴顶灯
  addLantern(2449, 168, 3762); // 水下石洞中轴顶灯

  const indoorLampCos = new Set(['House', 'SideHall', 'MainHall', 'SideEntrance', 'Tunnel', 'BombsiteA']);
  const nearPortal = (x, z) => portals.some(([axis, pos, s0, s1]) =>
    axis === 'z' ? (Math.abs(z - pos) < 85 && x > s0 - 40 && x < s1 + 40)
                 : (Math.abs(x - pos) < 85 && z > s0 - 40 && z < s1 + 40));
  const { nAreas, areaCeil, areaCallout } = nav.cs2n;
  for (let a = 0; a < nAreas; a++) {
    const ceilY = areaCeil[a];
    if (ceilY <= 0) continue;
    const co = nav.calloutNames[areaCallout[a]];
    if (!indoorLampCos.has(co)) continue;
    const lx = nav.cx[a], ly = nav.cy[a], lz = nav.cz[a];
    if (ceilY - ly < 108 || nearPortal(lx, lz)) continue;
    if (placedLamps.some(p => Math.hypot(p[0] - lx, p[2] - lz) < 220)) continue;
    addLantern(lx, ceilY, lz);
    if (placedLamps.length >= 26) break;
  }

  // 5. 精准贴合 Valve 真实地面的 A / B 包点喷漆与丛林苔藓风化贴花（合批为 3 个 Mesh）
  const decalBatches = new Map();
  const tmpObj = new THREE.Object3D();
  const addDecal = (tex, x, y, z, rx, ry, rz, w, h = w) => {
    let list = decalBatches.get(tex);
    if (!list) decalBatches.set(tex, list = { P: [], N: [], U: [] });
    const g = new THREE.PlaneGeometry(w, h);
    tmpObj.position.set(x, y, z); tmpObj.rotation.set(rx, ry, rz); tmpObj.updateMatrix();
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
  // 紧贴真实 Valve 地面（A 包点中心 y=260.4，B 包点中心柱东侧 y=338.3）
  addDecal(tA, 1066, 260.45, 1036, -Math.PI / 2, 0, 0, 128, 128);
  addDecal(tB, 3440, 338.35, 1805, -Math.PI / 2, 0, 0, 124, 124);

  const grimeTex = grimeDecal(47, [54, 72, 42]);
  let gCount = 0;
  for (let k = 0; k < 140 && gCount < 38; k++) {
    const a = Math.floor(r() * nAreas);
    if (!nav.reachable[a] || areaCeil[a] > 0) continue;
    const co = nav.calloutNames[areaCallout[a]];
    if (co === 'Water' || co === 'TSpawn' || co === 'Ramp') continue;
    if (nav.maxYArr[a] - nav.minYArr[a] > 3) continue; // 仅平地，防斜坡穿插
    const s = 96 + r() * 130;
    addDecal(grimeTex, nav.cx[a], nav.cy[a] + 0.35, nav.cz[a], -Math.PI / 2, 0, r() * 6.28, s, s);
    gCount++;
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
}

// ----------------------------------------------------------------------
//  路线、阵营分路与出生点判定（优先消费精确 Valve rawCo，保留坐标兜底）
// ----------------------------------------------------------------------
export function isSpawnCell(cx, cz, y = 0, rawCo = '') {
  if (rawCo) return rawCo === 'CTSpawn' || rawCo === 'TSpawn';
  const wx = cx * 32, wz = cz * 32;
  if (wx >= 1600 && wx <= 2250 && wz >= 3450 && wz <= 4450) return true;
  if (wx >= 1650 && wx <= 2360 && wz >= 140 && wz <= 950) return true;
  return false;
}

export function classifyLane(cx, cz, y = 0, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo) {
    if (rawCo === 'BombsiteA' || rawCo === 'MainHall' || rawCo === 'Outside' || rawCo === 'SideHall') return 'A';
    if (rawCo === 'BombsiteB' || rawCo === 'Alley' || rawCo === 'SideEntrance' || rawCo === 'Ramp' || rawCo === 'Ruins' || rawCo === 'TSideLower') return 'B';
    return 'mid';
  }
  const wx = cx * 32;
  if (wx < 1500) return 'A';
  if (wx > 2480) return 'B';
  return 'mid';
}

export function classifyRoute(cx, cz, y = 0, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo) {
    if (rawCo === 'MainHall' || rawCo === 'Outside' || rawCo === 'BombsiteA') return 'A_long';
    if (rawCo === 'SideHall') return 'A_short';
    if (rawCo === 'Water' || rawCo === 'Tunnel' || rawCo === 'Ruins' || rawCo === 'Ramp' || rawCo === 'TSideLower' || rawCo === 'BombsiteB' || rawCo === 'Alley') return 'B_rush';
    if (rawCo === 'SideEntrance' || rawCo === 'TSideUpper') return 'Mid_to_B';
    if (rawCo === 'Middle' || rawCo === 'TopofMid' || rawCo === 'House') return cx * 32 < 1860 ? 'A_short' : 'Mid_to_B';
    return null;
  }
  const wx = cx * 32;
  if (wx < 1000) return 'A_long';
  if (wx < 1550) return 'A_short';
  if (wx > 3000) return 'B_rush';
  return 'Mid_to_B';
}

// ----------------------------------------------------------------------
//  全 3D Valve 真实世界坐标战术点位（全部通过 ValveNav reachable + TriBVH hullFits 验证！）
// ----------------------------------------------------------------------
export const ANCIENT_BOT_SPOTS = {
  saveSpot: [2072, 241, 607],                                     // CT 出生点深位
  holdA: [
    { c: [1063, 310, 666],  look: [664, 270, 1263], alt: [1043, 300, 1583] }, // 神庙高台架 A 主道与甜甜圈
    { c: [1324, 271, 958],  look: [664, 270, 1263], alt: [1043, 300, 1583] }, // CT 口架 A 主道与甜甜圈
    { c: [1150, 297, 1082], look: [664, 270, 1263], alt: [1043, 300, 1583] }, // 三箱后架 A 主道与甜甜圈
    { c: [700, 263, 961],   look: [501, 284, 1708], alt: [1084, 265, 1183] }, // 大箱 / 西高台架 A 主道与包点
    { c: [1043, 300, 1583], look: [1335, 315, 2028], alt: [664, 270, 1263] }, // 甜甜圈北口控甜甜圈与 A 包
  ],
  holdB: [
    { c: [3163, 338, 1520], look: [2960, 364, 1865], alt: [3641, 322, 2174] }, // B 小架黑屋口与 B 坡直道
    { c: [3657, 336, 1435], look: [3698, 323, 2154], alt: [2960, 364, 1865] }, // B 长架 B 坡直道与黑屋
    { c: [3640, 361, 1937], look: [2960, 364, 1865], alt: [3698, 323, 2154] }, // 暗角 (Dark) 交叉火力架黑屋与坡顶
    { c: [3480, 338, 1620], look: [3698, 323, 2154], alt: [2960, 364, 1865] }, // 中心柱北后点架 B 坡与黑屋
    { c: [2960, 364, 1865], look: [2856, 388, 2218], alt: [3312, 341, 1871] }, // 黑屋口前顶控洞穴与 B 包
  ],
  holdMid: [
    { c: [1945, 371, 1568], look: [1859, 246, 2539], alt: [1447, 307, 2029] }, // 红屋 (Red Room) 狙击直架中路
    { c: [1932, 375, 1738], look: [1859, 246, 2539], alt: [2423, 365, 2729] }, // 中路坡顶前顶架中路与猎豹口
    { c: [1447, 307, 2029], look: [1859, 246, 2539], alt: [1932, 375, 1738] }, // 甜甜圈中路口侧架中路与红屋
  ],
  routes: {
    A_long: {
      site: 'A',
      rally: [904, 190, 3200],
      next: [
        [569, 270, 2686],
        [478, 290, 2235],
        [501, 284, 1708],
        [664, 270, 1263],
        [952, 264, 1138],
      ],
      looks: [
        [501, 284, 1708],
        [501, 284, 1708],
        [664, 270, 1263],
        [1063, 310, 666],
        [1324, 271, 958],
      ],
      smoke: [1345, 273, 992],
      flash: [775, 263, 1158],
    },
    A_short: {
      site: 'A',
      rally: [1398, 245, 2729],
      next: [
        [1859, 246, 2539],
        [1750, 268, 2161],
        [1335, 315, 2028],
        [1106, 300, 1651],
        [1084, 265, 1183],
      ],
      looks: [
        [1932, 375, 1738],
        [1945, 371, 1568],
        [1106, 300, 1651],
        [1063, 310, 666],
        [1324, 271, 958],
      ],
      smoke: [1912, 373, 1669],
      flash: [1043, 300, 1583],
    },
    B_rush: {
      site: 'B',
      rally: [3024, 40, 3821],
      next: [
        [3509, 213, 3219],
        [3654, 219, 2632],
        [3698, 323, 2154],
        [3567, 350, 1944],
        [3421, 341, 1805],
      ],
      looks: [
        [3654, 219, 2632],
        [3698, 323, 2154],
        [3657, 336, 1435],
        [3480, 338, 1620],
        [3163, 338, 1520],
      ],
      smoke: [3657, 336, 1435],
      flash: [3586, 349, 1799],
    },
    Mid_to_B: {
      site: 'B',
      rally: [1859, 246, 2539],
      next: [
        [2423, 365, 2729],
        [2854, 397, 2674],
        [2856, 388, 2218],
        [2960, 364, 1865],
        [3312, 341, 1871],
      ],
      looks: [
        [1932, 375, 1738],
        [2856, 388, 2218],
        [2960, 364, 1865],
        [3163, 338, 1520],
        [3640, 361, 1937],
      ],
      smoke: [3153, 338, 1490],
      flash: [3163, 338, 1520],
    },
  },
  plantA: [
    [1072, 265, 1060],                                            // A 默认下包点
    [877, 264, 1068],                                             // A 大箱侧下包点
    [952, 264, 1138],                                             // A 中心下包点
    [1084, 265, 1183],                                            // A 甜甜圈侧下包点
  ],
  plantB: [
    [3421, 341, 1805],                                            // B 中心柱东默认包点
    [3312, 341, 1871],                                            // B 中心柱西侧包点
    [3567, 350, 1944],                                            // B 暗角前包点
    [3464, 339, 2020],                                            // B 南侧包点
  ],
  postA: [
    { c: [476, 288, 1511],  look: [1072, 265, 1060], alt: [1324, 271, 958] },  // A 主道出口守包
    { c: [1141, 299, 1568], look: [1072, 265, 1060], alt: [1063, 310, 666] },  // 甜甜圈守包
    { c: [520, 263, 1005],  look: [1072, 265, 1060], alt: [1324, 271, 958] },  // A 西高台守包
    { c: [665, 274, 1355],  look: [1063, 310, 666],  alt: [1324, 271, 958] },  // A 主道东角守包
  ],
  postB: [
    { c: [2960, 364, 1865], look: [3421, 341, 1805], alt: [3163, 338, 1520] }, // 黑屋口守包
    { c: [3641, 322, 2174], look: [3421, 341, 1805], alt: [3657, 336, 1435] }, // B 坡顶守包
    { c: [3640, 361, 1937], look: [3312, 341, 1871], alt: [3163, 338, 1520] }, // 暗角守包
    { c: [3239, 343, 1962], look: [3163, 338, 1520], alt: [3657, 336, 1435] }, // 中心柱南守包
  ],
};
export const botSpots = ANCIENT_BOT_SPOTS;
