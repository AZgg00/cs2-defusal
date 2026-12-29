// ======================================================================
//  爆破行动 DEFUSAL — 仅限本机的 AI 进化监控后台 (127.0.0.1:5179)
//  · 纯 Node 零外部依赖，绝不监听公网网卡，也不打包进 GitHub Pages / DMG
//  · 自动读写 macOS 原生应用同步文件：
//      ~/Library/Application Support/com.defusal.tactical/bot-brain.json
//  · 支持实时刷新、5 级难度上限监控、4 大 CS2 对枪技巧权重、
//    T 战术 / CT 阵型权重、玩家画像、2D 热点图、胜率趋势、离线模拟互练与重置
// ======================================================================
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BotLearner,
  DIFFICULTY_ORDER,
  DIFF_CAPS,
  COMBAT_STYLES,
  COMBAT_STYLE_LABELS,
  TACTICAL_IQ_KEYS,
  TACTICAL_IQ_LABELS,
} from '../src/bot_learner.js';
import { GameMap } from '../src/map.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.AI_DASHBOARD_PORT || 5179);
const BRAIN_PATH = process.env.BOT_BRAIN_PATH
  ? path.resolve(process.env.BOT_BRAIN_PATH)
  : path.join(os.homedir(), 'Library', 'Application Support', 'com.defusal.tactical', 'bot-brain.json');

const MAP_LIST = ['sandline', 'mirage', 'nuke', 'ancient', 'inferno', 'redline'];
const MAP_META = {
  sandline: { label: '沙城 Sandline', short: '沙城', worldSize: 72 * 64 },
  mirage:   { label: '荒漠迷城 Mirage', short: '迷城', worldSize: 72 * 64 },
  nuke:     { label: '核子危机 Nuke', short: '核子', worldSize: 72 * 64 },
  ancient:  { label: '远古遗迹 Ancient', short: '遗迹', worldSize: 72 * 64 },
  inferno:  { label: '炼狱小镇 Inferno', short: '小镇', worldSize: 72 * 64 },
  redline:  { label: '红线 Redline', short: '红线', worldSize: 40 * 64 },
};
const T_TACTIC_LABELS = {
  '0': 'A大爆发',
  '1': 'A小夹击',
  '2': '3+2 同步夹A',
  '3': 'Rush B',
  '4': 'B2→B1 夹B',
  '5': '中路默认控图',
};
const CT_FORM_LABELS = {
  c212: '2-1-2 标准防守',
  c3a: '3A 重防',
  c3b: '3B 重防',
  cmid: '双中路前压',
};

const memStorage = (() => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
})();

const _mapCache = new Map();
const _walkCache = new Map();

function getSimMap(mapId) {
  const mid = MAP_LIST.includes(mapId) ? mapId : 'sandline';
  if (!_mapCache.has(mid)) _mapCache.set(mid, new GameMap(mid));
  return _mapCache.get(mid);
}

function getWalkablePoints(mapId) {
  const mid = MAP_LIST.includes(mapId) ? mapId : 'sandline';
  if (_walkCache.has(mid)) return _walkCache.get(mid);
  const map = getSimMap(mid);
  const pts = [];
  if (map.isValveMap && map.valveNav) {
    const nav = map.valveNav;
    const flags = nav.cs2n.areaFlags;
    for (let a = 0; a < nav.nAreas; a++) {
      if (nav.reachable && !nav.reachable[a]) continue;
      if (flags[a] & (32 | 64)) continue; // skip CT/T spawn zones
      pts.push({ x: nav.cx[a], y: nav.cy[a], z: nav.cz[a] });
    }
    _walkCache.set(mid, pts);
    return pts;
  }
  for (let z = 0; z < map.H; z++) {
    for (let x = 0; x < map.W; x++) {
      const wx = (x + 0.5) * 64;
      const wz = (z + 0.5) * 64;
      if (map.walkable(x, z, 0)) {
        const gy = map.groundAt(wx, wz);
        const inSp = typeof map.isSpawnCell === 'function'
          ? map.isSpawnCell(x, z, gy)
          : (mid === 'sandline' ? (z >= 54 || z <= 5)
            : mid === 'mirage' ? ((x >= 57 && z >= 25 && z <= 42) || (x <= 21 && z >= 44 && z <= 56))
            : mid === 'redline' ? (z < 9 || z > 30 || x < 6 || x > 33) : false);
        if (!inSp) pts.push({ x: wx, y: gy, z: wz });
      }
      const bi = map.idx(x, z);
      if (map.bridge?.[bi] && map.walkable(x, z, 1)) {
        const uy = map.upperGroundAt ? map.upperGroundAt(wx, wz) : (map.bridgeTop ? map.bridgeTop(bi) : (map.bridgeH ?? 64));
        const inSpU = typeof map.isSpawnCell === 'function' ? map.isSpawnCell(x, z, uy) : false;
        if (!inSpU) pts.push({ x: wx, y: uy, z: wz });
      }
    }
  }
  _walkCache.set(mid, pts);
  return pts;
}

function sanitizeHotspotElevations(learner) {
  let repaired = 0;
  for (const mapId of MAP_LIST) {
    const m = learner.maps[mapId];
    if (!m || !Array.isArray(m.hotspots) || !m.hotspots.length) continue;
    const map = getSimMap(mapId);
    for (const h of m.hotspots) {
      if (!Number.isFinite(h.x) || !Number.isFinite(h.z)) continue;
      if (map.isValveMap) {
        const gy = map.groundAt(h.x, h.z, Number.isFinite(h.y) ? h.y : null);
        if (!Number.isFinite(h.y) || Math.abs(h.y - gy) > 40) {
          h.y = gy;
          repaired++;
        }
        continue;
      }
      const [cx, cz] = map.cellOf(h.x, h.z);
      if (!map.inside(cx, cz)) continue;
      const idx = map.idx(cx, cz);
      const onBridge = map.bridge?.[idx] && (map.isUpperBridgeY ? map.isUpperBridgeY(idx, Number(h.y)) : Number(h.y) > 20);
      const gy = onBridge ? (map.upperGroundAt ? map.upperGroundAt(h.x, h.z) : map.bridgeTop(idx)) : map.groundAt(h.x, h.z);
      if (!Number.isFinite(h.y) || Math.abs(h.y - gy) > 28) {
        h.y = gy;
        repaired++;
      }
    }
  }
  return repaired;
}

function loadLearnerFromDisk() {
  memStorage.removeItem('defusal-bot-brain-v1');
  const learner = new BotLearner({ storage: memStorage });
  let exists = false;
  let mtimeMs = 0;
  try {
    if (fs.existsSync(BRAIN_PATH)) {
      const st = fs.statSync(BRAIN_PATH);
      exists = true;
      mtimeMs = st.mtimeMs;
      const raw = fs.readFileSync(BRAIN_PATH, 'utf8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw);
        learner.importState(parsed);
        const repaired = sanitizeHotspotElevations(learner);
        if (repaired > 0) {
          saveLearnerToDisk(learner);
          console.log(`[DEFUSAL AI 后台] 已自动修复 ${repaired} 处历史热点高程 (消除瞄地数据)`);
        }
      }
    }
  } catch { }
  return { learner, exists, mtimeMs };
}

function saveLearnerToDisk(learner) {
  learner.updatedAt = Date.now();
  const payload = JSON.stringify(learner.exportState());
  const dir = path.dirname(BRAIN_PATH);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${BRAIN_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, payload, 'utf8');
  fs.renameSync(tmp, BRAIN_PATH);
}

function buildPayload() {
  const { learner, exists, mtimeMs } = loadLearnerFromDisk();
  const summary = {};
  for (const mapId of MAP_LIST) {
    const diffs = {};
    for (const d of DIFFICULTY_ORDER) {
      diffs[d] = learner.getStats(mapId, d);
    }
    const m = learner.maps[mapId] || null;
    summary[mapId] = {
      label: MAP_META[mapId].label,
      worldSize: getSimMap(mapId).worldSize || MAP_META[mapId].worldSize,
      rounds: m?.rounds || 0,
      botWins: m?.botWins || 0,
      selfPlayDuels: m?.selfPlayDuels || 0,
      guardTriggers: m?.guardTriggers || 0,
      tTactics: m?.tTactics || { '0': 1, '1': 1, '2': 1, '3': 1, '4': 1, '5': 1 },
      ctFormations: m?.ctFormations || { c212: 1, c3a: 1, c3b: 1, cmid: 1 },
      combatStyles: { ...(learner.combat?.combatStyles || { adadPeek: 1, crouchCommit: 1, jigglePeek: 1, wideSwing: 1 }) },
      spots: m?.spots || {},
      humanLanes: m?.humanLanes || { A: 1, B: 1, mid: 1 },
      humanDefense: m?.humanDefense || { A_long: 1, A_short: 1, B_rush: 1, Mid_to_B: 1 },
      hotspots: m?.hotspots || [],
      profile: m?.profile || { crouchRate: 0.2, peekSpeed: 0.4, fastRushRate: 0.3, samples: 0 },
      recentResults: m?.recentResults || [],
      diffs,
    };
  }
  const totalRounds = Math.max(learner.combat?.rounds || 0, MAP_LIST.reduce((s, id) => s + (summary[id].rounds || 0), 0));
  const totalDuels = learner.combat?.selfPlayDuels || 0;
  const totalGuards = MAP_LIST.reduce((s, id) => s + (summary[id].guardTriggers || 0), 0);
  const combat = {
    rounds: totalRounds,
    selfPlayDuels: totalDuels,
    combatStyles: { ...(learner.combat?.combatStyles || { adadPeek: 1, crouchCommit: 1, jigglePeek: 1, wideSwing: 1 }) },
    iqRaw: { ...(learner.combat?.iq || {}) },
    tacticalIQ: Object.fromEntries(DIFFICULTY_ORDER.map(d => [d, learner.getTacticalIQ('sandline', d)])),
    profile: { ...(learner.combat?.profile || { crouchRate: 0.2, peekSpeed: 0.4, samples: 0 }) },
    diffs: Object.fromEntries(DIFFICULTY_ORDER.map(d => [d, learner.getStats('sandline', d)])),
  };
  return {
    brainPath: BRAIN_PATH,
    exists,
    mtimeMs,
    updatedAt: learner.updatedAt || mtimeMs || 0,
    totalRounds,
    totalDuels,
    totalGuards,
    combat,
    meta: {
      difficulties: DIFFICULTY_ORDER.map(d => ({
        key: d,
        label: DIFF_CAPS[d].label,
        maxLevel: DIFF_CAPS[d].uncapped ? null : DIFF_CAPS[d].maxLevel,
        capRounds: DIFF_CAPS[d].uncapped ? null : DIFF_CAPS[d].capRounds,
        uncapped: !!DIFF_CAPS[d].uncapped,
      })),
      combatStyles: COMBAT_STYLES.map(k => ({ key: k, label: COMBAT_STYLE_LABELS[k] })),
      tacticalIQ: TACTICAL_IQ_KEYS.map(k => ({ key: k, label: TACTICAL_IQ_LABELS[k] })),
      tTacticLabels: T_TACTIC_LABELS,
      ctFormLabels: CT_FORM_LABELS,
    },
    summary,
    maps: learner.maps,
    history: learner.history.slice(-120),
  };
}

function isAllowedOrigin(origin) {
  if (!origin || origin === 'null') return true;
  try {
    const u = new URL(origin);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  } catch {
    return false;
  }
}

function setLocalCors(req, res) {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function readJsonBody(req, maxBytes = 2_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

function runOfflineSimulation(mapId, difficulty, rounds) {
  const { learner } = loadLearnerFromDisk();
  const mid = MAP_LIST.includes(mapId) ? mapId : 'sandline';
  const dk = DIFFICULTY_ORDER.includes(difficulty) ? difficulty : 'expert';
  const n = Math.max(1, Math.min(50, Math.floor(Number(rounds) || 20)));
  const map = getSimMap(mid);
  const walkPts = getWalkablePoints(mid);
  const ctFormKeys = Object.keys(CT_FORM_LABELS);
  const tTacKeys = Object.keys(T_TACTIC_LABELS);
  const spotsA = mid === 'redline'
    ? ['aim_CT_19_11', 'aim_CT_12_12', 'aim_CT_27_12']
    : ['holdA_0', 'holdA_1', 'holdB_0', 'holdMid_0'];
  const spotsT = mid === 'redline'
    ? ['aim_T_19_27', 'aim_T_12_26', 'aim_T_27_26']
    : ['T_0_A_long', 'T_1_A_short', 'T_3_B_rush', 'T_4_Mid_to_B'];

  const sampleWalkable = () => {
    const pt = walkPts[Math.floor(Math.random() * walkPts.length)];
    return pt ? { x: pt.x, y: pt.y, z: pt.z } : { x: 2048, y: map.groundAt(2048, 2048), z: 2048 };
  };

  for (let i = 0; i < n; i++) {
    const iq = learner.getTacticalIQ(mid, dk);
    const tStyle = learner.pickCombatStyle(mid, { id: 'ak47' }, 650, dk);
    const ctStyle = learner.pickCombatStyle(mid, { id: 'm4a4' }, 650, dk);
    const tTac = tTacKeys[Math.floor(Math.random() * tTacKeys.length)];
    const ctForm = ctFormKeys[Math.floor(Math.random() * ctFormKeys.length)];
    const tBot = {
      id: 101, isBot: true, team: 'T',
      pos: sampleWalkable(),
      brain: { spotKey: spotsT[Math.floor(Math.random() * spotsT.length)], combatStyle: tStyle, duelMode: 'hold', walkMode: false, coverUntil: 0, lastKillAt: 0, postFlashSwingUntil: 0 },
    };
    const ctBot = {
      id: 202, isBot: true, team: 'CT',
      pos: sampleWalkable(),
      brain: { spotKey: spotsA[Math.floor(Math.random() * spotsA.length)], combatStyle: ctStyle, duelMode: 'hold', walkMode: false, coverUntil: 0, lastKillAt: 0, postFlashSwingUntil: 0 },
    };
    const duels = mid === 'redline' ? 1 : (2 + Math.floor(Math.random() * 3));
    let tKills = 0, ctKills = 0;
    for (let d = 0; d < duels; d++) {
      const stW = learner.combat?.combatStyles || {};
      const wt = Number(stW[tStyle]) || 1;
      const wc = Number(stW[ctStyle]) || 1;
      const pT = wt / (wt + wc);
      const tWonDuel = Math.random() < pT;
      const attacker = tWonDuel ? tBot : ctBot;
      const victim = tWonDuel ? ctBot : tBot;
      attacker.pos = sampleWalkable();
      const hs = Math.random() < (0.28 + iq.crosshairIQ * 0.45);
      const isUtil = mid !== 'redline' && Math.random() < (0.08 + iq.utilityIQ * 0.16);
      const weaponId = isUtil ? (Math.random() < 0.6 ? 'hegrenade' : 'molotov') : (tWonDuel ? 'ak47' : 'm4a4');
      attacker.brain.walkMode = Math.random() < iq.stealthIQ * 0.35;
      attacker.brain.coverUntil = Math.random() < iq.coverIQ * 0.5 ? 1 : 0;
      attacker.brain.duelMode = Math.random() < iq.tradeIQ * 0.45 ? 'trade' : 'hold';
      attacker.brain.postFlashSwingUntil = (mid !== 'redline' && Math.random() < iq.utilityIQ * 0.35) ? 1 : 0;
      if (isUtil) victim.flashedBy = { p: attacker, t: 0 };
      else delete victim.flashedBy;
      learner.recordKill({ mapId: mid, attacker, victim, roundElapsed: 12 + Math.random() * 35, map, weaponId, headshot: hs });
      if (tWonDuel) tKills++; else ctKills++;
    }
    const winner = tKills >= ctKills ? 'T' : 'CT';
    learner.recordRoundEnd({
      mapId: mid,
      winner,
      reason: 'elim',
      players: [tBot, ctBot],
      tTacticId: mid === 'redline' ? null : tTac,
      ctFormation: mid === 'redline' ? null : ctForm,
      difficulty: dk,
    });
  }
  saveLearnerToDisk(learner);
  return buildPayload();
}

const DASHBOARD_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>爆破行动 · 本机 AI 进化后台</title>
<style>
  :root {
    --bg: #0b0e14; --card: #131822; --card2: #19202d; --border: rgba(255,255,255,0.09);
    --text: #e8edf5; --muted: #8b95a7; --gold: #f0b84a; --ct: #5aa9ff; --t: #f2c14e;
    --ok: #7de275; --warn: #ffd24a; --hot: #ff6b6b;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "PingFang SC", "Helvetica Neue", sans-serif; background: radial-gradient(circle at top right, #182235 0%, var(--bg) 48%); color: var(--text); min-height: 100vh; }
  .wrap { max-width: 1240px; margin: 0 auto; padding: 20px 22px 44px; }
  header { display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap; border-bottom: 1px solid var(--border); padding-bottom: 14px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 22px; letter-spacing: 0.5px; display: flex; align-items: center; gap: 10px; }
  .badge { font-size: 11px; padding: 3px 8px; border-radius: 99px; background: rgba(125,226,117,0.14); color: var(--ok); border: 1px solid rgba(125,226,117,0.35); font-weight: 700; }
  .sub { font-size: 12px; color: var(--muted); margin-top: 4px; font-variant-numeric: tabular-nums; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button, select { background: var(--card2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 7px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  button:hover { border-color: rgba(240,184,74,0.65); }
  button.primary { background: var(--gold); color: #1a1205; border-color: var(--gold); }
  button.danger { color: #ff8e8e; border-color: rgba(255,107,107,0.35); }
  button.danger:hover { background: rgba(255,107,107,0.12); }
  .tabs { display: flex; gap: 8px; margin-bottom: 14px; }
  .tab { padding: 8px 16px; border-radius: 7px; font-size: 13px; }
  .tab.on { background: rgba(240,184,74,0.18); border-color: var(--gold); color: #ffe199; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 16px; }
  .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
  .kpi .lbl { font-size: 12px; color: var(--muted); }
  .kpi .val { font-size: 26px; font-weight: 800; margin-top: 6px; font-variant-numeric: tabular-nums; }
  .kpi .hint { font-size: 11px; color: var(--muted); margin-top: 3px; }
  .grid2 { display: grid; grid-template-columns: 1.15fr 1fr; gap: 14px; margin-bottom: 14px; }
  .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 14px; }
  @media (max-width: 960px) { .grid2, .grid3 { grid-template-columns: 1fr; } }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
  .card h2 { margin: 0 0 12px; font-size: 14px; color: #f5f7fb; display: flex; justify-content: space-between; align-items: center; }
  .card h2 small { color: var(--muted); font-weight: 500; font-size: 11px; }
  .diff-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 10px; margin-bottom: 14px; }
  .dcard { background: var(--card2); border: 1px solid var(--border); border-radius: 8px; padding: 11px 12px; }
  .dcard.uncap { border-color: rgba(255,140,90,0.45); background: linear-gradient(135deg, rgba(255,120,70,0.12), var(--card2)); }
  .dcard .top { display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; }
  .dcard .meta { font-size: 11px; color: var(--muted); margin: 5px 0 7px; font-variant-numeric: tabular-nums; }
  .bar { height: 7px; background: rgba(255,255,255,0.08); border-radius: 99px; overflow: hidden; }
  .bar > b { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--ct), var(--ok)); }
  .bar.gold > b { background: linear-gradient(90deg, #d89b2d, #ffe07c); }
  .bar.hot > b { background: linear-gradient(90deg, #ff7b54, #ffb347); }
  .wrow { margin-bottom: 9px; }
  .wrow:last-child { margin-bottom: 0; }
  .wrow .wh { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; font-variant-numeric: tabular-nums; }
  canvas#heatmap { width: 100%; height: 290px; display: block; background: #0d1118; border-radius: 8px; border: 1px solid var(--border); }
  svg#trend { width: 100%; height: 180px; display: block; background: #0d1118; border-radius: 8px; border: 1px solid var(--border); }
  table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 600; font-size: 11px; }
  .tag { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; }
  .tag.ct { background: rgba(90,169,255,0.18); color: var(--ct); }
  .tag.t { background: rgba(242,193,78,0.18); color: var(--t); }
  .tag.sp { background: rgba(167,139,250,0.18); color: #c4b5fd; }
  .tag.win { background: rgba(125,226,117,0.16); color: var(--ok); }
  .tag.lose { background: rgba(255,107,107,0.16); color: var(--hot); }
  .section-hd { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin: 18px 0 10px; padding-top: 6px; }
  .section-hd h3 { margin: 0; font-size: 14px; font-weight: 700; color: #f5f7fb; display: flex; align-items: center; gap: 8px; }
  .pill { font-size: 10px; padding: 2px 7px; border-radius: 99px; background: rgba(90,169,255,0.16); color: var(--ct); border: 1px solid rgba(90,169,255,0.35); font-weight: 700; }
  .pill.gold { background: rgba(240,184,74,0.14); color: var(--gold); border-color: rgba(240,184,74,0.35); }
  .toast { font-size: 12px; color: var(--ok); min-height: 16px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>🤖 爆破行动 · AI 自适应进化后台 <span class="badge">仅本机 127.0.0.1</span></h1>
      <div class="sub" id="meta-line">正在连接本机大脑文件…</div>
    </div>
    <div class="actions">
      <select id="sim-diff">
        <option value="easy">模拟难度: 简单</option>
        <option value="normal">模拟难度: 普通</option>
        <option value="hard">模拟难度: 困难</option>
        <option value="master">模拟难度: 大师</option>
        <option value="expert" selected>模拟难度: 专家(无上限)</option>
      </select>
      <button class="primary" id="btn-sim">⚡ 离线模拟互练 +20 回合</button>
      <button id="btn-refresh">🔄 刷新</button>
      <button class="danger" id="btn-reset-map">🗑 重置当前图</button>
      <button class="danger" id="btn-reset-all">⚠️ 重置全部</button>
    </div>
  </header>

  <div class="section-hd">
    <h3>🧠 全图互通 · 枪法与身法大脑 <span class="pill">全 6 图互通共享</span></h3>
    <div class="toast" id="toast"></div>
  </div>
  <div class="kpis" id="kpis"></div>
  <div class="diff-grid" id="diff-grid"></div>
  <div class="grid2">
    <div class="card"><h2>CS2 对枪技巧权重 <small>全图互通 · 越高越常用</small></h2><div id="styles-box"></div></div>
    <div class="card">
      <h2>真人战术操作进化 (5 大行为 IQ) <small id="iq-diff-lbl">当前难度: 专家</small></h2>
      <div id="iq-box"></div>
    </div>
  </div>
  <div class="card" style="margin-bottom:14px">
    <h2>全局玩家对枪习惯画像 <small>红线与沙城共同校准</small></h2>
    <div style="font-size:13px;line-height:1.85;color:var(--text)" id="global-profile-box"></div>
  </div>

  <div class="section-hd" style="border-top:1px solid var(--border);padding-top:16px">
    <h3>🗺 分图空间与战术记忆 <span class="pill gold">坐标与爆破战术独立</span></h3>
    <div class="tabs" style="margin-bottom:0;flex-wrap:wrap">
      <button class="tab on" data-map="sandline">🏜 沙城 (Sandline)</button>
      <button class="tab" data-map="mirage">🕌 荒漠迷城 (Mirage)</button>
      <button class="tab" data-map="nuke">☢️ 核子危机 (Nuke)</button>
      <button class="tab" data-map="ancient">🏛 远古遗迹 (Ancient)</button>
      <button class="tab" data-map="inferno">🔥 炼狱小镇 (Inferno)</button>
      <button class="tab" data-map="redline">🔴 红线 (Redline 1v1)</button>
    </div>
  </div>

  <div class="grid2">
    <div class="card">
      <h2>2D 交火高危热点图 <small id="hm-info"></small></h2>
      <canvas id="heatmap" width="600" height="300"></canvas>
    </div>
    <div class="card">
      <h2>近期胜率趋势曲线 <small>最近 40 局进化记录</small></h2>
      <svg id="trend" viewBox="0 0 600 180"></svg>
      <div style="margin-top:12px;font-size:12px;color:var(--muted)" id="profile-line"></div>
    </div>
  </div>

  <div id="map-tactics-sandline" class="grid2" style="margin-bottom:14px">
    <div class="card"><h2>T 阵营战术偏好 <small>爆破地图独立记忆</small></h2><div id="tactics-box"></div></div>
    <div class="card"><h2>CT 阵型偏好 <small>爆破地图独立记忆</small></h2><div id="forms-box"></div></div>
  </div>
  <div id="map-tactics-redline" class="card" style="display:none;margin-bottom:14px">
    <h2>红线 1v1 优质架点权重 <small>无爆破战术 · 枪法与身法进度已与沙城完全互通</small></h2>
    <div id="spots-box"></div>
  </div>

  <div class="card">
    <h2>最近进化回合日志 <small id="log-count"></small></h2>
    <div style="overflow-x:auto">
      <table>
        <thead><tr><th>时间</th><th>地图</th><th>难度</th><th>类型</th><th>胜方</th><th>人机表现</th><th>主力技巧</th><th>当时等级</th><th>胜率</th></tr></thead>
        <tbody id="log-body"></tbody>
      </table>
    </div>
  </div>
</div>
<script>
let curMap = 'sandline';
let lastData = null;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  clearTimeout(window.__tTimer);
  window.__tTimer = setTimeout(() => { el.textContent = ''; }, 2600);
}
function fmtTime(ts) {
  if (!ts) return '尚未同步';
  return new Date(ts).toLocaleString('zh-CN', { hour12: false });
}
function renderBars(el, items, cls = '') {
  const maxW = Math.max(1.2, ...items.map(x => Number(x.val) || 0));
  el.innerHTML = items.map(it => {
    const pct = Math.max(4, Math.min(100, Math.round(((Number(it.val) || 0) / maxW) * 100)));
    return '<div class="wrow"><div class="wh"><span>' + it.label + '</span><b>' + (Number(it.val) || 0).toFixed(2) + '×</b></div><div class="bar ' + cls + '"><b style="width:' + pct + '%"></b></div></div>';
  }).join('');
}
function drawHeatmap(ms) {
  const cv = document.getElementById('heatmap');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#0d1118'; ctx.fillRect(0, 0, W, H);
  // Subtle grid
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
  for (let i = 1; i < 12; i++) { ctx.beginPath(); ctx.moveTo(W * i / 12, 0); ctx.lineTo(W * i / 12, H); ctx.stroke(); }
  for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(0, H * i / 6); ctx.lineTo(W, H * i / 6); ctx.stroke(); }
  const spots = ms.hotspots || [];
  document.getElementById('hm-info').textContent = spots.length + ' 处热点 · 蓝=CT / 金=T';
  if (!spots.length) {
    ctx.fillStyle = '#687387'; ctx.font = '13px -apple-system,sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('暂无交火热点记录（进行对局或点击上方模拟互练即可生成）', W / 2, H / 2);
    return;
  }
  const world = ms.worldSize || 4608;
  const maxH = Math.max(1, ...spots.map(s => s.heat || 0));
  for (const s of spots) {
    const x = Math.max(14, Math.min(W - 14, (s.x / world) * W));
    const y = Math.max(14, Math.min(H - 14, (s.z / world) * H));
    const r = 8 + (s.heat / maxH) * 26;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    if (s.team === 'CT') {
      g.addColorStop(0, 'rgba(90,169,255,0.85)');
      g.addColorStop(1, 'rgba(90,169,255,0)');
    } else {
      g.addColorStop(0, 'rgba(242,193,78,0.85)');
      g.addColorStop(1, 'rgba(242,193,78,0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
}
function drawTrend(hist) {
  const svg = document.getElementById('trend');
  const rows = (hist || []).filter(h => h.mapId === curMap).slice(-40);
  if (rows.length < 2) {
    svg.innerHTML = '<text x="300" y="96" text-anchor="middle" fill="#687387" font-size="13">当前地图进化样本不足 2 局</text>';
    return;
  }
  const padX = 28, padY = 18, innerW = 600 - padX * 2, innerH = 180 - padY * 2;
  const pts = rows.map((r, i) => {
    const x = padX + (i / (rows.length - 1)) * innerW;
    const y = padY + (1 - Math.max(0, Math.min(100, r.winRate)) / 100) * innerH;
    return [x.toFixed(1), y.toFixed(1)];
  });
  const line = pts.map(p => p.join(',')).join(' ');
  const area = padX + ',' + (180 - padY) + ' ' + line + ' ' + (600 - padX) + ',' + (180 - padY);
  const midY = (padY + innerH * 0.5).toFixed(1);
  svg.innerHTML =
    '<line x1="' + padX + '" y1="' + midY + '" x2="' + (600 - padX) + '" y2="' + midY + '" stroke="rgba(255,255,255,0.12)" stroke-dasharray="4 4"/>' +
    '<text x="4" y="' + (Number(midY) + 4) + '" fill="#687387" font-size="10">50%</text>' +
    '<text x="4" y="' + (padY + 6) + '" fill="#687387" font-size="10">100%</text>' +
    '<text x="8" y="' + (180 - padY) + '" fill="#687387" font-size="10">0%</text>' +
    '<polygon points="' + area + '" fill="rgba(125,226,117,0.14)"/>' +
    '<polyline points="' + line + '" fill="none" stroke="#7de275" stroke-width="2.5" stroke-linejoin="round"/>';
}
function render(data) {
  lastData = data;
  const cb = data.combat || { rounds: data.totalRounds, selfPlayDuels: data.totalDuels, combatStyles: {}, profile: {}, diffs: data.summary[curMap].diffs };
  const ms = data.summary[curMap];
  const stDef = ms.diffs.expert || ms.diffs.normal;
  document.getElementById('meta-line').textContent =
    (data.exists ? '数据文件已连接 (v3 混合大脑)' : '等待首次对局同步') + ' · ' + data.brainPath + ' · 上次同步: ' + fmtTime(data.updatedAt);

  const mapShort = { sandline: '沙城', mirage: '迷城', nuke: '核子', ancient: '遗迹', inferno: '小镇', redline: '红线' };
  const mapRoundsTxt = Object.keys(mapShort).map(k => mapShort[k] + ' ' + (data.summary[k]?.rounds || 0)).join(' · ');
  document.getElementById('kpis').innerHTML = [
    ['总训练回合 (全图互通)', cb.rounds, mapRoundsTxt],
    ['全局互练对枪 (互通)', cb.selfPlayDuels, '当前图 ' + ms.selfPlayDuels + ' 次'],
    ['当前图近期胜率', stDef.recentWinRate + '%', '最近 12 局非互练样本'],
    ['防退化回滚次数', data.totalGuards, '当前图 ' + ms.guardTriggers + ' 次'],
  ].map(([l, v, h]) => '<div class="kpi"><div class="lbl">' + l + '</div><div class="val">' + v + '</div><div class="hint">' + h + '</div></div>').join('');

  document.getElementById('diff-grid').innerHTML = data.meta.difficulties.map(d => {
    const s = cb.diffs[d.key] || ms.diffs[d.key];
    const lvl = d.uncapped ? ('Lv.' + s.level + ' / ∞') : ('Lv.' + s.level + ' / ' + d.maxLevel);
    const rndTxt = d.uncapped ? ('全图互通 ' + s.diffRounds + ' 回合 · 无上限') : ('全图互通 ' + s.diffRounds + ' / ' + d.capRounds + ' 回合' + (s.capped ? ' · 已封顶' : ''));
    return '<div class="dcard ' + (d.uncapped ? 'uncap' : '') + '"><div class="top"><span>' + d.label + '</span><span>' + lvl + '</span></div>' +
      '<div class="meta">' + rndTxt + '</div>' +
      '<div class="bar ' + (d.uncapped ? 'hot' : s.capped ? 'gold' : '') + '"><b style="width:' + Math.max(4, s.progressPct) + '%"></b></div></div>';
  }).join('');

  renderBars(document.getElementById('styles-box'), data.meta.combatStyles.map(s => ({ label: s.label, val: cb.combatStyles[s.key] ?? 1 })), '');
  const selDiff = document.getElementById('sim-diff').value || 'expert';
  const selDiffObj = data.meta.difficulties.find(x => x.key === selDiff);
  document.getElementById('iq-diff-lbl').textContent = '当前难度: ' + (selDiffObj ? selDiffObj.label : selDiff) + ' (全图互通)';
  const iqVals = (cb.tacticalIQ && cb.tacticalIQ[selDiff]) || {};
  const iqMeta = data.meta.tacticalIQ || [];
  document.getElementById('iq-box').innerHTML = iqMeta.map(it => {
    const pct = Math.max(0, Math.min(100, Math.round((Number(iqVals[it.key]) || 0) * 100)));
    return '<div class="wrow"><div class="wh"><span>' + it.label + '</span><b>' + pct + '%</b></div><div class="bar hot"><b style="width:' + Math.max(4, pct) + '%"></b></div></div>';
  }).join('');
  const gpr = cb.profile || {};
  document.getElementById('global-profile-box').innerHTML =
    '<div>采集对枪样本：<b>' + (gpr.samples || 0) + '</b> 次（沙城与红线实时共用）</div>' +
    '<div>玩家蹲射率：<b>' + Math.round((gpr.crouchRate || 0) * 100) + '%</b>（驱动人机爆头线与预瞄高度微调）</div>' +
    '<div>玩家拉枪速度：<b>' + Math.round((gpr.peekSpeed || 0) * 100) + '%</b>（驱动人机急停与修正速度加成）</div>' +
    '<div style="color:var(--muted);font-size:12px;margin-top:6px">在红线 1v1 练出的枪法等级与对枪技巧权重会立即同步到沙城爆破；两张地图的热点坐标与爆破战术仍保持独立。</div>';

  const isRed = curMap === 'redline';
  document.getElementById('map-tactics-sandline').style.display = isRed ? 'none' : '';
  document.getElementById('map-tactics-redline').style.display = isRed ? '' : 'none';
  if (isRed) {
    const spotEntries = Object.entries(ms.spots || {}).sort((a, b) => (Number(b[1]) || 1) - (Number(a[1]) || 1)).slice(0, 8);
    if (spotEntries.length) {
      renderBars(document.getElementById('spots-box'), spotEntries.map(([k, v]) => ({ label: k, val: v })), 'gold');
    } else {
      document.getElementById('spots-box').innerHTML = '<div style="color:var(--muted);font-size:12px">暂无红线架点记录（打几局或模拟互练即可生成）</div>';
    }
  } else {
    renderBars(document.getElementById('tactics-box'), Object.entries(data.meta.tTacticLabels).map(([k, l]) => ({ label: l, val: ms.tTactics[k] ?? 1 })), 'gold');
    renderBars(document.getElementById('forms-box'), Object.entries(data.meta.ctFormLabels).map(([k, l]) => ({ label: l, val: ms.ctFormations[k] ?? 1 })), '');
  }

  const pr = ms.profile || {};
  document.getElementById('profile-line').innerHTML = isRed
    ? ('本图样本 <b>' + (pr.samples || 0) + '</b> 次 · 快攻交火率 <b>' + Math.round((pr.fastRushRate || 0) * 100) + '%</b> · 独立维护红线 2D 热点与架点权重')
    : ('本图样本 <b>' + (pr.samples || 0) + '</b> 次 · 快攻率 <b>' + Math.round((pr.fastRushRate || 0) * 100) + '%</b> · 偏向路线 A:<b>' + (ms.humanLanes.A || 1).toFixed(2) + '</b> / B:<b>' + (ms.humanLanes.B || 1).toFixed(2) + '</b> / 中:<b>' + (ms.humanLanes.mid || 1).toFixed(2) + '</b>');

  drawHeatmap(ms);
  drawTrend(data.history);

  const styleMap = Object.fromEntries(data.meta.combatStyles.map(s => [s.key, s.label]));
  const diffMap = Object.fromEntries(data.meta.difficulties.map(d => [d.key, d.label]));
  const rows = (data.history || []).slice().reverse().slice(0, 30);
  document.getElementById('log-count').textContent = '共 ' + (data.history || []).length + ' 条记录';
  document.getElementById('log-body').innerHTML = rows.length ? rows.map(r => {
    const typeTag = r.selfPlay ? '<span class="tag sp">互练</span>' : '<span class="tag win">真人局</span>';
    const winTag = r.winner === 'CT' ? '<span class="tag ct">' + (r.mapId === 'redline' ? '蓝方' : 'CT') + '</span>' : '<span class="tag t">' + (r.mapId === 'redline' ? '红方' : 'T') + '</span>';
    const botTag = r.selfPlay ? '互练' : (r.botWon ? '<span class="tag win">胜</span>' : '<span class="tag lose">负</span>');
    return '<tr><td>' + fmtTime(r.ts) + '</td><td>' + (mapShort[r.mapId] || r.mapId) + '</td><td>' + (diffMap[r.difficulty] || r.difficulty) + '</td><td>' + typeTag + '</td><td>' + winTag + '</td><td>' + botTag + '</td><td>' + (styleMap[r.topStyle] || r.topStyle) + '</td><td>Lv.' + r.level + '</td><td>' + r.winRate + '%</td></tr>';
  }).join('') : '<tr><td colspan="9" style="color:#687387;text-align:center;padding:18px">暂无进化记录，进入游戏打一局或点右上角「离线模拟互练」即可实时显示</td></tr>';
}
async function refresh() {
  const res = await fetch('/api/brain', { cache: 'no-store' });
  const data = await res.json();
  render(data);
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
  curMap = b.dataset.map;
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === b));
  if (lastData) render(lastData);
});
document.getElementById('sim-diff').onchange = () => { if (lastData) render(lastData); };
document.getElementById('btn-refresh').onclick = () => refresh().then(() => toast('已刷新最新数据'));
document.getElementById('btn-sim').onclick = async () => {
  const difficulty = document.getElementById('sim-diff').value;
  const res = await fetch('/api/simulate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapId: curMap, difficulty, rounds: 20 }),
  });
  render(await res.json());
  toast('✅ 已完成 20 回合离线人机互练并写入大脑文件');
};
document.getElementById('btn-reset-map').onclick = async () => {
  if (!confirm('确认仅重置当前地图 [' + curMap + '] 的热点坐标与战术记忆？（全图互通的枪法等级与对枪技巧权重会保留）')) return;
  const res = await fetch('/api/reset', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapId: curMap }),
  });
  render(await res.json());
  toast('已重置当前图空间/战术记忆（已保留互通枪法进度）');
};
document.getElementById('btn-reset-all').onclick = async () => {
  if (!confirm('确认重置全部地图及全图互通枪法大脑的 AI 进化记忆？此操作不可撤销。')) return;
  const res = await fetch('/api/reset', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapId: '' }),
  });
  render(await res.json());
  toast('已重置全部地图记忆');
};
refresh();
setInterval(() => refresh().catch(() => {}), 2000);
</script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  setLocalCors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(DASHBOARD_HTML);
  }
  if (req.method === 'GET' && url.pathname === '/api/brain') {
    return sendJson(res, 200, buildPayload());
  }
  if (req.method === 'POST' && url.pathname === '/api/brain') {
    if (!isAllowedOrigin(req.headers.origin)) return sendJson(res, 403, { error: 'forbidden_origin' });
    try {
      const body = await readJsonBody(req);
      const { learner } = loadLearnerFromDisk();
      if (!learner.importState(body)) return sendJson(res, 400, { error: 'invalid_state' });
      saveLearnerToDisk(learner);
      return sendJson(res, 200, { ok: true, updatedAt: learner.updatedAt, totalRounds: buildPayload().totalRounds });
    } catch (err) {
      return sendJson(res, err?.message === 'payload_too_large' ? 413 : 400, { error: String(err?.message || err) });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/simulate') {
    if (!isAllowedOrigin(req.headers.origin)) return sendJson(res, 403, { error: 'forbidden_origin' });
    try {
      const body = await readJsonBody(req, 64_000);
      return sendJson(res, 200, runOfflineSimulation(body.mapId, body.difficulty, body.rounds));
    } catch (err) {
      return sendJson(res, 400, { error: String(err?.message || err) });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/reset') {
    if (!isAllowedOrigin(req.headers.origin)) return sendJson(res, 403, { error: 'forbidden_origin' });
    try {
      const body = await readJsonBody(req, 64_000);
      const { learner } = loadLearnerFromDisk();
      learner.reset(body.mapId || '');
      saveLearnerToDisk(learner);
      return sendJson(res, 200, buildPayload());
    } catch (err) {
      return sendJson(res, 400, { error: String(err?.message || err) });
    }
  }
  sendJson(res, 404, { error: 'not_found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[DEFUSAL AI 后台] 仅限本机访问: http://${HOST}:${PORT}`);
  console.log(`[DEFUSAL AI 后台] 数据文件: ${BRAIN_PATH}`);
});
