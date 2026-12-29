// ======================================================================
//  地图「核子危机 Nuke (de_nuke)」—— Route A 官方 Valve CS2M v2 + CS2N v1 驱动
//  · 100% 真实 Valve CS2 de_nuke 几何（46,187 面预烘焙 24 射线 AO，99.50% 视线一致）
//  · 100% 真实 Valve .nav 3,032 凸多边形网格（4 层立体架构 + 6 条真实可攀爬工业梯子）
//  · 按 29 个官方 Valve 报点与标志性地标（双核反应堆桶 / 红箱 / 蓝箱 / 正门蓝仓 /
//    白色大筒仓 / B 反应堆 / 黄房 / 吊车 / 消毒间 / 管道）精细路由核电站工业 PBR 材质
//  · 纯视觉英雄细节叠加（4 扇 A 包采光玻璃天窗、6 条 3D 工业钢梯横档、室内工业灯带、
//    A/B 包点喷漆与远景双冷却塔），零破坏 Valve 99.50% 视线与碰撞精度
// ======================================================================
import * as THREE from 'three';
import { siteDecal } from './textures.js';

export const valve = true;
export { CS2M_GZ_B64 as cs2mB64, CS2N_GZ_B64 as cs2nB64 } from './maps_data/de_nuke.b64.js';
export const seed = 20261229;

// ----------------------------------------------------------------------
//  1. 官方 29 个 Valve 报点 -> 中文战术显示名
// ----------------------------------------------------------------------
export const calloutDisplay = {
  Admin: '拐角 / 管理室 (Admin)',
  BombsiteA: 'A 包点 (A Site)',
  BombsiteB: 'B 包点 (B Site)',
  CTSpawn: 'CT 出生点',
  Catwalk: '外场栈道 (Catwalk)',
  Control: '斜坡控制室 (Control)',
  Crane: '吊车 (Crane)',
  Decon: '消毒间 / 单门 (Decon)',
  Garage: '大仓 (Garage)',
  Heaven: '天堂 (Heaven)',
  Hell: '地狱 (Hell)',
  Hut: '黄房 / 铁屋 (Hut)',
  HutRoof: '黄房顶 (Hut Roof)',
  Lobby: '大厅 (Lobby)',
  LockerRoom: '更衣室 (Locker)',
  Mini: '正门 (Main / Mini)',
  Observation: 'B 控制窗 (Control Window)',
  Outside: '外场 (Outside)',
  Rafters: '天桥 (Rafters)',
  Ramp: '斜坡 (Ramp)',
  Roof: 'T 屋顶 (Roof)',
  Secret: '密道入口 (Secret)',
  Silo: '筒仓 (Silo)',
  Squeaky: '铁门 (Squeaky)',
  TSpawn: 'T 出生点',
  Trophy: '奖杯室 (Trophy)',
  Tunnels: '下层密道 (Tunnels)',
  Vending: '无线电 / 售货机 (Radio)',
  Vents: '管道 (Vents)',
};

export const siteAreas = {
  A: [
    'A 包点 (A Site)', '黄房 / 铁屋 (Hut)', '黄房顶 (Hut Roof)', '铁门 (Squeaky)',
    '正门 (Main / Mini)', '天堂 (Heaven)', '地狱 (Hell)', '天桥 (Rafters)',
    '吊车 (Crane)', '更衣室 (Locker)', '大厅 (Lobby)',
  ],
  B: [
    'B 包点 (B Site)', 'B 控制窗 (Control Window)', '消毒间 / 单门 (Decon)',
    '管道 (Vents)', '下层密道 (Tunnels)', '密道入口 (Secret)',
    '斜坡 (Ramp)', '斜坡控制室 (Control)', '奖杯室 (Trophy)',
    '无线电 / 售货机 (Radio)', '拐角 / 管理室 (Admin)',
  ],
};

export const midAreas = [
  '外场 (Outside)',
  '筒仓 (Silo)',
  '大仓 (Garage)',
  '外场栈道 (Catwalk)',
  'T 屋顶 (Roof)',
];

// ----------------------------------------------------------------------
//  2. 雷达配色与冷峻明亮的北欧核电厂日照参数
// ----------------------------------------------------------------------
export const radarTheme = {
  bg: '#0e141c',
  outdoor: [182, 190, 198],
  indoor: [132, 142, 154],
  lower: [68, 154, 198],
  wallStroke: 'rgba(255,255,255,0.82)',
};

export const skyPreset = 'nuke';
export const aoRange = [0.56, 0.98];

export const lightingHint = {
  skyPreset: 'nuke',
  exposure: 0.94,
  envIntensity: 0.44,
  sunColor: 0xe2eaf2,
  sunIntensity: 2.15,
  sunOffset: [-1500, 3800, 1700],
  hemiSky: 0xdce6f0,
  hemiGround: 0x94a0ac,
  hemiIntensity: 1.38,
  fillColor: 0xe0e8f0,
  fillIntensity: 0.62,
  fogColor: 0x8e9aa6,
  fogNear: 6500,
  fogFar: 14500,
  aoRange: [0.56, 0.98],
};

// ----------------------------------------------------------------------
//  2b. 官方实测 CS2 交互式工业钢门（精确拟合 Valve .mesh 门洞，支持 E 键开合/子弹穿射/破门/Bot 自动开门）
// ----------------------------------------------------------------------
export const doors = [
  {
    id: 'squeaky',
    x: 3395.0, y: 400.0, z: 2368.0,
    w: 61.0, h: 110.0, thick: 4,
    yaw: Math.PI / 2, double: false, hinge: 1, swingDir: -1,
    mat: 'nukeBluePanel', frameMat: 'nukeSteel',
    startOpen: false, breakable: true, hp: 150,
    label: '铁门 (Squeaky)',
  },
  {
    id: 'decon_single',
    x: 3448.0, y: 49.0, z: 2407.9,
    w: 61.5, h: 108.5, thick: 4,
    yaw: Math.PI / 2, double: false, hinge: 1, swingDir: -1,
    mat: 'nukeBluePanel', frameMat: 'nukeSteel',
    startOpen: false, breakable: true, hp: 150,
    label: '单门 (Decon)',
  },
  {
    id: 'b_double_tunnels',
    x: 4178.0, y: 50.3, z: 2066.3,
    w: 119.0, h: 104.0, thick: 4,
    yaw: Math.PI / 2, double: true, swingDir: 1,
    mat: 'nukeBluePanel', frameMat: 'nukeSteel',
    startOpen: false, breakable: true, hp: 150,
    label: 'B 双门 (Double Doors)',
  },
  {
    id: 'b_double_ramp',
    x: 3983.3, y: 176.5, z: 1122.0,
    w: 91.0, h: 104.5, thick: 4,
    yaw: 0, double: true, swingDir: -1,
    mat: 'nukeBluePanel', frameMat: 'nukeSteel',
    startOpen: false, breakable: true, hp: 150,
    label: 'B 斜坡双门 (Ramp Doors)',
  },
];

// ----------------------------------------------------------------------
//  3. 按真实 CS2M v2 surf (0=floor,1=ceiling,2=wall,3=cover,4=ramp,5=upper_roof)
//     + 官方报点 + 整件 3D 英雄地标精确路由写实阴天工业核电站 PBR 材质
//     · 全室内顶棚与天桥桁架采用深灰结构混凝土/钢 nukeConcreteDark / nukeSteel（绝不泛白！）
//     · 外场厂房、斜坡、地狱、大仓、密道与地下通道采用做旧中灰混凝土 nukeConcrete
//     · A/B 核心大厅与天堂采用做旧工业冷灰白漆墙 nukeWallWhite，大厅/奖杯/无线电采用暖灰泥 nukeWallCream
//     · 外场冷黑沥青 nukeAsphalt，上层中灰磨损混凝土地面 nukeFloor，下层 B 包沉稳蓝灰环氧地坪 nukeFloorBlue
//     · 标志性做旧工业红箱/蓝箱/蓝正门/芥末黄房/拉丝枪灰核反应堆桶（零锯齿、零跨层串色！）
// ----------------------------------------------------------------------
export function resolveMaterial(co, surf, nx, ny, nz, cx, cy, cz) {
  const isUp = ny > 0.72;
  const isDown = ny < -0.72;

  // --- 整件独立 3D 核电厂地标（严格 3D 包围盒完整囊括单体，零顶盖锯齿、零跨层串色！）---
  // 1) 外场做旧铁锈红集装箱 (Red Container: x=3635..3955, z=3245..3410, y=405..545)
  if (surf !== 0 && cx >= 3635 && cx <= 3955 && cz >= 3245 && cz <= 3410 && cy >= 405 && cy <= 545) {
    return isUp ? 'nukeSteel' : 'nukeRedContainer';
  }
  // 2) 外场东侧蓝箱 (East Blue Box, 顶高 y=559) 与 T 侧蓝箱
  if (surf !== 0 && (
    (cx >= 4365 && cx <= 4565 && cz >= 2475 && cz <= 2775 && cy >= 405 && cy <= 570) ||
    (cx >= 2620 && cx <= 2855 && cz >= 2190 && cz <= 2580 && cy >= 405 && cy <= 545)
  )) {
    return isUp ? 'nukeSteel' : 'nukeBluePanel';
  }
  // 3) A 包点标志性双核反应堆桶 (Dual A Silos: 统一做旧枪灰拉丝不锈钢，零斜切分缝，环带由几何叠加！)
  if (surf !== 0 && cx >= 3705 && cx <= 3975 && cz >= 1700 && cz <= 1900 && cy >= 408 && cy <= 610) {
    return 'nukeSteelBright';
  }
  // 4) B 包点核心核反应堆主柱 (B Reactor: 统一做旧枪灰拉丝不锈钢主柱，配芥末黄/蓝/警示安全环！)
  if (surf !== 0 && cx >= 3690 && cx <= 3870 && cz >= 2180 && cz <= 2340 && cy >= 45 && cy <= 268) {
    return 'nukeSteelBright';
  }
  // 5) 正门蓝铁厂房外观 (Main / Mini annex — 仅限正门主体 y=400..572，绝不串色至壁面横管或下层 B 包！)
  if (cy >= 400 && cy <= 572 && (co === 'Mini' || (co === 'Outside' && cx >= 3645 && cx <= 4035 && cz >= 2610 && cz <= 2895))) {
    if (surf === 0) return 'nukeFloor';
    if (isDown || (surf === 1 && !isUp)) return 'nukeConcreteDark';
    if (isUp) return 'nukeSteel';
    return 'nukeBluePanel';
  }

  // --- 全局顶棚与倒扣屋底：深灰结构混凝土（打破“全是白盒子”的医院感，还原真实核电厂深沉顶棚结构！）---
  if (isDown || (surf === 1 && !isUp)) {
    return 'nukeConcreteDark';
  }

  // --- 下层地下核反应堆设施 (y < 321: B 包点 / 控制窗 / 消毒间 / 密道 / B 坡下半) ---
  // 优先按真实高程 y < 321 隔离，彻底阻止上层 Hut/Crane/Rafters/Mini 的 2D 报点向下串色！
  if (cy < 321) {
    if (co === 'Vents' && cy >= 195) return 'nukeSteelBright';
    if (surf === 0 || surf === 4 || (isUp && cy < 250)) {
      if (co === 'Decon' || co === 'Secret') return 'nukeFloor';
      return 'nukeFloorBlue';
    }
    if (co === 'Decon' && cy < 240) return 'nukeYellowPanel';
    if (co === 'BombsiteB' || co === 'Observation') return 'nukeWallWhite';
    // Tunnels / Secret / Ramp 下半通道采用写实做旧中灰浇筑混凝土
    return 'nukeConcrete';
  }

  // --- 上层特色功能区（严格按高程与整面着色，杜绝 surf=2/3 墙面对角锯齿！）---
  // 吊车 (仅限高空 y >= 640: 深钢导轨 + 做旧芥末黄桥架)
  if (co === 'Crane' && cy >= 640) return (surf === 0 || isUp) ? 'nukeSteel' : 'nukeYellowPanel';
  // 大筒仓 (Silo / Marshmallow: 做旧浅灰白圆筒 + 深钢顶台)
  if (co === 'Silo') return (surf === 0 || surf === 4 || isUp) ? 'nukeSteel' : 'nukeWallWhite';
  // 黄房 / 铁屋 (仅限黄房本体高度 y=400..576，做旧芥末黄工业金属板 + 深钢顶面)
  if ((co === 'Hut' || co === 'HutRoof') && cy >= 400 && cy <= 576) {
    if (surf === 0) return co === 'HutRoof' ? 'nukeSteel' : 'nukeFloor';
    if (co === 'HutRoof' && isUp) return 'nukeSteel';
    return 'nukeYellowPanel';
  }
  // 铁门通道 (Squeaky: 走廊墙面衔接大厅暖灰泥 nukeWallCream，突出蓝色交互式铁门与深钢门框，零锯齿！)
  if (co === 'Squeaky' && cy >= 400 && cy <= 544) {
    if (surf === 0) return 'nukeFloor';
    return 'nukeWallCream';
  }
  // 管道 (Vents，仅限上层入口段)
  if (co === 'Vents' && cy <= 440) return 'nukeSteelBright';
  // 天桥 / 外场栈道 / 天堂（深钢格栅桥面 + 统一做旧冷灰白墙面衔接 A 包，零墙面对角锯齿！）
  if ((co === 'Rafters' || co === 'Catwalk' || co === 'Heaven') && cy >= 560) {
    if (surf === 0 || surf === 4 || isUp) return 'nukeSteel';
    return 'nukeWallWhite';
  }
  // T 屋顶（磨损混凝土地坪 + 做旧中灰混凝土女儿墙与空调机房）
  if (co === 'Roof' && cy >= 540) {
    if (surf === 0 || surf === 4 || isUp) return 'nukeFloor';
    return 'nukeConcrete';
  }

  // --- 外场 / T 家 / CT 家（深灰阴天核电厂沥青广场 + 做旧中灰浇筑混凝土外墙，绝不刺眼惨白！）---
  if (co === 'Outside' || co === 'TSpawn' || co === 'CTSpawn') {
    if (surf === 0) return 'nukeAsphalt';
    if (surf === 4) return 'nukeFloor';
    return 'nukeConcrete';
  }

  // --- 办公侧厅 (Lobby / Radio / Trophy / Admin / Control: 做旧暖灰泥墙 nukeWallCream) ---
  if (co === 'Lobby' || co === 'Vending' || co === 'Trophy' || co === 'Admin' || co === 'Control') {
    if (surf === 0 || surf === 4 || (isUp && cy < 500)) return 'nukeFloor';
    return 'nukeWallCream';
  }

  // --- 斜坡 / 地狱 / 大仓 / 密道入口（粗犷做旧中灰浇筑混凝土 nukeConcrete，与 A 包点明确分区！）---
  if (co === 'Ramp' || co === 'Hell' || co === 'Garage' || co === 'Secret') {
    if (surf === 0 || surf === 4 || (isUp && cy < 500)) return 'nukeFloor';
    return 'nukeConcrete';
  }

  // --- A 包点反应堆主厅 & 更衣室 ---
  if (surf === 0 || surf === 4 || (isUp && cy < 500)) return 'nukeFloor';
  if (co === 'LockerRoom') return 'nukeWallBlueTrim';
  return 'nukeWallWhite';
}

export function resolvePhysicsMat(co, surf, matKey) {
  if (matKey === 'crate') return { mat: 'wood', pen: true };
  if (matKey === 'nukeSteel' || matKey === 'nukeSteelBright' || matKey === 'nukeRedContainer' ||
      matKey === 'nukeBluePanel' || matKey === 'nukeYellowPanel' || matKey === 'nukeWallBlueTrim') {
    return { mat: 'metal', pen: false };
  }
  return { mat: 'stone', pen: false };
}

// ----------------------------------------------------------------------
//  4. 英雄级视觉增强（纯视觉 B.box/B.geo + 2 组贴花，绝不改变 Valve 99.50% 视线！）
// ----------------------------------------------------------------------
export function decorateHeroProps(map, B, world, M, r) {
  const nav = map.valveNav;
  const M4 = () => new THREE.Matrix4();

  // 1) A 包点顶棚 4 扇官方实测位置透明采光天窗 (nukeGlass + 钢框)
  const skylights = [
    [3552, 3712, 1664, 1824],
    [3840, 4000, 1664, 1824],
    [3552, 3712, 2176, 2336],
    [3840, 4000, 2176, 2336],
  ];
  for (const [x0, x1, z0, z1] of skylights) {
    const sy = 886;
    B.box('nukeGlass', [x0 + 6, sy, z0 + 6], [x1 - 6, sy + 4, z1 - 6], { uv: 160, bottom: true });
    B.box('nukeSteel', [x0, sy - 4, z0], [x1, sy + 6, z0 + 6], { uv: 64, bottom: true, color: 0.92 });
    B.box('nukeSteel', [x0, sy - 4, z1 - 6], [x1, sy + 6, z1], { uv: 64, bottom: true, color: 0.92 });
    B.box('nukeSteel', [x0, sy - 4, z0 + 6], [x0 + 6, sy + 6, z1 - 6], { uv: 64, bottom: true, color: 0.92 });
    B.box('nukeSteel', [x1 - 6, sy - 4, z0 + 6], [x1, sy + 6, z1 - 6], { uv: 64, bottom: true, color: 0.92 });
  }

  // 2) 全部 6 条真实 Valve 工业钢梯（两侧竖杆 + 每 16u 钢横档 + 黄色安全支架，与物理梯子严丝合缝！）
  for (const lad of (nav?.ladders || [])) {
    const hw = Math.min(14, Math.max(10, lad.halfW * 0.78));
    const tx = -lad.nz, tz = lad.nx; // 沿梯面横向单位向量
    const ox = -lad.nx * 3, oz = -lad.nz * 3;
    const xA = lad.x + ox - tx * hw, zA = lad.z + oz - tz * hw;
    const xB = lad.x + ox + tx * hw, zB = lad.z + oz + tz * hw;
    // 左右钢立柱
    B.box('nukeSteel', [xA - 2, lad.yBot, zA - 2], [xA + 2, lad.yTop + 14, zA + 2], { uv: 64, color: 1.05 });
    B.box('nukeSteel', [xB - 2, lad.yBot, zB - 2], [xB + 2, lad.yTop + 14, zB + 2], { uv: 64, color: 1.05 });
    // 顶部黄色警示挂钩
    B.box('nukeYellowPanel', [Math.min(xA, xB) - 2, lad.yTop + 8, Math.min(zA, zB) - 2],
      [Math.max(xA, xB) + 2, lad.yTop + 14, Math.max(zA, zB) + 2], { uv: 48 });
    // 逐级横档 (每 16u 一根)
    for (let ry = lad.yBot + 12; ry < lad.yTop; ry += 16) {
      B.box('nukeSteel',
        [Math.min(xA, xB) - 1.2, ry - 1.2, Math.min(zA, zB) - 1.2],
        [Math.max(xA, xB) + 1.2, ry + 1.2, Math.max(zA, zB) + 1.2],
        { uv: 32, color: 1.12 });
    }
  }

  // 2b) A 包点双核桶 & B 包点反应堆标志性几何安全环带（纯视觉 B.geo 贴合原始圆柱，零锯齿、零碰撞/LOS 影响！）
  // A 西桶 (3780, 1779) 蓝带 + 警示底座，A 东桶 (3901, 1779) 黄带 + 警示底座
  for (const [sx, bandMat] of [[3780, 'nukeWallBlueTrim'], [3901, 'nukeYellowPanel']]) {
    B.geo(bandMat, new THREE.CylinderGeometry(64.5, 64.5, 22, 20, 1, true), M4().makeTranslation(sx, 566, 1779), 1.0, 96);
    B.geo('nukeHazard', new THREE.CylinderGeometry(64.5, 64.5, 14, 20, 1, true), M4().makeTranslation(sx, 456, 1779), 1.0, 64);
  }
  // B 核心反应堆 (3776, 2264, r=58.5) 亮黄上环 + 蓝光腰环 + 黄黑警示底环
  B.geo('nukeYellowPanel', new THREE.CylinderGeometry(59.8, 59.8, 22, 20, 1, true), M4().makeTranslation(3776, 224, 2264), 1.0, 96);
  B.geo('nukeWallBlueTrim', new THREE.CylinderGeometry(59.8, 59.8, 18, 20, 1, true), M4().makeTranslation(3776, 152, 2264), 1.0, 96);
  B.geo('nukeHazard', new THREE.CylinderGeometry(59.8, 59.8, 16, 20, 1, true), M4().makeTranslation(3776, 76, 2264), 1.0, 64);

  // 2c) 开放式通道重型深钢工业门框（纯视觉合批进 B，零额外 draw call、零碰撞/LOS 影响！）
  // Hut->A、B斜坡西口、密道->消毒间、大厅->无线电、奖杯->控制室、控制室->斜坡、更衣室->地狱
  const openFrames = [
    [3528.0, 424.0, 1984.0, 64.0, 110.5, 0],           // Hut -> A Site
    [3570.0, 176.8, 1166.0, 88.0, 105.0, 0],           // B Ramp West -> B Site
    [3327.5,  50.0, 2617.0, 122.0, 104.0, 0],          // Tunnels -> Decon
    [2991.6, 403.7, 1747.0, 122.0, 106.5, 0],          // Lobby -> Radio
    [3295.4, 403.8, 1345.0, 122.0, 106.0, 0],          // Trophy -> Control
    [3408.0, 403.0, 1153.0, 124.0, 116.0, Math.PI / 2],// Control -> Ramp
    [4414.9, 404.0, 1661.0, 122.0, 106.0, 0],          // Locker -> Hell
  ];
  for (const [fx, fy, fz, fw, fh, fyaw] of openFrames) {
    const cosY = Math.cos(fyaw), sinY = Math.sin(fyaw);
    const jambW = 4.6, thick = 8.5, hs = fw * 0.5 + jambW * 0.5;
    B.rotBox('nukeSteel', fx - cosY * hs, fy, fz + sinY * hs, jambW, fh + 5, thick, fyaw, { uv: 96, color: 0.85 });
    B.rotBox('nukeSteel', fx + cosY * hs, fy, fz - sinY * hs, jambW, fh + 5, thick, fyaw, { uv: 96, color: 0.85 });
    B.rotBox('nukeSteel', fx, fy + fh, fz, fw + jambW * 2, 5.2, thick, fyaw, { uv: 96, color: 0.80 });
  }

  // 2d) 管道口深钢百叶金属边框与上部通风百叶片（A 包竖井口 + B 包后管道双出口，纯视觉不阻挡玩家穿行）
  const ventPortals = [
    [3776.0, 208.0, 2586.0, 64.0, 82.0, 0],
    [4170.0, 208.0, 2460.1, 66.0, 83.0, Math.PI / 2],
  ];
  for (const [vx, vy, vz, vw, vh, vyaw] of ventPortals) {
    const cosY = Math.cos(vyaw), sinY = Math.sin(vyaw);
    const jb = 3.6, th = 6.0, hs = vw * 0.5 + jb * 0.5;
    B.rotBox('nukeSteel', vx - cosY * hs, vy, vz + sinY * hs, jb, vh + 4, th, vyaw, { uv: 64, color: 0.82 });
    B.rotBox('nukeSteel', vx + cosY * hs, vy, vz - sinY * hs, jb, vh + 4, th, vyaw, { uv: 64, color: 0.82 });
    B.rotBox('nukeSteel', vx, vy + vh, vz, vw + jb * 2, 4.2, th, vyaw, { uv: 64, color: 0.78 });
    // 上沿 3 条百叶金属格栅（位于头顶上方，不挡视野与通道）
    for (let k = 0; k < 3; k++) {
      B.rotBox('nukeSteel', vx, vy + vh - 4 - k * 4.5, vz, vw - 2, 1.6, 3.2, vyaw, { uv: 48, color: 1.05 });
    }
  }
  // A 包地板管道竖井深钢边框 (3585, 404, 2482)
  B.box('nukeSteel', [3552, 401, 2450], [3618, 405, 2455], { uv: 64, color: 0.85 });
  B.box('nukeSteel', [3552, 401, 2510], [3618, 405, 2515], { uv: 64, color: 0.85 });
  B.box('nukeSteel', [3552, 401, 2455], [3557, 405, 2510], { uv: 64, color: 0.85 });
  B.box('nukeSteel', [3613, 401, 2455], [3618, 405, 2510], { uv: 64, color: 0.85 });

  // 3) 室内明亮工业日光灯条（照亮下层 B 包点、密道、消毒间、控制窗、斜坡、大厅、地狱、大仓）
  const lamps = [
    // 下层 B 包点与地道
    [3660, 278, 1780, true, 90], [3920, 278, 1780, true, 90],
    [3660, 278, 2180, true, 90], [3940, 278, 2180, true, 90],
    [4290, 292, 1650, false, 70], // B Control Window (Observation)
    [3310, 172, 2500, false, 60], // Decon
    [3880, 292, 2680, true, 80],  // Tunnels / Double Doors
    [4250, 292, 2920, true, 80],  // Secret Tunnels
    [4550, 292, 3150, false, 70], // Secret bottom
    // 上层大厅 / 无线电 / 奖杯 / 斜坡 / 地狱 / 大仓
    [3060, 540, 1980, true, 80],  // Lobby
    [3010, 540, 1560, false, 60], // Vending
    [3280, 540, 1520, true, 60],  // Trophy
    [3760, 580, 920, true, 90],   // Ramp upper
    [3810, 420, 580, true, 80],   // Ramp mid
    [4340, 540, 1520, true, 70],  // Hell
    [4340, 540, 1820, false, 60], // Locker
    [4880, 560, 3020, true, 90],  // Garage
  ];
  for (const [lx, ly, lz, alongX, len] of lamps) {
    const hw = alongX ? len * 0.5 : 5;
    const hd = alongX ? 5 : len * 0.5;
    B.box('lamp', [lx - hw, ly - 3, lz - hd], [lx + hw, ly, lz + hd], { bottom: true });
  }

  // 4) 远景标志性双核电厂巨型冷却塔（位于东/北围墙外天际线，纯视觉地标，零碰撞零 LOS 影响）
  for (const [tx, tz] of [[7350, 420], [6350, -680]]) {
    B.geo('nukeConcrete', new THREE.CylinderGeometry(230, 330, 1180, 16), M4().makeTranslation(tx, 840, tz), 0.88);
    B.geo('nukeRedContainer', new THREE.CylinderGeometry(238, 248, 64, 16), M4().makeTranslation(tx, 1340, tz), 0.90);
    B.geo('nukeConcrete', new THREE.CylinderGeometry(246, 256, 56, 16), M4().makeTranslation(tx, 1280, tz), 0.92);
    B.geo('nukeRedContainer', new THREE.CylinderGeometry(254, 264, 58, 16), M4().makeTranslation(tx, 1223, tz), 0.90);
  }

  // 4b) B 包点核反应堆深井底部封底（纯视觉深蓝工业冷却池底，位于地面 y=44 下方 225u，杜绝井底透出天空盒！）
  B.box('nukeFloorBlue', [3440, -196, 1580], [4120, -184, 2480], { uv: 256, color: 0.50 });

  // 5) 贴地红漆 A / B 包点喷漆贴花（仅 2 个网格，精准贴合官方 Marker 地面高程）
  const addSiteFloorDecal = (letter, x, y, z, size = 112) => {
    const tex = siteDecal(letter);
    const geo = new THREE.PlaneGeometry(size, size);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, roughness: 1,
    }));
    m.position.set(x, y + 0.6, z);
    m.rotation.x = -Math.PI / 2;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.userData.disposeMat = true;
    map.group.add(m);
  };
  const mA = nav?.meta?.zones?.BombsiteA?.marker_game || [3840, 408, 1642];
  const gA = nav ? nav.groundAt(mA[0], mA[2], mA[1]) : 404;
  addSiteFloorDecal('A', mA[0], gA, mA[2], 116);
  // B 包点标定于核反应堆南侧平坦下包地坪
  const bDecalY = nav ? nav.groundAt(3648, 2208, 52) : 51;
  addSiteFloorDecal('B', 3648, bDecalY, 2208, 116);
}

// ----------------------------------------------------------------------
//  5. 精确 3D 世界坐标战术 AI 点位（全部校验于真实 Valve de_nuke .nav 多边形）
// ----------------------------------------------------------------------
export const NUKE_BOT_SPOTS = {
  saveSpot: [5568, 468, 1422], // CT Spawn
  holdA: [
    { c: [4277, 692, 1477], look: [3670, 405, 2097], alt: [3829, 404, 2657] }, // Heaven 俯瞰 Hut & Main
    { c: [3804, 406, 1528], look: [3670, 405, 2097], alt: [3829, 404, 2657] }, // A Site 北侧交叉架铁屋与正门
    { c: [4363, 404, 1492], look: [3804, 406, 1528], alt: [4315, 404, 1830] }, // Hell 架 A 包点与更衣室
    { c: [4022, 406, 1999], look: [3449, 428, 2057], alt: [3722, 404, 2322] }, // A Site 东侧架黄房与铁门
    { c: [3722, 404, 2322], look: [3242, 404, 2365], alt: [3829, 404, 2657] }, // A Site 南侧架铁门与正门
  ],
  holdB: [
    { c: [4010, 390, 711],  look: [3325, 404, 1183], alt: [3677, 404, 936]  }, // Ramp Headshot 架奖杯/控制口
    { c: [4263, 180, 1672], look: [3831, 180, 1292], alt: [3920, 180, 2689] }, // B Control Window (Observation)
    { c: [3648, 51, 1779],  look: [3293, 44, 2483],  alt: [3802, 50, 2366]  }, // B Site 西北反架单门与双门
    { c: [4047, 52, 2234],  look: [3802, 50, 2366],  alt: [3648, 51, 1779]  }, // B Dark 暗角交叉
    { c: [3831, 180, 1292], look: [3648, 51, 1779],  alt: [3802, 50, 2366]  }, // Bottom Ramp 协防 B 包
  ],
  holdMid: [
    { c: [4904, 404, 3013], look: [3555, 404, 3277], alt: [3467, 404, 3000] }, // Garage 狙击外场与红箱
    { c: [4591, 404, 2662], look: [3467, 404, 3000], alt: [4563, 404, 3376] }, // Outside East / Blue Box
    { c: [4315, 404, 1830], look: [3816, 410, 2941], alt: [4591, 404, 2662] }, // Locker 协防外场
  ],
  routes: {
    // 外场 -> 正门 (Main/Mini) 夹 A
    A_long: {
      site: 'A',
      rally: [2724, 404, 2708],
      next: [
        [3467, 404, 3000],
        [3816, 410, 2941],
        [3829, 404, 2657],
        [3722, 404, 2322],
        [3806, 406, 1589],
      ],
      looks: [
        [4591, 404, 2662],
        [4904, 404, 3013],
        [3722, 404, 2322],
        [4277, 692, 1477],
        [4363, 404, 1492],
      ],
      smoke: [4591, 404, 2662],
      flash: [3829, 404, 2657],
    },
    // 大厅 -> 黄房 (Hut) 快攻 A
    A_short: {
      site: 'A',
      rally: [3107, 404, 2022],
      next: [
        [3449, 428, 2057],
        [3670, 405, 2097],
        [3804, 406, 1528],
        [3806, 406, 1589],
      ],
      looks: [
        [3670, 405, 2097],
        [4022, 406, 1999],
        [4277, 692, 1477],
        [4363, 404, 1492],
      ],
      smoke: [4277, 692, 1477],
      flash: [3670, 405, 2097],
    },
    // 大厅 -> 无线电 -> 奖杯 -> 斜坡直下 B
    B_rush: {
      site: 'B',
      rally: [3085, 404, 1792],
      next: [
        [3012, 404, 1543],
        [3284, 404, 1529],
        [3325, 404, 1183],
        [3677, 404, 936],
        [3681, 340, 465],
        [3831, 180, 1292],
        [3648, 51, 1779],
      ],
      looks: [
        [3284, 404, 1529],
        [3325, 404, 1183],
        [4010, 390, 711],
        [4242, 404, 1119],
        [3831, 180, 1292],
        [4263, 180, 1672],
        [3802, 50, 2366],
      ],
      smoke: [4242, 404, 1119],
      flash: [3677, 404, 936],
    },
    // 外场红箱 -> 密道楼梯 -> 下层地道 -> 双门夹 B
    Mid_to_B: {
      site: 'B',
      rally: [2724, 404, 2708],
      next: [
        [3555, 404, 3277],
        [3817, 404, 3428],
        [4563, 404, 3376],
        [4612, 180, 3265],
        [4522, 180, 3038],
        [4232, 181, 2910],
        [3920, 180, 2689],
        [3802, 50, 2366],
      ],
      looks: [
        [4904, 404, 3013],
        [4563, 404, 3376],
        [4612, 180, 3265],
        [4522, 180, 3038],
        [4232, 181, 2910],
        [3920, 180, 2689],
        [3802, 50, 2366],
        [3648, 51, 1779],
      ],
      smoke: [4591, 404, 2662],
      flash: [3920, 180, 2689],
    },
  },
  plantA: [
    [3806, 406, 1589],
    [3757, 405, 1930],
    [3952, 419, 1879],
    [3711, 404, 1512],
  ],
  plantB: [
    [3643, 51, 2209],
    [3926, 51, 2146],
    [3648, 51, 1779],
    [3955, 52, 1867],
  ],
  postA: [
    { c: [3449, 428, 2057], look: [3806, 406, 1589], alt: [4022, 406, 1999] }, // Hut 守包
    { c: [3829, 404, 2657], look: [3722, 404, 2322], alt: [3806, 406, 1589] }, // Mini/Main 守包
    { c: [3242, 404, 2365], look: [3722, 404, 2322], alt: [3757, 405, 1930] }, // Squeaky 守包
    { c: [4022, 406, 1999], look: [3806, 406, 1589], alt: [4363, 404, 1492] }, // A East 守包
  ],
  postB: [
    { c: [3293, 44, 2483],  look: [3643, 51, 2209],  alt: [3926, 51, 2146]  }, // Decon 单门守包
    { c: [4047, 52, 2234],  look: [3643, 51, 2209],  alt: [3831, 180, 1292] }, // Dark 守包
    { c: [3920, 180, 2689], look: [3802, 50, 2366],  alt: [3648, 51, 1779]  }, // Double Doors/Tunnels 守包
    { c: [4263, 180, 1672], look: [3648, 51, 1779],  alt: [3926, 51, 2146]  }, // Control Window 守包
  ],
};

export const botSpots = NUKE_BOT_SPOTS;

// ----------------------------------------------------------------------
//  6. 路线 / 分路 / 出生点分类（原生支持 rawCo 精确官方 Valve 报点！）
// ----------------------------------------------------------------------
export function isSpawnCell(cx, cz, y = 404, rawCo = '') {
  if (rawCo === 'CTSpawn' || rawCo === 'TSpawn') return true;
  if (rawCo) return false;
  return y >= 321 && (cx < 32 || cx > 82);
}

export function classifyLane(cx, cz, y = 404, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (y < 321 || rawCo === 'BombsiteB' || rawCo === 'Observation' || rawCo === 'Decon' ||
      rawCo === 'Tunnels' || rawCo === 'Secret' || rawCo === 'Vents' ||
      rawCo === 'Ramp' || rawCo === 'Trophy' || rawCo === 'Vending' || rawCo === 'Control') {
    return 'B';
  }
  if (rawCo === 'Outside' || rawCo === 'Garage' || rawCo === 'Silo' || rawCo === 'Catwalk' || rawCo === 'Roof') {
    return 'mid';
  }
  return 'A';
}

export function classifyRoute(cx, cz, y = 404, rawCo = '') {
  if (isSpawnCell(cx, cz, y, rawCo)) return null;
  if (rawCo === 'Secret' || rawCo === 'Tunnels' || rawCo === 'Decon' || rawCo === 'Garage') return 'Mid_to_B';
  if (rawCo === 'Ramp' || rawCo === 'Control' || rawCo === 'Trophy' || rawCo === 'Vending' || rawCo === 'Observation') return 'B_rush';
  if (rawCo === 'BombsiteB') return cz > 33 ? 'Mid_to_B' : 'B_rush';
  if (rawCo === 'Mini' || rawCo === 'Outside' || rawCo === 'Silo' || rawCo === 'Catwalk') return 'A_long';
  return 'A_short';
}
