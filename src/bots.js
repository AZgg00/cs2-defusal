// ======================================================================
//  战术机器人 AI v2：
//  · T 阵营：识别真人队友路线自动抱团跟随 / 破点补枪；全机模式执行 4+1 爆弹、
//    3+2 A大A小同步夹 A、五人抱团 Rush B（后花园→B2→B通）、B2→B1中路夹 B，携包者走二线掩护下包
//  · CT 阵营：2-1-2 掩体交叉火力、双角度轮巡与小身位晃身架枪、C4 识别/队友阵亡秒报点回防、
//    残局协同回防 + 封烟掩护拆包、近战切手枪、预瞄压制与急停射击
// ======================================================================
import * as THREE from 'three';
import { WEAPONS } from './config.js';
import { switchSlot } from './weapons.js';
import { headPos } from './characters.js';

const DEG = Math.PI / 180;
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _pEye = new THREE.Vector3(), _pFwd = new THREE.Vector3(), _pHead = new THREE.Vector3(), _pChest = new THREE.Vector3(), _pDir = new THREE.Vector3();
const _rcOut = { t: 0, box: null, nx: 0, ny: 0, nz: 0 };
const _rcOut2 = { t: 0, box: null, nx: 0, ny: 0, nz: 0 };
const rayBlocked = (world, ox, oy, oz, dx, dy, dz, maxT) =>
  world ? (world.raycastAny ? world.raycastAny(ox, oy, oz, dx, dy, dz, maxT) : !!world.raycast(ox, oy, oz, dx, dy, dz, maxT)) : false;

// 新版沙城（Dust2）与荒漠迷城（Mirage）关键战术点位
const MAP_SPOTS = {
  sandline: {
    saveSpot: [46, 21],
    holdA: [
      { c: [58, 12], look: [65, 28], alt: [46, 16] },   // A 平台箱后架 A 大道 + 轮巡 A 小
      { c: [52, 8], look: [46, 16], alt: [66, 13] },    // A 包后点架 A 小走廊 + A 包斜坡
      { c: [67, 6], look: [65, 34], alt: [48, 16] },    // 鹅位沙袋后远架 A 大与大坑
      { c: [62, 21], look: [58, 37], alt: [66, 44] },   // A 大十字路口/车位前顶架 A 门蓝箱
      { c: [51, 17], look: [46, 16], alt: [56, 21] },   // A 平台南侧架 A 小与下方警家
    ],
    holdB: [
      { c: [7, 7], look: [9, 25], alt: [20, 18] },      // B 后平台沙袋架 B通口
      { c: [16, 14], look: [9, 25], alt: [21, 18] },    // B 包点右侧交叉火力架 B通
      { c: [6, 16], look: [9, 25], alt: [20, 11] },     // B 左死角反架 B通 + 狗洞
      { c: [18, 9], look: [9, 25], alt: [21, 18] },     // B 狗洞内侧架 B通与 B 门
    ],
    holdMid: [
      { c: [30, 20], look: [33, 42], alt: [38, 36] },   // CT 中路中门后架中路与 A 小栈道
      { c: [34, 22], look: [33, 48], alt: [29, 29] },   // 中门缝直架中路/暗道与 B1 口
    ],
    routes: {
      A_long: {
        site: 'A',
        rally: [56, 47],
        next: [[57, 42], [57, 39], [64, 34], [65, 22], [66, 12], [58, 10]],
        looks: [[57, 39], [57, 36], [65, 20], [55, 21], [56, 10], [45, 16]],
        smoke: [57, 21],
        flash: [64, 25],
      },
      A_short: {
        site: 'A',
        rally: [38, 43],
        next: [[38, 27], [44, 27], [44, 21, true], [46, 16], [53, 12]],
        looks: [[38, 27], [44, 26], [46, 16], [56, 10], [65, 8]],
        smoke: [60, 14],
        flash: [53, 11],
      },
      B_rush: {
        site: 'B',
        rally: [18, 51],
        next: [[18, 42], [10, 35], [9, 25], [11, 14]],
        looks: [[15, 39], [9, 25], [8, 8], [20, 18]],
        smoke: [20, 18],
        flash: [11, 16],
      },
      Mid_to_B: {
        site: 'B',
        rally: [18, 41],
        next: [[18, 30], [27, 29], [33, 28], [33, 25], [33, 22], [20, 18], [14, 14]],
        looks: [[24, 29], [33, 25], [33, 22], [24, 19], [12, 12], [8, 8], [8, 8]],
        smoke: [43, 21],
        flash: [20, 18],
      },
    },
    plantA: [[53, 11], [57, 11], [52, 8], [60, 12]],
    plantB: [[11, 13], [8, 10], [12, 9], [15, 15]],
    postA: [
      { c: [66, 47], look: [64, 14], alt: [59, 37] },
      { c: [46, 16], look: [54, 11], alt: [44, 21] },
      { c: [66, 6], look: [54, 17], alt: [47, 16] },
      { c: [52, 17], look: [56, 21], alt: [46, 16] },
    ],
    postB: [
      { c: [6, 6], look: [20, 18], alt: [20, 11] },
      { c: [9, 25], look: [20, 18], alt: [13, 12] },
      { c: [17, 20], look: [20, 18], alt: [20, 11] },
      { c: [6, 19], look: [20, 11], alt: [12, 11] },
    ],
  },
  mirage: {
    saveSpot: [16, 50],
    holdA: [
      { c: [35, 45], look: [49, 49], alt: [43, 58] },   // 跳台 (Stairs) 架 A 坡 + A 二楼
      { c: [29, 43], look: [48, 49], alt: [43, 58] },   // 丛林 (Jungle) 架 A 坡与二楼
      { c: [26, 54], look: [47, 49], alt: [42, 58] },   // 售票亭侧架 A 坡与 A 包点
      { c: [39, 45], look: [48, 49], alt: [43, 58] },   // 三明治阴点架 A 坡与二楼
      { c: [31, 54], look: [47, 49], alt: [43, 58] },   // 默认箱后交叉火力
    ],
    holdB: [
      { c: [10, 17], look: [12, 10], alt: [18, 10] },   // B 包点白车后架 B 二楼阳台与窗
      { c: [18, 15], look: [12, 10], alt: [25, 23] },   // B 拱门内侧交叉架 B 二楼与 B 小
      { c: [12, 19], look: [17, 10], alt: [11, 10] },   // B 南缘架 B 二楼窗
      { c: [16, 26], look: [21, 18], alt: [14, 15] },   // 超市侧门架 B 小拱门与包点
    ],
    holdMid: [
      { c: [26, 31], look: [46, 31], alt: [39, 23] },   // VIP 窗口直架中路匪口
      { c: [31, 23], look: [46, 23], alt: [44, 30] },   // B 小西段架 B 小东坡与中路
    ],
    routes: {
      A_long: {
        site: 'A',
        rally: [58, 48],
        next: [[53, 49], [48, 49], [44, 49], [37, 51]],
        looks: [[48, 49], [39, 45], [35, 45], [29, 43]],
        smoke: [35, 45],
        flash: [45, 49],
      },
      A_short: {
        site: 'A',
        rally: [58, 52],
        next: [[59, 57], [58, 61], [48, 61], [44, 58], [41, 58, true], [36, 53]],
        looks: [[59, 61], [45, 61], [41, 58], [35, 45], [29, 43], [24, 51]],
        smoke: [29, 44],
        flash: [41, 56],
      },
      B_rush: {
        site: 'B',
        rally: [49, 13],
        next: [[45, 8], [32, 8], [18, 8], [12, 10], [12, 15]],
        looks: [[35, 8], [18, 8], [16, 15], [14, 18], [21, 20]],
        smoke: [14, 23],
        flash: [14, 13],
      },
      Mid_to_B: {
        site: 'B',
        rally: [49, 31],
        next: [[44, 23], [35, 23, true], [26, 23], [22, 19], [15, 19]],
        looks: [[38, 23], [26, 23], [26, 31], [15, 19], [11, 14]],
        smoke: [26, 31],
        flash: [22, 18],
      },
    },
    plantA: [[36, 51], [35, 53], [31, 51], [32, 54]],
    plantB: [[13, 14], [15, 14], [12, 18], [16, 18]],
    postA: [
      { c: [49, 49], look: [35, 52], alt: [26, 52] },
      { c: [44, 58], look: [35, 52], alt: [35, 45] },
      { c: [38, 45], look: [35, 52], alt: [25, 52] },
      { c: [31, 56], look: [25, 52], alt: [45, 49] },
    ],
    postB: [
      { c: [17, 8], look: [14, 16], alt: [21, 18] },
      { c: [8, 14], look: [15, 16], alt: [21, 18] },
      { c: [18, 19], look: [13, 15], alt: [21, 25] },
      { c: [13, 19], look: [20, 25], alt: [21, 18] },
    ],
  },
};
const SPOTS = MAP_SPOTS.sandline;
const spotsOf = (m) => m?.botSpots || MAP_SPOTS[m?.id] || MAP_SPOTS.sandline;

// 红线 (aim_redline) 1v1 / 多人对枪对称掩体点位（40×40 网格，配合全高出生盾、丰富前排头皮位、清空的中场）
const REDLINE_SPOTS = {
  CT: [
    { c: [19, 11], look: [20, 27], alt: [13, 26] },   // CT 中路头皮木箱架对面
    { c: [12, 12], look: [12, 26], alt: [20, 27] },   // CT 左侧头皮位
    { c: [27, 12], look: [27, 26], alt: [20, 27] },   // CT 右侧头皮位
    { c: [7, 11],  look: [7, 27],  alt: [13, 26] },   // CT 最左翼对枪
    { c: [32, 11], look: [32, 27], alt: [26, 26] },   // CT 最右翼对枪
    { c: [17, 11], look: [20, 27], alt: [26, 26] },   // CT 中左侧peek
    { c: [22, 11], look: [20, 27], alt: [13, 26] },   // CT 中右侧peek
  ],
  T: [
    { c: [20, 28], look: [19, 12], alt: [26, 13] },   // T 中路头皮木箱架对面
    { c: [12, 27], look: [12, 13], alt: [19, 12] },   // T 左侧头皮位
    { c: [27, 27], look: [27, 13], alt: [19, 12] },   // T 右侧头皮位
    { c: [7, 28],  look: [7, 12],  alt: [13, 13] },   // T 最左翼对枪
    { c: [32, 28], look: [32, 12], alt: [26, 13] },   // T 最右翼对枪
    { c: [17, 28], look: [19, 12], alt: [26, 13] },   // T 中左侧peek
    { c: [22, 28], look: [19, 12], alt: [13, 13] },   // T 中右侧peek
  ],
};

export const SKILL = {
  easy:   { reaction: [0.62, 1.02], smooth: 5.2,  maxTurn: 240, err: 7.2,  errFloor: 2.6,  errDecay: 1.4, head: 0.08, spray: 0.22, fov: 64, strafe: 0.10, burstPause: [0.44, 0.30], semiGap: 0.34, counterStrafe: false, crouchSpray: false, smokeDefuse: false, doubleBoost: false, utilityProb: 0.18, preAimCut: 1.00, tacticalPivot: 0,    peekTech: 0,    reaimGap: 0.24, trackLag: 0.22,  trackSlip: 1.65 },
  normal: { reaction: [0.36, 0.58], smooth: 8.2,  maxTurn: 390, err: 3.8,  errFloor: 1.15, errDecay: 2.3, head: 0.28, spray: 0.52, fov: 78, strafe: 0.38, burstPause: [0.34, 0.22], semiGap: 0.24, counterStrafe: false, crouchSpray: false, smokeDefuse: false, doubleBoost: false, utilityProb: 0.40, preAimCut: 0.85, tacticalPivot: 0.45, peekTech: 0.45, reaimGap: 0.19, trackLag: 0.16,  trackSlip: 1.25 },
  hard:   { reaction: [0.20, 0.34], smooth: 11.5, maxTurn: 560, err: 1.9,  errFloor: 0.42, errDecay: 3.4, head: 0.50, spray: 0.78, fov: 88, strafe: 0.72, burstPause: [0.26, 0.16], semiGap: 0.17, counterStrafe: true,  crouchSpray: true,  smokeDefuse: true,  doubleBoost: true,  utilityProb: 0.65, preAimCut: 0.72, tacticalPivot: 0.75, peekTech: 0.85, reaimGap: 0.15, trackLag: 0.12,  trackSlip: 0.85 },
  master: { reaction: [0.13, 0.22], smooth: 14.5, maxTurn: 720, err: 1.05, errFloor: 0.16, errDecay: 4.4, head: 0.66, spray: 0.90, fov: 93, strafe: 0.88, burstPause: [0.22, 0.13], semiGap: 0.14, counterStrafe: true,  crouchSpray: true,  smokeDefuse: true,  doubleBoost: true,  utilityProb: 0.85, preAimCut: 0.66, tacticalPivot: 0.90, peekTech: 0.95, reaimGap: 0.12, trackLag: 0.09,  trackSlip: 0.58 },
  expert: { reaction: [0.10, 0.17], smooth: 16.5, maxTurn: 840, err: 0.75, errFloor: 0.08, errDecay: 5.0, head: 0.74, spray: 0.94, fov: 96, strafe: 0.95, burstPause: [0.19, 0.11], semiGap: 0.12, counterStrafe: true,  crouchSpray: true,  smokeDefuse: true,  doubleBoost: true,  utilityProb: 0.95, preAimCut: 0.62, tacticalPivot: 0.95, peekTech: 1.00, reaimGap: 0.10, trackLag: 0.075, trackSlip: 0.42 },
};

// 6 套均衡 CS2 团队战术：前 2 个槽位严格对称覆盖 A_long / A_short / B_rush / Mid_to_B（2v2 也全路线多样化）
export const T_TACTICS = [
  { id: '0', name: 'A_long_exec',  site: 'A', primaryLane: 'A_long',   rush: false, lanes: ['A_long',   'A_long',   'A_short',  'A_long',   'A_short'] },
  { id: '1', name: 'A_short_push', site: 'A', primaryLane: 'A_short',  rush: false, lanes: ['A_short',  'A_short',  'A_long',   'A_short',  'A_long'] },
  { id: '2', name: 'A_split',      site: 'A', primaryLane: 'A_short',  rush: false, lanes: ['A_short',  'A_long',   'A_long',   'A_short',  'A_long'] },
  { id: '3', name: 'B_rush',       site: 'B', primaryLane: 'B_rush',   rush: true,  lanes: ['B_rush',   'B_rush',   'B_rush',   'Mid_to_B', 'B_rush'] },
  { id: '4', name: 'B_split',      site: 'B', primaryLane: 'Mid_to_B', rush: false, lanes: ['Mid_to_B', 'B_rush',   'Mid_to_B', 'B_rush',   'Mid_to_B'] },
  { id: '5', name: 'Mid_to_B',     site: 'B', primaryLane: 'Mid_to_B', rush: false, lanes: ['Mid_to_B', 'Mid_to_B', 'A_short',  'B_rush',   'A_long'] },
];

export class TeamAI {
  constructor(game, team) {
    this.game = game;
    this.team = team;
    this.plan = null;
    this.intel = []; // { pos, t, site, c4 }
    this.recentTactics = [];
    this.recentSites = [];
    this.recentHoldSpots = { A: [], B: [], mid: [] };
  }

  resetMatch() {
    this.recentTactics = [];
    this.recentSites = [];
    this.recentHoldSpots = { A: [], B: [], mid: [] };
  }

  newRound() {
    const g = this.game;
    this.intel = [];
    const bots = g.players.filter(p => p.team === this.team && p.isBot);
    const mapId = g.map?.id || 'sandline';
    const diff = g.difficulty || 'normal';
    const learner = g.botLearner;
    if (g.map?.mode === 'aim') {
      this.plan = { mode: 'aim', callout: null };
      const rawPool = REDLINE_SPOTS[this.team] || REDLINE_SPOTS.CT;
      const picked = learner
        ? learner.pickWeightedSpot(mapId, 'red_' + this.team, rawPool, diff)
        : shuffle([...rawPool]).map((spot, idx) => ({ spot, key: `red_${this.team}_${idx}` }));
      bots.forEach((p, i) => {
        if (!p.brain) return;
        const entry = picked[i % picked.length];
        p.brain.aimSpot = entry.spot;
        p.brain.spotKey = entry.key;
        p.brain.aimRotateAt = g.time + 2.8 + Math.random() * 2.5;
      });
      return;
    }
    if (this.team === 'T') {
      // 6 套均衡 CS2 团队战术：覆盖 A大/A小/夹A/Rush B/夹B/中路转B，2v2 到 5v5 全路线多样化
      const tactics = T_TACTICS;
      const history = { recentTactics: this.recentTactics, recentSites: this.recentSites };
      let choice;
      if (learner) {
        choice = learner.pickTTactic(mapId, tactics, diff, history);
      } else {
        const last = this.recentTactics.length ? this.recentTactics[this.recentTactics.length - 1] : -1;
        const pool = tactics.map((_, i) => i).filter(i => i !== last);
        const idx = pool[Math.floor(Math.random() * pool.length)] ?? 0;
        choice = { index: idx, tactic: tactics[idx] };
      }
      const tac = choice.tactic || tactics[choice.index] || tactics[0];
      this.recentTactics.push(choice.index);
      if (this.recentTactics.length > 4) this.recentTactics.shift();
      this.recentSites.push(tac.site);
      if (this.recentSites.length > 4) this.recentSites.shift();
      // 自主快速推进（Rush 局开局直冲，常规局集结 3~6.5 秒即同步执行，绝不依赖真人或原地发呆）
      const exec = tac.rush ? g.roundTime - 1.5 : g.roundTime - (3 + Math.random() * 3.5);
      this.plan = {
        site: tac.site,
        tacticId: String(choice.index),
        exec,
        executing: tac.rush,
        rush: tac.rush,
        leader: null,
        syncAt: 0,
        callout: null,
        pivoted: false,
        contacts: { A: new Set(), B: new Set(), mid: new Set() },
        deathsAt: { A: 0, B: 0, mid: 0 },
      };
      shuffle([...bots]).forEach((p, i) => {
        if (!p.brain) return;
        p.brain.route = tac.lanes[i % tac.lanes.length];
        p.brain.spotKey = `T_${choice.index}_${p.brain.route}`;
        p.brain.packOffset = ((i % 3) - 1) * 52;
        p.brain.packRank = i;
      });
    } else {
      // CT 弹性阵型（按实际 CT 人机数与当前难度阈值分配，始终确保 A/B 双包点有守卫）
      const formPick = learner
        ? learner.pickCTFormation(mapId, bots.length, diff)
        : { formation: 'c212', roleOrder: bots.length <= 2 ? shuffle(['A', 'B']) : bots.length === 3 ? ['A', 'B', 'mid'] : ['A', 'B', 'mid', 'A', 'B'] };
      this.plan = { alert: null, defuserId: -1, callout: null, formation: formPick.formation };
      const roleOrder = formPick.roleOrder;
      const sp = spotsOf(g.map);
      const usedA = learner ? learner.pickWeightedSpot(mapId, 'holdA', sp.holdA, diff, this.recentHoldSpots.A).reverse() : shuffle([...sp.holdA]).map((spot, idx) => ({ spot, key: `holdA_${idx}` }));
      const usedB = learner ? learner.pickWeightedSpot(mapId, 'holdB', sp.holdB, diff, this.recentHoldSpots.B).reverse() : shuffle([...sp.holdB]).map((spot, idx) => ({ spot, key: `holdB_${idx}` }));
      const usedM = learner ? learner.pickWeightedSpot(mapId, 'holdMid', sp.holdMid, diff, this.recentHoldSpots.mid).reverse() : shuffle([...sp.holdMid]).map((spot, idx) => ({ spot, key: `holdMid_${idx}` }));
      const nextRecent = { A: [], B: [], mid: [] };
      shuffle([...bots]).forEach((p, i) => {
        if (!p.brain) return;
        const role = roleOrder[i % roleOrder.length];
        p.brain.role = role;
        const picked = role === 'A' ? (usedA.pop() || { spot: sp.holdA[0], key: 'holdA_0' })
          : role === 'B' ? (usedB.pop() || { spot: sp.holdB[0], key: 'holdB_0' })
          : (usedM.pop() || { spot: sp.holdMid[0], key: 'holdMid_0' });
        p.brain.hold = picked.spot;
        p.brain.spotKey = picked.key;
        if (nextRecent[role]) nextRecent[role].push(picked.key);
      });
      for (const r of ['A', 'B', 'mid']) {
        if (nextRecent[r].length) {
          this.recentHoldSpots[r] = nextRecent[r].slice(-2);
        }
      }
    }
  }

  // 轻度协同感知：人机坚持自身团队战术，绝不无脑跟着真人跑；
  // 仅当真人主动前压且近期有位移时，最多派 1 名最近非携包队友做补枪协同
  updateTacticalSync() {
    const g = this.game;
    if (g.map?.mode === 'aim') return;
    if (g.freeze || this.team !== 'T' || !this.plan) return;
    if (g.time < (this.plan.syncAt || 0)) return;
    this.plan.syncAt = g.time + 0.5;

    const humans = g.players.filter(p => p.team === 'T' && !p.isBot && p.alive);
    if (!humans.length) { this.plan.leader = null; return; }
    const h = humans[0];
    if (!this._hLastPos) {
      this._hLastPos = h.pos.clone();
      this._hMovedAt = g.time;
    } else if (Math.hypot(h.pos.x - this._hLastPos.x, h.pos.z - this._hLastPos.z) > 64) {
      this._hLastPos.copy(h.pos);
      this._hMovedAt = g.time;
    }
    const [cx, cz] = g.map.cellOf(h.pos.x, h.pos.z);
    const rawCo = g.map.rawCallout ? g.map.rawCallout(h.pos.x, h.pos.z, h.pos.y) : '';
    const isMirage = g.map?.id === 'mirage' && !g.map?.isValveMap;
    const isSandline = g.map?.id === 'sandline' && !g.map?.isValveMap;
    const inTSpawn = g.map?.isSpawnPos?.(h.pos)
      || (typeof g.map?.isSpawnCell === 'function'
        ? g.map.isSpawnCell(cx, cz, h.pos.y, rawCo)
        : (isMirage ? (cx >= 57 && cz >= 25 && cz <= 42) : (isSandline && cz >= 54)));
    // 真人挂机、停在匪家或 3 秒未移动时，人机 100% 独立执行战术
    if (inTSpawn || g.time - (this._hMovedAt || 0) > 3) {
      this.plan.leader = null;
      return;
    }
    const nearSite = !!g.map.inSite(h.pos) ||
      (isMirage && ((cx <= 42 && cz >= 47) || (cx <= 20 && cz <= 22))) ||
      (isSandline && cz < 24);
    if (nearSite || g.time - (h.lastShot || -10) < 1.5) this.plan.executing = true;
    if (isSandline && cz >= 50) return;

    let hRoute = null;
    if (typeof g.map?.classifyRoute === 'function') {
      hRoute = g.map.classifyRoute(cx, cz, h.pos.y, rawCo);
    } else if (isMirage) {
      if (cz >= 55 && cx >= 43) hRoute = 'A_short';
      else if (cz >= 45 && cx >= 43) hRoute = 'A_long';
      else if (cz <= 15) hRoute = 'B_rush';
      else if (cx >= 24 && cx <= 52 && cz >= 22 && cz <= 36) hRoute = 'Mid_to_B';
    } else {
      if (cx >= 49) hRoute = 'A_long';
      else if (cx >= 37 && cx <= 46 && cz <= 47) hRoute = 'A_short';
      else if (cx <= 23 && cz >= 34) hRoute = 'B_rush';
      else if (cx >= 16 && cx <= 30 && cz >= 29 && cz <= 37) hRoute = 'Mid_to_B';
      else if (cx >= 31 && cx <= 36 && cz <= 50) hRoute = h.pos.x > 34 * 64 ? 'A_short' : 'Mid_to_B';
    }
    const mapRoutes = spotsOf(g.map).routes || {};
    if (!hRoute || !mapRoutes[hRoute]) return;

    const newSite = mapRoutes[hRoute].site;
    const bots = g.players.filter(p => p.team === 'T' && p.isBot && p.alive && !p.inv.c4);
    if (!bots.length) return;
    bots.sort((a, b) => a.pos.distanceTo(h.pos) - b.pos.distanceTo(h.pos));
    const buddy = bots[0];
    // 最多仅 1 名最近非携包队友在 <900u 内补位协同，其余人机按各自路线独立作战
    if (buddy.pos.distanceTo(h.pos) < 900 && buddy.brain && !buddy.brain.humanBuddySynced && buddy.brain.route !== hRoute) {
      const buddyRoute = newSite === 'A' ? (hRoute === 'A_long' ? 'A_short' : 'A_long') : (hRoute === 'B_rush' ? 'Mid_to_B' : 'B_rush');
      if (buddy.brain.route !== buddyRoute) {
        buddy.brain.route = buddyRoute;
        buddy.brain.stage = 0;
        buddy.brain.siteSpot = null;
      }
      buddy.brain.humanBuddySynced = true;
    }
    this.plan.leader = null;
  }

  // 共享交火/发现 C4/队友阵亡情报：驱动补枪 (Trade)、CT 智能回防与 T 局内转点常识
  report(enemyPos, enemy = null, kind = 'spot', victim = null) {
    const g = this.game, m = g.map;
    if (!this.plan || !enemyPos) return;
    const area = m.areaName(enemyPos.x, enemyPos.z, enemyPos.y);
    const defaultMidAreas = [
      '中路', '中门', 'CT 中路', '暗道', '中路匪口', 'VIP 窗口', '连接', '下水道', '椅子位', '梯子房',
      '外场', '外场大仓', '大厅', '管道', '秘密地道',
      '红屋', '红屋 (VIP)', '肘部', '甜甜圈', '黑屋', '水池',
      '二道', '侧道', '锅炉房', '中路坡顶', '拱门',
    ];
    let site = m.siteOfArea(area) || (m.midAreas?.includes(area) || defaultMidAreas.includes(area) ? 'mid' : null);
    if (!site && typeof m.classifyLane === 'function') {
      const [ecx, ecz] = m.cellOf(enemyPos.x, enemyPos.z);
      const rawCo = m.rawCallout ? m.rawCallout(enemyPos.x, enemyPos.z, enemyPos.y) : '';
      site = m.classifyLane(ecx, ecz, enemyPos.y, rawCo);
    }
    const hasC4 = !!(enemy && enemy.inv?.c4);
    this.plan.callout = { pos: enemyPos.clone(), t: g.time, site, hasC4, kind };

    if (this.team === 'CT') {
      this.intel = this.intel.filter(e => g.time - e.t < 10);
      this.intel.push({ pos: enemyPos.clone(), t: g.time, site, c4: hasC4, id: enemy?.id || 0 });
      if (site === 'A' || site === 'B') {
        const sameSiteCount = new Set(this.intel.filter(e => e.site === site).map(e => e.id || e.t)).size;
        const urgent = hasC4 || kind === 'death' || sameSiteCount >= 2;
        if (!this.plan.alert || this.plan.alert.site !== site || urgent) {
          this.plan.alert = { site, t: g.time, urgent, pos: enemyPos.clone() };
        } else {
          this.plan.alert.t = g.time;
          if (urgent) this.plan.alert.urgent = true;
        }
      }
    } else if (this.team === 'T' && m?.mode !== 'aim' && this.plan.contacts && this.plan.deathsAt) {
      const effSite = (site === 'A' || site === 'B')
        ? site
        : (victim?.brain?.route ? spotsOf(m).routes[victim.brain.route]?.site : site);
      if (effSite === 'A' || effSite === 'B' || effSite === 'mid') {
        const eid = enemy?.id || Math.round(g.time * 10);
        this.plan.contacts[effSite].add(eid);
        if (kind === 'death' && (effSite === 'A' || effSite === 'B')) {
          this.plan.deathsAt[effSite]++;
        }
        this._considerTPivot(effSite, kind);
      }
    }
  }

  _considerTPivot(contactSite, kind) {
    const g = this.game, m = g.map;
    if (this.team !== 'T' || !this.plan || this.plan.pivoted) return;
    if (m?.mode === 'aim') return;
    if (g.bomb?.state === 'planted' || g.bomb?.state === 'dropped') return;
    if (!(g.roundClock > 34)) return;
    if (contactSite !== this.plan.site) return;
    const pivotChance = (SKILL[g.difficulty || 'normal'] || SKILL.normal).tacticalPivot || 0;
    if (pivotChance <= 0) return;

    const stacked = (this.plan.contacts?.[contactSite]?.size || 0) >= 2;
    const earlyDeath = kind === 'death' && (this.plan.deathsAt?.[contactSite] || 0) >= 1 && g.roundClock > 45;
    if (!stacked && !earlyDeath) return;

    const carrierInSite = g.players.some(q => q.alive && q.team === 'T' && q.inv?.c4 && m.inSite(q.pos) === contactSite);
    if (carrierInSite) return;

    const eligible = g.players.filter(q =>
      q.alive && q.team === 'T' && q.isBot && q.brain &&
      m.inSite(q.pos) !== contactSite && !q.brain.target
    );
    if (!eligible.length) return;
    if (Math.random() >= pivotChance) return;

    const newSite = contactSite === 'A' ? 'B' : 'A';
    this.plan.site = newSite;
    this.plan.pivoted = true;
    this.plan.executing = true;

    eligible.forEach((bot, idx) => {
      const [cx, cz] = m.cellOf(bot.pos.x, bot.pos.z);
      const spRoutes = spotsOf(m).routes || {};
      let newRoute;
      if (m.botSpots && spRoutes) {
        const cands = newSite === 'B' ? ['B_rush', 'Mid_to_B'] : ['A_long', 'A_short'];
        let bestRt = cands[idx % cands.length], bestDist = Infinity;
        for (const rKey of cands) {
          const rObj = spRoutes[rKey];
          if (!rObj?.rally) continue;
          const rPt = spotVec(m, rObj.rally);
          const d = Math.hypot(bot.pos.x - rPt.x, bot.pos.z - rPt.z) + Math.abs(bot.pos.y - rPt.y) * 1.5;
          if (d < bestDist) { bestDist = d; bestRt = rKey; }
        }
        newRoute = bestRt;
      } else if (m.id === 'mirage') {
        if (newSite === 'B') {
          newRoute = (cz >= 22 && cz <= 38 && cx >= 24 && cx <= 52) ? 'Mid_to_B' : (idx % 2 === 0 ? 'B_rush' : 'Mid_to_B');
        } else {
          newRoute = (cz >= 52 && cx >= 43) ? 'A_short' : (idx % 2 === 0 ? 'A_long' : 'A_short');
        }
      } else if (newSite === 'B') {
        newRoute = (cx >= 26 && cx <= 46 && cz < 46) ? 'Mid_to_B' : (idx % 2 === 0 ? 'B_rush' : 'Mid_to_B');
      } else {
        newRoute = (cx >= 24 && cz < 46) ? 'A_short' : (idx % 2 === 0 ? 'A_short' : 'A_long');
      }
      const rt = spRoutes[newRoute];
      let bestStage = 0;
      let bestD = Infinity;
      if (rt?.next?.length) {
        rt.next.forEach((wp, si) => {
          const pt = spotVec(m, wp);
          const d = Math.hypot(bot.pos.x - pt.x, bot.pos.z - pt.z) + Math.abs(bot.pos.y - pt.y) * 1.2;
          if (d < bestD) { bestD = d; bestStage = si; }
        });
      }
      const br = bot.brain;
      br.route = newRoute;
      br.stage = bestStage;
      br.plantSpot = null;
      br.siteSpot = null;
      br.goalKey = '';
      br.path = null;
      br.repathAt = 0;
      br.spotKey = `T_${this.plan.tacticId}_${newRoute}`;
    });

    g.radio?.(eligible[0], newSite === 'B' ? 'Rotating to B!' : 'Rotating to A!');
  }

  onTeammateKilled(victim, attacker) {
    const pos = attacker ? attacker.pos : victim.pos;
    this.report(pos, attacker, 'death', victim);
  }
}

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export class BotBrain {
  constructor(game, p, difficulty = 'normal') {
    this.game = game; this.p = p;
    this.setDifficulty(difficulty);
    this.reset();
  }
  setDifficulty(d) { this.diff = d || 'normal'; this.skill = SKILL[d] || SKILL.normal; }

  reset() {
    this.goal = null; this.goalKey = ''; this.goalUpper = false; this.path = null; this.pathIdx = 0; this.repathAt = 0;
    this.target = null; this.targetSince = 0; this.reactAt = 0; this.aimHead = false;
    this.errYaw = 0; this.errPitch = 0;
    this.lastSeen = null; this.suppressUntil = 0; this.lookAt = null; this.lookUntil = 0;
    this.stuckT = 0; this._progX = 0; this._progZ = 0; this._progT = 0;
    this._unstickDir = ((this.p?.id || 0) & 1) ? 1 : -1;
    this.unstick = 0; this._failCount = 0; this._hopUntil = 0;
    this._boostUntil = 0; this._boostCooldown = 0;
    this.jiggle = 0; this.jiggleT = 0;
    this.combatStyle = 'adadPeek';
    this.combatStyleUntil = 0;
    this.peekPhase = 'strafe';
    this.peekPhaseT = 0;
    this.peekDir = ((this.p?.id || 0) & 1) ? 1 : -1;
    this._safeStrafeAt = 0;
    this._safeStrafeIn = 0;
    this._safeStrafeOut = 1;
    this.crouchFight = false;
    this.crouchUntil = 0;
    this.burst = 0; this.pauseUntil = 0;
    this.thinkT = ((this.p?.id || 0) * 0.017) % 0.09;
    this.hold = this.hold || null; this.route = this.route || null; this.spotKey = this.spotKey || ''; this.stage = 0;
    this.dangerLook = null; this.dangerCheckAt = 0; this._aimHeightScale = 1.0;
    this._errFloorMul = 1.0; this._sprayBonus = 0;
    this.plantSpot = null; this.postSpot = null; this.siteSpot = null;
    this.escort = false; this.humanBuddySynced = false; this.packOffset = 0; this.packRank = 0;
    this.scanAlt = false; this.scanT = 1.5 + Math.random() * 2;
    this.hurtUntil = 0;
    this.duelUntil = 0; this.duelMode = 'none';
    this.coverPos = null; this.coverUntil = 0; this._coverCheckedAt = 0;
    this.nextNadeAt = 0; this.execNadeDone = false; this.postFlashSwingUntil = 0;
    this.lastKillAt = 0; this._iqCache = null; this._iqCacheAt = 0;
    this._preAimPos = null; this._preAimAt = 0;
    this.aimReactAt = 0;
    this.trackPos = new THREE.Vector3();
    this.trackVel = new THREE.Vector3();
    this._trackTargetId = -1;
    this.reaimAt = 0;
    this._wasFullBlind = false;
    this._postFlashRecoverUntil = 0;
    this._blindYaw = this.p?.yaw || 0;
    this._cornerPreAimAt = 0; this._cornerPreAimPos = null;
    this._calloutProjAt = 0; this._calloutProjPos = null;
    this._lastSeenProjAt = 0; this._lastSeenProjPos = null;
    this._lastMoveDir = null;
    this.cmd = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0, attack: false, attack2: false, reload: false, use: false, ladderDir: 0 };
    this.desiredYaw = this.p.yaw; this.desiredPitch = 0;
    this.nadeDone = false; this.defuseSmokeDone = false;
  }

  _headY(x, z, hintY = null) {
    const map = this.game.map;
    if (map?.isValveMap) {
      return map.groundAt(x, z, hintY ?? this.p.pos.y) + 63;
    }
    if (map && typeof map.groundAt === 'function' && typeof map.cellOf === 'function' && typeof map.inside === 'function') {
      const [cx, cz] = map.cellOf(x, z);
      if (map.inside(cx, cz)) {
        const idx = map.idx(cx, cz);
        if (map.bridge?.[idx] && map.isUpperBridgeY?.(idx, hintY ?? this.p.pos.y)) {
          return (map.upperGroundAt ? map.upperGroundAt(x, z) : map.bridgeTop(idx)) + 63;
        }
        return map.groundAt(x, z) + 63;
      }
    }
    return (Number.isFinite(hintY) ? hintY : this.p.pos.y) + 63;
  }

  _iq() {
    const g = this.game;
    if (this._iqCache && g.time < this._iqCacheAt) return this._iqCache;
    let res;
    if (g.botLearner && typeof g.botLearner.getTacticalIQ === 'function') {
      res = g.botLearner.getTacticalIQ(g.map?.id, this.diff);
    } else {
      const base = { easy: 0.22, normal: 0.45, hard: 0.65, master: 0.80, expert: 0.88 }[this.diff] ?? 0.45;
      res = { crosshairIQ: base, coverIQ: base, utilityIQ: base, tradeIQ: base, stealthIQ: base };
    }
    this._iqCache = res;
    this._iqCacheAt = g.time + 1.0;
    return res;
  }

  _findNearbyCover(threatPos, threatEyeY = null) {
    const g = this.game, p = this.p, map = g.map;
    if (!threatPos || !g.world?.raycast) return null;
    const tEyeY = Number.isFinite(threatEyeY) ? threatEyeY : (threatPos.y + 62);
    const dxT = p.pos.x - threatPos.x, dzT = p.pos.z - threatPos.z;
    const lenT = Math.hypot(dxT, dzT) || 1;
    const baseAng = Math.atan2(dzT, dxT);
    const relAngles = [Math.PI * 0.5, -Math.PI * 0.5, Math.PI * 0.67, -Math.PI * 0.67, Math.PI * 0.33, -Math.PI * 0.33, Math.PI * 0.83, -Math.PI * 0.83];
    const radii = [105, 165];
    const fires = g.grenades?.fires || [];
    let best = null, bestScore = Infinity;
    for (const r of radii) {
      for (const rel of relAngles) {
        const ang = baseAng + rel;
        const cx = p.pos.x + Math.cos(ang) * r;
        const cz = p.pos.z + Math.sin(ang) * r;
        let candLayer = 0;
        let candY = p.pos.y;
        if (map?.isValveMap) {
          if (!map.walkableAt(cx, cz, p.pos.y)) continue;
          candY = map.groundAt(cx, cz, p.pos.y);
        } else if (map && typeof map.cellOf === 'function' && typeof map.walkable === 'function') {
          const [gx, gz] = map.cellOf(cx, cz);
          if (!map.inside(gx, gz)) continue;
          const gi = map.idx(gx, gz);
          candLayer = map.isUpperBridgeY?.(gi, p.pos.y) ? 1 : 0;
          if (!map.walkable(gx, gz, candLayer)) continue;
          candY = candLayer === 1 && map.upperGroundAt ? map.upperGroundAt(cx, cz) : map.groundAt(cx, cz);
        } else if (map && typeof map.groundAt === 'function') {
          candY = map.groundAt(cx, cz);
        }
        if (Math.abs(candY - p.pos.y) > 24) continue;
        // 不能穿墙进掩体
        const vx = cx - p.pos.x, vz = cz - p.pos.z;
        const vl = Math.hypot(vx, vz) || 1;
        if (rayBlocked(g.world, p.pos.x, p.pos.y + 32, p.pos.z, vx / vl, 0, vz / vl, vl)) continue;
        // 避开燃烧弹区域
        let inFire = false;
        for (let fi = 0; fi < fires.length; fi++) {
          const fp = fires[fi]?.pos;
          if (fp && Math.hypot(fp.x - cx, fp.z - cz) < 140) { inFire = true; break; }
        }
        if (inFire) continue;
        // 必须真正遮断威胁者的视线
        const ex = threatPos.x - cx, ey = tEyeY - (candY + 62), ez = threatPos.z - cz;
        const el = Math.hypot(ex, ey, ez) || 1;
        if (!rayBlocked(g.world, cx, candY + 62, cz, ex / el, ey / el, ez / el, el)) continue;
        // 偏好近距侧向/微退掩体
        const perpPref = Math.abs(Math.abs(rel) - Math.PI * 0.5) * 40;
        const score = r + perpPref + (lenT < 260 && Math.abs(rel) > Math.PI * 0.65 ? -20 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = new THREE.Vector3(cx, candY, cz);
        }
      }
      if (best) break;
    }
    return best;
  }

  _projectToVisibleCorner(eye, targetPos, opts = {}) {
    if (!targetPos) return null;
    const headY = this._headY(targetPos.x, targetPos.z, targetPos.y);
    return findVisibleCornerEdge(this.game.world, eye, targetPos, headY, {
      ...opts,
      headYFn: (ex, ez) => this._headY(ex, ez, this.p.pos.y),
    });
  }

  _computeCornerEdgePreAim(eye, moveDir) {
    const g = this.game;
    if (!this.path || this.pathIdx >= this.path.length) return null;
    if (this._cornerPreAimPos && g.time < this._cornerPreAimAt) return this._cornerPreAimPos;
    this._cornerPreAimAt = g.time + 0.14;
    const hi = Math.min(this.path.length - 1, this.pathIdx + 2);
    let chosen = null;
    for (let i = hi; i >= this.pathIdx; i--) {
      const wp = this.path[i];
      const dx = wp.x - eye.x, dz = wp.z - eye.z;
      const hd = Math.hypot(dx, dz);
      if (hd < 65 || hd > 1250) continue;
      if (moveDir && (dx * moveDir.x + dz * moveDir.z) / hd < 0.15) continue;
      const edge = this._projectToVisibleCorner(eye, wp, { maxDist: 1200, moveDir, allowBehind: false });
      if (edge) {
        chosen = (this._cornerPreAimPos || (this._cornerPreAimPos = new THREE.Vector3())).copy(edge);
        break;
      }
    }
    if (!chosen) this._cornerPreAimPos = null;
    return chosen;
  }

  _computePathPreAim(eye) {
    return this._computeCornerEdgePreAim(eye, this._lastMoveDir);
  }

  _updateHumanTrack(t, dt, halfBlind) {
    const g = this.game;
    const hScale = this._aimHeightScale || 1.0;
    const trueP = this.aimHead ? headPos(t, _b) : _b.set(t.pos.x, t.pos.y + t.height * 0.68 * hScale, t.pos.z);

    if (this._trackTargetId !== t.id) {
      this._trackTargetId = t.id;
      this.trackPos.copy(trueP);
      this.trackVel.set(0, 0, 0);
      this.reaimAt = g.time + 0.05;
      this.aimReactAt = Math.min(this.aimReactAt || 0, g.time);
    }

    // 视觉识别延迟内保持原预瞄点，绝不 0ms 瞬移锁头
    if (g.time < this.aimReactAt) return null;

    // 人类两次微调之间的惯性跟枪（对方急停变向/跳跃时会自然滑偏）
    if (g.time < this.reaimAt) {
      this.trackPos.addScaledVector(this.trackVel, dt);
      return this.trackPos;
    }

    const baseGap = (this.skill.reaimGap || 0.14) * (halfBlind ? 1.8 : 1.0);
    const gap = baseGap * (0.78 + Math.random() * 0.44);
    this.reaimAt = g.time + gap;

    const vx = t.vel?.x || 0, vy = t.vel?.y || 0, vz = t.vel?.z || 0;
    const dv = Math.hypot(vx - this.trackVel.x, vz - this.trackVel.z);
    const vyJump = Math.abs(vy);
    if (dv > 95 || vyJump > 85) {
      const slip = (this.skill.trackSlip || 0.8) * Math.min(1.6, (dv / 230) + (vyJump > 85 ? 0.55 : 0)) * (halfBlind ? 1.8 : 1.0);
      this.errYaw = Math.max(-9, Math.min(9, this.errYaw + (Math.random() - 0.5) * 2 * slip));
      this.errPitch = Math.max(-6, Math.min(6, this.errPitch + (Math.random() - 0.5) * 1.4 * slip));
    }

    const lag = (this.skill.trackLag || 0.11) * (halfBlind ? 2.0 : 1.0);
    const alpha = Math.max(0.32, Math.min(0.76, gap / (gap + lag)));
    this.trackPos.lerp(trueP, alpha);

    // 不完美的低通速度估计（无法 100% 同步预测真人身法）
    this.trackVel.x = this.trackVel.x * 0.45 + vx * 0.35;
    this.trackVel.y = this.trackVel.y * 0.45 + vy * 0.25;
    this.trackVel.z = this.trackVel.z * 0.45 + vz * 0.35;
    return this.trackPos;
  }

  onKilledEnemy(victim) {
    const g = this.game, p = this.p;
    if (!victim || victim.team === p.team) return;
    this.target = null;
    this.lastKillAt = g.time;
    const othersAlive = g.players.some(q => q.alive && q.team !== p.team);
    if (othersAlive && !this.action && this._iq().coverIQ >= 0.50) {
      const cov = this._findNearbyCover(victim.pos, victim.pos.y + 62);
      if (cov) {
        this.coverPos = cov;
        this.coverUntil = g.time + 0.9;
        this.duelUntil = g.time + 1.4;
        this.duelMode = 'cover';
      }
    }
  }

  onDamaged(attacker) {
    const g = this.game, p = this.p;
    this.hurtUntil = g.time + 1.8;
    // 挨打立刻取消投掷切回主武器，绝不拿着雷原地送人头
    if (this.throwing) {
      this.throwing = null;
      p.pinPulled = false;
      const back = p.inv?.primary && (p.inv.primary.mag > 0 || p.inv.primary.reserve > 0) ? 'primary' : p.inv?.secondary ? 'secondary' : 'knife';
      if (p.slot === 'grenade') switchSlot(g, p, back);
    }
    if (!attacker || attacker.team === p.team) return;
    g.teamAI[p.team]?.report(attacker.pos, attacker, 'hit');
    const headY = this._headY(attacker.pos.x, attacker.pos.z, attacker.pos.y);
    if (!this.lastSeen) this.lastSeen = { pos: new THREE.Vector3(), visPos: new THREE.Vector3(), eyeY: headY, t: 0 };
    this.lastSeen.pos.set(attacker.pos.x, attacker.pos.y, attacker.pos.z);
    if (!this.lastSeen.visPos) this.lastSeen.visPos = new THREE.Vector3();
    this.lastSeen.visPos.set(attacker.pos.x, attacker.pos.y, attacker.pos.z);
    this.lastSeen.eyeY = headY;
    this.lastSeen.t = g.time;
    this.suppressUntil = g.time + 2.4;
    this.duelUntil = Math.max(this.duelUntil, g.time + 2.2);
    if (!this.target) {
      this.lookAt = attacker.pos.clone().setY(headY);
      this.lookUntil = g.time + 2.4;
      if (this._iq().coverIQ >= 0.45 && g.time >= this._coverCheckedAt) {
        this._coverCheckedAt = g.time + 0.45;
        const cov = this._findNearbyCover(attacker.pos, headY);
        if (cov) {
          this.coverPos = cov;
          this.coverUntil = g.time + 1.1;
          this.duelMode = 'cover';
        } else {
          this.duelMode = 'hold';
        }
      }
    }
  }

  onNoise(pos, src) {
    const g = this.game, p = this.p;
    if (!src || src.team === p.team) return;
    const d = p.pos.distanceTo(pos);
    if (d < 1350) g.teamAI[p.team]?.report(pos, src, 'noise');
    const flashRem = Math.max(0, (p.flashUntil || 0) - g.time);
    const fullBlind = flashRem > Math.max(0.22, (p.flashDur || 0) * 0.12);
    if (this.target || fullBlind) return;
    // 忽略远距离无关枪声，避免赶路时频繁回头乱看
    if (d > 1050 && !this.atGoal) return;
    const allowBehind = d < 520 || this.atGoal;
    const eye = p.eyePos(_a);
    const corner = this._projectToVisibleCorner(eye, pos, {
      maxDist: 1050,
      moveDir: allowBehind ? null : this._lastMoveDir,
      allowBehind,
    });
    if (!corner) return;
    if (g.time < this.lookUntil && this.lookAt && p.pos.distanceTo(this.lookAt) < d) return;
    this.lookAt = corner;
    this.lookUntil = g.time + (d < 700 ? 2.2 : 1.4);
  }

  update(dt) {
    const g = this.game, p = this.p, cmd = this.cmd;
    cmd.attack = false; cmd.attack2 = false; cmd.reload = false; cmd.use = false; cmd.jump = false; cmd.duck = false; cmd.walk = false; cmd.ladderDir = 0;
    if (!p.alive) return cmd;

    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.085;
      if (p.team === 'T') g.teamAI.T.updateTacticalSync();
      this.perceive();
      this.strategize();
    }

    const flashRem = Math.max(0, (p.flashUntil || 0) - g.time);
    const flashDur = p.flashDur || 0;
    const fullBlind = flashRem > Math.max(0.22, flashDur * 0.12);
    const halfBlind = !fullBlind && flashRem > 0.02;
    let moveDir = null;
    let wantStop = false;

    if (fullBlind) {
      // 真实完全致盲：失去目标、中断投掷、不能隔墙预瞄或精准锁敌，慌乱微偏并尝试后撤进掩体
      if (!this._wasFullBlind) {
        this._wasFullBlind = true;
        this._blindYaw = p.yaw;
      }
      this.target = null;
      if (this.throwing) {
        this.throwing = null;
        p.pinPulled = false;
        const back = p.inv?.primary && (p.inv.primary.mag > 0 || p.inv.primary.reserve > 0) ? 'primary' : p.inv?.secondary ? 'secondary' : 'knife';
        if (p.slot === 'grenade') switchSlot(g, p, back);
      }
      this.desiredYaw = this._blindYaw + Math.sin(g.time * 2.4 + p.id) * 0.45;
      this.desiredPitch = -0.05;
      if (this.coverPos && g.time < this.coverUntil) {
        const cdx = this.coverPos.x - p.pos.x, cdz = this.coverPos.z - p.pos.z;
        const cd = Math.hypot(cdx, cdz);
        if (cd > 24) moveDir = (this._covMv || (this._covMv = new THREE.Vector3())).set(cdx / cd, 0, cdz / cd);
      } else {
        // 朝后缓退躲枪线
        moveDir = (this._mv || (this._mv = new THREE.Vector3())).set(Math.sin(this._blindYaw), 0, Math.cos(this._blindYaw));
      }
      this.walkMode = true;
    } else {
      // ---------- 战斗 ----------
      const t = this.target;
      if (t && t.alive) {
        const eye = p.eyePos(_a);
        const trueDist = Math.hypot(t.pos.x - eye.x, (t.pos.y + t.height * 0.65) - eye.y, t.pos.z - eye.z);
        const dist = trueDist;

        // 实战武器切换：主武器打空弹匣且敌人在中近距离（<750）或大狙贴脸空枪时，秒切副武器手枪补枪！
        const wCur = p.activeWeapon(), itCur = p.activeItem();
        if (p.inv.secondary && p.inv.secondary.mag > 0 && wCur) {
          if ((wCur.slot === 'primary' && itCur && itCur.mag <= 0 && dist < 800) ||
              (wCur.id === 'awp' && dist < 240 && g.time < p.nextFire - 0.35)) {
            switchSlot(g, p, 'secondary');
          }
        }

        const aimP = this._updateHumanTrack(t, dt, halfBlind);
        if (aimP) {
          const dx = aimP.x - eye.x, dy = aimP.y - eye.y, dz = aimP.z - eye.z;
          let yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
          const sprayK = Math.min(0.99, this.skill.spray + (this._sprayBonus || 0));
          yaw += p.punch.y * DEG * sprayK;
          pitch -= p.punch.p * DEG * sprayK;
          const decay = this.skill.errDecay || 3.0;
          this.errYaw *= Math.exp(-dt * decay);
          this.errPitch *= Math.exp(-dt * decay);
          const flr = (this.skill.errFloor || 0) * (this._errFloorMul || 1.0) * (halfBlind ? 2.4 : 1.0);
          const swayY = flr > 0 ? Math.sin(g.time * 2.7 + p.id * 1.9) * flr : 0;
          const swayP = flr > 0 ? Math.cos(g.time * 2.1 + p.id * 3.1) * flr * 0.6 : 0;
          this.desiredYaw = yaw + (this.errYaw + swayY) * DEG;
          this.desiredPitch = pitch + (this.errPitch + swayP) * DEG;
        }

        const w = p.activeWeapon();
        // 狙击开镜（AWP / SSG 08 等均需落地才能开镜）
        if (w && w.scoped && p.zoom === 0 && !p.rezoom && g.time >= p.drawUntil && p.onGround) {
          cmd.attack2 = true;
        }
        // 对比自身带误差的目标瞄准角而非真实敌人头心，避免低难度变成憋到锁死才开的激光枪
        const aimErr = angDiff(p.yaw, this.desiredYaw) ** 2 + (p.pitch - this.desiredPitch) ** 2;
        const tol = Math.atan2(this.aimHead ? 7.5 : 12, dist) * 1.45 + (dist < 320 ? 0.045 : 0);
        const ready = g.time >= this.reactAt && g.time >= this.pauseUntil && !!aimP;

        if (w && w.slot === 'knife') {
          moveDir = (this._knf || (this._knf = new THREE.Vector3())).set(t.pos.x - eye.x, 0, t.pos.z - eye.z).normalize();
          if (dist < 68) { if (dist < 48) cmd.attack2 = true; else cmd.attack = true; }
        } else {
        wantStop = true;
        const spd = p.speed2D();
        const peekTech = this.skill.peekTech || 0;
        const isSmgOrPistol = !!(w && (w.slot === 'secondary' || w.id === 'mp9' || w.id === 'mac10'));
        if (peekTech > 0 && g.time >= this.combatStyleUntil) {
          this.combatStyle = g.botLearner ? g.botLearner.pickCombatStyle(g.map?.id, w, dist, this.diff) : 'adadPeek';
          this.combatStyleUntil = g.time + 1.4 + Math.random() * 1.1;
          this.peekPhase = 'strafe';
          this.peekPhaseT = this.combatStyle === 'jigglePeek' ? (0.13 + Math.random() * 0.07)
            : this.combatStyle === 'wideSwing' ? (0.32 + Math.random() * 0.20)
            : (0.16 + Math.random() * 0.12);
        }
        const style = peekTech > 0 ? (this.combatStyle || 'adadPeek') : 'basic';
        let allowRunGun = false;

        if (style === 'basic') {
          if (this.skill.strafe > 0.35 && dist > 220) {
            this.jiggleT -= dt;
            if (this.jiggleT <= 0) {
              this.jiggle = Math.random() < 0.42 ? 0 : (Math.random() < 0.5 ? -1 : 1);
              this.jiggleT = 0.22 + Math.random() * 0.34;
            }
            if (this.jiggle && (!cmd.attack || isSmgOrPistol || dist < 420)) {
              moveDir = (this._jig || (this._jig = new THREE.Vector3())).set(Math.cos(p.yaw) * this.jiggle, 0, -Math.sin(p.yaw) * this.jiggle);
            }
          }
        } else if (style === 'crouchCommit') {
          const canCrouch = this.skill.crouchSpray || (peekTech >= 0.4 && Math.random() < peekTech);
          if (this.crouchFight && g.time >= this.crouchUntil) {
            this.crouchFight = false;
            this.peekPhase = 'strafe';
            this.peekPhaseT = 0.18 + Math.random() * 0.10;
            this.peekDir = this._safeStrafeDir(-this.peekDir);
          } else if (!this.crouchFight && canCrouch && dist > 220 && dist < 1250 && w && (w.auto || this.burst >= 1)) {
            if (this.burst >= 1 || g.time >= this.reactAt) {
              this.crouchFight = true;
              this.crouchUntil = g.time + 0.9 + Math.random() * 0.6;
            }
          }
          if (this.crouchFight) {
            cmd.duck = true;
            const dSign = this._safeStrafeDir(this.peekDir);
            moveDir = (this._jig || (this._jig = new THREE.Vector3())).set(Math.cos(p.yaw) * dSign, 0, -Math.sin(p.yaw) * dSign);
            wantStop = false;
          } else if (dist > 200) {
            const dSign = this._safeStrafeDir(this.peekDir);
            moveDir = (this._jig || (this._jig = new THREE.Vector3())).set(Math.cos(p.yaw) * dSign, 0, -Math.sin(p.yaw) * dSign);
            wantStop = false;
          }
        } else {
          // adadPeek / jigglePeek / wideSwing — 真实 CS2 左右晃身 + 急停反拉 + 墙体避障防蹭墙
          this.peekPhaseT -= dt;
          if (this.peekPhaseT <= 0) {
            if (this.peekPhase === 'strafe') {
              this.peekPhase = 'brake';
              this.peekPhaseT = style === 'jigglePeek' ? (0.12 + Math.random() * 0.08)
                : style === 'wideSwing' ? (0.18 + Math.random() * 0.12)
                : (0.16 + Math.random() * 0.12);
            } else {
              this.peekPhase = 'strafe';
              this.peekDir = this._safeStrafeDir(-this.peekDir);
              this.peekPhaseT = style === 'jigglePeek' ? (0.13 + Math.random() * 0.07)
                : style === 'wideSwing' ? (0.32 + Math.random() * 0.20)
                : (0.16 + Math.random() * 0.12);
            }
          }
          if (style === 'wideSwing' && isSmgOrPistol && dist < 550) {
            allowRunGun = true;
            const dSign = this._safeStrafeDir(this.peekDir);
            moveDir = (this._jig || (this._jig = new THREE.Vector3())).set(Math.cos(p.yaw) * dSign, 0, -Math.sin(p.yaw) * dSign);
            wantStop = false;
          } else if (this.peekPhase === 'strafe' && dist > 180) {
            const dSign = this._safeStrafeDir(this.peekDir);
            moveDir = (this._jig || (this._jig = new THREE.Vector3())).set(Math.cos(p.yaw) * dSign, 0, -Math.sin(p.yaw) * dSign);
            wantStop = false;
          } else if (spd > (w?.speed || 220) * 0.35 && dist > 220 && (this.skill.counterStrafe || peekTech >= 0.45)) {
            moveDir = (this._brk || (this._brk = new THREE.Vector3())).set(-p.vel.x / spd, 0, -p.vel.z / spd);
            wantStop = false;
          }
          if (this.skill.crouchSpray && ((dist > 820 && w && w.auto && this.burst >= 2 && Math.random() < 0.035) || (p.health < 40 && dist > 450))) {
            this.crouchFight = true;
            this.crouchUntil = g.time + 0.9;
          }
          if (this.crouchFight) {
            if (g.time < this.crouchUntil) cmd.duck = true;
            else this.crouchFight = false;
          }
        }

        if (ready && w && Math.sqrt(aimErr) < tol + (w.auto && this.burst > 0 ? 0.065 : 0)) {
          const steady = allowRunGun || spd < w.speed * 0.4 || dist < 380 || (!w.auto && w.slot === 'secondary' && spd < 165);
          if (steady || dist < 520) {
            if (w.auto) {
              const maxBurst = dist > 1650 ? 2 + (Math.random() * 2 | 0) : dist > 920 ? 4 + (Math.random() * 4 | 0) : (this.diff === 'easy' ? 4 + (Math.random() * 3 | 0) : 30);
              if (this.burst < maxBurst) cmd.attack = true;
              if (p.shotsInBurst > this.burstCount) { this.burstCount = p.shotsInBurst; this.burst++; }
              if (this.burst >= maxBurst) {
                this.burst = 0;
                const bp = this.skill.burstPause || [0.18, 0.12];
                this.pauseUntil = g.time + (dist > 1650 ? bp[0] + 0.12 : bp[0]) + Math.random() * bp[1];
                if (this.diff === 'easy' || this.diff === 'normal') {
                  const re = this.skill.err * 0.45;
                  this.errYaw += (Math.random() - 0.5) * re;
                  this.errPitch += (Math.random() - 0.5) * re * 0.6;
                }
              }
            } else {
              const sg = this.skill.semiGap || 0.15;
              if (g.time - p.lastShot > (w.scoped ? Math.max(0.04, sg * 0.45) : sg + Math.random() * (sg * 0.65))) cmd.attack = !p.attackHeld;
            }
          }
        }
        // 实战掩体拉扯：换弹 / 大狙拉栓 / 残血时优先向就近遮断视线的掩体撤退
        const iq = this._iq();
        const itNow = p.activeItem();
        const reloading = !!(itNow && w && w.mag && (itNow.mag <= 0 || (p.reloadUntil && g.time < p.reloadUntil)));
        const awpChamber = !!(w && w.scoped && g.time < p.nextFire - 0.22 && iq.coverIQ >= 0.48);
        const lowHpRetreat = !!(p.health <= 38 && dist > 260 && iq.coverIQ >= 0.48);
        if ((reloading || awpChamber || lowHpRetreat) && (!this.coverPos || g.time >= this.coverUntil) && g.time >= this._coverCheckedAt) {
          this._coverCheckedAt = g.time + 0.45;
          const cov = this._findNearbyCover(t.pos, t.pos.y + Math.min(63, (t.height || 72) * 0.87));
          if (cov) {
            this.coverPos = cov;
            this.coverUntil = g.time + (reloading ? 1.5 : awpChamber ? 0.95 : 1.15);
            this.duelMode = 'cover';
          }
        }
        if ((reloading || awpChamber || lowHpRetreat) && this.coverPos && g.time < this.coverUntil) {
          const cdx = this.coverPos.x - p.pos.x, cdz = this.coverPos.z - p.pos.z;
          const cd = Math.hypot(cdx, cdz);
          if (cd > 24) {
            moveDir = (this._covMv || (this._covMv = new THREE.Vector3())).set(cdx / cd, 0, cdz / cd);
            wantStop = false;
          } else {
            moveDir = null;
            wantStop = true;
            if (reloading && itNow?.reserve > 0) cmd.reload = true;
          }
        }
      }
    } else {
      this.crouchFight = false; this.burst = 0;
      const iq = this._iq();
      const urgentBomb = (g.bomb?.state === 'planted' && ((p.team === 'CT' && g.bomb.timer < 14) || this.action === 'defuse')) || this.action === 'plant';
      const inDuel = !urgentBomb && !this.throwing && this.lastSeen && (g.time - this.lastSeen.t < 3.6) &&
        (g.time < this.duelUntil || g.time < this.coverUntil || g.time < this.postFlashSwingUntil);

      if (inDuel) {
        // 交火记忆：绝不敌人刚躲掩体就转身走掉！按战术执行 掩体撤退 / 闪拉 re-peek / 架枪死锁拐角
        if (this.coverPos && g.time < this.coverUntil) {
          const cdx = this.coverPos.x - p.pos.x, cdz = this.coverPos.z - p.pos.z;
          const cd = Math.hypot(cdx, cdz);
          if (cd > 26) {
            moveDir = (this._covMv || (this._covMv = new THREE.Vector3())).set(cdx / cd, 0, cdz / cd);
          } else {
            moveDir = null;
          }
        } else if (g.time < this.postFlashSwingUntil || this.duelMode === 'repeek' || this.duelMode === 'trade') {
          const ldx = this.lastSeen.pos.x - p.pos.x, ldz = this.lastSeen.pos.z - p.pos.z;
          const ld = Math.hypot(ldx, ldz);
          if (ld < 120) {
            this.duelUntil = 0;
            this.postFlashSwingUntil = 0;
            moveDir = this.followPath(dt);
          } else {
            const directBlocked = rayBlocked(g.world, p.pos.x, p.pos.y + 32, p.pos.z, ldx / ld, 0, ldz / ld, Math.min(ld, 180));
            if (directBlocked) {
              this.setGoal(this.lastSeen.pos.clone(), 'duelPush_' + ((this.lastSeen.pos.x >> 6) | 0) + '_' + ((this.lastSeen.pos.z >> 6) | 0));
              moveDir = this.followPath(dt);
            } else {
              moveDir = (this._mv || (this._mv = new THREE.Vector3())).set(ldx / ld, 0, ldz / ld);
            }
          }
        } else {
          // 架住拐角死等对方再拉出来
          moveDir = null;
          if (iq.coverIQ >= 0.55) {
            this.jiggleT -= dt;
            if (this.jiggleT <= 0) { this.jiggle = Math.random() < 0.72 ? 0 : (Math.random() < 0.5 ? -1 : 1); this.jiggleT = 0.28 + Math.random() * 0.45; }
            if (this.jiggle) {
              const dSign = this._safeStrafeDir(this.jiggle);
              moveDir = (this._holdJig || (this._holdJig = new THREE.Vector3())).set(Math.cos(p.yaw) * dSign, 0, -Math.sin(p.yaw) * dSign);
              this.walkMode = true;
            }
          }
        }
      } else {
        moveDir = this.followPath(dt);
      }

      // ---------- 智能墙边/门边预瞄（绝不隔墙透视锁人，也绝不赶路乱回头）----------
      const eye = p.eyePos(_a);
      if (moveDir) {
        if (!this._lastMoveDir) this._lastMoveDir = new THREE.Vector3();
        this._lastMoveDir.copy(moveDir);
      }
      let look = null;
      let allowSteepDrop = false;
      const callout = g.teamAI[p.team]?.plan?.callout;
      if (this.lastSeen && (g.time < this.suppressUntil || inDuel)) {
        if (!this._lastSeenProjPos || g.time >= this._lastSeenProjAt) {
          this._lastSeenProjAt = g.time + 0.16;
          const srcPos = this.lastSeen.visPos || this.lastSeen.pos;
          const proj = this._projectToVisibleCorner(eye, srcPos, {
            maxDist: 1250,
            moveDir: inDuel ? null : moveDir,
            allowBehind: inDuel,
          });
          this._lastSeenProjPos = proj;
        }
        if (this._lastSeenProjPos) {
          look = this._lastSeenProjPos;
          allowSteepDrop = true;
        }
      } else if (this.lookAt && g.time < this.lookUntil) {
        const fwdRef = moveDir || this._lastMoveDir;
        const dxL = this.lookAt.x - eye.x, dzL = this.lookAt.z - eye.z;
        const dL = Math.hypot(dxL, dzL) || 1;
        const forwardOk = !fwdRef || this.atGoal || dL < 520 || (dxL * fwdRef.x + dzL * fwdRef.z) / dL >= 0.05;
        if (forwardOk) {
          look = this.lookAt;
          allowSteepDrop = true;
        }
      } else if (callout && g.time - callout.t < 3.2 && p.pos.distanceTo(callout.pos) < 1200) {
        if (!this._calloutProjPos || g.time >= this._calloutProjAt) {
          this._calloutProjAt = g.time + 0.25;
          const fwdRef = moveDir || this._lastMoveDir;
          this._calloutProjPos = this._projectToVisibleCorner(eye, callout.pos, {
            maxDist: 1150,
            moveDir: this.atGoal ? null : fwdRef,
            allowBehind: this.atGoal,
          });
        }
        if (this._calloutProjPos) {
          look = this._calloutProjPos;
          allowSteepDrop = true;
        }
      } else if (this.atGoal && this.goalLook) {
        // CT 架点双角度轮巡 + 轻微晃身（绝不再像木桩一样呆站被偷背身）
        this.scanT -= dt;
        if (this.scanT <= 0) {
          this.scanAlt = !this.scanAlt && !!this.goalAltLook;
          this.scanT = this.scanAlt ? (0.8 + Math.random() * 0.7) : (2.4 + Math.random() * 2.2);
        }
        look = (this.scanAlt && this.goalAltLook) ? this.goalAltLook : this.goalLook;
        if (p.team === 'CT' && this.skill.strafe > 0.4 && !this.action) {
          this.jiggleT -= dt;
          if (this.jiggleT <= 0) { this.jiggle = Math.random() < 0.65 ? 0 : (Math.random() < 0.5 ? -1 : 1); this.jiggleT = 0.35 + Math.random() * 0.6; }
          if (this.jiggle && p.pos.distanceTo(this.goal) < 42) {
            moveDir = (this._holdJig || (this._holdJig = new THREE.Vector3())).set(Math.cos(p.yaw) * this.jiggle, 0, -Math.sin(p.yaw) * this.jiggle);
            this.walkMode = true;
          }
        }
      } else if (moveDir) {
        if (g.time >= (this.dangerCheckAt || 0)) {
          this.dangerCheckAt = g.time + 0.4;
          const dl = g.botLearner?.getNearbyDangerLook(g.map?.id, p.pos, p.team, moveDir, this.diff);
          if (dl) {
            const cornerDl = this._projectToVisibleCorner(eye, { x: dl.x, y: dl.footY ?? p.pos.y, z: dl.z }, {
              maxDist: 1150,
              moveDir,
              allowBehind: false,
            });
            if (cornerDl) {
              this.dangerLook = (this.dangerLook || new THREE.Vector3()).copy(cornerDl);
            } else {
              this.dangerLook = null;
            }
          } else {
            this.dangerLook = null;
          }
        }
        if (this.dangerLook) {
          const dxD = this.dangerLook.x - eye.x, dzD = this.dangerLook.z - eye.z;
          const dD = Math.hypot(dxD, dzD) || 1;
          if ((dxD * moveDir.x + dzD * moveDir.z) / dD >= 0.15) look = this.dangerLook;
        }
        if (!look) {
          // 切角预瞄（墙边 / 门框边缘，而非隔墙瞄中心点）
          const preAim = this._computeCornerEdgePreAim(eye, moveDir);
          if (preAim) {
            look = preAim;
          } else if (this.routeLook) {
            const dxR = this.routeLook.x - eye.x, dzR = this.routeLook.z - eye.z;
            const dLook = Math.hypot(dxR, dzR);
            if (dLook < 1100 && dLook > 110 && (dxR * moveDir.x + dzR * moveDir.z) / dLook >= 0.15) {
              look = this.routeLook;
            }
          }
        }
      }

      if (look) {
        const hDist = Math.hypot(look.x - eye.x, look.z - eye.z);
        if (hDist > 24) this.desiredYaw = Math.atan2(-(look.x - eye.x), -(look.z - eye.z));
        if (hDist > 90) {
          const rawPitch = Math.atan2(look.y - eye.y, hDist);
          const minP = (allowSteepDrop && (eye.y - look.y) > 48 && hDist > 180) ? -0.44 : -0.14;
          this.desiredPitch = Math.max(minP, Math.min(0.28, rawPitch));
        } else {
          this.desiredPitch = 0;
        }
      } else if (moveDir) {
        this.desiredYaw = Math.atan2(-moveDir.x, -moveDir.z);
        const aheadY = this._headY(p.pos.x + moveDir.x * 180, p.pos.z + moveDir.z * 180, p.pos.y);
        const slopePitch = Math.atan2(aheadY - eye.y, 180);
        this.desiredPitch = Math.max(-0.14, Math.min(0.24, slopePitch));
      }

      // 安全时机换弹（刚交火压制期内若弹匣还有 >=4 发则架枪不急着换弹防反拉）
      const it = p.activeItem(), w = p.activeWeapon();
      if (it && w && w.mag && it.reserve > 0) {
        const safe = g.time >= this.suppressUntil && g.time >= this.hurtUntil && !inDuel;
        if (it.mag === 0 || (safe && it.mag < w.mag * 0.55)) cmd.reload = true;
      }
    }
    } // end if (!fullBlind)

    // ---------- 安放 / 拆除 / 战术投掷 ----------
    if (this.action === 'plant') { moveDir = null; cmd.duck = true; cmd.attack = true; }
    if (this.action === 'defuse') {
      moveDir = null; cmd.duck = true; cmd.use = true;
      const b = g.bomb.pos; const eye = p.eyePos(_a);
      this.desiredYaw = Math.atan2(-(b.x - eye.x), -(b.z - eye.z));
      this.desiredPitch = Math.atan2(b.y - eye.y, Math.hypot(b.x - eye.x, b.z - eye.z));
    }
    if (this.throwing) {
      // 任何距离见到敌人或受击：立刻中断丢雷切回主武器反打！
      if (this.target || g.time < this.hurtUntil) {
        this.throwing = null;
        p.pinPulled = false;
        const back = p.inv?.primary && (p.inv.primary.mag > 0 || p.inv.primary.reserve > 0) ? 'primary' : p.inv?.secondary ? 'secondary' : 'knife';
        if (p.slot === 'grenade') switchSlot(g, p, back);
      } else {
        moveDir = null;
        this.desiredYaw = this.throwing.yaw; this.desiredPitch = this.throwing.pitch;
        const btn = this.throwing.underhand ? 'attack2' : 'attack';
        if (p.slot === 'grenade' && g.time >= p.drawUntil) {
          if (!p.pinPulled) cmd[btn] = true;
          else if (Math.abs(angDiff(p.yaw, this.throwing.yaw)) < 0.04 && Math.abs(p.pitch - this.throwing.pitch) < 0.04) {
            cmd.attack = false; cmd.attack2 = false; this.throwing.done = true;
          } else cmd[btn] = true;
        }
        if (this.throwing.done || g.time > this.throwing.until) {
          const threw = this.throwing;
          this.throwing = null;
          if (threw.done && threw.id === 'flashbang' && this._iq().utilityIQ >= 0.45) {
            // 真人级 闪光弹 → 立即拉出清点 (Pop-Flash Swing)
            this.postFlashSwingUntil = g.time + 2.3;
            this.duelUntil = Math.max(this.duelUntil, g.time + 2.5);
            this.duelMode = 'repeek';
          }
        }
      }
    }

    // ---------- 转向（平滑 + 角速度上限）----------
    const sm = fullBlind ? 2 : halfBlind ? Math.max(3, this.skill.smooth * 0.45) : this.skill.smooth;
    const dyaw = angDiff(this.desiredYaw, p.yaw), dp = this.desiredPitch - p.pitch;
    const k = 1 - Math.exp(-dt * sm);
    let sy = dyaw * k, sp = dp * k;
    const maxT = (fullBlind ? 120 : this.skill.maxTurn) * DEG * dt;
    sy = Math.max(-maxT, Math.min(maxT, sy)); sp = Math.max(-maxT, Math.min(maxT, sp));
    p.yaw += sy; p.pitch = Math.max(-1.48, Math.min(1.48, p.pitch + sp));
    if (fullBlind) p.yaw += Math.sin(g.time * 3 + p.id) * dt * 1.1;

    // 双胡须射线实时避障（滑过门框、箱角与拐角，避免顶墙死磕）
    if (moveDir && !wantStop && !this.atGoal) {
      this._steerAvoidObstacles(moveDir);
    }

    // ---------- 输出移动指令（支持侧身预瞄推进！）----------
    cmd.yaw = p.yaw; cmd.pitch = p.pitch;
    if ((moveDir && !wantStop) || (moveDir && this.jiggle && wantStop)) {
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      const f = moveDir.x * fx + moveDir.z * fz, s = moveDir.x * rx + moveDir.z * rz;
      const m = Math.max(Math.abs(f), Math.abs(s), 1e-3);
      cmd.forward = f / m; cmd.side = s / m;
      if (this.walkMode) cmd.walk = true;
    } else {
      cmd.forward = 0; cmd.side = 0;
    }

    // 三层防卡死脱困（基于真实位移检测 + 一致方向绕行 + 仅在矮障/短脉冲时跳跃；梯子攀爬时跳过）
    if (moveDir && !wantStop && !this.atGoal && !this.throwing && !this.action && !p.onLadder && !cmd.ladderDir) {
      const moved = Math.hypot(p.pos.x - this._progX, p.pos.z - this._progZ);
      if (moved >= 42 || this._progT === 0) {
        this._progX = p.pos.x; this._progZ = p.pos.z; this._progT = g.time;
        this.stuckT = 0; this._failCount = 0;
      } else if (g.time - this._progT > 0.45 || p.speed2D() < 28) {
        this.stuckT += dt;
        // 决定性选择更开阔的绕行侧并锁定方向，避免左右鬼畜抖动
        if (this.stuckT > 0.35 && (!this.unstick || g.time >= this.unstick)) {
          this._unstickDir = this._pickOpenSide(moveDir);
          this.unstick = g.time + 0.5;
        }
        if (this.stuckT > 0.35) {
          cmd.side = this._unstickDir;
        }
        // 仅当前方齐腰受阻且头顶空旷，或长时间卡住触发单次 0.25s 短跳脉冲，杜绝卡门原地无限蹦
        const lowStepHit = rayBlocked(g.world, p.pos.x, p.pos.y + 18, p.pos.z, moveDir.x, 0, moveDir.z, 38)
          && !rayBlocked(g.world, p.pos.x, p.pos.y + 62, p.pos.z, moveDir.x, 0, moveDir.z, 40);
        if ((lowStepHit && this.stuckT > 0.25 && g.time >= this._hopUntil) ||
            (this.stuckT > 0.9 && this.stuckT < 1.15 && g.time >= this._hopUntil)) {
          this._hopUntil = g.time + 0.65;
          cmd.jump = true;
        }

        // 智能双架 (Hard/Master/Expert): 限定最长 1.4s + 6s 冷却，绝不永久蹲卡
        if (this.skill.doubleBoost && this.stuckT > 0.65 && g.time >= this._boostCooldown) {
          const ally = g.players.find(x => x.alive && x.team === p.team && x !== p && Math.abs(x.pos.y - p.pos.y) < 36 && p.pos.distanceToSquared(x.pos) < 2500);
          if (ally) {
            if (!this._boostUntil) this._boostUntil = g.time + 1.4;
            if (g.time < this._boostUntil) {
              if (p.id > ally.id) { cmd.duck = true; cmd.jump = false; cmd.forward = 0; cmd.side = 0; }
              else { cmd.jump = true; }
            } else {
              this._boostUntil = 0;
              this._boostCooldown = g.time + 6.0;
            }
          }
        }

        if (this.stuckT > 1.5) {
          this._failCount++;
          this.stuckT = 0;
          this._progT = g.time;
          this._progX = p.pos.x; this._progZ = p.pos.z;
          this._unstickDir = -this._unstickDir;
          this.unstick = g.time + 0.55;
          if (this.path && this.pathIdx + 1 < this.path.length) {
            this.pathIdx++;
          } else {
            this.path = null; this.repathAt = 0;
          }
          if (this._failCount >= 2) {
            this._failCount = 0;
            // 若当前推进路段反复受阻，主动切向下一个路点或刷新目标点防止死循环
            const rt = spotsOf(g.map).routes[this.route];
            if (p.team === 'T' && rt && this.stage + 1 < (rt.next?.length || 0)) this.stage++;
            this.siteSpot = null;
            this.path = null; this.repathAt = 0;
          }
        }
      } else {
        this.stuckT = Math.max(0, this.stuckT - dt * 2);
      }
    }
    if (this.unstick && g.time < this.unstick && !wantStop && !this.atGoal) {
      cmd.side = this._unstickDir;
    }
    return cmd;
  }

  _safeStrafeDir(dirSign = 1) {
    const g = this.game, p = this.p;
    if (dirSign === this._safeStrafeIn && g.time < this._safeStrafeAt) {
      return this._safeStrafeOut;
    }
    const rx = Math.cos(p.yaw) * dirSign, rz = -Math.sin(p.yaw) * dirSign;
    const res = rayBlocked(g.world, p.pos.x, p.pos.y + 30, p.pos.z, rx, 0, rz, 42) ? -dirSign : dirSign;
    this._safeStrafeIn = dirSign;
    this._safeStrafeOut = res;
    this._safeStrafeAt = g.time + 0.10;
    return res;
  }

  _pickOpenSide(dir) {
    const g = this.game, p = this.p;
    const rx = -dir.z, rz = dir.x;
    const hL = g.world.raycast(p.pos.x, p.pos.y + 30, p.pos.z, -rx, 0, -rz, 64, null, _rcOut);
    const dL = hL ? hL.t : 64;
    const hR = g.world.raycast(p.pos.x, p.pos.y + 30, p.pos.z, rx, 0, rz, 64, null, _rcOut2);
    const dR = hR ? hR.t : 64;
    if (Math.abs(dR - dL) > 6) return dR > dL ? 1 : -1;
    return ((p.id || 0) & 1) ? 1 : -1;
  }

  _steerAvoidObstacles(moveDir) {
    const g = this.game, p = this.p;
    const oy = p.pos.y + 30;
    const dx = moveDir.x, dz = moveDir.z;
    const cHit = g.world.raycast(p.pos.x, oy, p.pos.z, dx, 0, dz, 36, null, _rcOut);
    const cT = cHit ? cHit.t : -1;
    if (!cHit && this.stuckT < 0.2) return;
    const cosA = 0.848, sinA = 0.53; // ~32°
    const lx = dx * cosA + dz * sinA, lz = -dx * sinA + dz * cosA;
    const rx = dx * cosA - dz * sinA, rz = dx * sinA + dz * cosA;
    const lHit = g.world.raycast(p.pos.x, oy, p.pos.z, lx, 0, lz, 48, null, _rcOut);
    const dL = lHit ? lHit.t : 48;
    const rHit = g.world.raycast(p.pos.x, oy, p.pos.z, rx, 0, rz, 48, null, _rcOut);
    const dR = rHit ? rHit.t : 48;
    if (!lHit && !rHit && cT < 0) return;
    const side = Math.abs(dR - dL) > 4 ? (dR > dL ? 1 : -1) : this._unstickDir;
    const weight = cT >= 0 ? Math.max(0.55, 1 - cT / 36) : 0.45;
    // 垂直于 moveDir 的左右方向
    const px = -dz * side, pz = dx * side;
    const nx = dx + px * weight * 1.4, nz = dz + pz * weight * 1.4;
    const nl = Math.hypot(nx, nz) || 1;
    moveDir.x = nx / nl; moveDir.z = nz / nl;
  }

  lastSeenRecent() { return this.lastSeen && this.game.time - this.lastSeen.t < 4.2; }

  followPath(dt) {
    const p = this.p, g = this.game;
    this.atGoal = false;
    if (!this.goal) return null;
    if (!this.path || g.time > this.repathAt) {
      if ((g._pathTick === g.time) && (g._pathCount >= 3)) {
        // 分帧限流，保持 120FPS 零尖峰
      } else {
        if (g._pathTick !== g.time) { g._pathTick = g.time; g._pathCount = 0; }
        g._pathCount++;
        const gy = g.map.isValveMap
          ? this.goal.y
          : (this.goalUpper ? (g.map.bridgeTopAt ? g.map.bridgeTopAt(this.goal.x, this.goal.z) : this.goal.y) : this.goal.y);
        this.path = g.map.findPath(p.pos.x, p.pos.z, this.goal.x, this.goal.z, p.pos.y, gy);
        this.pathIdx = 1;
        this.repathAt = g.time + 2.2 + Math.random() * 0.9;
      }
    }
    if (!this.path) return null;
    while (this.pathIdx < this.path.length) {
      const wp = this.path[this.pathIdx];
      const d = Math.hypot(wp.x - p.pos.x, wp.z - p.pos.z);
      const dy = Math.abs(wp.y - p.pos.y);
      const last = this.pathIdx === this.path.length - 1;
      if (wp.isLadder) {
        if (d < 46 && dy < 28) this.pathIdx++;
        else break;
      } else if (d < (last ? 22 : 50) && dy < (last ? 48 : 64)) {
        this.pathIdx++;
      } else {
        break;
      }
    }
    if (this.pathIdx >= this.path.length) { this.atGoal = true; return null; }
    const wp = this.path[this.pathIdx];
    if (wp.isLadder) {
      const lad = wp.ladder;
      const lx = lad ? (lad.x + (lad.nx || 0) * 18) : wp.x;
      const lz = lad ? (lad.z + (lad.nz || 0) * 18) : wp.z;
      const dLad = Math.hypot(lx - p.pos.x, lz - p.pos.z);
      if (dLad < 44) {
        this.cmd.ladderDir = wp.ladderDir || (wp.y >= p.pos.y ? 1 : -1);
      }
      const vxL = lx - p.pos.x, vzL = lz - p.pos.z;
      const vlL = Math.hypot(vxL, vzL);
      if (vlL > 4) return (this._mv || (this._mv = new THREE.Vector3())).set(vxL / vlL, 0, vzL / vlL);
      return (this._mv || (this._mv = new THREE.Vector3())).set(-(lad?.nx || 0), 0, -(lad?.nz || 0));
    }
    let vx = wp.x - p.pos.x, vz = wp.z - p.pos.z;
    const vl = Math.hypot(vx, vz);
    if (vl < 1) return null;
    vx /= vl; vz /= vl;

    // 抱团防挤叠分流：队友并排推进时施加轻微横向错位，避免卡门和串糖葫芦被一梭子穿死
    let sepX = 0, sepZ = 0;
    for (const q of g.players) {
      if (q === p || !q.alive || q.team !== p.team || Math.abs(q.pos.y - p.pos.y) > 45) continue;
      const dx = p.pos.x - q.pos.x, dz = p.pos.z - q.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1 && d2 < 68 * 68) {
        const d = Math.sqrt(d2), w = (68 - d) / 68 * 0.55;
        sepX += (dx / d) * w; sepZ += (dz / d) * w;
      }
    }
    const fx = vx + sepX, fz = vz + sepZ;
    const fl = Math.hypot(fx, fz) || 1;
    return (this._mv || (this._mv = new THREE.Vector3())).set(fx / fl, 0, fz / fl);
  }

  setGoal(pos, key, look = null, altLook = null, upper = false) {
    if (key !== this.goalKey) {
      this.goalKey = key; this.goal = pos; this.goalUpper = upper;
      this.path = null; this.repathAt = 0;
    }
    this.goalLook = look;
    this.goalAltLook = altLook;
  }

  // 视觉感知（带距离/视野提前剪枝 + 对称 60ms 墙体视线缓存 + 双阶段闪光致盲）
  perceive() {
    const g = this.game, p = this.p;
    const flashRem = Math.max(0, (p.flashUntil || 0) - g.time);
    const flashDur = p.flashDur || 0;
    const fullBlind = flashRem > Math.max(0.22, flashDur * 0.12);
    const halfBlind = !fullBlind && flashRem > 0.02;
    if (fullBlind) {
      this._wasFullBlind = true;
      this.target = null;
      return;
    }
    if (this._wasFullBlind) {
      this._wasFullBlind = false;
      this._postFlashRecoverUntil = g.time + (0.28 + Math.random() * 0.18);
    }
    const maxSight = halfBlind ? 750 : 5800;
    const maxSight2 = maxSight * maxSight;
    const eye = p.eyePos(_pEye);
    const fwd = p.forward(_pFwd);
    const cosFov = Math.cos(this.skill.fov * DEG);
    const losCache = g._losCache || (g._losCache = new Map());
    const nowT = g.time;
    const pid = p.id;
    let best = null, bestD = Infinity;
    for (const e of g.players) {
      if (!e.alive || e.team === p.team) continue;
      // 距离与水平粗剪枝，避免在视野外/超距敌人上调用 headPos 与 raycast
      const rdx = e.pos.x - eye.x, rdz = e.pos.z - eye.z;
      const d2xz = rdx * rdx + rdz * rdz;
      if (d2xz > maxSight2) continue;
      if (d2xz > 240 * 240 && e !== this.target) {
        const dxy = Math.sqrt(d2xz);
        const dotApprox = (rdx * fwd.x + rdz * fwd.z) / dxy;
        if (dotApprox < cosFov - 0.18) continue;
      }
      headPos(e, _pHead);
      _pChest.set(e.pos.x, e.pos.y + e.height * 0.6, e.pos.z);
      let vis = false, d = 0;
      const eid = e.id;
      const pairKey = pid < eid ? ((pid << 10) | eid) : ((eid << 10) | pid);
      for (let pi = 0; pi < 2; pi++) {
        const tp = pi === 0 ? _pHead : _pChest;
        _pDir.subVectors(tp, eye); d = _pDir.length();
        if (d < 1e-3 || d > maxSight) break;
        _pDir.divideScalar(d);
        const inFov = _pDir.dot(fwd) > cosFov || d < 240 || e === this.target;
        if (!inFov) continue;
        // 对称 60ms 墙体视线缓存（仅缓存头部主射线，大幅减少混战时成对机器人重复检测）
        let wallBlocked;
        if (pi === 0) {
          const cached = losCache.get(pairKey);
          if (cached && nowT - cached.t < 0.06) {
            wallBlocked = cached.blk;
          } else {
            wallBlocked = rayBlocked(g.world, eye.x, eye.y, eye.z, _pDir.x, _pDir.y, _pDir.z, d);
            if (cached) { cached.t = nowT; cached.blk = wallBlocked; }
            else losCache.set(pairKey, { t: nowT, blk: wallBlocked });
          }
        } else {
          wallBlocked = rayBlocked(g.world, eye.x, eye.y, eye.z, _pDir.x, _pDir.y, _pDir.z, d);
        }
        if (wallBlocked) continue;
        if (g.smokeBlocks(eye, tp)) continue;
        vis = true; break;
      }
      if (vis) {
        const score = d * (e === this.target ? 0.62 : 1);
        if (score < bestD) { bestD = score; best = e; }
      }
    }
    if (best) {
      if (best !== this.target) {
        this.target = best;
        const sk = this.skill;
        const r = sk.reaction[0] + Math.random() * (sk.reaction[1] - sk.reaction[0]);
        const dir = _pDir.subVectors(best.pos, p.pos).normalize();
        const off = 1 - Math.max(0, dir.dot(fwd));
        const bonus = g.botLearner
          ? g.botLearner.getCombatBonus(g.map?.id, p.pos, best, off < 0.18, this.diff)
          : { reactionMul: 1, errMul: 1, errFloorMul: 1, headBonus: 0, sprayBonus: 0, aimHeightScale: 1 };
        this._aimHeightScale = bonus.aimHeightScale || 1;
        this._errFloorMul = bonus.errFloorMul ?? 1;
        this._sprayBonus = bonus.sprayBonus || 0;
        if (g.botLearner) {
          this.combatStyle = g.botLearner.pickCombatStyle(g.map?.id, p.activeWeapon(), p.pos.distanceTo(best.pos), this.diff);
        } else {
          this.combatStyle = 'adadPeek';
        }
        this.combatStyleUntil = g.time + 1.4 + Math.random() * 1.1;
        const contactDist = p.pos.distanceTo(best.pos);
        const wContact = p.activeWeapon();
        const isSmgOrPistolC = !!(wContact && (wContact.slot === 'secondary' || wContact.id === 'mp9' || wContact.id === 'mac10'));
        const iqC = this._iq();
        if (!isSmgOrPistolC && contactDist > 260 && (this.skill.counterStrafe || iqC.crosshairIQ >= 0.45)) {
          // 步枪/狙击遇敌首帧立刻急停开枪，绝不盲目横跑拉散弹道
          this.peekPhase = 'brake';
          this.peekPhaseT = 0.14 + Math.random() * 0.08;
        } else {
          this.peekPhase = 'strafe';
          this.peekPhaseT = this.combatStyle === 'jigglePeek' ? (0.13 + Math.random() * 0.07)
            : this.combatStyle === 'wideSwing' ? (0.32 + Math.random() * 0.20)
            : (0.16 + Math.random() * 0.12);
        }
        this.duelUntil = g.time + 2.6;
        this.duelMode = 'hold';
        this.crouchFight = false;
        this.crouchUntil = 0;
        // 预瞄缩短反应比例按难度分级（简单不享预瞄加速，困难以上明显更快；白屏余光翻倍延迟）
        const preCut = this.skill.preAimCut ?? 0.85;
        const flashMul = halfBlind ? 2.2 : 1.0;
        let reactAt = g.time + r * (preCut + off * (1.5 - preCut)) * bonus.reactionMul * flashMul;
        if (g.time < this._postFlashRecoverUntil) reactAt = Math.max(reactAt, this._postFlashRecoverUntil);
        this.reactAt = reactAt;
        const reactDelay = Math.max(0.05, this.reactAt - g.time);
        // 人类视觉-运动延迟：前 ~55% 反应时间内准星保持原预瞄点，随后才启动甩枪
        let aimReactAt = g.time + Math.min(0.24, reactDelay * 0.55);
        if (g.time < this._postFlashRecoverUntil) aimReactAt = Math.max(aimReactAt, this._postFlashRecoverUntil - 0.06);
        this.aimReactAt = aimReactAt;
        this.aimHead = Math.random() < Math.min(0.95, sk.head + bonus.headBonus);
        this._trackTargetId = best.id;
        if (this.aimHead) headPos(best, this.trackPos);
        else this.trackPos.set(best.pos.x, best.pos.y + best.height * 0.68 * this._aimHeightScale, best.pos.z);
        this.trackVel.set(0, 0, 0);
        this.reaimAt = this.aimReactAt;
        const errFlashMul = halfBlind ? 2.4 : 1.0;
        const e = sk.err * (0.55 + Math.random() * 0.8) * (1 + Math.min(1, best.speed2D() / 250) * 0.55) * bonus.errMul * errFlashMul;
        this.errYaw = (Math.random() - 0.5) * 2 * e; this.errPitch = (Math.random() - 0.5) * e;
        this.burst = 0; this.burstCount = p.shotsInBurst;
        g.teamAI[p.team]?.report(best.pos, best, 'spot');
        if (Math.random() < 0.32) g.radio(p, best.inv?.c4 ? 'Spotted the bomb carrier!' : 'Enemy spotted!');
      } else if (best.inv?.c4) {
        g.teamAI[p.team]?.report(best.pos, best, 'spot');
      }
      if (!this.lastSeen) this.lastSeen = { pos: new THREE.Vector3(), visPos: new THREE.Vector3(), eyeY: 0, t: 0 };
      if (!this.lastSeen.visPos) this.lastSeen.visPos = new THREE.Vector3();
      // visPos 精确记录最后可见脚底（供墙边预瞄使用），pos 保留 0.14s 移动趋势（供压制/清点道具）
      this.lastSeen.visPos.set(best.pos.x, best.pos.y, best.pos.z);
      this.lastSeen.pos.set(best.pos.x + best.vel.x * 0.14, best.pos.y, best.pos.z + best.vel.z * 0.14);
      this.lastSeen.eyeY = best.pos.y + Math.min(63, Math.max(40, (best.height || 72) * 0.87));
      this.lastSeen.t = g.time;
      this._lastSeenProjAt = 0;
      this.suppressUntil = g.time + 2.2;
      this.duelUntil = Math.max(this.duelUntil, g.time + 2.2);
      (best.spottedBy || (best.spottedBy = {}))[p.team] = g.time + 1.4;
    } else if (this.target) {
      const iq = this._iq();
      this.target = null;
      this.duelUntil = g.time + (1.3 + iq.tradeIQ * 1.3);
      const it = p.activeItem();
      const w = p.activeWeapon();
      const needSafe = p.health <= 40 || (it && w && w.mag && it.mag <= 3);
      const fightingAlly = g.players.some(q => q !== p && q.alive && q.team === p.team &&
        ((q.brain?.target && q.brain.target.alive) || (!q.isBot && g.time - (q.lastShot || -10) < 0.9)) &&
        p.pos.distanceTo(q.pos) < 850);
      if (needSafe && this.lastSeen) {
        const cov = this._findNearbyCover(this.lastSeen.pos, this.lastSeen.eyeY);
        if (cov) {
          this.coverPos = cov;
          this.coverUntil = g.time + 1.4;
          this.duelMode = 'cover';
        } else {
          this.duelMode = 'hold';
        }
      } else if (g.time >= this.nextNadeAt && this.lastSeen && Math.random() < (0.30 + iq.utilityIQ * 0.45) * (this.skill.utilityProb ?? 0.6)) {
        const threw = this.tryUtility('flush');
        this.duelMode = threw ? 'flush' : 'hold';
      } else if (g.map?.mode === 'aim') {
        this.duelMode = Math.random() < 0.55 ? 'repeek' : 'hold';
      } else if (fightingAlly && iq.tradeIQ >= 0.45) {
        this.duelMode = 'trade';
      } else if (p.team === 'CT' || w?.scoped) {
        this.duelMode = Math.random() < 0.75 ? 'hold' : 'repeek';
      } else {
        this.duelMode = Math.random() < 0.55 ? 'repeek' : 'hold';
      }
    }
  }

  // 战术决策
  strategize() {
    const g = this.game, p = this.p, map = g.map;
    this.action = null; this.walkMode = false; this.routeLook = null;
    if (!p.alive) return;

    const priOk = p.inv.primary && (p.inv.primary.mag > 0 || p.inv.primary.reserve > 0);
    const want = priOk ? 'primary' : p.inv.secondary ? 'secondary' : 'knife';
    if (!this.throwing && p.slot !== want && (p.slot !== 'c4' || this.target || g.time < this.hurtUntil) && !(p.slot === 'grenade' && p.pinPulled)) {
      switchSlot(g, p, want);
    }
    if (g.freeze) { this.goal = null; return; }
    if (map.mode === 'aim') { this.strategizeAim(); return; }

    const bomb = g.bomb;

    // ================== T 阵营战术 ==================
    if (p.team === 'T') {
      const plan = g.teamAI.T.plan;
      // 1) C4 掉落：距离最近的两名 T 一起去拾取与掩护
      if (bomb.state === 'dropped') {
        const ts = g.players.filter(q => q.alive && q.team === 'T' && q.isBot);
        ts.sort((a, b) => a.pos.distanceTo(bomb.pos) - b.pos.distanceTo(bomb.pos));
        if (ts[0] === p || (ts[1] === p && p.pos.distanceTo(bomb.pos) < 800)) {
          const [bcx, bcz] = map.cellOf(bomb.pos.x, bomb.pos.z);
          const bombUpper = map.inside(bcx, bcz) && map.isUpperBridgeY(map.idx(bcx, bcz), bomb.pos.y);
          this.setGoal(bomb.pos.clone(), 'pickupC4_' + (bomb.pos.x | 0), null, null, bombUpper);
          return;
        }
      }

      // 2) C4 已安放：分散占据包点高威胁交叉守包位（大坑、鹅位、A小、悬崖 / B后点、B通、B门）
      if (bomb.state === 'planted') {
        const site = bomb.site;
        if (!this.postSpot || this.postSpot.site !== site) {
          const list = site === 'A' ? spotsOf(map).postA : spotsOf(map).postB;
          const s = list[(p.id + this.packRank) % list.length];
          const lk = spotVec(map, s.look); lk.y = this._headY(lk.x, lk.z, lk.y);
          const al = s.alt ? spotVec(map, s.alt) : null;
          if (al) al.y = this._headY(al.x, al.z, al.y);
          this.postSpot = {
            site,
            pos: jitterCell(map, s.c, 0.8),
            upper: !map.isValveMap && !!s.c[2],
            look: lk,
            alt: al,
          };
        }
        // 听到拆包声时主动拉出打拆包者！
        if (bomb.defuser && p.pos.distanceTo(bomb.pos) < 1100) {
          const [bcx, bcz] = map.cellOf(bomb.pos.x, bomb.pos.z);
          const bombUpper = map.inside(bcx, bcz) && map.isUpperBridgeY(map.idx(bcx, bcz), bomb.pos.y);
          this.setGoal(bomb.pos.clone(), 'peekDefuser', bomb.pos.clone().setY(bomb.pos.y + 42), null, bombUpper);
          return;
        }
        this.setGoal(this.postSpot.pos, 'post_' + site, this.postSpot.look, this.postSpot.alt, this.postSpot.upper);
        return;
      }

      if (!plan) return;

      // 3) 身边队友交火（<850 单位）：立即协同拉出补枪 (Trade Peek)，绝不看戏！
      const fightingAlly = g.players.find(q => q !== p && q.alive && q.team === 'T' &&
        ((q.brain?.target && q.brain.target.alive) || (!q.isBot && g.time - q.lastShot < 0.9)) &&
        p.pos.distanceTo(q.pos) < 850);
      if (fightingAlly && !p.inv.c4) {
        plan.executing = true;
        const enemyTarget = fightingAlly.brain?.target;
        if (enemyTarget && !this.target) {
          const eyeT = p.eyePos(_a);
          const edgeT = this._projectToVisibleCorner(eyeT, enemyTarget.pos, { maxDist: 950, moveDir: this._lastMoveDir, allowBehind: false });
          if (edgeT) {
            this.lookAt = edgeT;
            this.lookUntil = g.time + 1.5;
            if (this._iq().tradeIQ >= 0.5) {
              this.duelMode = 'trade';
              this.duelUntil = Math.max(this.duelUntil, g.time + 1.5);
            }
          }
        }
      }

      // 4) 推进时机控制：全员在集结点会合或时间到达即同步投掷闪烟集体冲锋！
      const sp = spotsOf(map);
      const rt = sp.routes[this.route] || sp.routes.A_long;
      if (!plan.executing) {
        const sameLaneBots = g.players.filter(q => q.alive && q.team === 'T' && q.isBot && q.brain?.route === this.route);
        const rallyPt = spotVec(map, rt.rally);
        const readyCount = sameLaneBots.filter(q => q.pos.distanceTo(rallyPt) < 300).length;
        if (g.roundClock <= plan.exec || (sameLaneBots.length > 0 && readyCount >= Math.max(1, sameLaneBots.length - 1))) {
          plan.executing = true;
        }
      }

      // 5) 携带 C4 者：二线跟进，不抢第一枪位；进包点且周围安全时立即找箱后下包
      const siteKey = rt.site || plan.site;
      const plantList = siteKey === 'A' ? sp.plantA : sp.plantB;
      if (p.inv.c4) {
        if (!this.plantSpot) {
          const pc = plantList[p.id % plantList.length];
          this.plantSpot = jitterCell(map, pc, 0.5);
          this.plantUpper = !map.isValveMap && !!pc[2];
        }
        const entryAhead = g.players.some(q => q !== p && q.alive && q.team === 'T' &&
          (map.inSite(q.pos) === siteKey || q.pos.distanceTo(this.plantSpot) < p.pos.distanceTo(this.plantSpot) - 80));
        if (map.inSite(p.pos) === siteKey) {
          this.setGoal(this.plantSpot, 'toPlant_' + siteKey, null, null, !!this.plantUpper);
          if (p.pos.distanceTo(this.plantSpot) < 125 && !this.target && g.time >= this.hurtUntil) {
            if (p.slot !== 'c4') switchSlot(g, p, 'c4');
            this.action = 'plant';
          }
          return;
        }
        // 若还没有破点手进点，携包者紧跟同路破点手推进，不单走送包
        if (!plan.executing || (!entryAhead && g.players.some(q => q !== p && q.alive && q.team === 'T'))) {
          // 走常规抱团路线节点，但保持略靠后
        } else {
          this.setGoal(this.plantSpot, 'rushPlant_' + siteKey, null, null, !!this.plantUpper);
          return;
        }
      }

      // 7) 抱团集结 → 同步投掷进点烟闪 → 集体突破清点
      if (!plan.executing) {
        this.setGoal(jitterCell(map, rt.rally, 1.8), 'rally_' + this.route, null, null, !map.isValveMap && !!rt.rally[2]);
        if (this.atGoal && !this.execNadeDone && g.time >= this.nextNadeAt) this.tryUtility('exec');
        return;
      }

      // 静步控声（non-rush 靠近敌人报点 <680u 时悄然静步摸近抓侧身）
      if (!plan.rush && !this.target && g.time >= this.hurtUntil && g.roundClock > 25 && this._iq().stealthIQ >= 0.45 && plan.callout && g.time - plan.callout.t < 6 && p.pos.distanceTo(plan.callout.pos) < 680) {
        this.walkMode = true;
      }

      // 同步投掷破点烟/闪（物理校验 + 冷却，单回合可投多颗有用道具）
      if (!this.execNadeDone && g.time >= this.nextNadeAt && this.stage <= 1 && Math.random() < 0.55 * (this.skill.utilityProb ?? 0.6)) {
        this.tryUtility('exec');
      }

      // 抱团队伍间距控制（仅开局前 12 秒生效，防止后期拖慢节奏或原地等待）
      const packMates = g.players.filter(q => q !== p && q.alive && q.team === 'T' && q.isBot && q.brain?.route === this.route);
      if (packMates.length && g.roundClock > g.roundTime - 12 && this.stage < rt.next.length && !this.target) {
        const nearestMateDist = Math.min(...packMates.map(q => p.pos.distanceTo(q.pos)));
        const closerToGoal = this.goal && packMates.every(q => p.pos.distanceTo(this.goal) + 180 < q.pos.distanceTo(this.goal));
        if (closerToGoal && nearestMateDist > 420) this.walkMode = true;
      }

      const nexts = rt.next || [];
      if (this.stage < nexts.length) {
        const wp = nexts[this.stage];
        const isUpper = !map.isValveMap && !!wp[2];
        const pt = spotVec(map, wp);
        const lk = rt.looks?.[this.stage];
        if (lk) {
          const lkPos = map.isValveMap ? spotVec(map, lk) : map.cellCenter(lk[0], lk[1], lk.length >= 3 ? !!lk[2] : isUpper);
          lkPos.y = this._headY(lkPos.x, lkPos.z, lkPos.y);
          this.routeLook = lkPos;
        }
        this.setGoal(pt, `rt_${this.route}_${this.stage}`, null, null, isUpper);
        if (Math.hypot(p.pos.x - pt.x, p.pos.z - pt.z) < 155 && Math.abs(p.pos.y - pt.y) < 56) this.stage++;
      } else {
        const siteObj = map.sites[siteKey];
        const siteUpper = !map.isValveMap && !!siteObj?.upper;
        if (!this.siteSpot) {
          this.siteSpot = map.randomPointInSite
            ? map.randomPointInSite(siteKey, Math.random)
            : map.randomCellIn(siteObj.cells[0], siteObj.cells[1], siteObj.cells[2], siteObj.cells[3], Math.random, siteUpper);
        }
        this.setGoal(this.siteSpot, 'clearSite_' + siteKey, null, null, siteUpper);
      }
      return;
    }

    // ================== CT 阵营战术 ==================
    const plan = g.teamAI.CT.plan;

    // 1) C4 已安放：协同回防 + 指定 1 人拆包（优先有钳子者，带烟先往包上封脚下烟），其余队友架枪掩护！
    if (bomb.state === 'planted') {
      const aliveCTs = g.players.filter(q => q.alive && q.team === 'CT');
      const humanDefusing = aliveCTs.find(q => !q.isBot && q.defuseT > 0);
      let chosenDefuser = humanDefusing;
      if (!chosenDefuser) {
        const botCTs = aliveCTs.filter(q => q.isBot);
        botCTs.sort((a, b) => (a.pos.distanceTo(bomb.pos) - (a.defuser ? 320 : 0)) - (b.pos.distanceTo(bomb.pos) - (b.defuser ? 320 : 0)));
        chosenDefuser = botCTs[0] || null;
      }
      const isDefuser = chosenDefuser === p;
      const d = p.pos.distanceTo(bomb.pos);
      const need = p.defuser ? 5 : 10;
      const timeLeft = bomb.timer;

      // 绝对来不及且无钳子距离过远：战术保枪
      if (timeLeft < need - 0.8 && d > 550 && aliveCTs.filter(q => q.alive).length <= 2) {
        const sv = spotsOf(map).saveSpot || (map.isValveMap ? map.spawns?.CT?.[0] : [46, 21]);
        this.setGoal(spotVec(map, sv), 'saveGun', null, null, !map.isValveMap && !!sv?.[2]);
        return;
      }

      if (isDefuser) {
        // 封烟强拆（Ninja / Smoke Defuse）：仅困难及以上难度触发
        if (this.skill.smokeDefuse && !this.defuseSmokeDone && d < 260 && timeLeft > need + 2.2 && !this.target && p.inv.grenades.includes('smokegrenade')) {
          this.defuseSmokeDone = true;
          const gi = p.inv.grenades.indexOf('smokegrenade');
          p.inv.grenades.splice(gi, 1); p.inv.grenades.unshift('smokegrenade');
          if (p.slot === 'grenade') p.slot = 'knife';
          switchSlot(g, p, 'grenade');
          const dx = bomb.pos.x - p.pos.x, dz = bomb.pos.z - p.pos.z;
          this.throwing = { yaw: Math.atan2(-dx, -dz), pitch: -0.25, underhand: true, until: g.time + 1.5 };
          return;
        }
        const [bcx, bcz] = map.cellOf(bomb.pos.x, bomb.pos.z);
        const bombUpper = map.inside(bcx, bcz) && map.isUpperBridgeY(map.idx(bcx, bcz), bomb.pos.y);
        this.setGoal(bomb.pos.clone(), 'retakeDefuse', null, null, bombUpper);
        const closeThreat = this.target && this.target.alive && (p.pos.distanceTo(this.target.pos) < 650 && timeLeft > need + 1.8);
        if (d < 58 && !closeThreat) this.action = 'defuse';
      } else {
        // 掩护拆包队友：站在包点掩体侧架住 T 守包常见方向，不跟拆包队友叠罗汉
        const guardList = bomb.site === 'A' ? spotsOf(map).holdA : spotsOf(map).holdB;
        const gs = guardList[p.id % guardList.length];
        const gLk = spotVec(map, gs.look); gLk.y = this._headY(gLk.x, gLk.z, gLk.y);
        const gAl = gs.alt ? spotVec(map, gs.alt) : null;
        if (gAl) gAl.y = this._headY(gAl.x, gAl.z, gAl.y);
        this.setGoal(jitterCell(map, gs.c, 0.9), 'guardDefuse_' + bomb.site, gLk, gAl, !map.isValveMap && !!gs.c[2]);
      }
      return;
    }

    // 2) 掉落的 C4 被 CT 发现：就近死守雷包（守包即必胜！）
    if (bomb.state === 'dropped') {
      const dBomb = p.pos.distanceTo(bomb.pos);
      if (dBomb < 900) {
        const eye = p.eyePos(_a);
        const dir = _b.copy(bomb.pos).setY(bomb.pos.y + 15).sub(eye);
        const len = dir.length() || 1; dir.divideScalar(len);
        if (!rayBlocked(g.world, eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, len)) {
          const [pcx, pcz] = map.cellOf(p.pos.x, p.pos.z);
          const pUpper = map.inside(pcx, pcz) && map.isUpperBridgeY(map.idx(pcx, pcz), p.pos.y);
          this.setGoal(p.pos.clone(), 'campDroppedC4', bomb.pos.clone().setY(this._headY(bomb.pos.x, bomb.pos.z, bomb.pos.y)), null, pUpper);
          return;
        }
      }
    }

    // 3) 情报驱动的聪明回防：
    //    · 普通单人接触：中路机动 CT 先支援，另一包点至少留 1 名主防防假打
    //    · 发现 C4 / 多人爆弹 / 守点队友阵亡 (urgent)：全员快速回防补位！
    if (plan && plan.alert && g.time - plan.alert.t < 22 && this.role !== plan.alert.site) {
      const sameRoleMates = g.players.filter(q => q !== p && q.alive && q.team === 'CT' && q.isBot && q.brain?.role === this.role);
      const canRotate = plan.alert.urgent || this.role === 'mid' || sameRoleMates.length >= 1;
      if (canRotate) {
        const list = plan.alert.site === 'A' ? spotsOf(map).holdA : spotsOf(map).holdB;
        const s = list[p.id % list.length];
        const lookP = spotVec(map, s.look); lookP.y = this._headY(lookP.x, lookP.z, lookP.y);
        const altP = s.alt ? spotVec(map, s.alt) : null;
        if (altP) altP.y = this._headY(altP.x, altP.z, altP.y);
        this.setGoal(jitterCell(map, s.c, 0.9), 'rotate_' + plan.alert.site, lookP, altP, !map.isValveMap && !!s.c[2]);
        // 回防接近交火区最后 680 单位且时间充裕时静步摸近抓侧身
        if (plan.alert.pos && p.pos.distanceTo(plan.alert.pos) < 680 && g.roundClock > 25 && !plan.alert.urgent && this._iq().stealthIQ >= 0.45 && !this.target && g.time >= this.hurtUntil) {
          this.walkMode = true;
        }
        return;
      }
    }

    // 4) 标准掩体架点 + 反清道具
    if (this.hold) {
      if (!this.holdPos) {
        this.holdPos = jitterCell(map, this.hold.c, 0.75);
        this.holdUpper = !map.isValveMap && !!this.hold.c[2];
        this.holdLook = spotVec(map, this.hold.look); this.holdLook.y = this._headY(this.holdLook.x, this.holdLook.z, this.holdLook.y);
        this.holdAlt = this.hold.alt ? spotVec(map, this.hold.alt) : null;
        if (this.holdAlt) this.holdAlt.y = this._headY(this.holdAlt.x, this.holdAlt.z, this.holdAlt.y);
      }
      this.setGoal(this.holdPos, 'hold_' + this.role, this.holdLook, this.holdAlt, !!this.holdUpper);
      if (this.atGoal && g.time >= this.nextNadeAt && (this.lastSeenRecent() || (this.lookAt && g.time < this.lookUntil))) {
        const earlyUrg = g.botLearner?.getEarlyUtilityUrgency?.(g.map?.id, this.diff) || 0;
        const uProb = this.skill.utilityProb ?? 0.65;
        if (earlyUrg > 0.55 || ((this.lastSeenRecent() || Math.random() < 0.65) && Math.random() < uProb)) this.tryUtility('hold');
      }
    }
  }

  // 红线 (aim_redline) 对枪战术：主动拉出掩体预瞄、适时换位/绕侧翼，绝不龟缩卡死
  strategizeAim() {
    const g = this.game, p = this.p, map = g.map;
    const spots = REDLINE_SPOTS[p.team] || REDLINE_SPOTS.CT;
    const call = g.teamAI[p.team]?.plan?.callout;

    if (this.lastSeen && g.time - this.lastSeen.t < 4.5) {
      const lp = this.lastSeen.pos.clone();
      const ly = Number.isFinite(this.lastSeen.eyeY) ? this.lastSeen.eyeY : this._headY(lp.x, lp.z, lp.y);
      this.setGoal(lp, 'aimChase_' + (lp.x >> 6) + '_' + (lp.z >> 6), lp.clone().setY(ly));
      return;
    }
    if (call && g.time - call.t < 5 && call.pos) {
      this.setGoal(call.pos.clone(), 'aimCall_' + (call.pos.x >> 6) + '_' + (call.pos.z >> 6), call.pos.clone().setY(this._headY(call.pos.x, call.pos.z, call.pos.y)));
      return;
    }
    if (!this.aimSpot || g.time >= (this.aimRotateAt || 0)) {
      const choices = spots.filter(s => s !== this.aimSpot);
      const next = choices[Math.floor(Math.random() * choices.length)] || spots[0];
      this.aimSpot = next;
      this.aimPos = jitterCell(map, next.c, 0.45);
      const al = map.cellCenter(...next.look); al.y = this._headY(al.x, al.z, al.y);
      const aa = next.alt ? map.cellCenter(...next.alt) : null;
      if (aa) aa.y = this._headY(aa.x, aa.z, aa.y);
      this.aimLook = al;
      this.aimAlt = aa;
      this.aimRotateAt = g.time + 3.2 + Math.random() * 2.6;
    }
    if (!this.aimPos) {
      this.aimPos = jitterCell(map, this.aimSpot.c, 0.45);
      const al = map.cellCenter(...this.aimSpot.look); al.y = this._headY(al.x, al.z, al.y);
      const aa = this.aimSpot.alt ? map.cellCenter(...this.aimSpot.alt) : null;
      if (aa) aa.y = this._headY(aa.x, aa.z, aa.y);
      this.aimLook = al;
      this.aimAlt = aa;
    }
    this.setGoal(this.aimPos, `aim_${p.team}_${this.aimSpot.c[0]}_${this.aimSpot.c[1]}`, this.aimLook, this.aimAlt);
  }

  // 战术道具投掷（全物理弹道模拟校验 + 防撞墙/防闪队友/防重复封烟 + 单回合冷却多颗使用）
  tryUtility(kind) {
    const g = this.game, p = this.p, map = g.map;
    if (this.throwing || !p.inv.grenades.length || g.time < this.nextNadeAt || this.target || g.time < this.hurtUntil) return false;
    let target = null, prefer = null;

    if (kind === 'exec') {
      const rt = spotsOf(map).routes[this.route];
      if (!rt) return false;
      if (p.inv.grenades.includes('smokegrenade') && rt.smoke) {
        target = spotVec(map, rt.smoke);
        prefer = ['smokegrenade'];
      } else if (rt.flash) {
        target = spotVec(map, rt.flash);
        prefer = ['flashbang', 'molotov', 'hegrenade'];
      }
    } else if (kind === 'flush' && this.lastSeen) {
      target = this.lastSeen.pos.clone();
      prefer = ['hegrenade', 'molotov', 'incgrenade', 'flashbang'];
    } else if (kind === 'hold') {
      target = (this.lastSeen && g.time - this.lastSeen.t < 4) ? this.lastSeen.pos.clone() : this.lookAt?.clone();
      prefer = ['incgrenade', 'molotov', 'smokegrenade', 'hegrenade', 'flashbang'];
    }
    if (!target || !prefer) return false;
    const d = p.pos.distanceTo(target);
    if (d < 220 || d > 1850) return false;

    const dupSmoke = !!g.grenades?.smokes?.some(s => s.pos && s.pos.distanceTo(target) < 190);
    const dupFire = !!g.grenades?.fires?.some(f => f.pos && f.pos.distanceTo(target) < 170);
    const eye = p.eyePos(new THREE.Vector3());

    for (const id of prefer) {
      if (!p.inv.grenades.includes(id)) continue;
      if (id === 'smokegrenade' && dupSmoke) continue;
      if ((id === 'molotov' || id === 'incgrenade') && dupFire) continue;
      const plan = planSmartThrow(g.world, eye, target, id, g.players, p);
      if (!plan) continue;
      const gi = p.inv.grenades.indexOf(id);
      p.inv.grenades.splice(gi, 1); p.inv.grenades.unshift(id);
      if (p.slot === 'grenade') p.slot = 'knife';
      switchSlot(g, p, 'grenade');
      this.throwing = { yaw: plan.yaw, pitch: plan.pitch, underhand: false, id, until: g.time + 2.2 };
      this.nextNadeAt = g.time + 4.5;
      if (kind === 'exec') this.execNadeDone = true;
      return true;
    }
    return false;
  }
}

function spotVec(map, pt) {
  if (!pt) return new THREE.Vector3();
  if (map.spotPos) return map.spotPos(pt);
  return map.cellCenter(pt[0], pt[1], !!pt[2]);
}

function jitterCell(map, c, r = 1) {
  const base = spotVec(map, c);
  const pos = base.clone();
  pos.x += (Math.random() - 0.5) * 38 * r; pos.z += (Math.random() - 0.5) * 38 * r;
  if (map.isValveMap) {
    if (!map.walkableAt(pos.x, pos.z, base.y)) return base;
    pos.y = map.groundAt(pos.x, pos.z, base.y);
    return pos;
  }
  const upper = !!c[2];
  const [cx, cz] = map.cellOf(pos.x, pos.z);
  if (!map.walkable(cx, cz, upper ? 1 : 0)) return base;
  return pos;
}

function angDiff(a, b) {
  const d = (a - b) % (Math.PI * 2);
  if (!Number.isFinite(d)) return 0;
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

// 寻找遮挡墙体最近的真实门边 / 墙角拐点（用于真人化切角预瞄，杜绝隔墙透视锁人或背后乱转）
export function findVisibleCornerEdge(world, eye, targetPos, targetHeadY, opts = {}) {
  if (!eye || !targetPos) return null;
  const maxDist = opts.maxDist ?? 1150;
  const moveDir = opts.moveDir || null;
  const allowBehind = !!opts.allowBehind;
  const headYFn = typeof opts.headYFn === 'function' ? opts.headYFn : null;

  const dx = targetPos.x - eye.x, dz = targetPos.z - eye.z;
  const hDist = Math.hypot(dx, dz);
  if (hDist < 45 || hDist > maxDist) return null;
  const ty = Number.isFinite(targetHeadY) ? targetHeadY : eye.y;

  const d3x = dx, d3y = ty - eye.y, d3z = dz;
  const d3 = Math.hypot(d3x, d3y, d3z) || 1;
  const hit = world?.raycast ? world.raycast(eye.x, eye.y, eye.z, d3x / d3, d3y / d3, d3z / d3, d3, null, _rcOut) : null;
  if (!hit) {
    if (moveDir && !allowBehind && (dx * moveDir.x + dz * moveDir.z) / hDist < 0.05) return null;
    return new THREE.Vector3(targetPos.x, ty, targetPos.z);
  }

  // 被墙体遮挡：在目标方向左右 ±58° 扇形探测门洞/墙角边缘
  // 关键：必须对比“该角度打到同一堵墙平面的斜距 planeDist”，避免平墙斜射误判成拐角！
  const baseYaw = Math.atan2(-dx, -dz);
  const scanLen = Math.min(hDist + 160, 950);
  const hitDot = hit.t * ((d3x / d3) * hit.nx + (d3z / d3) * hit.nz); // 负值：射线起点到墙平面的带符号垂直距
  const hasWallNormal = Number.isFinite(hit.nx) && Number.isFinite(hit.nz) && Math.hypot(hit.nx, hit.nz) > 0.5;
  const offsets = [8, -8, 16, -16, 25, -25, 35, -35, 46, -46, 58, -58];
  const opensPastWall = (ang, offDeg) => {
    const rx = -Math.sin(ang), rz = -Math.cos(ang);
    const rh = world?.raycast ? world.raycast(eye.x, eye.y, eye.z, rx, 0, rz, scanLen, null, _rcOut2) : null;
    const distAt = rh ? rh.t : scanLen;
    let planeDist = hit.t / Math.max(0.35, Math.cos(offDeg * DEG));
    if (hasWallNormal) {
      const denom = rx * hit.nx + rz * hit.nz;
      if (denom < -0.15) planeDist = Math.min(scanLen, hitDot / denom);
      else return false;
    }
    if (planeDist >= scanLen - 40) return false;
    return distAt > Math.max(planeDist, hit.t) + 95;
  };

  let openOff = null;
  for (const off of offsets) {
    if (opensPastWall(baseYaw + off * DEG, off)) {
      openOff = off;
      break;
    }
  }
  if (openOff === null) return null;

  // 3 步二分细化墙边角度，并向开阔侧外探 2.5°（一个头宽预瞄量）
  const sgn = Math.sign(openOff);
  let lo = Math.max(0, Math.abs(openOff) - 9);
  let hi = Math.abs(openOff);
  for (let i = 0; i < 3; i++) {
    const mid = (lo + hi) * 0.5;
    if (opensPastWall(baseYaw + sgn * mid * DEG, mid)) hi = mid;
    else lo = mid;
  }
  const edgeYaw = baseYaw + sgn * (hi + 2.5) * DEG;
  const fx = -Math.sin(edgeYaw), fz = -Math.cos(edgeYaw);
  if (moveDir && !allowBehind && (fx * moveDir.x + fz * moveDir.z) < 0.05) return null;
  const edgeDist = Math.min(hit.t + 75, 720);
  const ex = eye.x + fx * edgeDist;
  const ez = eye.z + fz * edgeDist;
  const ey = headYFn ? headYFn(ex, ez) : ty;
  return new THREE.Vector3(ex, ey, ez);
}

function solveThrow(from, to) {
  const dx = to.x - from.x, dz = to.z - from.z, dy = to.y - from.y;
  const dist = Math.hypot(dx, dz);
  if (dist < 20) return null;
  const v = 675, g = 320;
  const v2 = v * v;
  const disc = v2 * v2 - g * (g * dist * dist + 2 * dy * v2);
  if (disc < 0) return null;
  const ang = Math.atan((v2 - Math.sqrt(disc)) / (g * dist));
  const pitchDeg = (ang / DEG - 10) * 90 / 80;
  if (!Number.isFinite(pitchDeg) || pitchDeg > 82 || pitchDeg < -82) return null;
  return { yaw: Math.atan2(-dx, -dz), pitch: pitchDeg * DEG };
}

// 1:1 复刻 src/grenades.js 投掷物物理弹道，供机器人投掷前预判穿窗/反弹/防自爆
export function simulateGrenadeArc(world, eye, yaw, pitch, id, strength = 1) {
  const GRAV = 320, ELASTIC = 0.45;
  const pitchDeg = pitch / DEG;
  const tp = (10 + pitchDeg * (80 / 90)) * DEG;
  const speed = 675 * (0.3 + 0.7 * strength);
  const dx0 = -Math.sin(yaw) * Math.cos(tp);
  const dy0 = Math.sin(tp);
  const dz0 = -Math.cos(yaw) * Math.cos(tp);

  const h0 = world?.raycast ? world.raycast(eye.x, eye.y, eye.z, dx0, dy0, dz0, 18, null, _rcOut) : null;
  const off0 = h0 ? Math.max(0, h0.t - 4) : 16;
  let px = eye.x + dx0 * off0;
  let py = eye.y + dy0 * off0 - (strength < 0.5 ? 12 : 0);
  let pz = eye.z + dz0 * off0;
  let vx = dx0 * speed, vy = dy0 * speed, vz = dz0 * speed;

  const dt = 0.08;
  const maxT = (id === 'hegrenade' || id === 'flashbang') ? 1.6 : (id === 'molotov' || id === 'incgrenade') ? 2.0 : 2.8;
  let firstHitDist = h0 ? h0.t : Infinity;
  let bounces = h0 ? 1 : 0;
  let t = 0;

  while (t < maxT) {
    t += dt;
    vy -= GRAV * dt;
    const sp = Math.hypot(vx, vy, vz);
    if (sp < 0.01) continue;
    const dx = vx / sp, dy = vy / sp, dz = vz / sp;
    const move = sp * dt;
    const hit = world?.raycast ? world.raycast(px, py, pz, dx, dy, dz, move + 2, null, _rcOut) : null;
    if (hit && hit.t <= move + 2) {
      const adv = Math.max(0, hit.t - 2);
      px += dx * adv; py += dy * adv; pz += dz * adv;
      if (firstHitDist === Infinity) {
        firstHitDist = Math.hypot(px - eye.x, py - eye.y, pz - eye.z);
      }
      bounces++;
      if ((id === 'molotov' || id === 'incgrenade') && hit.ny > 0.7) break;
      const vn = vx * hit.nx + vy * hit.ny + vz * hit.nz;
      vx = (vx - 2 * vn * hit.nx) * ELASTIC;
      vy = (vy - 2 * vn * hit.ny) * ELASTIC;
      vz = (vz - 2 * vn * hit.nz) * ELASTIC;
      if (hit.ny > 0.7) { vx *= 0.8; vz *= 0.8; }
      if (id === 'smokegrenade' && hit.ny > 0.7 && Math.hypot(vx, vy, vz) < 35) break;
    } else {
      px += dx * move; py += dy * move; pz += dz * move;
    }
  }
  return { endPos: new THREE.Vector3(px, py, pz), firstHitDist, bounces, t };
}

export function planSmartThrow(world, eye, target, id, players = [], thrower = null) {
  if (!target || !eye) return null;
  const aimTarget = target.clone();
  if (id === 'flashbang') aimTarget.y += 135;      // 空中高爆闪光弹 (pop-flash)
  else if (id === 'hegrenade') aimTarget.y += 28;
  else aimTarget.y += 8;

  const sol0 = solveThrow(eye, aimTarget);
  const yaw0 = sol0 ? sol0.yaw : Math.atan2(-(aimTarget.x - eye.x), -(aimTarget.z - eye.z));
  const pitch0 = sol0 ? sol0.pitch : 0.25;

  const candidates = [
    { yaw: yaw0, pitch: pitch0 },
    { yaw: yaw0, pitch: Math.min(1.25, pitch0 + 9 * DEG) },
    { yaw: yaw0, pitch: Math.min(1.32, pitch0 + 18 * DEG) },
  ];
  if (id === 'flashbang' || id === 'hegrenade' || id === 'smokegrenade') {
    candidates.push({ yaw: yaw0 - 15 * DEG, pitch: Math.min(1.25, pitch0 + 4 * DEG) });
    candidates.push({ yaw: yaw0 + 15 * DEG, pitch: Math.min(1.25, pitch0 + 4 * DEG) });
  }

  const maxErr = id === 'flashbang' ? 300 : 240;
  let best = null, bestScore = Infinity;
  const allyEye = new THREE.Vector3();
  const allyFwd = new THREE.Vector3();

  for (const c of candidates) {
    if (!Number.isFinite(c.yaw) || !Number.isFinite(c.pitch)) continue;
    const sim = simulateGrenadeArc(world, eye, c.yaw, c.pitch, id, 1);
    // 禁止贴脸撞墙/撞天花板/炸自己
    if (sim.firstHitDist < 110) continue;
    if (sim.endPos.distanceTo(eye) < 200) continue;

    // 友军安全检查：绝不炸伤/烧伤/白到自家队友
    let hitsAlly = false;
    if (thrower && Array.isArray(players)) {
      for (const q of players) {
        if (!q || !q.alive || q === thrower || q.team !== thrower.team) continue;
        if (id === 'hegrenade' || id === 'molotov' || id === 'incgrenade') {
          if (q.pos.distanceTo(sim.endPos) < 215) { hitsAlly = true; break; }
        } else if (id === 'flashbang') {
          const qe = typeof q.eyePos === 'function' ? q.eyePos(allyEye) : allyEye.set(q.pos.x, q.pos.y + 62, q.pos.z);
          const fd = qe.distanceTo(sim.endPos);
          if (fd < 480) {
            const qf = typeof q.forward === 'function' ? q.forward(allyFwd) : allyFwd.set(-Math.sin(q.yaw || 0), 0, -Math.cos(q.yaw || 0));
            const fx = (sim.endPos.x - qe.x) / (fd || 1);
            const fy = (sim.endPos.y - qe.y) / (fd || 1);
            const fz = (sim.endPos.z - qe.z) / (fd || 1);
            if (qf.x * fx + qf.y * fy + qf.z * fz > 0.35) {
              if (!rayBlocked(world, qe.x, qe.y, qe.z, fx, fy, fz, fd)) {
                hitsAlly = true; break;
              }
            }
          }
        }
      }
    }
    if (hitsAlly) continue;

    const err = id === 'flashbang'
      ? sim.endPos.distanceTo(aimTarget)
      : (Math.hypot(sim.endPos.x - aimTarget.x, sim.endPos.z - aimTarget.z) + Math.abs(sim.endPos.y - aimTarget.y) * 0.5);
    if (err > maxErr) continue;
    const score = err + sim.bounces * 30;
    if (score < bestScore) {
      bestScore = score;
      best = { yaw: c.yaw, pitch: c.pitch, underhand: false, id, endPos: sim.endPos };
    }
  }
  return best;
}

// ---------------- 机器人经济购买策略 ----------------
export function botBuy(game, p) {
  if (game.map?.mode === 'aim') return;
  const T = p.team === 'T';
  const pistolRound = game.round === 1 || game.round === game.halfRounds + 1;
  const buy = id => game.buy(p, id, true);
  if (pistolRound && p.money <= 1000) {
    if (Math.random() < 0.55) buy('vest');
    else { if (Math.random() < 0.55) buy(T ? 'tec9' : 'p250'); buy('flashbang'); buy('smokegrenade'); }
    if (!T && Math.random() < 0.45) buy('defuser');
    return;
  }
  const team = game.players.filter(q => q.team === p.team);
  const teamMoney = team.reduce((s, q) => s + q.money, 0) / Math.max(1, team.length);
  const hasAwp = team.some(q => q.inv.primary?.id === 'awp');
  const needVest = p.armor < 70;
  const needHelm = !p.helmet;
  const minArmor = needVest ? 650 : (needHelm ? 350 : 0);
  const fullArmor = needVest ? 1000 : (needHelm ? 350 : 0);
  const akPrice = 2700;
  const m4a1Price = 2900;
  const m4a4Price = 3100;
  const upgradeNeed = T ? (akPrice + minArmor) : (m4a1Price + minArmor);
  const canReplace = !p.inv.primary || (['mac10', 'mp9', 'galil', 'famas'].includes(p.inv.primary.id) && p.money >= upgradeNeed);
  if (canReplace) {
    if (p.money >= 4750 + fullArmor && !hasAwp && Math.random() < 0.24) buy('awp');
    else if (T) {
      if (p.money >= akPrice + minArmor || (p.money >= akPrice && game.round >= 2 && (teamMoney >= 2900 || game.lossStreak.T >= 2))) buy('ak47');
      else if (!p.inv.primary && p.money >= 1800 + Math.min(minArmor, 650) && (game.round === 2 || teamMoney < 3000 || game.lossStreak.T >= 2)) buy('galil');
      else if (!p.inv.primary && p.money >= 1050 + Math.min(minArmor, 650) && (game.round === 2 || teamMoney < 2500 || game.lossStreak.T >= 2)) buy('mac10');
      else if (!p.inv.primary && p.money >= 1450 && Math.random() < 0.45) buy(Math.random() < 0.55 ? 'deagle' : 'tec9');
    } else {
      if (p.money >= m4a4Price + minArmor) buy(Math.random() < 0.5 ? 'm4a4' : 'm4a1s');
      else if (p.money >= m4a1Price + minArmor) buy('m4a1s');
      else if (!p.inv.primary && p.money >= 2050 + Math.min(minArmor, 650) && (game.round === 2 || teamMoney < 3300 || game.lossStreak.CT >= 2)) buy('famas');
      else if (!p.inv.primary && p.money >= 1250 + Math.min(minArmor, 650) && (game.round === 2 || teamMoney < 2800 || game.lossStreak.CT >= 2)) buy('mp9');
      else if (!p.inv.primary && p.money >= 1450 && Math.random() < 0.45) buy(Math.random() < 0.55 ? 'deagle' : 'fiveseven');
    }
  }
  if (p.inv.primary) {
    if (p.armor < 70 || !p.helmet) {
      const vhCost = p.armor >= 100 ? 350 : 1000;
      if (p.money >= vhCost) buy('vesthelm');
      else if (p.armor < 70) buy('vest');
    }
    if (!T) buy('defuser');
    const nades = shuffle(['smokegrenade', 'flashbang', 'hegrenade', T ? 'molotov' : 'incgrenade', 'flashbang']);
    for (const n of nades) if (p.money >= 300) buy(n);
  } else if (p.money >= 650 && Math.random() < 0.5) buy('vest');
}

export const _w = WEAPONS;
