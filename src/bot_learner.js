// ======================================================================
//  安全防退化人机自适应学习引擎 (BotLearner)
//  · 按地图独立持久化至 localStorage ('defusal-bot-brain-v1')
//  · 四大防变傻铁律（全部代码强约束）：
//      1. 能力硬底线：反应/散布/爆头加成严格单调不劣于基础难度
//      2. 先验正则化：每回合向中性先验 1.0 收缩 3%，所有权重硬钳位 [0.65, 1.75]
//      3. 探索率下限：保留 >= 22% 均匀探索（回滚期 35%），绝不锁死单一路线被针对
//      4. 回归保护：滚动胜率显著跌破历史最佳时自动向最佳快照 50/50 回滚并提升探索
// ======================================================================

const STORAGE_KEY = 'defusal-bot-brain-v1';

export const DEFAULT_BOUNDS = Object.freeze({
  weightMin: 0.65,
  weightMax: 1.75,
  reactionMulMin: 0.88,
  reactionMulMax: 1.0,
  errMulMin: 0.88,
  errMulMax: 1.0,
  headBonusMin: 0,
  headBonusMax: 0.08,
  aimHeightMin: 0.92,
  aimHeightMax: 1.0,
  maxHotspots: 16,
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

function createEmptyMapMem() {
  return {
    rounds: 0,
    botWins: 0,
    recentResults: [],
    bestWinRate: 0.5,
    bestSnapshot: null,
    guardTriggers: 0,
    exploreBoostRounds: 0,
    tTactics: { '0': 1, '1': 1, '2': 1, '3': 1 },
    ctFormations: { c212: 1, c3a: 1, c3b: 1, cmid: 1 },
    spots: {},
    humanLanes: { A: 1, B: 1, mid: 1 },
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
  base.recentResults = Array.isArray(raw.recentResults)
    ? raw.recentResults.slice(-DEFAULT_BOUNDS.recentWindow).map(v => (v ? 1 : 0))
    : [];
  const bw = Number(raw.bestWinRate);
  base.bestWinRate = Number.isFinite(bw) ? clamp(bw, 0.25, 0.95) : 0.5;
  base.guardTriggers = Math.max(0, Math.floor(Number(raw.guardTriggers) || 0));
  base.exploreBoostRounds = Math.max(0, Math.floor(Number(raw.exploreBoostRounds) || 0));
  base.tTactics = sanitizeWeights(raw.tTactics, base.tTactics);
  base.ctFormations = sanitizeWeights(raw.ctFormations, base.ctFormations);
  base.spots = sanitizeWeights(raw.spots);
  base.humanLanes = {
    A: Number.isFinite(+raw.humanLanes?.A) ? clamp(+raw.humanLanes.A, 0.5, 4.0) : 1,
    B: Number.isFinite(+raw.humanLanes?.B) ? clamp(+raw.humanLanes.B, 0.5, 4.0) : 1,
    mid: Number.isFinite(+raw.humanLanes?.mid) ? clamp(+raw.humanLanes.mid, 0.5, 4.0) : 1,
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
    this.maps = {};
    this._roundSpotOutcomes = new Map(); // spotKey -> { wins, losses }
    this._roundHumanLaneHit = { A: false, B: false, mid: false };
    this._load();
  }

  _load() {
    try {
      if (!this.storage) return;
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
      const maps = parsed.maps || {};
      for (const [mid, data] of Object.entries(maps)) {
        this.maps[mid] = sanitizeMapMem(data);
      }
    } catch { }
  }

  _save() {
    try {
      if (!this.storage) return;
      this.storage.setItem(STORAGE_KEY, JSON.stringify({
        v: 1,
        enabled: this.enabled,
        maps: this.maps,
      }));
    } catch { }
  }

  setEnabled(on) {
    this.enabled = !!on;
    this._save();
  }

  reset(mapId = '') {
    if (mapId) {
      delete this.maps[mapId];
    } else {
      this.maps = {};
    }
    this._roundSpotOutcomes.clear();
    this._roundHumanLaneHit = { A: false, B: false, mid: false };
    this._save();
  }

  _mem(mapId = 'sandline') {
    const key = mapId || 'sandline';
    if (!this.maps[key]) this.maps[key] = createEmptyMapMem();
    return this.maps[key];
  }

  _epsilon(m) {
    return m.exploreBoostRounds > 0 ? DEFAULT_BOUNDS.boostEpsilon : DEFAULT_BOUNDS.baseEpsilon;
  }

  _weightedIndex(weights, epsilon) {
    const n = weights.length;
    if (n <= 1) return 0;
    if (this.rng() < epsilon) return Math.floor(this.rng() * n);
    let total = 0;
    for (let i = 0; i < n; i++) total += Math.max(0.05, weights[i]);
    let r = this.rng() * total;
    for (let i = 0; i < n; i++) {
      r -= Math.max(0.05, weights[i]);
      if (r <= 0) return i;
    }
    return n - 1;
  }

  _classifyLane(mapId, x, z, map = null) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    if (mapId === 'redline') return 'mid';
    if (map && typeof map.areaName === 'function') {
      const area = map.areaName(x, z, 0);
      const site = map.siteOfArea?.(area);
      if (site === 'A' || site === 'B') return site;
      if (area === '中路' || area === '中门' || area === 'CT 中路' || area === '暗道' || area === 'A 小' || area === 'B1') {
        return area === 'A 小' ? 'A' : 'mid';
      }
    }
    const cx = Math.floor(x / 64);
    const cz = Math.floor(z / 64);
    if (cz >= 54 || cz <= 3) return null; // 忽略出生点
    if (cx >= 43) return 'A';
    if (cx <= 22) return 'B';
    return 'mid';
  }

  // ---------------- 决策采样接口 ----------------
  pickTTactic(mapId, tactics) {
    if (!Array.isArray(tactics) || !tactics.length) return { index: 0, tactic: null };
    if (!this.enabled) {
      const index = Math.floor(this.rng() * tactics.length);
      return { index, tactic: tactics[index] };
    }
    const m = this._mem(mapId);
    const weights = tactics.map((_, i) => clamp(Number(m.tTactics[String(i)]) || 1, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax));
    const index = this._weightedIndex(weights, this._epsilon(m));
    return { index, tactic: tactics[index] };
  }

  pickCTFormation(mapId, botCount) {
    const n = Math.max(0, botCount | 0);
    if (n <= 2) {
      // 少人局严格保证 A/B 双包点都有守卫，绝不空点
      const order = this.rng() < 0.5 ? ['A', 'B'] : ['B', 'A'];
      return { formation: 'c212', roleOrder: order };
    }
    if (!this.enabled) {
      const base = n === 3 ? ['A', 'B', 'mid'] : [...CT_FORMATIONS.c212];
      return { formation: 'c212', roleOrder: base };
    }
    const m = this._mem(mapId);
    const keys = ['c212', 'c3a', 'c3b', 'cmid'];
    const laneA = m.humanLanes.A || 1;
    const laneB = m.humanLanes.B || 1;
    const laneM = m.humanLanes.mid || 1;
    const weights = keys.map(k => {
      let w = clamp(Number(m.ctFormations[k]) || 1, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
      if (k === 'c3a') w *= clamp(1 + (laneA - laneB) * 0.28, 0.78, 1.45);
      else if (k === 'c3b') w *= clamp(1 + (laneB - laneA) * 0.28, 0.78, 1.45);
      else if (k === 'cmid') w *= clamp(1 + (laneM - 1) * 0.22, 0.85, 1.32);
      return clamp(w, DEFAULT_BOUNDS.weightMin, 2.2);
    });
    const idx = this._weightedIndex(weights, this._epsilon(m));
    const formation = keys[idx];
    const roleOrder = [...CT_FORMATIONS[formation]];
    // 3 人局也强保 A/B 各 1 人
    if (n === 3) {
      const extra = formation === 'c3a' ? 'A' : formation === 'c3b' ? 'B' : 'mid';
      return { formation, roleOrder: ['A', 'B', extra] };
    }
    return { formation, roleOrder };
  }

  pickWeightedSpot(mapId, groupKey, spots) {
    if (!Array.isArray(spots) || !spots.length) return [];
    const pool = spots.map((spot, idx) => ({ spot, key: `${groupKey}_${idx}`, idx }));
    if (!this.enabled) {
      // 无放回随机洗牌
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool;
    }
    const m = this._mem(mapId);
    const eps = this._epsilon(m);
    const out = [];
    const rem = [...pool];
    while (rem.length) {
      const weights = rem.map(item => clamp(Number(m.spots[item.key]) || 1, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax));
      const pick = this._weightedIndex(weights, eps);
      out.push(rem.splice(pick, 1)[0]);
    }
    return out;
  }

  // 严格不劣于基础难度的微调加成
  getCombatBonus(mapId, botPos, target, isPreAimed = false) {
    const neutral = { reactionMul: 1.0, errMul: 1.0, headBonus: 0, aimHeightScale: 1.0 };
    if (!this.enabled || !target || target.isBot) return neutral;
    const m = this._mem(mapId);
    const exp = clamp(m.rounds / 30, 0, 1); // 0..1 经验成熟度
    if (exp <= 0) return neutral;
    const p = m.profile;
    const reactionMul = clamp(1 - exp * (0.07 + (isPreAimed ? 0.04 : 0) + (p.fastRushRate > 0.55 ? 0.01 : 0)), DEFAULT_BOUNDS.reactionMulMin, DEFAULT_BOUNDS.reactionMulMax);
    const errMul = clamp(1 - exp * (0.08 + (p.peekSpeed > 0.55 ? 0.04 : 0)), DEFAULT_BOUNDS.errMulMin, DEFAULT_BOUNDS.errMulMax);
    const headBonus = clamp(exp * (0.04 + (p.crouchRate > 0.45 ? 0.04 : 0.02)), DEFAULT_BOUNDS.headBonusMin, DEFAULT_BOUNDS.headBonusMax);
    const aimHeightScale = clamp(1 - exp * Math.max(0, p.crouchRate - 0.25) * 0.12, DEFAULT_BOUNDS.aimHeightMin, DEFAULT_BOUNDS.aimHeightMax);
    return { reactionMul, errMul, headBonus, aimHeightScale };
  }

  getNearbyDangerLook(mapId, botPos, botTeam, forward) {
    if (!this.enabled || !botPos || !forward) return null;
    const m = this._mem(mapId);
    if (!m.hotspots.length) return null;
    let best = null, bestScore = 0;
    for (const h of m.hotspots) {
      if (h.team === botTeam || h.heat < 1.2) continue;
      const dx = h.x - botPos.x, dz = h.z - botPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 260 || dist > 1150) continue;
      const dot = (dx * forward.x + dz * forward.z) / dist;
      if (dot < 0.25) continue;
      const score = h.heat * (0.6 + dot * 0.4) / Math.max(1, dist / 600);
      if (score > bestScore) { bestScore = score; best = h; }
    }
    return best ? { x: best.x, y: best.y + 56, z: best.z } : null;
  }

  getEarlyUtilityUrgency(mapId) {
    if (!this.enabled) return 0;
    const m = this._mem(mapId);
    return m.profile.samples >= 3 ? clamp(m.profile.fastRushRate, 0, 1) : 0;
  }

  // ---------------- 在线事件采集与防退化更新 ----------------
  recordKill({ mapId = 'sandline', attacker, victim, roundElapsed = 30, map = null }) {
    if (!this.enabled || !attacker || !victim || attacker === victim || attacker.team === victim.team) return;
    const m = this._mem(mapId);

    // 人类击杀机器人：记录高危埋伏点 + 人类交火风格 + 降低机器人白给点权重
    if (!attacker.isBot && victim.isBot) {
      const cx = Math.floor(attacker.pos.x / 64);
      const cz = Math.floor(attacker.pos.z / 64);
      const inSpawn = mapId !== 'redline' && (cz >= 54 || cz <= 5);
      if (!inSpawn && Number.isFinite(attacker.pos.x) && Number.isFinite(attacker.pos.z)) {
        const gx = cx >> 1, gz = cz >> 1;
        let slot = m.hotspots.find(h => h.gx === gx && h.gz === gz && h.team === attacker.team);
        if (slot) {
          slot.heat = clamp(slot.heat + 1.0, 0, 10);
          slot.kills++;
          slot.x = slot.x * 0.65 + attacker.pos.x * 0.35;
          slot.y = slot.y * 0.65 + attacker.pos.y * 0.35;
          slot.z = slot.z * 0.65 + attacker.pos.z * 0.35;
        } else {
          m.hotspots.push({
            gx, gz,
            x: attacker.pos.x, y: attacker.pos.y || 0, z: attacker.pos.z,
            team: attacker.team,
            heat: 1.5,
            kills: 1,
          });
        }
        m.hotspots.sort((a, b) => b.heat - a.heat);
        if (m.hotspots.length > DEFAULT_BOUNDS.maxHotspots) m.hotspots.length = DEFAULT_BOUNDS.maxHotspots;
      }

      // 更新人类主攻方向热度
      const lane = this._classifyLane(mapId, victim.pos?.x, victim.pos?.z, map)
        || this._classifyLane(mapId, attacker.pos.x, attacker.pos.z, map);
      if (lane && attacker.team === 'T' && !this._roundHumanLaneHit[lane]) {
        this._roundHumanLaneHit[lane] = true;
        m.humanLanes[lane] = clamp((m.humanLanes[lane] || 1) + 0.16, 0.5, 4.0);
      }

      // 更新人类交火习惯档案
      const pr = m.profile;
      const alpha = pr.samples < 6 ? 0.32 : 0.12;
      const isCrouching = (attacker.duck || 0) > 0.45 ? 1 : 0;
      const spd = typeof attacker.speed2D === 'function' ? attacker.speed2D() : Math.hypot(attacker.vel?.x || 0, attacker.vel?.z || 0);
      const isFastPeek = clamp(spd / 240, 0, 1);
      const isFastRush = roundElapsed <= 24 ? 1 : 0;
      pr.crouchRate = clamp(pr.crouchRate * (1 - alpha) + isCrouching * alpha, 0, 1);
      pr.peekSpeed = clamp(pr.peekSpeed * (1 - alpha) + isFastPeek * alpha, 0, 1);
      pr.fastRushRate = clamp(pr.fastRushRate * (1 - alpha) + isFastRush * alpha, 0, 1);
      pr.samples++;

      const sk = victim.brain?.spotKey;
      if (sk) {
        const rec = this._roundSpotOutcomes.get(sk) || { wins: 0, losses: 0 };
        rec.losses++;
        this._roundSpotOutcomes.set(sk, rec);
      }
      return;
    }

    // 机器人击杀人类：小幅奖励该站位点
    if (attacker.isBot && !victim.isBot) {
      const sk = attacker.brain?.spotKey;
      if (sk) {
        const rec = this._roundSpotOutcomes.get(sk) || { wins: 0, losses: 0 };
        rec.wins++;
        this._roundSpotOutcomes.set(sk, rec);
      }
    }
  }

  recordPlant({ mapId = 'sandline', site, planter }) {
    if (!this.enabled || !planter || planter.isBot) return;
    if (site !== 'A' && site !== 'B') return;
    const m = this._mem(mapId);
    m.humanLanes[site] = clamp((m.humanLanes[site] || 1) + 0.24, 0.5, 4.0);
  }

  recordRoundEnd({ mapId = 'sandline', winner, players = [], tTacticId = null, ctFormation = null }) {
    if (!this.enabled || (winner !== 'CT' && winner !== 'T')) {
      this._roundSpotOutcomes.clear();
      this._roundHumanLaneHit = { A: false, B: false, mid: false };
      return;
    }
    const activeHumans = players.filter(p => !p.isBot && (p.team === 'CT' || p.team === 'T'));
    const activeBots = players.filter(p => p.isBot && (p.team === 'CT' || p.team === 'T'));
    if (!activeHumans.length || !activeBots.length) {
      this._roundSpotOutcomes.clear();
      this._roundHumanLaneHit = { A: false, B: false, mid: false };
      return;
    }

    // 确定“人机对抗人类”视角：若人类只在单边（最常见），判定该人类对立面为“人机方”
    const humanTeams = new Set(activeHumans.map(p => p.team));
    if (humanTeams.size !== 1) {
      this._roundSpotOutcomes.clear();
      this._roundHumanLaneHit = { A: false, B: false, mid: false };
      return;
    }
    const humanTeam = activeHumans[0].team;
    const botTeam = humanTeam === 'CT' ? 'T' : 'CT';
    const hasOpposingBots = activeBots.some(p => p.team === botTeam);
    if (!hasOpposingBots) {
      this._roundSpotOutcomes.clear();
      this._roundHumanLaneHit = { A: false, B: false, mid: false };
      return;
    }

    const m = this._mem(mapId);
    const botWon = winner === botTeam;

    // 1. 先验正则化与热点衰减
    for (const k of Object.keys(m.tTactics)) m.tTactics[k] = anchor(m.tTactics[k]);
    for (const k of Object.keys(m.ctFormations)) m.ctFormations[k] = anchor(m.ctFormations[k]);
    for (const k of Object.keys(m.spots)) m.spots[k] = anchor(m.spots[k]);
    m.humanLanes.A = clamp(1 + (m.humanLanes.A - 1) * 0.94, 0.5, 4.0);
    m.humanLanes.B = clamp(1 + (m.humanLanes.B - 1) * 0.94, 0.5, 4.0);
    m.humanLanes.mid = clamp(1 + (m.humanLanes.mid - 1) * 0.94, 0.5, 4.0);
    m.hotspots = m.hotspots
      .map(h => ({ ...h, heat: h.heat * DEFAULT_BOUNDS.hotspotDecay }))
      .filter(h => h.heat >= 0.4);

    // 2. 奖励门控小步长更新（仅在明确结果上做 ±0.08 调整，严禁大跳）
    const delta = botWon ? 0.08 : -0.07;
    if (botTeam === 'T' && tTacticId !== null && tTacticId !== undefined) {
      const k = String(tTacticId);
      m.tTactics[k] = clamp((m.tTactics[k] || 1) + delta, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
    }
    if (botTeam === 'CT' && ctFormation && (ctFormation in m.ctFormations)) {
      m.ctFormations[ctFormation] = clamp((m.ctFormations[ctFormation] || 1) + delta, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
    }
    for (const [sk, rec] of this._roundSpotOutcomes) {
      const cur = m.spots[sk] || 1;
      const step = (rec.wins - rec.losses) * 0.06;
      m.spots[sk] = clamp(cur + clamp(step, -0.09, 0.09), DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
    }
    this._roundSpotOutcomes.clear();
    this._roundHumanLaneHit = { A: false, B: false, mid: false };

    // 3. 更新胜率统计 & 滚动窗口回归保护
    m.rounds++;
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
        spots: { ...m.spots },
      };
    } else if (m.recentResults.length >= DEFAULT_BOUNDS.guardMinSamples) {
      const threshold = Math.max(DEFAULT_BOUNDS.guardFloorWinRate, m.bestWinRate - DEFAULT_BOUNDS.guardDropMargin);
      if (wr < threshold) {
        // 自动触发防退化保护：50/50 回拉至最佳历史策略快照（无快照则向中性 1.0 收缩）
        const snap = m.bestSnapshot;
        for (const k of Object.keys(m.tTactics)) {
          const ref = snap?.tTactics?.[k] ?? 1;
          m.tTactics[k] = clamp((m.tTactics[k] + ref) * 0.5, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
        }
        for (const k of Object.keys(m.ctFormations)) {
          const ref = snap?.ctFormations?.[k] ?? 1;
          m.ctFormations[k] = clamp((m.ctFormations[k] + ref) * 0.5, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
        }
        for (const k of Object.keys(m.spots)) {
          const ref = snap?.spots?.[k] ?? 1;
          m.spots[k] = clamp((m.spots[k] + ref) * 0.5, DEFAULT_BOUNDS.weightMin, DEFAULT_BOUNDS.weightMax);
        }
        m.guardTriggers++;
        m.exploreBoostRounds = 4;
        m.recentResults = m.recentResults.slice(Math.floor(m.recentResults.length / 2));
      }
    }

    this._save();
  }

  getStats(mapId = 'sandline') {
    const allMaps = Object.values(this.maps);
    const totalRounds = allMaps.reduce((s, m) => s + (m.rounds || 0), 0);
    const m = this._mem(mapId);
    const recentWinRate = m.recentResults.length
      ? Math.round((m.recentResults.reduce((s, v) => s + v, 0) / m.recentResults.length) * 100)
      : 50;
    const level = Math.min(10, 1 + Math.floor(totalRounds / 10));
    return {
      enabled: this.enabled,
      totalRounds,
      mapRounds: m.rounds,
      level,
      recentWinRate,
      hotspotCount: m.hotspots.length,
      guardTriggers: m.guardTriggers,
      exploreBoostRounds: m.exploreBoostRounds,
    };
  }
}
