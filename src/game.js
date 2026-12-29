// ======================================================================
//  比赛逻辑：回合 / 经济 / 炸弹 / 伤害 / 击杀 / 购买 / 掉落武器
// ======================================================================
import * as THREE from 'three';
import { WEAPONS, GEAR, ROUND, ECON, GRENADE_LIMIT, BOT_NAMES, MOVE, KNIFE_LIST, KNIFE_FINISHES, SKIN_WEAPONS, GUN_SKINS, DEFAULT_WEAPON_SKINS, GUN_AUDIO, AIM_WEAPON_POOLS, normalizeAimWeapons } from './config.js';
import { Player, makeItem } from './entities.js';
import { playerMove, resolvePlayerCollisions, rescuePlayerFromSolid } from './physics.js';
import { updateWeapon, switchSlot, switchGrenade, patternAt } from './weapons.js';
import { CharacterModel } from './characters.js';
import { BotBrain, TeamAI, botBuy } from './bots.js';
import { BotLearner } from './bot_learner.js';
import { GrenadeSystem } from './grenades.js';
import { buildWorldGun } from './viewmodel.js';

const other = t => (t === 'T' ? 'CT' : 'T');
const _shotEye = new THREE.Vector3(), _shotFwd = new THREE.Vector3(), _shotMuz = new THREE.Vector3();
const _bombLedGeo = new THREE.SphereGeometry(0.6, 6, 6);
const _bombLedMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
const _visState = { pos: null, yaw: 0, pitch: 0, speed: 0, duck: 0, onGround: true, alive: true, fireKick: 0, flinch: 0 };
const _visPos = new THREE.Vector3();

// C1 三次 Hermite 样条插值（带单调性/急停防过冲钳位，使 40~60Hz 网络快照在 120Hz 下零折线顿挫）
export function evalHermiteAxis(p0, v0, p1, v1, span, u) {
  const delta = p1 - p0;
  let m0 = v0 * span;
  let m1 = v1 * span;
  const absD = Math.abs(delta);
  if (absD < 0.5) {
    m0 *= 0.25; m1 *= 0.25;
  } else {
    const lim = absD * 2.2 + 2.0;
    if (Math.abs(m0) > lim) m0 = Math.sign(m0) * lim;
    if (Math.abs(m1) > lim) m1 = Math.sign(m1) * lim;
    if (m0 * delta < 0) m0 *= 0.35;
    if (m1 * delta < 0) m1 *= 0.35;
  }
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
}
const _lockedCmd = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0, attack: false, attack2: false, reload: false, use: false };
const LAG_BUF_CAP = 44;

export class Game {
  constructor({ scene, world, map, effects, audio, hud }) {
    Object.assign(this, { scene, world, map, effects, audio, hud });
    this.time = 0;
    this.players = [];
    this.local = null;
    this.teamAI = { T: new TeamAI(this, 'T'), CT: new TeamAI(this, 'CT') };
    this.botLearner = new BotLearner();
    this.grenades = new GrenadeSystem(this);
    this.dropped = [];
    this.friendlyFire = false;
    this.winRounds = ROUND.winRounds;
    this.halfRounds = ROUND.halfRounds;
    this.roundTime = this.map?.mode === 'aim' ? ROUND.aimRoundTime : ROUND.roundTime;
    this.buyTime = this.map?.mode === 'aim' ? ROUND.aimBuyTime : ROUND.buyTime;
    this.startMoney = ECON.start;
    this.aimWeapons = normalizeAimWeapons();
    this.aimRoundCat = null;
    this.aimRoundWeapon = null;
    this.net = null;
    this.netRole = 'offline'; // 'offline' | 'host' | 'client'
    this.localPingMs = 1;
    this.bomb = { state: 'none', pos: new THREE.Vector3(), carrier: null, site: null, timer: 0, mesh: null };
    this.onLoadMap = null;
    this.vm = null;
    this.spectating = null;
    this.specMode = 'first';
    this.shakeAmt = 0;
    this.radioCooldown = 0;
    this.characterStyle = 'realistic';
  }

  // 当前第一视角主体：自己存活时为自己，第一视角观战时为被观战的存活玩家
  fpPlayer() {
    if (this.local && this.local.alive) return this.local;
    if (this.specMode === 'first' && this.spectating && this.spectating.alive) return this.spectating;
    return null;
  }

  netStatusText() {
    if (this.netRole === 'offline' || !this.net) return '';
    return this.net.hudBadgeText();
  }

  // ------------------------------------------------------------------
  startMatch(localTeam, difficulty = 'normal', playerName = '你', knifeId = 'karambit', knifeFinish = 'fade', weaponSkins = null, characterStyle = 'realistic', customOpts = null) {
    const botsCT = customOpts && typeof customOpts.botsCT === 'number' ? customOpts.botsCT : (localTeam === 'CT' ? 4 : 5);
    const botsT = customOpts && typeof customOpts.botsT === 'number' ? customOpts.botsT : (localTeam === 'T' ? 4 : 5);
    return this.startCustomMatch({
      role: 'offline',
      humans: [{ peerId: 'local', name: playerName, team: localTeam, isLocal: true, knifeId, knifeFinish, weaponSkins }],
      botsCT,
      botsT,
      difficulty,
      startMoney: customOpts?.startMoney ?? ECON.start,
      winRounds: customOpts?.winRounds ?? ROUND.winRounds,
      aimWeapons: customOpts?.aimWeapons,
      mapId: customOpts?.mapId || this.map?.id || 'sandline',
      characterStyle,
    });
  }

  startCustomMatch(opts = {}) {
    const reqMapId = opts.mapId || 'sandline';
    if (this.map?.id !== reqMapId && this.onLoadMap) this.onLoadMap(reqMapId);
    for (const p of this.players) {
      if (p.model) { this.scene.remove(p.model.root); p.model.dispose?.(); p.model = null; }
    }
    this.players = [];
    this.matchOver = false;
    this.netRole = opts.role || 'offline';
    const isAim = this.map?.mode === 'aim';
    this.difficulty = opts.difficulty || 'normal';
    this.startMoney = opts.startMoney ?? ECON.start;
    this.aimWeapons = normalizeAimWeapons(opts.aimWeapons);
    this.aimRoundCat = null;
    this.aimRoundWeapon = null;
    this.winRounds = Math.max(1, Math.min(50, Math.floor(Number(opts.winRounds) || (isAim ? 9 : ROUND.winRounds))));
    this.halfRounds = isAim ? 9999 : Math.max(1, this.winRounds - 1);
    this.characterStyle = opts.characterStyle === 'classic' ? 'classic' : 'realistic';

    const covertPool = GUN_SKINS.filter(s => s.covert);
    const humans = opts.humans?.length ? opts.humans : [{ peerId: 'local', name: '你', team: 'CT', isLocal: true }];
    this.local = null;

    for (const h of humans) {
      const hp = new Player(h.name || '玩家', h.team || 'CT', false);
      hp.peerId = h.peerId || '';
      hp.clientToken = h.clientToken || h.peerId || '';
      hp.isRemote = !h.isLocal;
      hp.pingMs = h.pingMs || 1;
      hp.knifeId = WEAPONS[h.knifeId]?.slot === 'knife' ? h.knifeId : 'karambit';
      hp.knifeFinish = h.knifeFinish || 'fade';
      hp.weaponSkins = { ...DEFAULT_WEAPON_SKINS, ...(h.weaponSkins || {}) };
      if (hp.inv.secondary) hp.inv.secondary.skin = hp.skinFor(hp.inv.secondary.id);
      if (h.isLocal) this.local = hp;
      this.players.push(hp);
    }
    if (!this.local) {
      this.local = this.players[0];
      this.local.isRemote = false;
    }

    const names = { T: [...BOT_NAMES.T].sort(() => Math.random() - 0.5), CT: [...BOT_NAMES.CT].sort(() => Math.random() - 0.5) };
    const botCounts = { CT: Math.max(0, opts.botsCT ?? 4), T: Math.max(0, opts.botsT ?? 4) };
    for (const team of ['T', 'CT']) {
      const n = botCounts[team];
      for (let i = 0; i < n; i++) {
        const b = new Player(names[team][i % names[team].length] + (i >= names[team].length ? (i + 1) : ''), team, true);
        b.knifeId = KNIFE_LIST[Math.floor(Math.random() * KNIFE_LIST.length)];
        b.knifeFinish = KNIFE_FINISHES[Math.floor(Math.random() * KNIFE_FINISHES.length)].id;
        for (const wid of SKIN_WEAPONS) {
          b.weaponSkins[wid] = covertPool[Math.floor(Math.random() * covertPool.length)].id;
        }
        if (b.inv.secondary) b.inv.secondary.skin = b.skinFor(b.inv.secondary.id);
        b.brain = new BotBrain(this, b, this.difficulty);
        this.players.push(b);
      }
    }
    for (const p of this.players) { p.money = this.startMoney; this.makeModel(p); }
    this.round = 0;
    this.scores = { T: 0, CT: 0 };
    this.lossStreak = { T: 0, CT: 0 };
    this.history = [];
    this.phase = 'freeze';
    this.teamAI.T.resetMatch?.();
    this.teamAI.CT.resetMatch?.();
    if (this.netRole === 'client') {
      const isAim = this.map?.mode === 'aim';
      this.round = 1;
      this.freeze = true;
      this.phaseT = isAim ? ROUND.aimFreeze : ROUND.freeze;
      this.roundTime = isAim ? ROUND.aimRoundTime : ROUND.roundTime;
      this.roundClock = this.roundTime;
      this.buyTime = isAim ? ROUND.aimBuyTime : ROUND.buyTime;
    } else {
      this.startRound();
    }
  }

  makeModel(p) {
    if (p.team === 'SPEC') {
      if (p.model) { this.scene.remove(p.model.root); p.model.dispose?.(); p.model = null; }
      return;
    }
    const prevDeathT = p.model ? p.model.deathT : -1;
    const prevDeathDir = p.model ? p.model.deathDir : 1;
    if (p.model) { this.scene.remove(p.model.root); p.model.dispose?.(); }
    p.model = new CharacterModel(p.team, this.characterStyle);
    p.model.deathT = prevDeathT === 1 ? 0.99 : prevDeathT;
    p.model.deathDir = prevDeathDir;
    this.scene.add(p.model.root);
    p.model.root.visible = !p.alive || p !== this.local;
  }

  setCharacterStyle(style) {
    const next = style === 'classic' ? 'classic' : 'realistic';
    if (this.characterStyle === next) return;
    this.characterStyle = next;
    for (const p of this.players) {
      this.makeModel(p);
      if (p.model) {
        p.model.update(0.016, { pos: p.pos, yaw: p.yaw, pitch: p.pitch, speed: p.speed2D(), duck: p.duck, onGround: p.onGround, alive: p.alive, fireKick: p.fireKick });
        const wid = p.alive ? p.activeId() : null;
        p.model.setWeapon(wid, p.alive ? p.activeFinish() : '');
      }
    }
  }

  // ------------------------------------------------------------------
  startRound() {
    this.round++;
    const isAim = this.map?.mode === 'aim';
    if (!isAim && this.round === this.halfRounds + 1) this.swapSides();
    this.effects.clearRound();
    this.grenades.clear();
    this.resetDoors();
    for (const d of this.dropped) this.scene.remove(d.mesh);
    this.dropped = [];
    if (isAim) {
      const cats = normalizeAimWeapons(this.aimWeapons);
      const cat = cats[Math.floor(Math.random() * cats.length)];
      const pool = AIM_WEAPON_POOLS[cat]?.weapons || AIM_WEAPON_POOLS.rifle.weapons;
      let candidates = pool.length > 1 && this.aimRoundWeapon
        ? pool.filter(w => w !== this.aimRoundWeapon)
        : pool;
      if (!candidates.length) candidates = pool;
      this.aimRoundCat = cat;
      if (cat === 'rifle' && candidates.length > 1) {
        const wMap = { ak47: 38, m4a4: 24, m4a1s: 22, galil: 8, famas: 8 };
        const totalW = candidates.reduce((s, w) => s + (wMap[w] ?? 10), 0);
        let rPick = Math.random() * totalW;
        let chosen = candidates[candidates.length - 1];
        for (const w of candidates) {
          rPick -= (wMap[w] ?? 10);
          if (rPick <= 0) { chosen = w; break; }
        }
        this.aimRoundWeapon = chosen;
      } else {
        this.aimRoundWeapon = candidates[Math.floor(Math.random() * candidates.length)];
      }
    } else {
      this.aimRoundCat = null;
      this.aimRoundWeapon = null;
    }
    if (this.bomb.mesh) { this.scene.remove(this.bomb.mesh); this.bomb.mesh = null; }
    this.bomb.state = isAim ? 'none' : 'carried'; this.bomb.carrier = null; this.bomb.site = null;

    const spawnIdx = { T: 0, CT: 0 };
    const spawns = { T: [...this.map.spawns.T].sort(() => Math.random() - 0.5), CT: [...this.map.spawns.CT].sort(() => Math.random() - 0.5) };
    for (const p of this.players) {
      if (p.team === 'SPEC') {
        p.alive = false; p.health = 0; p.inv.c4 = false;
        p.standingOn = null; p.stackDepth = 0;
        if (p.model) p.model.root.visible = false;
        continue;
      }
      if (isAim) {
        p.inv = { primary: null, secondary: null, knife: true, grenades: [], c4: false };
        p.resetWeaponState();
        if (this.aimRoundCat === 'pistol') {
          p.inv.secondary = makeItem(this.aimRoundWeapon, p.skinFor(this.aimRoundWeapon));
          p.slot = 'secondary'; p.lastSlot = 'knife';
        } else {
          p.inv.primary = makeItem(this.aimRoundWeapon, p.skinFor(this.aimRoundWeapon));
          p.inv.secondary = makeItem('p250', p.skinFor('p250'));
          p.slot = 'primary'; p.lastSlot = 'secondary';
        }
        p.armor = 100; p.helmet = true; p.defuser = false; p.forceReset = false;
      } else if (!p.alive || p.forceReset) {
        p.resetInventory(); p.armor = 0; p.helmet = false; p.defuser = false; p.forceReset = false;
      } else {
        p.refillAmmo();
      }
      p.inv.c4 = false;
      const sp = spawns[p.team][spawnIdx[p.team]++ % spawns[p.team].length].clone();
      const jit = isAim ? 16 : 30;
      sp.x += (Math.random() - 0.5) * jit; sp.z += (Math.random() - 0.5) * jit;
      sp.y = this.map.groundAt(sp.x, sp.z) + 0.1;
      const yaw = p.team === 'T' ? 0 : Math.PI + (isAim ? 0 : (Math.random() - 0.5) * 0.4);
      p.spawn(sp, yaw);
      rescuePlayerFromSolid(p, this.world, this.map);
      p.model.resetPose ? p.model.resetPose() : (p.model.deathT = -1);
      p.model.root.visible = p !== this.local;
      p.roundPurchases = [];
      if (p.brain) { p.brain.hold = null; p.brain.route = null; p.brain.holdPos = null; p.brain.aimSpot = null; p.brain.reset(); }
      this.onSwitch(p);
    }
    // 给一名 T 发炸弹（仅爆破地图）
    const ts = this.players.filter(p => p.team === 'T');
    if (!isAim && ts.length) {
      const carrier = ts[Math.floor(Math.random() * ts.length)];
      carrier.inv.c4 = true; this.bomb.carrier = carrier;
    } else {
      this.bomb.state = 'none';
    }
    this.phase = 'freeze';
    this.freeze = true;
    this.phaseT = isAim ? ROUND.aimFreeze : ROUND.freeze;
    this.roundTime = isAim ? ROUND.aimRoundTime : ROUND.roundTime;
    this.roundClock = this.roundTime;
    this.buyTime = isAim ? ROUND.aimBuyTime : ROUND.buyTime;
    this.teamAI.T.newRound(); this.teamAI.CT.newRound();
    this.buyUntil = isAim ? 0 : (this.time + this.phaseT + this.buyTime);
    this.roundStartTime = this.time;
    this.mvp = null;
    // 机器人购买（单挑模式无经济系统，自动对称发枪）
    for (const p of this.players) if (p.isBot) p.buyAt = isAim ? 0 : (this.time + 0.4 + Math.random() * 3.5);
    this.hud?.roundStart(this);
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'roundStart', round: this.round, aimWeapon: this.aimRoundWeapon, aimCat: this.aimRoundCat });
  }

  swapSides() {
    for (const p of this.players) {
      if (p.team === 'SPEC') continue;
      p.team = other(p.team);
      p.money = this.startMoney; p.forceReset = true; p.alive = false;
      this.makeModel(p);
    }
    this.scores = { T: this.scores.CT, CT: this.scores.T };
    this.lossStreak = { T: 0, CT: 0 };
    this.hud?.message('交换场地', 3);
  }

  switchLocalTeam(team) {
    if (team !== 'CT' && team !== 'T' && team !== 'SPEC') return false;
    const p = this.local;
    if (!p || p.team === team) return false;
    if (p.inv.c4) this.dropBomb(p);
    p.team = team;
    p.standingOn = null; p.stackDepth = 0;
    this.makeModel(p);
    if (team === 'SPEC') {
      p.alive = false; p.health = 0;
    } else {
      p.resetInventory();
      if (this.phase === 'freeze') {
        const sp = this.map.spawns[team][this.players.filter(x => x.team === team && x !== p).length % 5].clone();
        sp.y = this.map.groundAt(sp.x, sp.z) + 0.1;
        p.spawn(sp, team === 'T' ? 0 : Math.PI);
        rescuePlayerFromSolid(p, this.world, this.map);
        if (p.model) { p.model.resetPose ? p.model.resetPose() : (p.model.deathT = -1); p.model.root.visible = false; }
        this.onSwitch(p);
      } else {
        p.alive = false; p.health = 0;
      }
    }
    this.checkRoundEnd();
    return true;
  }

  // ------------------------------------------------------------------
  update(dt, localCmd, skipVisuals = false, visualDt = dt) {
    if (this.netRole === 'client') {
      this.updateClient(dt, localCmd, skipVisuals, visualDt);
      return;
    }
    this.time += dt;
    this.radioCooldown -= dt;
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2);

    // ---------- 阶段 ----------
    if (this.phase === 'freeze') {
      this.phaseT -= dt;
      for (const p of this.players) if (p.isBot && p.buyAt && this.time >= p.buyAt) { p.buyAt = 0; botBuy(this, p); switchSlot(this, p, p.bestSlot()); }
      if (this.phaseT <= 0) {
        this.phase = 'live'; this.freeze = false;
        this.audio.play('roundStart', { vol: 0.5 });
        if (this.local?.team === 'CT' || this.local?.team === 'T') {
          this.radio(this.players.find(p => p.team === this.local.team && p.isBot), this.local.team === 'CT' ? "Let's move out." : 'Go, go, go!');
        }
        if (this.netRole === 'host') this.net?.emitEvent({ kind: 'roundLive' });
      }
    } else if (this.phase === 'live') {
      if (this.bomb.state !== 'planted') {
        this.roundClock -= dt;
        if (this.roundClock <= 0) {
          this.roundClock = 0;
          if (this.map?.mode === 'aim') {
            const aliveCT = this.players.filter(p => p.alive && p.team === 'CT');
            const aliveT = this.players.filter(p => p.alive && p.team === 'T');
            let winner = 'CT';
            if (aliveT.length > aliveCT.length) winner = 'T';
            else if (aliveT.length === aliveCT.length) {
              const hpT = aliveT.reduce((s, p) => s + Math.max(0, p.health), 0);
              const hpCT = aliveCT.reduce((s, p) => s + Math.max(0, p.health), 0);
              winner = hpT > hpCT ? 'T' : 'CT';
            }
            this.endRound(winner, 'time');
          } else {
            this.endRound('CT', 'time');
          }
        }
      }
    } else if (this.phase === 'over') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.matchOver) {
          this.phase = 'gameover';
          this.hud?.gameOver(this);
          if (this.netRole === 'host') this.net?.emitEvent({ kind: 'gameOver' });
        } else this.startRound();
      }
    }
    if (this.phase === 'gameover') return;

    // ---------- 玩家 ----------
    // Pass 1：移动（先记录上一刻位置与支撑关系，供双人架人与防三架物理判定使用）
    for (const p of this.players) {
      if (!p.alive) continue;
      p._prevX = p.pos.x; p._prevY = p.pos.y; p._prevZ = p.pos.z;
      p._prevH = p.height;
      p._wasStandingOn = p.standingOn;
      p._wasOnGround = p.onGround;
      const cmd = p.isBot ? p.brain.update(dt) : p.isRemote ? this.net?.consumeRemoteCmd(p) : localCmd;
      p._tickCmd = cmd || null;
      if (!cmd) continue;
      if (!p.isBot) { p.yaw = cmd.yaw; p.pitch = cmd.pitch; }
      else { cmd.yaw = p.yaw; }
      const locked = this.freeze || p.plantT > 0 || p.defuseT > 0;
      let mc = cmd;
      if (locked) {
        _lockedCmd.yaw = cmd.yaw; _lockedCmd.pitch = cmd.pitch;
        _lockedCmd.duck = cmd.duck; _lockedCmd.walk = cmd.walk;
        _lockedCmd.attack = cmd.attack; _lockedCmd.attack2 = cmd.attack2;
        _lockedCmd.reload = cmd.reload; _lockedCmd.use = cmd.use;
        mc = _lockedCmd;
      }
      // 被击中减速恢复
      if (p.tagMul < 1) p.tagMul = Math.min(1, p.tagMul + dt * 1.4);
      p.landed = false; p.jumped = false;
      if (p.isRemote && cmd.hasPos) {
        const validSpawn = (cmd.rnd === this.round) && (cmd.spn === ((p._spawnSeq || 0) & 15));
        if (!locked && validSpawn) {
          if (cmd.freshPos) {
            const dtEl = Math.max(0.016, Math.min(0.45, this.time - (p._lastClientPosT || (this.time - dt))));
            const maxH = Math.max(52, (p.maxSpeed() * 1.65 + 140) * dtEl);
            const maxV = Math.max(100, 560 * dtEl);
            const hD = Math.hypot(cmd.px - p.pos.x, cmd.pz - p.pos.z);
            const vD = Math.abs(cmd.py - p.pos.y);
            const nd = Math.max(0, Math.min(1, cmd.dk || 0));
            const nh = MOVE.standHeight + (MOVE.duckHeight - MOVE.standHeight) * nd;
            const fits0 = this.world.hullFits(cmd.px, cmd.py, cmd.pz, MOVE.halfWidth, nh);
            const fits1 = !fits0 && this.world.hullFits(cmd.px, cmd.py + 0.5, cmd.pz, MOVE.halfWidth, nh);
            if (hD <= maxH && vD <= maxV && (fits0 || fits1)) {
              const ox = p.pos.x, oy = p.pos.y, oz = p.pos.z;
              const ny = fits0 ? cmd.py : cmd.py + 0.5;
              p.pos.set(cmd.px, ny, cmd.pz);
              p.vel.set(cmd.vx, cmd.vy, cmd.vz);
              p.duck = nd; p.height = nh; p.eye = MOVE.standEye + (MOVE.duckEye - MOVE.standEye) * nd;
              p.onGround = cmd.gn;
              p._lastClientPosT = this.time;
              p._clientAuthHold = 0;
              p._forceReconcile = false;
              // 房主端仅平滑渲染模型（权威 p.pos / 判定箱 / 延迟补偿 100% 即时精确，零作弊零拖影）
              const sx = ox - p.pos.x, sy = oy - p.pos.y, sz = oz - p.pos.z;
              const sd2 = sx * sx + sy * sy + sz * sz;
              if (sd2 < 48 * 48 && sd2 > 0.01) {
                const ve = p._hostVisErr || (p._hostVisErr = { x: 0, y: 0, z: 0 });
                ve.x += sx; ve.y += sy; ve.z += sz;
                const mag = Math.hypot(ve.x, ve.y, ve.z);
                if (mag > 42) { const sc = 42 / mag; ve.x *= sc; ve.y *= sc; ve.z *= sc; }
              } else if (p._hostVisErr) {
                p._hostVisErr.x = p._hostVisErr.y = p._hostVisErr.z = 0;
              }
            } else {
              playerMove(p, mc, dt, this.world, this.players);
              p._lastClientPosT = this.time;
              p._forceReconcile = true;
            }
          } else {
            p._clientAuthHold = (p._clientAuthHold || 0) + dt;
            if (p._clientAuthHold <= 0.036) {
              const nx = p.pos.x + p.vel.x * dt;
              const ny = p.pos.y + (p.onGround ? 0 : p.vel.y * dt);
              const nz = p.pos.z + p.vel.z * dt;
              if (this.world.hullFits(nx, ny, nz, MOVE.halfWidth, p.height)) p.pos.set(nx, ny, nz);
            }
          }
        } else {
          playerMove(p, mc, dt, this.world, this.players);
          p._lastClientPosT = this.time;
          if (locked && validSpawn && Math.hypot(cmd.px - p.pos.x, cmd.pz - p.pos.z) > 10) p._forceReconcile = true;
        }
      } else {
        playerMove(p, mc, dt, this.world, this.players);
      }
    }
    // Pass 2：CS2 实体碰撞盒与双架/携带/禁三架解算（在武器与脚步之前执行，确保架人站稳后狙击不开镜取消）
    resolvePlayerCollisions(this.players, this.world, dt);
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.isRemote) {
        const rx = p.pos.x, ry = p.pos.y, rz = p.pos.z;
        rescuePlayerFromSolid(p, this.world, this.map);
        if (p._tripleBlockedBy || Math.hypot(p.pos.x - rx, p.pos.y - ry, p.pos.z - rz) > 12) {
          p._forceReconcile = true;
        }
      } else {
        rescuePlayerFromSolid(p, this.world, this.map);
      }
    }
    // Pass 3：武器、拆弹/安包、脚步声与边界检查
    for (const p of this.players) {
      if (!p.alive) { p._tickCmd = null; continue; }
      const cmd = p._tickCmd;
      p._tickCmd = null;
      if (!cmd) continue;
      updateWeapon(this, p, cmd, dt);
      this.bombActions(p, cmd, dt);
      this.footsteps(p, dt);
      if (p.switchBackAt && this.time >= p.switchBackAt) {
        p.switchBackAt = 0;
        const back = p.lastSlot && p.lastSlot !== 'grenade' && p.has(p.lastSlot) ? p.lastSlot : p.bestSlot();
        switchSlot(this, p, back);
      }
      if (p.slot === 'grenade' && !p.inv.grenades.length && !p.switchBackAt) switchSlot(this, p, p.bestSlot());
      if (p.pos.y < -500) this.applyDamage(p, null, 1000, 'chest', 'world', {});
    }
    if (this.netRole === 'host') {
      const nowT = this.time;
      for (const p of this.players) {
        if (!p.alive) { p._lagCount = 0; p._lagHead = 0; continue; }
        let buf = p._lagBuf;
        if (!buf) {
          buf = p._lagBuf = new Array(LAG_BUF_CAP);
          for (let k = 0; k < LAG_BUF_CAP; k++) buf[k] = { t: 0, x: 0, y: 0, z: 0, yaw: 0, duck: 0, h: 72 };
          p._lagHead = 0; p._lagCount = 0;
        }
        const cnt = p._lagCount || 0;
        const head = p._lagHead || 0;
        const lastIdx = (head - 1 + LAG_BUF_CAP) % LAG_BUF_CAP;
        if (!cnt || nowT - buf[lastIdx].t >= 0.007) {
          const slot = buf[head];
          slot.t = nowT; slot.x = p.pos.x; slot.y = p.pos.y; slot.z = p.pos.z;
          slot.yaw = p.yaw; slot.duck = p.duck; slot.h = p.height;
          p._lagHead = (head + 1) % LAG_BUF_CAP;
          if (cnt < LAG_BUF_CAP) p._lagCount = cnt + 1;
        }
      }
    }

    this.updateBomb(dt);
    this.updateDropped(dt);
    this.updateDoors(dt);
    this.grenades.update(dt);

    if (!skipVisuals) this.updateVisuals(visualDt);
    if (this.netRole === 'host' && !skipVisuals) this.net?.hostTick(visualDt);
  }

  // 客户端 120Hz 本地移动预测 + 序列号纠偏 + 自适应抖动缓冲插值
  updateClient(dt, localCmd, skipVisuals = false, visualDt = dt) {
    const net = this.net;
    if (net && net._srvClockOff !== null) {
      net._estServerTime += dt;
      const targetSrvT = performance.now() * 0.001 + net._srvClockOff;
      const drift = targetSrvT - net._estServerTime;
      if (Math.abs(drift) > 0.25) net._estServerTime = targetSrvT;
      else net._estServerTime += drift * Math.min(1, dt * 4);
      if (net._lastSnapSrvT > 0 && net._estServerTime > net._lastSnapSrvT + 0.075) {
        net._estServerTime = net._lastSnapSrvT + 0.075;
      }
      const tDiff = net._estServerTime - this.time;
      if (Math.abs(tDiff) > 0.25) this.time = net._estServerTime;
      else this.time += Math.max(-dt * 0.2, Math.min(dt * 0.2, tDiff * 0.15));
      const jitEst = Math.max(net._snapJitter || 0, (net._snapJitterPeak || 0) * 0.75);
      const isRelay = /中转/.test(net.routeLabel || '');
      const baseMul = isRelay ? 1.65 : (((net.pingMs || 0) >= 50 || jitEst > 0.008) ? 1.80 : 1.55);
      const minInterp = isRelay ? 0.028 : (jitEst > 0.012 ? 0.028 : 0.018);
      const jitMul = isRelay ? 1.80 : 1.95;
      const boost = net._extrapBoost || 0;
      const targetInterp = Math.max(minInterp, Math.min(0.095, net._snapInterval * baseMul + jitEst * jitMul + boost));
      const maxStep = (targetInterp > net.interpDelay ? 0.065 : 0.022) * dt;
      net.interpDelay += Math.max(-maxStep, Math.min(maxStep, targetInterp - net.interpDelay));
    } else {
      this.time += dt;
    }
    const renderT = (net && net._srvClockOff !== null) ? (net._estServerTime - net.interpDelay) : this.time;
    this.radioCooldown -= dt;
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2);
    if (this.phase === 'freeze') this.phaseT = Math.max(0, this.phaseT - dt);
    else if (this.phase === 'live' && this.bomb.state !== 'planted') this.roundClock = Math.max(0, this.roundClock - dt);

    const me = this.local;
    // 远端玩家与人机采用时间轴环形快照插值（抗网络抖动/丢包零卡顿，短时丢包阻尼外推）
    const kExtrap = Math.min(1, 1 - Math.exp(-dt * 20));
    const kAng = Math.min(1, 1 - Math.exp(-dt * 28));
    let tickRemote = 0, tickExtrap = 0;
    for (const p of this.players) {
      if (p === me || !p.alive) continue;
      p._prevX = p.pos.x; p._prevY = p.pos.y; p._prevZ = p.pos.z; p._prevH = p.height;
      const buf = p._snapBuf, cnt = p._snapCount || 0;
      if (buf && cnt >= 2) {
        tickRemote++;
        const cap = buf.length;
        const head = p._snapHead || 0;
        const oldest = buf[(head - cnt + cap) % cap];
        const newest = buf[(head - 1 + cap) % cap];
        if (renderT <= oldest.t) {
          p.pos.set(oldest.x, oldest.y, oldest.z);
          p.vel.set(oldest.vx, oldest.vy, oldest.vz);
          p.yaw = oldest.yaw; p.pitch = oldest.pitch;
          p.duck = oldest.duck; p.onGround = oldest.gnd;
        } else if (renderT >= newest.t) {
          tickExtrap++;
          p._wasExtrap = true;
          if (p._visErr) { p._visErr.x = p._visErr.y = p._visErr.z = 0; }
          const extra = Math.min(0.075, renderT - newest.t);
          const damp = extra * (1 - extra / 0.16);
          const tx = newest.x + newest.vx * damp;
          const ty = newest.y + ((newest.gnd && newest.vy < 0) ? 0 : newest.vy * damp);
          const tz = newest.z + newest.vz * damp;
          const minGy = this.map.groundAt(tx, tz);
          const cy = ty < minGy ? minGy : ty;
          const dx = tx - p.pos.x, dy = cy - p.pos.y, dz = tz - p.pos.z;
          if (dx * dx + dy * dy + dz * dz > 32400) p.pos.set(tx, cy, tz);
          else {
            p.pos.x += dx * kExtrap;
            p.pos.y += dy * kExtrap;
            p.pos.z += dz * kExtrap;
          }
          p.vel.set(newest.vx, newest.vy, newest.vz);
          let dyaw = (newest.yaw - p.yaw) % (Math.PI * 2);
          if (dyaw > Math.PI) dyaw -= Math.PI * 2; else if (dyaw < -Math.PI) dyaw += Math.PI * 2;
          p.yaw += dyaw * kAng;
          p.pitch += (newest.pitch - p.pitch) * kAng;
          p.duck = newest.duck; p.onGround = newest.gnd;
        } else {
          let a = oldest, b = newest;
          for (let i = cnt - 1; i >= 1; i--) {
            const c1 = buf[(head - i - 1 + cap) % cap];
            const c2 = buf[(head - i + cap) % cap];
            if (renderT >= c1.t && renderT <= c2.t) { a = c1; b = c2; break; }
          }
          const span = b.t - a.t;
          const t = span > 1e-5 ? Math.max(0, Math.min(1, (renderT - a.t) / span)) : 1;
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          if (dx * dx + dy * dy + dz * dz > 32400) {
            p.pos.set(b.x, b.y, b.z);
            p.yaw = b.yaw; p.pitch = b.pitch;
            if (p._visErr) { p._visErr.x = p._visErr.y = p._visErr.z = 0; }
            p._wasExtrap = false;
          } else {
            let ix, iy, iz;
            if (span > 0.004 && span <= 0.12) {
              ix = evalHermiteAxis(a.x, a.vx, b.x, b.vx, span, t);
              iy = evalHermiteAxis(a.y, a.vy, b.y, b.vy, span, t);
              iz = evalHermiteAxis(a.z, a.vz, b.z, b.vz, span, t);
              if (a.gnd && b.gnd && this.map?.groundAt) {
                const gy = this.map.groundAt(ix, iz);
                if (iy < gy) iy = gy;
              }
            } else {
              ix = a.x + dx * t; iy = a.y + dy * t; iz = a.z + dz * t;
            }
            const ve = p._visErr || (p._visErr = { x: 0, y: 0, z: 0 });
            if (p._wasExtrap) {
              const jx = p._prevX - ix, jy = p._prevY - iy, jz = p._prevZ - iz;
              if (jx * jx + jy * jy + jz * jz < 32400) { ve.x = jx; ve.y = jy; ve.z = jz; }
              p._wasExtrap = false;
            }
            const kv = Math.exp(-dt * 16);
            ve.x *= kv; ve.y *= kv; ve.z *= kv;
            if (Math.abs(ve.x) < 0.02) ve.x = 0;
            if (Math.abs(ve.y) < 0.02) ve.y = 0;
            if (Math.abs(ve.z) < 0.02) ve.z = 0;
            p.pos.set(ix + ve.x, iy + ve.y, iz + ve.z);
            let dyaw = (b.yaw - a.yaw) % (Math.PI * 2);
            if (dyaw > Math.PI) dyaw -= Math.PI * 2; else if (dyaw < -Math.PI) dyaw += Math.PI * 2;
            p.yaw = a.yaw + dyaw * t;
            p.pitch = a.pitch + (b.pitch - a.pitch) * t;
          }
          p.vel.set(a.vx + (b.vx - a.vx) * t, a.vy + (b.vy - a.vy) * t, a.vz + (b.vz - a.vz) * t);
          p.duck = a.duck + (b.duck - a.duck) * t;
          p.onGround = t < 0.5 ? a.gnd : b.gnd;
        }
        p.height = MOVE.standHeight + (MOVE.duckHeight - MOVE.standHeight) * p.duck;
        p.eye = MOVE.standEye + (MOVE.duckEye - MOVE.standEye) * p.duck;
      } else if (p._authPos) {
        p.pos.lerp(p._authPos, kExtrap);
        if (typeof p._authYaw === 'number') {
          let dy = (p._authYaw - p.yaw) % (Math.PI * 2);
          if (dy > Math.PI) dy -= Math.PI * 2; else if (dy < -Math.PI) dy += Math.PI * 2;
          p.yaw += dy * kAng;
        }
        if (typeof p._authPitch === 'number') p.pitch += (p._authPitch - p.pitch) * kAng;
      }
      p.fireKick = Math.max(0, p.fireKick - dt * 8);
      if (p.flinchT > 0) p.flinchT = Math.max(0, p.flinchT - dt * 5.5);
      const kfR = Math.min(1, dt * 28);
      p.punch.p += (p.punchTarget.p - p.punch.p) * kfR;
      p.punch.y += (p.punchTarget.y - p.punch.y) * kfR;
      p.punchTarget.p *= Math.exp(-dt * 10);
      p.punchTarget.y *= Math.exp(-dt * 10);
      p.viewPunch *= Math.exp(-dt * 14);
      if (p.aimPunch) {
        const kapR = Math.exp(-dt * 7.8);
        p.aimPunch.p *= kapR; p.aimPunch.y *= kapR; p.aimPunch.r *= kapR;
        if (Math.abs(p.aimPunch.p) < 0.01) p.aimPunch.p = 0;
        if (Math.abs(p.aimPunch.y) < 0.01) p.aimPunch.y = 0;
        if (Math.abs(p.aimPunch.r) < 0.01) p.aimPunch.r = 0;
      }
      this.footsteps(p, dt);
    }
    if (net && tickRemote > 0) {
      const frac = tickExtrap / tickRemote;
      net._extrapRate = (net._extrapRate || 0) * 0.94 + frac * 0.06;
      net.extrapPct = Math.round(net._extrapRate * 100);
      if (frac > 0) net._extrapBoost = Math.min(0.032, (net._extrapBoost || 0) + dt * 0.06);
      else net._extrapBoost = Math.max(0, (net._extrapBoost || 0) - dt * 0.004);
    }

    if (net?.flyMeshes?.size) {
      const kf = Math.min(1, 1 - Math.exp(-dt * 28));
      for (const m of net.flyMeshes.values()) {
        const tp = m.userData._tpos;
        if (tp) m.position.lerp(tp, kf);
        m.rotation.x += dt * 10; m.rotation.y += dt * 8;
      }
    }

    if (me && me.alive && localCmd) {
      me._prevX = me.pos.x; me._prevY = me.pos.y; me._prevZ = me.pos.z;
      me._prevH = me.height;
      me._wasStandingOn = me.standingOn;
      me._wasOnGround = me.onGround;
      me.yaw = localCmd.yaw;
      me.pitch = localCmd.pitch;
      const locked = this.freeze || me.plantT > 0 || me.defuseT > 0;
      let mc = localCmd;
      if (locked) {
        _lockedCmd.yaw = localCmd.yaw; _lockedCmd.pitch = localCmd.pitch;
        _lockedCmd.duck = localCmd.duck; _lockedCmd.walk = localCmd.walk;
        _lockedCmd.attack = localCmd.attack; _lockedCmd.attack2 = localCmd.attack2;
        _lockedCmd.reload = localCmd.reload; _lockedCmd.use = localCmd.use;
        mc = _lockedCmd;
      }
      if (me.tagMul < 1) me.tagMul = Math.min(1, me.tagMul + dt * 1.4);
      me.landed = false; me.jumped = false;
      playerMove(me, mc, dt, this.world, this.players);
      resolvePlayerCollisions(this.players, this.world, dt, me);
      // 平滑释放序列号纠偏误差（禁止盲目 lerp 进墙体或地面，同时同步平移预测环形历史避免重复纠偏）
      const cv = me._corrVec;
      if (cv && (Math.abs(cv.x) > 0.02 || Math.abs(cv.y) > 0.02 || Math.abs(cv.z) > 0.02)) {
        const k = Math.min(1, 1 - Math.exp(-dt * 10));
        const sx = cv.x * k, sy = cv.y * k, sz = cv.z * k;
        const nx = me.pos.x + sx, ny = me.pos.y + sy, nz = me.pos.z + sz;
        if (this.world.hullFits(nx, ny, nz, MOVE.halfWidth, me.height)) {
          me.pos.set(nx, ny, nz);
          cv.x -= sx; cv.y -= sy; cv.z -= sz;
          const ring = me._predRing, cnt = me._predCount || 0;
          if (ring && cnt) {
            const head = me._predHead || 0;
            for (let i = 0; i < cnt; i++) {
              const e = ring[(head - 1 - i + 128) & 127];
              e.x += sx; e.y += sy; e.z += sz;
            }
          }
        } else {
          const safeY = Math.max(ny, this.map.groundAt(nx, nz)) + 0.05;
          if (this.world.hullFits(nx, safeY, nz, MOVE.halfWidth, me.height)) {
            const actualSy = safeY - me.pos.y;
            me.pos.set(nx, safeY, nz);
            cv.x -= sx; cv.y -= actualSy; cv.z -= sz;
            const ring = me._predRing, cnt = me._predCount || 0;
            if (ring && cnt) {
              const head = me._predHead || 0;
              for (let i = 0; i < cnt; i++) {
                const e = ring[(head - 1 - i + 128) & 127];
                e.x += sx; e.y += actualSy; e.z += sz;
              }
            }
          } else {
            cv.x = cv.y = cv.z = 0;
          }
        }
      }
      rescuePlayerFromSolid(me, this.world, this.map);
      // 本地即时开镜、狙击枪禁跳镜与 0ms 客户端开火预测（消除跨网 1×RTT 开枪音画延迟）
      const w = me.activeWeapon();
      const it = me.activeItem();
      const sniperAir = !!(w && w.scoped && (!me.onGround || me.jumped || (!this.freeze && localCmd.jump)));
      if (sniperAir) { if (me.zoom > 0) { me.zoom = 0; this.onZoom(me); } me.rezoom = 0; }
      const pressed1 = localCmd.attack && !me.attackHeld;
      const pressed2 = localCmd.attack2 && !me.attack2Held;
      me.attackHeld = localCmd.attack; me.attack2Held = localCmd.attack2;
      if (w && w.scoped && pressed2 && me.reloadUntil === 0 && this.time >= me.drawUntil && !sniperAir) {
        me.zoom = (me.zoom + 1) % 3;
        me._predZoomPending = Math.min(4, (me._predZoomPending || 0) + 1);
        me._predZoomAt = performance.now();
        this.onZoom(me);
      }
      const noRecoil = !!this.privAssist?.isNoRecoilActive?.();
      if (!noRecoil && w && w.recoil && (w.slot === 'primary' || w.slot === 'secondary')) {
        const rate = w.rate || 0.1;
        if (this.time - (me.lastShot || 0) > rate + 0.015 || !localCmd.attack) {
          const kRec = w.spread ? 0.36 / w.spread.recover : 1;
          me.recoilIndex = Math.max(0, (me.recoilIndex || 0) - dt * kRec * (3 + 2.5 * (me.recoilIndex || 0)));
        }
      } else if (noRecoil || !w?.recoil) {
        me.recoilIndex = 0;
      }
      if (!this.freeze && this.phase === 'live' && w && (w.slot === 'primary' || w.slot === 'secondary')) {
        const wantFire = w.auto ? localCmd.attack : pressed1;
        if (wantFire && it && it.mag > 0 && me.reloadUntil === 0 && this.time >= me.drawUntil && this.time >= (me._predNextFire || 0)) {
          me._predNextFire = this.time + w.rate;
          me._predShotsPending = Math.min(6, (me._predShotsPending || 0) + 1);
          me._predShotAt = performance.now();
          me.lastShot = this.time;
          me.fireKick = noRecoil ? 0.25 : 1;
          if (!noRecoil) {
            me.viewPunch += w.dmg > 60 ? 2.2 : 0.6;
            if (w.recoil) {
              me.recoilIndex = Math.min(me.recoilIndex || 0, w.recoil.length - 1) + 1;
            } else {
              me.punchTarget.p = Math.min(9, me.punchTarget.p + (w.dmg > 60 ? 4 : 1.3));
            }
          }
          if (w.scoped && me.zoom > 0) me.zoom = 0;
          this.onShot(me, w, null);
        }
      }
      if (!noRecoil && w && w.recoil && w.spread) {
        const pt = patternAt(w, me.recoilIndex || 0);
        me.punchTarget.p = pt[0];
        me.punchTarget.y = pt[1];
      } else if (noRecoil || !w?.recoil) {
        me.punchTarget.p *= Math.exp(-dt * 10);
        me.punchTarget.y *= Math.exp(-dt * 10);
      }
      const kf = Math.min(1, dt * 28);
      me.punch.p += (me.punchTarget.p - me.punch.p) * kf;
      me.punch.y += (me.punchTarget.y - me.punch.y) * kf;
      me.viewPunch *= Math.exp(-dt * 14);
      if (me.aimPunch) {
        const kap = Math.exp(-dt * 7.8);
        me.aimPunch.p *= kap; me.aimPunch.y *= kap; me.aimPunch.r *= kap;
        if (Math.abs(me.aimPunch.p) < 0.01) me.aimPunch.p = 0;
        if (Math.abs(me.aimPunch.y) < 0.01) me.aimPunch.y = 0;
        if (Math.abs(me.aimPunch.r) < 0.01) me.aimPunch.r = 0;
      }
      if (me.flinchT > 0) me.flinchT = Math.max(0, me.flinchT - dt * 5.5);
      me.fireKick = Math.max(0, me.fireKick - dt * 8);
      this.footsteps(me, dt);
    }

    if (this.bomb.state === 'planted') {
      this.bomb.timer = Math.max(0, this.bomb.timer - dt);
      const frac = Math.max(0, this.bomb.timer / ROUND.bombTime);
      const interval = this.bomb.timer < 1 ? 0.06 : 0.12 + 0.88 * frac;
      this.bomb.beepT = (this.bomb.beepT || 0) - dt;
      if (this.bomb.beepT <= 0) {
        this.bomb.beepT = interval;
        this.audio.play('beep', { pos: this.bomb.pos, vol: 0.9, ref: 300, rolloff: 0.8 });
        if (this.bomb.mesh) this.bomb.mesh.userData.led.visible = true;
      } else if (this.bomb.mesh && this.bomb.beepT < interval * 0.6) {
        this.bomb.mesh.userData.led.visible = false;
      }
    }

    this.grenades.update(dt);
    if (!skipVisuals) {
      this.updateVisuals(visualDt);
      this.net?.clientTick(visualDt, localCmd);
    }
  }

  updateVisuals(dt) {
    this.effects.bloodWall(this.world, dt);
    const fp = this.fpPlayer();
    const vs = _visState;
    const isHost = this.netRole === 'host';
    const kHostVis = Math.exp(-dt * 26);
    for (const p of this.players) {
      if (!p.model || p.team === 'SPEC') continue;
      p.model.root.visible = !p.alive || p !== fp;
      if (isHost && p.isRemote && p.alive && p._hostVisErr) {
        const ve = p._hostVisErr;
        ve.x *= kHostVis; ve.y *= kHostVis; ve.z *= kHostVis;
        if (Math.abs(ve.x) < 0.02) ve.x = 0;
        if (Math.abs(ve.y) < 0.02) ve.y = 0;
        if (Math.abs(ve.z) < 0.02) ve.z = 0;
        _visPos.set(p.pos.x + ve.x, p.pos.y + ve.y, p.pos.z + ve.z);
        vs.pos = _visPos;
      } else {
        vs.pos = p.pos;
      }
      vs.yaw = p.yaw; vs.pitch = p.pitch;
      vs.speed = p.speed2D(); vs.duck = p.duck; vs.onGround = p.onGround;
      vs.alive = p.alive; vs.fireKick = p.fireKick; vs.flinch = p.flinchT || 0;
      p.model.update(dt, vs);
      const wid = p.alive ? p.activeId() : null;
      p.model.setWeapon(wid, p.alive ? p.activeFinish() : '');
    }
    this.effects.update(dt);
  }

  footsteps(p, dt) {
    const sp = p.speed2D();
    const isFP = p === this.fpPlayer();
    const mat = p.groundMat === 'stone' || p.groundMat === 'wood' || p.groundMat === 'metal' ? p.groundMat : 'sand';
    // 起跳：轻微的前掌蹬地 + 装备衣物摩擦（静步/蹲跳同样有声，但很轻）
    if (p.jumped) {
      this.audio.play('jump', isFP ? { vol: 0.1 } : { pos: p.pos, vol: 0.45, ref: 120, rolloff: 1.4 });
    }
    // 落地：仅在真实腾空后触发，音量随下落速度增加；走下小台阶/坡道台阶不触发
    if (p.landed && p.landSpeed > 140) {
      const k = Math.min(1, (p.landSpeed - 140) / 420);
      this.audio.play('land_' + mat, isFP ? { vol: 0.14 + k * 0.2, jitter: 0.06 } : { pos: p.pos, vol: 0.6 + k * 0.6, jitter: 0.06, ref: 140, rolloff: 1.4 });
      if (p.landSpeed > 250) this.noise(p.pos, 1100, p);
    }
    // CS：静步 / 蹲走不发出脚步声
    if (!p.onGround || sp < 135) { p.stepDist = 0; return; }
    p.stepDist = (p.stepDist || 0) + sp * dt;
    if (p.stepDist > 76) {
      p.stepDist = 0;
      p.stepLR = !p.stepLR;
      const rate = p.stepLR ? 1.0 : 0.96;
      if (isFP) this.audio.play('steps_' + mat, { vol: 0.17, rate, jitter: 0.06 });
      else this.audio.play('steps_' + mat, { pos: p.pos, vol: 1.1, rate, jitter: 0.06, ref: 140, rolloff: 1.4 });
      this.noise(p.pos, 1100, p);
    }
  }

  // ------------------------------------------------------------------
  //  炸弹
  // ------------------------------------------------------------------
  bombActions(p, cmd, dt) {
    const b = this.bomb;
    // 安放（CS2 规则：包点内按住 E 自动切包并安放，也支持持包按住左键安放）
    const site = (p.inv.c4 && this.phase === 'live') ? this.map.inSite(p.pos) : null;
    if (site && p.onGround && cmd.use && p.slot !== 'c4' && !p.pinPulled) {
      switchSlot(this, p, 'c4');
    }
    if (p.slot === 'c4' && p.inv.c4 && this.phase === 'live') {
      const wantPlant = !!(cmd.attack || cmd.use);
      if (wantPlant && site && p.onGround && this.time >= p.drawUntil) {
        if (p.plantT === 0) { p.plantKey = 0; if (p === this.local) this.hud?.message('正在安放炸弹…', 1); }
        p.plantT += dt;
        p.plantKey -= dt;
        if (p.plantKey <= 0) { p.plantKey = 0.42; this.audio.play('key', p === this.local ? { vol: 0.5 } : { pos: p.pos, vol: 0.6 }); }
        if (p.plantT >= ROUND.plantTime) this.plantBomb(p, site);
      } else {
        if (cmd.attack && !site && p === this.local && !p.warnedSite) { this.hud?.message('必须在包点内才能安放炸弹', 2); p.warnedSite = true; }
        if (!cmd.attack) p.warnedSite = false;
        p.plantT = 0;
      }
    } else p.plantT = 0;
    // 拆除
    if (p.team === 'CT' && b.state === 'planted' && this.phase === 'live') {
      const d = p.pos.distanceTo(b.pos);
      if (cmd.use && d < 72 && p.onGround) {
        if (p.defuseT === 0) {
          this.audio.play('defuse', { pos: b.pos, vol: 0.8 });
          if (p.isBot && Math.random() < 0.6) this.radio(p, "I'm defusing the bomb!");
        }
        p.defuseT += dt;
        b.defuser = p;
        const need = p.defuser ? ROUND.defuseKitTime : ROUND.defuseTime;
        if (p.defuseT >= need) this.defuseBomb(p);
      } else { if (b.defuser === p) b.defuser = null; p.defuseT = 0; }
    } else p.defuseT = 0;
  }

  plantBomb(p, site) {
    const b = this.bomb;
    p.inv.c4 = false; p.plantT = 0;
    switchSlot(this, p, p.bestSlot());
    b.state = 'planted'; b.site = site; b.timer = ROUND.bombTime; b.pos.copy(p.pos); b.beepT = 0; b.planter = p;
    p.money = Math.min(ECON.max, p.money + ECON.planterReward);
    this.makeBombMesh(b.pos);
    this.audio.say('Bomb has been planted.');
    this.hud?.message('炸弹已安放', 3, true);
    this.hud?.bombPlanted(this);
    this.noise(b.pos, 99999, p);
    this.teamAI.CT.plan.alert = { site, t: this.time, urgent: true, pos: b.pos.clone() };
    if (this.netRole !== 'client') this.botLearner?.recordPlant({ mapId: this.map?.id || 'sandline', site, planter: p });
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'bombPlanted', site, x: +b.pos.x.toFixed(1), y: +b.pos.y.toFixed(1), z: +b.pos.z.toFixed(1) });
  }

  defuseBomb(p) {
    const b = this.bomb;
    b.state = 'defused'; p.defuseT = 0;
    p.money = Math.min(ECON.max, p.money + ECON.defuserReward);
    this.mvp = p;
    this.audio.say('Bomb has been defused.');
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'bombDefused', pid: p.id });
    this.endRound('CT', 'defused');
  }

  makeBombMesh(pos) {
    if (this.bomb.mesh) this.scene.remove(this.bomb.mesh);
    const g = buildWorldGun('c4') || new THREE.Group();
    g.scale.setScalar(1.6);
    g.position.copy(pos).setY(pos.y + 2.2);
    g.rotation.y = Math.random() * 6;
    const led = new THREE.Mesh(_bombLedGeo, _bombLedMat);
    led.position.set(-1.5, 1.6, 0);
    led.visible = true;
    g.add(led);
    g.userData.led = led;
    this.scene.add(g);
    this.bomb.mesh = g;
  }

  updateBomb(dt) {
    const b = this.bomb;
    if (b.state === 'carried' && b.carrier && !b.carrier.inv.c4 && b.carrier.alive) {
      // 携带者手动丢弃时已在 dropWeapon 处理
    }
    if (b.state === 'dropped') {
      if (b.mesh) b.mesh.userData.led.visible = false;
      for (const p of this.players) {
        if (!p.alive || p.team !== 'T') continue;
        if (Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z) < 40 && Math.abs(p.pos.y - b.pos.y) < 70 && this.time > (b.dropTime || 0) + (b.dropper === p ? 1.5 : 0.2)) {
          p.inv.c4 = true; b.state = 'carried'; b.carrier = p;
          this.scene.remove(b.mesh); b.mesh = null;
          this.audio.play('pickup', p === this.local ? { vol: 0.28 } : { pos: p.pos, vol: 0.4, rolloff: 1.5 });
          if (p === this.local) this.hud?.message('你捡起了炸弹', 2);
          break;
        }
      }
    }
    if (b.state === 'planted') {
      b.timer -= dt;
      const frac = Math.max(0, b.timer / ROUND.bombTime);
      const interval = b.timer < 1 ? 0.06 : 0.12 + 0.88 * frac;
      b.beepT -= dt;
      if (b.beepT <= 0) {
        b.beepT = interval;
        this.audio.play('beep', { pos: b.pos, vol: 0.9, ref: 300, rolloff: 0.8 });
        if (b.mesh) b.mesh.userData.led.visible = true;
      } else if (b.mesh && b.beepT < interval * 0.6) b.mesh.userData.led.visible = false;
      if (b.timer <= 0) this.explodeBomb();
    }
  }

  explodeBomb() {
    const b = this.bomb;
    b.state = 'exploded';
    this.effects.bombExplosion(b.pos);
    this.audio.play('explosion', { vol: 1.5 });
    this.shake(b.pos, 3000, 3);
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'bombExploded', x: +b.pos.x.toFixed(1), y: +b.pos.y.toFixed(1), z: +b.pos.z.toFixed(1) });
    if (b.mesh) { this.scene.remove(b.mesh); b.mesh = null; }
    const R = 1750, sigma = R / 3;
    for (const p of this.players) {
      if (!p.alive) continue;
      const d = p.pos.distanceTo(b.pos);
      const dmg = 500 * Math.exp(-(d * d) / (2 * sigma * sigma));
      if (dmg > 1) this.applyDamage(p, b.planter, dmg, 'chest', 'c4', { armorPen: 0.5, bomb: true });
    }
    this.mvp = b.planter;
    if (this.phase === 'live') this.endRound('T', 'bomb');
  }

  // ------------------------------------------------------------------
  //  伤害与击杀
  // ------------------------------------------------------------------
  applyAimPunch(p, apP, apY, apR, flinch = 0) {
    if (!p) return;
    if (!p.aimPunch) p.aimPunch = { p: 0, y: 0, r: 0 };
    if (apP || apY || apR) {
      p.aimPunch.p = Math.max(-6, Math.min(20, p.aimPunch.p + apP));
      p.aimPunch.y = Math.max(-12, Math.min(12, p.aimPunch.y + apY));
      p.aimPunch.r = Math.max(-12, Math.min(12, p.aimPunch.r + apR));
    }
    if (flinch > 0) p.flinchT = Math.max(p.flinchT || 0, flinch);
  }

  applyDamage(victim, attacker, dmg, group, weaponId, opts = {}) {
    if (!victim.alive || this.phase === 'freeze') return;
    let pen = opts.armorPen ?? (WEAPONS[weaponId]?.pen ?? 1);
    let hp = dmg, ap = 0;
    const hadArmor = victim.armor > 0;
    const armored = hadArmor && group !== 'leg' && (group !== 'head' || victim.helmet);
    if (armored && pen < 1) {
      hp = dmg * pen;
      ap = (dmg - hp) * 0.5;
      if (ap > victim.armor) { ap = victim.armor; hp = dmg - ap * 2; }
    }
    hp = Math.max(1, Math.round(hp));
    const dealt = Math.min(victim.health, hp);
    victim.health -= hp;
    victim.armor = Math.max(0, victim.armor - Math.round(ap));
    if (attacker && attacker !== victim) {
      victim.dmgFrom.set(attacker.id, (victim.dmgFrom.get(attacker.id) || 0) + dealt);
      attacker.roundDamage += dealt;
    }
    if (!opts.dot && !opts.bomb) victim.tagMul = Math.min(victim.tagMul, group === 'leg' ? 0.6 : 0.45);
    // CS2 风格无甲高幅瞄准抖动（aimpunch）与受击硬直后仰
    let apP = 0, apY = 0, apR = 0, flinch = 0;
    if (!opts.dot && !opts.bomb && weaponId !== 'world') {
      const scale = weaponId === 'hegrenade' ? 0.55 : 1.0;
      const sgn = Math.random() < 0.5 ? -1 : 1;
      if (group === 'head' && !armored) {
        apP = (10 + Math.min(8, dealt * 0.12)) * scale;
        apY = sgn * (4 + Math.random() * 3.5) * scale;
        apR = sgn * (5 + Math.random() * 3) * scale;
      } else if (group === 'head' && armored) {
        apP = (4.2 + Math.min(3.5, dealt * 0.06)) * scale;
        apY = sgn * (1.8 + Math.random() * 1.5) * scale;
        apR = sgn * (2.5 + Math.random() * 1.5) * scale;
      } else if (!hadArmor && group !== 'leg') {
        apP = (6.5 + Math.min(7.5, dealt * 0.18)) * scale;
        apY = sgn * (3.0 + Math.min(4.0, dealt * 0.08) + Math.random() * 2.0) * scale;
        apR = sgn * (4.0 + Math.min(4.5, dealt * 0.09)) * scale;
      } else if (group === 'leg') {
        apP = 0.8 * scale;
        apY = sgn * 0.4 * scale;
        apR = sgn * 0.5 * scale;
      } else {
        apP = 0.35 * scale;
        apY = sgn * 0.15 * scale;
        apR = sgn * 0.25 * scale;
      }
      flinch = (!armored && group !== 'leg') ? 1.0 : 0.35;
      this.applyAimPunch(victim, apP, apY, apR, flinch);
    }
    // 音效
    if (group === 'head' && !opts.dot) {
      if (victim.helmet && armored) this.audio.play('dink', { pos: victim.pos.clone().setY(victim.pos.y + 64), vol: 1.0, ref: 400 });
      else this.audio.play('headshot', { pos: victim.pos.clone().setY(victim.pos.y + 64), vol: 1.0, ref: 300 });
    } else if (!opts.dot) this.audio.play('hitBody', { pos: victim.pos.clone().setY(victim.pos.y + 40), vol: victim === this.local ? 0.9 : 0.7, ref: 250 });
    if (victim === this.local) {
      this.hud?.damage(attacker ? attacker.pos : opts.point, dealt);
      if (group === 'head' && !opts.dot) this.punchLocal = (this.punchLocal || 0) + 3;
    }
    if (opts.utilityFF && attacker && attacker === this.local && victim !== attacker && victim.team === attacker.team) {
      if (this.time > (this._ffWarnAt || 0)) {
        this._ffWarnAt = this.time + 1.5;
        this.hud?.message('⚠ 你的道具误伤了队友 ' + victim.name, 1.8);
      }
    }
    const willDie = victim.health <= 0;
    const fp = this.fpPlayer();
    if (attacker && attacker === fp && victim !== attacker && victim.team !== attacker.team && !willDie && !opts.dot) {
      this.hud?.hitConfirm(group === 'head', false);
      this.audio.play(group === 'head' ? 'dink' : 'hitTick', { vol: group === 'head' ? 0.45 : 0.25 });
    }
    if (this.netRole === 'host') {
      const srcPos = attacker ? attacker.pos : opts.point;
      if (!opts.dot) {
        this.net?.emitEvent({
          kind: 'hit',
          aid: attacker?.id || 0,
          vid: victim.id,
          head: group === 'head',
          armored: !!(victim.helmet && armored),
          willDie,
          dealt,
          ff: !!opts.utilityFF,
          apP: Math.round(apP * 100) / 100,
          apY: Math.round(apY * 100) / 100,
          apR: Math.round(apR * 100) / 100,
          flinch,
          fx: srcPos ? +srcPos.x.toFixed(1) : 0,
          fy: srcPos ? +srcPos.y.toFixed(1) : 0,
          fz: srcPos ? +srcPos.z.toFixed(1) : 0,
        });
      } else if (!victim._burnEvAt || this.time >= victim._burnEvAt) {
        victim._burnEvAt = this.time + 0.45;
        this.net?.emitEvent({
          kind: 'hit',
          burn: true,
          ff: !!opts.utilityFF,
          aid: attacker?.id || 0,
          vid: victim.id,
          dealt,
          fx: srcPos ? +srcPos.x.toFixed(1) : 0,
          fy: srcPos ? +srcPos.y.toFixed(1) : 0,
          fz: srcPos ? +srcPos.z.toFixed(1) : 0,
        });
      }
    }
    victim.brain?.onDamaged(attacker);
    if (willDie) this.kill(victim, attacker, weaponId, group === 'head' && !opts.dot, !!opts.penetrated, opts);
  }

  // CS2 道具死亡掉落规则（mp_death_drop_grenade 2）：
  // 1) 手上正拿着道具（且未处于投掷切回延迟）→ 掉落手中这颗
  // 2) 最近切过/选中过的道具仍在背包内 → 掉落最近切的这颗
  // 3) 否则掉落背包里最贵的道具（同价按 高爆 > 烟雾 顺序）
  selectDeathDropGrenade(p) {
    const list = p?.inv?.grenades;
    if (!list || !list.length) return null;
    if (p.slot === 'grenade' && !p.switchBackAt && list[0]) return list[0];
    if (p.lastGrenadeId && list.includes(p.lastGrenadeId)) return p.lastGrenadeId;
    const NADE_PRIORITY = { incgrenade: 5, molotov: 4, hegrenade: 3, smokegrenade: 2, flashbang: 1 };
    let best = list[0];
    let bestPrice = WEAPONS[best]?.price || 0;
    let bestPri = NADE_PRIORITY[best] || 0;
    for (let i = 1; i < list.length; i++) {
      const id = list[i];
      const price = WEAPONS[id]?.price || 0;
      const pri = NADE_PRIORITY[id] || 0;
      if (price > bestPrice || (price === bestPrice && pri > bestPri)) {
        best = id; bestPrice = price; bestPri = pri;
      }
    }
    return best;
  }

  kill(victim, attacker, weaponId, headshot, wallbang, opts = {}) {
    victim.alive = false; victim.health = 0; victim.deaths++;
    victim.plantT = 0; victim.defuseT = 0;
    if (victim.model) {
      const dir = opts.dir;
      if (dir) {
        const f = new THREE.Vector3(-Math.sin(victim.yaw), 0, -Math.cos(victim.yaw));
        victim.model.deathDir = f.dot(dir) > 0 ? -1 : 1;
      } else victim.model.deathDir = 1;
      victim.model.root.visible = true;
    }
    this.effects.bloodPool(victim.pos.clone().add(new THREE.Vector3(-Math.sin(victim.yaw), 0, -Math.cos(victim.yaw)).multiplyScalar(victim.model?.deathDir === -1 ? -26 : 26)), this.world);
    // 掉落武器（主武器优先，否则手枪）+ CS2 规则掉落 1 颗投掷物
    const drop = victim.inv.primary || victim.inv.secondary;
    if (drop) this.spawnDropped(drop, victim.pos.clone().setY(victim.pos.y + 40), new THREE.Vector3((Math.random() - 0.5) * 80, 60, (Math.random() - 0.5) * 80));
    const dropNade = this.selectDeathDropGrenade(victim);
    if (dropNade) {
      const a = Math.random() * Math.PI * 2;
      this.spawnDropped({ id: dropNade }, victim.pos.clone().setY(victim.pos.y + 34), new THREE.Vector3(Math.cos(a) * 70, 70, Math.sin(a) * 70));
    }
    victim.inv.primary = null; victim.inv.secondary = null;
    if (victim.inv.c4) this.dropBomb(victim);
    victim.armor = 0; victim.helmet = false; victim.defuser = false; victim.inv.grenades = []; victim.lastGrenadeId = null;

    let assister = null;
    for (const [id, d] of victim.dmgFrom) {
      if (attacker && id === attacker.id) continue;
      const q = this.players.find(p => p.id === id);
      if (q && q.team !== victim.team && d >= 41) { q.assists++; q.score += 1; assister = q; break; }
    }
    if (!assister && victim.flashedBy && this.time - victim.flashedBy.t < 3 && victim.flashedBy.p !== attacker) { victim.flashedBy.p.assists++; assister = victim.flashedBy.p; }
    const blind = !!(attacker && this.time < attacker.flashUntil - 0.5);
    if (attacker && attacker !== victim) {
      if (attacker.team === victim.team) { if (this.map?.mode !== 'aim') attacker.money = Math.max(0, attacker.money - 300); attacker.kills--; }
      else {
        attacker.kills++; attacker.roundKills++; attacker.score += 2;
        const isAim = this.map?.mode === 'aim';
        const reward = isAim ? 0 : (WEAPONS[weaponId]?.reward ?? 300);
        if (!isAim) attacker.money = Math.min(ECON.max, attacker.money + reward);
        const card = {
          seq: attacker.roundCards.length + 1,
          hs: !!headshot,
          wb: !!wallbang,
          blind,
          knife: WEAPONS[weaponId]?.slot === 'knife',
          nade: weaponId === 'hegrenade' || weaponId === 'molotov' || weaponId === 'incgrenade',
          weapon: weaponId,
          victim: victim.name,
          at: this.time,
        };
        attacker.roundCards.push(card);
        if (!isAim && attacker === this.local) this.hud?.moneyPopup(reward, WEAPONS[weaponId]?.name || '');
        if (attacker === this.fpPlayer()) {
          this.audio.play(headshot ? 'killHeadshot' : 'killConfirm', { vol: headshot ? 0.88 : 0.80 });
          this.hud?.hitConfirm(headshot, true);
          this.hud?.onKillCard(attacker, card);
        }
      }
    }
    const wLabel = attacker?.weaponLabelFor ? attacker.weaponLabelFor(weaponId) : (WEAPONS[weaponId]?.name || weaponId);
    this.hud?.killfeed({ attacker, victim, weapon: weaponId, weaponLabel: wLabel, headshot, wallbang, assister, blind });
    if (victim === this.local) this.hud?.died(attacker, weaponId, headshot, wLabel);
    this.teamAI[victim.team]?.onTeammateKilled?.(victim, attacker);
    attacker?.brain?.onKilledEnemy?.(victim, weaponId, headshot);
    if (this.netRole !== 'client') {
      this.botLearner?.recordKill({
        mapId: this.map?.id || 'sandline',
        attacker,
        victim,
        roundElapsed: this.time - (this.roundStartTime || 0),
        map: this.map,
        weaponId,
        headshot,
      });
    }
    if (this.netRole === 'host') {
      const lastCard = attacker && attacker !== victim && attacker.team !== victim.team ? attacker.roundCards[attacker.roundCards.length - 1] : null;
      this.net?.emitEvent({
        kind: 'kill',
        aid: attacker?.id || 0,
        vid: victim.id,
        asid: assister?.id || 0,
        weapon: weaponId,
        wLabel,
        hs: !!headshot,
        wb: !!wallbang,
        blind,
        reward: WEAPONS[weaponId]?.reward ?? 300,
        card: lastCard || null,
        deathDir: victim.model?.deathDir || 1,
      });
    }
    if (attacker && attacker.isBot && attacker.team !== victim.team && Math.random() < 0.35) this.radio(attacker, ['Enemy down.', 'Got him!', 'Target neutralized.'][Math.floor(Math.random() * 3)]);
    this.checkRoundEnd();
  }

  addFlashAssist(victim, thrower) {
    victim.flashedBy = { p: thrower, t: this.time };
    if (thrower?.isBot && this.netRole !== 'client') {
      this.botLearner?.recordBehavior?.('utility', 0.8);
    }
  }

  checkRoundEnd() {
    if (this.phase !== 'live') return;
    const totalT = this.players.filter(p => p.team === 'T').length;
    const totalCT = this.players.filter(p => p.team === 'CT').length;
    if (totalT === 0 || totalCT === 0) return; // 单方跑图练习模式不自动结算
    const aliveT = this.players.filter(p => p.alive && p.team === 'T').length;
    const aliveCT = this.players.filter(p => p.alive && p.team === 'CT').length;
    if (aliveCT === 0) this.endRound('T', 'elim');
    else if (aliveT === 0 && this.bomb.state !== 'planted') this.endRound('CT', 'elim');
  }

  endRound(winner, reason) {
    if (this.phase !== 'live') return;
    const isAim = this.map?.mode === 'aim';
    this.phase = 'over';
    this.phaseT = isAim ? 3.5 : ROUND.endDelay;
    this.scores[winner]++;
    const loser = other(winner);
    if (!isAim) {
      const winAmt = reason === 'bomb' ? ECON.winBomb : reason === 'defused' ? ECON.winDefuse : reason === 'time' ? ECON.winTime : ECON.winElim;
      const lossAmt = ECON.lossBonus[Math.min(this.lossStreak[loser], 4)];
      for (const p of this.players) {
        if (p.team !== 'CT' && p.team !== 'T') continue;
        if (p.team === winner) p.money += winAmt;
        else {
          let amt = lossAmt;
          if (p.team === 'T' && this.bomb.state === 'planted' || p.team === 'T' && this.bomb.state === 'defused') amt += ECON.plantTeamBonus;
          // CS 规则：时间耗尽时存活的 T 无失败奖励
          if (reason === 'time' && p.team === 'T' && p.alive) amt = 0;
          p.money += amt;
        }
        p.money = Math.min(ECON.max, p.money);
      }
      this.lossStreak[loser] = Math.min(this.lossStreak[loser] + 1, 4);
      this.lossStreak[winner] = Math.max(0, this.lossStreak[winner] - 1);
    }
    if (!this.mvp) {
      const cands = this.players.filter(p => p.team === winner).sort((a, b) => b.roundKills - a.roundKills || b.roundDamage - a.roundDamage);
      this.mvp = cands[0];
    }
    if (this.mvp) this.mvp.mvps++;
    this.history.push(winner);
    (this.reasons || (this.reasons = [])).push(winner + ':' + reason);
    this.audio.play(winner === 'CT' ? 'winCT' : 'winT', { vol: 0.45 });
    if (!isAim) {
      setTimeout(() => this.audio.say(winner === 'CT' ? 'Counter-terrorists win.' : 'Terrorists win.'), reason === 'bomb' || reason === 'defused' ? 1700 : 300);
    }
    const total = this.scores.T + this.scores.CT;
    if (isAim) {
      if (this.scores.T >= this.winRounds || this.scores.CT >= this.winRounds) { this.matchOver = true; this.phaseT = 6; }
    } else {
      if (this.scores.T >= this.winRounds || this.scores.CT >= this.winRounds || total >= this.halfRounds * 2) { this.matchOver = true; this.phaseT = 8; }
      else if (total === this.halfRounds) this.phaseT = ROUND.endDelay + 2;
    }
    this.hud?.roundEnd(this, winner, reason, this.mvp);
    if (this.netRole !== 'client') {
      this.botLearner?.recordRoundEnd({
        mapId: this.map?.id || 'sandline',
        winner,
        reason,
        players: this.players,
        tTacticId: this.teamAI.T.plan?.tacticId ?? null,
        ctFormation: this.teamAI.CT.plan?.formation ?? null,
        difficulty: this.difficulty || 'normal',
      });
    }
    if (this.netRole === 'host') {
      this.net?.emitEvent({ kind: 'roundEnd', winner, reason, mvpId: this.mvp?.id || 0, scores: this.scores, history: this.history, matchOver: this.matchOver });
    }
  }

  // 下回合保底金钱（按 CS2 规则：输掉本回合时能拿到的最少收入；时间耗尽仍存活的 T 没有失败补偿）
  minNextMoney(p) {
    if (!p || (p.team !== 'CT' && p.team !== 'T')) return 0;
    if (this.phase === 'over' || this.phase === 'gameover') return p.money;
    const streak = Math.min(this.lossStreak?.[p.team] || 0, 4);
    let loss = ECON.lossBonus[streak];
    if (p.team === 'T' && this.bomb.state === 'planted') loss += ECON.plantTeamBonus;
    else if (p.team === 'T' && p.alive) loss = 0;
    return Math.min(ECON.max, p.money + loss);
  }

  // ------------------------------------------------------------------
  //  联机兼容动作请求包装（客机即时发送至房主并在本地预响应，单机/房主直接执行）
  // ------------------------------------------------------------------
  requestBuy(p, id) {
    if (this.netRole === 'client' && p === this.local) {
      this.net?.sendAction({ kind: 'buy', id });
      return true;
    }
    const ok = this.buy(p, id);
    if (ok && this.netRole === 'host' && p.isRemote) this.net?.syncRemotePurchases(p);
    return ok;
  }
  requestRefund(p, idx) {
    if (this.netRole === 'client' && p === this.local) {
      this.net?.sendAction({ kind: 'refund', idx });
      return true;
    }
    const entry = (p.roundPurchases || [])[idx];
    const ok = this.refund(p, entry);
    if (ok && this.netRole === 'host' && p.isRemote) this.net?.syncRemotePurchases(p);
    return ok;
  }
  requestRefundAll(p) {
    if (this.netRole === 'client' && p === this.local) {
      this.net?.sendAction({ kind: 'refundAll' });
      return true;
    }
    const list = p.roundPurchases || [];
    for (let i = list.length - 1; i >= 0; i--) this.refund(p, list[i]);
    if (this.netRole === 'host' && p.isRemote) this.net?.syncRemotePurchases(p);
    return true;
  }
  requestSlot(p, slot) {
    if (this.netRole === 'client' && p === this.local) {
      const ok = switchSlot(this, p, slot);
      if (ok) this.net?.sendAction({ kind: 'slot', slot });
      return ok;
    }
    return switchSlot(this, p, slot);
  }
  requestGrenade(p, nadeKind) {
    if (this.netRole === 'client' && p === this.local) {
      const ok = switchGrenade(this, p, nadeKind);
      if (ok) this.net?.sendAction({ kind: 'nade', nadeKind });
      return ok;
    }
    return switchGrenade(this, p, nadeKind);
  }
  requestDrop(p) {
    if (this.netRole === 'client' && p === this.local) {
      this.net?.sendAction({ kind: 'drop' });
      return;
    }
    this.dropActive(p);
  }
  requestUse(p) {
    if (this.netRole === 'client' && p === this.local) {
      this.net?.sendAction({ kind: 'use' });
      return true;
    }
    return this.useKey(p);
  }
  onGrenadeDetonate(id, pos, team, thrower) {
    if (this.netRole === 'host') {
      this.net?.emitEvent({ kind: 'detonate', id, x: +pos.x.toFixed(1), y: +pos.y.toFixed(1), z: +pos.z.toFixed(1), team, tid: thrower?.id || 0 });
    }
  }
  // ------------------------------------------------------------------
  //  购买
  // ------------------------------------------------------------------
  canBuy(p) {
    if (this.map?.mode === 'aim') return false;
    return !!p && p.alive && (p.team === 'CT' || p.team === 'T') && (this.phase === 'freeze' || (this.phase === 'live' && this.time < this.buyUntil)) && this.map.inBuyZone(p.team, p.pos);
  }
  canTakeGrenade(p, id) {
    const w = WEAPONS[id];
    if (!w || w.slot !== 'grenade') return false;
    if (p.inv.grenades.length >= GRENADE_LIMIT) return false;
    // CS2 规则：燃烧瓶与燃烧弹互斥，最多只能携带其中 1 颗
    if ((id === 'molotov' || id === 'incgrenade') && (p.inv.grenades.includes('molotov') || p.inv.grenades.includes('incgrenade'))) return false;
    return p.inv.grenades.filter(g => g === id).length < (w.max || 1);
  }
  buy(p, id, quiet = false) {
    if (!this.canBuy(p)) return false;
    const w = WEAPONS[id], gr = GEAR[id];
    const log = (entry) => (p.roundPurchases || (p.roundPurchases = [])).push(entry);
    if (gr) {
      const prevArmor = p.armor, prevHelmet = p.helmet;
      let paid = 0;
      if (id === 'vest') { if (p.armor >= 100 || p.money < gr.price) return false; paid = gr.price; p.armor = 100; }
      else if (id === 'vesthelm') {
        if (p.armor >= 100 && p.helmet) return false;
        const price = p.armor >= 100 ? 350 : gr.price;
        if (p.money < price) return false;
        paid = price; p.armor = 100; p.helmet = true;
      } else if (id === 'defuser') { if (this.map?.mode === 'aim' || p.team !== 'CT' || p.defuser || p.money < gr.price) return false; paid = gr.price; p.defuser = true; }
      p.money -= paid;
      log({ id, price: paid, kind: 'gear', prevArmor, prevHelmet });
      return true;
    }
    const crossTeamGun = this.map?.mode === 'aim' && w && (w.slot === 'primary' || w.slot === 'secondary');
    if (!w || (!crossTeamGun && w.team !== 'both' && w.team !== p.team) || p.money < w.price) return false;
    if (w.slot === 'grenade') {
      if (!this.canTakeGrenade(p, id)) return false;
      p.money -= w.price; p.inv.grenades.push(id);
      log({ id, price: w.price, kind: 'grenade' });
    } else {
      const cur = p.inv[w.slot];
      if (cur && cur.id === id) return false;
      p.money -= w.price;
      let prevDrop = null;
      if (cur) {
        this.spawnDropped(cur, p.eyePos(new THREE.Vector3()).setY(p.pos.y + 40), p.forward(new THREE.Vector3()).multiplyScalar(120));
        prevDrop = this.dropped[this.dropped.length - 1] || null;
        if (prevDrop) prevDrop.dropper = p;
      }
      const item = makeItem(id, p.skinFor(id));
      p.inv[w.slot] = item;
      log({ id, price: w.price, kind: 'weapon', slot: w.slot, item, prevDrop, prevSlot: p.slot });
      p.slot = null; switchSlot(this, p, w.slot);
    }
    return true;
  }

  // CS2 本回合购买撤回（全额退款）：仅限购买区 + 购买时间内，且物品仍在身上未被使用/丢弃/损耗
  canRefund(p, entry) {
    if (!entry || !this.canBuy(p)) return false;
    if (this.netRole === 'client' && '_clientOk' in entry) return !!entry._clientOk;
    const list = p.roundPurchases || [];
    if (entry.kind === 'weapon') return p.inv[entry.slot] === entry.item;
    if (entry.kind === 'grenade') return p.inv.grenades.includes(entry.id);
    if (entry.id === 'defuser') return p.defuser;
    // 护甲需满耐久；先买防弹衣后又补头盔时，须先撤回头盔
    if (entry.id === 'vest') return p.armor >= 100 && !list.some(e => e.id === 'vesthelm' && list.indexOf(e) > list.indexOf(entry));
    if (entry.id === 'vesthelm') return p.armor >= 100 && p.helmet;
    return false;
  }
  refund(p, entry) {
    if (!this.canRefund(p, entry)) return false;
    const list = p.roundPurchases;
    if (entry.kind === 'weapon') {
      const pd = entry.prevDrop;
      const pdIdx = pd ? this.dropped.indexOf(pd) : -1;
      if (pdIdx >= 0) {
        // 把买新枪时丢在脚边的旧武器收回手中
        this.scene.remove(pd.mesh);
        this.dropped.splice(pdIdx, 1);
        p.inv[entry.slot] = pd.item;
      } else p.inv[entry.slot] = null;
      const back = p.inv[entry.slot] ? entry.slot : (entry.prevSlot && p.has(entry.prevSlot) ? entry.prevSlot : p.bestSlot());
      p.slot = null; switchSlot(this, p, back);
    } else if (entry.kind === 'grenade') {
      const g = p.inv.grenades;
      g.splice(g.lastIndexOf(entry.id), 1);
      if (p.lastGrenadeId && !g.includes(p.lastGrenadeId)) p.lastGrenadeId = null;
      if (p.slot === 'grenade' && !g.length) { p.slot = null; switchSlot(this, p, p.bestSlot()); }
    } else if (entry.id === 'defuser') p.defuser = false;
    else { p.armor = entry.prevArmor; p.helmet = entry.prevHelmet; }
    p.money = Math.min(ECON.max, p.money + entry.price);
    list.splice(list.indexOf(entry), 1);
    return true;
  }

  // ------------------------------------------------------------------
  //  掉落 / 拾取
  // ------------------------------------------------------------------
  spawnDropped(item, pos, vel) {
    const isNade = WEAPONS[item.id]?.slot === 'grenade';
    const mesh = buildWorldGun(item.id, item.skin || 'vanilla');
    if (!mesh) return;
    mesh.scale.setScalar(isNade ? 1.3 : 1.0);
    if (isNade) mesh.rotation.set(0, Math.random() * 6, 0);
    else mesh.rotation.set(0, Math.random() * 6, Math.PI / 2);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.dropped.push({ item, mesh, pos: pos.clone(), vel: vel.clone(), t: 0, settled: false, nade: isNade });
  }

  dropBomb(p) {
    const b = this.bomb;
    p.inv.c4 = false;
    b.state = 'dropped'; b.carrier = null; b.dropTime = this.time; b.dropper = p;
    const h = this.world.raycast(p.pos.x, p.pos.y + 20, p.pos.z, 0, -1, 0, 400);
    b.pos.set(p.pos.x, h ? p.pos.y + 20 - h.t : p.pos.y, p.pos.z);
    this.makeBombMesh(b.pos);
    if (p.team === this.local.team) this.hud?.message(p === this.local ? '你丢下了炸弹' : `${p.name} 丢下了炸弹`, 2);
  }

  dropActive(p) {
    if (!p.alive) return;
    if (p.slot === 'c4' && p.inv.c4) { this.dropBomb(p); switchSlot(this, p, p.bestSlot()); return; }
    if (p.slot === 'grenade' && p.inv.grenades.length && !p.pinPulled) {
      const gid = p.inv.grenades.shift();
      const f = p.forward(new THREE.Vector3());
      this.spawnDropped({ id: gid }, p.eyePos(new THREE.Vector3()).addScaledVector(f, 10), f.multiplyScalar(220).add(p.vel));
      this.dropped[this.dropped.length - 1].dropper = p;
      if (p.inv.grenades.length) { p.lastGrenadeId = p.inv.grenades[0]; p.drawUntil = this.time + 0.3; this.onSwitch(p, true); }
      else { p.lastGrenadeId = null; p.slot = null; switchSlot(this, p, p.bestSlot()); }
      return;
    }
    if (p.slot !== 'primary' && p.slot !== 'secondary') return;
    const it = p.inv[p.slot]; if (!it) return;
    p.inv[p.slot] = null;
    const f = p.forward(new THREE.Vector3());
    this.spawnDropped(it, p.eyePos(new THREE.Vector3()).addScaledVector(f, 10), f.multiplyScalar(260).add(p.vel));
    this.dropped[this.dropped.length - 1].dropper = p;
    p.slot = null;
    switchSlot(this, p, p.bestSlot());
  }

  updateDropped(dt) {
    for (const d of this.dropped) {
      d.t += dt;
      if (!d.settled) {
        d.vel.y -= 800 * dt;
        const step = d.vel.clone().multiplyScalar(dt);
        const len = step.length();
        if (len > 0) {
          const dir = step.clone().divideScalar(len);
          const h = this.world.raycast(d.pos.x, d.pos.y, d.pos.z, dir.x, dir.y, dir.z, len + 3);
          if (h) {
            d.pos.addScaledVector(dir, Math.max(0, h.t - 3));
            if (h.ny > 0.7) { d.settled = true; d.pos.y += 0.5; }
            else { if (h.nx) d.vel.x *= -0.3; if (h.nz) d.vel.z *= -0.3; if (h.ny) d.vel.y *= -0.3; }
          } else d.pos.add(step);
        }
        d.mesh.position.copy(d.pos);
      }
    }
    // 自动拾取（对应槽位为空 / 投掷物未满时，走过即捡，与 CS2 一致）
    for (const p of this.players) {
      if (!p.alive) continue;
      for (let i = this.dropped.length - 1; i >= 0; i--) {
        const d = this.dropped[i];
        const w = WEAPONS[d.item.id];
        if (!w) continue;
        if (d.dropper === p && d.t < 1.2) continue;
        if (w.slot === 'grenade') { if (!this.canTakeGrenade(p, d.item.id)) continue; }
        else if (p.inv[w.slot]) continue;
        if (Math.hypot(p.pos.x - d.pos.x, p.pos.z - d.pos.z) < 44 && Math.abs(p.pos.y + 20 - d.pos.y) < 70) this.pickupDropped(p, i);
      }
    }
  }

  pickupDropped(p, i) {
    const d = this.dropped[i];
    if (!d) return false;
    const w = WEAPONS[d.item.id];
    if (!w) return false;
    if (w.slot === 'grenade') {
      if (!this.canTakeGrenade(p, d.item.id)) {
        if (p === this.local) this.hud?.message('投掷物已满，无法拾取', 1.2);
        return false;
      }
      p.inv.grenades.push(d.item.id);
      this.scene.remove(d.mesh);
      this.dropped.splice(i, 1);
      this.audio.play('pickup', p === this.local ? { vol: 0.28 } : { pos: p.pos, vol: 0.4, rolloff: 1.5 });
      if (p === this.local) this.hud?.showSlots();
      return true;
    }
    const cur = p.inv[w.slot];
    if (cur) {
      this.spawnDropped(cur, p.eyePos(new THREE.Vector3()).setY(p.pos.y + 40), p.forward(new THREE.Vector3()).multiplyScalar(100));
      this.dropped[this.dropped.length - 1].dropper = p;
    }
    p.inv[w.slot] = d.item;
    this.scene.remove(d.mesh);
    this.dropped.splice(this.dropped.indexOf(d), 1);
    this.audio.play('pickup', p === this.local ? { vol: 0.28 } : { pos: p.pos, vol: 0.4, rolloff: 1.5 });
    if (w.slot === 'primary' && (p.slot !== 'primary' || cur) || p.slot === w.slot) { p.slot = null; switchSlot(this, p, w.slot); }
    if (p === this.local) this.hud?.showSlots();
    return true;
  }

  // 准星指向的地面物品（按角度+距离综合评分；脚边物品放宽判定，不必精确低头对准）
  lookDropped(p) {
    if (!p || !p.alive || !this.dropped.length) return -1;
    const ex = p.pos.x, ey = p.pos.y + p.eye, ez = p.pos.z;
    const cp = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
    let best = -1, bestScore = -Infinity;
    for (let i = 0; i < this.dropped.length; i++) {
      const d = this.dropped[i];
      const vx = d.pos.x - ex, vy = d.pos.y + 3 - ey, vz = d.pos.z - ez;
      const dist = Math.hypot(vx, vy, vz);
      const horiz = Math.hypot(d.pos.x - ex, d.pos.z - ez);
      if (dist > 150 || Math.abs(d.pos.y - p.pos.y) > 80) continue;
      const dot = (vx * fx + vy * fy + vz * fz) / Math.max(1e-3, dist);
      // 脚下 40 单位内只要不是背对即可捡；更远则需大致朝向（约 ±35°）
      if (horiz > 40 && dot < 0.82) continue;
      if (horiz <= 40 && dot < -0.2) continue;
      const score = dot * 2 - dist / 150;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  // ---------------- 交互式 CS2 3D 门（回合重置 / E 键开关 / 机器人自动开门 / 枪击与雷炸破碎）----------------
  resetDoors() {
    const doors = this.world?.doors;
    if (!doors || !doors.length) return;
    for (let i = 0; i < doors.length; i++) doors[i].reset();
    if (this.map) this.map._doorDirty = true;
  }

  toggleDoor(door, actor = null) {
    if (!door || door.broken) return false;
    door.targetOpen = door.targetOpen > 0.5 ? 0 : 1;
    const pos = { x: door.x, y: door.y + door.h * 0.5, z: door.z };
    this.audio?.play?.('doorOpen', { pos, vol: 0.55 });
    this.noise(pos, 520, actor);
    return true;
  }

  damageDoor(door, amount, impactPos = null, attacker = null) {
    if (!door || door.broken || !door.breakable || !(amount > 0)) return false;
    door.hp -= amount;
    if (door.hp <= 0) {
      door.hp = 0;
      door.broken = true;
      door.updateVisual();
      if (this.map) this.map._doorDirty = true;
      const pos = impactPos || { x: door.x, y: door.y + door.h * 0.5, z: door.z };
      this.audio?.play?.('doorBreak', { pos, vol: 0.9 });
      this.effects?.impact?.(pos, { nx: 0, ny: 1, nz: 0 }, door.physMat || 'wood');
      this.noise(pos, 950, attacker);
      return true;
    }
    return false;
  }

  updateDoors(dt) {
    const doors = this.world?.doors;
    if (!doors || !doors.length) return;
    const step = dt / 0.26;
    for (let i = 0; i < doors.length; i++) {
      const door = doors[i];
      if (door.broken) continue;
      // 机器人靠近闭合门（<82u）自动推开，绝不卡死在 Squeaky / B 双门 / 锅炉房等通道
      if (door.targetOpen < 0.5 && this.phase === 'live' && this.time >= (door._botOpenCD || 0)) {
        for (let pi = 0; pi < this.players.length; pi++) {
          const p = this.players[pi];
          if (!p.alive || !p.isBot) continue;
          if (Math.abs(p.pos.y - door.y) > 72) continue;
          const dx = p.pos.x - door.x, dz = p.pos.z - door.z;
          if (dx * dx + dz * dz < 82 * 82) {
            door._botOpenCD = this.time + 1.2;
            this.toggleDoor(door, p);
            break;
          }
        }
      }
      if (door.openFrac !== door.targetOpen) {
        if (door.openFrac < door.targetOpen) door.openFrac = Math.min(door.targetOpen, door.openFrac + step);
        else door.openFrac = Math.max(door.targetOpen, door.openFrac - step);
        door.updateVisual();
        if (this.map) this.map._doorDirty = true;
      }
    }
  }

  lookDoor(p) {
    const doors = this.world?.doors;
    if (!p || !p.alive || !doors || !doors.length) return null;
    const ex = p.pos.x, ey = p.pos.y + p.eye, ez = p.pos.z;
    const cp = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.broken) continue;
      const vx = d.x - ex, vy = (d.y + d.h * 0.45) - ey, vz = d.z - ez;
      const dist = Math.hypot(vx, vy, vz);
      const horiz = Math.hypot(vx, vz);
      if (horiz > 120 || dist > 145 || Math.abs(p.pos.y - d.y) > 76) continue;
      const dot = (vx * fx + vy * fy + vz * fz) / Math.max(1e-3, dist);
      if (horiz > 64 && dot < 0.62) continue;
      if (horiz <= 64 && dot < 0.15) continue;
      const score = dot * 2 - dist / 140;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }

  // 按 E：开门/关门 或 拾取/交换准星指向/脚边的武器与投掷物
  useKey(p) {
    if (!p || !p.alive) return false;
    // CT 靠近已安放炸弹时 E 用于拆弹，T 携包在包点内时 E 用于下包，均不触发开门或拾取
    if (p.team === 'CT' && this.bomb.state === 'planted' && p.pos.distanceTo(this.bomb.pos) < 72) return false;
    if (p.team === 'T' && p.inv.c4 && this.phase === 'live' && this.map.inSite(p.pos)) return false;
    const door = this.lookDoor(p);
    if (door) return this.toggleDoor(door, p);
    const i = this.lookDropped(p);
    return i >= 0 ? this.pickupDropped(p, i) : false;
  }

  // ------------------------------------------------------------------
  //  事件钩子（音效 / 视觉）
  // ------------------------------------------------------------------
  onShot(p, w, end) {
    const fp = this.fpPlayer();
    const isFP = p === fp;
    if (isFP) {
      const ga = GUN_AUDIO[w.id] || { fp: 0.75 };
      this.audio.play(w.sound, { vol: ga.fp, jitter: 0.04 });
      this.vm?.fire();
    } else {
      // 按武器可闻距离精确控制衰减：消音 USP/M4A1-S 几十米外就听不到，AWP 全图可闻；越远高频越少（空气吸收）
      const ga = GUN_AUDIO[w.id] || { range: 3500, echo: 0 };
      const refPos = fp ? fp.pos : this.local.pos;
      const d = p.pos.distanceTo(refPos);
      if (d < ga.range) {
        const k = d / ga.range;
        const vol = Math.pow(1 - k, 1.35) * (w.silenced ? 0.75 : 1.15) + 0.03;
        const muffle = k > 0.12 ? Math.max(700, 16000 * Math.pow(1 - k, 2.2)) : 0;
        this.audio.play(w.sound, { pos: p.eyePos(_shotEye), vol, jitter: 0.05, ref: 1e5, rolloff: 0.0001, range: ga.range, muffle });
        if (ga.echo > 0 && d > 900) {
          this.audio.play('farEcho', { pos: p.eyePos(_shotEye), vol: ga.echo * Math.min(1, 0.4 + k) * (1 - k * 0.6), ref: 1e5, rolloff: 0.0001, range: ga.range, delay: 0.04 + d / 34000, muffle: 1600 });
        }
      }
    }
    // 枪口位置
    let muzzle;
    if (isFP && this.getLocalMuzzle) {
      muzzle = this.getLocalMuzzle();
    } else {
      p.eyePos(_shotMuz);
      _shotMuz.x += Math.cos(p.yaw) * 6; _shotMuz.y -= 10; _shotMuz.z -= Math.sin(p.yaw) * 6;
      p.forward(_shotFwd);
      _shotMuz.addScaledVector(_shotFwd, 26);
      muzzle = _shotMuz;
    }
    if (!isFP) this.effects.muzzle(muzzle, w.silenced);
    else if (!w.silenced) this.effects.flashLight(p.eyePos(_shotEye), 8000, 0.04);
    p.tracerCount = (p.tracerCount || 0) + 1;
    if (end && w.tracer && (p.tracerCount % w.tracer === 0 || w.tracer === 1)) this.effects.tracer(muzzle, end);
    this.noise(p.pos, w.silenced ? 500 : Math.min(3200, (GUN_AUDIO[w.id]?.range || 2600) * 0.7), p);
    if (isFP && p.zoom === 0) this.shakeAmt = Math.min(1, this.shakeAmt + (w.dmg > 60 ? 0.5 : 0.05));
    if (this.netRole === 'host') {
      this.net?.emitEvent({
        kind: 'shot',
        pid: p.id,
        wid: w.id,
        ex: end ? +end.x.toFixed(1) : null,
        ey: end ? +end.y.toFixed(1) : null,
        ez: end ? +end.z.toFixed(1) : null,
      });
    }
  }
  onSwitch(p, sameWeapon = false) {
    if (p === this.fpPlayer()) {
      const id = p.activeId();
      if (this.vm) {
        this.vm._previewing = false;
        this.vm.setTeam(p.team);
        if (sameWeapon) this.vm.id = null;
        this.vm.setWeapon(id, true, p.activeFinish());
      }
      if (this.phase) {
        const w = id ? WEAPONS[id] : null;
        if (w?.slot === 'knife') this.playKnifeDraw(w.model);
        else this.audio.play('draw', { vol: w?.slot === 'grenade' || w?.slot === 'c4' ? 0.14 : 0.22, jitter: 0.05 });
      }
    }
  }
  playKnifeDraw(model) {
    // 拔刀出鞘的金属滑擦；蝴蝶刀/爪子刀额外带锁扣轻响
    this.audio.play('knifeDraw', { vol: 0.2, jitter: 0.05 });
    if (model === 'butterfly') {
      this.audio.play('knifeClick', { vol: 0.16, delay: 0.16 });
      this.audio.play('knifeClick', { vol: 0.18, rate: 1.08, delay: 0.36 });
    } else if (model === 'karambit' || model === 'skeleton') {
      this.audio.play('knifeClick', { vol: 0.12, rate: 0.9, delay: 0.32 });
    }
  }
  playKnifeInspect(p) {
    const w = p?.activeWeapon();
    if (!w || w.slot !== 'knife') return;
    if (w.model === 'butterfly') {
      this.audio.play('knifeClick', { vol: 0.15, delay: 0.18 });
      this.audio.play('knifeClick', { vol: 0.15, rate: 1.06, delay: 0.7 });
      this.audio.play('knifeClick', { vol: 0.17, rate: 0.96, delay: 1.3 });
    } else if (w.model === 'karambit' || w.model === 'skeleton') {
      this.audio.play('knifeSpin', { vol: 0.12 });
      this.audio.play('knifeSpin', { vol: 0.1, rate: 1.1, delay: 0.55 });
    } else {
      this.audio.play('knifeSpin', { vol: 0.1, rate: 0.9 });
    }
  }
  equipKnife(p, knifeId, finish) {
    if (!WEAPONS[knifeId] || WEAPONS[knifeId].slot !== 'knife') return;
    p.knifeId = knifeId;
    p.knifeFinish = finish || p.knifeFinish || 'vanilla';
    if (p.alive) {
      if (p.slot !== 'knife') switchSlot(this, p, 'knife');
      else { p.drawUntil = this.time + 0.4; this.onSwitch(p, true); }
    } else if (p === this.local && this.vm) {
      this.vm.finish = p.knifeFinish;
    }
  }
  equipWeaponSkin(p, weaponId, skinId, applyAll = false) {
    if (!p) return;
    if (applyAll) {
      for (const wid of SKIN_WEAPONS) p.weaponSkins[wid] = skinId;
    } else if (WEAPONS[weaponId]) {
      p.weaponSkins[weaponId] = skinId;
    }
    if (p.inv.primary && (applyAll || p.inv.primary.id === weaponId)) p.inv.primary.skin = p.skinFor(p.inv.primary.id);
    if (p.inv.secondary && (applyAll || p.inv.secondary.id === weaponId)) p.inv.secondary.skin = p.skinFor(p.inv.secondary.id);
    if (p === this.local && p.alive) {
      const targetId = weaponId || p.inv.primary?.id || p.inv.secondary?.id;
      if (p.inv.primary?.id === targetId) {
        if (p.slot !== 'primary') switchSlot(this, p, 'primary');
        else { p.drawUntil = this.time + 0.35; this.onSwitch(p, true); }
      } else if (p.inv.secondary?.id === targetId) {
        if (p.slot !== 'secondary') switchSlot(this, p, 'secondary');
        else { p.drawUntil = this.time + 0.35; this.onSwitch(p, true); }
      } else if (targetId && WEAPONS[targetId] && this.vm) {
        // 军械库实时试穿预览：即使当前回合未购买该枪，也可在右下角手持检视红皮效果，关面板自动还原
        this.vm._previewing = true;
        this.vm.id = null;
        this.vm.setWeapon(targetId, true, p.skinFor(targetId));
      }
    }
  }
  restoreViewWeapon() {
    const p = this.local;
    if (!p || !this.vm || !this.vm._previewing) return;
    this.vm._previewing = false;
    this.vm.id = null;
    this.vm.setWeapon(p.activeId(), false, p.activeFinish());
  }
  onReload(p, w) {
    const isFP = p === this.fpPlayer();
    const o = isFP ? { vol: 0.32 } : { pos: p.pos, vol: 0.55, ref: 120, rolloff: 1.5 };
    this.audio.play('magOut', { ...o, delay: w.reload * 0.18 });
    this.audio.play('magIn', { ...o, delay: w.reload * 0.6 });
    this.audio.play('bolt', { ...o, delay: w.reload * 0.82 });
    if (isFP) this.vm?.reload(w.reload);
    else if (Math.random() < 0.3 && (this.local?.team === 'CT' || this.local?.team === 'T') && p.team === this.local.team) this.radio(p, 'Reloading!');
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'reload', pid: p.id, wid: w.id });
  }
  onZoom(p) {
    if (!p) return;
    const fp = this.fpPlayer();
    if (p === fp) {
      this.audio.play('zoom', { vol: 0.26, jitter: 0.03 });
    } else {
      const refPos = fp ? fp.pos : this.local?.pos;
      const range = 1600;
      const d = refPos ? p.pos.distanceTo(refPos) : 0;
      if (d < range) {
        const k = d / range;
        const vol = Math.pow(1 - k, 1.45) * 0.92 + 0.06;
        const muffle = k > 0.25 ? Math.max(1200, 14000 * Math.pow(1 - k, 1.8)) : 0;
        this.audio.play('zoom', { pos: p.eyePos(_shotEye), vol, jitter: 0.04, ref: 1e5, rolloff: 0.0001, range, muffle });
      }
    }
    if (this.netRole === 'host') {
      this.net?.emitEvent({ kind: 'zoom', pid: p.id, zoom: p.zoom || 0 });
    }
  }
  onKnife(p, heavy) {
    if (p === this.fpPlayer()) { this.vm?.knife(heavy); this.audio.play('whoosh', { vol: 0.6, jitter: 0.2 }); }
    else this.audio.play('whoosh', { pos: p.pos, vol: 0.6 });
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'knife', pid: p.id, heavy: !!heavy });
  }
  onPin(p) {
    this.audio.play('pin', p === this.fpPlayer() ? { vol: 0.5 } : { pos: p.pos, vol: 0.5 });
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'pin', pid: p.id });
  }
  onThrow(p) {
    const isFP = p === this.fpPlayer();
    if (isFP) this.vm?.throwAnim();
    this.audio.play('whoosh', isFP ? { vol: 0.4 } : { pos: p.pos, vol: 0.5 });
    if (this.netRole === 'host') this.net?.emitEvent({ kind: 'throw', pid: p.id });
  }

  noise(pos, radius, src) {
    if (this.netRole === 'client') return;
    for (const p of this.players) {
      if (!p.isBot || !p.alive || p === src || !p.brain) continue;
      if (p.pos.distanceTo(pos) < radius) p.brain.onNoise(pos, src);
    }
  }
  smokeBlocks(a, b) { return this.grenades.smokes.some(s => s.blocks(a, b)); }
  shake(pos, radius, amt) {
    const d = this.local.pos.distanceTo(pos);
    if (d < radius) this.shakeAmt = Math.min(2, this.shakeAmt + amt * (1 - d / radius));
  }
  radio(p, text) {
    if (!p || !text || p.team !== this.local.team || this.radioCooldown > 0) return;
    this.radioCooldown = 1.2;
    this.hud?.radio(p, text);
    this.audio.play('radio', { vol: 0.25 });
  }
}

export const _m = MOVE;
