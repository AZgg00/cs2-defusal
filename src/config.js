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
export const TEAM_COLOR = { CT: '#8fb5ec', T: '#e8c15a', SPEC: '#9b88ff' };

// ----------------------------------------------------------------------
//  后坐力图案生成器：确定性（每次压枪都一样，可练习），先上扬后左右摆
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
    recoil: makePattern(30, { seed: 21, up: 5.5, rise: 6, upTail: 1.5, side: 2.4, sideStart: 7, period: 8, dir: 1, drift: 0.05, jitter: 0.5 }),
    model: 'smgCompact', sound: 'mac10', tracer: 3,
  },
  mp9: {
    id: 'mp9', name: 'MP9', slot: 'primary', team: 'CT', price: 1250, reward: 600,
    dmg: 26, pen: 0.60, rangeMod: 0.87, rate: 0.07, mag: 30, reserve: 120, reload: 2.1, speed: 240, auto: true,
    wallPen: 1.0, spread: { base: 0.0080, crouch: 0.0060, move: 0.028, jump: 0.22, fire: 0.0058, recover: 0.30 },
    recoil: makePattern(30, { seed: 22, up: 5.0, rise: 6, upTail: 1.5, side: 2.2, sideStart: 7, period: 8, dir: -1, drift: 0.05, jitter: 0.5 }),
    model: 'smg', sound: 'mp9', tracer: 3,
  },
  // ---------------- 步枪 ----------------
  galil: {
    id: 'galil', name: 'Galil AR', slot: 'primary', team: 'T', price: 1800, reward: 300,
    dmg: 30, pen: 0.775, rangeMod: 0.98, rate: 0.09, mag: 35, reserve: 90, reload: 3.0, speed: 215, auto: true,
    wallPen: 2.0, spread: { base: 0.0062, crouch: 0.0046, move: 0.11, jump: 0.36, fire: 0.0080, recover: 0.38 },
    recoil: makePattern(35, { seed: 31, up: 7.0, rise: 7, upTail: 2, side: 3.0, sideStart: 9, period: 9, dir: 1, drift: 0.04, jitter: 0.45 }),
    model: 'rifleT2', sound: 'galil', tracer: 3,
  },
  famas: {
    id: 'famas', name: 'FAMAS', slot: 'primary', team: 'CT', price: 2050, reward: 300,
    dmg: 30, pen: 0.70, rangeMod: 0.96, rate: 0.09, mag: 25, reserve: 90, reload: 3.3, speed: 220, auto: true,
    wallPen: 2.0, spread: { base: 0.0056, crouch: 0.0042, move: 0.10, jump: 0.36, fire: 0.0076, recover: 0.38 },
    recoil: makePattern(25, { seed: 32, up: 6.5, rise: 7, upTail: 2, side: 2.8, sideStart: 8, period: 8, dir: -1, drift: 0.04, jitter: 0.45 }),
    model: 'bullpup', sound: 'famas', tracer: 3,
  },
  ak47: {
    id: 'ak47', name: 'AK-47', slot: 'primary', team: 'T', price: 2700, reward: 300,
    dmg: 36, pen: 0.775, rangeMod: 0.98, rate: 0.1, mag: 30, reserve: 90, reload: 2.43, speed: 215, auto: true,
    wallPen: 2.5, spread: { base: 0.0049, crouch: 0.0037, move: 0.14, jump: 0.40, fire: 0.0078, recover: 0.36 },
    recoil: makePattern(30, { seed: 47, up: 9.2, rise: 6.5, upTail: 2.2, side: 3.8, sideStart: 9, period: 8, dir: -1, drift: 0.03, jitter: 0.4 }),
    model: 'ak', sound: 'ak', tracer: 3,
  },
  m4a4: {
    id: 'm4a4', name: 'M4A4', slot: 'primary', team: 'CT', price: 3100, reward: 300,
    dmg: 33, pen: 0.70, rangeMod: 0.97, rate: 0.09, mag: 30, reserve: 90, reload: 3.07, speed: 225, auto: true,
    wallPen: 2.5, spread: { base: 0.0040, crouch: 0.0030, move: 0.12, jump: 0.40, fire: 0.0070, recover: 0.36 },
    recoil: makePattern(30, { seed: 44, up: 8.0, rise: 6.5, upTail: 2, side: 3.2, sideStart: 9, period: 8, dir: 1, drift: -0.03, jitter: 0.38 }),
    model: 'm4', sound: 'm4', tracer: 3,
  },
  m4a1s: {
    id: 'm4a1s', name: 'M4A1-S', slot: 'primary', team: 'CT', price: 2900, reward: 300,
    dmg: 38, pen: 0.70, rangeMod: 0.94, rate: 0.1, mag: 20, reserve: 80, reload: 3.07, speed: 225, auto: true,
    wallPen: 2.5, silenced: true, spread: { base: 0.0032, crouch: 0.0024, move: 0.11, jump: 0.40, fire: 0.0066, recover: 0.34 },
    recoil: makePattern(20, { seed: 41, up: 6.6, rise: 6, upTail: 1.5, side: 2.4, sideStart: 8, period: 7, dir: 1, drift: -0.02, jitter: 0.32 }),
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
