// ======================================================================
//  安全防退化人机自适应学习引擎 (BotLearner v3)
//  · 混合大脑架构：
//      1. 全图互通枪法/身法大脑 (this.combat)：沙城与红线共享难度等级、
//         对枪技巧权重、互练对枪数与玩家蹲射/拉枪画像
//      2. 分图空间与战术记忆 (this.maps[mapId])：各图独立保留交火热点坐标、
//         架点位置、沙城爆破战术/阵型/进攻路线及胜率回归保护
//  · 自动无损迁移 v1/v2 旧存档至 v3（绝不丢失既有训练回合）
//  · 5 级真实难度阈值体系（简单/普通/困难/大师 严格封顶；专家 无上限进化）
//  · 四大防变傻铁律（全部代码强约束）：
//      1. 能力硬底线：各难度反应/散布/爆头加成严格单调不劣于该难度基线
//      2. 先验正则化：每回合向中性先验 1.0 收缩 3%，权重按难度硬钳位
//      3. 探索率下限：保留最低均匀探索（简单 >= 45%，常规 >= 22%，回滚期 35%）
//      4. 回归保护：滚动胜率显著跌破历史最佳时自动向最佳快照 50/50 回滚并提升探索
// ======================================================================

const STORAGE_KEY = 'defusal-bot-brain-v1';

export const DIFFICULTY_ORDER = Object.freeze(['easy', 'normal', 'hard', 'master', 'expert']);
export const COMBAT_STYLES = Object.freeze(['adadPeek', 'crouchCommit', 'jigglePeek', 'wideSwing']);
export const COMBAT_STYLE_LABELS = Object.freeze({
  adadPeek: '左右急停 Peek',
  crouchCommit: '蹲射压枪',
  jigglePeek: '晃身小身位点射',
  wideSwing: '大拉横移扫射',
});

export const TACTICAL_IQ_KEYS = Object.freeze(['crosshairIQ', 'coverIQ', 'utilityIQ', 'tradeIQ', 'stealthIQ']);
export const TACTICAL_IQ_LABELS = Object.freeze({
  crosshairIQ: '爆头线预瞄 & 切角',
  coverIQ: '掩体拉扯 & 换位',
  utilityIQ: '道具弹道 & 闪拉协同',
  tradeIQ: '交火记忆 & 补枪意识',
  stealthIQ: '静步控声 & 绕后意识',
});

const IQ_SHORTHAND = Object.freeze({
  crosshair: 'crosshairIQ',
  cover: 'coverIQ',
  utility: 'utilityIQ',
  trade: 'tradeIQ',
  stealth: 'stealthIQ',
});

export const DIFF_CAPS = Object.freeze({
  easy: {
    label: '简单', maxLevel: 2, capRounds: 12, uncapped: false,
    weightMin: 0.90, weightMax: 1.12,
    reactionMulMin: 1.00, errMulMin: 1.00, errFloorMulMin: 1.00,
    headBonusMax: 0.00, sprayBonusMax: 0.00,
    iqBase: 0.20, iqMax: 0.25,
    allowDangerLook: false, maxHotspots: 0,
    baseEpsilon: 0.45, laneScale: 0.15,
    nextDiff: 'normal',
  },
  normal: {
    label: '普通', maxLevel: 4, capRounds: 24, uncapped: false,
    weightMin: 0.80, weightMax: 1.35,
    reactionMulMin: 0.90, errMulMin: 0.88, errFloorMulMin: 0.85,
    headBonusMax: 0.06, sprayBonusMax: 0.05,
    iqBase: 0.42, iqMax: 0.58,
    allowDangerLook: true, maxHotspots: 6,
    baseEpsilon: 0.28, laneScale: 0.24,
    nextDiff: 'hard',
  },
  hard: {
    label: '困难', maxLevel: 6, capRounds: 40, uncapped: false,
    weightMin: 0.70, weightMax: 1.55,
    reactionMulMin: 0.84, errMulMin: 0.82, errFloorMulMin: 0.72,
    headBonusMax: 0.09, sprayBonusMax: 0.06,
    iqBase: 0.60, iqMax: 0.78,
    allowDangerLook: true, maxHotspots: 14,
    baseEpsilon: 0.23, laneScale: 0.28,
    nextDiff: 'master',
  },
  master: {
    label: '大师', maxLevel: 9, capRounds: 64, uncapped: false,
    weightMin: 0.62, weightMax: 1.85,
    reactionMulMin: 0.76, errMulMin: 0.74, errFloorMulMin: 0.55,
    headBonusMax: 0.13, sprayBonusMax: 0.07,
    iqBase: 0.74, iqMax: 0.90,
    allowDangerLook: true, maxHotspots: 24,
    baseEpsilon: 0.20, laneScale: 0.33,
    nextDiff: 'expert',
  },
  expert: {
    label: '专家', maxLevel: Infinity, capRounds: Infinity, uncapped: true,
    weightMin: 0.55, weightMax: 2.50,
    reactionMulMin: 0.58, errMulMin: 0.35, errFloorMulMin: 0.14,
    headBonusMax: 0.18, sprayBonusMax: 0.07,
    iqBase: 0.82, iqMax: 1.00,
    allowDangerLook: true, maxHotspots: 40,
    baseEpsilon: 0.16, laneScale: 0.38,
    nextDiff: null,
  },
});

export const DEFAULT_BOUNDS = Object.freeze({
  weightMin: 0.55,
  weightMax: 2.50,
  reactionMulMin: 0.62,
  reactionMulMax: 1.0,
  errMulMin: 0.38,
  errMulMax: 1.0,
  errFloorMulMin: 0.15,
  errFloorMulMax: 1.0,
  headBonusMin: 0,
  headBonusMax: 0.18,
  sprayBonusMin: 0,
  sprayBonusMax: 0.06,
  aimHeightMin: 0.90,
  aimHeightMax: 1.0,
  maxHotspots: 40,
  baseEpsilon: 0.22,
  boostEpsilon: 0.35,
  recentWindow: 12,
  guardMinSamples: 8,
  guardDropMargin: 0.18,
  guardFloorWinRate: 0.25,
  elasticDecay: 0.97,
  hotspotDecay: 0.95,
});

const CT_FORMATIONS = Object.freeze({
  c212: ['A', 'B', 'mid', 'A', 'B'],
  c3a:  ['A', 'B', 'A', 'mid', 'A'],
  c3b:  ['B', 'A', 'B', 'mid', 'B'],
  cmid: ['A', 'B', 'mid', 'mid', 'A'],
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const anchor = (w) => clamp(1 + (w - 1) * DEFAULT_BOUNDS.elasticDecay, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);

function createEmptyDiffRounds() {
  return { easy: 0, normal: 0, hard: 0, master: 0, expert: 0 };
}

function createEmptyIQ() {
  return { crosshairIQ: 0, coverIQ: 0, utilityIQ: 0, tradeIQ: 0, stealthIQ: 0 };
}

function createEmptyCombatMem() {
  return {
    rounds: 0,
    diffRounds: createEmptyDiffRounds(),
    combatStyles: { adadPeek: 1, crouchCommit: 1, jigglePeek: 1, wideSwing: 1 },
    iq: createEmptyIQ(),
    selfPlayDuels: 0,
    profile: { crouchRate: 0.2, peekSpeed: 0.4, samples: 0 },
  };
}

function sanitizeCombatMem(raw) {
  const base = createEmptyCombatMem();
  if (!raw || typeof raw !== 'object') return base;
  base.rounds = Math.max(0, Math.floor(Number(raw.rounds) || 0));
  if (raw.diffRounds && typeof raw.diffRounds === 'object') {
    for (const d of DIFFICULTY_ORDER) {
      base.diffRounds[d] = Math.max(0, Math.floor(Number(raw.diffRounds[d]) || 0));
    }
  } else if (base.rounds > 0) {
    base.diffRounds.normal = base.rounds;
  }
  base.combatStyles = sanitizeWeights(raw.combatStyles, base.combatStyles);
  if (raw.iq && typeof raw.iq === 'object') {
    for (const k of TACTICAL_IQ_KEYS) {
      const n = Number(raw.iq[k]);
      base.iq[k] = Number.isFinite(n) ? clamp(n, 0, 1) : 0;
    }
  } else if (base.rounds > 0) {
    // 无损迁移旧版 v3 存档：根据既有训练回合数平滑初始化 5 大行为 IQ
    const seed = clamp(1 - 1 / (1 + base.rounds / 45), 0, 0.72);
    for (const k of TACTICAL_IQ_KEYS) base.iq[k] = seed;
  }
  base.selfPlayDuels = Math.max(0, Math.floor(Number(raw.selfPlayDuels) || 0));
  const pr = raw.profile || {};
  base.profile = {
    crouchRate: Number.isFinite(+pr.crouchRate) ? clamp(+pr.crouchRate, 0, 1) : 0.2,
    peekSpeed: Number.isFinite(+pr.peekSpeed) ? clamp(+pr.peekSpeed, 0, 1) : 0.4,
    samples: Math.max(0, Math.floor(Number(pr.samples) || 0)),
  };
  return base;
}

function createEmptyMapMem() {
  return {
    rounds: 0,
    botWins: 0,
    diffRounds: createEmptyDiffRounds(),
    recentResults: [],
    bestWinRate: 0.5,
    bestSnapshot: null,
    guardTriggers: 0,
    exploreBoostRounds: 0,
    tTactics: { '0': 1, '1': 1, '2': 1, '3': 1, '4': 1, '5': 1 },
    ctFormations: { c212: 1, c3a: 1, c3b: 1, cmid: 1 },
    combatStyles: { adadPeek: 1, crouchCommit: 1, jigglePeek: 1, wideSwing: 1 },
    selfPlayDuels: 0,
    spots: {},
    humanLanes: { A: 1, B: 1, mid: 1 },
    humanDefense: { A_long: 1, A_short: 1, B_rush: 1, Mid_to_B: 1 },
    hotspots: [],
    profile: { crouchRate: 0.2, peekSpeed: 0.4, fastRushRate: 0.3, samples: 0 },
  };
}

function sanitizeWeights(obj, defaults = null) {
  const out = {};
  if (defaults) {
    for (const [k, v] of Object.entries(defaults)) {
      const n = Number(obj?.[k]);
      out[k] = Number.isFinite(n) ? clamp(n, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax) : v;
    }
  }
  if (obj && typeof obj === 'object') {
    const keys = Object.keys(obj).slice(0, 128);
    for (const k of keys) {
      if (k in out) continue;
      const n = Number(obj[k]);
      if (Number.isFinite(n)) out[k] = clamp(n, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
    }
  }
  return out;
}

function sanitizeMapMem(raw) {
  const base = createEmptyMapMem();
  if (!raw || typeof raw !== 'object') return base;
  base.rounds = Math.max(0, Math.floor(Number(raw.rounds) || 0));
  base.botWins = Math.max(0, Math.min(base.rounds, Math.floor(Number(raw.botWins) || 0)));
  if (raw.diffRounds && typeof raw.diffRounds === 'object') {
    for (const d of DIFFICULTY_ORDER) {
      base.diffRounds[d] = Math.max(0, Math.floor(Number(raw.diffRounds[d]) || 0));
    }
  } else if (base.rounds > 0) {
    // 兼容旧版存档：既有回合数平滑归入 normal
    base.diffRounds.normal = base.rounds;
  }
  base.recentResults = Array.isArray(raw.recentResults)
    ? raw.recentResults.slice(-DEFAULT_BOUNDS.recentWindow).map(v => (v ? 1 : 0))
    : [];
  const bw = Number(raw.bestWinRate);
  base.bestWinRate = Number.isFinite(bw) ? clamp(bw, 0.25, 0.95) : 0.5;
  base.guardTriggers = Math.max(0, Math.floor(Number(raw.guardTriggers) || 0));
  base.exploreBoostRounds = Math.max(0, Math.floor(Number(raw.exploreBoostRounds) || 0));
  base.tTactics = sanitizeWeights(raw.tTactics, base.tTactics);
  base.ctFormations = sanitizeWeights(raw.ctFormations, base.ctFormations);
  base.combatStyles = sanitizeWeights(raw.combatStyles, base.combatStyles);
  base.selfPlayDuels = Math.max(0, Math.floor(Number(raw.selfPlayDuels) || 0));
  base.spots = sanitizeWeights(raw.spots);
  base.humanLanes = {
    A: Number.isFinite(+raw.humanLanes?.A) ? clamp(+raw.humanLanes.A, 0.5, 4.0) : 1,
    B: Number.isFinite(+raw.humanLanes?.B) ? clamp(+raw.humanLanes.B, 0.5, 4.0) : 1,
    mid: Number.isFinite(+raw.humanLanes?.mid) ? clamp(+raw.humanLanes.mid, 0.5, 4.0) : 1,
  };
  base.humanDefense = {
    A_long: Number.isFinite(+raw.humanDefense?.A_long) ? clamp(+raw.humanDefense.A_long, 0.5, 4.0) : 1,
    A_short: Number.isFinite(+raw.humanDefense?.A_short) ? clamp(+raw.humanDefense.A_short, 0.5, 4.0) : 1,
    B_rush: Number.isFinite(+raw.humanDefense?.B_rush) ? clamp(+raw.humanDefense.B_rush, 0.5, 4.0) : 1,
    Mid_to_B: Number.isFinite(+raw.humanDefense?.Mid_to_B) ? clamp(+raw.humanDefense.Mid_to_B, 0.5, 4.0) : 1,
  };
  base.hotspots = Array.isArray(raw.hotspots)
    ? raw.hotspots
        .filter(h => h && Number.isFinite(+h.x) && Number.isFinite(+h.z) && Number.isFinite(+h.heat))
        .slice(0, DEFAULT_BOUNDS.maxHotspots)
        .map(h => ({
          gx: Number(h.gx) || 0,
          gz: Number(h.gz) || 0,
          x: Number(h.x),
          y: Number(h.y) || 0,
          z: Number(h.z),
          team: h.team === 'CT' || h.team === 'T' ? h.team : 'T',
          heat: clamp(Number(h.heat), 0, 10),
          kills: Math.max(0, Math.floor(Number(h.kills) || 0)),
        }))
    : [];
  const pr = raw.profile || {};
  base.profile = {
    crouchRate: Number.isFinite(+pr.crouchRate) ? clamp(+pr.crouchRate, 0, 1) : 0.2,
    peekSpeed: Number.isFinite(+pr.peekSpeed) ? clamp(+pr.peekSpeed, 0, 1) : 0.4,
    fastRushRate: Number.isFinite(+pr.fastRushRate) ? clamp(+pr.fastRushRate, 0, 1) : 0.3,
    samples: Math.max(0, Math.floor(Number(pr.samples) || 0)),
  };
  if (raw.bestSnapshot && typeof raw.bestSnapshot === 'object') {
    base.bestSnapshot = {
      tTactics: sanitizeWeights(raw.bestSnapshot.tTactics, createEmptyMapMem().tTactics),
      ctFormations: sanitizeWeights(raw.bestSnapshot.ctFormations, createEmptyMapMem().ctFormations),
      combatStyles: sanitizeWeights(raw.bestSnapshot.combatStyles, createEmptyMapMem().combatStyles),
      spots: sanitizeWeights(raw.bestSnapshot.spots),
    };
  }
  return base;
}

export class BotLearner {
  constructor({ storage = null, rng = Math.random } = {}) {
    this.storage = storage !== null ? storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    this.rng = rng;
    this.enabled = true;
    this.updatedAt = 0;
    this.combat = createEmptyCombatMem();
    this.maps = {};
    this.history = [];
    this._roundSpotOutcomes = new Map();
    this._roundStyleOutcomes = new Map();
    this._roundBehavior = createEmptyIQ();
    this._roundHumanLaneHit = { A: false, B: false, mid: false };
    this._roundHumanDefHit = { A_long: false, A_short: false, B_rush: false, Mid_to_B: false };
    this._load();
  }

  _sumRounds(parsedOrMaps) {
    if (!parsedOrMaps || typeof parsedOrMaps !== 'object') return 0;
    const isState = ('maps' in parsedOrMaps) || ('combat' in parsedOrMaps);
    const mapsObj = isState ? parsedOrMaps.maps : parsedOrMaps;
    const mapSum = (mapsObj && typeof mapsObj === 'object')
      ? Object.values(mapsObj).reduce((s, m) => s + (Math.max(0, Number(m?.rounds) || 0)), 0)
      : 0;
    if (isState && parsedOrMaps.combat && typeof parsedOrMaps.combat === 'object') {
      return Math.max(mapSum, Math.max(0, Number(parsedOrMaps.combat.rounds) || 0));
    }
    return mapSum;
  }

  _migrateCombatFromMaps(mapsObj) {
    const out = createEmptyCombatMem();
    const list = Object.values(mapsObj || {});
    let styleWTotal = 0;
    const styleAcc = { adadPeek: 0, crouchCommit: 0, jigglePeek: 0, wideSwing: 0 };
    let profSamples = 0;
    let crouchAcc = 0, peekAcc = 0;
    for (const m of list) {
      if (!m || typeof m !== 'object') continue;
      const r = Math.max(0, Math.floor(Number(m.rounds) || 0));
      out.rounds += r;
      out.selfPlayDuels += Math.max(0, Math.floor(Number(m.selfPlayDuels) || 0));
      if (m.diffRounds && typeof m.diffRounds === 'object') {
        for (const d of DIFFICULTY_ORDER) {
          out.diffRounds[d] += Math.max(0, Math.floor(Number(m.diffRounds[d]) || 0));
        }
      }
      if (r > 0 && m.combatStyles && typeof m.combatStyles === 'object') {
        styleWTotal += r;
        for (const k of COMBAT_STYLES) {
          styleAcc[k] += (Number(m.combatStyles[k]) || 1) * r;
        }
      }
      const smp = Math.max(0, Math.floor(Number(m.profile?.samples) || 0));
      if (smp > 0) {
        profSamples += smp;
        crouchAcc += (Number.isFinite(+m.profile?.crouchRate) ? clamp(+m.profile.crouchRate, 0, 1) : 0.2) * smp;
        peekAcc += (Number.isFinite(+m.profile?.peekSpeed) ? clamp(+m.profile.peekSpeed, 0, 1) : 0.4) * smp;
      }
    }
    if (styleWTotal > 0) {
      for (const k of COMBAT_STYLES) {
        out.combatStyles[k] = clamp(styleAcc[k] / styleWTotal, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
      }
    }
    out.profile.samples = profSamples;
    if (profSamples > 0) {
      out.profile.crouchRate = clamp(crouchAcc / profSamples, 0, 1);
      out.profile.peekSpeed = clamp(peekAcc / profSamples, 0, 1);
    }
    return out;
  }

  importState(parsed) {
    if (!parsed || typeof parsed !== 'object') return false;
    this.maps = {};
    const maps = parsed.maps || {};
    for (const [mid, data] of Object.entries(maps)) {
      if (mid === 'sandline' || mid === 'redline' || /^[a-z0-9_-]{1,24}$/i.test(mid)) {
        this.maps[mid] = sanitizeMapMem(data);
      }
    }
    if (parsed.combat && typeof parsed.combat === 'object') {
      this.combat = sanitizeCombatMem(parsed.combat);
    } else {
      // 自动无损迁移 v1/v2 按图隔离的枪法/难度/互练数据至全图互通大脑
      this.combat = this._migrateCombatFromMaps(this.maps);
    }
    this.history = Array.isArray(parsed.history)
      ? parsed.history
          .filter(h => h && typeof h === 'object')
          .slice(-120)
          .map(h => ({
            ts: Number(h.ts) || Date.now(),
            mapId: String(h.mapId || 'sandline').slice(0, 24),
            difficulty: this._diffKey(h.difficulty),
            winner: h.winner === 'CT' || h.winner === 'T' ? h.winner : 'CT',
            botWon: !!h.botWon,
            selfPlay: !!h.selfPlay,
            reason: String(h.reason || '').slice(0, 16),
            tTacticId: h.tTacticId !== null && h.tTacticId !== undefined ? String(h.tTacticId) : null,
            ctFormation: h.ctFormation ? String(h.ctFormation).slice(0, 16) : null,
            topStyle: COMBAT_STYLES.includes(h.topStyle) ? h.topStyle : 'adadPeek',
            level: Number.isFinite(+h.level) ? Math.max(1, Math.floor(+h.level)) : 1,
            winRate: Number.isFinite(+h.winRate) ? clamp(Math.round(+h.winRate), 0, 100) : 50,
          }))
      : [];
    const ts = Number(parsed.updatedAt);
    this.updatedAt = Number.isFinite(ts) && ts > 0 ? ts : 0;
    return true;
  }

  exportState() {
    return {
      v: 3,
      enabled: true,
      updatedAt: this.updatedAt || Date.now(),
      combat: this.combat,
      maps: this.maps,
      history: this.history.slice(-120),
    };
  }

  _load() {
    try {
      let lsParsed = null;
      if (this.storage) {
        const raw = this.storage.getItem(STORAGE_KEY);
        if (raw) lsParsed = JSON.parse(raw);
      }
      let diskParsed = null;
      if (typeof window !== 'undefined' && window.__nativeHost?.savedBotBrain) {
        const sb = window.__nativeHost.savedBotBrain;
        diskParsed = typeof sb === 'string' ? JSON.parse(sb) : sb;
      }
      const lsOk = lsParsed && typeof lsParsed === 'object';
      const diskOk = diskParsed && typeof diskParsed === 'object';
      if (!lsOk && !diskOk) return;
      let chosen = lsOk ? lsParsed : diskParsed;
      let diskNewer = !lsOk && diskOk;
      if (lsOk && diskOk) {
        const lsTs = Number(lsParsed.updatedAt) || 0;
        const dkTs = Number(diskParsed.updatedAt) || 0;
        const lsRounds = this._sumRounds(lsParsed);
        const dkRounds = this._sumRounds(diskParsed);
        if (dkTs > lsTs || (dkTs === lsTs && dkRounds > lsRounds)) {
          chosen = diskParsed;
          diskNewer = true;
        }
      }
      this.importState(chosen);
      this.enabled = true;
      const jsonStr = JSON.stringify(this.exportState());
      if (diskNewer && this.storage) {
        try { this.storage.setItem(STORAGE_KEY, jsonStr); } catch { }
      } else if (!diskNewer && lsOk && typeof window !== 'undefined' && typeof window.__nativeHost?.syncBotBrain === 'function') {
        try { window.__nativeHost.syncBotBrain(jsonStr); } catch { }
      }
    } catch { }
  }

  _save() {
    try {
      this.updatedAt = Date.now();
      const jsonStr = JSON.stringify(this.exportState());
      if (this.storage) this.storage.setItem(STORAGE_KEY, jsonStr);
      if (typeof window !== 'undefined') {
        if (typeof window.__nativeHost?.syncBotBrain === 'function') {
          window.__nativeHost.syncBotBrain(jsonStr);
        } else if (typeof fetch === 'function' && (window.location?.hostname === '127.0.0.1' || window.location?.hostname === 'localhost')) {
          fetch('http://127.0.0.1:5179/api/brain', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: jsonStr,
          }).catch(() => { });
        }
      }
    } catch { }
  }

  setEnabled(on) {
    this.enabled = !!on;
    this._save();
  }

  reset(mapId = '') {
    if (mapId) {
      // 重置单图仅清空该图空间/战术记忆，保留全图互通的枪法与身法进化成果
      delete this.maps[mapId];
      this.history = this.history.filter(h => h.mapId !== mapId);
    } else {
      this.combat = createEmptyCombatMem();
      this.maps = {};
      this.history = [];
    }
    this._roundSpotOutcomes.clear();
    this._roundStyleOutcomes.clear();
    this._roundBehavior = createEmptyIQ();
    this._roundHumanLaneHit = { A: false, B: false, mid: false };
    this._roundHumanDefHit = { A_long: false, A_short: false, B_rush: false, Mid_to_B: false };
    this._save();
  }

  getDiffCap(difficulty = 'normal') {
    return DIFF_CAPS[difficulty] || DIFF_CAPS.normal;
  }

  _diffKey(difficulty) {
    return (difficulty && (difficulty in DIFF_CAPS)) ? difficulty : 'normal';
  }

  _mem(mapId = 'sandline') {
    const key = mapId || 'sandline';
    if (!this.maps[key]) this.maps[key] = createEmptyMapMem();
    return this.maps[key];
  }

  _epsilon(m, cap) {
    const base = cap?.baseEpsilon ?? DEFAULT_BOUNDS.baseEpsilon;
    return m.exploreBoostRounds > 0 ? Math.max(base, DEFAULT_BOUNDS.boostEpsilon) : base;
  }

  _weightedIndex(weights, epsilon) {
    const n = weights.length;
    if (n <= 1) return 0;
    if (this.rng() < epsilon) return Math.floor(this.rng() * n);
    let total = 0;
    for (let i = 0; i < n; i++) total += weights[i] > 0 ? weights[i] : 0;
    if (total <= 0) return Math.floor(this.rng() * n);
    let r = this.rng() * total;
    for (let i = 0; i < n; i++) {
      const w = weights[i] > 0 ? weights[i] : 0;
      if (w <= 0) continue;
      r -= w;
      if (r <= 0) return i;
    }
    for (let i = n - 1; i >= 0; i--) if (weights[i] > 0) return i;
    return n - 1;
  }

  _classifyLane(mapId, x, z, map = null, y = 0) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    if (mapId === 'redline' || map?.mode === 'aim') return 'mid';
    const [cx, cz] = (map && typeof map.cellOf === 'function')
      ? map.cellOf(x, z)
      : [Math.floor(x / 64), Math.floor(z / 64)];
    const rawCo = map?.rawCallout ? map.rawCallout(x, z, y) : '';
    if (map?.isSpawnPos?.({ x, y, z })) return null;
    if (typeof map?.isSpawnCell === 'function' && map.isSpawnCell(cx, cz, y, rawCo)) return null;
    if (typeof map?.classifyLane === 'function') return map.classifyLane(cx, cz, y, rawCo);
    if (map && typeof map.areaName === 'function') {
      const area = map.areaName(x, z, y);
      const site = map.siteOfArea?.(area);
      if (site === 'A' || site === 'B') return site;
      const midAreas = [
        '中路', '中门', 'CT 中路', '暗道', 'A 小', 'B1', '中路匪口', 'VIP 窗口', '连接', '下水道', '椅子位', '梯子房',
        '外场', '外场大仓', '大厅', '管道', '秘密地道',
        '红屋', '红屋 (VIP)', '肘部', '甜甜圈', '黑屋', '水池',
        '二道', '侧道', '锅炉房', '中路坡顶', '拱门',
      ];
      if (map.midAreas?.includes(area) || midAreas.includes(area)) {
        return area === 'A 小' ? 'A' : 'mid';
      }
    }
    if (typeof map?.classifyRoute === 'function') {
      const rt = map.classifyRoute(cx, cz, y, rawCo);
      if (rt === 'A_long' || rt === 'A_short') return 'A';
      if (rt === 'B_rush') return 'B';
      if (rt === 'Mid_to_B') return 'mid';
      return null;
    }
    if (mapId === 'mirage' && !map?.isValveMap) {
      if ((cx >= 57 && cz >= 25 && cz <= 42) || (cx <= 21 && cz >= 44 && cz <= 56)) return null;
      if (cz >= 44) return 'A';
      if (cz <= 22) return 'B';
      return 'mid';
    }
    if (cz >= 54 || cz <= 3) return null;
    if (cx >= 43) return 'A';
    if (cx <= 22) return 'B';
    return 'mid';
  }

  _classifyAttackRoute(mapId, victim, attacker, map = null) {
    if (mapId === 'redline' || map?.mode === 'aim') return null;
    const valid = ['A_long', 'A_short', 'B_rush', 'Mid_to_B'];
    const r = victim?.brain?.route;
    if (r && valid.includes(r)) return r;
    const pos = Number.isFinite(victim?.pos?.x) && Number.isFinite(victim?.pos?.z)
      ? victim.pos
      : attacker?.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
    const [cx, cz] = (map && typeof map.cellOf === 'function')
      ? map.cellOf(pos.x, pos.z)
      : [Math.floor(pos.x / 64), Math.floor(pos.z / 64)];
    const rawCo = map?.rawCallout ? map.rawCallout(pos.x, pos.z, pos.y || 0) : '';
    if (typeof map?.classifyRoute === 'function') {
      const mr = map.classifyRoute(cx, cz, pos.y || 0, rawCo);
      return mr && valid.includes(mr) ? mr : null;
    }
    if (mapId === 'mirage' && !map?.isValveMap) {
      if ((cx >= 57 && cz >= 25 && cz <= 42) || (cx <= 21 && cz >= 44 && cz <= 56)) return null;
      if (cz >= 55 && cx >= 43) return 'A_short';
      if (cz >= 45 && cx >= 35) return 'A_long';
      if (cz <= 18) return 'B_rush';
      return 'Mid_to_B';
    }
    if (cz <= 3 || cz >= 54) return null;
    if (cx >= 49) return 'A_long';
    if (cx >= 37 && cx <= 48 && cz <= 47) return 'A_short';
    if (cx <= 22 && cz <= 48) return 'B_rush';
    return 'Mid_to_B';
  }

  // ---------------- 决策采样接口（严格按当前难度阈值封顶） ----------------
  pickTTactic(mapId, tactics, difficulty = 'normal', history = null) {
    if (!Array.isArray(tactics) || !tactics.length) return { index: 0, tactic: null };
    const recentTactics = Array.isArray(history?.recentTactics) ? history.recentTactics : [];
    const recentSites = Array.isArray(history?.recentSites) ? history.recentSites : [];
    const lastTac = recentTactics.length ? recentTactics[recentTactics.length - 1] : null;
    const prevTac = recentTactics.length > 1 ? recentTactics[recentTactics.length - 2] : null;
    const lastSite = recentSites.length ? recentSites[recentSites.length - 1] : null;
    const prevSite = recentSites.length > 1 ? recentSites[recentSites.length - 2] : null;

    const arOf = (t, i) => {
      if (tactics.length > 1 && lastTac === i && prevTac === i) return 0;
      let ar = 1.0;
      if (lastTac === i) ar *= 0.25;
      else if (prevTac === i) ar *= 0.62;
      if (lastSite && prevSite && lastSite === prevSite && t?.site === lastSite) ar *= 0.32;
      else if (lastSite && t?.site === lastSite) ar *= 0.72;
      return ar;
    };

    if (!this.enabled) {
      const arWeights = tactics.map((t, i) => arOf(t, i));
      const index = this._weightedIndex(arWeights, 0);
      return { index, tactic: tactics[index] };
    }
    const cap = this.getDiffCap(difficulty);
    const m = this._mem(mapId);
    const hd = m.humanDefense || { A_long: 1, A_short: 1, B_rush: 1, Mid_to_B: 1 };
    const allAvg = ((hd.A_long || 1) + (hd.A_short || 1) + (hd.B_rush || 1) + (hd.Mid_to_B || 1)) / 4;
    const ls = cap.laneScale ?? 0.22;
    const eps = this._epsilon(m, cap);

    const finalWeights = tactics.map((t, i) => {
      const ar = arOf(t, i);
      if (ar <= 0) return 0;
      let w = clamp(Number(m.tTactics[String(i)]) || 1, cap.weightMin, cap.weightMax);
      const lead = Array.isArray(t?.lanes) && t.lanes.length
        ? t.lanes.slice(0, 2)
        : (t?.primaryLane ? [t.primaryLane] : []);
      const validLead = lead.filter(k => k in hd);
      if (validLead.length) {
        const defAvg = validLead.reduce((s, k) => s + (hd[k] || 1), 0) / validLead.length;
        w *= clamp(1 - (defAvg - allAvg) * (ls * 1.45), 0.48, 1.55);
      }
      return Math.max(0.06, ((1 - eps) * w + eps * 1.0) * ar);
    });
    const index = this._weightedIndex(finalWeights, 0);
    return { index, tactic: tactics[index] };
  }

  pickCTFormation(mapId, botCount, difficulty = 'normal') {
    const n = Math.max(0, botCount | 0);
    if (n <= 2) {
      const order = this.rng() < 0.5 ? ['A', 'B'] : ['B', 'A'];
      return { formation: 'c212', roleOrder: order };
    }
    if (!this.enabled) {
      const base = n === 3 ? ['A', 'B', 'mid'] : [...CT_FORMATIONS.c212];
      return { formation: 'c212', roleOrder: base };
    }
    const cap = this.getDiffCap(difficulty);
    const m = this._mem(mapId);
    const keys = ['c212', 'c3a', 'c3b', 'cmid'];
    const laneA = m.humanLanes.A || 1;
    const laneB = m.humanLanes.B || 1;
    const laneM = m.humanLanes.mid || 1;
    const ls = cap.laneScale ?? 0.25;
    const weights = keys.map(k => {
      let w = clamp(Number(m.ctFormations[k]) || 1, cap.weightMin, cap.weightMax);
      if (k === 'c3a') w *= clamp(1 + (laneA - laneB) * ls, 0.80, 1.48);
      else if (k === 'c3b') w *= clamp(1 + (laneB - laneA) * ls, 0.80, 1.48);
      else if (k === 'cmid') w *= clamp(1 + (laneM - 1) * (ls * 0.8), 0.85, 1.35);
      return clamp(w, cap.weightMin, cap.uncapped ? 2.8 : cap.weightMax * 1.15);
    });
    const idx = this._weightedIndex(weights, this._epsilon(m, cap));
    const formation = keys[idx];
    const roleOrder = [...CT_FORMATIONS[formation]];
    if (n === 3) {
      const extra = formation === 'c3a' ? 'A' : formation === 'c3b' ? 'B' : 'mid';
      return { formation, roleOrder: ['A', 'B', extra] };
    }
    return { formation, roleOrder };
  }

  pickWeightedSpot(mapId, groupKey, spots, difficulty = 'normal', recentKeys = null) {
    if (!Array.isArray(spots) || !spots.length) return [];
    const pool = spots.map((spot, idx) => ({ spot, key: `${groupKey}_${idx}`, idx }));
    const recentSet = recentKeys
      ? (recentKeys instanceof Set ? recentKeys : new Set(recentKeys))
      : null;
    if (!this.enabled) {
      if (recentSet && recentSet.size) {
        const out = [];
        const rem = [...pool];
        while (rem.length) {
          const weights = rem.map(item => (recentSet.has(item.key) ? 0.35 : 1.0));
          const pick = this._weightedIndex(weights, 0);
          out.push(rem.splice(pick, 1)[0]);
        }
        return out;
      }
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool;
    }
    const cap = this.getDiffCap(difficulty);
    const m = this._mem(mapId);
    const eps = this._epsilon(m, cap);
    const out = [];
    const rem = [...pool];
    while (rem.length) {
      const weights = rem.map(item => {
        const w = clamp(Number(m.spots[item.key]) || 1, cap.weightMin, cap.weightMax);
        return recentSet?.has(item.key) ? w * 0.35 : w;
      });
      const pick = this._weightedIndex(weights, eps);
      out.push(rem.splice(pick, 1)[0]);
    }
    return out;
  }

  pickCombatStyle(mapId, weapon = null, dist = 600, difficulty = 'normal') {
    const dk = this._diffKey(difficulty);
    if (dk === 'easy') return 'adadPeek';
    const isSniper = !!weapon?.scoped;
    const isSmgOrPistol = !!weapon && (weapon.slot === 'secondary' || weapon.id === 'mp9' || weapon.id === 'mac10');
    const priors = { adadPeek: 1.0, crouchCommit: 1.0, jigglePeek: 1.0, wideSwing: 1.0 };
    if (isSniper || dist > 950) {
      priors.jigglePeek = 1.45;
      priors.adadPeek = 1.15;
      priors.crouchCommit = isSniper ? 0.55 : 0.95;
      priors.wideSwing = 0.45;
    } else if (isSmgOrPistol && dist < 560) {
      priors.wideSwing = 1.55;
      priors.adadPeek = 1.25;
      priors.crouchCommit = 0.65;
      priors.jigglePeek = 0.70;
    } else if (dist < 1100) {
      priors.adadPeek = 1.30;
      priors.crouchCommit = 1.20;
      priors.jigglePeek = 0.95;
      priors.wideSwing = 0.85;
    }
    if (!this.enabled) {
      const idx = this._weightedIndex(COMBAT_STYLES.map(k => priors[k]), 0.15);
      return COMBAT_STYLES[idx];
    }
    const cap = DIFF_CAPS[dk];
    const m = this._mem(mapId);
    const cs = this.combat.combatStyles || { adadPeek: 1, crouchCommit: 1, jigglePeek: 1, wideSwing: 1 };
    const weights = COMBAT_STYLES.map(k => clamp(Number(cs[k]) || 1, cap.weightMin, cap.weightMax) * priors[k]);
    const idx = this._weightedIndex(weights, this._epsilon(m, cap));
    return COMBAT_STYLES[idx] || 'adadPeek';
  }

  // 严格按难度阈值封顶；枪法/身法等级全图互通（红线练枪同步提升沙城），专家模式无上限渐近进化
  getCombatBonus(mapId, botPos, target, isPreAimed = false, difficulty = 'normal') {
    const neutral = { reactionMul: 1.0, errMul: 1.0, errFloorMul: 1.0, headBonus: 0, sprayBonus: 0, aimHeightScale: 1.0 };
    if (!this.enabled || !target) return neutral;
    const dk = this._diffKey(difficulty);
    const cap = DIFF_CAPS[dk];
    // 简单难度：枪法/反应绝对不因学习而变强，保持真实新手体验
    if (dk === 'easy') return neutral;

    const m = this._mem(mapId);
    const ownRounds = this.combat.diffRounds[dk] || 0;
    const totalRounds = Math.max(this.combat.rounds || 0, this._sumRounds(this.maps));
    const rawEff = cap.uncapped ? (ownRounds + totalRounds * 0.25) : Math.max(ownRounds, totalRounds * 0.35);
    const effRounds = target.isBot ? rawEff * 0.75 : rawEff;
    if (effRounds <= 0) return neutral;

    const exp = cap.uncapped
      ? (1 - 1 / (1 + effRounds / 28)) // 专家：无上限平滑渐近成长
      : clamp(effRounds / cap.capRounds, 0, 1);

    const cp = this.combat.profile;
    const mp = m.profile;
    const reactMaxDrop = 1 - cap.reactionMulMin;
    const errMaxDrop = 1 - cap.errMulMin;
    const floorMaxDrop = 1 - cap.errFloorMulMin;

    const preAimBoost = isPreAimed ? 0.18 : 0;
    const rushBoost = mp.fastRushRate > 0.55 ? 0.08 : 0;
    const peekBoost = cp.peekSpeed > 0.55 ? 0.10 : 0;
    const crouchBoost = cp.crouchRate > 0.45 ? 0.15 : 0;

    const reactionMul = clamp(1 - exp * reactMaxDrop * Math.min(1, 0.82 + preAimBoost + rushBoost), cap.reactionMulMin, 1.0);
    const errMul = clamp(1 - exp * errMaxDrop * Math.min(1, 0.86 + peekBoost), cap.errMulMin, 1.0);
    const errFloorMul = clamp(1 - exp * floorMaxDrop, cap.errFloorMulMin, 1.0);
    const headBonus = clamp(exp * cap.headBonusMax * Math.min(1, 0.78 + crouchBoost), 0, cap.headBonusMax);
    const sprayBonus = clamp(exp * cap.sprayBonusMax, 0, cap.sprayBonusMax);
    const aimHeightScale = clamp(1 - exp * Math.max(0, cp.crouchRate - 0.25) * (cap.uncapped ? 0.16 : 0.08), DEFAULT_BOUNDS.aimHeightMin, 1.0);
    return { reactionMul, errMul, errFloorMul, headBonus, sprayBonus, aimHeightScale };
  }

  getNearbyDangerLook(mapId, botPos, botTeam, forward, difficulty = 'normal') {
    if (!this.enabled || !botPos || !forward) return null;
    const cap = this.getDiffCap(difficulty);
    if (!cap.allowDangerLook || cap.maxHotspots <= 0) return null;
    const m = this._mem(mapId);
    if (!m.hotspots.length) return null;
    const limit = Math.min(m.hotspots.length, cap.maxHotspots);
    let best = null, bestScore = 0;
    for (let i = 0; i < limit; i++) {
      const h = m.hotspots[i];
      if (h.team === botTeam || h.heat < 1.2) continue;
      const dx = h.x - botPos.x, dz = h.z - botPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 260 || dist > 1150) continue;
      const dot = (dx * forward.x + dz * forward.z) / dist;
      if (dot < 0.25) continue;
      const score = h.heat * (0.6 + dot * 0.4) / Math.max(1, dist / 600);
      if (score > bestScore) { bestScore = score; best = h; }
    }
    return best ? { x: best.x, y: best.y + 62, z: best.z, footY: best.y } : null;
  }

  getTacticalIQ(mapId = 'sandline', difficulty = 'normal') {
    const dk = this._diffKey(difficulty);
    const cap = DIFF_CAPS[dk];
    const out = {};
    if (!this.enabled) {
      for (const k of TACTICAL_IQ_KEYS) out[k] = cap.iqBase;
      return out;
    }
    const ownRounds = this.combat.diffRounds[dk] || 0;
    const totalRounds = Math.max(this.combat.rounds || 0, this._sumRounds(this.maps));
    const effRounds = cap.uncapped ? (ownRounds + totalRounds * 0.25) : Math.max(ownRounds, totalRounds * 0.35);
    const exp = cap.uncapped
      ? (1 - 1 / (1 + effRounds / 32))
      : clamp(effRounds / cap.capRounds, 0, 1);
    for (const k of TACTICAL_IQ_KEYS) {
      const rawIQ = clamp(Number(this.combat.iq?.[k]) || 0, 0, 1);
      const learned = dk === 'easy'
        ? Math.min(0.4, exp)
        : clamp(rawIQ * 0.55 + exp * 0.45, 0, 1);
      out[k] = Number(clamp(cap.iqBase + (cap.iqMax - cap.iqBase) * learned, cap.iqBase, cap.iqMax).toFixed(4));
    }
    return out;
  }

  recordBehavior(key, amount = 1) {
    if (!this.enabled || !key) return;
    const iqKey = IQ_SHORTHAND[key] || key;
    if (!TACTICAL_IQ_KEYS.includes(iqKey)) return;
    const add = Number(amount);
    if (!Number.isFinite(add) || add <= 0) return;
    if (!this._roundBehavior) this._roundBehavior = createEmptyIQ();
    this._roundBehavior[iqKey] = Math.min(5, (this._roundBehavior[iqKey] || 0) + add);
  }

  _updateBehavioralIQ(dk, cap, wonOrSelfPlay) {
    if (!cap.uncapped && (this.combat.diffRounds[dk] || 0) >= cap.capRounds) return;
    if (!this.combat.iq) this.combat.iq = createEmptyIQ();
    const beh = this._roundBehavior || createEmptyIQ();
    for (const k of TACTICAL_IQ_KEYS) {
      const cur = clamp(Number(this.combat.iq[k]) || 0, 0, 1);
      const sig = Math.min(3, beh[k] || 0);
      const gain = (wonOrSelfPlay ? 0.012 : 0.005) + sig * 0.012;
      this.combat.iq[k] = clamp(cur + gain * (1 - cur * 0.88), 0, 1);
    }
  }

  getEarlyUtilityUrgency(mapId, difficulty = 'normal') {
    if (!this.enabled) return 0;
    const dk = this._diffKey(difficulty);
    if (dk === 'easy') return 0;
    const m = this._mem(mapId);
    if (m.profile.samples < 3) return 0;
    const raw = clamp(m.profile.fastRushRate, 0, 1);
    return dk === 'normal' ? Math.min(0.35, raw) : raw;
  }

  _recordHotspot(m, mapId, pos, team, heatAdd = 1.0, map = null) {
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const [cx, cz] = (map && typeof map.cellOf === 'function')
      ? map.cellOf(pos.x, pos.z)
      : [Math.floor(pos.x / 64), Math.floor(pos.z / 64)];
    const rawCo = map?.rawCallout ? map.rawCallout(pos.x, pos.z, pos.y || 0) : '';
    const inSpawn = map?.isSpawnPos?.(pos)
      || (typeof map?.isSpawnCell === 'function'
        ? map.isSpawnCell(cx, cz, pos.y || 0, rawCo)
        : (mapId === 'mirage' && !map?.isValveMap
          ? ((cx >= 57 && cz >= 25 && cz <= 42) || (cx <= 21 && cz >= 44 && cz <= 56))
          : (mapId !== 'redline' && !map?.isValveMap && (cz >= 54 || cz <= 5))));
    if (inSpawn) return;
    const py = Number.isFinite(pos.y) ? pos.y : 0;
    const gx = Math.floor(pos.x / 128), gz = Math.floor(pos.z / 128);
    let slot = m.hotspots.find(h => h.gx === gx && h.gz === gz && h.team === team && Math.abs((h.y || 0) - py) <= 48);
    if (slot) {
      slot.heat = clamp(slot.heat + heatAdd, 0, 10);
      slot.kills++;
      slot.x = slot.x * 0.65 + pos.x * 0.35;
      slot.y = slot.y * 0.65 + py * 0.35;
      slot.z = slot.z * 0.65 + pos.z * 0.35;
      if (map && typeof map.groundAt === 'function') {
        if (map.isValveMap) {
          slot.y = map.groundAt(slot.x, slot.z, slot.y);
        } else if (typeof map.cellOf === 'function' && typeof map.inside === 'function') {
          const [scx, scz] = map.cellOf(slot.x, slot.z);
          if (map.inside(scx, scz)) {
            const si = map.idx(scx, scz);
            const onB = map.bridge?.[si] && (map.isUpperBridgeY ? map.isUpperBridgeY(si, slot.y) : slot.y > 20);
            slot.y = onB ? (map.upperGroundAt ? map.upperGroundAt(slot.x, slot.z) : map.bridgeTop(si)) : map.groundAt(slot.x, slot.z);
          }
        }
      }
    } else {
      m.hotspots.push({
        gx, gz,
        x: pos.x, y: py, z: pos.z,
        team,
        heat: clamp(heatAdd + 0.5, 0, 10),
        kills: 1,
      });
    }
    m.hotspots.sort((a, b) => b.heat - a.heat);
    if (m.hotspots.length > DEFAULT_BOUNDS.maxHotspots) m.hotspots.length = DEFAULT_BOUNDS.maxHotspots;
  }

  _addStyleOutcome(styleKey, delta) {
    if (!styleKey || !COMBAT_STYLES.includes(styleKey)) return;
    this._roundStyleOutcomes.set(styleKey, (this._roundStyleOutcomes.get(styleKey) || 0) + delta);
  }

  // ---------------- 在线事件采集与防退化更新（含人机互相对练！） ----------------
  recordKill({ mapId = 'sandline', attacker, victim, roundElapsed = 30, map = null, weaponId = '', headshot = false }) {
    if (!this.enabled || !attacker || !victim || attacker === victim || attacker.team === victim.team) return;
    const m = this._mem(mapId);

    if (attacker.isBot) {
      if (headshot) this.recordBehavior('crosshairIQ', 1.0);
      if (weaponId === 'hegrenade' || weaponId === 'molotov' || weaponId === 'incgrenade' ||
          (victim.flashedBy && victim.flashedBy.p?.team === attacker.team)) {
        this.recordBehavior('utilityIQ', 1.4);
      }
      if (attacker.brain?.duelMode === 'trade' || (attacker.brain?.postFlashSwingUntil || 0) > 0) {
        this.recordBehavior('tradeIQ', 1.2);
      }
      if (attacker.brain?.walkMode || (typeof attacker.speed2D === 'function' && attacker.speed2D() < 135)) {
        this.recordBehavior('stealthIQ', 0.9);
      }
      if ((attacker.brain?.coverUntil || 0) > 0 || (attacker.brain?.lastKillAt || 0) > 0) {
        this.recordBehavior('coverIQ', 0.9);
      }
    }

    if (!attacker.isBot && victim.isBot) {
      this._recordHotspot(m, mapId, attacker.pos, attacker.team, 1.0, map);

      const lane = this._classifyLane(mapId, victim.pos?.x, victim.pos?.z, map, victim.pos?.y || 0)
        || this._classifyLane(mapId, attacker.pos.x, attacker.pos.z, map, attacker.pos.y || 0);
      if (lane && attacker.team === 'T' && !this._roundHumanLaneHit[lane]) {
        this._roundHumanLaneHit[lane] = true;
        m.humanLanes[lane] = clamp((m.humanLanes[lane] || 1) + 0.16, 0.5, 4.0);
      }
      if (attacker.team === 'CT') {
        const routeKey = this._classifyAttackRoute(mapId, victim, attacker, map);
        if (routeKey && !this._roundHumanDefHit[routeKey]) {
          this._roundHumanDefHit[routeKey] = true;
          if (!m.humanDefense) m.humanDefense = { A_long: 1, A_short: 1, B_rush: 1, Mid_to_B: 1 };
          m.humanDefense[routeKey] = clamp((m.humanDefense[routeKey] || 1) + 0.22, 0.5, 4.0);
        }
      }

      const pr = m.profile;
      const cp = this.combat.profile;
      const alpha = pr.samples < 6 ? 0.32 : 0.12;
      const cAlpha = cp.samples < 6 ? 0.32 : 0.12;
      const isCrouching = (attacker.duck || 0) > 0.45 ? 1 : 0;
      const spd = typeof attacker.speed2D === 'function' ? attacker.speed2D() : Math.hypot(attacker.vel?.x || 0, attacker.vel?.z || 0);
      const isFastPeek = clamp(spd / 240, 0, 1);
      const isFastRush = roundElapsed <= 24 ? 1 : 0;
      cp.crouchRate = clamp(cp.crouchRate * (1 - cAlpha) + isCrouching * cAlpha, 0, 1);
      cp.peekSpeed = clamp(cp.peekSpeed * (1 - cAlpha) + isFastPeek * cAlpha, 0, 1);
      cp.samples++;
      pr.crouchRate = cp.crouchRate;
      pr.peekSpeed = cp.peekSpeed;
      pr.fastRushRate = clamp(pr.fastRushRate * (1 - alpha) + isFastRush * alpha, 0, 1);
      pr.samples++;

      const sk = victim.brain?.spotKey;
      if (sk) {
        const rec = this._roundSpotOutcomes.get(sk) || { wins: 0, losses: 0 };
        rec.losses++;
        this._roundSpotOutcomes.set(sk, rec);
      }
      this._addStyleOutcome(victim.brain?.combatStyle, -0.06);
      return;
    }

    if (attacker.isBot && !victim.isBot) {
      const sk = attacker.brain?.spotKey;
      if (sk) {
        const rec = this._roundSpotOutcomes.get(sk) || { wins: 0, losses: 0 };
        rec.wins++;
        this._roundSpotOutcomes.set(sk, rec);
      }
      this._addStyleOutcome(attacker.brain?.combatStyle, 0.10);
      return;
    }

    // 人机 vs 人机 互相对练：持续探索与强化全图互通的对枪技巧、分图点位与高危角
    if (attacker.isBot && victim.isBot) {
      this.combat.selfPlayDuels = (this.combat.selfPlayDuels || 0) + 1;
      m.selfPlayDuels = (m.selfPlayDuels || 0) + 1;
      this._recordHotspot(m, mapId, attacker.pos, attacker.team, 0.55, map);
      const aSk = attacker.brain?.spotKey;
      if (aSk) {
        const rec = this._roundSpotOutcomes.get(aSk) || { wins: 0, losses: 0 };
        rec.wins += 0.5;
        this._roundSpotOutcomes.set(aSk, rec);
      }
      const vSk = victim.brain?.spotKey;
      if (vSk) {
        const rec = this._roundSpotOutcomes.get(vSk) || { wins: 0, losses: 0 };
        rec.losses += 0.5;
        this._roundSpotOutcomes.set(vSk, rec);
      }
      this._addStyleOutcome(attacker.brain?.combatStyle, 0.07);
      this._addStyleOutcome(victim.brain?.combatStyle, -0.04);
    }
  }

  recordPlant({ mapId = 'sandline', site, planter }) {
    if (!this.enabled || !planter || planter.isBot) return;
    if (site !== 'A' && site !== 'B') return;
    const m = this._mem(mapId);
    m.humanLanes[site] = clamp((m.humanLanes[site] || 1) + 0.24, 0.5, 4.0);
  }

  _clearRoundScratch() {
    this._roundSpotOutcomes.clear();
    this._roundStyleOutcomes.clear();
    this._roundBehavior = createEmptyIQ();
    this._roundHumanLaneHit = { A: false, B: false, mid: false };
    this._roundHumanDefHit = { A_long: false, A_short: false, B_rush: false, Mid_to_B: false };
  }

  recordRoundEnd({ mapId = 'sandline', winner, reason = '', players = [], tTacticId = null, ctFormation = null, difficulty = 'normal' }) {
    if (!this.enabled || (winner !== 'CT' && winner !== 'T')) {
      this._clearRoundScratch();
      return;
    }
    const activeHumans = players.filter(p => !p.isBot && (p.team === 'CT' || p.team === 'T'));
    const activeBots = players.filter(p => p.isBot && (p.team === 'CT' || p.team === 'T'));
    if (activeBots.length === 0) {
      this._clearRoundScratch();
      return;
    }

    const humanTeams = new Set(activeHumans.map(p => p.team));
    const isSelfPlay = activeHumans.length === 0 || humanTeams.size === 2;
    if (isSelfPlay) {
      const hasTBot = activeBots.some(p => p.team === 'T');
      const hasCTBot = activeBots.some(p => p.team === 'CT');
      if (!hasTBot || !hasCTBot) {
        this._clearRoundScratch();
        return;
      }
      const dk = this._diffKey(difficulty);
      const cap = DIFF_CAPS[dk];
      const m = this._mem(mapId);
      const cs = this.combat.combatStyles;
      for (const k of Object.keys(m.tTactics)) m.tTactics[k] = anchor(m.tTactics[k]);
      for (const k of Object.keys(m.ctFormations)) m.ctFormations[k] = anchor(m.ctFormations[k]);
      for (const k of Object.keys(cs)) cs[k] = anchor(cs[k]);
      for (const k of Object.keys(m.spots)) m.spots[k] = anchor(m.spots[k]);
      m.hotspots = m.hotspots
        .map(h => ({ ...h, heat: h.heat * DEFAULT_BOUNDS.hotspotDecay }))
        .filter(h => h.heat >= 0.4);
      const atCap = !cap.uncapped && (this.combat.diffRounds[dk] || 0) >= cap.capRounds;
      const wMin = atCap ? cap.weightMin : DEFAULT_BOUNDS.weightMin;
      const wMax = atCap ? cap.weightMax : DEFAULT_BOUNDS.weightMax;
      if (tTacticId !== null && tTacticId !== undefined) {
        const k = String(tTacticId);
        const cur = m.tTactics[k] || 1;
        const next = cur + (winner === 'T' ? 0.06 : -0.05);
        m.tTactics[k] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
      }
      if (ctFormation && (ctFormation in m.ctFormations)) {
        const cur = m.ctFormations[ctFormation] || 1;
        const next = cur + (winner === 'CT' ? 0.06 : -0.05);
        m.ctFormations[ctFormation] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
      }
      for (const [sk, rec] of this._roundSpotOutcomes) {
        const cur = m.spots[sk] || 1;
        const next = cur + clamp((rec.wins - rec.losses) * 0.06, -0.09, 0.09);
        m.spots[sk] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
      }
      for (const [stk, stDelta] of this._roundStyleOutcomes) {
        const cur = cs[stk] || 1;
        const next = cur + clamp(stDelta, -0.10, 0.12);
        cs[stk] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
      }
      m.combatStyles = { ...cs };
      this._updateBehavioralIQ(dk, cap, true);
      this._clearRoundScratch();
      m.rounds++;
      m.diffRounds[dk] = (m.diffRounds[dk] || 0) + 1;
      this.combat.rounds++;
      this.combat.diffRounds[dk] = (this.combat.diffRounds[dk] || 0) + 1;
      if (m.exploreBoostRounds > 0) m.exploreBoostRounds--;
      const spSt = this.getStats(mapId, dk);
      this.history.push({
        ts: Date.now(), mapId, difficulty: dk, winner, botWon: true, selfPlay: true, reason,
        tTacticId: tTacticId !== null && tTacticId !== undefined ? String(tTacticId) : null,
        ctFormation: ctFormation || null, topStyle: spSt.topCombatStyle,
        level: spSt.level, winRate: spSt.recentWinRate,
      });
      if (this.history.length > 120) this.history.shift();
      this._save();
      return;
    }

    const humanTeam = activeHumans[0].team;
    const botTeam = humanTeam === 'CT' ? 'T' : 'CT';
    if (!activeBots.some(p => p.team === botTeam)) {
      this._clearRoundScratch();
      return;
    }

    const dk = this._diffKey(difficulty);
    const cap = DIFF_CAPS[dk];
    const m = this._mem(mapId);
    const cs = this.combat.combatStyles;
    const botWon = winner === botTeam;

    // 1. 先验正则化与热点衰减
    for (const k of Object.keys(m.tTactics)) m.tTactics[k] = anchor(m.tTactics[k]);
    for (const k of Object.keys(m.ctFormations)) m.ctFormations[k] = anchor(m.ctFormations[k]);
    for (const k of Object.keys(cs)) cs[k] = anchor(cs[k]);
    for (const k of Object.keys(m.spots)) m.spots[k] = anchor(m.spots[k]);
    m.humanLanes.A = clamp(1 + (m.humanLanes.A - 1) * 0.94, 0.5, 4.0);
    m.humanLanes.B = clamp(1 + (m.humanLanes.B - 1) * 0.94, 0.5, 4.0);
    m.humanLanes.mid = clamp(1 + (m.humanLanes.mid - 1) * 0.94, 0.5, 4.0);
    if (!m.humanDefense) m.humanDefense = { A_long: 1, A_short: 1, B_rush: 1, Mid_to_B: 1 };
    for (const k of ['A_long', 'A_short', 'B_rush', 'Mid_to_B']) {
      m.humanDefense[k] = clamp(1 + ((m.humanDefense[k] || 1) - 1) * 0.93, 0.5, 4.0);
    }
    m.hotspots = m.hotspots
      .map(h => ({ ...h, heat: h.heat * DEFAULT_BOUNDS.hotspotDecay }))
      .filter(h => h.heat >= 0.4);

    // 2. 奖励门控小步长更新（非专家达上限后不再突破该难度权重上限）
    const atCap = !cap.uncapped && (this.combat.diffRounds[dk] || 0) >= cap.capRounds;
    const wMin = atCap ? cap.weightMin : DEFAULT_BOUNDS.weightMin;
    const wMax = atCap ? cap.weightMax : DEFAULT_BOUNDS.weightMax;
    const delta = botWon ? 0.08 : -0.07;

    if (botTeam === 'T' && tTacticId !== null && tTacticId !== undefined) {
      const k = String(tTacticId);
      const cur = m.tTactics[k] || 1;
      const next = cur + delta;
      m.tTactics[k] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
    }
    if (botTeam === 'CT' && ctFormation && (ctFormation in m.ctFormations)) {
      const cur = m.ctFormations[ctFormation] || 1;
      const next = cur + delta;
      m.ctFormations[ctFormation] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
    }
    for (const [sk, rec] of this._roundSpotOutcomes) {
      const cur = m.spots[sk] || 1;
      const step = clamp((rec.wins - rec.losses) * 0.06, -0.09, 0.09);
      const next = cur + step;
      m.spots[sk] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
    }
    for (const [stk, stDelta] of this._roundStyleOutcomes) {
      const cur = cs[stk] || 1;
      const next = cur + clamp(stDelta, -0.10, 0.12);
      cs[stk] = atCap ? (next > cur ? Math.min(cur, cap.weightMax) : clamp(next, wMin, wMax)) : clamp(next, wMin, wMax);
    }
    m.combatStyles = { ...cs };
    this._updateBehavioralIQ(dk, cap, botWon);
    this._clearRoundScratch();

    // 3. 更新总回合 / 全图互通分难度回合 / 分图胜率回归保护
    m.rounds++;
    m.diffRounds[dk] = (m.diffRounds[dk] || 0) + 1;
    this.combat.rounds++;
    this.combat.diffRounds[dk] = (this.combat.diffRounds[dk] || 0) + 1;
    if (botWon) m.botWins++;
    if (m.exploreBoostRounds > 0) m.exploreBoostRounds--;
    m.recentResults.push(botWon ? 1 : 0);
    if (m.recentResults.length > DEFAULT_BOUNDS.recentWindow) m.recentResults.shift();

    const wr = m.recentResults.reduce((s, v) => s + v, 0) / Math.max(1, m.recentResults.length);
    if (m.recentResults.length >= 6 && wr >= m.bestWinRate) {
      m.bestWinRate = clamp(wr, 0.25, 0.95);
      m.bestSnapshot = {
        tTactics: { ...m.tTactics },
        ctFormations: { ...m.ctFormations },
        combatStyles: { ...cs },
        spots: { ...m.spots },
      };
    } else if (m.recentResults.length >= DEFAULT_BOUNDS.guardMinSamples) {
      const threshold = Math.max(DEFAULT_BOUNDS.guardFloorWinRate, m.bestWinRate - DEFAULT_BOUNDS.guardDropMargin);
      if (wr < threshold) {
        const snap = m.bestSnapshot;
        for (const k of Object.keys(m.tTactics)) {
          const ref = snap?.tTactics?.[k] ?? 1;
          m.tTactics[k] = clamp((m.tTactics[k] + ref) * 0.5, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
        }
        for (const k of Object.keys(m.ctFormations)) {
          const ref = snap?.ctFormations?.[k] ?? 1;
          m.ctFormations[k] = clamp((m.ctFormations[k] + ref) * 0.5, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
        }
        for (const k of Object.keys(cs)) {
          const ref = snap?.combatStyles?.[k] ?? 1;
          cs[k] = clamp((cs[k] + ref) * 0.5, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
        }
        m.combatStyles = { ...cs };
        for (const k of Object.keys(m.spots)) {
          const ref = snap?.spots?.[k] ?? 1;
          m.spots[k] = clamp((m.spots[k] + ref) * 0.5, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
        }
        m.guardTriggers++;
        m.exploreBoostRounds = 4;
        m.recentResults = m.recentResults.slice(Math.floor(m.recentResults.length / 2));
      }
    }

    const stNow = this.getStats(mapId, dk);
    this.history.push({
      ts: Date.now(), mapId, difficulty: dk, winner, botWon, selfPlay: false, reason,
      tTacticId: tTacticId !== null && tTacticId !== undefined ? String(tTacticId) : null,
      ctFormation: ctFormation || null, topStyle: stNow.topCombatStyle,
      level: stNow.level, winRate: stNow.recentWinRate,
    });
    if (this.history.length > 120) this.history.shift();
    this._save();
  }

  getStats(mapId = 'sandline', difficulty = 'normal') {
    const dk = this._diffKey(difficulty);
    const cap = DIFF_CAPS[dk];
    const totalRounds = Math.max(this.combat.rounds || 0, this._sumRounds(this.maps));
    const m = this._mem(mapId);
    const diffRounds = this.combat.diffRounds[dk] || 0;
    const mapDiffRounds = m.diffRounds[dk] || 0;
    const recentWinRate = m.recentResults.length
      ? Math.round((m.recentResults.reduce((s, v) => s + v, 0) / m.recentResults.length) * 100)
      : 50;
    const uncapped = !!cap.uncapped;
    let level, maxLevel, capped, progressPct;
    if (uncapped) {
      level = 1 + Math.floor(diffRounds / 8);
      maxLevel = Infinity;
      capped = false;
      progressPct = Math.round((1 - 1 / (1 + diffRounds / 28)) * 100);
    } else {
      const step = Math.max(4, Math.floor(cap.capRounds / cap.maxLevel));
      level = Math.min(cap.maxLevel, 1 + Math.floor(diffRounds / step));
      maxLevel = cap.maxLevel;
      capped = diffRounds >= cap.capRounds;
      progressPct = Math.min(100, Math.round((diffRounds / cap.capRounds) * 100));
    }
    const nextDiff = cap.nextDiff;
    const cs = this.combat.combatStyles || { adadPeek: 1, crouchCommit: 1, jigglePeek: 1, wideSwing: 1 };
    let topCombatStyle = 'adadPeek', bestW = -Infinity;
    for (const k of COMBAT_STYLES) {
      const v = Number(cs[k]) || 1;
      if (v > bestW) { bestW = v; topCombatStyle = k; }
    }
    return {
      enabled: this.enabled,
      difficulty: dk,
      diffLabel: cap.label,
      totalRounds,
      mapRounds: m.rounds,
      diffRounds,
      mapDiffRounds,
      selfPlayDuels: this.combat.selfPlayDuels || 0,
      mapSelfPlayDuels: m.selfPlayDuels || 0,
      topCombatStyle,
      topCombatStyleLabel: COMBAT_STYLE_LABELS[topCombatStyle] || '左右急停 Peek',
      combatStyles: { ...cs },
      tacticalIQ: this.getTacticalIQ(mapId, dk),
      capRounds: cap.capRounds,
      level,
      maxLevel,
      uncapped,
      capped,
      progressPct,
      nextDiff,
      nextDiffLabel: nextDiff ? DIFF_CAPS[nextDiff].label : null,
      recentWinRate,
      hotspotCount: cap.allowDangerLook ? Math.min(m.hotspots.length, cap.maxHotspots) : 0,
      guardTriggers: m.guardTriggers,
      exploreBoostRounds: m.exploreBoostRounds,
    };
  }
}
