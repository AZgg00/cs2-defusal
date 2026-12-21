// ======================================================================
//  全局参数：以 Source / CS2 的「Hammer 单位」为基准 (1 单位 ≈ 1 英寸)
//  所有数值均按 CS2 竞技模式默认值复刻
// ======================================================================

export const MOVE = {
  gravity: 800,
  jumpImpulse: 301.993377,
  accelerate: 5.5,
  airAccelerate: 12,
  airMaxWish: 30,
  friction: 5.2,
  stopSpeed: 80,
  walkMul: 0.52,     // Shift 静步
  duckMul: 0.34,     // 蹲走
  stepSize: 18,
  standHeight: 72,
  duckHeight: 54,
  standEye: 64,
  duckEye: 46,
  halfWidth: 16,
  duckTime: 0.2,
  airDuckLift: 9,    // 空中蹲跳额外抬脚高度
  staminaJumpCost: 0.08,
  staminaLandCost: 0.05,
  staminaRecover: 60,
};

export const ROUND = {
  freeze: 15,
  roundTime: 115,      // 1:55
  bombTime: 40,
  plantTime: 3.2,
  defuseTime: 10,
  defuseKitTime: 5,
  buyTime: 20,
  aimFreeze: 3,
  aimRoundTime: 60,
  aimBuyTime: 0,
  endDelay: 6,
  halfRounds: 12,      // MR12
  winRounds: 13,
};

export const ECON = {
  start: 800,
  max: 16000,
  winElim: 3250,
  winBomb: 3500,
  winDefuse: 3500,
  winTime: 3250,
  lossBonus: [1400, 1900, 2400, 2900, 3400],
  plantTeamBonus: 800,
  planterReward: 300,
  defuserReward: 300,
};

export const HITGROUP = { HEAD: 'head', CHEST: 'chest', STOMACH: 'stomach', ARM: 'arm', LEG: 'leg' };
export const HIT_MULT = { head: 4.0, chest: 1.0, stomach: 1.25, arm: 1.0, leg: 0.75 };

export const TEAM_NAME = { CT: '反恐精英', T: '恐怖分子', SPEC: '观战席' };
export const TEAM_NAME_AIM = { CT: '蓝方', T: '红方', SPEC: '观战席' };
export const TEAM_COLOR = { CT: '#8fb5ec', T: '#e8c15a', SPEC: '#9b88ff' };

export const AIM_CATEGORY_ORDER = ['pistol', 'rifle', 'sniper'];
export const AIM_WEAPON_POOLS = {
  pistol: { label: '手枪', weapons: ['usp', 'glock', 'p250', 'deagle', 'fiveseven', 'tec9'] },
  rifle:  { label: '步枪', weapons: ['ak47', 'm4a4', 'm4a1s', 'galil', 'famas'] },
  sniper: { label: '狙击', weapons: ['awp', 'ssg08'] },
};
export function normalizeAimWeapons(list) {
  if (!Array.isArray(list)) return [...AIM_CATEGORY_ORDER];
  const clean = [];
  for (const k of AIM_CATEGORY_ORDER) {
    if (list.includes(k)) clean.push(k);
  }
  return clean.length ? clean : ['rifle'];
}

// ----------------------------------------------------------------------
//  CS2 官方实测确定性弹道图案（每发累计偏移 [pitch(上正), yaw(右正)]，单位：度）
//  AK-47 压枪口诀：下 → 小右 → 左 → 右 → 左（子弹：上 → 小左 → 右 → 左 → 右）
// ----------------------------------------------------------------------
const CS2_PATTERNS = {
  // 30 发 AK-47
  ak47: [
    [0.0, 0.0],   [1.4, -0.12], [3.0, -0.22], [4.7, -0.15], [6.3, -0.38],   // 1-5: 垂直上扬（压下）
    [7.7, -0.72], [8.8, -1.18], [9.6, -1.48], [10.1, -1.32],[10.3, -0.55],  // 6-10: 顶峰微左偏（压下+小右）
    [10.4, 0.60], [10.3, 1.90], [10.5, 3.15], [10.4, 4.05], [10.2, 4.50], [10.0, 4.20], // 11-16: 大幅右扫（压左）
    [9.9, 3.10],  [10.1, 1.60], [10.3, -0.20],[10.4, -1.95],[10.2, -3.35],[10.0, -4.15],[9.8, -4.25], // 17-23: 长距离左扫（压右）
    [9.9, -3.45], [10.1, -2.15],[10.2, -0.55],[10.1, 1.10], [9.9, 2.45],  [9.8, 3.10],  [9.7, 2.65],  // 24-30: 末端右回扫（压左）
  ],
  // 30 发 M4A4（经典反 7 字：上微右 → 左 → 右 → 左）
  m4a4: [
    [0.0, 0.0],   [1.1, 0.08],  [2.3, 0.22],  [3.6, 0.35],  [5.0, 0.55],
    [6.3, 0.78],  [7.4, 1.02],  [8.2, 1.15],  [8.6, 0.90],
    [8.8, 0.10],  [8.7, -0.88], [8.6, -1.90], [8.5, -2.72], [8.4, -3.10], [8.3, -2.85],
    [8.2, -1.95], [8.3, -0.70], [8.4, 0.75],  [8.5, 2.05],  [8.6, 3.00],  [8.5, 3.55],  [8.3, 3.35], [8.2, 2.65],
    [8.1, 1.65],  [8.2, 0.55],  [8.3, -0.35], [8.2, -1.05], [8.1, -1.40], [8.0, -1.25], [8.0, -0.90],
  ],
  // 20 发 M4A1-S（激光级紧凑弹道：上微右 → 小左 → 小右）
  m4a1s: [
    [0.0, 0.0],   [0.9, 0.06],  [1.9, 0.15],  [3.0, 0.26],  [4.1, 0.40],
    [5.1, 0.55],  [5.9, 0.65],  [6.4, 0.55],
    [6.5, 0.05],  [6.4, -0.60], [6.3, -1.28], [6.2, -1.78], [6.1, -1.95], [6.0, -1.65],
    [6.0, -1.00], [6.1, -0.20], [6.2, 0.55],  [6.1, 1.15],  [6.0, 1.45],  [5.9, 1.25],
  ],
  // 35 发 Galil AR（上微左 → 右 → 长左 → 右）
  galil: [
    [0.0, 0.0],   [1.1, -0.10], [2.3, -0.24], [3.6, -0.35], [4.9, -0.50],
    [6.1, -0.70], [7.0, -0.88], [7.6, -0.95], [8.0, -0.70],
    [8.1, 0.15],  [8.0, 1.15],  [7.9, 2.15],  [7.8, 3.00],  [7.7, 3.55],  [7.6, 3.70],
    [7.5, 3.10],  [7.6, 2.15],  [7.7, 0.95],  [7.8, -0.35], [7.9, -1.65], [7.8, -2.80], [7.7, -3.55], [7.6, -3.80], [7.5, -3.50],
    [7.5, -2.75], [7.6, -1.75], [7.7, -0.55], [7.8, 0.65],  [7.7, 1.70],  [7.6, 2.55],  [7.5, 3.10],  [7.4, 3.25],  [7.4, 2.85], [7.3, 2.10], [7.3, 1.35],
  ],
  // 25 发 FAMAS（上微右 → 左 → 右 → 左）
  famas: [
    [0.0, 0.0],   [1.0, 0.10],  [2.1, 0.24],  [3.3, 0.36],  [4.5, 0.52],
    [5.6, 0.68],  [6.5, 0.80],  [7.1, 0.72],
    [7.3, 0.10],  [7.4, -0.75], [7.3, -1.65], [7.2, -2.40], [7.1, -2.85], [7.0, -2.65],
    [6.9, -1.90], [7.0, -0.85], [7.1, 0.35],  [7.2, 1.45],  [7.1, 2.35],  [7.0, 2.85],  [6.9, 2.60],
    [6.9, 1.85],  [6.8, 0.80],  [6.8, -0.35], [6.7, -1.20],
  ],
  // 30 发 MP9（上微左 → 大左 → 右 → 左）
  mp9: [
    [0.0, 0.0],   [0.8, -0.08], [1.7, -0.18], [2.7, -0.32], [3.6, -0.52],
    [4.5, -0.80], [5.1, -1.25], [5.5, -1.80], [5.7, -2.35], [5.8, -2.75], [5.7, -2.80],
    [5.6, -2.25], [5.5, -1.35], [5.5, -0.25], [5.6, 0.90],  [5.7, 1.85],  [5.6, 2.50],  [5.5, 2.75], [5.4, 2.40],
    [5.4, 1.65],  [5.3, 0.70],  [5.3, -0.30], [5.4, -1.20], [5.3, -1.85], [5.2, -2.20], [5.2, -2.05],
    [5.1, -1.55], [5.1, -0.90], [5.1, -0.25], [5.0, 0.25],
  ],
  // 30 发 MAC-10（上微右 → 右扫 → 左扫 → 回中右）
  mac10: [
    [0.0, 0.0],   [0.9, 0.08],  [1.9, 0.20],  [2.9, 0.38],  [3.9, 0.65],
    [4.8, 1.00],  [5.4, 1.48],  [5.8, 2.02],  [6.1, 2.52],  [6.2, 2.85],  [6.1, 2.90],
    [6.0, 2.35],  [5.9, 1.45],  [5.9, 0.35],  [6.0, -0.80], [6.1, -1.80], [6.0, -2.50], [5.9, -2.85], [5.8, -2.55],
    [5.8, -1.80], [5.7, -0.85], [5.7, 0.20],  [5.8, 1.15],  [5.7, 1.85],  [5.6, 2.20],  [5.6, 2.05],
    [5.5, 1.50],  [5.5, 0.85],  [5.5, 0.20],  [5.4, -0.20],
  ],
};

// ----------------------------------------------------------------------
//  后坐力图案生成器（供手枪与栓狙等短序列武器使用）
//  返回累计偏移 [pitch(上为正), yaw(右为正)]，单位：度（子弹偏移量）
// ----------------------------------------------------------------------
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function makePattern(n, o) {
  const r = seeded(o.seed);
  const out = [[0, 0]];
  let yaw = 0;
  for (let i = 1; i < n; i++) {
    const pitch = o.up * (1 - Math.exp(-i / o.rise)) + o.upTail * Math.max(0, i - o.rise * 2) / n;
    let target = 0;
    if (i > o.sideStart) {
      const k = (i - o.sideStart) / o.period;
      // 先向一侧摆，再大幅反向，再回摆
      target = o.dir * o.side * Math.sin(k * Math.PI) * (1 + 0.25 * Math.min(1, k / 2));
    } else {
      target = o.drift * i;
    }
    yaw += (target - yaw) * 0.55 + (r() - 0.5) * o.jitter;
    out.push([pitch + (r() - 0.5) * o.jitter * 0.6, yaw]);
  }
  return out;
}

// ----------------------------------------------------------------------
//  武器表 (CS2 数据)
//  spread: base 站立 / crouch 蹲 / move 全速移动 / jump 空中 / fire 每发累加 / recover 恢复时间
//  单位：弧度（最大偏离角）
// ----------------------------------------------------------------------
export const WEAPONS = {
  knife: {
    id: 'knife', name: '战术匕首', short: '战术匕首', slot: 'knife', team: 'both', price: 0, reward: 1500,
    speed: 250, dmg: 40, dmgHeavy: 65, range: 64, rate: 0.4, rateHeavy: 1.0, model: 'knife', sound: 'knife',
    desc: '制式军用战术匕首，均衡可靠',
  },
  karambit: {
    id: 'karambit', name: '★ 爪子刀', short: '爪子刀', slot: 'knife', team: 'both', price: 0, reward: 1500,
    speed: 250, dmg: 40, dmgHeavy: 65, range: 64, rate: 0.4, rateHeavy: 1.0, model: 'karambit', sound: 'knife',
    desc: '弧形虎爪弯刃配尾指环，切刀与检视绕指旋转',
  },
  butterfly: {
    id: 'butterfly', name: '★ 蝴蝶刀', short: '蝴蝶刀', slot: 'knife', team: 'both', price: 0, reward: 1500,
    speed: 250, dmg: 40, dmgHeavy: 65, range: 64, rate: 0.4, rateHeavy: 1.0, model: 'butterfly', sound: 'knife',
    desc: '双柄镂空甩刀，切刀与检视双柄扇形翻飞',
  },
  m9: {
    id: 'm9', name: '★ M9 刺刀', short: 'M9 刺刀', slot: 'knife', team: 'both', price: 0, reward: 1500,
    speed: 250, dmg: 40, dmgHeavy: 65, range: 64, rate: 0.4, rateHeavy: 1.0, model: 'm9', sound: 'knife',
    desc: '重型宽刃军用刺刀，背部锯齿与深血槽',
  },
  bayonet: {
    id: 'bayonet', name: '★ 刺刀', short: '刺刀', slot: 'knife', team: 'both', price: 0, reward: 1500,
    speed: 250, dmg: 40, dmgHeavy: 65, range: 64, rate: 0.4, rateHeavy: 1.0, model: 'bayonet', sound: 'knife',
    desc: '修长经典步枪刺刀，切刀手腕翻转抛接',
  },
  skeleton: {
    id: 'skeleton', name: '★ 骷髅匕首', short: '骷髅匕首', slot: 'knife', team: 'both', price: 0, reward: 1500,
    speed: 250, dmg: 40, dmgHeavy: 65, range: 64, rate: 0.4, rateHeavy: 1.0, model: 'skeleton', sound: 'knife',
    desc: '一体镂空战术飞刀，中央指孔无限转刀',
  },
  kukri: {
    id: 'kukri', name: '★ 廓尔喀刀', short: '廓尔喀刀', slot: 'knife', team: 'both', price: 0, reward: 1500,
    speed: 250, dmg: 40, dmgHeavy: 65, range: 64, rate: 0.4, rateHeavy: 1.0, model: 'kukri', sound: 'knife',
    desc: 'CS2 经典反曲重型弯刀，宽腹前倾劈砍刀身',
  },
  // ---------------- 手枪 ----------------
  glock: {
    id: 'glock', name: 'Glock-18', slot: 'secondary', team: 'T', price: 200, reward: 300,
    dmg: 30, pen: 0.47, rangeMod: 0.85, rate: 0.15, mag: 20, reserve: 120, reload: 2.27, speed: 240, auto: false,
    wallPen: 1.0, spread: { base: 0.0056, crouch: 0.0042, move: 0.020, jump: 0.22, fire: 0.014, recover: 0.30 },
    recoil: makePattern(20, { seed: 11, up: 3.4, rise: 4, upTail: 1, side: 0.8, sideStart: 4, period: 5, dir: 1, drift: 0.05, jitter: 0.35 }),
    model: 'pistol', sound: 'glock', tracer: 3,
  },
  usp: {
    id: 'usp', name: 'USP-S', slot: 'secondary', team: 'CT', price: 200, reward: 300,
    dmg: 35, pen: 0.505, rangeMod: 0.91, rate: 0.17, mag: 12, reserve: 24, reload: 2.17, speed: 240, auto: false,
    wallPen: 1.0, silenced: true, spread: { base: 0.0034, crouch: 0.0025, move: 0.016, jump: 0.22, fire: 0.024, recover: 0.32 },
    recoil: makePattern(12, { seed: 12, up: 3.8, rise: 3, upTail: 1, side: 0.6, sideStart: 3, period: 4, dir: -1, drift: 0.05, jitter: 0.3 }),
    model: 'pistolLong', sound: 'usp', tracer: 0,
  },
  p250: {
    id: 'p250', name: 'P250', slot: 'secondary', team: 'both', price: 300, reward: 300,
    dmg: 38, pen: 0.64, rangeMod: 0.85, rate: 0.15, mag: 13, reserve: 26, reload: 2.2, speed: 240, auto: false,
    wallPen: 1.2, spread: { base: 0.0050, crouch: 0.0038, move: 0.018, jump: 0.22, fire: 0.026, recover: 0.32 },
    recoil: makePattern(13, { seed: 13, up: 4.2, rise: 3, upTail: 1, side: 0.7, sideStart: 3, period: 4, dir: 1, drift: 0.04, jitter: 0.35 }),
    model: 'pistol', sound: 'p250', tracer: 3,
  },
  tec9: {
    id: 'tec9', name: 'Tec-9', slot: 'secondary', team: 'T', price: 500, reward: 300,
    dmg: 33, pen: 0.906, rangeMod: 0.79, rate: 0.12, mag: 18, reserve: 90, reload: 2.5, speed: 240, auto: false,
    wallPen: 1.4, spread: { base: 0.0062, crouch: 0.0046, move: 0.016, jump: 0.22, fire: 0.020, recover: 0.30 },
    recoil: makePattern(18, { seed: 14, up: 4.0, rise: 4, upTail: 1, side: 1.0, sideStart: 4, period: 5, dir: -1, drift: 0.04, jitter: 0.4 }),
    model: 'smgCompact', sound: 'tec9', tracer: 3,
  },
  fiveseven: {
    id: 'fiveseven', name: 'Five-SeveN', slot: 'secondary', team: 'CT', price: 500, reward: 300,
    dmg: 32, pen: 0.911, rangeMod: 0.81, rate: 0.15, mag: 20, reserve: 100, reload: 2.2, speed: 240, auto: false,
    wallPen: 1.4, spread: { base: 0.0050, crouch: 0.0038, move: 0.016, jump: 0.22, fire: 0.020, recover: 0.30 },
    recoil: makePattern(20, { seed: 15, up: 3.8, rise: 4, upTail: 1, side: 0.9, sideStart: 4, period: 5, dir: 1, drift: 0.04, jitter: 0.35 }),
    model: 'pistol', sound: 'fiveseven', tracer: 3,
  },
  deagle: {
    id: 'deagle', name: 'Desert Eagle', slot: 'secondary', team: 'both', price: 700, reward: 300,
    dmg: 53, pen: 0.932, rangeMod: 0.81, rate: 0.225, mag: 7, reserve: 35, reload: 2.2, speed: 230, auto: false,
    wallPen: 2.0, spread: { base: 0.0042, crouch: 0.0030, move: 0.055, jump: 0.30, fire: 0.065, recover: 0.48 },
    recoil: makePattern(7, { seed: 16, up: 9.0, rise: 2, upTail: 1, side: 1.4, sideStart: 2, period: 3, dir: 1, drift: 0.2, jitter: 0.8 }),
    model: 'deagle', sound: 'deagle', tracer: 1,
  },
  // ---------------- 微冲 ----------------
  mac10: {
    id: 'mac10', name: 'MAC-10', slot: 'primary', team: 'T', price: 1050, reward: 600,
    dmg: 29, pen: 0.575, rangeMod: 0.80, rate: 0.075, mag: 30, reserve: 100, reload: 2.6, speed: 240, auto: true,
    wallPen: 1.0, spread: { base: 0.0090, crouch: 0.0068, move: 0.030, jump: 0.22, fire: 0.0060, recover: 0.30 },
    recoil: CS2_PATTERNS.mac10,
    model: 'smgCompact', sound: 'mac10', tracer: 3,
  },
  mp9: {
    id: 'mp9', name: 'MP9', slot: 'primary', team: 'CT', price: 1250, reward: 600,
    dmg: 26, pen: 0.60, rangeMod: 0.87, rate: 0.07, mag: 30, reserve: 120, reload: 2.1, speed: 240, auto: true,
    wallPen: 1.0, spread: { base: 0.0072, crouch: 0.0054, move: 0.015, jump: 0.095, fire: 0.0046, recover: 0.26 },
    recoil: CS2_PATTERNS.mp9,
    model: 'smg', sound: 'mp9', tracer: 3,
  },
  // ---------------- 步枪 ----------------
  galil: {
    id: 'galil', name: 'Galil AR', slot: 'primary', team: 'T', price: 1800, reward: 300,
    dmg: 30, pen: 0.775, rangeMod: 0.98, rate: 0.09, mag: 35, reserve: 90, reload: 3.0, speed: 215, auto: true,
    wallPen: 2.0, spread: { base: 0.0062, crouch: 0.0046, move: 0.11, jump: 0.36, fire: 0.0080, recover: 0.38 },
    recoil: CS2_PATTERNS.galil,
    model: 'rifleT2', sound: 'galil', tracer: 3,
  },
  famas: {
    id: 'famas', name: 'FAMAS', slot: 'primary', team: 'CT', price: 2050, reward: 300,
    dmg: 30, pen: 0.70, rangeMod: 0.96, rate: 0.09, mag: 25, reserve: 90, reload: 3.3, speed: 220, auto: true,
    wallPen: 2.0, spread: { base: 0.0056, crouch: 0.0042, move: 0.10, jump: 0.36, fire: 0.0076, recover: 0.38 },
    recoil: CS2_PATTERNS.famas,
    model: 'bullpup', sound: 'famas', tracer: 3,
  },
  ak47: {
    id: 'ak47', name: 'AK-47', slot: 'primary', team: 'T', price: 2700, reward: 300,
    dmg: 36, pen: 0.775, rangeMod: 0.98, rate: 0.1, mag: 30, reserve: 90, reload: 2.43, speed: 215, auto: true,
    wallPen: 2.5, spread: { base: 0.0049, crouch: 0.0037, move: 0.14, jump: 0.40, fire: 0.0078, recover: 0.36 },
    recoil: CS2_PATTERNS.ak47,
    model: 'ak', sound: 'ak', tracer: 3,
  },
  m4a4: {
    id: 'm4a4', name: 'M4A4', slot: 'primary', team: 'CT', price: 3100, reward: 300,
    dmg: 33, pen: 0.70, rangeMod: 0.97, rate: 0.09, mag: 30, reserve: 90, reload: 3.07, speed: 225, auto: true,
    wallPen: 2.5, spread: { base: 0.0040, crouch: 0.0030, move: 0.12, jump: 0.40, fire: 0.0070, recover: 0.36 },
    recoil: CS2_PATTERNS.m4a4,
    model: 'm4', sound: 'm4', tracer: 3,
  },
  m4a1s: {
    id: 'm4a1s', name: 'M4A1-S', slot: 'primary', team: 'CT', price: 2900, reward: 300,
    dmg: 38, pen: 0.70, rangeMod: 0.94, rate: 0.1, mag: 20, reserve: 80, reload: 3.07, speed: 225, auto: true,
    wallPen: 2.5, silenced: true, spread: { base: 0.0032, crouch: 0.0024, move: 0.11, jump: 0.40, fire: 0.0066, recover: 0.34 },
    recoil: CS2_PATTERNS.m4a1s,
    model: 'm4s', sound: 'm4s', tracer: 0,
  },
  // ---------------- 狙击 ----------------
  ssg08: {
    id: 'ssg08', name: 'SSG 08', slot: 'primary', team: 'both', price: 1700, reward: 300,
    dmg: 88, pen: 0.85, rangeMod: 0.98, rate: 1.25, mag: 10, reserve: 90, reload: 3.7, speed: 230, auto: false,
    wallPen: 2.5, scoped: true, zoom: [40, 15], unscopedSpread: 0.045,
    spread: { base: 0.0026, crouch: 0.0018, move: 0.12, jump: 0.012, fire: 0.03, recover: 0.30 },
    recoil: makePattern(10, { seed: 81, up: 3.5, rise: 1, upTail: 0, side: 0.5, sideStart: 1, period: 2, dir: 1, drift: 0, jitter: 0.4 }),
    model: 'scout', sound: 'ssg', tracer: 1,
  },
  awp: {
    id: 'awp', name: 'AWP', slot: 'primary', team: 'both', price: 4750, reward: 100,
    dmg: 115, pen: 0.975, rangeMod: 0.99, rate: 1.463, mag: 5, reserve: 30, reload: 3.67, speed: 200, scopedSpeed: 100, auto: false,
    wallPen: 3.0, scoped: true, zoom: [40, 10], unscopedSpread: 0.10,
    spread: { base: 0.0015, crouch: 0.0011, move: 0.18, jump: 0.50, fire: 0.10, recover: 0.40 },
    recoil: makePattern(5, { seed: 91, up: 6, rise: 1, upTail: 0, side: 0.6, sideStart: 1, period: 2, dir: 1, drift: 0, jitter: 0.6 }),
    model: 'awp', sound: 'awp', tracer: 1,
  },
  // ---------------- 投掷物 ----------------
  hegrenade: { id: 'hegrenade', name: '高爆手雷', slot: 'grenade', team: 'both', price: 300, max: 1, speed: 245, model: 'he', reward: 300 },
  flashbang: { id: 'flashbang', name: '闪光弹', slot: 'grenade', team: 'both', price: 200, max: 2, speed: 245, model: 'flash', reward: 300 },
  smokegrenade: { id: 'smokegrenade', name: '烟雾弹', slot: 'grenade', team: 'both', price: 300, max: 1, speed: 245, model: 'smoke', reward: 300 },
  molotov: { id: 'molotov', name: '燃烧瓶', slot: 'grenade', team: 'T', price: 400, max: 1, speed: 245, model: 'molotov', reward: 300 },
  incgrenade: { id: 'incgrenade', name: '燃烧弹', slot: 'grenade', team: 'CT', price: 600, max: 1, speed: 245, model: 'inc', reward: 300 },
  c4: { id: 'c4', name: 'C4 炸弹', slot: 'c4', team: 'T', price: 0, speed: 250, model: 'c4' },
};

// 枪声可闻距离（游戏单位；沙城全图约 4600）与第一人称响度。消音武器传播最近，AWP 全图可闻
export const GUN_AUDIO = {
  usp: { range: 1100, fp: 0.5, echo: 0 }, m4a1s: { range: 1300, fp: 0.55, echo: 0 },
  glock: { range: 2600, fp: 0.62, echo: 0 }, p250: { range: 2800, fp: 0.66, echo: 0 }, fiveseven: { range: 2800, fp: 0.66, echo: 0 },
  tec9: { range: 2700, fp: 0.64, echo: 0 }, deagle: { range: 4600, fp: 0.92, echo: 0.35 },
  mac10: { range: 2900, fp: 0.62, echo: 0 }, mp9: { range: 2900, fp: 0.62, echo: 0 },
  galil: { range: 3900, fp: 0.74, echo: 0.15 }, famas: { range: 3900, fp: 0.72, echo: 0.15 },
  ak47: { range: 4400, fp: 0.8, echo: 0.22 }, m4a4: { range: 4200, fp: 0.76, echo: 0.2 },
  ssg08: { range: 5600, fp: 0.9, echo: 0.45 }, awp: { range: 9000, fp: 1.0, echo: 0.9 },
};

export const GEAR = {
  vest: { id: 'vest', name: '防弹衣', price: 650 },
  vesthelm: { id: 'vesthelm', name: '防弹衣 + 头盔', price: 1000 },
  defuser: { id: 'defuser', name: '拆弹器', price: 400, team: 'CT' },
};

export const BUY_MENU = [
  { title: '手枪', items: ['glock', 'usp', 'p250', 'tec9', 'fiveseven', 'deagle'] },
  { title: '微型冲锋枪', items: ['mac10', 'mp9'] },
  { title: '步枪', items: ['galil', 'famas', 'ak47', 'm4a4', 'm4a1s', 'ssg08', 'awp'] },
  { title: '装备', items: ['vest', 'vesthelm', 'defuser'] },
  { title: '投掷物', items: ['flashbang', 'smokegrenade', 'hegrenade', 'molotov', 'incgrenade'] },
];

export const GRENADE_LIMIT = 4;

export const KNIFE_LIST = ['knife', 'karambit', 'butterfly', 'm9', 'bayonet', 'skeleton', 'kukri'];

export const KNIFE_FINISHES = [
  { id: 'vanilla', name: '原版钢材', swatch: 'linear-gradient(135deg,#7d828a,#cfd4dc)' },
  { id: 'fade', name: '渐变之色', swatch: 'linear-gradient(135deg,#6a2fb8,#e63e88 52%,#f5be36)' },
  { id: 'doppler', name: '多普勒', swatch: 'linear-gradient(135deg,#0c1c47,#1f5fd1 55%,#5b1d8a)' },
  { id: 'ruby', name: '红宝石', swatch: 'linear-gradient(135deg,#5e0510,#df1b33)' },
  { id: 'emerald', name: '绿宝石', swatch: 'linear-gradient(135deg,#064223,#1dd172)' },
  { id: 'tiger', name: '虎牙', swatch: 'repeating-linear-gradient(125deg,#f0a818 0 7px,#2b1704 7px 10px)' },
  { id: 'crimson', name: '猩红之网', swatch: 'linear-gradient(135deg,#220406,#b0141b)' },
  { id: 'case', name: '表面淬火', swatch: 'linear-gradient(135deg,#c99d42,#6c3ca8 48%,#2f85e8)' },
];

// ---------------- CS2 隐秘级（红皮 #eb4b4b）枪械皮肤 ----------------
export const SKIN_WEAPONS = [
  'ak47', 'm4a4', 'm4a1s', 'awp', 'deagle', 'usp', 'glock',
  'ssg08', 'galil', 'famas', 'mp9', 'mac10', 'p250', 'tec9', 'fiveseven',
];

export const GUN_SKINS = [
  { id: 'bloodsport', name: '血腥运动', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#d81e28 0 48%,#f5f5f7 48% 64%,#181a1f 64%)', desc: '猩红机匣配白黄电竞斜纹与战术字标' },
  { id: 'howl', name: '咆哮', tier: '违禁·红', covert: true, swatch: 'linear-gradient(135deg,#180608,#b5161e 52%,#ff7b1c)', desc: '暗黑酒红底，烈焰怒狼横贯机匣与护木' },
  { id: 'killconfirmed', name: '杀意大发', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#4a0710,#be1522 58%,#f4b93b)', desc: '深绯红底绘碎骨骷髅与金弹烈焰轨迹' },
  { id: 'wildfire', name: '野火', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#14080c,#9e111b 52%,#ff9b24)', desc: '黑红渐变机身配炽焰火凤龙纹徽记' },
  { id: 'cyrex', name: '赛博红线', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#191b20 0 44%,#e0202c 44% 58%,#e9ecf2 58%)', desc: '碳纤维编织机身配猩红激光腰线与白装甲板' },
  { id: 'printstream', name: '印花集', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#f4f5f8 0 52%,#f0a8d8 52% 66%,#17181c 66%)', desc: '珠光白机匣撞哑光黑，幻彩虹光带与 XXX 几何印记' },
  { id: 'asiimov', name: '二西莫夫', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#f4f4f6 0 45%,#ff6a14 45% 70%,#1b1d22 70%)', desc: '白瓷科幻装甲配亮橙黑斜切色块与准星标识' },
  { id: 'dlore', name: '巨龙传说', tier: '隐秘·纪念', covert: true, swatch: 'linear-gradient(135deg,#c9a648,#e6c86e 50%,#b8291e)', desc: '皇家金橄榄底、凯尔特格纹与喷火金龙图腾' },
  { id: 'vulcan', name: '火神', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#151920 0 42%,#1ea4e8 42% 68%,#f2f5f8 68%)', desc: '碳黑蜂窝底配电光蓝白凌厉竞技折线' },
  { id: 'neonrider', name: '霓虹骑士', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#ff1f7a,#8a1ec9 52%,#19d4e6)', desc: '赛博霓虹洋红与电青流光速度线' },
  { id: 'fade', name: '渐变之色', tier: '隐秘', covert: true, swatch: 'linear-gradient(135deg,#6a2fb8,#e63e88 52%,#f5be36)', desc: '阳极氧化紫红金三色高光金属渐变' },
  { id: 'vanilla', name: '原厂默认', tier: '原厂', covert: false, swatch: 'linear-gradient(135deg,#3b3f46,#6e737c)', desc: '制式军用钢木与聚合物原厂外观' },
];

export const DEFAULT_WEAPON_SKINS = {
  ak47: 'bloodsport',
  m4a4: 'howl',
  m4a1s: 'printstream',
  awp: 'wildfire',
  deagle: 'printstream',
  usp: 'killconfirmed',
  glock: 'fade',
  ssg08: 'dlore',
  galil: 'asiimov',
  famas: 'cyrex',
  mp9: 'wildfire',
  mac10: 'neonrider',
  p250: 'asiimov',
  tec9: 'bloodsport',
  fiveseven: 'vulcan',
};

export function weaponSkinLabel(id, skinId) {
  const w = WEAPONS[id];
  if (!w) return id || '';
  if (!skinId || skinId === 'vanilla') return w.name;
  const s = GUN_SKINS.find(x => x.id === skinId);
  return s ? `${w.name} | ${s.name}` : w.name;
}

export const BOT_NAMES = {
  T: ['Hassan', 'Kirill', 'Rasheed', 'Dmitri', 'Malik', 'Yuri', 'Omar', 'Viktor'],
  CT: ['Logan', 'Pierre', 'Mason', 'Anders', 'Felix', 'Noah', 'Rhys', 'Jonas'],
};
