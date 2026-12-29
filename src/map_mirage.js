// ======================================================================
//  地图「荒漠迷城 Mirage (de_mirage)」—— Route A 100% Valve 官方 CS2 数据驱动版 (v4 写实+交互门)
//  · 几何来源：Valve CS2 官方 de_mirage.mesh (CS2M v2, 43.5k 三角, 24 射线烘焙 AO, 99.25% LOS)
//  · 导航来源：Valve CS2 官方 de_mirage.nav  (CS2N v1, 2,546 凸多边形, 2 架真实梯子, 99.99% IoU)
//  · 美术呈现：写实摩洛哥上午晴空 (`skyPreset: 'mirage'`) + 沉稳风化灰泥/砂岩 PBR 材质 (`aoRange: [0.52, 0.96]`)
//             + 4 扇可交互 CS2 3D 门（超市双开木门、超市后门、B 二楼木门、VIP 可击碎金属通风口）
//             + 摩洛哥青绿百叶窗、街巷暗木立面门、宫殿/超市木门框、双真实梯子、室内暖灯与外围棕榈
// ======================================================================
import * as THREE from 'three';
import { siteDecal, grimeDecal } from './textures.js';

export const valve = true;
export { CS2M_GZ_B64 as cs2mB64, CS2N_GZ_B64 as cs2nB64 } from './maps_data/de_mirage.b64.js';
export const seed = 20261229;

// ----------------------------------------------------------------------
//  1. Valve 官方 23 个报点 → 中文战术报点映射
// ----------------------------------------------------------------------
export const calloutDisplay = {
  BombsiteA: 'A 包点',
  BombsiteB: 'B 包点',
  CTSpawn: '警家 (CT)',
  TSpawn: '匪家 (T)',
  Apartments: 'B 二楼',
  BackAlley: 'B 巷',
  House: '电视房',
  SideAlley: '匪北巷',
  TopofMid: '中路匪口',
  Middle: '中路',
  Catwalk: 'B 小 (Catwalk)',
  Underpass: '下水道',
  SnipersNest: 'VIP 窗口',
  Ladder: '梯子房',
  Connector: '连接',
  Jungle: '丛林',
  Stairs: '跳台',
  TRamp: 'A 坡',
  PalaceAlley: 'A 南巷',
  PalaceInterior: 'A 二楼宫殿',
  Scaffolding: 'A 二楼阳台',
  Shop: '超市 (Market)',
  Truck: '白车 (Van)',
};

export const siteAreas = {
  A: ['A 包点', 'A 二楼宫殿', 'A 二楼阳台', 'A 坡', 'A 南巷', '跳台', '丛林'],
  B: ['B 包点', 'B 二楼', 'B 巷', '白车 (Van)', '超市 (Market)', 'B 小 (Catwalk)'],
};

export const midAreas = ['中路', '中路匪口', 'VIP 窗口', '连接', '下水道', '梯子房'];

// ----------------------------------------------------------------------
//  2. CS2 Source 2 摩洛哥暖阳 PBR 分面材质路由 (<=12 种主材质，零锯齿色块，120 FPS)
//     surf = raw CS2M v2 tri_surf:
//       0 = floor, 1 = ceiling, 2 = wall, 3 = cover_box, 4 = ramp_stairs, 5 = upper_facade_roof
// ----------------------------------------------------------------------
//  原则：
//   · 户外主墙体（中路 / 匪口 / B小 / A区 / B区 / 警家 / 超市）采用 CS2 标志性的日晒象牙奶油灰泥
//     (`miragePlasterCream` #f5ecdc)，街巷与建筑内侧采用柔和暖米砂色 (`miragePlasterWarm` #ebd5b2)，
//     彻底消除暗沉土褐观感，同时绝不使用空间棋盘格或墙中段 cy 高度切分！
//   · A 包独立双箱（Default/Triple）与匪口独立木箱（Top Mid Boxes）完整识别为经典木箱 `crate`。
const WALL_MAT = {
  // 砂岩雕石：地下通道与室内石墙
  Underpass: 'mirageStone', Ladder: 'mirageStone', TRamp: 'mirageStone',
  // 宫殿雕花砂岩拱廊
  PalaceInterior: 'mirageArch',
  // 亮白奶油灰泥：中路 / 匪口 / B小 / A区 / B区 / 警家 / 超市 / 阳台主建筑立面（真实 CS2 Mirage 主基调！）
  Middle: 'miragePlasterCream', TopofMid: 'miragePlasterCream', Catwalk: 'miragePlasterCream',
  BombsiteA: 'miragePlasterCream', Stairs: 'miragePlasterCream', Jungle: 'miragePlasterCream',
  CTSpawn: 'miragePlasterCream', BombsiteB: 'miragePlasterCream', Shop: 'miragePlasterCream',
  Scaffolding: 'miragePlasterCream', Truck: 'miragePlasterCream',
  // 柔和暖米砂色灰泥：匪家街巷、B二楼、电视房、连接与 VIP 内室（与亮奶油主街形成柔和建筑层次）
  TSpawn: 'miragePlasterWarm', SideAlley: 'miragePlasterWarm', House: 'miragePlasterWarm',
  BackAlley: 'miragePlasterWarm', Apartments: 'miragePlasterWarm', PalaceAlley: 'miragePlasterWarm',
  Connector: 'miragePlasterWarm', SnipersNest: 'miragePlasterWarm',
};
const FLOOR_MAT = {
  PalaceInterior: 'mirageCarpet',  // 宫殿标志性摩洛哥红毯通廊
  Underpass: 'floorDark', Ladder: 'floorDark', Connector: 'floorDark', TRamp: 'floorDark',
  House: 'floorDark', Shop: 'floorDark',
};
const CEIL_MAT = {
  PalaceInterior: 'mirageWood', Apartments: 'mirageWood', House: 'mirageWood', Shop: 'mirageWood',
  Scaffolding: 'mirageWood',
  Underpass: 'mirageStone', Connector: 'mirageStone', TRamp: 'mirageStone', Ladder: 'mirageStone',
  SnipersNest: 'mirageStone',
};
const COVER_MAT = {
  Truck: 'mirageVan',            // B 包洁白货车 (Van)
  PalaceInterior: 'mirageArch',  // 宫殿雕石立柱
  Shop: 'mirageTerracotta',      // 超市货柜台
  Scaffolding: 'mirageWood',     // 宫殿木脚手架
  CTSpawn: 'mirageTeal',         // 售票亭 / 警家青绿木门窗
};

export function resolveMaterial(co, surf, nx, ny, nz, cx, cy, cz) {
  if (surf === 0) return FLOOR_MAT[co] || 'mirageTile';                       // 地面（默认日晒浅砂岩砖）
  if (surf === 1) return CEIL_MAT[co] || 'miragePlasterCream';                // 室内顶棚
  if (surf === 4) {                                                           // 坡道与台阶
    return (co === 'Scaffolding' || co === 'Apartments' || co === 'House') ? 'mirageWood' : 'mirageStone';
  }
  // A 包中央独立默认箱/三箱 & 匪口中央独立木箱（Valve 网格中较箱体侧面标为 surf=2，整体不触碰任何外墙！）
  if (surf === 2 || surf === 3) {
    if (co === 'BombsiteA' && cx >= 2090 && cx <= 2610 && cz >= 3020 && cz <= 3360) return 'crate';
    if (co === 'TopofMid' && cx >= 2840 && cx <= 3060 && cz >= 1570 && cz <= 1810) return 'crate';
  }
  if (surf === 3) {                                                           // 掩体箱 / 标志性道具 (无 cy 高度切分)
    if (co === 'BombsiteA' && cx < 1940 && cz > 2960) return 'mirageTeal';    // A 区青绿售票亭
    if (co === 'BombsiteB' && cx > 580 && cx < 920 && cz > 580 && cz < 920) return 'mirageStone'; // B 中石柱
    return COVER_MAT[co] || 'crate';
  }
  if (surf === 5) return Math.abs(ny) > 0.55 ? 'mirageTerracotta' : (WALL_MAT[co] || 'miragePlasterCream'); // 陶瓦屋顶 / 上层立面
  return WALL_MAT[co] || 'miragePlasterCream';                                // 2: 主墙面
}

export function resolvePhysicsMat(co, surf, matKey) {
  if (matKey === 'crate' || matKey === 'mirageWood') return { mat: 'wood', pen: surf === 3 };
  if (matKey === 'mirageVan' || matKey === 'metal') return { mat: 'metal', pen: false };
  if (matKey === 'mirageCarpet') return { mat: 'sand', pen: false };
  return { mat: 'stone', pen: false };
}

// ----------------------------------------------------------------------
//  2b. 交互式 CS2 3D 门（精确贴合 Valve de_mirage .mesh 门洞实测坐标，零穿透零卡 Bot！）
//      · E 键开合 / 机器人近距 (<82u) 自动推开 / 步枪穿射扣血 / 刀砍与手雷炸碎 / 每回合自动重置
//      · 门框合批进静态 Batch B (0 额外 draw call)；独立门叶位于 world.doors，零影响 400 组静态 LOS！
// ----------------------------------------------------------------------
export const doors = [
  {
    id: 'market_door',
    x: 454.8, y: 232.0, z: 1296.0,
    w: 92, h: 116, thick: 4,
    yaw: 0, double: true, swingDir: -1, // 向南 (+Z) 折入 110u 宽超市通道，紧贴内墙无穿模
    mat: 'mirageWood', frameMat: 'mirageTeal',
    startOpen: false, breakable: true, hp: 150,
    label: '超市木门',
  },
  {
    id: 'market_back',
    x: 1182.3, y: 232.0, z: 1763.0,
    w: 89, h: 115, thick: 4,
    yaw: 0, double: true, swingDir: 1,  // 向北 (-Z) 折入超市内侧，警家出口视野干爽
    mat: 'mirageWood', frameMat: 'mirageTeal',
    startOpen: false, breakable: true, hp: 150,
    label: '超市后门',
  },
  {
    id: 'b_apts_door',
    x: 1800.0, y: 320.0, z: 459.8,
    w: 90, h: 101, thick: 4,
    yaw: Math.PI / 2, double: true, swingDir: 1, // 向西 (-X) 折入 116u 宽 B 二楼长廊
    mat: 'mirageWood', frameMat: 'mirageWood',
    startOpen: false, breakable: true, hp: 150,
    label: 'B二楼木门',
  },
  {
    id: 'vip_vent',
    x: 1615.8, y: 342.9, z: 1455.0,
    w: 57, h: 68, thick: 3,
    yaw: 0, double: false, hinge: 1, swingDir: 1, // VIP 窗口 ↔ 梯子房可击碎金属通风口
    mat: 'metal', frameMat: 'dark',
    startOpen: false, breakable: true, hp: 35,
    label: 'VIP通风口',
  },
];

// ----------------------------------------------------------------------
//  3. 视觉亮点装饰（纯视觉，绝不添加 ray 阻挡碰撞体，100% 保持 99.25% Valve 3D LOS！）
//     · 双真实 Valve 梯子金属纵杆与踏棍 (Ladder Room + Palace Scaffolding)
//     · 室内暖色吊灯（动态向上射线贴合真实 Valve 天花板）
//     · 摩洛哥青绿百叶窗 + 街巷暗木立面门 + 宫殿/电视房/VIP/超市窗木门框（全部射线校验平整墙面！）
//     · 贴地/贴墙 A/B 红漆喷涂 + 户外沙漠风化地面贴花
//     · 建筑外围摩洛哥棕榈树天际线 + 高空电线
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

  // 1) 真实 3D 钢制梯子纵杆与横档（贴合 Valve CS2N 梯子坐标，纯视觉零 LOS 干扰）
  for (const lad of nav.ladders) {
    const lx = lad.x, lz = lad.z;
    const y0 = lad.yBot, y1 = lad.yTop + 8;
    const hw = Math.min(15, lad.halfW * 0.78);
    // 沿墙法线退后 3u，使梯架紧贴真实墙面
    const ox = -lad.nx * 3, oz = -lad.nz * 3;
    const tx = -lad.nz, tz = lad.nx; // 梯面切向
    for (const s of [-hw, hw]) {
      const rx = lx + ox + tx * s, rz = lz + oz + tz * s;
      B.box('metal', [rx - 1.6, y0, rz - 1.6], [rx + 1.6, y1, rz + 1.6], { uv: 32, color: 0.55 });
    }
    for (let y = y0 + 12; y <= y1 - 8; y += 14) {
      const ax = lx + ox - tx * hw, az = lz + oz - tz * hw;
      const bx = lx + ox + tx * hw, bz = lz + oz + tz * hw;
      B.box('metal',
        [Math.min(ax, bx) - 1.4, y - 1.4, Math.min(az, bz) - 1.4],
        [Math.max(ax, bx) + 1.4, y + 1.4, Math.max(az, bz) + 1.4],
        { uv: 32, color: 0.72 });
    }
  }

  // 2) 室内暖色吊灯（向上射线精确对齐真实 Valve 室内顶棚）
  const lampSites = [
    [3850, 370, 3140], [3220, 370, 3140], [2980, 370, 3040], // Palace
    [1620, 355, 290], [1280, 355, 290], [960, 355, 290],     // B Apartments
    [900, 240, 1520], [640, 240, 1520],                      // Market / Shop
    [1800, 50, 1280], [1800, 50, 1020],                      // Underpass
    [2100, 215, 2120],                                       // Connector
    [3120, 235, 2600],                                       // A Ramp
    [3220, 275, 240],                                        // TV Room / House
    [1580, 245, 1920],                                       // Sniper's Nest
  ];
  for (const [lx, ly, lz] of lampSites) {
    const h = world.raycast(lx, ly + 28, lz, 0, 1, 0, 260);
    if (!h) continue;
    const ceilY = ly + 28 + h.t;
    if (ceilY - ly < 96) continue;
    B.box('dark', [lx - 1.2, ceilY - 16, lz - 1.2], [lx + 1.2, ceilY, lz + 1.2]);
    B.box('lamp', [lx - 5.5, ceilY - 22, lz - 5.5], [lx + 5.5, ceilY - 16, lz + 5.5], { bottom: true });
  }

  // 2b) 摩洛哥建筑写实细节：木质门拱框架 + 射线贴墙青绿百叶窗 + 街巷暗木立面门（纯视觉合批进 B，零碰撞零 LOS 遮挡）
  const addArchFrame = (cx, cy, cz, w, h, yaw, matKey = 'mirageWood', frameThick = 8) => {
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const jambW = 4.4;
    const halfSpan = w * 0.5 + jambW * 0.5;
    B.rotBox(matKey, cx - cosY * halfSpan, cy, cz + sinY * halfSpan, jambW, h + 4, frameThick, yaw, { uv: 96, color: 0.84 });
    B.rotBox(matKey, cx + cosY * halfSpan, cy, cz - sinY * halfSpan, jambW, h + 4, frameThick, yaw, { uv: 96, color: 0.84 });
    B.rotBox(matKey, cx, cy + h, cz, w + jambW * 2, 5.2, frameThick + 1.2, yaw, { uv: 96, color: 0.80 });
  };
  // 标志性开放门洞：宫殿阳台出口 / 宫殿入口 / 电视房西拱 / VIP↔丛林通道 / 超市窗框
  addArchFrame(2839.0, 360.5, 3217.6, 103, 116, 0, 'mirageWood', 9);
  addArchFrame(4070.0, 232.0, 2308.0, 128, 143, 0, 'mirageWood', 10);
  addArchFrame(2656.0, 264.0, 207.0, 129, 185, Math.PI / 2, 'mirageWood', 9);
  addArchFrame(1566.8, 232.0, 2240.0, 89, 116, 0, 'mirageWood', 9);
  // 超市窗口木窗台与两侧青绿百叶装饰框 (x=830..892, y=272..386, z=1300)
  B.rotBox('mirageWood', 861, 270, 1300, 74, 4.5, 12, 0, { uv: 96, color: 0.82 });
  B.rotBox('mirageWood', 861, 386, 1300, 74, 5.0, 11, 0, { uv: 96, color: 0.78 });
  B.rotBox('mirageTeal', 824, 274, 1296, 10, 112, 4.5, 0, { uv: 80, color: 0.88 });
  B.rotBox('mirageTeal', 898, 274, 1296, 10, 112, 4.5, 0, { uv: 80, color: 0.88 });

  const probeFlatWall = (ox, oy, oz, dx, dz, hw, hh, maxD = 500) => {
    const h = world.raycast(ox, oy, oz, dx, 0, dz, maxD);
    if (!h || h.t < 20 || Math.abs(h.ny) > 0.12) return null;
    const tx = -h.nz, tz = h.nx;
    for (const sx of [-hw, hw]) {
      for (const sy of [-hh, hh]) {
        const ch = world.raycast(ox + tx * sx, oy + sy, oz + tz * sx, dx, 0, dz, maxD);
        if (!ch || Math.abs(ch.t - h.t) > 4.2 || Math.abs(ch.nx - h.nx) > 0.12 || Math.abs(ch.nz - h.nz) > 0.12) return null;
      }
    }
    return { hx: ox + dx * h.t, hz: oz + dz * h.t, nx: h.nx, nz: h.nz, yaw: Math.atan2(h.nx, h.nz) };
  };

  // 摩洛哥二层青绿/深木百叶窗（严格贴合实测平整外墙）
  const addShutterWindow = (ox, oy, oz, dx, dz, matKey = 'mirageTeal', w = 44, h = 54) => {
    const hit = probeFlatWall(ox, oy, oz, dx, dz, w * 0.5 + 4, h * 0.5 + 4);
    if (!hit) return;
    const { hx, hz, nx, nz, yaw } = hit;
    const tx = nz, tz = -nx; // local +X tangent
    const y0 = oy - h * 0.5;
    // 深色窗洞内衬
    B.rotBox('dark', hx + nx * 1.1, y0 + 2, hz + nz * 1.1, w - 4, h - 4, 2.0, yaw, { uv: 64, color: 0.72 });
    // 木质窗框与凸出窗台
    B.rotBox('mirageWood', hx + nx * 2.2, y0 - 3, hz + nz * 2.2, w + 8, 4.2, 5.2, yaw, { uv: 80, color: 0.84 });
    B.rotBox('mirageWood', hx + nx * 1.8, y0 + h - 1, hz + nz * 1.8, w + 6, 4.2, 3.8, yaw, { uv: 80, color: 0.82 });
    // 左右对称百叶窗扇 + 横档
    const leafW = w * 0.45;
    for (const s of [-1, 1]) {
      const lx = hx + nx * 2.4 + tx * (s * (w * 0.27));
      const lz = hz + nz * 2.4 + tz * (s * (w * 0.27));
      B.rotBox(matKey, lx, y0 + 2, lz, leafW, h - 4, 2.4, yaw, { uv: 72, color: 0.90 });
      B.rotBox('mirageWood', lx + nx * 0.8, y0 + h * 0.48, lz + nz * 0.8, leafW - 2, 3.0, 1.4, yaw, { uv: 64, color: 0.78 });
    }
  };
  const shutterSpecs = [
    // 中路南墙 & 北墙 (Catwalk/Top Mid 标志性摩洛哥百叶窗)
    [2640, 380, 1740, 0, 1, 'mirageTeal'],
    [2760, 380, 1740, 0, 1, 'mirageTeal'],
    [3000, 380, 1740, 0, 1, 'mirageWood'],
    [2280, 390, 1480, 0, -1, 'mirageTeal'],
    [2700, 390, 1480, 0, -1, 'mirageTeal'],
    // B 包超市外墙 & 拱门上层 & 西侧建筑
    [460, 455, 1050, 0, 1, 'mirageTeal'],
    [640, 455, 1050, 0, 1, 'mirageTeal'],
    [860, 455, 1050, 0, 1, 'mirageWood'],
    [1100, 455, 1050, 0, 1, 'mirageTeal'],
    [360, 340, 680, -1, 0, 'mirageTeal'],
    [1100, 430, 640, 1, 0, 'mirageTeal'],
    [1100, 430, 1000, 1, 0, 'mirageWood'],
    // A 包跳台上方 / 宫殿外立面 / 售票亭上方
    [2050, 450, 2650, 0, -1, 'mirageTeal'],
    [2200, 450, 2650, 0, -1, 'mirageTeal'],
    [2500, 450, 2650, 0, -1, 'mirageWood'],
    [2600, 415, 3040, 1, 0, 'mirageTeal'],
    [2600, 415, 3320, 1, 0, 'mirageWood'],
    [2120, 425, 2960, -1, 0, 'mirageTeal'],
    // 警家北墙 & 匪家南墙
    [800, 400, 1950, 0, -1, 'mirageTeal'],
    [3600, 330, 2000, 0, 1, 'mirageTeal'],
    [3750, 330, 2000, 0, 1, 'mirageWood'],
  ];
  for (const [ox, oy, oz, dx, dz, mk] of shutterSpecs) addShutterWindow(ox, oy, oz, dx, dz, mk);

  // 街巷底层封闭式摩洛哥深木立面门（纯视觉凹槽木门，丰富中路/包点/出生点建筑层次）
  const addFacadeDoor = (ox, oy, oz, dx, dz, matKey = 'mirageWood', w = 46, h = 88) => {
    const hit = probeFlatWall(ox, oy, oz, dx, dz, w * 0.5 + 3, h * 0.5 + 2);
    if (!hit) return;
    const { hx, hz, nx, nz, yaw } = hit;
    const tx = nz, tz = -nx;
    const y0 = oy - h * 0.5;
    B.rotBox('dark', hx + nx * 1.0, y0, hz + nz * 1.0, w, h, 2.0, yaw, { uv: 64, color: 0.72 });
    B.rotBox(matKey, hx + nx * 2.0, y0 + 2, hz + nz * 2.0, w - 4, h - 4, 2.2, yaw, { uv: 96, color: 0.88 });
    // 外凸门框与门头木梁
    B.rotBox('mirageWood', hx + nx * 2.4 - tx * (w * 0.5 + 1.5), y0, hz + nz * 2.4 - tz * (w * 0.5 + 1.5), 4.0, h + 3, 4.4, yaw, { uv: 80, color: 0.76 });
    B.rotBox('mirageWood', hx + nx * 2.4 + tx * (w * 0.5 + 1.5), y0, hz + nz * 2.4 + tz * (w * 0.5 + 1.5), 4.0, h + 3, 4.4, yaw, { uv: 80, color: 0.76 });
    B.rotBox('mirageWood', hx + nx * 2.6, y0 + h - 1, hz + nz * 2.6, w + 10, 5.0, 5.0, yaw, { uv: 80, color: 0.74 });
    // 双横档与暗铁门环
    B.rotBox('dark', hx + nx * 3.3, y0 + h * 0.30, hz + nz * 3.3, w - 10, 3.0, 1.2, yaw, { uv: 64, color: 0.55 });
    B.rotBox('dark', hx + nx * 3.3, y0 + h * 0.72, hz + nz * 3.3, w - 10, 3.0, 1.2, yaw, { uv: 64, color: 0.55 });
    B.rotBox('metal', hx + nx * 3.8 + tx * (w * 0.24), y0 + 38, hz + nz * 3.8 + tz * (w * 0.24), 3.6, 5.5, 2.0, yaw, { uv: 32, color: 0.50 });
  };
  const facadeDoors = [
    [2540, 282, 1740, 0, 1, 'mirageWood'], // 中路南街木门
    [2780, 282, 1740, 0, 1, 'mirageTeal'], // 中路东侧青绿木门
    [360, 282, 620, -1, 0, 'mirageWood'],  // B 包西墙木门
    [1100, 186, 2580, -1, 0, 'mirageWood'],// 警家西墙木门
    [3600, 186, 2000, 0, 1, 'mirageWood'], // 匪家南街木门
    [3760, 186, 2000, 0, 1, 'mirageTeal'], // 匪家青绿木门
  ];
  for (const [ox, oy, oz, dx, dz, mk] of facadeDoors) addFacadeDoor(ox, oy, oz, dx, dz, mk);

  // 3) 外围天际线摩洛哥棕榈树（严格位于可步行区域之外，零碰撞零 LOS 遮挡）
  const M4 = () => new THREE.Matrix4();
  const palmAnchors = [
    [4290, 220, 880, 340], [4280, 220, 1520, 360],           // 匪家外东侧庭院
    [760, 140, 3140, 350], [1340, 150, 3680, 330],           // 警家西南背景
    [220, 230, 320, 310], [2680, 240, 90, 340],              // B 包与中路北天际线
    [3480, 240, 1240, 350],                                  // 匪口外围建筑天井
  ];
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
    const frond = makeFrondGeo(115, 0.45);
    for (let k = 0; k < 9; k++) {
      const ang = (k / 9) * Math.PI * 2 + pi * 0.7;
      B.geo('foliage', frond, M4().makeRotationY(ang).setPosition(top), 0.94);
    }
    frond.dispose();
  }

  // 4) 高空摩洛哥巷道电线 (1 个 LineSegments，y=560..630 绝不遮挡视野)
  const wireSpans = [
    [[2680, 585, 1340], [3120, 595, 1940]],
    [[1960, 575, 1280], [2380, 585, 1980]],
    [[1960, 595, 2580], [2860, 585, 3120]],
    [[420, 565, 580], [1360, 575, 1120]],
    [[3460, 575, 1100], [4040, 585, 1780]],
  ];
  const wPts = [];
  for (const [p0, p1] of wireSpans) {
    const segs = 10, sag = 26;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const pt = t => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t - sag * 4 * t * (1 - t), p0[2] + (p1[2] - p0[2]) * t];
      wPts.push(...pt(t0), ...pt(t1));
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wPts, 3));
  const wLine = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1612 }));
  wLine.userData.disposeMat = true;
  wLine.matrixAutoUpdate = false;
  map.group.add(wLine);

  // 5) 贴地/贴墙 A & B 红漆包点标志 + 户外风化地面贴花（合批仅 3 个 Mesh）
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
  // 地面红漆 A / B（射线贴合真实 Valve 地面 + 0.6u 防闪烁）
  const hitAF = world.raycast(2318.8, 265, 3202.2, 0, -1, 0, 120);
  if (hitAF) addDecal(tA, 2318.8, 265 - hitAF.t + 0.6, 3202.2, -Math.PI / 2, 0, 0, 118, 118);
  const hitBF = world.raycast(731.6, 285, 744.6, 0, -1, 0, 120);
  if (hitBF) addDecal(tB, 731.6, 285 - hitBF.t + 0.6, 744.6, -Math.PI / 2, 0, 0, 118, 118);

  // 墙面红漆 A / B（射线精确贴合 A 包东/西墙 与 B 包西/南墙）
  const wallDecals = [
    [tA, 2600, 318, 3100, 1, 0, 450, 112],
    [tB, 500, 322, 740, -1, 0, 480, 112],
    [tB, 730, 322, 950, 0, 1, 420, 108],
  ];
  for (const [tex, ox, oy, oz, dx, dz, maxD, sz] of wallDecals) {
    const h = world.raycast(ox, oy, oz, dx, 0, dz, maxD);
    if (!h || Math.abs(h.ny) > 0.25) continue;
    const hx = ox + dx * h.t + h.nx * 0.9;
    const hz = oz + dz * h.t + h.nz * 0.9;
    addDecal(tex, hx, oy, hz, 0, Math.atan2(h.nx, h.nz), 0, sz, sz);
  }

  // 户外砂岩广场自然风化沙尘贴花（仅 1 个合并 Mesh）
  const grime = grimeDecal(21, [98, 78, 56]);
  const nA = nav.nAreas;
  const step = Math.max(1, Math.floor(nA / 28));
  for (let a = 7; a < nA; a += step) {
    if (nav.cs2n.areaCeil[a] > 0 || (nav.cs2n.areaFlags[a] & 2)) continue;
    const x = nav.cx[a], y = nav.cy[a], z = nav.cz[a];
    const h = world.raycast(x, y + 24, z, 0, -1, 0, 48);
    if (!h || h.ny < 0.94) continue;
    const s = 110 + r() * 140;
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
}

// ----------------------------------------------------------------------
//  4. 写实摩洛哥上午阳光、深蓝晴空预设与官方雷达配色主题 (v4 非过曝写实调校)
// ----------------------------------------------------------------------
export const radarTheme = {
  bg: '#10151c',
  outdoor: [204, 188, 158],
  indoor: [126, 116, 102],
  lower: [88, 150, 186],
  wallStroke: 'rgba(255,255,255,0.78)',
};

export const skyPreset = 'mirage';
export const aoRange = [0.52, 0.96];

export const lightingHint = {
  skyPreset: 'mirage',
  exposure: 0.94,
  envIntensity: 0.44,
  sunColor: 0xffe6bf,
  sunIntensity: 2.35,
  sunOffset: [-1500, 3900, 1600],
  hemiSky: 0xa6c4e0,
  hemiGround: 0xb0946e,
  hemiIntensity: 1.05,
  fillColor: 0xf0d8b6,
  fillIntensity: 0.55,
  fogColor: 0xc4b398,
  fogNear: 7800,
  fogFar: 16500,
  aoRange: [0.52, 0.96],
};

// ----------------------------------------------------------------------
//  5. 真实 Valve 3D 世界坐标战术点位 (全部实测落于 Valve .nav 可步行凸多边形 + hullFits!)
// ----------------------------------------------------------------------
export const MIRAGE_BOT_SPOTS = {
  saveSpot: [1084, 137, 2839],
  holdA: [
    { c: [2271, 364, 2571], look: [3089, 227, 2565], alt: [2839, 365, 3045] }, // 跳台 (Stairs) 架 A 坡 + 宫殿阳台
    { c: [1787, 236, 2406], look: [3089, 227, 2565], alt: [2839, 365, 3045] }, // 丛林 (Jungle) 架 A 坡 + 阳台
    { c: [1723, 235, 3318], look: [3089, 227, 2565], alt: [2839, 365, 3045] }, // 警家售票亭侧架 A 坡 + 阳台
    { c: [2671, 236, 2696], look: [3089, 227, 2565], alt: [2839, 365, 3045] }, // 三明治/A坡口近点交叉火力
    { c: [2058, 224, 3218], look: [3089, 227, 2565], alt: [2839, 365, 3045] }, // 三箱/默认包点防守
  ],
  holdB: [
    { c: [350, 236, 795],  look: [802, 356, 257], alt: [1360, 236, 792] },    // B 长椅/森林位架 B 二楼阳台
    { c: [636, 238, 500],  look: [802, 356, 257], alt: [1360, 236, 792] },    // 白车侧近点架 B 二楼
    { c: [1360, 236, 792], look: [802, 356, 257], alt: [1688, 234, 865] },    // B 拱门交叉架 B 二楼与 B 小
    { c: [970, 236, 1579], look: [727, 244, 747], alt: [1360, 236, 792] },    // 超市 (Market) 架 B 包与回防
  ],
  holdMid: [
    { c: [1598, 236, 1926], look: [3032, 239, 1580], alt: [2519, 237, 1391] }, // VIP 窗口直架中路匪口
    { c: [1900, 236, 1315], look: [3032, 239, 1580], alt: [2093, 209, 2105] }, // B 小高架架中路与连接
  ],
  routes: {
    A_long: {
      site: 'A',
      rally: [3476, 142, 2541],
      next: [[3089, 227, 2565], [2757, 234, 2625], [2485, 229, 3208], [2307, 224, 3142]],
      looks: [[2757, 234, 2625], [2271, 364, 2571], [1787, 236, 2406], [1723, 235, 3318]],
      smoke: [2271, 364, 2571],
      flash: [2757, 234, 2625],
    },
    A_short: {
      site: 'A',
      rally: [3476, 142, 2541],
      next: [[3810, 364, 3177], [3317, 364, 3132], [2839, 365, 3045], [2485, 229, 3208]],
      looks: [[3317, 364, 3132], [2839, 365, 3045], [2271, 364, 2571], [1723, 235, 3318]],
      smoke: [1787, 236, 2406],
      flash: [2839, 365, 3045],
    },
    B_rush: {
      site: 'B',
      rally: [3358, 144, 564],
      next: [[3225, 268, 237], [2398, 323, 450], [1433, 328, 298], [802, 356, 257], [727, 244, 747]],
      looks: [[2398, 323, 450], [1433, 328, 298], [802, 356, 257], [636, 238, 500], [1360, 236, 792]],
      smoke: [970, 236, 1579],
      flash: [727, 244, 747],
    },
    Mid_to_B: {
      site: 'B',
      rally: [3032, 239, 1580],
      next: [[2519, 237, 1391], [1900, 236, 1315], [1688, 234, 865], [1360, 236, 792], [727, 244, 747]],
      looks: [[1598, 236, 1926], [1900, 236, 1315], [1360, 236, 792], [727, 244, 747], [970, 236, 1579]],
      smoke: [1598, 236, 1926],
      flash: [1360, 236, 792],
    },
  },
  plantA: [
    [2307, 224, 3142],
    [2485, 229, 3208],
    [2141, 224, 3225],
    [2386, 235, 3334],
  ],
  plantB: [
    [727, 244, 747],
    [582, 244, 775],
    [852, 244, 742],
    [701, 244, 932],
  ],
  postA: [
    { c: [3089, 227, 2565], look: [2307, 224, 3142], alt: [1723, 235, 3318] },
    { c: [2839, 365, 3045], look: [2307, 224, 3142], alt: [2271, 364, 2571] },
    { c: [2254, 236, 3432], look: [2307, 224, 3142], alt: [1723, 235, 3318] },
    { c: [2774, 236, 3151], look: [2307, 224, 3142], alt: [1787, 236, 2406] },
  ],
  postB: [
    { c: [802, 356, 257],  look: [727, 244, 747], alt: [1360, 236, 792] },
    { c: [350, 236, 795],  look: [727, 244, 747], alt: [970, 236, 1579] },
    { c: [719, 237, 1114], look: [970, 236, 1579], alt: [1360, 236, 792] },
    { c: [1360, 236, 792], look: [727, 244, 747], alt: [970, 236, 1579] },
  ],
};

export const botSpots = MIRAGE_BOT_SPOTS;

// ----------------------------------------------------------------------
//  6. 阵营出生区 / 路线 / 分路判定（直接基于真实 Valve rawCo 报点 + 坐标兜底）
// ----------------------------------------------------------------------
const A_SHORT_CO = new Set(['PalaceInterior', 'Scaffolding']);
const A_LONG_CO = new Set(['BombsiteA', 'TRamp', 'PalaceAlley', 'Stairs', 'Jungle']);
const B_RUSH_CO = new Set(['BombsiteB', 'Apartments', 'BackAlley', 'Truck', 'House', 'SideAlley']);
const MID_CO = new Set(['Middle', 'TopofMid', 'Catwalk', 'Underpass', 'Connector', 'SnipersNest', 'Ladder', 'Shop']);

export function isSpawnCell(cx, cz, y = 0, rawCo = '') {
  if (rawCo) return rawCo === 'CTSpawn' || rawCo === 'TSpawn';
  return (cx >= 120 && cz >= 15 && cz <= 71) || (cx <= 48 && cz >= 78 && cz <= 110);
}

export function classifyLane(cx, cz, y = 0, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo) {
    if (A_SHORT_CO.has(rawCo) || A_LONG_CO.has(rawCo)) return 'A';
    if (B_RUSH_CO.has(rawCo) || rawCo === 'Shop') return 'B';
    if (MID_CO.has(rawCo)) return 'mid';
  }
  if (cz >= 72) return 'A';
  if (cz <= 38) return 'B';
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
  if (cz >= 88 && cx >= 84) return 'A_short';
  if (cz >= 72) return 'A_long';
  if (cz <= 36) return 'B_rush';
  return 'Mid_to_B';
}
