// ======================================================================
//  地图「沙城 Sandline」v4 —— 深度还原 CS2 Dust2 / CF 沙漠灰经典三路立体结构
//  核心地标：
//    · A 门大房（室内顶棚）+ A 门双扇木门 + 门外蓝箱 + 90° 拐角进 A 大道
//    · A 大道南端完整下沉式「A 大坑」(y=-52) + 宽斜坡 + 大坑侧平台（对狙 A 平台）
//    · A 大道烧车位 + 十字路口 + 沿东墙抬升的「A 包斜坡」直通 A 包点高台 (y=+64)
//    · 中路「Xbox 木箱」（可跳上 A 小）+ A 小栈道 + A 小楼梯 + 3D「A 小高架桥」
//    · 「警家 (CT 出生点)」(y=-48) 位于 A 小高架桥正下方及 A 小/A 包悬崖正下方，经警家斜坡上 A 大
//    · 「暗道」(Suicide) 下沉窄巷直通中路（保留匪家高台直瞄中门缝）+「后花园」连接 T 家、中路与 B2
//    · 中门双扇门缝 + B 门 + B 狗洞窗口 +「B通」+「B2」（二层大厅 y=+20）+「B1」（一层下通道 y=-24 直通中路）
// ======================================================================
import * as THREE from 'three';
import { getMaterials, siteDecal, grimeDecal, posterDecal } from './textures.js';
import { decodeValveData, ValveNav, buildValveMapGeometry, renderValveRadar } from './map_valve.js';
import * as dust2Mod from './map_dust2.js';
import * as mirageMod from './map_mirage.js';
import * as nukeMod from './map_nuke.js';
import * as ancientMod from './map_ancient.js';
import * as infernoMod from './map_inferno.js';

export const C = 64;
export const W = 72, H = 72;
export const MAPS = {
  sandline: { id: 'sandline', name: '沙城 (Dust2)', short: '沙城', icon: '🏜', mode: 'defusal', W: 72, H: 72, desc: '经典三路立体爆破图 · A门/大坑/A小桥/暗道/后花园/B2/B1' },
  mirage:   { id: 'mirage',   name: '荒漠迷城 (Mirage)', short: '迷城', icon: '🕌', mode: 'defusal', W: 72, H: 72, desc: 'CS2 经典竞技神图 · A二楼/跳台/VIP窗口/B小过街/下水道/超市/B二楼' },
  nuke:     { id: 'nuke',     name: '核子危机 (Nuke)', short: '核子', icon: '☢️', mode: 'defusal', W: 72, H: 72, desc: 'CS2 双层立体核电站 · A包正压B包/外场大仓/铁门/黄房/三楼/管道/秘密地道' },
  ancient:  { id: 'ancient',  name: '远古遗迹 (Ancient)', short: '遗迹', icon: '🏛', mode: 'defusal', W: 72, H: 72, desc: 'CS2 玛雅神庙丛林图 · 水池/甜甜圈/红屋中路/黑屋/神庙/B坡长廊' },
  inferno:  { id: 'inferno',  name: '炼狱小镇 (Inferno)', short: '小镇', icon: '🔥', mode: 'defusal', W: 72, H: 72, desc: 'CS2 经典意式小镇 · 香蕉道/喷泉B包/中路二道/锅炉房/A二楼阳台/大坑/拱门' },
  redline:  { id: 'redline',  name: '红线 (aim_redline)', short: '红线', icon: '🔴', mode: 'aim', W: 40, H: 40, desc: 'CS2 经典 1v1 对枪地图 · 对称爆头掩体/红线中轴/双侧通道' },
};

function normalizeMapModule(id, mod) {
  if (!mod) return null;
  const cap = id[0].toUpperCase() + id.slice(1);
  const up = id.toUpperCase();
  if (mod.valve === true && ((mod.cs2mB64 && mod.cs2nB64) || typeof mod.getValveData === 'function')) {
    return {
      valve: true,
      cs2mB64: mod.cs2mB64 || null,
      cs2nB64: mod.cs2nB64 || null,
      getValveData: typeof mod.getValveData === 'function' ? mod.getValveData : null,
      calloutDisplay: mod.calloutDisplay || null,
      resolveMaterial: typeof mod.resolveMaterial === 'function' ? mod.resolveMaterial : null,
      resolvePhysicsMat: typeof mod.resolvePhysicsMat === 'function' ? mod.resolvePhysicsMat : null,
      decorateHeroProps: typeof mod.decorateHeroProps === 'function' ? mod.decorateHeroProps : null,
      radarTheme: mod.radarTheme || null,
      lightingHint: mod.lightingHint || null,
      skyPreset: mod.skyPreset || mod.lightingHint?.skyPreset || null,
      doors: Array.isArray(mod.doors) ? mod.doors : null,
      aoRange: Array.isArray(mod.aoRange) ? mod.aoRange : (Array.isArray(mod.lightingHint?.aoRange) ? mod.lightingHint.aoRange : null),
      renderRadar: typeof mod.renderRadar === 'function' ? mod.renderRadar : null,
      botSpots: mod.botSpots || mod[up + '_BOT_SPOTS'] || (id === 'sandline' ? mod.DUST2_BOT_SPOTS : null) || null,
      siteAreas: mod.siteAreas || null,
      midAreas: Array.isArray(mod.midAreas) ? mod.midAreas : null,
      classifyRoute: typeof mod.classifyRoute === 'function' ? mod.classifyRoute : null,
      classifyLane: typeof mod.classifyLane === 'function' ? mod.classifyLane : null,
      isSpawnCell: typeof mod.isSpawnCell === 'function' ? mod.isSpawnCell : null,
      spawns: mod.spawns || null,
      seed: Number.isFinite(mod.seed) ? mod.seed : (20261225 + id.charCodeAt(0) * 131),
    };
  }
  const define = mod.define || mod['define' + cap] || null;
  const build = mod.build || mod['build' + cap] || null;
  const renderRadar = mod.renderRadar || mod['render' + cap + 'Radar'] || null;
  if (!define || !build) return null;
  return {
    valve: false,
    define,
    build,
    renderRadar,
    botSpots: mod.botSpots || mod[up + '_BOT_SPOTS'] || null,
    classifyRoute: typeof mod.classifyRoute === 'function' ? mod.classifyRoute : null,
    classifyLane: typeof mod.classifyLane === 'function' ? mod.classifyLane : null,
    isSpawnCell: typeof mod.isSpawnCell === 'function' ? mod.isSpawnCell : null,
    midAreas: Array.isArray(mod.midAreas) ? mod.midAreas : null,
    seed: Number.isFinite(mod.seed) ? mod.seed : (20261225 + id.charCodeAt(0) * 131),
  };
}

const MAP_MODULES = {
  sandline: normalizeMapModule('sandline', dust2Mod),
  mirage: normalizeMapModule('mirage', mirageMod),
  nuke: normalizeMapModule('nuke', nukeMod),
  ancient: normalizeMapModule('ancient', ancientMod),
  inferno: normalizeMapModule('inferno', infernoMod),
};

export function registerMapModule(id, mod) {
  const norm = normalizeMapModule(id, mod);
  if (norm) MAP_MODULES[id] = norm;
  return norm;
}

const NO_CAST_SHADOW = new Set([
  'dark', 'lamp', 'sand', 'floorDark', 'arenaFloor', 'redPaint',
  'dust2Sand', 'dust2Road',
  'mirageTile', 'mirageCarpet',
  'nukeFloor', 'nukeFloorLight', 'nukeFloorBlue', 'nukeAsphalt', 'nukeGlass',
  'ancientDirt', 'ancientWater',
  'infernoCobble',
]);
const SOLID = 0, FLOOR = 1;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function hash(x, z, k = 0) { let h = (x * 374761393 + z * 668265263 + k * 1442695041) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ----------------------------------------------------------------------
//  几何批处理：按材质合并，带世界坐标 UV + 顶点色（烘焙 AO）
// ----------------------------------------------------------------------
class Batch {
  constructor() { this.g = new Map(); }
  arr(k) { let a = this.g.get(k); if (!a) { a = { P: [], N: [], U: [], Cc: [] }; this.g.set(k, a); } return a; }
  quad(k, a, b, c, d, n, uv, col) {
    const A = this.arr(k);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    let idx = [0, 1, 2, 0, 2, 3];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) idx = [0, 2, 1, 0, 3, 2];
    const v = [a, b, c, d];
    for (const i of idx) {
      A.P.push(v[i][0], v[i][1], v[i][2]); A.N.push(n[0], n[1], n[2]);
      A.U.push(uv[i][0], uv[i][1]);
      const cc = col[i]; if (Array.isArray(cc)) A.Cc.push(cc[0], cc[1], cc[2]); else A.Cc.push(cc, cc, cc);
    }
  }
  static uvOf(p, n, s) {
    if (Math.abs(n[0]) > 0.5) return [(n[0] > 0 ? -p[2] : p[2]) / s, p[1] / s];
    if (Math.abs(n[2]) > 0.5) return [(n[2] > 0 ? p[0] : -p[0]) / s, p[1] / s];
    return [p[0] / s, -p[2] / s];
  }
  wquad(k, a, b, c, d, n, s, col) { this.quad(k, a, b, c, d, n, [a, b, c, d].map(p => Batch.uvOf(p, n, s)), col); }
  box(k, mn, mx, o = {}) {
    const s = o.uv || 256, base = o.ao ?? null;
    const col = p => {
      let c = o.color ?? 1;
      if (base !== null) c *= 0.5 + 0.5 * smoothstep(0, 40, p[1] - base);
      return c;
    };
    const [x0, y0, z0] = mn, [x1, y1, z1] = mx;
    const F = (a, b, c, d, n, fu) => {
      const pts = [a, b, c, d];
      const uv = o.fit ? fu : pts.map(p => Batch.uvOf(p, n, s));
      this.quad(k, a, b, c, d, n, uv, pts.map(col));
    };
    const f4 = [[0, 0], [1, 0], [1, 1], [0, 1]];
    F([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], f4);
    F([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], f4);
    F([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], f4);
    F([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], f4);
    if (!o.noTop) F([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], f4);
    if (o.bottom) F([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], f4);
  }
  // 任意角度旋转的长方体（用于斜开木门、斜置蓝箱细节等）
  rotBox(k, cx, y0, cz, w, h, d, yaw, o = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Matrix4().makeRotationY(yaw);
    m.setPosition(cx, y0 + h / 2, cz);
    const base = o.ao ?? null;
    const colFn = base !== null ? (y => (o.color ?? 1) * (0.52 + 0.48 * smoothstep(0, 42, y - base))) : (o.color ?? 1);
    this.geo(k, g, m, colFn, o.uv || 128);
    g.dispose();
  }
  geo(k, g, m, color = 1, uvScale = 0) {
    const A = this.arr(k);
    const gg = g.index ? g.toNonIndexed() : g.clone();
    gg.applyMatrix4(m);
    const p = gg.attributes.position, n = gg.attributes.normal, u = gg.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      A.P.push(p.getX(i), p.getY(i), p.getZ(i)); A.N.push(n.getX(i), n.getY(i), n.getZ(i));
      if (uvScale) { const pp = [p.getX(i), p.getY(i), p.getZ(i)], nn = [n.getX(i), n.getY(i), n.getZ(i)]; const uv = Batch.uvOf(pp, nn, uvScale); A.U.push(uv[0], uv[1]); }
      else A.U.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      const c = typeof color === 'function' ? color(p.getY(i)) : color;
      A.Cc.push(c, c, c);
    }
  }
  build(scene, M) {
    for (const [k, a] of this.g) {
      if (!a.P.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(a.P, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(a.N, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(a.U, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(a.Cc, 3));
      geo.computeBoundingSphere();
      const mat = M[k];
      if (mat && !mat.vertexColors && !mat.isLineBasicMaterial) { mat.vertexColors = true; mat.needsUpdate = true; }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !NO_CAST_SHADOW.has(k);
      mesh.receiveShadow = k !== 'nukeGlass';
      if (mat?.transparent) mesh.renderOrder = 2;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    }
  }
}

export class GameMap {
  constructor(mapId = 'sandline') {
    this.id = MAPS[mapId] ? mapId : 'sandline';
    this.meta = MAPS[this.id];
    this.mode = this.meta.mode;
    this.C = C;
    this.W = this.meta.W; this.H = this.meta.H;
    this.isValveMap = false;
    this.valveNav = null;
    this._valveData = null;
    this._world = null;
    this.lightingHint = null;
    this.skyPreset = null;
    this.doors = [];
    this.yCutoff = null;
    this.ramps = []; this.upperRamps = []; this.areas = []; this.crates = []; this.upperCrates = []; this.props = [];
    this.doorObstacles = [];
    this.navLinks = [];
    this.sites = {};
    this.siteAreas = { A: [], B: [] };
    this.midAreas = [];
    this.botSpots = null;
    this.classifyRoute = null;
    this.classifyLane = null;
    this.isSpawnCell = null;
    this.group = null;
    this._mod = MAP_MODULES[this.id] || null;
    this._isStub = false;

    // Route A：100% Valve 官方 CS2 .mesh + .nav 混合引擎模式
    if (this._mod?.valve) {
      this.isValveMap = true;
      const decoded = this._mod.getValveData
        ? this._mod.getValveData()
        : decodeValveData(this.id, this._mod.cs2mB64, this._mod.cs2nB64);
      this._valveData = decoded;
      const nav = new ValveNav(decoded.cs2n, this._mod.calloutDisplay);
      this.valveNav = nav;
      const meta = decoded.cs2n.meta || {};
      this.C = meta.C || 32;
      this.W = meta.W || Math.ceil(nav.worldW / this.C);
      this.H = meta.H || Math.ceil(nav.worldH / this.C);
      this.worldW = nav.worldW;
      this.worldH = nav.worldH;
      this.worldSize = Math.max(this.worldW, this.worldH);
      this.centerY = (nav.minY + nav.maxY) * 0.5;
      this.yCutoff = nav.yCutoff;
      this.lightingHint = this._mod.lightingHint || null;
      this.skyPreset = this._mod.skyPreset || null;
      this.botSpots = this._mod.botSpots;
      this.classifyRoute = this._mod.classifyRoute;
      this.classifyLane = this._mod.classifyLane;
      this.isSpawnCell = this._mod.isSpawnCell;
      if (this._mod.midAreas) this.midAreas = [...this._mod.midAreas];
      if (this._mod.siteAreas) {
        this.siteAreas = { A: [...(this._mod.siteAreas.A || [])], B: [...(this._mod.siteAreas.B || [])] };
      } else {
        const disp = (n) => (this._mod.calloutDisplay && this._mod.calloutDisplay[n]) || n;
        this.siteAreas = { A: [disp('BombsiteA')], B: [disp('BombsiteB')] };
      }
      const zones = meta.zones || {};
      const mkSp = (arr) => (arr || []).map(s => new THREE.Vector3(s[0], s[1], s[2]));
      this.spawns = this._mod.spawns
        ? { CT: mkSp(this._mod.spawns.CT), T: mkSp(this._mod.spawns.T) }
        : { CT: mkSp(zones.CTSpawn?.spawns_game), T: mkSp(zones.TSpawn?.spawns_game) };
      const mkSite = (z) => {
        if (!z) return { x0: 0, z0: 0, x1: 0, z1: 0, y: 0, cells: [0, 0, 0, 0] };
        const bb = z.cell_bbox || [0, 0, 0, 0];
        const mk = z.marker_game || [((bb[0] + bb[2]) * 0.5) * this.C, 0, ((bb[1] + bb[3]) * 0.5) * this.C];
        return {
          x0: bb[0] * this.C, z0: bb[1] * this.C, x1: (bb[2] + 1) * this.C, z1: (bb[3] + 1) * this.C,
          y: mk[1], yTol: 96, cells: bb, marker: new THREE.Vector3(mk[0], mk[1], mk[2]),
        };
      };
      this.sites = { A: mkSite(zones.BombsiteA), B: mkSite(zones.BombsiteB) };
      const mkBuy = (z) => {
        const bb = z?.cell_bbox || [0, 0, 0, 0];
        return { x0: bb[0] * this.C - 64, z0: bb[1] * this.C - 64, x1: (bb[2] + 1) * this.C + 64, z1: (bb[3] + 1) * this.C + 64 };
      };
      this.buyZones = { CT: mkBuy(zones.CTSpawn), T: mkBuy(zones.TSpawn) };
      // 标记真实多层重叠格子（如 Dust2 A小道上跨警家、Nuke A包上跨B包），保证 isUpperFloor / 桥面高程查询兼容
      const N = this.W * this.H;
      this.bridge = new Uint8Array(N);
      const minYCell = new Float32Array(N).fill(1e9);
      const maxYCell = new Float32Array(N).fill(-1e9);
      const invC = 1 / this.C;
      for (let a = 0; a < nav.nAreas; a++) {
        const y = nav.cy[a];
        const x0 = Math.max(0, Math.floor(nav.minX[a] * invC));
        const x1 = Math.min(this.W - 1, Math.floor(nav.maxX[a] * invC));
        const z0 = Math.max(0, Math.floor(nav.minZ[a] * invC));
        const z1 = Math.min(this.H - 1, Math.floor(nav.maxZ[a] * invC));
        for (let z = z0; z <= z1; z++) {
          const row = z * this.W;
          for (let x = x0; x <= x1; x++) {
            const i = row + x;
            if (y < minYCell[i]) minYCell[i] = y;
            if (y > maxYCell[i]) maxYCell[i] = y;
          }
        }
      }
      for (let i = 0; i < N; i++) {
        if (maxYCell[i] - minYCell[i] > 64) this.bridge[i] = 1;
      }
      return;
    }

    const N = this.W * this.H;
    this.worldW = this.W * C;
    this.worldH = this.H * C;
    this.worldSize = Math.max(this.worldW, this.worldH);
    this.centerY = 0;
    this.type = new Uint8Array(N);
    this.floorH = new Float32Array(N);
    this.rampId = new Int16Array(N).fill(-1);
    this.blocked = new Uint8Array(N);
    this.ceil = new Float32Array(N);
    // Layer 1（双层垂直结构：高架桥/二楼阳台/Nuke A包正压B包）
    this.bridge = new Uint8Array(N);
    this.bridgeH = 64;
    this.bridgeHGrid = new Float32Array(N).fill(-9999);
    this.upperFloorH = this.bridgeHGrid;
    this.upperBlocked = new Uint8Array(N);
    this.upperCeil = new Float32Array(N);
    this.upperRampId = new Int16Array(N).fill(-1);
    this.upperZone = new Array(N).fill('');
    this.bridgeAxis = new Uint8Array(N);
    this.bridgeDrop = new Uint8Array(N);
    this.bridgeAreaUpper = new Array(N).fill('');
    this.bridgeAreaLower = new Array(N).fill('');
    this.zone = new Array(N).fill('');
    if (this.id === 'redline') {
      this.defineRedline();
    } else if (this._mod) {
      this.botSpots = this._mod.botSpots;
      this.classifyRoute = this._mod.classifyRoute;
      this.classifyLane = this._mod.classifyLane;
      this.isSpawnCell = this._mod.isSpawnCell;
      if (this._mod.midAreas) this.midAreas = [...this._mod.midAreas];
      this._mod.define(this);
    } else {
      if (this.id !== 'sandline') this._isStub = true;
      this.defineSandline();
    }
    this._areaGrid = new Array(N).fill('');
    for (let z = 0; z < this.H; z++) for (let x = 0; x < this.W; x++) {
      for (let i = 0; i < this.areas.length; i++) {
        const a = this.areas[i];
        if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1) { this._areaGrid[z * this.W + x] = a.name; break; }
      }
    }
    this.buildNavGraph();
  }
  idx(x, z) { return z * this.W + x; }
  inside(x, z) { return x >= 0 && z >= 0 && x < this.W && z < this.H; }
  isFloor(x, z) { return this.inside(x, z) && this.type[this.idx(x, z)] === FLOOR; }
  isSolid(x, z) { return !this.isFloor(x, z); }
  isUpperFloor(x, z) { return this.inside(x, z) && this.bridge[this.idx(x, z)] === 1; }

  carve(x0, z0, x1, z1, h, zone = '') {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = this.idx(x, z);
      this.type[i] = FLOOR; this.floorH[i] = h; this.rampId[i] = -1;
      if (zone) this.zone[i] = zone;
    }
  }
  carveUpper(x0, z0, x1, z1, h, zone = '', opts = null) {
    const axis = opts?.axis ?? 0;
    const drop = opts?.drop ?? 0;
    const uArea = opts?.upperArea ?? '';
    const lArea = opts?.lowerArea ?? '';
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = this.idx(x, z);
      this.bridge[i] = 1;
      this.bridgeHGrid[i] = h;
      this.upperRampId[i] = -1;
      this.bridgeAxis[i] = axis;
      this.bridgeDrop[i] = drop;
      if (zone) this.upperZone[i] = zone;
      if (uArea) this.bridgeAreaUpper[i] = uArea;
      if (lArea) this.bridgeAreaLower[i] = lArea;
    }
  }
  ramp(x0, z0, x1, z1, dir, h0, h1, zone = 'ramp', opts = null) {
    const id = this.ramps.length;
    const rp = { x0, z0, x1, z1, dir, h0, h1, id, steps: opts?.steps || 0, wx0: x0 * C, wx1: (x1 + 1) * C, wz0: z0 * C, wz1: (z1 + 1) * C };
    this.ramps.push(rp);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = this.idx(x, z); this.type[i] = FLOOR; this.rampId[i] = id; this.zone[i] = zone;
      this.floorH[i] = this.rampH(rp, (x + 0.5) * C, (z + 0.5) * C);
    }
  }
  upperRamp(x0, z0, x1, z1, dir, h0, h1, zone = 'upperRamp', opts = null) {
    const id = this.upperRamps.length;
    const rp = { x0, z0, x1, z1, dir, h0, h1, id, steps: opts?.steps || 0, wx0: x0 * C, wx1: (x1 + 1) * C, wz0: z0 * C, wz1: (z1 + 1) * C };
    this.upperRamps.push(rp);
    const axis = opts?.axis ?? 0;
    const drop = opts?.drop ?? 0;
    const uArea = opts?.upperArea ?? '';
    const lArea = opts?.lowerArea ?? '';
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = this.idx(x, z);
      this.bridge[i] = 1;
      this.upperRampId[i] = id;
      this.upperZone[i] = zone;
      this.bridgeAxis[i] = axis;
      this.bridgeDrop[i] = drop;
      this.bridgeHGrid[i] = this.rampH(rp, (x + 0.5) * C, (z + 0.5) * C);
      if (uArea) this.bridgeAreaUpper[i] = uArea;
      if (lArea) this.bridgeAreaLower[i] = lArea;
    }
  }
  rampH(rp, x, z) {
    let t;
    if (rp.dir === '+x') t = (x - rp.wx0) / (rp.wx1 - rp.wx0);
    else if (rp.dir === '-x') t = (rp.wx1 - x) / (rp.wx1 - rp.wx0);
    else if (rp.dir === '+z') t = (z - rp.wz0) / (rp.wz1 - rp.wz0);
    else t = (rp.wz1 - z) / (rp.wz1 - rp.wz0);
    t = Math.max(0, Math.min(1, t));
    return rp.h0 + (rp.h1 - rp.h0) * t;
  }
  groundAt(x, z, hintY = null) {
    if (this.isValveMap) return this.valveNav.groundAt(x, z, hintY);
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    if (!this.inside(cx, cz)) return 0;
    const i = this.idx(cx, cz);
    if (this.rampId[i] >= 0) return this.rampH(this.ramps[this.rampId[i]], x, z);
    return this.floorH[i];
  }
  upperGroundAt(x, z) {
    if (this.isValveMap) return this.valveNav.groundAt(x, z, null);
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    if (!this.inside(cx, cz)) return -9999;
    const i = this.idx(cx, cz);
    if (!this.bridge[i]) return -9999;
    if (this.upperRampId[i] >= 0) return this.rampH(this.upperRamps[this.upperRampId[i]], x, z);
    return this.bridgeTop(i);
  }
  crate(x0, z0, x1, z1, h, mat = 'crate', blockNav = true) {
    this.crates.push({ x0, z0, x1, z1, h, mat });
    if (blockNav) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.blocked[this.idx(x, z)] = 1;
  }
  upperCrate(x0, z0, x1, z1, h, mat = 'crate', blockNav = true) {
    this.upperCrates.push({ x0, z0, x1, z1, h, mat });
    if (blockNav) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.upperBlocked[this.idx(x, z)] = 1;
  }
  prop(type, x, z, o = {}) {
    this.props.push({ type, x, z, ...o });
    if (o.block !== false) {
      if (o.upper) this.upperBlocked[this.idx(x, z)] = 1;
      else this.blocked[this.idx(x, z)] = 1;
    }
  }
  cover(x0, z0, x1, z1, y) { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.ceil[this.idx(x, z)] = y; }
  coverUpper(x0, z0, x1, z1, y) { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.upperCeil[this.idx(x, z)] = y; }
  area(name, x0, z0, x1, z1) { this.areas.push({ name, x0, z0, x1, z1 }); }
  areaUpper(name, x0, z0, x1, z1) {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (this.inside(x, z)) this.bridgeAreaUpper[this.idx(x, z)] = name;
  }
  areaLower(name, x0, z0, x1, z1) {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (this.inside(x, z)) this.bridgeAreaLower[this.idx(x, z)] = name;
  }
  navLink(ax, az, al, bx, bz, bl, cost = 1.5, oneWay = false, meta = null) {
    this.navLinks.push({ ax, az, al: al ? 1 : 0, bx, bz, bl: bl ? 1 : 0, cost, oneWay: !!oneWay, meta });
  }
  addDoor(spec) {
    if (this._pendingDoors && spec) this._pendingDoors.push(spec);
  }

  define() { this.defineSandline(); }

  defineRedline() {
    // CS2 经典 1v1 对枪地图「红线 aim_redline」（40×40 方形网格 = 2560×2560 单位，严格南北 + 东西双对称）
    // 出生点被全高红线钢箱严密遮蔽（0 出生直瞄秒杀），前排布置丰富头皮位木箱，中场彻底清空无任何掩体
    this.carve(6, 4, 33, 35, 0, 'arena');

    const cr = (a, b, c, d, h, m = 'crate', blk = true) => this.crate(a, b, c, d, h, m, blk);

    // 1) 双方出生点后排全高掩体盾 (h=112, 'redCrate')：彻底封死所有 25 组出生点对出生点直线与斜线瞄准
    // CT 侧 (z=8..10)
    cr(9, 9, 11, 10, 112, 'redCrate');
    cr(13, 9, 16, 10, 112, 'redCrate');
    cr(19, 8, 20, 9, 112, 'redCrate');
    cr(23, 9, 26, 10, 112, 'redCrate');
    cr(28, 9, 30, 10, 112, 'redCrate');
    // T 侧 (z=29..31)
    cr(9, 29, 11, 30, 112, 'redCrate');
    cr(13, 29, 16, 30, 112, 'redCrate');
    cr(19, 30, 20, 31, 112, 'redCrate');
    cr(23, 29, 26, 30, 112, 'redCrate');
    cr(28, 29, 30, 30, 112, 'redCrate');

    // 2) 靠近出生点的前排丰富头皮位木箱 (h=57，眼高 64 仅露头皮) — 中场 z=14..25 完全清空！
    // CT 前排 (z=12..13)
    cr(7, 12, 7, 12, 57, 'crate');
    cr(12, 13, 13, 13, 57, 'crate');
    cr(18, 12, 21, 12, 57, 'crate');
    cr(26, 13, 27, 13, 57, 'crate');
    cr(32, 12, 32, 12, 57, 'crate');
    // T 前排 (z=26..27)
    cr(7, 27, 7, 27, 57, 'crate');
    cr(12, 26, 13, 26, 57, 'crate');
    cr(18, 27, 21, 27, 57, 'crate');
    cr(26, 26, 27, 26, 57, 'crate');
    cr(32, 27, 32, 27, 57, 'crate');

    // 报点区域
    const A = (n, ...r) => this.area(n, ...r);
    A('红线中路', 15, 17, 24, 22);
    A('CT 出生点', 6, 4, 33, 9);
    A('T 出生点', 6, 30, 33, 35);
    A('左侧通道', 6, 10, 11, 29);
    A('右侧通道', 28, 10, 33, 29);
    A('CT 前点', 12, 10, 27, 16);
    A('T 前点', 12, 23, 27, 29);

    this.sites = {};
    this.siteAreas = { A: [], B: [] };
    this.buyZones = {
      CT: { x0: 6 * C, z0: 4 * C, x1: 34 * C, z1: 12 * C },
      T: { x0: 6 * C, z0: 27 * C, x1: 34 * C, z1: 36 * C },
    };
    this.spawns = {
      CT: [[10, 6], [15, 6], [20, 6], [25, 6], [29, 6]].map(([x, z]) => this.cellCenter(x, z)),
      T: [[10, 33], [15, 33], [20, 33], [25, 33], [29, 33]].map(([x, z]) => this.cellCenter(x, z)),
    };
  }

  defineSandline() {
    // ================ 1. T 出生点 (y=+48) + 不可返回跳下式暗道 (y=-24) + 独立后花园 ================
    this.carve(26, 63, 48, 69, 48, 'tspawn');                // T 家高台（y=+48，跳下暗道 72u 无法跳回）
    this.ramp(24, 60, 29, 62, '+z', 0, 48, 'tspawn');        // T 西侧下坡 → 后花园 / T 西庭
    this.carve(24, 55, 29, 59, 0, 'tspawn');                 // T 西庭
    this.ramp(37, 60, 48, 62, '+z', 0, 48, 'tspawn');        // T 东侧下坡 → A 门 / 右侧绕进中路
    this.carve(37, 55, 55, 59, 0, 'tspawn');                 // T 东庭
    this.carve(37, 48, 42, 54, 0, 'tspawn');                 // T 右侧绕暗道连接走廊
    this.carve(35, 48, 36, 50, 0, 'tspawn');                 // 右侧绕进中路汇入口（x=35..36,z=51..62 保持实墙）

    // 暗道（Suicide）：从匪家围栏处跳下 72 单位进入 y=-24（高于最大蹲跳 66u，绝对不可返回！），宽 2 格（128u）
    this.carve(33, 53, 34, 62, -24, 'suicide');              // 暗道下沉窄巷
    this.cover(33, 58, 34, 61, 160);                         // 暗道近匪家拱廊顶棚
    this.ramp(33, 50, 34, 52, '-z', -24, 0, 'suicide');      // 暗道北出口上中路坡
    this.ramp(35, 57, 36, 58, '+x', -24, 0, 'suicide');      // 暗道东侧出口回 A 大方向（T 东庭）
    this.suicideCover = { mn: [33 * C, -24, 55 * C], mx: [33 * C + 44, -24 + 64, 56 * C + 16] };

    // 后花园（Outside Tunnels）：不直通中路！仅连通 T 西庭与 B2→B1（x=24..26 与 x=24..32,z=44..45 为实墙）
    this.carve(12, 47, 23, 59, 0, 'backyard');               // 后花园主庭院
    this.ramp(14, 44, 21, 46, '-z', 0, 20, 'backyard');      // 后花园 → B2 二层宽斜坡

    // 中路 L 位凹槽（Top Mid 西侧经典掩蔽位，x=24..26 实墙保证后花园与中路隔离）
    this.carve(27, 46, 28, 48, 0, 'midL');                   // L 位内侧死角凹槽（z=46 躲避中门与 A 小枪线）
    this.carve(29, 47, 30, 48, 0, 'midL');                   // L 位入口（29..30,46 保持实墙形成 L 型拐唇）

    // ================ 2. A 门大房（东墙封死）→ A 门斜缝 → 蓝箱 → A 大坑 → A 大道 ================
    this.carve(51, 52, 57, 55, 0, 'out');                    // T → A 门房前院
    this.carve(53, 43, 59, 51, 0, 'adoors');                 // A 门大房（x=60,z=41..53 实墙封死，与大坑完全隔开）
    this.cover(53, 43, 59, 51, 158);
    this.carve(56, 41, 58, 42, 0, 'adoors');                 // A 门门洞（收窄为 3 格，仅斜门缝可过）
    this.carve(54, 34, 61, 40, 0, 'long');                   // A 门外 & 蓝箱区
    // A 大道南端：完整宽阔的「A 大坑」（下沉 y=-52，仅露头对狙整条 A 大与 A 平台）
    this.ramp(63, 41, 69, 45, '-z', -52, 0, 'pit');          // A 大坑宽斜坡
    this.carve(63, 46, 69, 53, -52, 'pit');                  // A 大坑底部
    this.carve(61, 41, 62, 48, 0, 'pit');                    // 大坑侧平台
    // A 大道主干 + 烧车位 + A 大十字路口
    this.carve(62, 25, 69, 40, 0, 'long');                   // A 大道主干
    this.carve(60, 18, 69, 24, 0, 'long');                   // A 大十字路口（过点封警家烟处）

    // ================ 3. A 包斜坡 + A 包点高台 (y=+64) ================
    this.ramp(63, 10, 69, 17, '-z', 0, 64, 'aramp');         // A 包斜坡（沿东侧墙爬上 A 包点）
    this.carve(63, 4, 69, 9, 64, 'asite');                   // 斜坡顶 / 鹅位 (Goose)
    this.carve(50, 4, 62, 17, 64, 'asite');                  // A 包点主高台
    this.carve(50, 18, 59, 18, 64, 'asite');                 // A 包点南侧悬崖阳台（俯瞰下方警家）

    // ================ 4. 下坡中路 (0→-64) + 水平 A 小栈道 (y=0) + 两跳厚 X 箱 + 双拐口 A 小楼梯 ================
    this.carve(31, 44, 36, 50, 0, 'mid');                    // 中路匪口平地 (y=0，衔接暗道、L 位、A 小栈道)
    this.ramp(31, 31, 36, 43, '+z', -64, 0, 'mid');          // 中路下坡（由南 y=0 平滑下坡至北 y=-64）
    this.carve(31, 27, 36, 30, -64, 'mid');                  // 低中路底部 (y=-64，衔接 X 箱、中门与 B1)
    // 水平 A 小栈道（与匪口、T 东庭直通 y=0，俯瞰左侧下坡中路；与 X 箱配合可单跳上栈道）
    this.carve(37, 45, 40, 47, 0, 'short');                  // 匪家东侧直上 A 小栈道入口（移除挡路墙柱）
    this.carve(37, 26, 39, 44, 0, 'short');                  // 加宽 A 小栈道主路（宽 3 格 = 192u，保持 y=0）
    // 拐口 #1（先右转/东）：8 级真实实体台阶楼梯（宽 3 格 = 192u，每级高 8u 深 24u）
    this.ramp(40, 26, 42, 28, '+x', 0, 64, 'short', { steps: 8 });
    // 楼梯顶转角大平台（4×4 格）
    this.carve(43, 25, 46, 28, 64, 'short');
    // 拐口 #2（再左转/北）：直上加宽 4 格（256u）A 小高架桥（下层警家桥洞 y=-64，上层桥面 y=+64）
    for (let z = 19; z <= 24; z++) for (let x = 43; x <= 46; x++) {
      const bi = this.idx(x, z);
      this.bridge[bi] = 1;
      this.bridgeHGrid[bi] = 64;
      this.bridgeAxis[bi] = 1;
      this.bridgeAreaUpper[bi] = 'A 小道';
      this.bridgeAreaLower[bi] = '警家 (CT)';
    }
    this.carve(43, 14, 49, 18, 64, 'short');                 // 加宽 A 小高台走廊（深 5 格，东接 A 包点）

    // ================ 5. 中门斜缝 (y=-64) + CT 中路 + 警家（在 A 小正下方 y=-64）+ 警家斜坡 ================
    this.carve(32, 24, 34, 26, -64, 'middoors');             // 中门通道（与低中路同高 y=-64）
    this.carve(25, 18, 35, 23, -64, 'ctmid');                // CT 中路 (y=-64)
    this.carve(36, 19, 54, 24, -64, 'ctspawn');              // 警家 (y=-64，39..41 在 A 小桥正下方)
    this.ramp(55, 19, 59, 24, '+x', -64, 0, 'ctspawn');      // 警家斜坡（CT 坡 → A 大十字路口）

    // ================ 6. B 门斜缝 + 收窄 B 狗洞 + B 包点 + B 上/下通道 ================
    this.ramp(22, 10, 24, 21, '-x', -64, 0, 'bdoors');       // CT 中路 → B 门外斜坡
    this.carve(21, 10, 21, 21, 0, 'bdoors');                 // B 门 / 狗洞外平台
    this.carve(20, 17, 20, 19, 0, 'bdoors');                 // B 门洞（3 格宽斜开双扇门）
    this.carve(20, 11, 20, 11, 30, 'bwindow');               // B 狗洞（收窄为 1 格紧致窗口，窗台 y=30）
    this.carve(4, 9, 19, 23, 0, 'bsite');                    // B 包点主区
    this.carve(17, 4, 19, 8, 0, 'bsite');                    // B 包点东北角
    this.ramp(15, 4, 16, 8, '-x', 0, 16, 'bsite');           // B 后点小斜坡
    this.carve(4, 4, 14, 8, 16, 'bsite');                    // B 包点后平台
    this.carve(8, 24, 11, 29, 0, 'btunnel');                 // B通出口（直出 B 包点）
    this.ramp(8, 30, 11, 32, '+z', 0, 20, 'btunnel');        // B2 → B通下坡
    this.carve(7, 33, 12, 43, 20, 'b2');                     // B2 西侧走廊 (y=+20)
    this.carve(13, 38, 22, 43, 20, 'b2');                    // B2 二层大厅 (y=+20)
    this.ramp(16, 31, 19, 37, '+z', -64, 20, 'b1');          // B2 → B1 下沉楼梯斜坡（+20 → -64）
    this.carve(16, 27, 30, 30, -64, 'b1');                   // B1 一层下通道 (y=-64，直通低中路 X 箱旁)

    this.cover(8, 25, 11, 29, 148);
    this.cover(8, 30, 11, 32, 168);
    this.cover(7, 33, 12, 43, 168);
    this.cover(13, 38, 22, 43, 168);
    this.cover(16, 31, 19, 37, 168);
    this.cover(16, 27, 29, 30, 84);

    // ================ 7. 经典战术掩体与箱位 ================
    const cr = (a, b, c, d, h, m = 'crate', blk = true) => this.crate(a, b, c, d, h, m, blk);
    // 蓝箱（出 A 门左前方标志性蓝色集装箱）
    cr(55, 35, 57, 37, 76, 'blue');
    // A 门房靠门角落阴人高箱（高 74u > 单人极限蹲跳 66u，无垫脚箱，须双架叠上去阴人）
    cr(59, 43, 59, 43, 74);
    // A 大道掩体（保持大坑→A 平台对狙主视线畅通）
    cr(69, 20, 69, 20, 64);
    // A 包点经典双层包点箱 + 平台边缘半身掩体 + 鹅位箱
    cr(54, 9, 55, 10, 116); cr(56, 9, 56, 9, 64); cr(53, 15, 54, 15, 54);
    cr(60, 14, 61, 14, 52); cr(68, 4, 69, 4, 64);
    // A 小掩体箱 + 警家垫脚箱（CT 可跳箱观察 A 小，避开 43..46 桥下通道）
    cr(43, 14, 43, 14, 56); cr(48, 16, 48, 16, 50);
    cr(50, 19, 51, 19, 64); cr(48, 23, 48, 23, 56);
    // 低中路一体叠放 X 箱（低中路 y=-64 → 单跳上 X 箱顶 y=-10 → 迈上 A 小栈道 y=0）
    cr(36, 29, 36, 30, 54, 'xbox', true);
    cr(31, 45, 31, 46, 64);
    // B 包点掩体（双层中箱、狙击后台箱、门后箱）+ B2 中柱与侧箱 + 后花园掩体
    cr(9, 11, 10, 12, 120); cr(11, 11, 11, 11, 64);
    cr(6, 5, 6, 5, 64); cr(13, 16, 14, 16, 64);
    cr(5, 18, 5, 19, 64); cr(17, 21, 17, 21, 64);
    cr(15, 40, 16, 40, 148);
    cr(12, 42, 12, 42, 56); cr(21, 42, 21, 42, 64);
    cr(15, 52, 15, 52, 58); cr(21, 49, 21, 49, 54);

    // ================ 8. 场景道具 ================
    this.prop('car', 68, 22, { w: 2, d: 2 });                // A 大道经典烧车位
    this.blocked[this.idx(69, 22)] = 1; this.blocked[this.idx(68, 23)] = 1; this.blocked[this.idx(69, 23)] = 1;
    this.prop('car', 4, 21, { w: 2, d: 2 });                 // B 包点废车位
    this.blocked[this.idx(5, 21)] = 1; this.blocked[this.idx(4, 22)] = 1; this.blocked[this.idx(5, 22)] = 1;
    this.prop('palm', 25, 58); this.prop('palm', 49, 57); this.prop('palm', 54, 39); this.prop('palm', 26, 19);
    this.prop('palm', 14, 57); this.prop('palm', 22, 56);    // 后花园棕榈树
    this.prop('barrels', 62, 33); this.prop('barrels', 67, 5); this.prop('barrels', 19, 5);
    this.prop('barrels', 42, 52); this.prop('barrels', 53, 50); this.prop('barrels', 13, 49);
    this.prop('sandbags', 65, 5); this.prop('sandbags', 9, 5); this.prop('sandbags', 18, 56);

    // ================ 9. 战术报点区域名 ================
    const A = (n, ...r) => this.area(n, ...r);
    A('A 门房', 53, 43, 59, 51); A('A 门', 55, 38, 59, 42); A('蓝箱', 54, 34, 61, 37);
    A('A 大坑', 61, 41, 69, 53); A('A 大道', 60, 18, 69, 40); A('A 包斜坡', 63, 10, 69, 17);
    A('A 包点', 50, 4, 69, 18); A('A 小道', 43, 14, 49, 18); A('A 小栈道', 37, 25, 46, 47);
    A('警家斜坡', 55, 19, 59, 24); A('警家 (CT)', 36, 19, 54, 24);
    A('中门', 32, 24, 34, 26); A('CT 中路', 25, 18, 35, 23); A('中路 L 位', 27, 46, 30, 48); A('中路', 31, 27, 36, 50);
    A('B 门', 20, 16, 24, 21); A('B 狗洞', 20, 11, 24, 12); A('B 包点', 4, 4, 19, 23);
    A('B通', 8, 24, 11, 32); A('B2', 7, 33, 22, 43); A('B1', 16, 27, 30, 37);
    A('后花园', 12, 44, 23, 59); A('暗道', 33, 50, 34, 62); A('暗道', 35, 57, 36, 58);
    A('匪家 (T)', 24, 48, 55, 69);

    this.siteAreas = {
      A: ['A 小道', 'A 小栈道', 'A 包点', 'A 包斜坡', 'A 大道', 'A 大坑', '蓝箱', 'A 门', 'A 门房', '警家斜坡'],
      B: ['B 包点', 'B 门', 'B 狗洞', 'B通', 'B2', 'B1'],
    };

    this.sites = {
      A: { x0: 50 * C, z0: 5 * C, x1: 63 * C, z1: 17 * C, y: 64, cells: [51, 5, 62, 16] },
      B: { x0: 5 * C, z0: 5 * C, x1: 18 * C, z1: 20 * C, y: 0, cells: [6, 9, 17, 19] },
    };
    this.buyZones = {
      CT: { x0: 36 * C, z0: 18.5 * C, x1: 55.5 * C, z1: 24.8 * C },
      T: { x0: 24 * C, z0: 55.5 * C, x1: 55.5 * C, z1: 70 * C },
    };
    this.spawns = {
      CT: [[40, 21], [43, 20], [46, 22], [49, 21], [52, 22]].map(([x, z]) => this.cellCenter(x, z)),
      T: [[32, 65], [35, 66], [38, 65], [42, 66], [45, 64]].map(([x, z]) => this.cellCenter(x, z)),
    };
    // 真实斜开双扇木门（A 门、中门、B 门统一采用 34° 斜角窄门缝：直线视角窄缝极紧，斜向通行净宽 ~90u 绝不卡人）
    const DEG = Math.PI / 180;
    this.angledDoors = [
      // A 门：直线 x 净缝 ≈ 30u，斜向通行净宽充裕
      { hx: 56 * C, hz: 42.5 * C, len: 92, h: 160, y0: 0, thick: 8, yaw: -34 * DEG },
      { hx: 59 * C, hz: 42.5 * C, len: 92, h: 160, y0: 0, thick: 8, yaw: 146 * DEG },
      // 中门：直线 x 狙击窄缝 ≈ 22u（对齐低中路 y=-64）
      { hx: 32 * C, hz: 25.5 * C, len: 98, h: 164, y0: -64, thick: 8, yaw: -34 * DEG },
      { hx: 35 * C, hz: 25.5 * C, len: 98, h: 164, y0: -64, thick: 8, yaw: 146 * DEG },
      // B 门：与 A 门/中门一致斜开双扇门，直线 z 净缝 ≈ 30u
      { hx: 20.5 * C, hz: 17 * C, len: 94, h: 158, y0: 0, thick: 8, yaw: 124 * DEG },
      { hx: 20.5 * C, hz: 20 * C, len: 94, h: 158, y0: 0, thick: 8, yaw: -56 * DEG },
    ];
    // 由每扇斜门切分 8 段紧密子 AABB，供物理碰撞与 A* 导航共享；并附带暗道左侧挡箱
    this.doorObstacles = [];
    for (const d of this.angledDoors) {
      const nSeg = 8;
      const cos = Math.cos(d.yaw), sin = Math.sin(d.yaw);
      const halfT = d.thick * 0.5;
      for (let s = 0; s < nSeg; s++) {
        const t0 = (s / nSeg) * d.len, t1 = ((s + 1) / nSeg) * d.len;
        const x0 = d.hx + cos * t0, z0 = d.hz + sin * t0;
        const x1 = d.hx + cos * t1, z1 = d.hz + sin * t1;
        this.doorObstacles.push({
          mn: [Math.min(x0, x1) - halfT, d.y0, Math.min(z0, z1) - halfT],
          mx: [Math.max(x0, x1) + halfT, d.y0 + d.h, Math.max(z0, z1) + halfT],
          isDoor: true,
        });
      }
    }
    this.doorObstacles.push({ mn: [...this.suicideCover.mn], mx: [...this.suicideCover.mx], isCover: true });
  }

  bridgeTop(i) {
    if (this.isValveMap) return this.centerY;
    const h = this.bridgeHGrid[i];
    return h > -9000 ? h : this.bridgeH;
  }
  bridgeTopAt(px, pz) {
    if (this.isValveMap) return this.valveNav.groundAt(px, pz, null);
    const cx = Math.floor(px / C), cz = Math.floor(pz / C);
    if (!this.inside(cx, cz)) return this.bridgeH;
    const i = this.idx(cx, cz);
    if (!this.bridge[i]) return this.groundAt(px, pz);
    return this.upperGroundAt(px, pz);
  }
  isUpperBridgeY(i, py) {
    if (this.isValveMap) return false;
    if (!this.bridge[i]) return false;
    if (this.type[i] !== FLOOR) return true;
    if (py === null || py === undefined) return false;
    return py > (this.floorH[i] + this.bridgeTop(i)) * 0.5;
  }
  cellCenter(x, z, upper = false) {
    if (this.isValveMap) {
      const wx = (x + 0.5) * this.C, wz = (z + 0.5) * this.C;
      return new THREE.Vector3(wx, this.valveNav.groundAt(wx, wz, null), wz);
    }
    const i = this.idx(x, z);
    const y = (this.bridge[i] && (upper || this.type[i] !== FLOOR)) ? this.bridgeTop(i) : this.floorH[i];
    return new THREE.Vector3((x + 0.5) * C, y, (z + 0.5) * C);
  }
  cellOf(px, pz) { const c = this.C || C; return [Math.floor(px / c), Math.floor(pz / c)]; }
  spotPos(pt) {
    if (!pt) return null;
    if (pt instanceof THREE.Vector3) return pt.clone();
    if (this.isValveMap) {
      if (pt.length >= 3 && typeof pt[2] === 'number') return new THREE.Vector3(pt[0], pt[1], pt[2]);
      return new THREE.Vector3(pt[0], this.valveNav.groundAt(pt[0], pt[1], null), pt[1]);
    }
    return this.cellCenter(pt[0], pt[1], !!pt[2]);
  }
  spotWalkable(pos) {
    if (!pos) return false;
    if (this.isValveMap) return this.valveNav.walkableAt(pos.x, pos.z, pos.y);
    const [cx, cz] = this.cellOf(pos.x, pos.z);
    if (!this.inside(cx, cz)) return false;
    const l = this.isUpperBridgeY(this.idx(cx, cz), pos.y) ? 1 : 0;
    return this.walkable(cx, cz, l);
  }
  walkableAt(px, pz, hintY = null) {
    if (this.isValveMap) return this.valveNav.walkableAt(px, pz, hintY);
    const [cx, cz] = this.cellOf(px, pz);
    if (!this.inside(cx, cz)) return false;
    const l = (hintY !== null && hintY !== undefined && this.isUpperBridgeY(this.idx(cx, cz), hintY)) ? 1 : 0;
    return this.walkable(cx, cz, l);
  }
  walkable(x, z, layer = 0) {
    if (this.isValveMap) return this.valveNav.walkableAt((x + 0.5) * this.C, (z + 0.5) * this.C);
    if (!this.inside(x, z)) return false;
    const i = this.idx(x, z);
    if (layer === 1) return this.bridge[i] === 1 && !this.upperBlocked[i];
    return this.type[i] === FLOOR && !this.blocked[i];
  }
  areaName(px, pz, py = null) {
    if (this.isValveMap) return this.valveNav.areaName(px, pz, py);
    const x = Math.floor(px / C), z = Math.floor(pz / C);
    if (x < 0 || z < 0 || x >= this.W || z >= this.H) return '';
    const i = z * this.W + x;
    if (this.bridge[i]) {
      return this.isUpperBridgeY(i, py)
        ? (this.bridgeAreaUpper[i] || this._areaGrid[i] || 'A 小道')
        : (this.bridgeAreaLower[i] || this._areaGrid[i] || '警家 (CT)');
    }
    return this._areaGrid[i];
  }
  rawCallout(px, pz, py = null) {
    if (this.isValveMap) return this.valveNav.rawCallout(px, pz, py);
    return this.areaName(px, pz, py);
  }
  isSpawnPos(pos) {
    if (!pos) return false;
    if (this.isValveMap) {
      const a = this.valveNav.findArea(pos.x, pos.z, pos.y, 48);
      if (a >= 0 && (this.valveNav.cs2n.areaFlags[a] & (32 | 64))) return true;
      if (typeof this.isSpawnCell === 'function') {
        const [cx, cz] = this.cellOf(pos.x, pos.z);
        return !!this.isSpawnCell(cx, cz, pos.y || 0, this.rawCallout(pos.x, pos.z, pos.y));
      }
      return false;
    }
    if (typeof this.isSpawnCell === 'function') {
      const [cx, cz] = this.cellOf(pos.x, pos.z);
      return !!this.isSpawnCell(cx, cz, pos.y || 0);
    }
    return false;
  }
  radarLayerKey(playerY = null) {
    if (this.isValveMap && this.yCutoff !== null) {
      return (playerY !== null && playerY !== undefined && playerY < this.yCutoff) ? 'lower' : 'upper';
    }
    return '';
  }
  randomPointInSite(siteKey, rnd = Math.random) {
    if (this.isValveMap) return this.valveNav.randomPointInSite(siteKey, rnd);
    const siteObj = this.sites[siteKey];
    if (!siteObj?.cells) return new THREE.Vector3(this.worldW * 0.5, 0, this.worldH * 0.5);
    const sc = siteObj.cells;
    return this.randomCellIn(sc[0], sc[1], sc[2], sc[3], rnd, !!siteObj.upper);
  }
  siteOfArea(name) { for (const k of ['A', 'B']) if (this.siteAreas[k]?.includes(name)) return k; return null; }
  inSite(pos) {
    if (this.isValveMap) return this.valveNav.inSite(pos);
    for (const k of Object.keys(this.sites)) {
      const s = this.sites[k];
      if (pos.x > s.x0 && pos.x < s.x1 && pos.z > s.z0 && pos.z < s.z1 && Math.abs(pos.y - s.y) < (s.yTol ?? 42)) return k;
    }
    return null;
  }
  inBuyZone(team, pos) {
    if (this.isValveMap) return this.valveNav.inBuyZone(team, pos);
    const b = this.buyZones[team];
    if (!b) return false;
    if (this.id === 'sandline' && team === 'CT' && pos.y > 10) return false; // A 小桥面上不算警家购买区
    if (b.yMin !== undefined && pos.y < b.yMin) return false;
    if (b.yMax !== undefined && pos.y > b.yMax) return false;
    return pos.x > b.x0 && pos.x < b.x1 && pos.z > b.z0 && pos.z < b.z1;
  }

  dispose(scene) {
    if (!this.group) return;
    scene.remove(this.group);
    this.group.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.userData?.disposeMat && obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m?.dispose?.());
        else obj.material.dispose?.();
      }
    });
    this.group = null;
  }

  // ==================================================================
  //  3D 场景与碰撞体构建
  // ==================================================================
  build(scene, world) {
    this._world = world;
    const M = getMaterials();
    if (!M.lamp) M.lamp = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffc870, emissiveIntensity: 2.5 });
    const B = new Batch();
    this.group = new THREE.Group();
    if (this.isValveMap) {
      buildValveMapGeometry(this, this._valveData.cs2m, this.valveNav, B, world, M, this._mod, rng(this._mod.seed));
      B.build(this.group, M);
      scene.add(this.group);
      return;
    }
    if (this.id === 'redline') {
      this.buildRedline(B, world, M, rng(20261220));
      B.build(this.group, M);
      scene.add(this.group);
      return;
    }
    if (this._mod) {
      this._mod.build(this, B, world, M, rng(this._mod.seed), greedy, hash, smoothstep, frondGeometry);
      B.build(this.group, M);
      scene.add(this.group);
      return;
    }
    const r = rng(20250218);
    const mw = this.W, mh = this.H;

    // ---------------- 墙体：贪心合并成碰撞盒 ----------------
    const rects = greedy(mw, mh, (x, z) => this.isSolid(x, z));
    const wallH = new Float32Array(mw * mh), wallMat = new Array(mw * mh);
    const mats = ['sandstone', 'plaster', 'sandstone', 'plasterWarm', 'sandstoneDark', 'sandstoneLight'];
    for (const rc of rects) {
      const h = 304 + Math.floor(r() * 5) * 32;
      const mk = mats[Math.floor(r() * mats.length)];
      world.add([rc.x0 * C, -192, rc.z0 * C], [(rc.x1 + 1) * C, h, (rc.z1 + 1) * C], 'stone');
      for (let z = rc.z0; z <= rc.z1; z++) for (let x = rc.x0; x <= rc.x1; x++) { wallH[this.idx(x, z)] = h; wallMat[this.idx(x, z)] = mk; }
      B.wquad(mk === 'plaster' || mk === 'plasterWarm' ? 'trim' : mk, [rc.x0 * C, h, rc.z0 * C], [(rc.x1 + 1) * C, h, rc.z0 * C], [(rc.x1 + 1) * C, h, (rc.z1 + 1) * C], [rc.x0 * C, h, (rc.z1 + 1) * C], [0, 1, 0], 256, [0.82, 0.82, 0.82, 0.82]);
    }
    this.wallH = wallH;

    // ---------------- 墙面：只生成暴露的边，并烘焙 AO ----------------
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const LV = [0, 14, 44, 110];
    const LC = [0.42, 0.64, 0.85, 1.0];
    for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
      if (!this.isSolid(x, z) || !this.inside(x, z)) continue;
      const i = this.idx(x, z), top = wallH[i], mk = wallMat[i];
      for (const [dx, dz] of DIRS) {
        const nx = x + dx, nz = z + dz;
        if (!this.inside(nx, nz)) continue;
        const n = [dx, 0, dz];
        let ax, az, bx, bz;
        if (dx === 1) { ax = bx = (x + 1) * C; az = z * C; bz = (z + 1) * C; }
        else if (dx === -1) { ax = bx = x * C; az = z * C; bz = (z + 1) * C; }
        else if (dz === 1) { az = bz = (z + 1) * C; ax = x * C; bx = (x + 1) * C; }
        else { az = bz = z * C; ax = x * C; bx = (x + 1) * C; }
        if (this.isSolid(nx, nz)) {
          const nh = wallH[this.idx(nx, nz)];
          if (nh < top) B.wquad(mk, [ax, nh, az], [bx, nh, bz], [bx, top, bz], [ax, top, az], n, 288, [0.85, 0.85, 1, 1]);
          continue;
        }
        const ni = this.idx(nx, nz);
        const covered = this.ceil[ni] > 0;
        const ex = (bx - ax) ? 1 : 0, ez = (bz - az) ? 1 : 0;
        const gA = this.groundAt(ax + ex + dx, az + ez + dz), gB = this.groundAt(bx - ex + dx, bz - ez + dz);
        const perp = dx ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
        const cA = this.isSolid(nx + perp[0][0], nz + perp[0][1]) ? 0.78 : 1;
        const cB = this.isSolid(nx + perp[1][0], nz + perp[1][1]) ? 0.78 : 1;
        const cov = y => covered && y < this.ceil[ni] + 2 ? 0.52 : 1;
        for (let k = 0; k < LV.length; k++) {
          const o0 = LV[k], o1 = k + 1 < LV.length ? LV[k + 1] : null;
          const yA0 = gA + o0, yB0 = gB + o0;
          const yA1 = o1 === null ? top : Math.min(top, gA + o1), yB1 = o1 === null ? top : Math.min(top, gB + o1);
          if (yA0 >= top && yB0 >= top) break;
          const c0 = LC[k], c1 = o1 === null ? 1 : LC[k + 1];
          B.wquad(mk, [ax, yA0, az], [bx, yB0, bz], [bx, yB1, bz], [ax, yA1, az], n, 288,
            [c0 * cA * cov(yA0), c0 * cB * cov(yB0), c1 * cB * cov(yB1), c1 * cA * cov(yA1)]);
        }
        const flat = Math.abs(gA - gB) < 1 && this.rampId[ni] < 0;
        if (flat) {
          const g = gA;
          const mn = [Math.min(ax, bx) - (dx < 0 ? 3 : 0), g - 1, Math.min(az, bz) - (dz < 0 ? 3 : 0)];
          const mx = [Math.max(ax, bx) + (dx > 0 ? 3 : 0), g + 10, Math.max(az, bz) + (dz > 0 ? 3 : 0)];
          B.box('trim', mn, mx, { uv: 128, color: 0.72 * (covered ? 0.52 : 1) });
        }
        if (!covered) {
          const mn = [Math.min(ax, bx) - (dx < 0 ? 7 : 0), top - 10, Math.min(az, bz) - (dz < 0 ? 7 : 0)];
          const mx = [Math.max(ax, bx) + (dx > 0 ? 7 : 0), top + 4, Math.max(az, bz) + (dz > 0 ? 7 : 0)];
          B.box('trim', mn, mx, { uv: 128, bottom: true, color: 0.9 });
          this.decorEdge(B, x, z, dx, dz, ax, az, bx, bz, Math.max(gA, gB), top, flat);
        }
      }
    }

    // ---------------- 地面 ----------------
    const floorMat = (i) => {
      const zn = this.zone[i];
      if (this.ceil[i] > 0 || zn === 'b1' || zn === 'b2' || zn === 'btunnel' || zn === 'suicide' || this.bridge[i]) return 'floorDark';
      if (zn === 'asite' || zn === 'bsite' || zn === 'ctspawn' || zn === 'short' || zn === 'aramp' || zn === 'adoors' || zn === 'bwindow') return 'floor';
      return 'sand';
    };
    const occl = (x, z, h) => {
      if (!this.inside(x, z)) return 1;
      const i = this.idx(x, z);
      if (this.type[i] !== FLOOR) return 1;
      if (this.blocked[i] && this.crates.some(c => x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1)) return 0.7;
      if (this.groundAt((x + 0.5) * C, (z + 0.5) * C) > h + 20) return 1;
      return 0;
    };
    const AOT = [1, 0.82, 0.66, 0.58, 0.52];
    const cornerAO = (cx, cz, h) => {
      let n = occl(cx - 1, cz - 1, h) + occl(cx, cz - 1, h) + occl(cx - 1, cz, h) + occl(cx, cz, h);
      return AOT[Math.min(4, Math.round(n))];
    };
    for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
      const i = this.idx(x, z); if (this.type[i] !== FLOOR) continue;
      if (this.rampId[i] >= 0 && this.ramps[this.rampId[i]].steps > 0) continue;
      const mk = floorMat(i), cov = (this.ceil[i] > 0 || this.bridge[i]) ? 0.55 : 1;
      const x0 = x * C, x1 = (x + 1) * C, z0 = z * C, z1 = (z + 1) * C;
      const h00 = this.groundAt(x0 + 0.01, z0 + 0.01), h10 = this.groundAt(x1 - 0.01, z0 + 0.01), h11 = this.groundAt(x1 - 0.01, z1 - 0.01), h01 = this.groundAt(x0 + 0.01, z1 - 0.01);
      const hc = (h00 + h11) / 2;
      let n = [0, 1, 0];
      if (this.rampId[i] >= 0) {
        const v1 = [x1 - x0, h10 - h00, 0], v2 = [0, h01 - h00, z1 - z0];
        n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
        const l = Math.hypot(...n); n = n.map(v => v / l); if (n[1] < 0) n = n.map(v => -v);
      }
      B.wquad(mk, [x0, h00, z0], [x1, h10, z0], [x1, h11, z1], [x0, h01, z1], n, mk === 'sand' ? 320 : mk === 'floor' ? 384 : 256,
        [cornerAO(x, z, hc) * cov, cornerAO(x + 1, z, hc) * cov, cornerAO(x + 1, z + 1, hc) * cov, cornerAO(x, z + 1, hc) * cov]);
      // 相邻高低地面立面（A 大坑边缘、A 包平台悬崖、A 小栈道立面、警家深沟立面）
      for (const [dx, dz] of DIRS) {
        const nx = x + dx, nz = z + dz;
        if (!this.isFloor(nx, nz)) continue;
        let ax, az, bx, bz;
        if (dx === 1) { ax = bx = x1; az = z0; bz = z1; } else if (dx === -1) { ax = bx = x0; az = z0; bz = z1; }
        else if (dz === 1) { az = bz = z1; ax = x0; bx = x1; } else { az = bz = z0; ax = x0; bx = x1; }
        const ex = (bx - ax) ? 0.5 : 0, ez = (bz - az) ? 0.5 : 0;
        const tA = this.groundAt(ax + ex - dx * 0.5, az + ez - dz * 0.5), tB = this.groundAt(bx - ex - dx * 0.5, bz - ez - dz * 0.5);
        const nA = this.groundAt(ax + ex + dx * 0.5, az + ez + dz * 0.5), nB = this.groundAt(bx - ex + dx * 0.5, bz - ez + dz * 0.5);
        if (tA > nA + 0.5 || tB > nB + 0.5) {
          const cliff = Math.max(tA - nA, tB - nB) > 45;
          B.wquad(cliff ? 'sandstoneDark' : 'trim', [ax, Math.min(nA, tA), az], [bx, Math.min(nB, tB), bz], [bx, tB, bz], [ax, tA, az], [dx, 0, dz], cliff ? 256 : 128, [0.46, 0.46, 0.9, 0.9]);
        }
      }
    }

    // 地面碰撞（非坡道，按高度合并）
    const heights = new Set();
    for (let i = 0; i < mw * mh; i++) if (this.type[i] === FLOOR && this.rampId[i] < 0) heights.add(this.floorH[i]);
    for (const h of heights) {
      for (const rc of greedy(mw, mh, (x, z) => { const i = this.idx(x, z); return this.type[i] === FLOOR && this.rampId[i] < 0 && this.floorH[i] === h; })) {
        const zn = this.zone[this.idx(rc.x0, rc.z0)];
        const mat = (zn === 'b1' || zn === 'b2' || zn === 'btunnel' || zn === 'suicide' || zn === 'adoors' || zn === 'ctspawn' || zn === 'asite' || zn === 'short') ? 'stone' : 'sand';
        world.add([rc.x0 * C, -192, rc.z0 * C], [(rc.x1 + 1) * C, h, (rc.z1 + 1) * C], mat);
      }
    }
    // 坡道与真实台阶碰撞：阶梯坡道构建物理+视觉一体台阶，其余坡道每 2 单位微台阶
    for (const rp of this.ramps) {
      const dh = rp.h1 - rp.h0;
      const { wx0: x0, wx1: x1, wz0: z0, wz1: z1 } = rp;
      if (rp.steps > 0) {
        const S = rp.steps;
        const baseY = Math.min(rp.h0, rp.h1) - 16;
        for (let k = 0; k < S; k++) {
          const a = k / S, b = (k + 1) / S;
          const top = rp.h0 + dh * b;
          const prevTop = rp.h0 + dh * a;
          const low = Math.min(prevTop, top), high = Math.max(prevTop, top);
          let sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1;
          if (rp.dir === '+x') { sx0 = x0 + (x1 - x0) * a; sx1 = x0 + (x1 - x0) * b; }
          else if (rp.dir === '-x') { sx0 = x1 - (x1 - x0) * b; sx1 = x1 - (x1 - x0) * a; }
          else if (rp.dir === '+z') { sz0 = z0 + (z1 - z0) * a; sz1 = z0 + (z1 - z0) * b; }
          else { sz0 = z1 - (z1 - z0) * b; sz1 = z1 - (z1 - z0) * a; }
          world.add([sx0, -192, sz0], [sx1, top, sz1], 'stone', { noDecal: true });
          B.box('floor', [sx0, baseY, sz0], [sx1, top, sz1], { uv: 256, color: 0.91 + (k % 2) * 0.04 });
          // 台阶前缘压边石与暗影踢脚面，呈现清晰立体楼梯层次
          if (rp.dir === '+x') {
            B.box('trim', [sx0 - 0.8, high - 2.5, sz0], [sx0 + 3, high + 0.25, sz1], { uv: 128, color: 0.92 });
            if (high - 2.5 > low) B.box('sandstoneDark', [sx0 - 0.3, low, sz0], [sx0 + 1.2, high - 2.5, sz1], { uv: 192, color: 0.68 });
          } else if (rp.dir === '-x') {
            B.box('trim', [sx1 - 3, high - 2.5, sz0], [sx1 + 0.8, high + 0.25, sz1], { uv: 128, color: 0.92 });
            if (high - 2.5 > low) B.box('sandstoneDark', [sx1 - 1.2, low, sz0], [sx1 + 0.3, high - 2.5, sz1], { uv: 192, color: 0.68 });
          } else if (rp.dir === '+z') {
            B.box('trim', [sx0, high - 2.5, sz0 - 0.8], [sx1, high + 0.25, sz0 + 3], { uv: 128, color: 0.92 });
            if (high - 2.5 > low) B.box('sandstoneDark', [sx0, low, sz0 - 0.3], [sx1, high - 2.5, sz0 + 1.2], { uv: 192, color: 0.68 });
          } else {
            B.box('trim', [sx0, high - 2.5, sz1 - 3], [sx1, high + 0.25, sz1 + 0.8], { uv: 128, color: 0.92 });
            if (high - 2.5 > low) B.box('sandstoneDark', [sx0, low, sz1 - 1.2], [sx1, high - 2.5, sz1 + 0.3], { uv: 192, color: 0.68 });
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

    // ---------------- 3D 双层「A 小高架桥」与「警家桥洞」(x=43..46, z=19..24) ----------------
    {
      const bx0 = 43 * C, bx1 = 47 * C, bz0 = 19 * C, bz1 = 25 * C;
      // 桥板实体（底 y=+44 作警家拱洞顶棚，顶 y=+64 作 A 小高架路面，净高 92 单位）
      world.add([bx0, 44, bz0], [bx1, 64, bz1], 'stone');
      B.box('floor', [bx0, 56, bz0], [bx1, 64, bz1], { uv: 256, bottom: false, color: 0.96 });
      B.box('sandstoneDark', [bx0, 44, bz0], [bx1, 56, bz1], { uv: 192, bottom: true, noTop: true, color: 0.62 });
      // 警家桥洞底部横梁 + 照明壁灯
      for (const lx of [bx0 + 64, bx0 + 192]) {
        B.box('beam', [lx - 7, 34, bz0], [lx + 7, 44, bz1], { uv: 64, bottom: true, color: 0.55 });
      }
      B.box('lamp', [bx0 + 124, 31, (bz0 + bz1) / 2 - 4], [bx0 + 132, 35, (bz0 + bz1) / 2 + 4], { bottom: true });
      // 桥面西侧挡墙（还原 A 小遮挡 CT 中路的石墙）
      world.add([bx0, 64, bz0], [bx0 + 10, 210, bz1], 'stone');
      B.box('sandstone', [bx0, 64, bz0], [bx0 + 10, 210, bz1], { uv: 256, ao: 64 });
      B.box('trim', [bx0 - 2, 206, bz0 - 2], [bx0 + 12, 214, bz1 + 2], { uv: 128, bottom: true });
      // 桥面东侧半身女墙护栏（高 36 单位：在 A 小可架枪俯射警家，也可蹲跳翻下警家）
      world.add([bx1 - 10, 64, bz0], [bx1, 100, bz1], 'stone');
      B.box('trim', [bx1 - 10, 64, bz0], [bx1, 100, bz1], { uv: 128, ao: 64, color: 0.9 });
      // 暗道跳口上方匪家石围栏（30u 高：可直接翻越跳入 72u 深暗道，或站围栏后架中路）
      world.add([32.5 * C, 48, 63 * C], [35.5 * C, 78, 63 * C + 8], 'stone');
      B.box('trim', [32.5 * C, 48, 63 * C], [35.5 * C, 78, 63 * C + 8], { uv: 128, ao: 48, color: 0.9 });
      world.add([32.5 * C, 48, 63 * C - 2], [32.5 * C + 12, 86, 63 * C + 10], 'stone');
      B.box('trim', [32.5 * C, 48, 63 * C - 2], [32.5 * C + 12, 86, 63 * C + 10], { uv: 128, ao: 48, color: 0.85 });
      world.add([35.5 * C - 12, 48, 63 * C - 2], [35.5 * C, 86, 63 * C + 10], 'stone');
      B.box('trim', [35.5 * C - 12, 48, 63 * C - 2], [35.5 * C, 86, 63 * C + 10], { uv: 128, ao: 48, color: 0.85 });
      // A 小走廊南缘与 A 包点南缘局部战术女墙（避开 43..46 桥北出口，保留大段开阔断崖可直看/跳下警家）
      world.add([48 * C, 64, 19 * C - 8], [50 * C, 98, 19 * C], 'stone');
      B.box('trim', [48 * C, 64, 19 * C - 8], [50 * C, 98, 19 * C], { uv: 128, ao: 64, color: 0.88 });
      world.add([56 * C, 64, 19 * C - 8], [59 * C, 98, 19 * C], 'stone');
      B.box('trim', [56 * C, 64, 19 * C - 8], [59 * C, 98, 19 * C], { uv: 128, ao: 64, color: 0.88 });
    }

    // ---------------- 通道 / A 门大房顶棚 + 木梁 + 吊灯 ----------------
    const covered = (x, z) => this.isFloor(x, z) && this.ceil[this.idx(x, z)] > 0;
    for (const rc of greedy(mw, mh, covered)) {
      const y = this.ceil[this.idx(rc.x0, rc.z0)];
      const mn = [rc.x0 * C, y, rc.z0 * C], mx = [(rc.x1 + 1) * C, 310, (rc.z1 + 1) * C];
      world.add(mn, mx, 'stone');
      B.box('wood', mn, mx, { uv: 128, bottom: true, color: 0.48 });
      const alongX = (rc.x1 - rc.x0) >= (rc.z1 - rc.z0);
      const len = alongX ? (rc.x1 - rc.x0 + 1) * C : (rc.z1 - rc.z0 + 1) * C;
      for (let p = 48; p < len; p += 96) {
        if (alongX) B.box('beam', [mn[0] + p - 7, y - 12, mn[2]], [mn[0] + p + 7, y, mx[2]], { uv: 64, bottom: true, color: 0.54 });
        else B.box('beam', [mn[0], y - 12, mn[2] + p - 7], [mx[0], y, mn[2] + p + 7], { uv: 64, bottom: true, color: 0.54 });
        if ((p / 96 | 0) % 2 === 1) {
          const cx = alongX ? mn[0] + p : (mn[0] + mx[0]) / 2, cz = alongX ? (mn[2] + mx[2]) / 2 : mn[2] + p;
          B.box('dark', [cx - 0.6, y - 24, cz - 0.6], [cx + 0.6, y - 12, cz + 0.6]);
          B.box('lamp', [cx - 3.5, y - 30, cz - 3.5], [cx + 3.5, y - 24, cz + 3.5], { bottom: true });
        }
      }
    }

    // ---------------- 木箱 / 蓝箱 / 一体叠放 X 箱 ----------------
    for (const c of this.crates) {
      const fy = this.floorH[this.idx(c.x0, c.z0)];
      if (c.mat === 'xbox') {
        const mn = [c.x0 * C, fy, c.z0 * C], mx = [(c.x1 + 1) * C, fy + c.h, (c.z1 + 1) * C];
        world.add(mn, mx, 'wood', { pen: true });
        // 单体双层叠放 Xbox：底层满宽 + 上层微内缩 1.5u 严丝合缝叠放 + 铁包角箍带
        this.addDetailedCrate(B, [mn[0], fy, mn[2]], [mx[0], fy + 28, mx[2]], fy, 0.92);
        this.addDetailedCrate(B, [mn[0] + 1.5, fy + 28, mn[2] + 1.5], [mx[0] - 1.5, mx[1], mx[2] - 1.5], null, 1.0);
        B.box('metal', [mn[0] - 0.6, fy + 26.5, mn[2] - 0.6], [mx[0] + 0.6, fy + 29.5, mx[2] + 0.6], { uv: 64, color: 0.48 });
        continue;
      }
      const ins = c.mat === 'blue' ? 3 : (c.h <= 34 ? 1 : 5);
      const mn = [c.x0 * C + ins, fy, c.z0 * C + ins], mx = [(c.x1 + 1) * C - ins, fy + c.h, (c.z1 + 1) * C - ins];
      world.add(mn, mx, c.mat === 'blue' ? 'metal' : 'wood', { pen: c.mat !== 'blue' });
      if (c.mat === 'blue') {
        B.box('blue', mn, mx, { uv: 96, ao: fy });
        B.box('metal', [mn[0] - 1.5, mx[1] - 4, mn[2] - 1.5], [mx[0] + 1.5, mx[1] + 1, mx[2] + 1.5], { uv: 64, color: 0.62 });
        B.box('metal', [mn[0] - 1.5, fy, mn[2] - 1.5], [mx[0] + 1.5, fy + 4, mx[2] + 1.5], { uv: 64, color: 0.42 });
        // 集装箱竖向波纹棱柱
        for (let rx = mn[0] + 18; rx < mx[0] - 12; rx += 22) {
          B.box('blue', [rx - 2, fy + 4, mn[2] - 1.2], [rx + 2, mx[1] - 4, mx[2] + 1.2], { uv: 64, color: 0.85 });
        }
        continue;
      }
      if (c.h <= 34) {
        this.addDetailedCrate(B, mn, mx, fy, 0.95);
        continue;
      }
      for (let z = c.z0; z <= c.z1; z++) for (let x = c.x0; x <= c.x1; x++) {
        const layers = Math.max(1, Math.round(c.h / 64));
        const lh = c.h / layers;
        for (let k = 0; k < layers; k++) {
          const sh = k > 0 ? 3 + hash(x, z, k) * 4 : 0;
          const ox = k > 0 ? (hash(x, z, 9) - 0.5) * 6 : 0;
          const a = [x * C + ins + sh + ox, fy + k * lh, z * C + ins + sh], b = [(x + 1) * C - ins - sh + ox, fy + (k + 1) * lh, (z + 1) * C - ins - sh];
          this.addDetailedCrate(B, a, b, k === 0 ? fy : null, 0.9 + hash(x, z, k) * 0.15);
        }
      }
    }

    // ---------------- 经典双扇木门 / 门楣（A 门、中门、B 门、B 狗洞窗楣）----------------
    const lintel = (x0, z0, x1, z1, y = 168) => {
      const mn = [x0 * C, y, z0 * C], mx = [(x1 + 1) * C, 310, (z1 + 1) * C];
      world.add(mn, mx, 'stone');
      B.box('sandstoneDark', mn, mx, { bottom: true, uv: 288 });
      B.box('beam', [mn[0] - 2, y - 10, mn[2] - 2], [mx[0] + 2, y, mx[2] + 2], { uv: 64, bottom: true, color: 0.8 });
    };
    const door = (mn, mx) => {
      world.add(mn, mx, 'wood', { pen: true });
      B.box('woodDoor', mn, mx, { fit: false, uv: 128, ao: mn[1] });
      // 铁门框横档
      B.box('metal', [mn[0] - 0.4, mn[1] + 26, mn[2] - 0.4], [mx[0] + 0.4, mn[1] + 31, mx[2] + 0.4], { uv: 64, color: 0.45 });
      B.box('metal', [mn[0] - 0.4, mx[1] - 32, mn[2] - 0.4], [mx[0] + 0.4, mx[1] - 27, mx[2] + 0.4], { uv: 64, color: 0.45 });
    };

    // 1) A 门、2) 中门、3) B 门（真正斜开双扇木门渲染 + 分段 AABB 碰撞体与暗道左箱）
    lintel(53, 51, 57, 51, 162);
    lintel(56, 42, 58, 42, 164);
    lintel(32, 25, 34, 25, 100);
    lintel(20, 17, 20, 19, 160);
    for (const d of this.angledDoors) {
      const cx = d.hx + Math.cos(d.yaw) * d.len * 0.5;
      const cz = d.hz + Math.sin(d.yaw) * d.len * 0.5;
      // Three.js makeRotationY(ry) 把本地 +X 映射到 (cos(ry), 0, -sin(ry))，故传 -d.yaw 严格对齐物理分段盒
      B.rotBox('woodDoor', cx, d.y0, cz, d.len, d.h, d.thick, -d.yaw, { ao: d.y0, uv: 128 });
      B.rotBox('metal', cx, d.y0 + 26, cz, d.len + 0.8, 5, d.thick + 0.8, -d.yaw, { uv: 64, color: 0.45 });
      B.rotBox('metal', cx, d.y0 + d.h - 32, cz, d.len + 0.8, 5, d.thick + 0.8, -d.yaw, { uv: 64, color: 0.45 });
    }
    for (const d of this.doorObstacles) {
      world.add(d.mn, d.mx, 'wood', { pen: true });
      if (d.isCover) B.box('crate', d.mn, d.mx, { fit: true, ao: d.mn[1], color: 0.94 });
    }
    // 收窄 B 狗洞窗框（1 格宽紧致窗口，窗台高 30，顶高 108，两侧 4u 边框净宽 56u）+ B通拱口
    lintel(20, 11, 20, 11, 108);
    B.box('trim', [20 * C - 3, 28, 11 * C], [20 * C + 3, 32, 12 * C], { uv: 96, color: 0.88 });
    B.box('trim', [20 * C - 3, 30, 11 * C], [20 * C + 3, 108, 11 * C + 4], { uv: 96, color: 0.84 });
    B.box('trim', [20 * C - 3, 30, 12 * C - 4], [20 * C + 3, 108, 12 * C], { uv: 96, color: 0.84 });
    world.add([20 * C - 4, 30, 11 * C], [20 * C + 4, 108, 11 * C + 4], 'stone');
    world.add([20 * C - 4, 30, 12 * C - 4], [20 * C + 4, 108, 12 * C], 'stone');
    lintel(8, 24, 11, 24, 152);

    // ---------------- 道具 ----------------
    for (const p of this.props) this.buildProp(B, world, p, r);

    // ---------------- 电线 ----------------
    this.addWires(this.group, r);

    B.build(this.group, M);

    // ---------------- 贴花（包点标识、战术路标箭头、墙面海报与地面风化）----------------
    const decalBatches = new Map();
    const tmpObj = new THREE.Object3D();
    const addDecal = (tex, x, y, z, rx, ry, rz, w, h = w) => {
      let list = decalBatches.get(tex);
      if (!list) decalBatches.set(tex, list = { P: [], N: [], U: [] });
      const g = new THREE.PlaneGeometry(w, h);
      tmpObj.position.set(x, y, z); tmpObj.rotation.set(rx, ry, rz); tmpObj.updateMatrix();
      g.applyMatrix4(tmpObj.matrix);
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) {
        const vi = idx[i];
        list.P.push(p.getX(vi), p.getY(vi), p.getZ(vi));
        list.N.push(n.getX(vi), n.getY(vi), n.getZ(vi));
        list.U.push(u.getX(vi), u.getY(vi));
      }
      g.dispose();
    };
    const decal = (tex, x, y, z, ry, w, h = w) => addDecal(tex, x, y, z, 0, ry, 0, w, h);
    const tA = siteDecal('A'), tB = siteDecal('B');
    // A 包点鹅位东墙 + A 平台北墙喷漆 + 地面红 A（严格贴合实体墙面与地面，绝无悬空路标文字）
    decal(tA, 70 * C - 0.5, 64 + 115, 7 * C, -Math.PI / 2, 130);
    decal(tA, 57 * C, 64 + 120, 4 * C + 0.6, 0, 135);
    addDecal(tA, 58 * C, 64.35, 12 * C, -Math.PI / 2, 0, 0, 128, 128);
    // B 包点西墙 + 北墙喷漆 + 地面红 B
    decal(tB, 4 * C + 0.6, 120, 13.5 * C, Math.PI / 2, 135);
    decal(tB, 11.5 * C, 16 + 115, 4 * C + 0.6, 0, 135);
    addDecal(tB, 12.5 * C, 0.35, 14 * C, -Math.PI / 2, 0, 0, 128, 128);

    const posters = [0, 1, 2, 3].map(k => posterDecal(k));
    for (let k = 0; k < 14 && this.exposedEdges?.length; k++) {
      const e = this.exposedEdges[Math.floor(r() * this.exposedEdges.length)];
      if (!e || e.covered) continue;
      const px = (e.ax + e.bx) / 2 + e.dx * 0.6, pz = (e.az + e.bz) / 2 + e.dz * 0.6;
      decal(posters[k % 4], px, e.g + 70 + r() * 30, pz, Math.atan2(e.dx, e.dz), 30, 45);
    }
    const grime = [grimeDecal(1), grimeDecal(2, [70, 55, 40]), grimeDecal(3, [120, 100, 70])];
    for (let k = 0; k < 70; k++) {
      const x = Math.floor(r() * mw), z = Math.floor(r() * mh);
      const i = this.idx(x, z);
      if (!this.isFloor(x, z) || this.rampId[i] >= 0 || this.bridge[i]) continue;
      const s = 120 + r() * 200;
      addDecal(grime[k % 3], (x + 0.5) * C, this.floorH[i] + 0.3, (z + 0.5) * C, -Math.PI / 2, 0, r() * 6.28, s, s);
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
      this.group.add(m);
    }
    scene.add(this.group);
  }

  buildRedline(B, world, M, r) {
    const mw = this.W, mh = this.H;
    const xMin = 6 * C, xMax = 34 * C, zMin = 4 * C, zMax = 36 * C;
    const wallTop = 296;

    // 外墙碰撞（贪心合并）
    for (const rc of greedy(mw, mh, (x, z) => this.isSolid(x, z))) {
      world.add([rc.x0 * C, -192, rc.z0 * C], [(rc.x1 + 1) * C, wallTop, (rc.z1 + 1) * C], 'stone');
    }
    // 地面碰撞
    world.add([xMin, -192, zMin], [xMax, 0, zMax], 'stone');

    // 地面块（含角落 AO 烘焙）
    const occl = (x, z) => {
      if (!this.inside(x, z)) return 1;
      const i = this.idx(x, z);
      if (this.type[i] !== FLOOR) return 1;
      if (this.blocked[i]) return 0.65;
      return 0;
    };
    const AOT = [1, 0.86, 0.72, 0.64, 0.56];
    const cornerAO = (cx, cz) => AOT[Math.min(4, Math.round(occl(cx - 1, cz - 1) + occl(cx, cz - 1) + occl(cx - 1, cz) + occl(cx, cz)))];
    for (let z = 4; z <= 35; z++) for (let x = 6; x <= 33; x++) {
      const x0 = x * C, x1 = (x + 1) * C, z0 = z * C, z1 = (z + 1) * C;
      B.wquad('arenaFloor', [x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [0, 1, 0], 256,
        [cornerAO(x, z), cornerAO(x + 1, z), cornerAO(x + 1, z + 1), cornerAO(x, z + 1)]);
    }

    // 标志性「红线」中轴地面条纹 + 双方前缘安全线
    const midZ = 20 * C;
    B.box('redPaint', [xMin + 2, -0.5, midZ - 8], [xMax - 2, 0.45, midZ + 8], { color: 1.0, uv: 128 });
    B.box('redPaint', [xMin + 2, -0.5, 11 * C - 3], [xMax - 2, 0.35, 11 * C + 3], { color: 0.82, uv: 128 });
    B.box('redPaint', [xMin + 2, -0.5, 29 * C - 3], [xMax - 2, 0.35, 29 * C + 3], { color: 0.82, uv: 128 });
    // 两侧通道边界暗红线条
    B.box('redPaint', [10 * C + 2, -0.5, zMin + 4], [10 * C + 6, 0.32, zMax - 4], { color: 0.58, uv: 128 });
    B.box('redPaint', [30 * C - 6, -0.5, zMin + 4], [30 * C - 2, 0.32, zMax - 4], { color: 0.58, uv: 128 });

    // 四面工业风高对比围墙（深灰护墙板 + 鲜红腰线 + 明亮冷灰水泥上部，突出人物轮廓）
    const thick = 32;
    const addArenaWall = (mn, mx, nx, nz) => {
      const yBase = 56, yRed0 = 86, yRed1 = 100;
      const wallBoxes = [
        { k: 'arenaWallDark', y0: 0, y1: yBase, c: 0.92 },
        { k: 'arenaWall', y0: yBase, y1: yRed0, c: 0.98 },
        { k: 'redPaint', y0: yRed0, y1: yRed1, c: 1.0 },
        { k: 'arenaWall', y0: yRed1, y1: wallTop - 10, c: 0.96 },
        { k: 'metal', y0: wallTop - 10, y1: wallTop + 6, c: 0.72 },
      ];
      for (const wb of wallBoxes) {
        const inset = wb.k === 'redPaint' ? 2.5 : wb.k === 'metal' ? 6 : 0;
        const x0 = mn[0] - (nx < 0 ? inset : 0), x1 = mx[0] + (nx > 0 ? inset : 0);
        const z0 = mn[2] - (nz < 0 ? inset : 0), z1 = mx[2] + (nz > 0 ? inset : 0);
        B.box(wb.k, [x0, wb.y0, z0], [x1, wb.y1, z1], { uv: 256, ao: wb.y0 === 0 ? 0 : null, color: wb.c, bottom: wb.k === 'metal' });
      }
    };
    addArenaWall([xMin, 0, zMin - thick], [xMax, wallTop, zMin], 0, 1);  // 北墙（CT 后方）
    addArenaWall([xMin, 0, zMax], [xMax, wallTop, zMax + thick], 0, -1); // 南墙（T 后方）
    addArenaWall([xMin - thick, 0, zMin - thick], [xMin, wallTop, zMax + thick], 1, 0); // 西墙
    addArenaWall([xMax, 0, zMin - thick], [xMax + thick, wallTop, zMax + thick], -1, 0); // 东墙

    // 侧墙钢立柱与露天顶棚钢桁架（自然阳光投射利落建筑阴影，保持高通透亮度）
    for (let z = 6; z <= 34; z += 4) {
      const pz = z * C;
      B.box('metal', [xMin, 0, pz - 7], [xMin + 12, wallTop - 8, pz + 7], { uv: 96, ao: 0, color: 0.56 });
      B.box('metal', [xMax - 12, 0, pz - 7], [xMax, wallTop - 8, pz + 7], { uv: 96, ao: 0, color: 0.56 });
      if (z >= 10 && z <= 30 && (z - 10) % 5 === 0) {
        B.box('metal', [xMin, wallTop - 16, pz - 6], [xMax, wallTop - 2, pz + 6], { uv: 96, bottom: true, color: 0.48 });
      }
    }
    // 中轴两侧醒目红色钢梁柱
    B.box('redPaint', [xMin + 1, 0, midZ - 10], [xMin + 15, wallTop - 8, midZ + 10], { uv: 96, ao: 0, color: 0.96 });
    B.box('redPaint', [xMax - 15, 0, midZ - 10], [xMax - 1, wallTop - 8, midZ + 10], { uv: 96, ao: 0, color: 0.96 });

    // 对称战术掩体箱（木箱可穿透，深灰钢箱带红线腰带为实心掩体）
    for (const c of this.crates) {
      const ins = c.h <= 62 ? 2 : 3;
      const mn = [c.x0 * C + ins, 0, c.z0 * C + ins], mx = [(c.x1 + 1) * C - ins, c.h, (c.z1 + 1) * C - ins];
      world.add(mn, mx, c.mat === 'redCrate' ? 'metal' : 'wood', { pen: c.mat !== 'redCrate' });
      if (c.mat === 'redCrate') {
        B.box('redCrate', mn, mx, { uv: 96, ao: 0, color: 0.92 });
        B.box('metal', [mn[0] - 1.2, mx[1] - 4, mn[2] - 1.2], [mx[0] + 1.2, mx[1] + 0.6, mx[2] + 1.2], { uv: 64, color: 0.56 });
        if (c.h >= 90) {
          B.box('redPaint', [mn[0] - 1.4, 72, mn[2] - 1.4], [mx[0] + 1.4, 82, mx[2] + 1.4], { uv: 64, color: 1.0 });
        } else {
          B.box('redPaint', [mn[0] - 1.2, mx[1] - 10, mn[2] - 1.2], [mx[0] + 1.2, mx[1] - 5, mx[2] + 1.2], { uv: 64, color: 0.95 });
        }
      } else {
        for (let z = c.z0; z <= c.z1; z++) for (let x = c.x0; x <= c.x1; x++) {
          const layers = c.h >= 90 ? 2 : 1;
          const lh = c.h / layers;
          for (let k = 0; k < layers; k++) {
            const sh = k > 0 ? 3 : 0;
            const a = [x * C + ins + sh, k * lh, z * C + ins + sh];
            const b = [(x + 1) * C - ins - sh, (k + 1) * lh, (z + 1) * C - ins - sh];
            this.addDetailedCrate(B, a, b, k === 0 ? 0 : null, 0.95 + (hash(x, z, k) - 0.5) * 0.08);
          }
        }
      }
    }

    // 柔和地面工业纹理贴花（避免纯色单调）
    const grime = [grimeDecal(11, [35, 38, 44]), grimeDecal(12, [65, 68, 74])];
    const dLists = new Map();
    const tmpObj = new THREE.Object3D();
    for (let k = 0; k < 28; k++) {
      const tex = grime[k % grime.length];
      let list = dLists.get(tex);
      if (!list) dLists.set(tex, list = { P: [], N: [], U: [] });
      const s = 140 + r() * 180;
      const g = new THREE.PlaneGeometry(s, s);
      const px = xMin + 120 + r() * (xMax - xMin - 240);
      const pz = zMin + 120 + r() * (zMax - zMin - 240);
      tmpObj.position.set(px, 0.28, pz); tmpObj.rotation.set(-Math.PI / 2, 0, r() * 6.28); tmpObj.updateMatrix();
      g.applyMatrix4(tmpObj.matrix);
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, idx = g.index.array;
      for (let i = 0; i < idx.length; i++) {
        const vi = idx[i];
        list.P.push(p.getX(vi), p.getY(vi), p.getZ(vi));
        list.N.push(n.getX(vi), n.getY(vi), n.getZ(vi));
        list.U.push(u.getX(vi), u.getY(vi));
      }
      g.dispose();
    }
    for (const [tex, d] of dLists) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(d.U, 2));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 }));
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.userData.disposeMat = true;
      this.group.add(m);
    }
  }

  decorEdge(B, x, z, dx, dz, ax, az, bx, bz, g, top, flat) {
    (this.exposedEdges || (this.exposedEdges = [])).push({ ax, az, bx, bz, dx, dz, g, top });
    const h1 = hash(x, z, dx * 3 + dz * 7 + 11);
    const along = dx ? [0, 0, 1] : [1, 0, 0];
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    const free = top - g;
    const P = (u, y, d) => [cx + along[0] * u + dx * d, y, cz + along[2] * u + dz * d];
    const bx3 = (k, u0, u1, y0, y1, d0, d1, o) => {
      const a = P(u0, y0, d0), b = P(u1, y1, d1);
      B.box(k, [Math.min(a[0], b[0]), y0, Math.min(a[2], b[2])], [Math.max(a[0], b[0]), y1, Math.max(a[2], b[2])], o);
    };
    if (h1 < 0.2 && free > 200) {
      const wy = g + 150 + hash(x, z, 5) * 40, ww = 30, wh = 46;
      bx3('dark', -ww / 2, ww / 2, wy - wh / 2, wy + wh / 2, 0, 0.6);
      bx3('trim', -ww / 2 - 4, ww / 2 + 4, wy - wh / 2 - 6, wy - wh / 2, 0, 6, { uv: 64, bottom: true, color: 0.9 });
      bx3('trim', -ww / 2 - 4, ww / 2 + 4, wy + wh / 2, wy + wh / 2 + 5, 0, 3, { uv: 64, bottom: true, color: 0.9 });
      bx3('trim', -ww / 2 - 4, -ww / 2, wy - wh / 2, wy + wh / 2, 0, 2.5, { uv: 64 });
      bx3('trim', ww / 2, ww / 2 + 4, wy - wh / 2, wy + wh / 2, 0, 2.5, { uv: 64 });
      if (hash(x, z, 6) < 0.6) {
        bx3('woodDoor', -ww / 2 - 18, -ww / 2 - 3, wy - wh / 2, wy + wh / 2, 1, 3, { uv: 64 });
        bx3('woodDoor', ww / 2 + 3, ww / 2 + 18, wy - wh / 2, wy + wh / 2, 1, 3, { uv: 64 });
      } else for (let k = 0; k < 3; k++) bx3('dark', -ww / 2 + 6 + k * 9, -ww / 2 + 8 + k * 9, wy - wh / 2, wy + wh / 2, 0.6, 2.5);
      if (hash(x, z, 8) < 0.35) {
        const m = new THREE.Matrix4();
        const geo = new THREE.PlaneGeometry(ww + 20, 34);
        m.makeRotationY(Math.atan2(dx, dz));
        m.multiply(new THREE.Matrix4().makeRotationX(-0.9));
        m.setPosition(cx + dx * 13, wy + wh / 2 + 18, cz + dz * 13);
        B.geo(hash(x, z, 9) < 0.5 ? 'cloth' : 'cloth2', geo, m, 0.9);
      }
    } else if (h1 < 0.32 && free > 180) {
      for (let u = -24; u <= 24; u += 24) bx3('beam', u - 4, u + 4, top - 38, top - 30, 0, 14, { uv: 32, bottom: true, color: 0.85 });
    } else if (h1 < 0.40 && flat && free > 170) {
      bx3('woodDoor', -20, 20, g, g + 104, 0, 1.5, { uv: 96, ao: g });
      bx3('trim', -26, 26, g + 104, g + 114, 0, 4, { uv: 64, bottom: true });
      bx3('trim', -26, -20, g, g + 104, 0, 3, { uv: 64 });
      bx3('trim', 20, 26, g, g + 104, 0, 3, { uv: 64 });
    } else if (h1 < 0.45 && free > 150) {
      const m = new THREE.Matrix4().makeTranslation(cx + along[0] * 22 + dx * 4, (g + top) / 2, cz + along[2] * 22 + dz * 4);
      B.geo('metal', new THREE.CylinderGeometry(2.2, 2.2, top - g - 4, 8), m, 0.7);
    } else if (h1 < 0.54 && free > 165) {
      // CS2 沙城墙面空调外机（金属机身 + 散热格栅 + 底部三角支架）
      const ay = g + 126 + hash(x, z, 13) * 32;
      bx3('metal', -16, 16, ay, ay + 24, 0, 14, { uv: 64, bottom: true, color: 0.88 });
      bx3('dark', -11, 5, ay + 3, ay + 21, 13.5, 14.8, { uv: 32 });
      bx3('metal', 7, 13, ay + 3, ay + 21, 13.5, 14.5, { uv: 32, color: 0.65 });
      bx3('metal', -12, -9, ay - 6, ay, 0, 13, { uv: 32, color: 0.48 });
      bx3('metal', 9, 12, ay - 6, ay, 0, 13, { uv: 32, color: 0.48 });
    } else if (h1 < 0.62 && flat && free > 180) {
      // 石材转角壁柱 / 扶壁立体层次，破除整面平砖盒感
      bx3('sandstoneDark', -30, -22, g, top - 16, 0, 6, { uv: 192, ao: g, color: 0.86 });
      bx3('trim', -31, -21, top - 20, top - 12, 0, 8, { uv: 96, bottom: true, color: 0.90 });
    }
  }

  addWires(scene, r) {
    const pts = [];
    for (let k = 0; k < 400 && pts.length < 60; k++) {
      const x = Math.floor(r() * this.W), z = Math.floor(r() * this.H);
      if (!this.isFloor(x, z) || this.ceil[this.idx(x, z)] > 0) continue;
      const horiz = r() < 0.5;
      let a = 0, b = 0;
      while (this.isFloor(x + (horiz ? -a - 1 : 0), z + (horiz ? 0 : -a - 1)) && a < 12) a++;
      while (this.isFloor(x + (horiz ? b + 1 : 0), z + (horiz ? 0 : b + 1)) && b < 12) b++;
      const span = a + b + 1; if (span < 2 || span > 10) continue;
      const wa = horiz ? [x - a, z] : [x, z - a], wb = horiz ? [x + b, z] : [x, z + b];
      const p0 = horiz ? [wa[0] * C, 0, (z + r()) * C] : [(x + r()) * C, 0, wa[1] * C];
      const p1 = horiz ? [(wb[0] + 1) * C, 0, (z + r()) * C] : [(x + r()) * C, 0, (wb[1] + 1) * C];
      const hA = this.wallH[this.idx(horiz ? x - a - 1 : x, horiz ? z : z - a - 1)] || 300, hB = this.wallH[this.idx(horiz ? x + b + 1 : x, horiz ? z : z + b + 1)] || 300;
      const y = Math.min(hA, hB) - 40 - r() * 40;
      const sag = 14 + span * 5;
      for (let s = 0; s < 12; s++) {
        const t0 = s / 12, t1 = (s + 1) / 12;
        const f = t => [p0[0] + (p1[0] - p0[0]) * t, y - sag * 4 * t * (1 - t), p0[2] + (p1[2] - p0[2]) * t];
        pts.push(...f(t0), ...f(t1));
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1c1812 }));
    line.userData.disposeMat = true;
    scene.add(line);
  }

  // 3D 立体木箱渲染（内缩箱体 + 4 根凸出木角柱 + 上下木框梁 + 钢包角片），不改变物理碰撞箱
  addDetailedCrate(B, mn, mx, ao, color = 1.0) {
    const [x0, y0, z0] = mn, [x1, y1, z1] = mx;
    const h = y1 - y0;
    const r = Math.min(2.0, (x1 - x0) * 0.05, (z1 - z0) * 0.05, h * 0.08);
    // 略微内缩的核心板面（保留木箱纹理贴合）
    B.box('crate', [x0 + r * 0.55, y0 + r * 0.3, z0 + r * 0.55], [x1 - r * 0.55, y1 - r * 0.3, z1 - r * 0.55], { fit: true, ao, color });
    // 上下凸出横梁边框
    const railH = Math.min(3.4, h * 0.14);
    B.box('wood', [x0, y0, z0], [x1, y0 + railH, z1], { uv: 96, ao, color: color * 0.88 });
    B.box('wood', [x0, y1 - railH, z0], [x1, y1, z1], { uv: 96, color: color * 0.96 });
    // 四角立体立柱 + 钢制包角片
    const pw = Math.min(3.8, (x1 - x0) * 0.12);
    for (const [cx, cz] of [[x0, z0], [x1 - pw, z0], [x0, z1 - pw], [x1 - pw, z1 - pw]]) {
      B.box('wood', [cx, y0 + railH, cz], [cx + pw, y1 - railH, cz + pw], { uv: 96, color: color * 0.90 });
      B.box('metal', [cx - 0.3, y1 - 3.6, cz - 0.3], [cx + pw + 0.3, y1 + 0.2, cz + pw + 0.3], { uv: 48, color: 0.52 });
    }
  }

  buildProp(B, world, p, r) {
    const cx = (p.x + 0.5) * C, cz = (p.z + 0.5) * C;
    const pi = this.idx(p.x, p.z);
    const fy = (p.upper && this.bridge[pi]) ? this.bridgeTop(pi) : this.floorH[pi];
    const M4 = () => new THREE.Matrix4();
    if (p.type === 'barrels') {
      const n = 2 + Math.floor(hash(p.x, p.z) * 2);
      for (let k = 0; k < n; k++) {
        const a = k * 2.2 + hash(p.x, p.z, 1) * 6, d = k ? 16 : 0;
        const bx = cx + Math.cos(a) * d, bz = cz + Math.sin(a) * d;
        const m = M4().makeTranslation(bx, fy + 22, bz);
        B.geo(k % 2 ? 'barrel2' : 'barrel', new THREE.CylinderGeometry(11, 11, 44, 16), m, y => 0.58 + 0.42 * smoothstep(fy, fy + 30, y));
        for (const yy of [1.2, 14, 30, 42.8]) B.geo('metal', new THREE.TorusGeometry(11.15, yy < 2 || yy > 42 ? 1.15 : 0.85, 5, 16).rotateX(Math.PI / 2), M4().makeTranslation(bx, fy + yy, bz), yy < 2 || yy > 42 ? 0.52 : 0.62);
        // 顶部内凹深色盖面与加油口盖帽
        B.geo('dark', new THREE.CylinderGeometry(9.8, 9.8, 1.0, 14), M4().makeTranslation(bx, fy + 43.2, bz), 0.72);
        B.geo('metal', new THREE.CylinderGeometry(1.6, 1.6, 2.0, 8), M4().makeTranslation(bx + 4.5, fy + 44.0, bz + 2), 0.65);
        world.add([bx - 11, fy, bz - 11], [bx + 11, fy + 44, bz + 11], 'metal');
      }
    } else if (p.type === 'palm') {
      const lean = [(hash(p.x, p.z) - 0.5) * 30, (hash(p.x, p.z, 2) - 0.5) * 30];
      const hgt = 300 + hash(p.x, p.z, 3) * 120;
      let prev = [cx, fy, cz];
      for (let s = 0; s < 8; s++) {
        const t = (s + 1) / 8;
        const nx = cx + lean[0] * t * t, nz = cz + lean[1] * t * t, ny = fy + hgt * t;
        const len = Math.hypot(nx - prev[0], ny - prev[1], nz - prev[2]);
        const geo = new THREE.CylinderGeometry(6.5 - t * 2.5, 7.5 - t * 2.5, len, 8);
        const m = M4().lookAt(new THREE.Vector3(...prev), new THREE.Vector3(nx, ny, nz), new THREE.Vector3(0, 0, 1));
        m.multiply(M4().makeRotationX(Math.PI / 2));
        m.setPosition((prev[0] + nx) / 2, (prev[1] + ny) / 2, (prev[2] + nz) / 2);
        B.geo('bark', geo, m, s === 0 ? 0.7 : 1);
        prev = [nx, ny, nz];
      }
      const top = new THREE.Vector3(...prev);
      for (let k = 0; k < 11; k++) {
        const a = k / 11 * Math.PI * 2 + hash(p.x, p.z, k) * 0.4;
        B.geo('foliage', frondGeometry(110 + hash(p.x, p.z, k + 20) * 40, 0.35 + hash(p.x, p.z, k + 40) * 0.4), M4().makeRotationY(a).setPosition(top), 1);
      }
      world.add([cx - 7, fy, cz - 7], [cx + 7, fy + 200, cz + 7], 'wood', { noRay: true });
    } else if (p.type === 'sandbags') {
      for (let row = 0; row < 3; row++) for (let k = 0; k < 4 - row; k++) {
        const m = M4().makeScale(14, 6, 9).premultiply(M4().makeTranslation(cx - 22 + k * 15 + row * 7, fy + 6 + row * 11, cz));
        B.geo('sandbag', new THREE.SphereGeometry(1, 10, 6), m, 0.85);
      }
      world.add([cx - 30, fy, cz - 10], [cx + 30, fy + 34, cz + 10], 'sand');
    } else if (p.type === 'car') {
      // CS2 沙城废旧轿车（保留原有物理 AABB，升级为斜引擎盖 + 四支柱 + 前后挡风玻璃 + 保险杠 + 前后灯 + 轮毂）
      const x0 = p.x * C + 10, z0 = p.z * C + 14, x1 = (p.x + 2) * C - 10, z1 = (p.z + 2) * C - 14;
      const yb = fy + 13;
      const czMid = (z0 + z1) * 0.5;
      // 车身主体与微斜引擎盖
      B.box('barrel', [x0, yb, z0 + 1], [x1, yb + 24, z1 - 1], { uv: 96, ao: yb, color: 0.78 });
      B.box('barrel', [x1 - 36, yb + 23, z0 + 3], [x1 - 3, yb + 27, z1 - 3], { uv: 96, color: 0.84 });
      B.box('barrel', [x0 + 3, yb + 23, z0 + 3], [x0 + 24, yb + 26, z1 - 3], { uv: 96, color: 0.80 });
      // 前后金属保险杠
      B.box('metal', [x0 - 2.5, yb - 1, z0 + 2], [x0 + 3, yb + 7, z1 - 2], { uv: 64, color: 0.52 });
      B.box('metal', [x1 - 3, yb - 1, z0 + 2], [x1 + 2.5, yb + 7, z1 - 2], { uv: 64, color: 0.52 });
      // 车头灯与车尾灯
      for (const lz of [z0 + 10, z1 - 10]) {
        B.box('trim', [x1 - 1, yb + 12, lz - 6], [x1 + 1.2, yb + 19, lz + 6], { uv: 32, color: 0.92 });
        B.box('redPaint', [x0 - 1.2, yb + 12, lz - 7], [x0 + 1, yb + 19, lz + 7], { uv: 32, color: 0.88 });
      }
      // 车厢深色玻璃内芯 + 车顶面板 + 四根斜向 A/C 柱
      const cx0 = x0 + 22, cx1 = x1 - 32;
      B.box('dark', [cx0 + 6, yb + 25, z0 + 6], [cx1 - 6, yb + 49, z1 - 6], { uv: 64 });
      B.box('barrel', [cx0 + 8, yb + 49, z0 + 5], [cx1 - 8, yb + 53, z1 - 5], { uv: 96, color: 0.72 });
      for (const sz of [z0 + 6.5, z1 - 6.5]) {
        // 前风挡斜 A 柱
        const mA = M4().makeRotationZ(0.42).setPosition(cx1 - 3, yb + 37, sz);
        B.geo('barrel', new THREE.BoxGeometry(3.2, 26, 3.2), mA, 0.72);
        // 后窗斜 C 柱
        const mC = M4().makeRotationZ(-0.36).setPosition(cx0 + 3, yb + 37, sz);
        B.geo('barrel', new THREE.BoxGeometry(3.6, 26, 3.2), mC, 0.72);
        // 中 B 柱
        B.box('barrel', [(cx0 + cx1) * 0.5 - 1.4, yb + 24, sz - 1.4], [(cx0 + cx1) * 0.5 + 1.4, yb + 50, sz + 1.4], { uv: 64, color: 0.70 });
      }
      // 四只橡胶轮胎 + 金属轮毂
      for (const [wx, wz] of [[x0 + 18, z0], [x1 - 18, z0], [x0 + 18, z1], [x1 - 18, z1]]) {
        const sgn = wz < czMid ? -1 : 1;
        B.geo('dark', new THREE.CylinderGeometry(13, 13, 8.5, 14).rotateX(Math.PI / 2), M4().makeTranslation(wx, fy + 12.5, wz), 0.58);
        B.geo('metal', new THREE.CylinderGeometry(7.2, 7.2, 9.2, 10).rotateX(Math.PI / 2), M4().makeTranslation(wx, fy + 12.5, wz + sgn * 0.2), 0.72);
      }
      world.add([x0, fy, z0 - 4], [x1, yb + 54, z1 + 4], 'metal');
    }
  }

  // ==================================================================
  //  双层立体 A* 导航（支持 A 小高架桥上层 y=+64 与警家桥洞下层 y=-48 独立通行）
  // ==================================================================
  // 门扇 AABB 精确碰撞检测（2D Slab 方法，按 layer 区分上下层门扇），供 A* 与 clearLine 避开所有木门门扇
  pointInDoor(cx, cz, pad = 16, layer = 0) {
    const px = (cx + 0.5) * C, pz = (cz + 0.5) * C;
    const doors = this.doorObstacles;
    if (!doors || !doors.length) return false;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if ((d.layer ?? 0) !== layer) continue;
      if (px > d.mn[0] - pad && px < d.mx[0] + pad && pz > d.mn[2] - pad && pz < d.mx[2] + pad) return true;
    }
    return false;
  }

  segmentHitsDoors(ax, az, bx, bz, pad = 18, layer = 0) {
    const doors = this.doorObstacles;
    if (!doors || !doors.length) return false;
    const dx = bx - ax, dz = bz - az;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if ((d.layer ?? 0) !== layer) continue;
      const x0 = d.mn[0] - pad, x1 = d.mx[0] + pad;
      const z0 = d.mn[2] - pad, z1 = d.mx[2] + pad;
      let tmin = 0, tmax = 1;
      if (Math.abs(dx) < 1e-6) {
        if (ax < x0 || ax > x1) continue;
      } else {
        let tx1 = (x0 - ax) / dx, tx2 = (x1 - ax) / dx;
        if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
        tmin = Math.max(tmin, tx1); tmax = Math.min(tmax, tx2);
        if (tmin > tmax) continue;
      }
      if (Math.abs(dz) < 1e-6) {
        if (az < z0 || az > z1) continue;
      } else {
        let tz1 = (z0 - az) / dz, tz2 = (z1 - az) / dz;
        if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
        tmin = Math.max(tmin, tz1); tmax = Math.min(tmax, tz2);
        if (tmin > tmax) continue;
      }
      return true;
    }
    return false;
  }

  canStep(ax, az, bx, bz) {
    if (!this.walkable(ax, az, 0) || !this.walkable(bx, bz, 0)) return false;
    if (this.pointInDoor(bx, bz, 8, 0)) return false;
    if (this.segmentHitsDoors((ax + 0.5) * C, (az + 0.5) * C, (bx + 0.5) * C, (bz + 0.5) * C, 8, 0)) return false;
    const ia = this.idx(ax, az), ib = this.idx(bx, bz);
    const ra = this.rampId[ia], rb = this.rampId[ib];
    if (ra >= 0 && ra === rb) return true;
    const ex = (ax + bx + 1) / 2 * C, ez = (az + bz + 1) / 2 * C;
    const ha = this.groundAt(ex - (bx - ax) * 0.5, ez - (bz - az) * 0.5);
    const hb = this.groundAt(ex + (bx - ax) * 0.5, ez + (bz - az) * 0.5);
    if (ra >= 0 || rb >= 0) { const dh = hb - ha; return dh <= 18 && dh >= -52; }
    const dh = this.floorH[ib] - this.floorH[ia];
    return dh <= 18 && dh >= -52;
  }

  nodeWalkable(x, z, layer) {
    return this.walkable(x, z, layer);
  }

  nodeEdgeH(x, z, layer, ex, ez) {
    if (layer === 1) return this.upperGroundAt(ex, ez);
    return this.groundAt(ex, ez);
  }

  canStepNode(ax, az, al, bx, bz, bl) {
    if (!this.nodeWalkable(ax, az, al) || !this.nodeWalkable(bx, bz, bl)) return false;
    const ia = this.idx(ax, az), ib = this.idx(bx, bz);
    if (al === 1 && bl === 0) {
      const axis = this.bridgeAxis[ia];
      if (axis === 1 && ax !== bx) return false;
      if (axis === 2 && az !== bz) return false;
      if (this.pointInDoor(bx, bz, 8, 0)) return false;
      const ex = (ax + bx + 1) / 2 * C, ez = (az + bz + 1) / 2 * C;
      const ha = this.upperGroundAt(ex - (bx - ax) * 0.5, ez - (bz - az) * 0.5);
      const hb = this.groundAt(ex + (bx - ax) * 0.5, ez + (bz - az) * 0.5);
      const dh = hb - ha;
      const maxDrop = this.bridgeDrop[ia] >= 2 ? -256 : this.bridgeDrop[ia] === 1 ? -96 : -18;
      return dh <= 18 && dh >= maxDrop;
    }
    if (al === 0 && bl === 1) {
      const axis = this.bridgeAxis[ib];
      if (axis === 1 && ax !== bx) return false;
      if (axis === 2 && az !== bz) return false;
      if (this.pointInDoor(bx, bz, 8, 1)) return false;
      const ex = (ax + bx + 1) / 2 * C, ez = (az + bz + 1) / 2 * C;
      const ha = this.groundAt(ex - (bx - ax) * 0.5, ez - (bz - az) * 0.5);
      const hb = this.upperGroundAt(ex + (bx - ax) * 0.5, ez + (bz - az) * 0.5);
      return Math.abs(hb - ha) <= 18;
    }
    if (al === 1 && bl === 1) {
      if (this.pointInDoor(bx, bz, 8, 1)) return false;
      if (this.segmentHitsDoors((ax + 0.5) * C, (az + 0.5) * C, (bx + 0.5) * C, (bz + 0.5) * C, 8, 1)) return false;
      const ra = this.upperRampId[ia], rb = this.upperRampId[ib];
      if (ra >= 0 && ra === rb) return true;
      const ex = (ax + bx + 1) / 2 * C, ez = (az + bz + 1) / 2 * C;
      const ha = this.upperGroundAt(ex - (bx - ax) * 0.5, ez - (bz - az) * 0.5);
      const hb = this.upperGroundAt(ex + (bx - ax) * 0.5, ez + (bz - az) * 0.5);
      const dh = hb - ha;
      const maxDrop = this.bridgeDrop[ia] >= 2 ? -256 : this.bridgeDrop[ia] === 1 ? -96 : -52;
      return dh <= 18 && dh >= maxDrop;
    }
    return this.canStep(ax, az, bx, bz);
  }

  buildNavGraph() {
    const mw = this.W, mh = this.H;
    const N = mw * mh, N2 = N * 2;
    const nb = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    const wpCache0 = new Float32Array(N);
    const wpCache1 = new Float32Array(N);
    for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
      const i = z * mw + x;
      wpCache0[i] = this.wallPenalty(x, z, 0);
      if (this.bridge[i]) wpCache1[i] = this.wallPenalty(x, z, 1);
    }
    const adj = Array.from({ length: N2 }, () => []);
    for (let cl = 0; cl < 2; cl++) {
      for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
        if (!this.nodeWalkable(x, z, cl)) continue;
        const cur = cl * N + z * mw + x;
        const list = adj[cur];
        for (let k = 0; k < 8; k++) {
          const dx = nb[k][0], dz = nb[k][1], cost = nb[k][2];
          const nx = x + dx, nz = z + dz;
          if (!this.inside(nx, nz)) continue;
          const ni0 = nz * mw + nx;
          const maxL = this.bridge[ni0] ? 2 : 1;
          for (let nl = 0; nl < maxL; nl++) {
            if (!this.canStepNode(x, z, cl, nx, nz, nl)) continue;
            if (dx && dz) {
              const ok1 = this.canStepNode(x, z, cl, x + dx, z, cl) || (this.bridge[z * mw + x + dx] && this.canStepNode(x, z, cl, x + dx, z, nl));
              const ok2 = this.canStepNode(x, z, cl, x, z + dz, cl) || (this.bridge[(z + dz) * mw + x] && this.canStepNode(x, z, cl, x, z + dz, nl));
              if (!ok1 || !ok2) continue;
            }
            const pen = nl === 1
              ? (this.id === 'sandline' ? ((nx === 43 || nx === 46) ? 0.45 : 0.1) : Math.min(0.6, wpCache1[ni0] * 0.35 + 0.05))
              : wpCache0[ni0];
            list.push([nl * N + ni0, cost + pen]);
          }
        }
      }
    }
    // 显式跨层连接（Nuke 管道单向跳落、三楼梯子/台阶、双层叠加楼梯等）
    const linkMask = new Uint8Array(N2);
    if (Array.isArray(this.navLinks) && this.navLinks.length) {
      for (const lk of this.navLinks) {
        if (!lk || !this.inside(lk.ax, lk.az) || !this.inside(lk.bx, lk.bz)) continue;
        const al = lk.al ? 1 : 0, bl = lk.bl ? 1 : 0;
        if (!this.nodeWalkable(lk.ax, lk.az, al) || !this.nodeWalkable(lk.bx, lk.bz, bl)) continue;
        const aNode = al * N + lk.az * mw + lk.ax;
        const bNode = bl * N + lk.bz * mw + lk.bx;
        const c = Number.isFinite(lk.cost) && lk.cost > 0 ? lk.cost : Math.max(1.2, Math.hypot(lk.bx - lk.ax, lk.bz - lk.az) + 0.5);
        adj[aNode].push([bNode, c]);
        linkMask[aNode] = 1;
        linkMask[bNode] = 1;
        if (!lk.oneWay) adj[bNode].push([aNode, c]);
      }
    }
    this._navLinkMask = linkMask;

    const off = new Int32Array(N2 + 1);
    let totalEdges = 0;
    for (let i = 0; i < N2; i++) totalEdges += adj[i].length;
    const navNb = new Int32Array(totalEdges);
    const navCost = new Float32Array(totalEdges);
    let pos = 0;
    for (let i = 0; i < N2; i++) {
      off[i] = pos;
      const list = adj[i];
      for (let j = 0; j < list.length; j++) {
        navNb[pos] = list[j][0];
        navCost[pos] = list[j][1];
        pos++;
      }
    }
    off[N2] = pos;
    this._navOff = off;
    this._navNb = navNb;
    this._navCost = navCost;
  }

  findPath(sx, sz, gx, gz, sy = null, gy = null) {
    if (this.isValveMap) return this.valveNav.findPath(sx, sz, gx, gz, sy, gy, this._world);
    const mw = this.W, mh = this.H;
    const N = mw * mh, N2 = N * 2;
    let ax = Math.max(0, Math.min(mw - 1, Math.floor(sx / C)));
    let az = Math.max(0, Math.min(mh - 1, Math.floor(sz / C)));
    let bx = Math.max(0, Math.min(mw - 1, Math.floor(gx / C)));
    let bz = Math.max(0, Math.min(mh - 1, Math.floor(gz / C)));
    let startLayer = this.isUpperBridgeY(az * mw + ax, sy) ? 1 : 0;
    let goalLayer = this.isUpperBridgeY(bz * mw + bx, gy) ? 1 : 0;
    if (!this.nodeWalkable(ax, az, startLayer)) {
      if ((sy === null || sy === undefined) && this.nodeWalkable(ax, az, 1 - startLayer)) {
        startLayer = 1 - startLayer;
      } else {
        const n = this.nearestWalkable(ax, az, startLayer);
        if (n) { ax = n[0]; az = n[1]; }
        else {
          const n2 = this.nearestWalkable(ax, az, 1 - startLayer);
          if (!n2) return null;
          ax = n2[0]; az = n2[1]; startLayer = 1 - startLayer;
        }
      }
    }
    if (!this.nodeWalkable(bx, bz, goalLayer)) {
      if ((gy === null || gy === undefined) && this.nodeWalkable(bx, bz, 1 - goalLayer)) {
        goalLayer = 1 - goalLayer;
      } else {
        const n = this.nearestWalkable(bx, bz, goalLayer);
        if (n) { bx = n[0]; bz = n[1]; }
        else {
          const n2 = this.nearestWalkable(bx, bz, 1 - goalLayer);
          if (!n2) return null;
          bx = n2[0]; bz = n2[1]; goalLayer = 1 - goalLayer;
        }
      }
    }

    // 邮票式 O(访问节点数) 初始化，替代每次清零 10,368 元素的 fill()
    const g = this._g || (this._g = new Float32Array(N2));
    const f = this._f || (this._f = new Float32Array(N2));
    const from = this._from || (this._from = new Int32Array(N2));
    const vis = this._visStamp || (this._visStamp = new Uint32Array(N2));
    const cls = this._closedStamp || (this._closedStamp = new Uint32Array(N2));
    const stamp = (this._pathStamp = ((this._pathStamp || 0) + 1) >>> 0);
    if (stamp === 0) { vis.fill(0); cls.fill(0); this._pathStamp = 1; }
    const S = this._pathStamp;

    const heap = this._heap || (this._heap = new Int32Array(N2));
    let hSize = 0;
    const heapPush = (v) => {
      let i = hSize++;
      const fv = f[v];
      while (i > 0) {
        const p = (i - 1) >> 1;
        const pv = heap[p];
        if (f[pv] <= fv) break;
        heap[i] = pv;
        i = p;
      }
      heap[i] = v;
    };
    const heapPop = () => {
      const top = heap[0];
      const last = heap[--hSize];
      if (hSize > 0) {
        const fl = f[last];
        let i = 0;
        for (;;) {
          const l = (i << 1) + 1, r = l + 1;
          let m = i, fm = fl;
          if (l < hSize && f[heap[l]] < fm) { m = l; fm = f[heap[l]]; }
          if (r < hSize && f[heap[r]] < fm) { m = r; }
          if (m === i) break;
          heap[i] = heap[m];
          i = m;
        }
        heap[i] = last;
      }
      return top;
    };

    const si = startLayer * N + az * mw + ax;
    const gi = goalLayer * N + bz * mw + bx;
    const sdx = Math.abs(bx - ax), sdz = Math.abs(bz - az);
    vis[si] = S; g[si] = 0; f[si] = sdx + sdz - 0.5857864376 * (sdx < sdz ? sdx : sdz); from[si] = -1;
    heapPush(si);

    const navOff = this._navOff, navNb = this._navNb, navCost = this._navCost;
    while (hSize > 0) {
      const cur = heapPop();
      if (cur === gi) break;
      if (cls[cur] === S) continue;
      cls[cur] = S;
      const gCur = g[cur];
      const e0 = navOff[cur], e1 = navOff[cur + 1];
      for (let ei = e0; ei < e1; ei++) {
        const ni = navNb[ei];
        if (cls[ni] === S) continue;
        const ng = gCur + navCost[ei];
        if (vis[ni] !== S || ng < g[ni]) {
          vis[ni] = S;
          g[ni] = ng;
          const base = ni >= N ? ni - N : ni;
          const nx = base % mw, nz = (base / mw) | 0;
          const hx = Math.abs(bx - nx), hz = Math.abs(bz - nz);
          f[ni] = ng + hx + hz - 0.5857864376 * (hx < hz ? hx : hz);
          from[ni] = cur;
          heapPush(ni);
        }
      }
    }
    if (vis[gi] !== S) return null;
    const nodes = []; let c = gi;
    while (c >= 0) { nodes.push(c); if (c === si) break; c = from[c]; }
    nodes.reverse();
    const pts = nodes.map(n => {
      const l = n >= N ? 1 : 0, b = n - l * N;
      return this.cellCenter(b % mw, (b / mw) | 0, l === 1);
    });
    const layers = nodes.map(n => (n >= N ? 1 : 0));
    const nlMask = this._navLinkMask;
    const out = [pts[0]];
    let anchor = 0;
    for (let i = 2; i < pts.length; i++) {
      // 跨桥层或跨 navLink 边界保留精确锚点，避免平滑拉直走出桥边或跳过管道/梯子入口
      const linkTouch = nlMask && (nlMask[nodes[i]] || nlMask[nodes[i - 1]] || nlMask[nodes[anchor]]);
      if (linkTouch || layers[i] !== layers[anchor] || layers[i - 1] !== layers[anchor] || !this.clearLine(pts[anchor], pts[i], layers[anchor])) {
        out.push(pts[i - 1]); anchor = i - 1;
      }
    }
    if (pts.length > 1) out.push(pts[pts.length - 1]);
    if (this.walkable(Math.floor(gx / C), Math.floor(gz / C), goalLayer)) out[out.length - 1] = new THREE.Vector3(gx, out[out.length - 1].y, gz);
    return out;
  }

  wallPenalty(x, z, layer = 0) {
    let p = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!this.walkable(x + dx, z + dz, layer)) p += 0.6;
    return p;
  }

  clearLine(a, b, layer = 0) {
    if (this.segmentHitsDoors(a.x, a.z, b.x, b.z, 8, layer)) return false;
    const d = Math.hypot(b.x - a.x, b.z - a.z); const n = Math.ceil(d / 12);
    const invD = 1 / (d || 1);
    const px = -(b.z - a.z) * invD, pz = (b.x - a.x) * invD;
    let prevX = -1, prevZ = -1;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      for (let oi = 0; oi < 3; oi++) {
        const o = oi === 0 ? 0 : oi === 1 ? 19 : -19;
        const cx = Math.floor((x + px * o) / C);
        const cz = Math.floor((z + pz * o) / C);
        if (!this.walkable(cx, cz, layer)) return false;
        if (oi === 0) {
          if (prevX >= 0 && (prevX !== cx || prevZ !== cz) && !this.canStepNode(prevX, prevZ, layer, cx, cz, layer)) {
            if (!(this.canStepNode(prevX, prevZ, layer, cx, prevZ, layer) && this.canStepNode(cx, prevZ, layer, cx, cz, layer))) return false;
          }
          prevX = cx; prevZ = cz;
        }
      }
    }
    return true;
  }

  nearestWalkable(x, z, layer = 0) {
    for (let rr = 1; rr < 8; rr++) for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) if (this.walkable(x + dx, z + dz, layer)) return [x + dx, z + dz];
    return null;
  }
  randomCellIn(x0, z0, x1, z1, rnd = Math.random, upper = false) {
    const layer = upper ? 1 : 0;
    for (let k = 0; k < 60; k++) {
      const x = x0 + Math.floor(rnd() * (x1 - x0 + 1)), z = z0 + Math.floor(rnd() * (z1 - z0 + 1));
      if (this.walkable(x, z, layer) && this.walkable(x + 1, z, layer) && this.walkable(x - 1, z, layer) && this.walkable(x, z + 1, layer) && this.walkable(x, z - 1, layer)) return this.cellCenter(x, z, upper);
    }
    for (let k = 0; k < 60; k++) {
      const x = x0 + Math.floor(rnd() * (x1 - x0 + 1)), z = z0 + Math.floor(rnd() * (z1 - z0 + 1));
      if (this.walkable(x, z, layer)) return this.cellCenter(x, z, upper);
    }
    return this.cellCenter(x0, z0, upper);
  }

  // 高清雷达底图（默认 px=8；全图总览 px=12；Valve 地图支持 Nuke 上下双层自动切换）
  renderRadar(pxOverride, playerY = null) {
    const px = pxOverride || 8;
    if (this.isValveMap) {
      if (this._mod?.renderRadar) return this._mod.renderRadar(this, px, playerY);
      return renderValveRadar(this, px, playerY, this._mod?.radarTheme);
    }
    const mw = this.W, mh = this.H;
    const c = document.createElement('canvas'); c.width = mw * px; c.height = mh * px;
    const ctx = c.getContext('2d');
    if (this._mod?.renderRadar) return this._mod.renderRadar(this, px);
    if (this.id === 'redline') {
      for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
        const i = this.idx(x, z);
        if (this.type[i] !== FLOOR) continue;
        ctx.fillStyle = 'rgb(122,128,136)';
        ctx.fillRect(x * px, z * px, px + 0.5, px + 0.5);
        if (this.blocked[i]) {
          const isRed = this.crates.some(cr => cr.mat === 'redCrate' && x >= cr.x0 && x <= cr.x1 && z >= cr.z0 && z <= cr.z1);
          ctx.fillStyle = isRed ? 'rgba(42,46,52,0.92)' : 'rgba(130,96,62,0.92)';
          ctx.fillRect(x * px + 0.5, z * px + 0.5, px - 1, px - 1);
          if (isRed) {
            ctx.fillStyle = 'rgba(215,42,42,0.85)';
            ctx.fillRect(x * px + 0.5, z * px + px * 0.42, px - 1, Math.max(1.2, px * 0.16));
          }
        }
      }
      // 标志性红色中轴线
      ctx.fillStyle = 'rgba(225,42,42,0.95)';
      ctx.fillRect(6 * px, 20 * px - Math.max(1.5, px * 0.22), 28 * px, Math.max(3, px * 0.44));
      // 外墙白线轮廓
      ctx.strokeStyle = 'rgba(255,255,255,0.78)'; ctx.lineWidth = Math.max(1.2, px / 4.2);
      ctx.strokeRect(6 * px, 4 * px, 28 * px, 32 * px);
      // 阵营与红线标识
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.round(px * 2.4)}px "Helvetica Neue", Arial`;
      ctx.fillStyle = 'rgba(120,185,255,0.95)'; ctx.fillText('CT', 20 * px, 6.8 * px);
      ctx.fillStyle = 'rgba(245,200,95,0.95)'; ctx.fillText('T', 20 * px, 33.2 * px);
      if (px >= 10) {
        ctx.font = `700 ${Math.round(px * 1.4)}px "PingFang SC", "Helvetica Neue", Arial`;
        ctx.fillStyle = 'rgba(0,0,0,0.8)'; ctx.fillText('红线中轴', 20 * px + 1, 20 * px + 1);
        ctx.fillStyle = 'rgba(255,215,215,0.96)'; ctx.fillText('红线中轴', 20 * px, 20 * px);
        ctx.font = `700 ${Math.round(px * 1.15)}px "PingFang SC", "Helvetica Neue", Arial`;
        for (const [t, lx, lz] of [['左通道', 8.2, 20], ['右通道', 31.8, 20], ['CT前点', 20, 13], ['T前点', 20, 27]]) {
          ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillText(t, lx * px + 1, lz * px + 1);
          ctx.fillStyle = 'rgba(240,244,248,0.92)'; ctx.fillText(t, lx * px, lz * px);
        }
      }
      return c;
    }
    for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
      const i = this.idx(x, z);
      if (this.type[i] !== FLOOR) continue;
      const h = this.floorH[i];
      const l = Math.max(76, Math.min(205, 136 + h * 0.72));
      ctx.fillStyle = this.ceil[i] > 0 ? `rgb(${l * 0.58 | 0},${l * 0.55 | 0},${l * 0.50 | 0})` : `rgb(${l | 0},${l * 0.95 | 0},${l * 0.85 | 0})`;
      ctx.fillRect(x * px, z * px, px + 0.5, px + 0.5);
      if (this.blocked[i]) { ctx.fillStyle = 'rgba(55,44,32,0.85)'; ctx.fillRect(x * px + 0.5, z * px + 0.5, px - 1, px - 1); }
    }
    // 叠加上层 A 小高架桥半透明桥面与护栏线（清晰呈现「警家在 A 小下面」的双层关系）
    ctx.fillStyle = 'rgba(218, 206, 182, 0.72)';
    ctx.fillRect(43 * px, 19 * px, 4 * px, 6 * px);
    ctx.strokeStyle = 'rgba(255, 232, 175, 0.92)';
    ctx.lineWidth = Math.max(1.2, px / 4.5);
    ctx.beginPath();
    ctx.moveTo(43 * px, 19 * px); ctx.lineTo(43 * px, 25 * px);
    ctx.moveTo(47 * px, 19 * px); ctx.lineTo(47 * px, 25 * px);
    ctx.stroke();

    // 悬崖/高台分界线（A 平台悬崖、A 大坑边、A 小栈道边）
    ctx.strokeStyle = 'rgba(40,32,22,0.65)'; ctx.lineWidth = Math.max(1, px / 6);
    ctx.beginPath();
    for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
      const i = this.idx(x, z);
      if (this.type[i] !== FLOOR) continue;
      if (this.isFloor(x + 1, z) && Math.abs(this.floorH[i] - this.floorH[this.idx(x + 1, z)]) > 22) {
        ctx.moveTo((x + 1) * px, z * px); ctx.lineTo((x + 1) * px, (z + 1) * px);
      }
      if (this.isFloor(x, z + 1) && Math.abs(this.floorH[i] - this.floorH[this.idx(x, z + 1)]) > 22) {
        ctx.moveTo(x * px, (z + 1) * px); ctx.lineTo((x + 1) * px, (z + 1) * px);
      }
    }
    ctx.stroke();

    // 外墙白线轮廓
    ctx.strokeStyle = 'rgba(255,255,255,0.68)'; ctx.lineWidth = Math.max(1.1, px / 4.8);
    ctx.beginPath();
    for (let z = 0; z < mh; z++) for (let x = 0; x < mw; x++) {
      if (this.type[this.idx(x, z)] !== FLOOR) continue;
      if (this.isSolid(x + 1, z)) { ctx.moveTo((x + 1) * px, z * px); ctx.lineTo((x + 1) * px, (z + 1) * px); }
      if (this.isSolid(x - 1, z)) { ctx.moveTo(x * px, z * px); ctx.lineTo(x * px, (z + 1) * px); }
      if (this.isSolid(x, z + 1)) { ctx.moveTo(x * px, (z + 1) * px); ctx.lineTo((x + 1) * px, (z + 1) * px); }
      if (this.isSolid(x, z - 1)) { ctx.moveTo(x * px, z * px); ctx.lineTo((x + 1) * px, z * px); }
    }
    ctx.stroke();

    // 包点红框与大字标 + 地标小字（大地图模式下显示关键地名）
    ctx.strokeStyle = 'rgba(235,75,65,0.65)'; ctx.lineWidth = Math.max(1, px / 5);
    ctx.strokeRect(50 * px, 5 * px, 13 * px, 12 * px);
    ctx.strokeRect(5 * px, 5 * px, 13 * px, 15 * px);
    ctx.font = `800 ${Math.round(px * 4.2)}px "Helvetica Neue", Arial`;
    ctx.fillStyle = 'rgba(235,68,56,0.95)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('A', 57 * px, 11 * px);
    ctx.fillText('B', 11.5 * px, 13.5 * px);
    if (px >= 10) {
      ctx.font = `700 ${Math.round(px * 1.15)}px "PingFang SC", "Helvetica Neue", Arial`;
      ctx.fillStyle = 'rgba(255,248,225,0.88)';
      const lbls = [
        ['A大坑', 66, 49.5], ['A大道', 65.5, 31], ['A门', 57, 45.5], ['蓝箱', 56.5, 36.2],
        ['A斜坡', 66.2, 13.5], ['A小道', 46.5, 16.5], ['警家(桥下)', 48.5, 22], ['中路', 33.8, 41],
        ['L位', 28.5, 47.5], ['中门', 33.5, 25.2], ['B门', 21.5, 18.2], ['狗洞', 21.5, 11.5], ['B通', 9.8, 28],
        ['B2', 15, 41], ['B1', 23.5, 28.5], ['后花园', 17.5, 53], ['暗道', 34, 56.5],
        ['匪家', 39, 66],
      ];
      for (const [t, lx, lz] of lbls) {
        ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillText(t, lx * px + 1, lz * px + 1);
        ctx.fillStyle = 'rgba(255,244,214,0.92)'; ctx.fillText(t, lx * px, lz * px);
      }
    }
    return c;
  }
}

class MinHeap {
  constructor(key) { this.a = []; this.k = key; }
  get size() { return this.a.length; }
  push(v) { const a = this.a, k = this.k; a.push(v); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (k[a[p]] <= k[a[i]]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, k = this.k, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (; ;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < a.length && k[a[l]] < k[a[m]]) m = l; if (r < a.length && k[a[r]] < k[a[m]]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
}

function greedy(w, h, pred) {
  const used = new Uint8Array(w * h); const out = [];
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    if (used[z * w + x] || !pred(x, z)) continue;
    let x1 = x; while (x1 + 1 < w && !used[z * w + x1 + 1] && pred(x1 + 1, z)) x1++;
    let z1 = z;
    outer: while (z1 + 1 < h) {
      for (let k = x; k <= x1; k++) if (used[(z1 + 1) * w + k] || !pred(k, z1 + 1)) break outer;
      z1++;
    }
    for (let zz = z; zz <= z1; zz++) for (let k = x; k <= x1; k++) used[zz * w + k] = 1;
    out.push({ x0: x, z0: z, x1, z1 });
  }
  return out;
}

function frondGeometry(len, droop) {
  const P = [], N = [];
  const seg = 10;
  const spine = t => [0, -droop * len * t * t + len * 0.25 * t, len * t];
  for (let s = 0; s < seg; s++) {
    const t0 = s / seg, t1 = (s + 1) / seg;
    const a = spine(t0), b = spine(t1);
    const w = Math.sin(Math.PI * Math.min(1, t0 * 1.2 + 0.1)) * len * 0.18;
    for (const side of [-1, 1]) {
      const tip = [side * w, a[1] - w * 0.6, (a[2] + b[2]) / 2 + w * 0.3];
      P.push(...a, ...b, ...tip);
      N.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(P.length / 3 * 2).fill(0), 2));
  g.translate(0, 0, 0);
  return g;
}

export const boxGeometry = null;
