// ======================================================================
//  地图「炼狱小镇 Inferno」(de_inferno) —— Route A 官方 Valve CS2 混合引擎版
//  · 几何源：官方 CS2 `ClientVersion 2000955` (`de_inferno.cs2m.gz` 112,518 三角面 + 24 射线烘焙 AO)
//  · 导航源：官方 CS2 Valve `.nav` (`de_inferno.cs2n.gz` 2,739 凸多边形, 23 官方报点, 100% 步行面匹配)
//  · 视觉层：按官方报点 × 表面法线精细分配托斯卡纳意式古镇 PBR 材质 + B 喷泉半透明水面 +
//            贴墙 A/B 红漆喷标 + 室内暖光吊灯 + 古镇电线（纯视觉，零干扰 99%+ Valve 3D 视线！）
// ======================================================================
import * as THREE from 'three';
import { siteDecal, grimeDecal } from './textures.js';

export const valve = true;
export { CS2M_GZ_B64 as cs2mB64, CS2N_GZ_B64 as cs2nB64 } from './maps_data/de_inferno.b64.js';
export const seed = 20261229;

// ---------------- 1. 全部 23 个官方 Valve 报点 → 中文战术显示名 ----------------
export const calloutDisplay = {
  TSpawn: '匪家 (T)',
  CTSpawn: '警家 (CT)',
  TRamp: '匪坡',
  LowerMid: '侧道/低中路',
  Middle: '中路',
  TopofMid: '中路坡顶',
  SecondMid: '二道',
  BackAlley: '后巷',
  Underpass: '下水道',
  Banana: '香蕉道',
  BombsiteB: 'B 包点',
  Ruins: '教堂/废墟',
  Arch: '拱门',
  Library: '书房',
  BombsiteA: 'A 包点',
  Pit: '大坑',
  Quad: 'A 小/Quad',
  Balcony: 'A 二楼阳台',
  Apartments: 'A 二楼',
  Upstairs: '匪二楼梯',
  Kitchen: '厨房',
  Bridge: '木桥',
  Deck: '二楼廊台',
};

export const siteAreas = {
  A: ['A 包点', '大坑', 'A 小/Quad', 'A 二楼阳台', 'A 二楼', '匪二楼梯', '厨房', '木桥', '二楼廊台', '拱门', '书房'],
  B: ['B 包点', '香蕉道', '教堂/废墟'],
};

export const midAreas = ['中路', '中路坡顶', '匪坡', '侧道/低中路', '二道', '后巷', '下水道'];

// ---------------- 2. 托斯卡纳午后暖阳照明、写实天空与高清雷达配色（CS2 Source 2 写实晚午意式古镇） ----------------
export const skyPreset = 'inferno';
export const aoRange = [0.52, 0.96];

export const radarTheme = {
  bg: '#10141b',
  outdoor: [204, 186, 156],
  indoor: [132, 118, 102],
  lower: [88, 138, 174],
  wallStroke: 'rgba(255,248,236,0.80)',
};

export const lightingHint = {
  skyPreset: 'inferno',
  exposure: 0.93,
  envIntensity: 0.44,
  sunColor: 0xffd9ab,
  sunIntensity: 2.35,
  sunOffset: [-1400, 3600, 1650],
  hemiSky: 0x94b2d0,
  hemiGround: 0x967c62,
  hemiIntensity: 0.88,
  fillColor: 0xe6cda8,
  fillIntensity: 0.40,
  fogColor: 0xbcae98,
  fogNear: 7000,
  fogFar: 15000,
  aoRange,
};

// ---------------- 2b. 交互式 CS2 3D 意式木门（精准实测官方 Valve .mesh 门洞中心、宽/高与双向开门净空） ----------------
export const doors = [
  // 锅炉房木门 (TopofMid <-> Boiler 台阶口，实测门洞 70.9x114.7u，向锅炉房内侧 -X 净空 126u)
  {
    id: 'boiler_door',
    x: 3146.0, y: 240.4, z: 3324.1,
    w: 70, h: 112, thick: 4,
    yaw: Math.PI / 2,
    double: false, hinge: 1, swingDir: 1,
    mat: 'infernoWood', frameMat: 'dark',
    startOpen: false, breakable: true, hp: 150,
    label: '锅炉房木门',
  },
  // A 二楼 -> 阳台木门 (Apartments <-> Balcony，实测门洞 69.7x115.8u，北框铰链向外贴阳台墙 +X 净空 160u，零阻挡二楼转角)
  {
    id: 'apts_balcony_door',
    x: 3786.0, y: 368.7, z: 3845.3,
    w: 66, h: 112, thick: 4,
    yaw: Math.PI / 2,
    double: false, hinge: -1, swingDir: -1,
    mat: 'infernoWood', frameMat: 'dark',
    startOpen: false, breakable: true, hp: 150,
    label: '阳台木门',
  },
  // A 二楼走廊双开木门 (T-Apts/Boiler <-> CT-Apts，实测门洞 94.3x111.1u，向东走廊 +X 净空 160u)
  {
    id: 'apts_hall_door',
    x: 3152.0, y: 368.2, z: 3967.7,
    w: 92, h: 108, thick: 4,
    yaw: Math.PI / 2,
    double: true, hinge: 1, swingDir: -1,
    mat: 'infernoWood', frameMat: 'dark',
    startOpen: false, breakable: true, hp: 160,
    label: '二楼走廊木门',
  },
  // 匪二楼入口木门 (LowerMid/SecondMid <-> Upstairs，实测门洞 66.4x109.7u，向内 +Z 净空 99.6u)
  {
    id: 't_apts_door',
    x: 1293.0, y: 160.3, z: 3239.0,
    w: 64, h: 106, thick: 4,
    yaw: 0,
    double: false, hinge: 1, swingDir: -1,
    mat: 'infernoWood', frameMat: 'dark',
    startOpen: false, breakable: true, hp: 150,
    label: '匪二楼木门',
  },
  // 书房木门 (BombsiteA <-> Library，实测门洞 72.1x107.4u，向书房内 +X 净空 160u)
  {
    id: 'library_door',
    x: 4292.0, y: 279.3, z: 2530.2,
    w: 70, h: 104, thick: 4,
    yaw: Math.PI / 2,
    double: false, hinge: 1, swingDir: -1,
    mat: 'infernoWood', frameMat: 'dark',
    startOpen: false, breakable: true, hp: 150,
    label: '书房木门',
  },
  // 教堂/废墟重型木门 (Ruins，实测门洞 72.4x115.9u，默认敞开贴墙，可交互关门/射击破坏)
  {
    id: 'ruins_church_door',
    x: 3072.6, y: 240.0, z: 622.3,
    w: 71, h: 112, thick: 4.5,
    yaw: 0,
    double: false, hinge: 1, swingDir: -1,
    mat: 'infernoWood', frameMat: 'dark',
    startOpen: true, breakable: true, hp: 160,
    label: '教堂木门',
  },
];

// ---------------- 3. 逐三角面 CS2 Source 2 意式古镇 PBR 材质路由器（按官方报点统一着色，零锯齿接缝！） ----------------
// CS2M v2 tri_surf: 0=floor, 1=ceiling, 2=wall, 3=cover_box, 4=ramp_stairs, 5=upper_facade_roof
const INDOOR_WOOD_CO = new Set(['Apartments', 'Upstairs', 'Kitchen', 'Deck', 'Bridge', 'Balcony', 'Library']);
const STONE_PLAZA_CO = new Set(['BombsiteA', 'BombsiteB', 'Ruins']);
const STONE_WALL_CO = new Set(['Ruins', 'Arch']);
const PEACH_WALL_CO = new Set(['Banana', 'Balcony', 'Apartments', 'SecondMid', 'BackAlley', 'Upstairs', 'Bridge', 'Deck']);
const OCHRE_WALL_CO = new Set(['Middle', 'Pit', 'Quad', 'Library', 'TRamp']);

function wallMatOf(co) {
  if (co === 'Underpass') return 'infernoBrick';
  if (STONE_WALL_CO.has(co)) return 'infernoStone';
  if (PEACH_WALL_CO.has(co)) return 'infernoStuccoPeach';
  if (OCHRE_WALL_CO.has(co)) return 'infernoStuccoOchre';
  return 'infernoStuccoCream';
}

export function resolveMaterial(co, surf, nx, ny, nz, cx, cy, cz) {
  // B 包点中央雕花纯白大理石喷泉（完整覆盖八角基座、池沿顶面与双层喷泉柱尖顶 y=268..470，零锯齿切面）
  if (co === 'BombsiteB') {
    const fdx = cx - 2225, fdz = cz - 881;
    if (fdx * fdx + fdz * fdz < 16900 && cy < 470 && (cy > 278 || (surf !== 0 && cy > 268))) {
      return 'infernoMarble';
    }
  }

  // 5: 意大利红陶瓦屋顶 & 与下墙无缝衔接的高层山墙
  if (surf === 5) {
    if (ny > 0.35) return 'infernoTerracottaRoof';
    return wallMatOf(co);
  }

  // 0 & 4: 地面、斜坡与阶梯
  if (surf === 0 || surf === 4) {
    if (INDOOR_WOOD_CO.has(co)) return 'infernoWood';
    if (co === 'Underpass') return 'floorDark';
    if (STONE_PLAZA_CO.has(co)) return 'infernoStone';
    return 'infernoCobble';
  }

  // 1: 室内吊顶与拱廊顶棚（无缝衔接同报点拱墙）
  if (surf === 1) {
    if (co === 'Underpass') return 'infernoBrick';
    if (STONE_WALL_CO.has(co)) return 'infernoStone';
    if (INDOOR_WOOD_CO.has(co) || co === 'Quad' || co === 'TopofMid') return 'infernoWood';
    return wallMatOf(co);
  }

  // 3: 战术掩体箱、棺材位、半墙、书架与阳台木件（按报点统一着色，零跨三角形高度切缝）
  if (surf === 3) {
    if (co === 'BombsiteB') {
      if (cz < 480 && cx > 2180) return 'infernoMarble'; // 棺材位 Coffins（白色大理石石棺）
      return 'crate';                                    // 一箱/二箱/新箱木箱掩体
    }
    if (co === 'BombsiteA') return 'crate';              // A 包点默认箱/木箱掩体
    if (co === 'Banana') return 'infernoStone';          // 香蕉道石灰岩半墙与车位石台
    if (co === 'Underpass') return 'infernoBrick';
    if (INDOOR_WOOD_CO.has(co) || co === 'Pit') return 'infernoWood';
    return 'infernoStone';
  }

  // 2: 建筑立面墙体（纯按官方报点统一着色：香蕉道/阳台/二楼/二道柔粉暖桃、中路/大坑/A小/书房金黄赭石、A/B包点/中路坡顶/警匪家阳光象牙白、教堂/拱门石灰岩）
  return wallMatOf(co);
}

// 脚步声与子弹穿透材质
export function resolvePhysicsMat(co, surf, matKey) {
  if (matKey === 'crate' || matKey === 'infernoWood' || matKey === 'infernoGreenShutter') {
    return { mat: 'wood', pen: surf === 3 || matKey === 'crate' };
  }
  return { mat: 'stone', pen: false };
}

// ---------------- 4. 纯视觉英雄细节层（B 喷泉半透明水面、精准贴面 A/B 喷标、室内暖灯、古镇电线） ----------------
// 严守契约：绝不向 world 添加遮挡射线的物理盒，100% 保留 99.0%+ 官方 Valve 3D LOS！
export function decorateHeroProps(map, B, world, M, r) {
  const M4 = () => new THREE.Matrix4();

  // 1) B 包点中央喷泉半透明涟漪水面（精确贴合 Valve 实测池面 y=294.5，外半径 82u 绕开中心石柱 r=18u）
  {
    const fcx = 2225, fcy = 295.6, fcz = 881;
    const ringGeo = new THREE.RingGeometry(18, 82, 8);
    ringGeo.rotateX(-Math.PI / 2);
    B.geo('ancientWater', ringGeo, M4().makeTranslation(fcx, fcy, fcz), 0.96, 128);
    ringGeo.dispose();
  }

  // 2) 意大利古镇建筑立面木门与托斯卡纳柏绿色百叶窗（全部经 Valve .mesh 法线/平整度实测 dev<=2u，零悬空、零碰撞）
  const addFacadeDoor = (x, hintFy, z, nx, nz) => {
    const yaw = Math.atan2(nx, nz);
    const tx = Math.cos(yaw), tz = -Math.sin(yaw);
    const fl = world.raycast(x + nx * 16, hintFy + 36, z + nz * 16, 0, -1, 0, 80);
    const fy = fl ? (hintFy + 36 - fl.t) : hintFy;
    B.rotBox('dark', x + nx * 0.8, fy, z + nz * 0.8, 46, 88, 3.0, yaw, { uv: 96, color: 0.85 });
    B.rotBox('infernoWood', x + nx * 1.6, fy, z + nz * 1.6, 39, 84, 3.6, yaw, { ao: fy, uv: 96, color: 0.92 });
    B.rotBox('infernoWood', x + nx * 2.2, fy + 10, z + nz * 2.2, 27, 26, 3.6, yaw, { uv: 64, color: 0.72 });
    B.rotBox('infernoWood', x + nx * 2.2, fy + 44, z + nz * 2.2, 27, 30, 3.6, yaw, { uv: 64, color: 0.72 });
    B.rotBox('dark', x + nx * 2.8 + tx * 13, fy + 36, z + nz * 2.8 + tz * 13, 2.4, 9, 4.4, yaw, { uv: 32, color: 0.9 });
  };
  const addGreenShutterWindow = (x, cy, z, nx, nz) => {
    const yaw = Math.atan2(nx, nz);
    const tx = Math.cos(yaw), tz = -Math.sin(yaw);
    const y0 = cy - 23;
    B.rotBox('dark', x + nx * 0.7, y0, z + nz * 0.7, 28, 46, 2.0, yaw, { uv: 64, color: 0.85 });
    B.rotBox('infernoGreenShutter', x + nx * 1.4 - tx * 20.5, y0, z + nz * 1.4 - tz * 20.5, 13, 46, 3.2, yaw, { uv: 64, color: 0.96 });
    B.rotBox('infernoGreenShutter', x + nx * 1.4 + tx * 20.5, y0, z + nz * 1.4 + tz * 20.5, 13, 46, 3.2, yaw, { uv: 64, color: 0.96 });
    B.rotBox('infernoWood', x + nx * 1.5, y0, z + nz * 1.5, 2.4, 46, 2.6, yaw, { uv: 64, color: 0.8 });
    B.rotBox('infernoWood', x + nx * 1.5, cy - 1, z + nz * 1.5, 28, 2.4, 2.6, yaw, { uv: 64, color: 0.8 });
    B.rotBox('infernoStone', x + nx * 2.4, y0 - 4.5, z + nz * 2.4, 36, 4.5, 6.0, yaw, { uv: 96, color: 0.90 });
  };

  const facadeDoors = [
    // 香蕉道 (Banana) 两侧意式风化木门
    [1904.0, 206.5, 2385.5, 1, 0],
    [2139.7, 227.3, 2149.8, -0.917, -0.398],
    [2016.4, 228.2, 1909.3, 0.883, 0.470],
    [2223.6, 250.7, 1529.2, 0.872, 0.490],
    [2416.0, 251.2, 1508.0, 0, 1],
    // 中路与坡顶 (Middle & TopofMid)
    [2428.0, 204.4, 3196.0, -0.027, -0.998],
    [2857.5, 213.8, 3040.3, 0, 1],
    [3119.9, 232.3, 3039.7, 0, 1],
    [3388.0, 232.0, 3199.0, -1, 0],
    // 二道 (SecondMid)
    [1483.0, 132.2, 3946.5, -0.009, -1],
    [2349.5, 180.9, 3616.0, 0, 1],
    [2263.2, 204.2, 3934.2, 0.029, -0.999],
    // B 包点 & A 包点
    [1832.0, 273.0, 1140.5, 1, 0],
    [2130.0, 273.7, 1228.0, 0, -1],
    [3656.6, 272.0, 3256.6, 1, 0],
    [3722.0, 244.4, 3489.7, 0, 0.999],
    // 拱门、书房、警匪家
    [3604.7, 272.0, 2333.8, 0.999, 0],
    [3848.5, 286.5, 2384.0, 0, 1],
    [4268.3, 271.9, 2100.0, 0, 1],
    [869.3, 116.0, 4165.1, -0.063, -0.998],
    [691.2, 113.4, 3491.8, -0.999, 0],
    [3552.0, 288.0, 1660.0, -1, 0],
  ];
  for (const [dx, dfy, dz, dnx, dnz] of facadeDoors) addFacadeDoor(dx, dfy, dz, dnx, dnz);

  const greenShutters = [
    // 香蕉道 (Banana) 上层绿百叶窗
    [1904.0, 404.5, 2473.4, 1, 0],
    [2077.8, 451.7, 2365.3, -0.966, -0.257],
    [2416.0, 417.0, 1792.7, -0.055, -0.998],
    [2531.4, 417.0, 1342.3, 0.999, -0.028],
    [2744.2, 416.5, 1378.9, -1, 0.017],
    // 中路与坡顶 (Middle & TopofMid) 上层绿百叶窗
    [2205.6, 396.5, 3198.5, 0, -1],
    [2429.6, 371.0, 3199.8, 0.006, -0.997],
    [2924.0, 376.3, 3038.0, 0, 0.999],
    [2990.0, 376.3, 3240.0, 0, -1],
    [3070.6, 388.5, 3240.0, 0, -1],
    [3047.6, 388.5, 3037.9, 0.016, 0.998],
    [3157.8, 438.5, 3326.0, 0.999, 0.012],
    [3452.6, 476.3, 2639.8, -0.014, -0.999],
    // 二道 (SecondMid)
    [2174.9, 421.0, 3959.6, -0.01, -0.999],
    [2486.8, 384.0, 3931.1, 0.003, -1],
    // B 包点 & A 包点
    [1831.3, 420.0, 880.0, 1, 0.02],
    [1970.1, 471.0, 928.7, -1, -0.011],
    [2346.5, 431.0, 1228.0, 0, -1],
    [2764.4, 410.0, 842.7, -0.031, 0.999],
    [3684.3, 398.0, 3487.8, -0.002, 1],
    [3633.2, 395.0, 3760.3, -0.044, -0.999],
    [3833.5, 445.0, 3904.0, 0, -1],
    // 拱门、书房、匪家、警家
    [3685.0, 471.0, 2271.3, -0.012, -1],
    [3874.4, 477.0, 2389.3, 0.023, 1],
    [4424.0, 470.3, 2329.5, -1, 0],
    [4486.4, 511.5, 2637.6, -0.039, -0.999],
    [807.9, 224.3, 3049.9, 0.015, 0.998],
    [695.8, 305.0, 3769.2, -1, 0.016],
    [3436.1, 431.0, 1854.6, 1, -0.015],
    [3854.2, 431.0, 2074.7, -0.011, -0.999],
  ];
  for (const [sx, scy, sz, snx, snz] of greenShutters) addGreenShutterWindow(sx, scy, sz, snx, snz);

  // 3) 室内暖光挂灯（使用 BVH 向上射线精确贴合真实 Valve 室内顶棚，零悬空！）
  const lampAnchors = [
    [2197, 212, 4209], [2989, 408, 3803], [3390, 369, 3993], [3620, 372, 3978], // Apartments
    [1730, 308, 3304], [1406, 308, 3303],                                       // Kitchen & Upstairs
    [4329, 275, 2302], [4435, 274, 2186],                                       // Library
    [2143, 106, 3320],                                                          // Underpass (Mexico)
    [2805, 244, 615], [3072, 244, 643],                                         // Ruins / Church
    [3673, 280, 2386],                                                          // Arch vault
    [3334, 237, 3188],                                                          // Boiler / TopofMid
  ];
  for (const [lx, ly, lz] of lampAnchors) {
    const hit = world.raycast(lx, ly + 40, lz, 0, 1, 0, 220);
    if (!hit) continue;
    const ceilY = ly + 40 + hit.t;
    if (ceilY - ly < 96) continue;
    const drop = Math.min(22, Math.max(10, (ceilY - ly - 88) * 0.25));
    B.box('dark', [lx - 0.8, ceilY - drop, lz - 0.8], [lx + 0.8, ceilY, lz + 0.8]);
    B.box('lamp', [lx - 4.5, ceilY - drop - 5, lz - 4.5], [lx + 4.5, ceilY - drop, lz + 4.5], { bottom: true });
  }

  // 3) 精准射线贴面喷标（A / B 包点地面与邻墙红漆 + 适度鹅卵石地面风化，合批仅 3 个 Mesh）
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
  const snapFloorDecal = (tex, x, hintY, z, size, rot = 0) => {
    const h = world.raycast(x, hintY + 48, z, 0, -1, 0, 120);
    if (!h || h.ny < 0.85) return;
    addDecal(tex, x, hintY + 48 - h.t + 0.6, z, -Math.PI / 2, 0, rot, size, size);
  };
  const snapWallDecal = (tex, ox, oy, oz, dx, dz, size) => {
    const h = world.raycast(ox, oy, oz, dx, 0, dz, 420);
    if (!h || Math.abs(h.ny) > 0.25) return;
    const hx = ox + dx * h.t + h.nx * 1.4;
    const hz = oz + dz * h.t + h.nz * 1.4;
    addDecal(tex, hx, oy, hz, 0, Math.atan2(h.nx, h.nz), 0, size, size);
  };

  const tA = siteDecal('A');
  const tB = siteDecal('B');
  // A 包点地面 + 北墙红 A
  snapFloorDecal(tA, 3855, 272, 3100, 118, 0);
  snapWallDecal(tA, 3855, 368, 3085, 0, -1, 108);
  // B 包点地面 + 南/北墙红 B
  snapFloorDecal(tB, 2065, 273, 1075, 118, 0);
  snapWallDecal(tB, 2120, 368, 680, 0, -1, 108);
  snapWallDecal(tB, 2180, 368, 1080, 0, 1, 108);

  // 街区地面自然风化斑渍（写实午后暖灰石尘）
  const grime = grimeDecal(41, [78, 68, 56]);
  const nav = map.valveNav;
  if (nav) {
    const step = Math.max(1, Math.floor(nav.nAreas / 54));
    for (let a = 0; a < nav.nAreas; a += step) {
      if (nav.cs2n.areaCeil[a] > 0) continue;
      if (r() > 0.72) continue;
      const s = 96 + r() * 140;
      snapFloorDecal(grime, nav.cx[a], nav.cy[a], nav.cz[a], s, r() * 6.28);
    }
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

  // 4) 意大利小镇高空架空电线（横跨中路、香蕉道、二道、警家，纯视觉 LineSegments = 1 Draw Call）
  const wireSpans = [
    [[2200, 560, 2740], [2600, 560, 3260]], // Mid
    [[2900, 575, 2720], [3260, 575, 3260]], // Top Mid
    [[1920, 540, 2100], [2500, 540, 1850]], // Banana
    [[2250, 550, 1400], [2850, 550, 1480]], // Top Banana
    [[1700, 520, 3520], [2350, 520, 3920]], // Second Mid
    [[3700, 590, 2860], [4280, 590, 3400]], // A Site
    [[3780, 580, 1180], [4350, 580, 1650]], // CT Spawn
  ];
  const wPts = [];
  for (const [p0, p1] of wireSpans) {
    const sag = 24;
    for (let s = 0; s < 10; s++) {
      const t0 = s / 10, t1 = (s + 1) / 10;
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
  const wLine = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1c1814 }));
  wLine.matrixAutoUpdate = false;
  wLine.userData.disposeMat = true;
  map.group.add(wLine);
}

// ---------------- 5. 全部 3D 世界坐标战术点位（100% 源自真实 Valve .nav 实测可通行且 hullFits 坐标！） ----------------
export const INFERNO_BOT_SPOTS = {
  saveSpot: [4222, 244, 1584],
  holdA: [
    { c: [4216, 207, 4058], look: [3453, 247, 3521], alt: [3875, 368, 3838] }, // 大坑 (Pit) 架 A 小与阳台
    { c: [4218, 241, 3312], look: [3453, 247, 3521], alt: [3875, 368, 3838] }, // A 东侧/墓地沿架 A 包与阳台
    { c: [3874, 281, 2560], look: [3227, 231, 3038], alt: [3855, 272, 3085] }, // 拱门/摩托位 (Arch/Moto)
    { c: [4390, 272, 2339], look: [3855, 272, 3085], alt: [3616, 272, 2510] }, // 书房 (Library) 交叉火力
    { c: [3855, 272, 3085], look: [3453, 247, 3521], alt: [3875, 368, 3838] }, // A 包点默认箱近点架枪
  ],
  holdB: [
    { c: [2336, 273, 220],  look: [2553, 248, 1176], alt: [2231, 273, 646] },  // 棺材位 (Coffins) 直架香蕉道
    { c: [1963, 272, 582],  look: [2553, 248, 1176], alt: [2320, 273, 1103] }, // 新箱/死角侧 (Newbox)
    { c: [2031, 274, 1007], look: [2553, 248, 1176], alt: [2680, 249, 1048] }, // 一箱 (First Oranges)
    { c: [2680, 249, 1048], look: [2553, 248, 1176], alt: [2231, 273, 646] },  // B 警家入口 (B-CT)
    { c: [2854, 240, 585],  look: [2336, 273, 220],  alt: [2553, 248, 1176] }, // 教堂/废墟 (Ruins) 回防位
  ],
  holdMid: [
    { c: [3227, 231, 3038], look: [1983, 204, 3080], alt: [2487, 184, 3706] }, // 中路坡顶直架中路狙击线
    { c: [3616, 272, 2510], look: [3227, 231, 3038], alt: [3874, 281, 2560] }, // 拱门侧架中路坡顶
    { c: [2656, 248, 1592], look: [2128, 235, 1863], alt: [1983, 204, 2394] }, // 香蕉道顶/车位控图
  ],
  routes: {
    A_long: {
      site: 'A',
      rally: [1368, 135, 2766],                                                // 匪坡 (T Ramp)
      next: [
        [2420, 201, 3101],                                                     // 中路 (Middle)
        [3227, 231, 3038],                                                     // 中路坡顶 (TopofMid)
        [3616, 272, 2510],                                                     // A 长/拱门西 (Arch)
        [3874, 281, 2560],                                                     // 拱门东/摩托口
        [4124, 263, 2808],                                                     // 摩托位入 A (Moto)
        [3855, 272, 3085],                                                     // A 包点
      ],
      looks: [
        [3227, 231, 3038],
        [3616, 272, 2510],
        [3874, 281, 2560],
        [4390, 272, 2339],
        [4216, 207, 4058],
        [4216, 207, 4058],
      ],
      smoke: [4320, 272, 2360],                                                // 封书房烟
      flash: [3855, 272, 2800],
    },
    A_short: {
      site: 'A',
      rally: [1656, 134, 3714],                                                // 二道西 (SecondMid)
      next: [
        [2487, 184, 3706],                                                     // 二道东
        [2165, 208, 4202],                                                     // 匪二楼入口
        [3390, 369, 3993],                                                     // A 二楼长廊 (Apartments)
        [3875, 368, 3838],                                                     // A 二楼阳台 (Balcony)
        [3834, 281, 3648],                                                     // 跳落二楼下/A 包南
        [3855, 272, 3085],                                                     // A 包点
      ],
      looks: [
        [2487, 184, 3706],
        [3390, 369, 3993],
        [3875, 368, 3838],
        [4216, 207, 4058],
        [4218, 241, 3312],
        [3874, 281, 2560],
      ],
      smoke: [4216, 207, 4058],                                                // 封大坑烟
      flash: [3855, 320, 3450],
    },
    B_rush: {
      site: 'B',
      rally: [1983, 204, 2394],                                                // 香蕉道底 (Bottom Banana)
      next: [
        [2128, 235, 1863],                                                     // 香蕉道中段/半墙
        [2656, 248, 1592],                                                     // 香蕉道顶/车位
        [2553, 248, 1176],                                                     // B 入口
        [2320, 273, 1103],                                                     // B 包点南
        [2040, 273, 1071],                                                     // B 包点新箱/默认位
      ],
      looks: [
        [2656, 248, 1592],
        [2553, 248, 1176],
        [2336, 273, 220],
        [2680, 249, 1048],
        [2336, 273, 220],
      ],
      smoke: [2680, 249, 1048],                                                // 经典封 B-CT 烟
      flash: [2320, 273, 980],
    },
    Mid_to_B: {
      site: 'B',
      rally: [2420, 201, 3101],                                                // 中路 (Middle)
      next: [
        [3227, 231, 3038],                                                     // 中路坡顶
        [3616, 272, 2510],                                                     // 拱门
        [3632, 272, 1829],                                                     // 警家大道 (Speedway)
        [3508, 236, 841],                                                      // B 警家外廊
        [3010, 240, 687],                                                      // 教堂/废墟转 B
        [2336, 273, 220],                                                      // B 包棺材位
        [2231, 273, 646],                                                      // B 包点北
      ],
      looks: [
        [3616, 272, 2510],
        [3874, 281, 2560],
        [4222, 244, 1584],
        [3010, 240, 687],
        [2336, 273, 220],
        [2040, 273, 1071],
        [2553, 248, 1176],
      ],
      smoke: [3874, 281, 2560],                                                // 封摩托/拱门切断烟
      flash: [3010, 240, 687],
    },
  },
  plantA: [
    [3855, 272, 3085],
    [3929, 272, 3018],
    [3782, 275, 3352],
    [3977, 271, 3267],
  ],
  plantB: [
    [2040, 273, 1071],
    [2231, 273, 646],
    [2020, 273, 880],
    [2320, 273, 1103],
  ],
  postA: [
    { c: [4160, 208, 4080], look: [3855, 272, 3085], alt: [4124, 263, 2808] }, // 大坑守包
    { c: [3875, 368, 3838], look: [3855, 272, 3085], alt: [4124, 263, 2808] }, // A 阳台守包
    { c: [3453, 247, 3521], look: [3855, 272, 3085], alt: [4124, 263, 2808] }, // A 小守包
    { c: [4177, 265, 2870], look: [3855, 272, 3085], alt: [4390, 272, 2339] }, // 摩托位守包
  ],
  postB: [
    { c: [2288, 272, 296],  look: [2680, 249, 1048], alt: [2854, 240, 585] },  // 死角/棺材后守包
    { c: [2031, 274, 1007], look: [2680, 249, 1048], alt: [2336, 273, 220] },  // 一箱守包
    { c: [2656, 248, 1592], look: [2553, 248, 1176], alt: [2680, 249, 1048] }, // 香蕉道顶守包
    { c: [2336, 273, 220],  look: [2680, 249, 1048], alt: [2854, 240, 585] },  // 棺材位守包
  ],
};

// ---------------- 6. 路线、区域与出生点分类（原生支持 Valve 报点名 rawCo） ----------------
export function isSpawnCell(cx, cz, y = 0, rawCo = '') {
  if (rawCo) return rawCo === 'CTSpawn' || rawCo === 'TSpawn';
  const wx = cx * 64, wz = cz * 64;
  if (wx >= 120 && wx <= 995 && wz >= 2840 && wz <= 4070) return true;
  if (wx >= 3450 && wx <= 4420 && wz >= 670 && wz <= 2080) return true;
  return false;
}

export function classifyLane(cx, cz, y = 0, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo === 'BombsiteB' || rawCo === 'Banana' || rawCo === 'Ruins') return 'B';
  if (rawCo === 'BombsiteA' || rawCo === 'Pit' || rawCo === 'Balcony' || rawCo === 'Apartments' ||
      rawCo === 'Quad' || rawCo === 'Arch' || rawCo === 'Library' || rawCo === 'Upstairs' ||
      rawCo === 'Kitchen' || rawCo === 'Bridge' || rawCo === 'Deck') return 'A';
  if (rawCo) return 'mid';
  const wx = cx * 64, wz = cz * 64;
  if (wz < 2000 && wx < 3500) return 'B';
  if (wx > 3350 && wz > 2050) return 'A';
  return 'mid';
}

export function classifyRoute(cx, cz, y = 0, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo === 'Banana' || rawCo === 'BombsiteB') return 'B_rush';
  if (rawCo === 'Ruins') return 'Mid_to_B';
  if (rawCo === 'Apartments' || rawCo === 'Balcony' || rawCo === 'SecondMid' || rawCo === 'BackAlley' ||
      rawCo === 'Upstairs' || rawCo === 'Kitchen' || rawCo === 'Bridge' || rawCo === 'Deck' ||
      rawCo === 'Quad' || rawCo === 'Pit') return 'A_short';
  if (rawCo === 'Arch' || rawCo === 'Library' || rawCo === 'Middle' || rawCo === 'TopofMid' ||
      rawCo === 'TRamp' || rawCo === 'LowerMid' || rawCo === 'Underpass') return 'A_long';
  if (rawCo === 'BombsiteA') return (cz * 64 > 3250 || y > 340) ? 'A_short' : 'A_long';
  const wx = cx * 64, wz = cz * 64;
  if (wz < 2450 && wx < 3100) return 'B_rush';
  if (wz < 2050 && wx >= 3100) return 'Mid_to_B';
  if (wz > 3400 || y > 340) return 'A_short';
  return 'A_long';
}

export { INFERNO_BOT_SPOTS as botSpots };
