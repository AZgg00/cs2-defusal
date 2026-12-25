// ======================================================================
//  地图「荒漠迷城 Mirage」—— 深度还原 CS2 经典竞技神图三路双层立体结构
//  核心地标：
//    · 匪家 (T, 东) → 电视房 / 北暗巷 → B 二楼 (y=+48) / 匪口中路 / A 南巷 → A 坡 (y=+24)
//    · B 二楼 (y=+48) 俯瞰 B 包点：左侧阳台直落白车 (Van) + 窗户直架包点 + 中段下楼梯入下水道
//    · 真正 3D 双层「B 小高架过街 (y=+32)」与正下方「下水道 (y=-68)」
//    · 中路直通「VIP 窗口 (y=+48)」无遮挡经典狙击对枪线 + 窗边跳台 + 通风口 → 梯子房 → B 小
//    · 警家 (CT, 西) + 售票亭 (Ticket Booth) → 超市 (窗+门) → B 包点 / 丛林 / 跳台 / 连接
//    · A 包点：三明治 / 俄罗斯方块 (Tetris) / 默认箱 / 三箱 / 火箱(Ninja) / A 二楼与真正 3D「阳台 / 二楼下」
// ======================================================================
import * as THREE from 'three';
import { siteDecal, grimeDecal, posterDecal } from './textures.js';

const C = 64;
const FLOOR = 1;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function defineMirage(map) {
  const cr = (a, b, c, d, h, m = 'crate', blk = true) => map.crate(a, b, c, d, h, m, blk);
  const A = (n, ...r) => map.area(n, ...r);
  const setBridge = (x0, z0, x1, z1, topH, axis, drop, upperName, lowerName) => {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const bi = map.idx(x, z);
        map.bridge[bi] = 1;
        map.bridgeHGrid[bi] = topH;
        map.bridgeAxis[bi] = axis;
        map.bridgeDrop[bi] = drop;
        map.bridgeAreaUpper[bi] = upperName;
        map.bridgeAreaLower[bi] = lowerName;
      }
    }
  };

  // ================ 1. T 出生点（匪家，东侧 y=0）+ 电视房 + 三路出口 ================
  map.carve(57, 25, 67, 42, 0, 'tspawn');
  map.carve(55, 19, 60, 24, 0, 'talley');                         // 北巷（通电视房）
  map.carve(48, 17, 54, 23, 0, 'tv');                             // 电视房 (TV Room)
  map.cover(48, 17, 54, 23, 160);
  map.carve(49, 24, 51, 26, 0, 'topmid');                         // 电视房 → 匪口中路门洞
  map.carve(47, 10, 54, 16, 0, 'talley');                         // 电视房北出 → B 二楼前廊
  map.carve(47, 7, 50, 10, 0, 'talley');
  map.carve(52, 29, 56, 34, 0, 'topmid');                         // 匪家 → 中路主拱门
  map.ramp(57, 43, 62, 44, '+z', 0, 24, 'tramp', { steps: 3 });   // 匪家 → A 南巷 3 级宽台阶
  map.carve(55, 45, 62, 54, 24, 'tramp');                         // A 南巷（直通 A 坡与 A 二楼楼梯）

  // ================ 2. B 二楼 (y=+48) + 阳台落白车 + 下水道北楼梯 (+48 → -68) ================
  map.ramp(44, 7, 46, 10, '-x', 0, 48, 'bapps', { steps: 6 });    // B 二楼东侧上楼台阶
  map.carve(10, 6, 43, 9, 48, 'bapps');                           // B 二楼长廊 (y=+48)
  map.cover(10, 6, 46, 9, 196);
  // B 阳台（左口直落白车 Van / B 包点，x=14..15 留实墙承重柱）
  map.carve(10, 10, 13, 10, 48, 'bapps');
  // B 二楼大窗（正对 B 包点、长椅、拱门与超市窗）
  map.carve(16, 10, 20, 10, 48, 'bapps');
  map.cover(16, 10, 20, 10, 172);
  // 下水道北楼梯 (+48 → -68)
  map.carve(34, 10, 36, 11, 48, 'bapps');
  map.cover(34, 10, 36, 15, 180);
  map.ramp(34, 12, 36, 19, '-z', -68, 48, 'underpass', { steps: 10 });
  map.cover(34, 16, 36, 21, 112);
  map.carve(34, 20, 36, 21, -68, 'underpass');

  // ================ 3. 真正 3D 双层：B 小过街 (y=+32) + 下水道 (y=-68) ================
  map.carve(34, 22, 36, 24, -68, 'underpass');                    // 下水道穿过 B 小正下方（板底 y=22，净高 90u）
  setBridge(34, 22, 36, 24, 32, 2, 0, 'B 小 (Catwalk)', '下水道 (Underpass)');
  map.carve(34, 25, 36, 26, -68, 'underpass');                    // 下水道南拐角
  map.cover(34, 25, 36, 26, 112);
  map.ramp(37, 25, 40, 26, '+x', -68, 0, 'underpass', { steps: 6 }); // 下水道南楼梯 → 中路箱旁
  map.cover(37, 25, 40, 26, 136);
  map.carve(41, 25, 42, 27, 0, 'mid');                            // 下水道中路出口（x=33..36,z=27 为实墙防跌落）

  // B 小高台主廊 (y=+32)
  map.carve(26, 22, 33, 24, 32, 'short');                         // 西段 B 小
  map.carve(37, 22, 42, 24, 32, 'short');                         // 东段 B 小
  map.ramp(24, 22, 25, 24, '+x', 0, 32, 'short', { steps: 4 });   // 西坡下至 B 拱门
  map.ramp(43, 22, 45, 24, '-x', 0, 32, 'short', { steps: 4 });   // 东坡下至中路匪口
  map.carve(46, 22, 47, 24, 0, 'topmid');                         // 东坡落地缓冲平台

  // ================ 4. 中路 (y=0) + 匪口 + 椅子位 + VIP 窗口 (y=+48) + 通风口/梯子房 ================
  map.carve(29, 28, 45, 34, 0, 'mid');                            // 开阔中路主道（正对 VIP 窗口无遮挡狙击线）
  map.carve(29, 25, 32, 27, 0, 'mid');                            // 中路北侧贴墙位（仰视 B 小与跳台窗）
  map.carve(45, 25, 51, 35, 0, 'topmid');                         // 匪口广场
  map.carve(38, 35, 41, 37, 0, 'chair');                          // 椅子位凹槽

  // VIP 窗口 (Sniper's Nest, y=+48)
  map.carve(24, 29, 28, 34, 48, 'window');
  map.cover(24, 29, 28, 34, 188);
  // 通风口 (y=+48, 80u 净高) + 梯子房阶梯 (y=+32 → +48 直通 B 小)
  map.carve(26, 28, 27, 28, 48, 'ladder');
  map.cover(26, 28, 27, 28, 128);
  map.ramp(26, 25, 28, 27, '+z', 32, 48, 'ladder', { steps: 3 });
  map.cover(26, 25, 28, 27, 168);
  // VIP 后出（西坡下至 CT 侧巷 / 南坡下至丛林）
  map.ramp(21, 31, 23, 34, '+x', 0, 48, 'window', { steps: 6 });
  map.cover(21, 31, 23, 34, 180);
  map.ramp(25, 35, 28, 37, '-z', 32, 48, 'jungle', { steps: 2 });
  map.cover(25, 35, 28, 37, 180);

  // ================ 5. B 包点 (y=0) + 超市 (Market/Kitchen) ================
  map.carve(7, 11, 23, 22, 0, 'bsite');
  map.carve(21, 23, 23, 27, 0, 'short');                          // B 拱门与超市门外廊
  map.carve(8, 24, 19, 34, 0, 'market');                          // 超市大厅
  map.cover(8, 24, 19, 34, 156);
  map.carve(13, 23, 15, 23, 28, 'market');                        // 超市窗台 (y=28，可从内垫箱跳出)
  map.carve(20, 25, 20, 26, 0, 'market');                         // 超市侧门（直通 B 拱门）
  map.cover(20, 25, 20, 26, 150);
  map.carve(11, 35, 16, 42, 0, 'marketback');                     // 超市后门 → 警家
  map.carve(17, 31, 20, 42, 0, 'ctspawn');                        // 警家侧巷 → VIP 后坡

  // ================ 6. 警家 (CT, 西南 y=0) + 售票亭 ================
  map.carve(12, 43, 23, 56, 0, 'ctspawn');
  map.carve(24, 47, 25, 56, 0, 'asite');                          // 警家南北双宽口直出 A 包点

  // ================ 7. 连接 (Connector) + 丛林 (Jungle) + 跳台 (Stairs) + 三明治 ================
  map.carve(32, 35, 35, 35, 0, 'connector');
  map.ramp(32, 36, 35, 39, '+z', 0, 32, 'connector', { steps: 4 });
  map.carve(32, 40, 35, 43, 32, 'connector');
  map.cover(32, 35, 35, 41, 168);

  map.carve(25, 38, 31, 44, 32, 'jungle');
  map.cover(25, 38, 31, 41, 176);
  map.ramp(25, 45, 31, 46, '-z', 0, 32, 'jungle', { steps: 4 });

  // 跳台 (Stairs y=+48) 与连接 (y=+32) 差 16u 可一步踏上；x=37 留实墙隔开跳台与三明治
  map.carve(34, 44, 36, 45, 48, 'stairs');
  map.ramp(34, 46, 36, 46, '-z', 0, 48, 'stairs', { steps: 4 });
  map.carve(38, 44, 40, 46, 0, 'sandwich');                       // 三明治位
  map.carve(41, 45, 44, 46, 0, 'asite');                          // 俄罗斯方块区

  // ================ 8. A 包点 + A 坡 + A 二楼 (y=+88) + 3D「阳台 / 二楼下」 ================
  map.carve(24, 47, 45, 59, 0, 'asite');
  map.carve(46, 47, 49, 51, 0, 'aramp');
  map.ramp(50, 47, 54, 51, '+x', 0, 24, 'aramp', { steps: 0 });   // 经典丝滑斜坡 A 坡 (A1)
  map.cover(46, 47, 55, 51, 158);

  // A 二楼 (Palace, y=+88)
  map.ramp(57, 55, 61, 59, '+z', 24, 88, 'palace', { steps: 8 }); // 大理石宫殿楼梯
  map.cover(57, 55, 61, 59, 228);
  map.carve(43, 60, 61, 63, 88, 'palace');                        // 宫殿红毯主厅
  map.carve(43, 57, 45, 59, 88, 'palace');                        // 宫殿出阳台前厅
  map.cover(43, 57, 61, 63, 228);
  // 真正 3D 双层阳台：上层 y=+88 (可单向直跳 A 包点 y=0)，下层 y=0 为「二楼下」(净高 78u)
  setBridge(39, 57, 42, 59, 88, 0, 1, 'A 二楼阳台', '二楼下');

  // ================ 9. 经典战术掩体与道具 ================
  // A 包点
  cr(42, 46, 42, 47, 64);                                         // 俄罗斯方块 (Tetris)
  cr(43, 47, 43, 47, 34);
  cr(33, 51, 33, 51, 112);                                        // 默认箱高柱
  cr(34, 51, 34, 52, 64);                                         // 默认箱下包位掩体
  cr(28, 50, 28, 51, 114);                                        // 三箱主柱
  cr(29, 51, 29, 51, 60);                                         // 三箱低台
  cr(34, 55, 35, 55, 104);                                        // 火箱 (Firebox)
  cr(33, 55, 33, 55, 56);                                         // Ninja 藏身低箱
  cr(38, 59, 38, 59, 54);                                         // 二楼下邻角掩体（避免阻塞阳台网格）
  cr(49, 51, 49, 51, 60);                                         // A 坡掩体箱
  // 中路
  cr(46, 30, 46, 31, 66);                                         // 匪口高箱
  cr(47, 31, 47, 31, 34);                                         // 匪口垫脚箱
  cr(41, 29, 41, 30, 66);                                         // 中路双箱
  cr(42, 29, 42, 29, 34);
  // B 包点 & 超市
  cr(14, 16, 14, 16, 112);                                        // B 中箱高箱
  cr(13, 16, 13, 17, 62);                                         // B 默认箱
  cr(10, 28, 11, 30, 56, 'mirageTerracotta');                     // 超市货柜台
  cr(14, 24, 14, 24, 16, 'crate', false);                         // 超市窗内垫脚箱（players 可跳窗，不阻断导航）

  // 标志性定制道具（全部合批进 Batch，零额外 Draw Call）
  map.prop('van', 10, 11, { block: true });                       // 白车 (Van, 占据 10..11, 11..13)
  for (const [vx, vz] of [[11, 11], [10, 12], [11, 12], [10, 13], [11, 13]]) map.blocked[map.idx(vx, vz)] = 1;
  map.prop('bPillar', 16, 16, { block: true });                   // B 包点立柱
  map.prop('bench', 7, 17, { block: true });                      // B 长椅 (Forest/Bench, 7, 16..18)
  map.blocked[map.idx(7, 16)] = 1; map.blocked[map.idx(7, 18)] = 1;
  map.prop('ticketBooth', 22, 52, { block: true });               // 警家售票亭 (22..23, 52..53) + 旁跳箱 (22, 51)
  map.blocked[map.idx(23, 52)] = 1; map.blocked[map.idx(22, 53)] = 1; map.blocked[map.idx(23, 53)] = 1;
  map.blocked[map.idx(22, 51)] = 1;
  map.prop('mirageChair', 40, 36, { block: true });               // 中路椅子位
  map.prop('tvSet', 51, 17, { block: true });                     // 电视房电视机柜
  map.prop('palaceCols', 50, 61, { block: false });               // A 二楼宫殿立柱廊与红毯吊灯
  map.prop('palm', 66, 26); map.prop('palm', 66, 41);
  map.prop('palm', 13, 55); map.prop('palm', 44, 34);
  map.prop('barrels', 56, 52); map.prop('barrels', 18, 12); map.prop('barrels', 59, 21);
  map.prop('sandbags', 24, 58); map.prop('sandbags', 8, 12);

  // ================ 10. 战术报点区域名 ================
  A('A 二楼阳台', 39, 57, 42, 59);
  A('A 二楼', 43, 55, 61, 63);
  A('A 包点', 24, 47, 45, 59);
  A('A 坡', 46, 47, 62, 54);
  A('跳台', 34, 44, 36, 46);
  A('三明治', 38, 44, 40, 46);
  A('丛林', 25, 35, 31, 46);
  A('连接', 32, 35, 35, 43);
  A('售票亭', 21, 50, 24, 55);
  A('警家 (CT)', 12, 31, 23, 56);
  A('VIP 窗口', 21, 29, 28, 34);
  A('梯子房', 26, 25, 28, 28);
  A('下水道', 34, 12, 40, 26);
  A('B 小 (Catwalk)', 24, 22, 45, 24);
  A('椅子位', 38, 35, 41, 37);
  A('中路匪口', 45, 25, 56, 35);
  A('中路', 29, 25, 45, 34);
  A('B 二楼', 10, 6, 46, 11);
  A('超市', 8, 23, 20, 42);
  A('B 包点', 7, 11, 23, 22);
  A('电视房', 47, 7, 60, 24);
  A('匪家 (T)', 57, 25, 67, 44);

  map.siteAreas = {
    A: ['A 包点', 'A 二楼', 'A 二楼阳台', '二楼下', 'A 坡', '跳台', '三明治', '丛林', '售票亭'],
    B: ['B 包点', 'B 二楼', '超市', 'B 小 (Catwalk)'],
  };
  map.sites = {
    A: { x0: 27 * C, z0: 48 * C, x1: 40 * C, z1: 57 * C, y: 0, cells: [28, 49, 39, 56] },
    B: { x0: 10 * C, z0: 12 * C, x1: 19 * C, z1: 21 * C, y: 0, cells: [11, 13, 18, 20] },
  };
  map.buyZones = {
    CT: { x0: 12 * C, z0: 43 * C, x1: 23 * C, z1: 57 * C },
    T: { x0: 56 * C, z0: 24 * C, x1: 68 * C, z1: 43 * C },
  };
  map.spawns = {
    CT: [[14, 46], [16, 48], [14, 50], [17, 52], [15, 54]].map(([x, z]) => map.cellCenter(x, z)),
    T: [[64, 28], [65, 31], [64, 34], [65, 37], [63, 40]].map(([x, z]) => map.cellCenter(x, z)),
  };
  map.doorObstacles = [];
}

// ======================================================================
//  Mirage 摩洛哥暖阳风格 3D 场景与物理构建（高合批低 Draw Call 优化版）
// ======================================================================
export function buildMirage(map, B, world, M, r, greedy, hash, smoothstep, frondGeometry) {
  const mw = map.W, mh = map.H;

  // ---------------- 墙体：贪心合并成碰撞盒 ----------------
  const rects = greedy(mw, mh, (x, z) => map.isSolid(x, z));
  const wallH = new Float32Array(mw * mh), wallMat = new Array(mw * mh);
  const mats = ['miragePlasterCream', 'miragePlasterWarm', 'mirageStone', 'mirageTerracotta', 'miragePlasterCream'];
  for (const rc of rects) {
    const h = 304 + Math.floor(r() * 4) * 32;
    const mk = mats[Math.floor(r() * mats.length)];
    world.add([rc.x0 * C, -192, rc.z0 * C], [(rc.x1 + 1) * C, h, (rc.z1 + 1) * C], 'stone');
    for (let z = rc.z0; z <= rc.z1; z++) for (let x = rc.x0; x <= rc.x1; x++) {
      const i = map.idx(x, z); wallH[i] = h; wallMat[i] = mk;
    }
    B.wquad('mirageStone', [rc.x0 * C, h, rc.z0 * C], [(rc.x1 + 1) * C, h, rc.z0 * C], [(rc.x1 + 1) * C, h, (rc.z1 + 1) * C], [rc.x0 * C, h, (rc.z1 + 1) * C], [0, 1, 0], 256, [0.85, 0.85, 0.85, 0.85]);
  }
  map.wallH = wallH;

  // ---------------- 暴露墙面（4 段垂直烘焙 AO + 转角 AO）----------------
  const LV = [0, 14, 44, 110];
  const LC = [0.46, 0.68, 0.87, 1.0];
  const exposedEdges = [];
  for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
    if (!map.isSolid(x, z) || !map.inside(x, z)) continue;
    const i = map.idx(x, z), top = wallH[i], mk = wallMat[i];
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz;
      if (!map.inside(nx, nz)) continue;
      const n = [dx, 0, dz];
      let ax, az, bx, bz;
      if (dx === 1) { ax = bx = (x + 1) * C; az = z * C; bz = (z + 1) * C; }
      else if (dx === -1) { ax = bx = x * C; az = z * C; bz = (z + 1) * C; }
      else if (dz === 1) { az = bz = (z + 1) * C; ax = x * C; bx = (x + 1) * C; }
      else { az = bz = z * C; ax = x * C; bx = (x + 1) * C; }
      if (map.isSolid(nx, nz)) {
        const nh = wallH[map.idx(nx, nz)];
        if (nh < top) B.wquad(mk, [ax, nh, az], [bx, nh, bz], [bx, top, bz], [ax, top, az], n, 288, [0.86, 0.86, 1, 1]);
        continue;
      }
      const ni = map.idx(nx, nz);
      const covered = map.ceil[ni] > 0;
      const ex = (bx - ax) ? 1 : 0, ez = (bz - az) ? 1 : 0;
      const gA = map.groundAt(ax + ex + dx, az + ez + dz), gB = map.groundAt(bx - ex + dx, bz - ez + dz);
      const perp = dx ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
      const cA = map.isSolid(nx + perp[0][0], nz + perp[0][1]) ? 0.80 : 1;
      const cB = map.isSolid(nx + perp[1][0], nz + perp[1][1]) ? 0.80 : 1;
      const cov = y => covered && y < map.ceil[ni] + 2 ? 0.56 : 1;
      for (let k = 0; k < LV.length; k++) {
        const o0 = LV[k], o1 = k + 1 < LV.length ? LV[k + 1] : null;
        const yA0 = gA + o0, yB0 = gB + o0;
        const yA1 = o1 === null ? top : Math.min(top, gA + o1), yB1 = o1 === null ? top : Math.min(top, gB + o1);
        if (yA0 >= top && yB0 >= top) break;
        const c0 = LC[k], c1 = o1 === null ? 1 : LC[k + 1];
        B.wquad(mk, [ax, yA0, az], [bx, yB0, bz], [bx, yB1, bz], [ax, yA1, az], n, 288,
          [c0 * cA * cov(yA0), c0 * cB * cov(yB0), c1 * cB * cov(yB1), c1 * cA * cov(yA1)]);
      }
      const flat = Math.abs(gA - gB) < 1 && map.rampId[ni] < 0;
      if (flat) {
        const g = gA;
        B.box('trim',
          [Math.min(ax, bx) - (dx < 0 ? 3 : 0), g - 1, Math.min(az, bz) - (dz < 0 ? 3 : 0)],
          [Math.max(ax, bx) + (dx > 0 ? 3 : 0), g + 10, Math.max(az, bz) + (dz > 0 ? 3 : 0)],
          { uv: 128, color: 0.78 * (covered ? 0.56 : 1) });
      }
      if (!covered) {
        B.box('trim',
          [Math.min(ax, bx) - (dx < 0 ? 7 : 0), top - 10, Math.min(az, bz) - (dz < 0 ? 7 : 0)],
          [Math.max(ax, bx) + (dx > 0 ? 7 : 0), top + 4, Math.max(az, bz) + (dz > 0 ? 7 : 0)],
          { uv: 128, bottom: true, color: 0.92 });
        mirageDecorEdge(B, exposedEdges, x, z, dx, dz, ax, az, bx, bz, Math.max(gA, gB), top, flat, hash);
      }
    }
  }
  map.exposedEdges = exposedEdges;

  // ---------------- 地面（暖色瓷砖 / 宫殿红毯 / 室内石地 + 角落 AO）----------------
  const floorMat = (x, z, i) => {
    const zn = map.zone[i];
    if (zn === 'palace' && z >= 60 && z <= 63 && x >= 45 && x <= 59 && z >= 61 && z <= 62) return 'mirageCarpet';
    if (map.ceil[i] > 0 || zn === 'underpass' || zn === 'market' || zn === 'bapps' || zn === 'aramp' || zn === 'tv' || zn === 'ladder' || map.bridge[i]) return 'floorDark';
    return 'mirageTile';
  };
  const occl = (x, z, h) => {
    if (!map.inside(x, z)) return 1;
    const i = map.idx(x, z);
    if (map.type[i] !== FLOOR) return 1;
    if (map.blocked[i]) return 0.68;
    if (map.groundAt((x + 0.5) * C, (z + 0.5) * C) > h + 20) return 1;
    return 0;
  };
  const AOT = [1, 0.84, 0.70, 0.62, 0.55];
  const cornerAO = (cx, cz, h) => AOT[Math.min(4, Math.round(occl(cx - 1, cz - 1, h) + occl(cx, cz - 1, h) + occl(cx - 1, cz, h) + occl(cx, cz, h)))];
  for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
    const i = map.idx(x, z); if (map.type[i] !== FLOOR) continue;
    if (map.rampId[i] >= 0 && map.ramps[map.rampId[i]].steps > 0) continue;
    const mk = floorMat(x, z, i), cov = (map.ceil[i] > 0 || map.bridge[i]) ? 0.58 : 1;
    const x0 = x * C, x1 = (x + 1) * C, z0 = z * C, z1 = (z + 1) * C;
    const h00 = map.groundAt(x0 + 0.01, z0 + 0.01), h10 = map.groundAt(x1 - 0.01, z0 + 0.01);
    const h11 = map.groundAt(x1 - 0.01, z1 - 0.01), h01 = map.groundAt(x0 + 0.01, z1 - 0.01);
    const hc = (h00 + h11) / 2;
    let n = [0, 1, 0];
    if (map.rampId[i] >= 0) {
      const v1 = [x1 - x0, h10 - h00, 0], v2 = [0, h01 - h00, z1 - z0];
      n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
      const l = Math.hypot(...n) || 1; n = n.map(v => v / l); if (n[1] < 0) n = n.map(v => -v);
    }
    B.wquad(mk, [x0, h00, z0], [x1, h10, z0], [x1, h11, z1], [x0, h01, z1], n, mk === 'mirageCarpet' ? 160 : 320,
      [cornerAO(x, z, hc) * cov, cornerAO(x + 1, z, hc) * cov, cornerAO(x + 1, z + 1, hc) * cov, cornerAO(x, z + 1, hc) * cov]);
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz;
      if (!map.isFloor(nx, nz)) continue;
      let ax, az, bx, bz;
      if (dx === 1) { ax = bx = x1; az = z0; bz = z1; } else if (dx === -1) { ax = bx = x0; az = z0; bz = z1; }
      else if (dz === 1) { az = bz = z1; ax = x0; bx = x1; } else { az = bz = z0; ax = x0; bx = x1; }
      const ex = (bx - ax) ? 0.5 : 0, ez = (bz - az) ? 0.5 : 0;
      const tA = map.groundAt(ax + ex - dx * 0.5, az + ez - dz * 0.5), tB = map.groundAt(bx - ex - dx * 0.5, bz - ez - dz * 0.5);
      const nA = map.groundAt(ax + ex + dx * 0.5, az + ez + dz * 0.5), nB = map.groundAt(bx - ex + dx * 0.5, bz - ez + dz * 0.5);
      if (tA > nA + 0.5 || tB > nB + 0.5) {
        const cliff = Math.max(tA - nA, tB - nB) > 40;
        B.wquad(cliff ? 'mirageTerracotta' : 'trim', [ax, Math.min(nA, tA), az], [bx, Math.min(nB, tB), bz], [bx, tB, bz], [ax, tA, az], [dx, 0, dz], cliff ? 224 : 128, [0.52, 0.52, 0.92, 0.92]);
      }
    }
  }

  // ---------------- 地面碰撞（贪心合并）----------------
  const heights = new Set();
  for (let i = 0; i < mw * mh; i++) if (map.type[i] === FLOOR && map.rampId[i] < 0) heights.add(map.floorH[i]);
  for (const h of heights) {
    for (const rc of greedy(mw, mh, (x, z) => { const i = map.idx(x, z); return map.type[i] === FLOOR && map.rampId[i] < 0 && map.floorH[i] === h; })) {
      world.add([rc.x0 * C, -192, rc.z0 * C], [(rc.x1 + 1) * C, h, (rc.z1 + 1) * C], 'stone');
    }
  }
  // 坡道与实体台阶
  for (const rp of map.ramps) {
    const dh = rp.h1 - rp.h0;
    const { wx0: x0, wx1: x1, wz0: z0, wz1: z1 } = rp;
    if (rp.steps > 0) {
      const S = rp.steps;
      const baseY = Math.min(rp.h0, rp.h1) - 16;
      for (let k = 0; k < S; k++) {
        const a = k / S, b = (k + 1) / S;
        const top = rp.h0 + dh * b, prevTop = rp.h0 + dh * a;
        const low = Math.min(prevTop, top), high = Math.max(prevTop, top);
        let sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1;
        if (rp.dir === '+x') { sx0 = x0 + (x1 - x0) * a; sx1 = x0 + (x1 - x0) * b; }
        else if (rp.dir === '-x') { sx0 = x1 - (x1 - x0) * b; sx1 = x1 - (x1 - x0) * a; }
        else if (rp.dir === '+z') { sz0 = z0 + (z1 - z0) * a; sz1 = z0 + (z1 - z0) * b; }
        else { sz0 = z1 - (z1 - z0) * b; sz1 = z1 - (z1 - z0) * a; }
        world.add([sx0, -192, sz0], [sx1, top, sz1], 'stone', { noDecal: true });
        B.box('mirageTile', [sx0, baseY, sz0], [sx1, top, sz1], { uv: 256, color: 0.90 + (k % 2) * 0.04 });
        if (rp.dir === '+x') {
          B.box('trim', [sx0 - 0.6, high - 2.4, sz0], [sx0 + 2.8, high + 0.25, sz1], { uv: 128, color: 0.94 });
          if (high - 2.4 > low) B.box('mirageTerracotta', [sx0 - 0.2, low, sz0], [sx0 + 1.0, high - 2.4, sz1], { uv: 192, color: 0.72 });
        } else if (rp.dir === '-x') {
          B.box('trim', [sx1 - 2.8, high - 2.4, sz0], [sx1 + 0.6, high + 0.25, sz1], { uv: 128, color: 0.94 });
          if (high - 2.4 > low) B.box('mirageTerracotta', [sx1 - 1.0, low, sz0], [sx1 + 0.2, high - 2.4, sz1], { uv: 192, color: 0.72 });
        } else if (rp.dir === '+z') {
          B.box('trim', [sx0, high - 2.4, sz0 - 0.6], [sx1, high + 0.25, sz0 + 2.8], { uv: 128, color: 0.94 });
          if (high - 2.4 > low) B.box('mirageTerracotta', [sx0, low, sz0 - 0.2], [sx1, high - 2.4, sz0 + 1.0], { uv: 192, color: 0.72 });
        } else {
          B.box('trim', [sx0, high - 2.4, sz1 - 2.8], [sx1, high + 0.25, sz1 + 0.6], { uv: 128, color: 0.94 });
          if (high - 2.4 > low) B.box('mirageTerracotta', [sx0, low, sz1 - 1.0], [sx1, high - 2.4, sz1 + 0.2], { uv: 192, color: 0.72 });
        }
      }
      continue;
    }
    const N = Math.max(2, Math.ceil(Math.abs(dh) / 2));
    for (let k = 0; k < N; k++) {
      const a = k / N, b = (k + 1) / N, top = rp.h0 + dh * ((a + b) * 0.5);
      let mn, mx;
      if (rp.dir === '+x') { mn = [x0 + (x1 - x0) * a, -192, z0]; mx = [x0 + (x1 - x0) * b, top, z1]; }
      else if (rp.dir === '-x') { mn = [x1 - (x1 - x0) * b, -192, z0]; mx = [x1 - (x1 - x0) * a, top, z1]; }
      else if (rp.dir === '+z') { mn = [x0, -192, z0 + (z1 - z0) * a]; mx = [x1, top, z0 + (z1 - z0) * b]; }
      else { mn = [x0, -192, z1 - (z1 - z0) * b]; mx = [x1, top, z1 - (z1 - z0) * a]; }
      world.add(mn, mx, 'stone', { noDecal: true });
    }
  }

  // ---------------- 双 3D 高架桥构造 ----------------
  // 1) B 小过街 (Catwalk Overpass: x=34..36, z=22..24, 板底 y=+22, 桥面 y=+32, 正下方下水道 y=-68 净高 90u)
  {
    const cx0 = 34 * C, cx1 = 37 * C, cz0 = 22 * C, cz1 = 25 * C;
    world.add([cx0, 22, cz0], [cx1, 32, cz1], 'stone');
    B.box('mirageTile', [cx0, 28, cz0], [cx1, 32, cz1], { uv: 256, bottom: false, color: 0.96 });
    B.box('mirageTerracotta', [cx0, 22, cz0], [cx1, 28, cz1], { uv: 192, bottom: true, noTop: true, color: 0.68 });
    for (const lz of [cz0 + 36, cz1 - 36]) B.box('beam', [cx0, 15, lz - 5], [cx1, 22, lz + 5], { uv: 64, bottom: true, color: 0.56 });
    B.box('lamp', [(cx0 + cx1) * 0.5 - 4, 18, (cz0 + cz1) * 0.5 - 4], [(cx0 + cx1) * 0.5 + 4, 22, (cz0 + cz1) * 0.5 + 4], { bottom: true });
    // 南北两侧矮石沿（保留视野看中路，与下水道隔开）
    world.add([cx0, 32, cz0], [cx1, 56, cz0 + 6], 'stone');
    B.box('trim', [cx0, 32, cz0], [cx1, 56, cz0 + 6], { uv: 128, ao: 32, color: 0.9 });
    // 桥面南缘矮护边（半高 12u，可直接翻下中路）
    B.box('trim', [cx0, 32, cz1 - 5], [cx1, 44, cz1], { uv: 128, color: 0.92 });
  }
  // 2) A 二楼阳台悬空平台 (Palace Balcony: x=39..42, z=57..59, 板底 y=+78, 阳台面 y=+88, 正下方「二楼下」y=0 净高 78u)
  {
    const bx0 = 39 * C, bx1 = 43 * C, bz0 = 57 * C, bz1 = 60 * C;
    world.add([bx0, 78, bz0], [bx1, 88, bz1], 'stone');
    B.box('mirageTile', [bx0, 84, bz0], [bx1, 88, bz1], { uv: 256, bottom: false, color: 0.96 });
    B.box('mirageTerracotta', [bx0, 78, bz0], [bx1, 84, bz1], { uv: 192, bottom: true, noTop: true, color: 0.65 });
    for (const lx of [bx0 + 48, bx0 + 128, bx0 + 208]) B.box('beam', [lx - 6, 70, bz0], [lx + 6, 78, bz1], { uv: 64, bottom: true, color: 0.56 });
    B.box('lamp', [(bx0 + bx1) * 0.5 - 4, 73, (bz0 + bz1) * 0.5 - 4], [(bx0 + bx1) * 0.5 + 4, 78, (bz0 + bz1) * 0.5 + 4], { bottom: true });
    // 阳台装饰性角柱与半段低栏（西口 x=39 与北口 x=40..41 完全敞开便于直接跃下 A 包点）
    world.add([bx0, 88, bz0], [bx0 + 10, 122, bz0 + 10], 'stone');
    B.box('mirageStone', [bx0, 88, bz0], [bx0 + 10, 122, bz0 + 10], { uv: 128, color: 0.92 });
    world.add([bx1 - 24, 88, bz0], [bx1, 114, bz0 + 8], 'stone');
    B.box('mirageTeal', [bx1 - 24, 88, bz0], [bx1, 114, bz0 + 8], { uv: 96, color: 0.94 });
    // 阳台顶棚前檐
    B.box('mirageTerracotta', [bx0 - 6, 218, bz0 - 6], [bx1, 232, bz1], { uv: 192, bottom: true, color: 0.85 });
  }

  // ---------------- 标志性门窗架构 ----------------
  const lintel = (x0, z0, x1, z1, y, mat = 'miragePlasterCream') => {
    const mn = [x0 * C, y, z0 * C], mx = [(x1 + 1) * C, 310, (z1 + 1) * C];
    world.add(mn, mx, 'stone');
    B.box(mat, mn, mx, { bottom: true, uv: 256 });
    B.box('beam', [mn[0] - 2, y - 8, mn[2] - 2], [mx[0] + 2, y, mx[2] + 2], { uv: 64, bottom: true, color: 0.8 });
  };
  // VIP 窗口框（z=30..33 留 192u 宽无遮挡狙击视野，低窗台 10u）
  lintel(28, 29, 28, 34, 152, 'miragePlasterWarm');
  B.box('mirageStone', [28 * C + 54, 48, 29 * C], [29 * C, 152, 30 * C], { uv: 128, color: 0.92 });
  B.box('mirageStone', [28 * C + 54, 48, 33 * C], [29 * C, 152, 34 * C], { uv: 128, color: 0.92 });
  B.box('trim', [28 * C + 48, 48, 30 * C], [29 * C + 2, 56, 33 * C], { uv: 128, color: 0.94 });
  world.add([28 * C + 54, 48, 29 * C], [29 * C, 152, 30 * C], 'stone');
  world.add([28 * C + 54, 48, 33 * C], [29 * C, 152, 34 * C], 'stone');
  // VIP 窗外跳台石沿（经典 Window → Short 技巧跳落点）
  world.add([29 * C, 22, 26.8 * C], [30 * C + 4, 28, 29.0 * C], 'stone');
  B.box('trim', [29 * C, 22, 26.8 * C], [30 * C + 4, 28, 29.0 * C], { uv: 96, bottom: true, color: 0.92 });

  // 通风口金属风管框 (x=26..27, z=28)
  B.box('metal', [26 * C, 120, 28 * C], [28 * C, 128, 29 * C], { uv: 64, bottom: true, color: 0.65 });
  B.box('metal', [26 * C, 48, 28 * C], [26 * C + 5, 126, 29 * C], { uv: 64, color: 0.58 });
  B.box('metal', [28 * C - 5, 48, 28 * C], [28 * C, 126, 29 * C], { uv: 64, color: 0.58 });

  // B 二楼大窗框与摩洛哥青绿木百叶窗 (x=16..20, z=10)
  B.box('mirageTeal', [16 * C - 6, 48, 10 * C + 46], [16 * C + 4, 158, 11 * C], { uv: 64, color: 0.92 });
  B.box('mirageTeal', [21 * C - 4, 48, 10 * C + 46], [21 * C + 6, 158, 11 * C], { uv: 64, color: 0.92 });
  B.box('trim', [16 * C, 48, 10 * C + 50], [21 * C, 56, 11 * C + 4], { uv: 128, color: 0.95 });

  // 超市窗框 (x=13..15, z=23) + 超市侧门框 (x=20, z=25..26)
  lintel(13, 23, 15, 23, 128, 'miragePlasterWarm');
  B.box('mirageTeal', [13 * C, 28, 23 * C + 8], [13 * C + 5, 128, 24 * C - 8], { uv: 64, color: 0.95 });
  B.box('mirageTeal', [16 * C - 5, 28, 23 * C + 8], [16 * C, 128, 24 * C - 8], { uv: 64, color: 0.95 });
  B.box('trim', [13 * C, 24, 23 * C - 3], [16 * C, 30, 24 * C + 3], { uv: 96, color: 0.94 });
  lintel(20, 25, 20, 26, 148, 'miragePlasterWarm');
  B.box('mirageTeal', [20 * C + 12, 0, 25 * C], [20 * C + 20, 148, 25 * C + 8], { uv: 64, color: 0.9 });
  B.box('mirageTeal', [20 * C + 12, 0, 27 * C - 8], [20 * C + 20, 148, 27 * C], { uv: 64, color: 0.9 });

  // B 小 → B 包点 摩洛哥双石柱拱廊
  B.box('miragePlasterCream', [22 * C + 18, 134, 14 * C], [23 * C + 12, 168, 22 * C], { uv: 192, bottom: true, color: 0.94 });
  for (const az of [14 * C + 8, 18 * C, 22 * C - 8]) {
    B.box('mirageStone', [22 * C + 20, 0, az - 10], [23 * C + 10, 134, az + 10], { uv: 128, ao: 0, color: 0.95 });
    world.add([22 * C + 20, 0, az - 10], [23 * C + 10, 134, az + 10], 'stone');
  }

  // ---------------- 室内顶棚（木梁 + 暖色吊灯）----------------
  const covered = (x, z) => map.isFloor(x, z) && map.ceil[map.idx(x, z)] > 0;
  for (const rc of greedy(mw, mh, covered)) {
    const y = map.ceil[map.idx(rc.x0, rc.z0)];
    const mn = [rc.x0 * C, y, rc.z0 * C], mx = [(rc.x1 + 1) * C, 310, (rc.z1 + 1) * C];
    world.add(mn, mx, 'stone');
    B.box('wood', mn, mx, { uv: 128, bottom: true, color: 0.50 });
    const alongX = (rc.x1 - rc.x0) >= (rc.z1 - rc.z0);
    const len = alongX ? (rc.x1 - rc.x0 + 1) * C : (rc.z1 - rc.z0 + 1) * C;
    for (let p = 64; p < len; p += 128) {
      if (alongX) B.box('beam', [mn[0] + p - 6, y - 10, mn[2]], [mn[0] + p + 6, y, mx[2]], { uv: 64, bottom: true, color: 0.58 });
      else B.box('beam', [mn[0], y - 10, mn[2] + p - 6], [mx[0], y, mn[2] + p + 6], { uv: 64, bottom: true, color: 0.58 });
      const cx = alongX ? mn[0] + p : (mn[0] + mx[0]) * 0.5, cz = alongX ? (mn[2] + mx[2]) * 0.5 : mn[2] + p;
      B.box('dark', [cx - 0.6, y - 20, cz - 0.6], [cx + 0.6, y - 10, cz + 0.6]);
      B.box('lamp', [cx - 3.5, y - 25, cz - 3.5], [cx + 3.5, y - 20, cz + 3.5], { bottom: true });
    }
  }

  // ---------------- 战术木箱 ----------------
  for (const c of map.crates) {
    const fy = map.floorH[map.idx(c.x0, c.z0)];
    const ins = c.h <= 34 ? 2 : 5;
    const mn = [c.x0 * C + ins, fy, c.z0 * C + ins], mx = [(c.x1 + 1) * C - ins, fy + c.h, (c.z1 + 1) * C - ins];
    const isTerra = c.mat === 'mirageTerracotta';
    world.add(mn, mx, isTerra ? 'stone' : 'wood', { pen: !isTerra });
    if (isTerra) {
      B.box('mirageTerracotta', mn, mx, { uv: 128, ao: fy, color: 0.94 });
      B.box('trim', [mn[0] - 1, mx[1] - 4, mn[2] - 1], [mx[0] + 1, mx[1] + 0.5, mx[2] + 1], { uv: 96, color: 0.95 });
      continue;
    }
    if (c.h <= 34) {
      map.addDetailedCrate(B, mn, mx, fy, 0.96);
      continue;
    }
    for (let z = c.z0; z <= c.z1; z++) for (let x = c.x0; x <= c.x1; x++) {
      const layers = Math.max(1, Math.round(c.h / 60));
      const lh = c.h / layers;
      for (let k = 0; k < layers; k++) {
        const sh = k > 0 ? 3 + hash(x, z, k) * 3 : 0;
        const a = [x * C + ins + sh, fy + k * lh, z * C + ins + sh];
        const b = [(x + 1) * C - ins - sh, fy + (k + 1) * lh, (z + 1) * C - ins - sh];
        map.addDetailedCrate(B, a, b, k === 0 ? fy : null, 0.92 + hash(x, z, k) * 0.12);
      }
    }
  }

  // ---------------- Mirage 标志性定制道具 + 复用通用道具 ----------------
  const M4 = () => new THREE.Matrix4();
  for (const p of map.props) {
    const cx = (p.x + 0.5) * C, cz = (p.z + 0.5) * C, fy = map.floorH[map.idx(p.x, p.z)];
    if (p.type === 'van') {
      // B 包点经典白车（前引擎盖 h=30 朝南可踩，后货箱顶 h=52 直通 B 二楼阳台 y=48！）
      const x0 = p.x * C + 8, x1 = (p.x + 2) * C - 8;
      const z0 = p.z * C + 6, z1 = (p.z + 3) * C - 10;
      const zSplit = z0 + (z1 - z0) * 0.68;
      // 货厢（后部，贴近 B 二楼阳台）
      world.add([x0, fy, z0], [x1, fy + 52, zSplit], 'metal');
      B.box('mirageVan', [x0, fy + 10, z0], [x1, fy + 52, zSplit], { uv: 160, ao: fy + 10, color: 0.96 });
      B.box('metal', [x0 - 1, fy + 48, z0 - 1], [x1 + 1, fy + 53, zSplit + 1], { uv: 64, color: 0.72 });
      // 驾驶室与前引擎盖（前部可踩踏上车顶）
      world.add([x0 + 2, fy, zSplit], [x1 - 2, fy + 30, z1], 'metal');
      B.box('mirageVan', [x0 + 2, fy + 10, zSplit], [x1 - 2, fy + 30, z1], { uv: 128, color: 0.94 });
      B.box('dark', [x0 + 6, fy + 28, zSplit - 2], [x1 - 6, fy + 48, zSplit + 10], { uv: 64 });
      B.box('metal', [x0, fy + 8, z1 - 2], [x1, fy + 15, z1 + 3], { uv: 64, color: 0.55 });
      for (const lx of [x0 + 14, x1 - 14]) {
        B.box('trim', [lx - 7, fy + 18, z1 - 0.5], [lx + 7, fy + 25, z1 + 1.5], { uv: 32, color: 0.96 });
      }
      for (const [wx, wz] of [[x0 + 2, z0 + 24], [x1 - 2, z0 + 24], [x0 + 2, z1 - 20], [x1 - 2, z1 - 20]]) {
        B.geo('dark', new THREE.CylinderGeometry(11, 11, 8, 12).rotateZ(Math.PI / 2), M4().makeTranslation(wx, fy + 11, wz), 0.58);
      }
    } else if (p.type === 'ticketBooth') {
      const x0 = p.x * C + 4, x1 = (p.x + 2) * C - 4, z0 = p.z * C + 4, z1 = (p.z + 2) * C - 4;
      world.add([x0, fy, z0], [x1, fy + 92, z1], 'stone');
      B.box('miragePlasterCream', [x0, fy, z0], [x1, fy + 92, z1], { uv: 192, ao: fy, color: 0.96 });
      B.box('mirageTeal', [x0 - 2, fy + 42, z0 + 12], [x1 + 2, fy + 76, z1 - 12], { uv: 96, color: 0.95 });
      B.box('dark', [x1 - 2, fy + 48, z0 + 20], [x1 + 2.5, fy + 72, z1 - 20], { uv: 64 });
      B.box('trim', [x0 - 6, fy + 90, z0 - 6], [x1 + 6, fy + 97, z1 + 6], { uv: 128, bottom: true, color: 0.92 });
      // 售票亭北侧垫脚木箱（经典 CT 跳上售票亭防守 A 包点）
      const bx0 = p.x * C + 6, bz0 = (p.z - 1) * C + 8, bx1 = (p.x + 1) * C - 6, bz1 = p.z * C - 6;
      world.add([bx0, fy, bz0], [bx1, fy + 44, bz1], 'wood', { pen: true });
      map.addDetailedCrate(B, [bx0, fy, bz0], [bx1, fy + 44, bz1], fy, 0.95);
    } else if (p.type === 'bench') {
      const x0 = p.x * C + 6, x1 = (p.x + 1) * C - 14, z0 = (p.z - 1) * C + 12, z1 = (p.z + 2) * C - 12;
      world.add([x0, fy, z0], [x1, fy + 26, z1], 'wood', { pen: true });
      B.box('wood', [x0, fy + 18, z0], [x1, fy + 26, z1], { uv: 96, color: 0.96 });
      B.box('wood', [x0, fy + 26, z0], [x0 + 6, fy + 44, z1], { uv: 96, color: 0.88 });
      for (const lz of [z0 + 14, (z0 + z1) * 0.5, z1 - 14]) B.box('metal', [x0 + 6, fy, lz - 3], [x1 - 6, fy + 18, lz + 3], { uv: 48, color: 0.52 });
    } else if (p.type === 'bPillar') {
      const x0 = p.x * C + 8, x1 = (p.x + 1) * C - 8, z0 = p.z * C + 8, z1 = (p.z + 1) * C - 8;
      world.add([x0, fy, z0], [x1, fy + 210, z1], 'stone');
      B.box('mirageStone', [x0, fy, z0], [x1, fy + 210, z1], { uv: 192, ao: fy, color: 0.95 });
      B.box('mirageTerracotta', [x0 - 4, fy, z0 - 4], [x1 + 4, fy + 18, z1 + 4], { uv: 96, color: 0.92 });
      B.box('mirageTerracotta', [x0 - 5, fy + 196, z0 - 5], [x1 + 5, fy + 214, z1 + 5], { uv: 96, bottom: true, color: 0.94 });
    } else if (p.type === 'mirageChair') {
      world.add([cx - 16, fy, cz - 16], [cx + 16, fy + 38, cz + 16], 'wood', { pen: true });
      B.box('wood', [cx - 14, fy + 16, cz - 14], [cx + 14, fy + 22, cz + 14], { uv: 64, color: 0.94 });
      B.box('wood', [cx - 14, fy + 22, cz + 8], [cx + 14, fy + 40, cz + 14], { uv: 64, color: 0.90 });
      for (const [ox, oz] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
        B.box('wood', [cx + ox - 2, fy, cz + oz - 2], [cx + ox + 2, fy + 16, cz + oz + 2], { uv: 32, color: 0.85 });
      }
    } else if (p.type === 'tvSet') {
      world.add([cx - 28, fy, cz - 16], [cx + 28, fy + 42, cz + 16], 'wood');
      B.box('wood', [cx - 26, fy, cz - 14], [cx + 26, fy + 26, cz + 14], { uv: 96, color: 0.88 });
      B.box('dark', [cx - 18, fy + 26, cz - 10], [cx + 18, fy + 48, cz + 10], { uv: 64 });
      B.box('metal', [cx - 14, fy + 30, cz + 9.5], [cx + 14, fy + 44, cz + 11.2], { uv: 32, color: 0.42 });
    } else if (p.type === 'palaceCols') {
      for (const pxCell of [47, 51, 55, 59]) {
        const colX = (pxCell + 0.5) * C;
        B.box('mirageStone', [colX - 8, 88, 60 * C], [colX + 8, 228, 60 * C + 14], { uv: 128, color: 0.92 });
        B.box('mirageTerracotta', [colX - 10, 88, 60 * C], [colX + 10, 102, 60 * C + 16], { uv: 64, color: 0.92 });
      }
    } else {
      map.buildProp(B, world, p, r);
    }
  }

  // ---------------- 空中电线 ----------------
  map.addWires(map.group, r);

  // ---------------- 贴花（包点红漆 + 摩洛哥壁画海报 + 地面风化）----------------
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
  // A 包点墙面 + 地面红 A
  addDecal(tA, 34 * C, 0.38, 53.5 * C, -Math.PI / 2, 0, 0, 128, 128);
  addDecal(tA, 29.5 * C, 122, 60 * C - 0.6, 0, Math.PI, 0, 124, 124);
  // B 包点墙面 + 地面红 B
  addDecal(tB, 14.5 * C, 0.38, 18.5 * C, -Math.PI / 2, 0, 0, 128, 128);
  addDecal(tB, 7 * C + 0.6, 122, 13.5 * C, 0, Math.PI / 2, 0, 124, 124);

  const posters = [0, 1, 2, 3].map(k => posterDecal(k + 7));
  for (let k = 0; k < 12 && exposedEdges.length; k++) {
    const e = exposedEdges[Math.floor(r() * exposedEdges.length)];
    const px = (e.ax + e.bx) / 2 + e.dx * 0.6, pz = (e.az + e.bz) / 2 + e.dz * 0.6;
    addDecal(posters[k % 4], px, e.g + 74 + r() * 26, pz, 0, Math.atan2(e.dx, e.dz), 0, 28, 42);
  }
  const grime = [grimeDecal(21), grimeDecal(22, [82, 62, 46]), grimeDecal(23, [120, 98, 74])];
  for (let k = 0; k < 56; k++) {
    const x = Math.floor(r() * mw), z = Math.floor(r() * mh);
    const i = map.idx(x, z);
    if (!map.isFloor(x, z) || map.rampId[i] >= 0 || map.bridge[i]) continue;
    const s = 120 + r() * 190;
    addDecal(grime[k % 3], (x + 0.5) * C, map.floorH[i] + 0.3, (z + 0.5) * C, -Math.PI / 2, 0, r() * 6.28, s, s);
  }
  for (const [tex, d] of decalBatches) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(d.U, 2));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 }));
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.userData.disposeMat = true;
    map.group.add(m);
  }
}

function mirageDecorEdge(B, exposedEdges, x, z, dx, dz, ax, az, bx, bz, g, top, flat, hash) {
  exposedEdges.push({ ax, az, bx, bz, dx, dz, g, top });
  const h1 = hash(x, z, dx * 3 + dz * 7 + 31);
  const along = dx ? [0, 0, 1] : [1, 0, 0];
  const cx = (ax + bx) / 2, cz = (az + bz) / 2;
  const free = top - g;
  const P = (u, y, d) => [cx + along[0] * u + dx * d, y, cz + along[2] * u + dz * d];
  const bx3 = (k, u0, u1, y0, y1, d0, d1, o) => {
    const a = P(u0, y0, d0), b = P(u1, y1, d1);
    B.box(k, [Math.min(a[0], b[0]), y0, Math.min(a[2], b[2])], [Math.max(a[0], b[0]), y1, Math.max(a[2], b[2])], o);
  };
  if (h1 < 0.16 && free > 200) {
    // 摩洛哥青绿木百叶窗
    const wy = g + 148 + hash(x, z, 5) * 34, ww = 28, wh = 44;
    bx3('dark', -ww / 2, ww / 2, wy - wh / 2, wy + wh / 2, 0, 0.6);
    bx3('trim', -ww / 2 - 4, ww / 2 + 4, wy - wh / 2 - 5, wy - wh / 2, 0, 5, { uv: 64, bottom: true, color: 0.92 });
    bx3('mirageTeal', -ww / 2 - 14, -ww / 2 - 2, wy - wh / 2, wy + wh / 2, 1, 2.8, { uv: 64 });
    bx3('mirageTeal', ww / 2 + 2, ww / 2 + 14, wy - wh / 2, wy + wh / 2, 1, 2.8, { uv: 64 });
    if (hash(x, z, 8) < 0.38) {
      const m = new THREE.Matrix4();
      const geo = new THREE.PlaneGeometry(ww + 20, 30);
      m.makeRotationY(Math.atan2(dx, dz));
      m.multiply(new THREE.Matrix4().makeRotationX(-0.85));
      m.setPosition(cx + dx * 12, wy + wh / 2 + 16, cz + dz * 12);
      B.geo(hash(x, z, 9) < 0.5 ? 'cloth' : 'cloth2', geo, m, 0.92);
    }
  } else if (h1 < 0.25 && free > 170) {
    // 墙面垂挂摩洛哥红/青色织毯
    bx3(hash(x, z, 11) < 0.55 ? 'mirageCarpet' : 'mirageTeal', -16, 16, g + 118, g + 178, 0.5, 2.0, { uv: 96, color: 0.92 });
  } else if (h1 < 0.33 && free > 175) {
    for (let u = -22; u <= 22; u += 22) bx3('beam', u - 3.5, u + 3.5, top - 36, top - 28, 0, 12, { uv: 32, bottom: true, color: 0.85 });
  } else if (h1 < 0.40 && flat && free > 170) {
    // 摩洛哥青绿木门
    bx3('mirageTeal', -19, 19, g, g + 102, 0, 1.5, { uv: 96, ao: g });
    bx3('trim', -24, 24, g + 102, g + 112, 0, 4, { uv: 64, bottom: true });
  } else if (h1 < 0.47 && free > 165) {
    // 空调外机
    const ay = g + 128 + hash(x, z, 13) * 30;
    bx3('metal', -15, 15, ay, ay + 22, 0, 13, { uv: 64, bottom: true, color: 0.88 });
    bx3('dark', -10, 4, ay + 3, ay + 19, 12.5, 13.8, { uv: 32 });
  } else if (h1 < 0.54 && flat && free > 180) {
    bx3('mirageTerracotta', -28, -21, g, top - 16, 0, 5.5, { uv: 192, ao: g, color: 0.88 });
  }
}

// ======================================================================
//  高清 Mirage 雷达底图（双层 B 小/下水道 + A 二楼阳台/二楼下 清晰标识）
// ======================================================================
export function renderMirageRadar(map, px = 8) {
  const mw = map.W, mh = map.H;
  const c = document.createElement('canvas'); c.width = mw * px; c.height = mh * px;
  const ctx = c.getContext('2d');
  for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
    const i = map.idx(x, z);
    if (map.type[i] !== FLOOR) continue;
    const h = map.floorH[i];
    const l = Math.max(80, Math.min(212, 146 + h * 0.62));
    ctx.fillStyle = map.ceil[i] > 0
      ? `rgb(${l * 0.62 | 0},${l * 0.56 | 0},${l * 0.50 | 0})`
      : `rgb(${l | 0},${l * 0.94 | 0},${l * 0.84 | 0})`;
    ctx.fillRect(x * px, z * px, px + 0.5, px + 0.5);
    if (map.blocked[i]) {
      ctx.fillStyle = 'rgba(58,44,32,0.85)';
      ctx.fillRect(x * px + 0.5, z * px + 0.5, px - 1, px - 1);
    }
  }
  // 下水道虚线通道提示（穿过 B 小正下方）
  ctx.save();
  ctx.strokeStyle = 'rgba(110, 175, 220, 0.85)';
  ctx.lineWidth = Math.max(1.2, px / 4.2);
  ctx.setLineDash([px * 0.7, px * 0.5]);
  ctx.strokeRect(34.2 * px, 19.5 * px, 2.6 * px, 6.5 * px);
  ctx.restore();

  // 上层 B 小过街半透明覆盖
  ctx.fillStyle = 'rgba(225, 210, 185, 0.76)';
  ctx.fillRect(34 * px, 22 * px, 3 * px, 3 * px);
  ctx.strokeStyle = 'rgba(255, 232, 175, 0.92)';
  ctx.lineWidth = Math.max(1.1, px / 4.5);
  ctx.beginPath();
  ctx.moveTo(34 * px, 22 * px); ctx.lineTo(37 * px, 22 * px);
  ctx.moveTo(34 * px, 25 * px); ctx.lineTo(37 * px, 25 * px);
  ctx.stroke();

  // A 二楼阳台半透明覆盖（二楼下正上方）
  ctx.fillStyle = 'rgba(218, 155, 118, 0.68)';
  ctx.fillRect(39 * px, 57 * px, 4 * px, 3 * px);
  ctx.strokeStyle = 'rgba(255, 218, 180, 0.9)';
  ctx.strokeRect(39 * px, 57 * px, 4 * px, 3 * px);

  // 高低落差线与外墙轮廓
  ctx.strokeStyle = 'rgba(42,30,20,0.62)'; ctx.lineWidth = Math.max(1, px / 6);
  ctx.beginPath();
  for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
    const i = map.idx(x, z);
    if (map.type[i] !== FLOOR) continue;
    if (map.isFloor(x + 1, z) && Math.abs(map.floorH[i] - map.floorH[map.idx(x + 1, z)]) > 20) {
      ctx.moveTo((x + 1) * px, z * px); ctx.lineTo((x + 1) * px, (z + 1) * px);
    }
    if (map.isFloor(x, z + 1) && Math.abs(map.floorH[i] - map.floorH[map.idx(x, z + 1)]) > 20) {
      ctx.moveTo(x * px, (z + 1) * px); ctx.lineTo((x + 1) * px, (z + 1) * px);
    }
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.72)'; ctx.lineWidth = Math.max(1.1, px / 4.8);
  ctx.beginPath();
  for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
    if (map.type[map.idx(x, z)] !== FLOOR) continue;
    if (map.isSolid(x + 1, z)) { ctx.moveTo((x + 1) * px, z * px); ctx.lineTo((x + 1) * px, (z + 1) * px); }
    if (map.isSolid(x - 1, z)) { ctx.moveTo(x * px, z * px); ctx.lineTo(x * px, (z + 1) * px); }
    if (map.isSolid(x, z + 1)) { ctx.moveTo(x * px, (z + 1) * px); ctx.lineTo((x + 1) * px, (z + 1) * px); }
    if (map.isSolid(x, z - 1)) { ctx.moveTo(x * px, z * px); ctx.lineTo((x + 1) * px, z * px); }
  }
  ctx.stroke();

  // 包点红框与大字标
  ctx.strokeStyle = 'rgba(235,75,65,0.72)'; ctx.lineWidth = Math.max(1, px / 5);
  ctx.strokeRect(27 * px, 48 * px, 13 * px, 9 * px);
  ctx.strokeRect(10 * px, 12 * px, 9 * px, 9 * px);
  ctx.font = `800 ${Math.round(px * 4.0)}px "Helvetica Neue", Arial`;
  ctx.fillStyle = 'rgba(235,68,56,0.95)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('A', 33.5 * px, 52.5 * px);
  ctx.fillText('B', 14.5 * px, 16.5 * px);
  if (px >= 10) {
    ctx.font = `700 ${Math.round(px * 1.15)}px "PingFang SC", "Helvetica Neue", Arial`;
    const lbls = [
      ['A二楼', 52, 61.5], ['A坡', 51, 49], ['跳台', 35.5, 45.2], ['丛林', 28, 41],
      ['连接', 33.8, 39], ['三明治', 39.2, 45.5], ['售票亭', 22.8, 52.5], ['警家', 16.5, 49],
      ['VIP窗', 26, 31.5], ['梯子', 27.2, 26.8], ['中路', 38.5, 31.5], ['匪口', 49, 31],
      ['下水道', 35.5, 16.5], ['B小', 30.5, 23.2], ['B二楼', 28, 7.8], ['白车', 11, 12.2],
      ['超市', 14.5, 29], ['电视房', 51.5, 20.2], ['匪家', 63, 34],
    ];
    for (const [t, lx, lz] of lbls) {
      ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillText(t, lx * px + 1, lz * px + 1);
      ctx.fillStyle = 'rgba(255,244,214,0.92)'; ctx.fillText(t, lx * px, lz * px);
    }
  }
  return c;
}
