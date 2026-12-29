// ======================================================================
//  HUD：CS2 风格布局（左下血甲 / 右下弹药 / 顶部比分计时 / 雷达 / 击杀信息）
// ======================================================================
import { WEAPONS, GEAR, BUY_MENU, TEAM_NAME, TEAM_NAME_AIM, AIM_WEAPON_POOLS, ROUND, KNIFE_LIST, KNIFE_FINISHES, SKIN_WEAPONS, GUN_SKINS, DEFAULT_WEAPON_SKINS, weaponSkinLabel } from './config.js';
const teamLabel = (g, t) => ((g?.map?.mode === 'aim' ? TEAM_NAME_AIM[t] : TEAM_NAME[t]) || t);

const $ = (sel, root = document) => root.querySelector(sel);
const isWinBrowser = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '');
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
function bindCloseTap(el, fn) {
  if (!el) return;
  let tx = 0, ty = 0, tid = null, moved = false, lastTap = 0;
  const run = () => {
    const now = performance.now();
    if (now - lastTap < 400) return;
    lastTap = now;
    fn();
  };
  el.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0]; if (!t) return;
    tid = t.identifier; tx = t.clientX; ty = t.clientY; moved = false;
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === tid && Math.hypot(t.clientX - tx, t.clientY - ty) > 16) moved = true;
    }
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === tid) {
        tid = null;
        if (!moved) { if (e.cancelable) e.preventDefault(); run(); }
      }
    }
  }, { passive: false });
  el.addEventListener('click', (e) => { e.preventDefault(); run(); });
}

const ICON = {
  health: '<svg viewBox="0 0 24 24"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill="currentColor"/></svg>',
  armor: '<svg viewBox="0 0 24 24"><path d="M12 2 3 6v6c0 5 4 9 9 10 5-1 9-5 9-10V6z" fill="currentColor"/></svg>',
  helmet: '<svg viewBox="0 0 24 24"><path d="M12 3C7 3 3 7 3 12v3h18v-3c0-5-4-9-9-9zM2 16h20v3H2z" fill="currentColor"/></svg>',
  kit: '<svg viewBox="0 0 24 24"><path d="M4 7h16v12H4zM9 4h6v3H9z" fill="currentColor"/></svg>',
  bomb: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="11" rx="1" fill="currentColor"/><rect x="6" y="9" width="7" height="3" fill="#300"/><path d="M15 9h4v2h-4zm0 3h4v2h-4z" fill="#300"/></svg>',
  skull: '<svg viewBox="0 0 24 24"><path d="M12 2a9 9 0 0 0-9 9c0 3 1.5 5 3.5 6.3V21h11v-3.7C19.5 16 21 14 21 11a9 9 0 0 0-9-9zM8.5 13a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm7 0a2 2 0 1 1 0-4 2 2 0 0 1 0 4z" fill="currentColor"/></svg>',
  hs: '<svg viewBox="0 0 24 24" class="hs"><circle cx="12" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 1v5M12 12v5M4 9h5M15 9h5" stroke="currentColor" stroke-width="2"/></svg>',
  wall: '<svg viewBox="0 0 24 24" class="wb"><path d="M3 4h7v4H3zm9 0h9v4h-9zM3 10h4v4H3zm6 0h8v4H9zm10 0h2v4h-2zM3 16h7v4H3zm9 0h9v4h-9z" fill="currentColor" opacity=".8"/><path d="M1 12h22" stroke="#ff5" stroke-width="2"/></svg>',
  blind: '<svg viewBox="0 0 24 24" class="bl"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 21 21 3" stroke="currentColor" stroke-width="2"/></svg>',
  cardSkull: '<svg viewBox="0 0 32 36"><path d="M16 4C9.4 4 4.5 9 4.5 15.4c0 4.1 2 7.4 5.2 9.4V30h4v-3.2h4.6V30h4v-5.2c3.2-2 5.2-5.3 5.2-9.4C27.5 9 22.6 4 16 4zm-4.5 14.2a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4zm9 0a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4zM16 18.5l2.1 3.5h-4.2L16 18.5z" fill="currentColor"/></svg>',
  cardSkullHs: '<svg viewBox="0 0 32 36"><path d="M16 0.8l1.6 4.2 4.4-1.8-2.4 3.8L24 8.2l-3.8 2.2M16 0.8l-1.6 4.2L10 3.2l2.4 3.8L8 8.2l3.8 2.2" stroke="#ffd55a" stroke-width="1.5" fill="none"/><path d="M16 5.2C9.7 5.2 5 10 5 16c0 3.9 1.9 7 5 8.9V30h3.8v-3h4.4v3H22v-5.1c3.1-1.9 5-5 5-8.9 0-6-4.7-10.8-11-10.8zm-4.3 13.5a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2zm8.6 0a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2zM16 19l2 3.3h-4L16 19z" fill="currentColor"/><circle cx="16" cy="10.4" r="2.2" fill="#ff3b30"/><path d="M9 10.4h14M16 4.2v12" stroke="#ffe066" stroke-width="1.5"/></svg>',
};

// 击杀栏武器剪影（原创简约侧视轮廓，枪口朝右指向被击杀者）
const WSIL = {
  pistol: 'M6 5h26v6H20l-3 8h-6l2-8H6z',
  pistolLong: 'M3 6h22v5H15l-3 8H7l2-8H3zM25 7h18v3H25z',
  deagle: 'M4 4h32v7H20l-3 9h-7l2-9H4z',
  smgCompact: 'M8 5h24v6h-7v6h-5v-6h-2l-3 7h-5l2-7H8zM32 7h8v2h-8z',
  smg: 'M2 7h8V5h24v6h-8v7h-4v-7h-3l-2 6h-5l2-6H2zM34 7h10v2H34z',
  rifleT2: 'M1 8l9-3h20v7h-7l1 7h-5l-1-7h-3l-2 5h-5l1-5H1zM30 7h22v2H30z',
  bullpup: 'M3 6h34v6h-9l-2 6h-5l1-6h-6l1 6h-5l-1-6H3zM10 3h18v3H10zM37 7h12v2H37z',
  ak: 'M1 9l8-4h21v6h-5c1 3 2 6 4 8l-5 1c-2-3-3-6-3-9h-3l-2 5h-5l1-5H1zM30 6h24v2H30z',
  m4: 'M1 6h9V5h22v6h-6l1 8h-5l-1-8h-3l-2 5h-5l1-5H1zM14 3h12v2H14zM32 7h22v2H32z',
  m4s: 'M1 6h9V5h20v6h-6l1 8h-5l-1-8h-3l-2 5h-5l1-5H1zM14 3h12v2H14zM30 6h28v4H30z',
  scout: 'M1 8l10-3h20v5h-9l-3 6h-5l2-6H1zM12 1h16v3H12zM31 7h29v2H31z',
  awp: 'M1 6h12V5h20v7h-8l-3 7h-6l2-7H1zM11 0h22v4H11zM33 7h29v3H33z',
  knife: 'M2 8h18v5H2zM20 7h4v7h-4zM24 8h18l12 3-12 2H24z',
  he: 'M6 7h14v12H6zM10 2h6v5h-6zM16 3h6v2h-6z',
  flash: 'M8 5h10v14H8zM9 2h8v3H9zM18 3h5v2h-5z',
  smoke: 'M7 5h12v14H7zM9 2h8v3H9zM19 3h5v2h-5z',
  molotov: 'M9 9h8v11H9zM11 3h4v6h-4zM12 0h2v3h-2z',
  inc: 'M8 5h10v14H8zM9 2h8v3H9zM18 3h5v2h-5z',
  c4: 'M3 5h30v12H3zM6 8h10v4H6zM19 8h4v2h-4zM25 8h4v2h-4z',
};
function weaponIcon(id) {
  const w = WEAPONS[id];
  let key = w?.model;
  if (w?.slot === 'knife') key = 'knife';
  if (id === 'c4') key = 'c4';
  const d = WSIL[key] || (w?.slot === 'secondary' ? WSIL.pistol : w?.slot === 'primary' ? WSIL.m4 : null);
  return d ? `<svg class="wsil" viewBox="0 0 62 21"><path d="${d}" fill="currentColor"/></svg>` : '';
}

const REASON = {
  elim: { CT: '所有恐怖分子已被消灭', T: '所有反恐精英已被消灭' },
  bomb: { T: '目标已摧毁' }, defused: { CT: '炸弹已被拆除' }, time: { CT: '时间耗尽，目标已保住' },
};

export class HUD {
  constructor(game, settings) {
    this.game = game; this.settings = settings;
    this.root = $('#hud');
    this.build();
    this.feed = [];
    this.msgT = 0;
    this.slotShowT = 0;
    this.dmgInd = [];
  }

  build() {
    const r = this.root;
    r.innerHTML = '';
    // 顶部比分
    this.top = h('div', 'topbar');
    this.top.innerHTML = `
      <div class="team-alive ct" id="alive-ct"></div>
      <div class="score ct"><span id="score-ct">0</span></div>
      <div class="timer"><span id="timer">1:55</span><div id="bomb-ico" class="bomb-ico hidden">${ICON.bomb}</div></div>
      <div class="score t"><span id="score-t">0</span></div>
      <div class="team-alive t" id="alive-t"></div>`;
    r.appendChild(this.top);
    this.roundLbl = h('div', 'round-lbl', ''); r.appendChild(this.roundLbl);
    this.netBadge = h('div', 'net-badge hidden', ''); r.appendChild(this.netBadge);
    // 左上角雷达 + 实时缩放倍率按钮 (− / 倍率 / +，亦可用 [ / ] 键调节)
    this.radarWrap = h('div', 'radar');
    this.radar = h('canvas'); this.radar.width = 230; this.radar.height = 230;
    this.radarWrap.appendChild(this.radar);
    this.radarCtrl = h('div', 'radar-zoom', `<button type="button" data-rz="-0.15" title="缩小雷达 [">−</button><span id="rz-val">0.9×</span><button type="button" data-rz="0.15" title="放大雷达 ]">+</button>`);
    this.radarWrap.appendChild(this.radarCtrl);
    this.radarCtrl.querySelectorAll('button').forEach(btn => {
      const trigger = (ev) => { ev.preventDefault(); ev.stopPropagation(); this.adjustRadarZoom(+btn.dataset.rz); };
      btn.addEventListener('pointerdown', trigger);
    });
    r.appendChild(this.radarWrap);
    this.loc = h('div', 'location', ''); r.appendChild(this.loc);
    this.money = h('div', 'money', '$800'); r.appendChild(this.money);
    this.moneyMin = h('div', 'money-min', ''); r.appendChild(this.moneyMin);
    this.buyIco = h('div', 'buyzone hidden', '🛒 购买区 <b>B</b>'); r.appendChild(this.buyIco);
    // 击杀信息
    this.killfeedEl = h('div', 'killfeed'); r.appendChild(this.killfeedEl);
    // 左下：血量护甲
    this.vitals = h('div', 'vitals');
    this.vitals.innerHTML = `
      <div class="vital hp"><i>${ICON.health}</i><span id="hp">100</span><div class="bar"><b id="hp-bar"></b></div></div>
      <div class="vital ar"><i id="ar-ico">${ICON.armor}</i><span id="ar">0</span><div class="bar"><b id="ar-bar"></b></div></div>
      <div class="kit hidden" id="kit-ico">${ICON.kit}</div>`;
    r.appendChild(this.vitals);
    // 右下：弹药
    this.ammo = h('div', 'ammo');
    this.ammo.innerHTML = `<div class="wname" id="wname"></div><div class="nums"><span id="mag">30</span><span class="sep">/</span><span id="res">90</span></div><div class="nades" id="nades"></div>`;
    r.appendChild(this.ammo);
    // 武器栏
    this.slots = h('div', 'slots'); r.appendChild(this.slots);
    // 准星与命中/击杀反馈叉标
    this.cross = h('canvas', 'crosshair'); this.cross.width = 80; this.cross.height = 80; r.appendChild(this.cross);
    this.hitmark = h('div', 'hitmark', '<i></i><i></i><i></i><i></i>'); r.appendChild(this.hitmark);
    // CS2 底部中央击杀卡牌组（每杀一人发一张五边形战术骷髅卡牌 + 连杀横幅反馈）
    this.killCardsWrap = h('div', 'killcards-wrap');
    this.killToast = h('div', 'kill-toast');
    this.killCardsEl = h('div', 'killcards');
    this.killCardsWrap.append(this.killToast, this.killCardsEl);
    r.appendChild(this.killCardsWrap);
    // 伤害指示器
    this.dmgWrap = h('div', 'dmg-wrap'); r.appendChild(this.dmgWrap);
    // 中央消息 / 进度条
    this.msg = h('div', 'msg'); r.appendChild(this.msg);
    this.prog = h('div', 'progress hidden', '<div class="lbl"></div><div class="track"><b></b></div>'); r.appendChild(this.prog);
    this.hint = h('div', 'hint'); r.appendChild(this.hint);
    this.tid = h('div', 'tid'); r.appendChild(this.tid);
    // 回合结束横幅
    this.banner = h('div', 'banner hidden'); r.appendChild(this.banner);
    // 无线电
    this.radioEl = h('div', 'radio-log'); r.appendChild(this.radioEl);
    // 死亡面板
    this.deathEl = h('div', 'death hidden'); r.appendChild(this.deathEl);
    this.specEl = h('div', 'spec hidden'); r.appendChild(this.specEl);
    // 金钱增加提示
    this.moneyPop = h('div', 'money-pop'); r.appendChild(this.moneyPop);
    // 计分板
    this.board = h('div', 'scoreboard hidden'); r.appendChild(this.board);
    // 全图总览（Tab 放大雷达 / M 大地图）
    this.overview = h('div', 'overview hidden');
    this.overviewCv = h('canvas'); this.overview.appendChild(this.overviewCv);
    this.overviewTitle = h('div', 'ov-title', ''); this.overview.appendChild(this.overviewTitle);
    r.appendChild(this.overview);
    this.ovMode = '';
    this.mapOpen = false;
    // 购买菜单
    this.buyEl = h('div', 'buymenu hidden'); r.appendChild(this.buyEl);
    this.buyCat = -1;
    // 刀具菜单
    this.knifeEl = h('div', 'knifemenu hidden'); r.appendChild(this.knifeEl);
    // 缓存全部高频 DOM 引用，避免每帧 querySelector 与重复重排
    this.el = {
      bombIco: $('#bomb-ico', r), timer: $('#timer', r), scoreCt: $('#score-ct', r), scoreT: $('#score-t', r),
      aliveCt: $('#alive-ct', r), aliveT: $('#alive-t', r),
      hp: $('#hp', r), hpWrap: $('#hp', r).parentElement, hpBar: $('#hp-bar', r),
      ar: $('#ar', r), arIco: $('#ar-ico', r), arBar: $('#ar-bar', r), kitIco: $('#kit-ico', r),
      wname: $('#wname', r), mag: $('#mag', r), res: $('#res', r), nades: $('#nades', r),
      progLbl: $('.lbl', this.prog), progBar: $('b', this.prog),
      rzVal: $('#rz-val', this.radarCtrl),
      radarCtx: this.radar.getContext('2d'), crossCtx: this.cross.getContext('2d'),
    };
    this._dc = {};
    this._crossKey = '';
    this._hitT = 0;
    this._toastT = 0;
    this._cardOwnerId = -1;
    this._cardCount = -1;
    this._radarFallback = { pos: { x: 2304, y: 0, z: 2304 }, yaw: 0, alive: false, team: 'SPEC' };
  }

  _txt(key, node, val) { const s = String(val); if (this._dc[key] !== s) { this._dc[key] = s; node.textContent = s; } }
  _html(key, node, val) { if (this._dc[key] !== val) { this._dc[key] = val; node.innerHTML = val; } }
  _cls(key, node, cls, on) { const b = !!on; if (this._dc[key] !== b) { this._dc[key] = b; node.classList.toggle(cls, b); } }
  _sty(key, node, prop, val) { if (this._dc[key] !== val) { this._dc[key] = val; node.style[prop] = val; } }

  // ------------------------------------------------------------------
  update(dt, view) {
    const g = this.game, me = g.local, E = this.el;
    if (!me) return;
    const isSpecViewer = me.team === 'SPEC';
    const canSeeAll = !!view.canSeeAll || isSpecViewer;
    const activeSpec = (!me.alive && view.specMode !== 'free' && view.spectating?.alive) ? view.spectating : null;
    const target = me.alive ? me : activeSpec;
    if (view.freePos) {
      this._radarFallback.pos.x = view.freePos.x;
      this._radarFallback.pos.y = view.freePos.y;
      this._radarFallback.pos.z = view.freePos.z;
      this._radarFallback.yaw = view.freeYaw || 0;
    }
    const radarTarget = target || this._radarFallback;
    // 计时
    let clock = g.phase === 'freeze' ? g.phaseT : g.roundClock;
    const planted = g.bomb.state === 'planted';
    this._cls('bIco', E.bombIco, 'hidden', !planted);
    this._cls('tmHid', E.timer, 'hidden', planted);
    if (planted) {
      const op = (Math.sin(g.time * (8 + (40 - g.bomb.timer) * 0.6)) > 0) ? '1' : '0.45';
      this._sty('bOp', E.bombIco, 'opacity', op);
    }
    clock = Math.max(0, Math.ceil(clock));
    this._txt('tmTxt', E.timer, `${Math.floor(clock / 60)}:${String(clock % 60).padStart(2, '0')}`);
    this._cls('tmLow', E.timer, 'low', g.phase === 'live' && clock <= 10);
    this._cls('tmFrz', E.timer, 'freeze', g.phase === 'freeze');
    this._txt('scCt', E.scoreCt, g.scores.CT);
    this._txt('scT', E.scoreT, g.scores.T);
    const isAim = g.map?.mode === 'aim';
    const aimGunName = isAim && g.aimRoundWeapon && WEAPONS[g.aimRoundWeapon] ? ` · ${WEAPONS[g.aimRoundWeapon].name}` : '';
    const rndTxt = isAim
      ? `第 ${g.round} 回合 · 先赢 ${g.winRounds} 局${aimGunName}` + ((g.scores.CT === (g.winRounds - 1) || g.scores.T === (g.winRounds - 1)) ? ' · 赛点' : '')
      : `第 ${g.round} 回合` + (g.round === g.halfRounds ? ' · 上半场最后一回合' : g.scores.CT === (g.winRounds - 1) || g.scores.T === (g.winRounds - 1) ? ' · 赛点' : '');
    this._txt('rnd', this.roundLbl, rndTxt);
    const netInfo = g.netStatusText ? g.netStatusText() : '';
    this._cls('netHid', this.netBadge, 'hidden', !netInfo);
    if (netInfo) this._txt('netTxt', this.netBadge, netInfo);
    if (E.rzVal) this._txt('rzLbl', E.rzVal, `${(+this.settings.radarZoom || 0.9).toFixed(2).replace(/\.?0+$/, '')}×`);
    for (let ti = 0; ti < 2; ti++) {
      const team = ti === 0 ? 'CT' : 'T';
      const el = ti === 0 ? E.aliveCt : E.aliveT;
      let key = '';
      for (let i = 0; i < g.players.length; i++) {
        const p = g.players[i]; if (p.team !== team) continue;
        key += (p.alive ? '1' : '0') + (p === me ? 'm' : '') + (p.inv.c4 ? 'b' : '');
      }
      if (this._dc['alv' + team] !== key) {
        this._dc['alv' + team] = key;
        const ps = g.players.filter(p => p.team === team);
        el.innerHTML = ps.map(p => `<div class="av ${p.alive ? '' : 'dead'} ${p === me ? 'me' : ''}" title="${p.name}">${p.alive ? p.name[0] : ICON.skull}</div>`).join('');
      }
    }
    // 血甲 / 弹药（自由视角与待命观战隐藏左下血甲与右下弹药框）
    this._cls('vitH', this.vitals, 'hidden', !target);
    this._cls('ammH', this.ammo, 'hidden', !target);
    if (target) {
      const hp = Math.max(0, target.health);
      this._txt('hp', E.hp, hp);
      this._sty('hpW', E.hpBar, 'width', hp + '%');
      this._cls('hpL', E.hpWrap, 'low', target.health <= 25);
      this._txt('ar', E.ar, target.armor);
      this._sty('arW', E.arBar, 'width', target.armor + '%');
      this._html('arIco', E.arIco, target.helmet ? ICON.helmet : ICON.armor);
      this._cls('kit', E.kitIco, 'hidden', !target.defuser);
    }
    // 金钱与位置（单挑模式无经济系统）
    this._cls('monH', this.money, 'hidden', isAim || (isSpecViewer && !target));
    this._cls('monMinH', this.moneyMin, 'hidden', isAim || isSpecViewer);
    if (target) {
      if (!isAim) {
        this._txt('mon', this.money, '$' + (isSpecViewer ? target.money : me.money));
        if (!isSpecViewer) this._html('monMin', this.moneyMin, `下回合最低 <b>$${g.minNextMoney(me)}</b>`);
      }
      const inBuy = !isAim && me.alive && g.canBuy(me);
      this._cls('inBuy', this.buyIco, 'hidden', !inBuy);
      this._txt('loc', this.loc, target.alive ? g.map.areaName(target.pos.x, target.pos.z, target.pos.y) : '');
      // 弹药
      const w = target.activeWeapon(), it = target.activeItem();
      const wLabel = w ? (target.activeLabel ? target.activeLabel() : w.name) : '';
      this._txt('wn', E.wname, wLabel);
      if (it && w.mag) {
        this._txt('mag', E.mag, it.mag);
        this._txt('res', E.res, it.reserve);
        this._cls('noam', this.ammo, 'noammo', false);
        this._cls('magL', E.mag, 'low', it.mag <= Math.ceil(w.mag * 0.2));
      } else {
        this._cls('noam', this.ammo, 'noammo', true);
      }
      const nades = target.inv.grenades;
      const nkey = (nades.length ? nades.join(',') : '') + (target.inv.c4 ? '|c4' : '');
      if (this._dc.nkey !== nkey) {
        this._dc.nkey = nkey;
        E.nades.innerHTML = nades.map(n => `<span class="nade ${n}">${WEAPONS[n].name.slice(0, 2)}</span>`).join('') + (target.inv.c4 ? `<span class="nade c4">${ICON.bomb}</span>` : '');
      }
    } else {
      if (!isAim && !isSpecViewer) {
        this._txt('mon', this.money, '$' + me.money);
        this._html('monMin', this.moneyMin, `下回合最低 <b>$${g.minNextMoney(me)}</b>`);
      }
      this._cls('inBuy', this.buyIco, 'hidden', true);
      this._txt('loc', this.loc, view.freePos ? g.map.areaName(view.freePos.x, view.freePos.z, view.freePos.y) : '');
      this._cls('noam', this.ammo, 'noammo', true);
    }
    // 武器栏
    if (this.slotShowT > -1) {
      this.slotShowT -= dt;
      const sop = this.slotShowT > 0 ? String(Math.min(1, +(this.slotShowT * 2).toFixed(2))) : '0';
      this._sty('sop', this.slots, 'opacity', sop);
    }
    // 进度条
    const plantingOrDefusing = me.alive && (me.plantT > 0 || me.defuseT > 0);
    this._cls('progH', this.prog, 'hidden', !plantingOrDefusing);
    if (plantingOrDefusing) {
      const need = me.plantT > 0 ? ROUND.plantTime : (me.defuser ? ROUND.defuseKitTime : ROUND.defuseTime);
      const t = me.plantT > 0 ? me.plantT : me.defuseT;
      this._txt('progL', E.progLbl, me.plantT > 0 ? '正在安放 C4' : (me.defuser ? '正在拆除（拆弹器）' : '正在拆除炸弹'));
      E.progBar.style.width = Math.min(100, t / need * 100) + '%';
    }
    // 提示（触屏模式自适应触控文案；每 0.5s 刷新一次 classList 缓存避免每帧读取 DOM）
    this._touchChkT = (this._touchChkT || 0) - dt;
    if (this._touchChkT <= 0) {
      this._touchChkT = 0.5;
      this._isTouch = document.body.classList.contains('touch-mode');
    }
    const isTouch = !!this._isTouch;
    let hint = '';
    if (me.alive) {
      if (me.slot === 'c4' && g.phase === 'live') hint = g.map.inSite(me.pos) ? (isTouch ? '按住右侧 <b>安放C4</b> 或 <b>开火</b> 下包' : '按住 <b>E</b> 或 <b>左键</b> 安放炸弹') : '前往 <b>A</b> 或 <b>B</b> 包点安放炸弹';
      else if (me.team === 'CT' && planted && me.pos.distanceTo(g.bomb.pos) < 72 && me.defuseT === 0) hint = isTouch ? '按住右侧 <b>拆包</b> 按钮拆除炸弹' : '按住 <b>E</b> 拆除炸弹';
      else if (me.inv.c4 && g.phase === 'live' && g.map.inSite(me.pos)) hint = isTouch ? '按住 <b>安放C4</b> 下包' : '按住 <b>E</b> 安放炸弹 · 或按 <b>5</b> 切换 C4';
      else if (g.phase === 'freeze' && isAim && g.aimRoundWeapon && WEAPONS[g.aimRoundWeapon]) hint = `本回合：<b>${AIM_WEAPON_POOLS[g.aimRoundCat]?.label || ''} · ${WEAPONS[g.aimRoundWeapon].name}</b>${isTouch ? ' · 点击 <b>🛒</b> 换红皮/名刀' : ' · 按 <b>K</b> 更换武器红皮与 CS2 刀具'}`;
      else if (g.phase === 'freeze' && !isAim && g.round <= 1 && g.phaseT > ROUND.freeze - 6) hint = isTouch ? '点击左下 <b>🛒 商店</b> 买枪与换红皮/刀' : '按 <b>B</b> 购买武器 · 按 <b>K</b> 更换武器红皮与 CS2 刀具';
      if (!hint) {
        this._lookT = (this._lookT || 0) - dt;
        if (this._lookT <= 0) {
          this._lookT = 0.08;
          this._lookDoor = g.lookDoor ? g.lookDoor(me) : null;
          this._lookIdx = (!this._lookDoor && g.lookDropped) ? g.lookDropped(me) : -1;
        }
        if (this._lookDoor && !this._lookDoor.broken) {
          const openNow = this._lookDoor.targetOpen > 0.5;
          const lbl = this._lookDoor.label && this._lookDoor.label !== '门' ? ` ${this._lookDoor.label}` : '';
          hint = isTouch
            ? (openNow ? `点击 <b>🚪 关门</b>${lbl}` : `点击 <b>🚪 开门</b>${lbl}`)
            : (openNow ? `按 <b>E</b> 关门${lbl}` : `按 <b>E</b> 开门${lbl}`);
        } else {
          const d = this._lookIdx >= 0 ? g.dropped[this._lookIdx] : null;
          if (d) {
            const lbl = WEAPONS[d.item.id]?.slot === 'grenade' ? WEAPONS[d.item.id].name : (me.weaponLabelFor ? me.weaponLabelFor(d.item.id) : WEAPONS[d.item.id]?.name);
            const nm = d.item.skin && d.item.skin !== 'vanilla' && WEAPONS[d.item.id]?.slot !== 'grenade' ? weaponSkinLabel(d.item.id, d.item.skin) : lbl;
            hint = isTouch ? `点击 <b>🖐 拾取</b> ${nm}` : `按 <b>E</b> 拾取 ${nm}`;
          }
        }
      }
    }
    this._html('hint', this.hint, hint);
    // CS2 竞技模式：准星只显示队友名字；全知观战者（自由观战席 / 单机）可查看所有玩家信息
    const viewerTeam = (target || me).team;
    const tp = view.targetId && (canSeeAll || view.targetId.team === viewerTeam) ? view.targetId : null;
    const tpAlly = !!(tp && tp.team === viewerTeam);
    const tidCls = 'tid' + (tp ? (tpAlly ? ' ally ' + tp.team.toLowerCase() : ' enemy ' + tp.team.toLowerCase()) : '');
    if (this._dc.tidCls !== tidCls) { this._dc.tidCls = tidCls; this.tid.className = tidCls; }
    this._html('tidH', this.tid, tp ? (tpAlly ? `队友：${tp.name} <small>${tp.health} HP</small>` : `敌人：${tp.name} <small>${tp.health} HP</small>`) : '');
    // 消息
    if (this.msgT > -1) {
      this.msgT -= dt;
      const mop = this.msgT > 0 ? String(Math.min(1, +(this.msgT * 2).toFixed(2))) : '0';
      this._sty('mop', this.msg, 'opacity', mop);
    }
    // 伤害指示器
    if (this.dmgInd.length) {
      const baseAng = Math.atan2(-Math.sin(me.yaw), -Math.cos(me.yaw));
      for (let i = this.dmgInd.length - 1; i >= 0; i--) {
        const d = this.dmgInd[i]; d.t -= dt;
        if (d.t <= 0) { d.el.remove(); this.dmgInd.splice(i, 1); continue; }
        const ang = Math.atan2(d.pos.x - me.pos.x, d.pos.z - me.pos.z) - baseAng;
        d.el.style.transform = `rotate(${-ang}rad)`;
        d.el.style.opacity = Math.min(1, d.t);
      }
    }
    // 击杀信息过期
    if (this.feed.length) {
      const now = performance.now();
      let hasGone = false;
      for (const f of this.feed) {
        if (now - f.t > (f.mine ? 9000 : 6000) && !f.gone) { f.gone = true; f.el.classList.add('out'); setTimeout(() => f.el.remove(), 400); }
        if (f.gone && now - f.t >= 12000) hasGone = true;
      }
      if (hasGone) this.feed = this.feed.filter(f => !f.gone || now - f.t < 12000);
    }
    // 雷达（转向时约 30Hz 刷新，大幅减少 Mac/iPad/Windows 2D Canvas 纹理重传与合成压力）
    this._radarT = (this._radarT || 0) - dt;
    this._radarTurnT = (this._radarTurnT || 0) - dt;
    const radarTurning = this.settings.radarRotate !== false && Math.abs(radarTarget.yaw - (this._lastRadarYaw ?? radarTarget.yaw)) > 0.004 && this._radarTurnT <= 0;
    if (radarTurning || this._radarT <= 0) {
      this._lastRadarYaw = radarTarget.yaw;
      this._radarTurnT = isWinBrowser ? 0.045 : 0.032;
      this._radarT = isWinBrowser ? (this.settings.quality === 'low' ? 0.08 : 0.065) : (this.settings.quality === 'low' ? 0.065 : 0.048);
      this.drawRadar(radarTarget, view);
    }
    this.drawCrosshair(radarTarget, view);
    // 命中叉标与底部中央 CS2 击杀卡牌同步更新
    if (this._hitT > 0) {
      this._hitT -= dt;
      if (this._hitT <= 0) this.hitmark.className = 'hitmark';
    }
    if (this._toastT > 0) {
      this._toastT -= dt;
      if (this._toastT <= 0) this.killToast.classList.remove('on', 'on2');
    }
    this.syncKillCards(target || me, false);
    // CS2 观战卡片（第一视角 / 第三人称 / 自由视角 / X-Ray 透视）
    const isSpec = !me.alive;
    this._cls('specH', this.specEl, 'hidden', !isSpec);
    if (isSpec) {
      const mode = view.specMode || 'first';
      let specCls = 'spec';
      let specHtml = '';
      if (mode === 'free') {
        specCls = 'spec free';
        const area = view.freePos ? g.map.areaName(view.freePos.x, view.freePos.z, view.freePos.y) : '';
        const xBadge = view.specXray ? `<span class="sp-x">透视开</span>` : '';
        const hintTxt = isTouch ? '左摇杆飞行 · 右侧划屏转向' : 'WASD 飞行 · E/Q 升降 · Shift 慢速 · 空格 切回观战 · X 透视';
        specHtml = `<div class="sp-row"><span class="sp-mode">自由视角</span>${area ? `<span class="sp-area">${area}</span>` : ''}${xBadge}</div><small>${hintTxt}</small>`;
      } else if (activeSpec) {
        const tLow = activeSpec.team.toLowerCase();
        specCls = `spec ${tLow}`;
        const modeTxt = mode === 'third' ? '第三人称' : '第一视角';
        const swName = activeSpec.activeLabel ? activeSpec.activeLabel() : (activeSpec.activeWeapon()?.name || '');
        const xBadge = view.specXray ? `<span class="sp-x">透视开</span>` : '';
        const canSwitchMode = view.canSwitchSpecMode !== undefined ? !!view.canSwitchSpecMode : canSeeAll;
        const hintHtml = isTouch ? '' : (canSwitchMode
          ? `<small>左/右键 切换玩家 · 1-9 直选 · 空格 切视角${canSeeAll ? ' · X 透视' : ''}</small>`
          : `<small>左/右键 切换队友 · 1-9 直选</small>`);
        specHtml = `<div class="sp-row"><span class="sp-mode">${modeTxt}</span><b class="${tLow}">${activeSpec.name}</b><span class="sp-kd">${activeSpec.kills}/${activeSpec.assists}/${activeSpec.deaths}</span>${isAim ? '' : `<span class="sp-mon">$${activeSpec.money}</span>`}<span class="sp-hp">${activeSpec.health} HP</span>${swName ? `<span class="sp-wpn">${swName}</span>` : ''}${xBadge}</div>${hintHtml}`;
      } else {
        specHtml = '<div class="sp-row"><span class="sp-mode">观战中</span><span>等待下一回合…</span></div>';
      }
      if (this._dc.specCls !== specCls) { this._dc.specCls = specCls; this.specEl.className = specCls; }
      this._html('specT', this.specEl, specHtml);
    }
    if (this.board.classList.contains('show')) {
      this._sbT = (this._sbT || 0) - dt;
      if (this._sbT <= 0) { this._sbT = 0.25; this.renderBoard(); }
    }
    if (this.ovMode) {
      this._ovT = (this._ovT || 0) - dt;
      if (this._ovT <= 0) { this._ovT = 1 / 40; this.drawOverview(radarTarget, view); }
    }
    if (!this.buyEl.classList.contains('hidden')) this.renderBuyMoney();
  }

  setRadarZoom(val) {
    const z = Math.max(0.45, Math.min(2.2, +(+val).toFixed(2)));
    this.settings.radarZoom = z;
    this.onSaveSettings?.();
    this._radarT = 0;
    const target = this.game.fpPlayer?.() || this.game.local;
    if (target) this.drawRadar(target, {});
    if (this.el?.rzVal) this._txt('rzLbl', this.el.rzVal, `${z.toFixed(2).replace(/\.?0+$/, '')}×`);
    return z;
  }

  adjustRadarZoom(delta) {
    const cur = +(this.settings.radarZoom || 0.9);
    const z = this.setRadarZoom(cur + delta);
    this.message(`雷达缩放：${z.toFixed(2).replace(/\.?0+$/, '')}×`, 0.9);
    return z;
  }

  drawRadar(target, view) {
    const g = this.game, me = g.local;
    const c = this.radar, ctx = this.el?.radarCtx || c.getContext('2d');
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    const layerKey = g.map.radarLayerKey ? g.map.radarLayerKey(target.pos.y) : '';
    const radarKey = g.map.id + (layerKey ? ':' + layerKey : '');
    if (!this.radarImg || this._radarMapId !== radarKey) {
      this.radarImg = g.map.renderRadar(8, target.pos.y);
      this._radarMapId = radarKey;
    }
    const zoom = +(this.settings.radarZoom || 0.9);
    const worldSize = g.map.worldSize || (g.map.W || 72) * (g.map.C || 64);
    const ppu = 0.082 * zoom; // 每世界单位对应的雷达像素（0.5× 全图 ~ 2.0× 近战特写）
    const drawSize = worldSize * ppu;
    ctx.save();
    ctx.fillStyle = 'rgba(10,12,14,0.74)'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    const rot = this.settings.radarRotate !== false;
    if (rot) ctx.rotate(target.yaw);
    ctx.translate(-target.pos.x * ppu, -target.pos.z * ppu);
    ctx.globalAlpha = 0.92;
    ctx.drawImage(this.radarImg, 0, 0, drawSize, drawSize);
    ctx.globalAlpha = 1;
    // 炸弹
    const canSeeAll = !!view?.canSeeAll || me.team === 'SPEC';
    const b = g.bomb;
    if ((b.state === 'dropped' && (me.team === 'T' || canSeeAll)) || b.state === 'planted') {
      ctx.fillStyle = b.state === 'planted' ? (Math.sin(g.time * 10) > 0 ? '#ff3b30' : '#ffb000') : '#ffb000';
      ctx.fillRect(b.pos.x * ppu - 5, b.pos.z * ppu - 4, 10, 8);
    }
    // 玩家点（单挑模式雷达严禁向存活玩家暴露敌人位置，仅显示队友与自己）
    const isAim = g.map?.mode === 'aim';
    for (const p of g.players) {
      if (p === target || p.team === 'SPEC') continue;
      const isAlly = p.team === me.team;
      if (!canSeeAll && !isAlly) {
        if (isAim) continue;
        if (!(p.alive && p.spottedBy && p.spottedBy[me.team] > g.time)) continue;
      }
      const showTeamColor = canSeeAll || isAlly;
      const x = p.pos.x * ppu, y = p.pos.z * ppu;
      if (!p.alive) {
        if (!showTeamColor) continue;
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y + 3); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x - 3, y + 3); ctx.stroke();
        continue;
      }
      ctx.fillStyle = showTeamColor ? (p.team === 'CT' ? '#5aa9ff' : '#f2c14e') : '#ff3b30';
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1; ctx.stroke();
      if (showTeamColor && p.inv.c4) { ctx.fillStyle = '#ffb000'; ctx.fillRect(x - 2, y - 9, 4, 3); }
    }
    ctx.restore();
    // 自己（中心箭头）
    ctx.save(); ctx.translate(W / 2, H / 2);
    if (!rot) ctx.rotate(-target.yaw);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); ctx.stroke();
  }

  drawCrosshair(target, view) {
    const s = this.settings.crosshair;
    const c = this.cross;
    const show = target.alive && !(target.zoom > 0) && !view.hideCross;
    const w = show ? target.activeWeapon() : null;
    const sniper = !!(w && w.scoped && target.zoom === 0 && !s.sniperCross);
    let gap = s.gap + 4;
    if (s.dynamic && view.spread) gap += Math.min(40, Math.round(view.spread * 260 * 2) / 2);
    const len = s.size * 2, th = s.thickness;
    if (c === this.el?.crossCtx?.canvas) {
      const chFlags = (s.outline ? 1 : 0) | (s.dot ? 2 : 0) | (s.tStyle ? 4 : 0) | (show ? 8 : 0) | (sniper ? 16 : 0);
      if (this._ckFlags === chFlags && this._ckGap === gap && this._ckColor === s.color && this._ckSize === s.size && this._ckThick === th) return;
      this._ckFlags = chFlags; this._ckGap = gap; this._ckColor = s.color; this._ckSize = s.size; this._ckThick = th;
    }
    const ctx = c === this.el?.crossCtx?.canvas ? this.el.crossCtx : c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    if (!show) return;
    if (sniper) { ctx.fillStyle = s.color; ctx.fillRect(39, 39, 2, 2); return; }
    const cx = 40, cy = 40;
    const rect = (x, y, ww, hh) => {
      if (s.outline) { ctx.fillStyle = 'rgba(0,0,0,0.9)'; ctx.fillRect(x - 1, y - 1, ww + 2, hh + 2); }
      ctx.fillStyle = s.color; ctx.fillRect(x, y, ww, hh);
    };
    const o = Math.floor(th / 2);
    rect(cx + gap, cy - o, len, th); rect(cx - gap - len, cy - o, len, th);
    rect(cx - o, cy + gap, th, len); if (!s.tStyle) rect(cx - o, cy - gap - len, th, len);
    if (s.dot) rect(cx - o, cy - o, th, th);
  }

  // ------------------------------------------------------------------
  message(text, dur = 2, important = false) {
    this.msg.textContent = text; this.msgT = dur;
    this.msg.classList.toggle('important', important);
  }
  showSlots() {
    const me = this.game.fpPlayer?.() || this.game.local;
    if (!me) return;
    const rows = [
      ['1', me.itemLabel ? me.itemLabel('primary') : (me.inv.primary && WEAPONS[me.inv.primary.id].name), 'primary'],
      ['2', me.itemLabel ? me.itemLabel('secondary') : (me.inv.secondary && WEAPONS[me.inv.secondary.id].name), 'secondary'],
      ['3', me.knifeLabel ? me.knifeLabel() : '战术匕首', 'knife'],
      ['4', me.inv.grenades.map(n => WEAPONS[n].name).join(' · '), 'grenade'],
      ['5', me.inv.c4 && 'C4 炸弹', 'c4'],
    ];
    this.slots.innerHTML = rows.filter(r => r[1]).map(r => `<div class="${me.slot === r[2] ? 'on' : ''}"><span>${r[1]}</span><b>${r[0]}</b></div>`).join('');
    this.slotShowT = 2;
  }
  roundStart(g) {
    this.banner.classList.add('hidden');
    this.deathEl.classList.add('hidden');
    this.killToast.classList.remove('on');
    this._toastT = 0;
    this._cardOwnerId = -1;
    this._cardCount = -1;
    this.killCardsEl.innerHTML = '';
    const isAim = g.map?.mode === 'aim';
    if (isAim) {
      const wTxt = g.aimRoundWeapon && WEAPONS[g.aimRoundWeapon]
        ? `${AIM_WEAPON_POOLS[g.aimRoundCat]?.label || ''} · ${WEAPONS[g.aimRoundWeapon].name}`
        : '';
      if (g.round === 1 && g.local) this.message(g.local.team === 'SPEC' ? '已进入观战席' : `随机分边：你在 ${teamLabel(g, g.local.team)}${wTxt ? ' · 本回合 ' + wTxt : ''}`, 3.5);
      else if (wTxt) this.message(`本回合武器：${wTxt}`, 2.5);
    } else if (g.round === g.halfRounds + 1) this.message('下半场开始 — 已交换阵营', 4, true);
    else if (g.round === 1 && g.local) this.message(g.local.team === 'SPEC' ? '已进入观战席' : `你在 ${TEAM_NAME[g.local.team]} 阵营`, 4);
    this.showSlots();
  }
  bombPlanted() { }
  roundEnd(g, winner, reason, mvp) {
    this.msgT = 0;
    this._sty('mop', this.msg, 'opacity', '0');
    const b = this.banner;
    b.className = 'banner ' + winner.toLowerCase();
    const isAim = g.map?.mode === 'aim';
    const r = isAim ? (reason === 'time' ? '时间耗尽，血量领先获胜' : '对手已被消灭') : (REASON[reason]?.[winner] || '');
    b.innerHTML = `<div class="who">${teamLabel(g, winner)} 获胜</div><div class="why">${r}</div>` +
      (mvp ? `<div class="mvp">★ 本回合 MVP：<b>${mvp.name}</b>${mvp.roundKills ? ` · ${mvp.roundKills} 杀` : ''}</div>` : '');
  }
  gameOver(g) {
    this.banner.classList.add('hidden');
    this.board.classList.add('show', 'final'); this.board.classList.remove('hidden');
    this.renderBoard(true);
  }
  damage(fromPos, dmg) {
    if (!fromPos) return;
    const el = h('div', 'dmg-ind'); this.dmgWrap.appendChild(el);
    this.dmgInd.push({ el, pos: fromPos.clone(), t: 1.6 });
  }
  hitConfirm(head, killed = false) {
    // 切换 on/on2 关键帧类名零回流重播 CSS 动画，杜绝命中瞬间强制同步布局
    this._hitAlt = !this._hitAlt;
    const onCls = this._hitAlt ? 'on' : 'on2';
    this.hitmark.className = 'hitmark ' + onCls + (head ? ' hs' : '') + (killed ? ' kill' : '');
    this._hitT = killed ? 0.24 : head ? 0.15 : 0.10;
  }

  onKillCard(attacker, card) {
    const target = this.game.fpPlayer?.() || this.game.local;
    if (!target || attacker !== target) return;
    this.syncKillCards(target, true);
    const streakNames = ['', '击杀确认', '双杀 DOUBLE KILL', '三杀 TRIPLE KILL', '四杀 ULTRA KILL', '★ 五杀 ACE!'];
    const sTxt = streakNames[Math.min(5, card.seq)] || `${card.seq} 连杀!`;
    const tag = card.hs ? '爆头' : card.knife ? '刀杀' : card.wb ? '穿墙' : card.blind ? '致盲' : '';
    this._toastAlt = !this._toastAlt;
    const onCls = this._toastAlt ? 'on' : 'on2';
    this.killToast.innerHTML = `<span class="kt-s">${tag ? `<b>${tag}</b> · ` : ''}${sTxt}</span><small>${card.victim}</small>`;
    this.killToast.className = 'kill-toast ' + onCls + (card.hs ? ' hs' : '') + (card.seq >= 5 ? ' ace' : '');
    this._toastT = card.seq >= 5 ? 2.6 : 1.55;
  }

  syncKillCards(target, animateNewest = false) {
    if (!target) return;
    const cards = target.roundCards || [];
    const ownerChanged = this._cardOwnerId !== target.id;
    if (!ownerChanged && this._cardCount === cards.length && !animateNewest) return;
    const prevCount = ownerChanged ? cards.length : Math.max(0, this._cardCount);
    this._cardOwnerId = target.id;
    this._cardCount = cards.length;
    if (!cards.length) {
      this.killCardsEl.innerHTML = '';
      this.killCardsEl.className = 'killcards';
      return;
    }
    const n = cards.length;
    const isAce = n >= 5;
    const teamCls = target.team === 'CT' ? 'ct' : 't';
    this.killCardsEl.className = `killcards ${teamCls}${isAce ? ' ace' : ''}`;
    this.killCardsEl.innerHTML = cards.map((c, idx) => {
      const mid = (n - 1) / 2;
      const fanDeg = +((idx - mid) * 3.4).toFixed(1);
      const liftPx = +(Math.abs(idx - mid) * -2.2).toFixed(1);
      const isNew = animateNewest && idx >= prevCount;
      const badge = c.knife ? '刀' : c.wb ? '穿' : c.blind ? '盲' : c.nade ? '雷' : '';
      const pips = 'I'.repeat(Math.min(3, c.seq)) + (c.seq === 4 ? '' : '');
      const rom = ['', 'I', 'II', 'III', 'IV', 'V'][Math.min(5, c.seq)] || c.seq;
      return `<div class="kc-card${c.hs ? ' hs' : ''}${c.knife ? ' knife' : ''}${isNew ? ' deal' : ''}" style="--fan:${fanDeg}deg;--lift:${liftPx}px">
        <div class="kc-inner">
          <div class="kc-top"></div>
          <div class="kc-ico">${c.hs ? ICON.cardSkullHs : ICON.cardSkull}</div>
          ${badge ? `<span class="kc-tag">${badge}</span>` : ''}
          <div class="kc-pip">${rom}</div>
        </div>
      </div>`;
    }).join('');
  }
  killfeed(e) {
    const me = this.game.local;
    const mine = e.attacker === me || e.victim === me;
    const el = h('div', 'kf' + (mine ? ' mine' : '') + (e.victim === me ? ' me-died' : ''));
    const nm = p => p ? `<span class="${p.team.toLowerCase()}">${p.name}</span>` : '';
    const wObj = WEAPONS[e.weapon];
    const wName = e.weapon === 'world' ? '摔落' : e.weapon === 'c4' ? 'C4' : (e.weaponLabel || (wObj?.slot === 'knife' && e.attacker?.knifeLabel ? e.attacker.knifeLabel() : (wObj?.name || e.weapon)));
    el.innerHTML = (e.attacker && e.attacker !== e.victim ? nm(e.attacker) + (e.blind ? ICON.blind : '') + (e.assister ? ` <i class="plus">+</i> ${nm(e.assister)}` : '') : '') +
      `<span class="wpn">${weaponIcon(e.weapon)}<small>${wName}</small></span>` + (e.wallbang ? ICON.wall : '') + (e.headshot ? ICON.hs : '') + nm(e.victim);
    this.killfeedEl.appendChild(el);
    this.feed.push({ el, t: performance.now(), mine });
    while (this.killfeedEl.children.length > 6) this.killfeedEl.firstChild.remove();
  }
  died(attacker, weapon, hs, weaponLabel = '') {
    const d = this.deathEl;
    d.classList.remove('hidden');
    if (!attacker || attacker === this.game.local) { d.innerHTML = '<div class="t">你阵亡了</div>'; return; }
    const taken = this.game.local.dmgFrom.get(attacker.id) || 0;
    const given = attacker.dmgFrom.get(this.game.local.id) || 0;
    d.innerHTML = `<div class="t">你被 <b class="${attacker.team.toLowerCase()}">${attacker.name}</b> 击杀</div>
      <div class="d">${weaponLabel || WEAPONS[weapon]?.name || weapon}${hs ? ' · 爆头' : ''} · 对方剩余 ${Math.max(0, attacker.health)} HP</div>
      <div class="d">你对他造成伤害：${given} · 他对你造成伤害：${taken}</div>`;
    setTimeout(() => d.classList.add('hidden'), 5000);
  }
  moneyPopup(amt, name) {
    const e = h('div', 'pop', `+$${amt} <small>${name} 击杀奖励</small>`);
    this.moneyPop.appendChild(e); setTimeout(() => e.remove(), 2200);
  }
  radio(p, text) {
    const e = h('div', 'rl', `<span class="${p.team.toLowerCase()}">${p.name}</span> <i>(无线电)</i>: ${text}`);
    this.radioEl.appendChild(e);
    setTimeout(() => { e.classList.add('out'); setTimeout(() => e.remove(), 500); }, 5000);
    while (this.radioEl.children.length > 4) this.radioEl.firstChild.remove();
  }

  // ------------------------------------------------------------------
  //  计分板
  // ------------------------------------------------------------------
  toggleBoard(show) {
    this.board.classList.toggle('show', show); this.board.classList.toggle('hidden', !show);
    if (show) this.renderBoard();
    this.boardHeld = !!show;
    this.board.classList.toggle('with-map', !!show && !this.board.classList.contains('final'));
    this.syncOverview();
  }
  toggleMap(force) {
    this.mapOpen = force === undefined ? !this.mapOpen : !!force;
    this.syncOverview();
    return this.mapOpen;
  }
  syncOverview() {
    const final = this.board.classList.contains('final');
    const mode = this.mapOpen ? 'big' : (this.boardHeld && !final ? 'tab' : '');
    if (mode === this.ovMode) return;
    this.ovMode = mode;
    this.overview.className = 'overview' + (mode ? ' ' + mode : ' hidden');
    this.radarWrap.style.visibility = mode === 'tab' ? 'hidden' : '';
    const mapShort = this.game.map?.meta?.short || '沙城';
    this.overviewTitle.innerHTML = mode === 'big'
      ? `${mapShort} · 全图 <small>M 关闭</small><button type="button" class="bknife-btn primary ov-close" id="ov-close">✕ 关闭</button>`
      : '';
    const ovClose = $('#ov-close', this.overviewTitle);
    if (ovClose) bindCloseTap(ovClose, () => this.toggleMap(false));
    this._ovT = 0;
    if (mode) this.drawOverview(this.game.fpPlayer?.() || this.game.local, { canSeeAll: this.game.local?.team === 'SPEC' || (!this.game.local?.alive && this.game.netRole === 'offline') });
    this.onModalChange?.();
  }
  // 全图总览：不旋转、北朝上，标出全部队友位置/名字/朝向、已暴露敌人、炸弹与自己
  drawOverview(target, view = {}) {
    const g = this.game, me = g.local;
    const ref = target || this._radarFallback;
    if (!me || !ref) return;
    const ovLayer = g.map.radarLayerKey ? g.map.radarLayerKey(ref.pos.y) : '';
    const ovKey = g.map.id + (ovLayer ? ':' + ovLayer : '');
    if (!this.overviewImg || this._overviewMapId !== ovKey) {
      this.overviewImg = g.map.renderRadar(12, ref.pos.y);
      this._overviewMapId = ovKey;
    }
    const img = this.overviewImg;
    const rect = this.overview.getBoundingClientRect();
    const css = Math.max(120, Math.min(rect.width, rect.height - (this.ovMode === 'big' ? 34 : 0)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = this.overviewCv, px = Math.round(css * dpr);
    if (cv.width !== px) { cv.width = px; cv.height = px; cv.style.width = css + 'px'; cv.style.height = css + 'px'; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, css, css);
    ctx.fillStyle = 'rgba(8,10,12,0.78)'; ctx.fillRect(0, 0, css, css);
    ctx.globalAlpha = 0.95;
    ctx.drawImage(img, 0, 0, css, css);
    ctx.globalAlpha = 1;
    const worldSize = g.map.worldSize || (g.map.W ? g.map.W * (g.map.C || 64) : img.width / 12 * 64);
    const ppu = css / worldSize;
    const big = this.ovMode === 'big';
    const dot = big ? 6.5 : 5.2;
    const canSeeAll = !!view?.canSeeAll || me.team === 'SPEC';
    const b = g.bomb;
    if ((b.state === 'dropped' && (me.team === 'T' || canSeeAll)) || b.state === 'planted') {
      ctx.fillStyle = b.state === 'planted' ? (Math.sin(g.time * 10) > 0 ? '#ff3b30' : '#ffb000') : '#ffb000';
      ctx.fillRect(b.pos.x * ppu - 6, b.pos.z * ppu - 5, 12, 10);
    }
    const isAim = g.map?.mode === 'aim';
    ctx.font = `700 ${big ? 12 : 11}px "Helvetica Neue", "PingFang SC", Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (const p of g.players) {
      if (p.team === 'SPEC') continue;
      const isAlly = p.team === me.team;
      if (!canSeeAll && !isAlly) {
        if (isAim) continue;
        if (!(p.alive && p.spottedBy && p.spottedBy[me.team] > g.time)) continue;
      }
      const ally = canSeeAll || isAlly;
      const x = p.pos.x * ppu, y = p.pos.z * ppu;
      if (!p.alive) {
        if (!ally) continue;
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke();
        continue;
      }
      const col = p === me ? '#ffffff' : ally ? (p.team === 'CT' ? '#5aa9ff' : '#f2c14e') : '#ff3b30';
      // 朝向扇形
      ctx.save(); ctx.translate(x, y); ctx.rotate(-p.yaw);
      ctx.fillStyle = col; ctx.globalAlpha = 0.28;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, dot * 3.2, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
      if (p === me || p === ref) {
        ctx.beginPath(); ctx.moveTo(0, -dot * 1.6); ctx.lineTo(dot, dot); ctx.lineTo(0, dot * 0.45); ctx.lineTo(-dot, dot); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, dot, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
      }
      ctx.restore();
      if (ally && p.inv.c4) { ctx.fillStyle = '#ffb000'; ctx.fillRect(x - 3, y - dot - 6, 6, 4); }
      if (ally && p !== me) {
        ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.fillText(p.name, x + 1, y - dot - 3 + 1);
        ctx.fillStyle = col; ctx.fillText(p.name, x, y - dot - 3);
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5; ctx.strokeRect(0.75, 0.75, css - 1.5, css - 1.5);
  }
  renderBoard(final = false) {
    const g = this.game, me = g.local;
    const isAim = g.map?.mode === 'aim';
    const canSeeAll = me.team === 'SPEC' || (!me.alive && g.netRole === 'offline') || final || g.phase === 'gameover';
    const row = p => `<tr class="${p === me ? 'me' : ''} ${p.alive ? '' : 'dead'}">
      <td class="nm">${p.alive ? '' : ICON.skull}${p.name}${p.disconnected ? ' <span style="color:#ff9f5a;font-size:11px;margin-left:4px">[掉线重连中]</span>' : ''}${p.inv.c4 && (canSeeAll || p.team === me.team) ? ' <span class="c4tag">C4</span>' : ''}${p.defuser && (canSeeAll || p.team === me.team) ? ' <span class="kittag">拆</span>' : ''}</td>
      ${isAim ? '' : `<td>${(canSeeAll || p.team === me.team) ? '$' + p.money + `<small class="sb-min">≥$${g.minNextMoney(p)}</small>` : ''}</td>`}<td>${p.kills}</td><td>${p.assists}</td><td>${p.deaths}</td><td>${p.mvps ? '★' + p.mvps : ''}</td><td>${p.score + p.kills * 0}</td><td class="ping">${p.isBot ? 'BOT' : ((p.pingMs ?? g.localPingMs ?? 1) + 'ms')}</td></tr>`;
    const team = t => g.players.filter(p => p.team === t).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const specs = g.players.filter(p => p.team === 'SPEC');
    const hist = g.history.map((w, i) => `<span class="${w.toLowerCase()} ${!isAim && i === g.halfRounds - 1 ? 'half' : ''}"></span>`).join('');
    let head = '';
    if (final || g.phase === 'gameover') {
      const isOnline = g.netRole === 'host' || g.netRole === 'client';
      const isHost = g.netRole === 'host';
      let titleHtml = '';
      if (me.team === 'SPEC') {
        const ct = g.scores.CT, t = g.scores.T;
        const lbl = ct > t ? `${teamLabel(g, 'CT')}获胜` : t > ct ? `${teamLabel(g, 'T')}获胜` : '平局';
        titleHtml = `<div class="final-title">${lbl} <span>${ct} : ${t}</span></div>`;
      } else {
        const myScore = g.scores[me.team], op = g.scores[me.team === 'T' ? 'CT' : 'T'];
        titleHtml = `<div class="final-title">${myScore > op ? '胜利' : myScore < op ? '失败' : '平局'} <span>${myScore} : ${op}</span></div>`;
      }
      if (isOnline) {
        const acts = isHost
          ? `<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:6px 0 8px">
              <button type="button" class="btn primary" id="btn-rematch">🔄 原班再来一局</button>
              <button type="button" class="btn" id="btn-lobby">🌐 返回房间大厅</button>
              <button type="button" class="btn" id="btn-again">退出主菜单</button>
            </div>`
          : `<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:6px 0 4px">
              <button type="button" class="btn primary" id="btn-lobby">🌐 返回房间大厅</button>
              <button type="button" class="btn" id="btn-again">退出主菜单</button>
            </div>
            <div style="font-size:12px;color:#8ee07a;margin-bottom:6px;text-align:center">房间已保留 · 等待房主开下一局或返回大厅</div>`;
        head = `${titleHtml}${acts}`;
      } else {
        head = `${titleHtml}<button type="button" class="btn" id="btn-again">返回主菜单</button>`;
      }
    }
    const sbHeadTxt = isAim ? `红线 · 1v1 对枪竞技 · 先赢 ${g.winRounds} 局` : `沙城 · 爆破模式 · 先赢 ${g.winRounds} 局`;
    this.board.innerHTML = `${head}
      <div class="sb-head"><div class="map">${sbHeadTxt}</div><div class="hist">${hist}</div></div>
      ${['CT', 'T'].map(t => `<div class="sb-team ${t.toLowerCase()}"><div class="sb-title"><b>${g.scores[t]}</b> ${teamLabel(g, t)}</div>
      <table><thead><tr><th class="nm">玩家</th>${isAim ? '' : '<th>金钱</th>'}<th>击杀</th><th>助攻</th><th>死亡</th><th>MVP</th><th>得分</th><th>延迟</th></tr></thead>
      <tbody>${team(t).map(row).join('')}</tbody></table></div>`).join('')}
      ${specs.length ? `<div class="sb-spec">👁 观战席：${specs.map(p => p.name).join('、')}</div>` : ''}`;
    const btnRematch = $('#btn-rematch', this.board);
    if (btnRematch) bindCloseTap(btnRematch, () => this.onRematch?.());
    const btnLobby = $('#btn-lobby', this.board);
    if (btnLobby) bindCloseTap(btnLobby, () => this.onReturnLobby?.());
    const btn = $('#btn-again', this.board);
    if (btn) bindCloseTap(btn, () => this.onQuit?.());
  }

  // ------------------------------------------------------------------
  //  购买菜单
  // ------------------------------------------------------------------
  toggleBuy(show) {
    const g = this.game, me = g.local;
    if (!me || me.team === 'SPEC') return false;
    if (show && g.map?.mode === 'aim') { this.message('单挑模式每回合自动对称发枪，无经济商店', 1.4); return false; }
    if (show && !g.canBuy(me)) { this.message(me.alive ? (g.map.inBuyZone(me.team, me.pos) ? '购买时间已结束' : '你不在购买区内') : '', 1.5); return false; }
    this.buyEl.classList.toggle('hidden', !show);
    this.buyCat = -1;
    if (show) this.renderBuy();
    this.onModalChange?.();
    return show;
  }
  get buyOpen() { return !this.buyEl.classList.contains('hidden'); }
  renderBuy() {
    const g = this.game, me = g.local;
    const isAim = g.map?.mode === 'aim';
    const cols = BUY_MENU.map((cat, ci) => {
      const items = cat.items.filter(id => {
        if (isAim && id === 'defuser') return false;
        const it = WEAPONS[id] || GEAR[id];
        if (isAim && WEAPONS[id] && (WEAPONS[id].slot === 'primary' || WEAPONS[id].slot === 'secondary')) return true;
        return !it.team || it.team === 'both' || it.team === me.team;
      });
      return `<div class="bcol ${this.buyCat === ci ? 'sel' : ''}"><div class="bcat"><b>${ci + 1}</b>${cat.title}</div>${items.map((id, ii) => {
        const it = WEAPONS[id] || GEAR[id];
        let price = it.price; if (id === 'vesthelm' && me.armor >= 100) price = 350;
        const owned = (WEAPONS[id] && (me.inv.primary?.id === id || me.inv.secondary?.id === id)) || (id === 'defuser' && me.defuser) || (id === 'vesthelm' && me.helmet && me.armor >= 100) || (id === 'vest' && me.armor >= 100);
        const poor = me.money < price;
        const skId = WEAPONS[id]?.dmg && me.skinFor ? me.skinFor(id) : '';
        const skObj = skId && skId !== 'vanilla' ? GUN_SKINS.find(s => s.id === skId) : null;
        const skBadge = skObj ? ` · <em class="b-cov">${skObj.name}</em>` : '';
        const stats = WEAPONS[id]?.dmg ? `<small>伤害 ${WEAPONS[id].dmg} · 弹匣 ${WEAPONS[id].mag}${skBadge}</small>` : '';
        return `<button class="bitem ${poor ? 'poor' : ''} ${owned ? 'owned' : ''}" data-id="${id}"><b class="k">${ii + 1}</b><span class="n">${it.name}</span><span class="p">$${price}</span>${stats}</button>`;
      }).join('')}</div>`;
    }).join('');
    const bought = (me.roundPurchases || []);
    const boughtHtml = bought.length ? bought.map((e, i) => {
      const it = WEAPONS[e.id] || GEAR[e.id];
      const ok = g.canRefund(me, e);
      return `<button class="brefund ${ok ? '' : 'used'}" data-ri="${i}" ${ok ? '' : 'disabled'} title="${ok ? '撤回并全额退款' : '已使用/已丢弃，无法撤回'}"><span>${it?.name || e.id}</span><b>$${e.price}</b><i>${ok ? '↩ 撤回' : '不可撤回'}</i></button>`;
    }).join('') : '<span class="bnone">本回合尚未购买任何物品</span>';
    const anyRefund = bought.some(e => g.canRefund(me, e));
    this.buyEl.innerHTML = `<div class="btitle"><span>购买菜单</span><span class="bmoney">$${me.money}</span><span class="bmin">下回合最低 $${g.minNextMoney(me)}</span><span class="btime"></span><button type="button" class="bknife-btn covert" id="open-knives-top" style="margin-left:10px">🔥 红皮 / 刀库</button><button type="button" class="bknife-btn primary" id="b-close-top" style="margin-left:8px">✕ 关闭</button></div><div class="bcols">${cols}</div><div class="bbought"><span class="blbl">本回合已购买</span><div class="blist">${boughtHtml}</div>${anyRefund ? '<button type="button" class="brefund-all" id="refund-all">↩ 全部撤回</button>' : ''}</div><div class="bfoot"><span>点击购买 · 右键已购物品或点「撤回」退款 · 数字键 [类别][物品] 快速购买 · B / Esc 关闭</span><div class="kacts"><button type="button" class="bknife-btn covert" id="open-knives">🔥 武器隐秘红皮 / ★ CS2 刀具库 [K]</button><button type="button" class="bknife-btn primary" id="b-close">完成 / 返回</button></div></div>`;
    this.buyEl.querySelectorAll('.bitem').forEach(b => {
      b.onclick = () => { if (g.requestBuy ? g.requestBuy(me, b.dataset.id) : g.buy(me, b.dataset.id)) this.renderBuy(); };
      // CS2：在购买菜单里右键已购买的物品即可卖回
      b.oncontextmenu = (ev) => {
        ev.preventDefault();
        const list = me.roundPurchases || [];
        for (let i = list.length - 1; i >= 0; i--) if (list[i].id === b.dataset.id && g.canRefund(me, list[i])) { g.requestRefund ? g.requestRefund(me, i) : g.refund(me, list[i]); break; }
        this.renderBuy();
      };
    });
    this.buyEl.querySelectorAll('.brefund').forEach(b => b.onclick = () => {
      const ri = +b.dataset.ri;
      const e = (me.roundPurchases || [])[ri];
      if (g.requestRefund) g.requestRefund(me, ri);
      else g.refund(me, e);
      this.renderBuy();
    });
    const ra = $('#refund-all', this.buyEl);
    if (ra) ra.onclick = () => {
      if (g.requestRefundAll) g.requestRefundAll(me);
      else {
        const list = me.roundPurchases || [];
        for (let i = list.length - 1; i >= 0; i--) g.refund(me, list[i]);
      }
      this.renderBuy();
    };
    const openArmory = () => { this.toggleBuy(false); this.toggleKnives(true); };
    const kb = $('#open-knives', this.buyEl);
    if (kb) kb.onclick = openArmory;
    const kbTop = $('#open-knives-top', this.buyEl);
    if (kbTop) bindCloseTap(kbTop, openArmory);
    const closeBuy = () => { if (this.onCloseBuy) this.onCloseBuy(); else this.toggleBuy(false); };
    bindCloseTap($('#b-close', this.buyEl), closeBuy);
    bindCloseTap($('#b-close-top', this.buyEl), closeBuy);
  }
  renderBuyMoney() {
    const g = this.game;
    const buyWin = g.buyTime || (g.map?.mode === 'aim' ? ROUND.aimBuyTime : ROUND.buyTime);
    const left = g.phase === 'freeze' ? g.phaseT + buyWin : g.buyUntil - g.time;
    const e = $('.btime', this.buyEl); if (e) e.textContent = `剩余购买时间 ${Math.max(0, Math.ceil(left))} 秒`;
    const m = $('.bmoney', this.buyEl); if (m && m.textContent !== '$' + g.local.money) this.renderBuy();
    if (!g.canBuy(g.local)) this.toggleBuy(false);
  }
  buyKey(n) {
    const g = this.game, me = g.local;
    if (this.buyCat < 0) { if (n >= 1 && n <= BUY_MENU.length) { this.buyCat = n - 1; this.renderBuy(); } return; }
    const cat = BUY_MENU[this.buyCat];
    const isAim = g.map?.mode === 'aim';
    const items = cat.items.filter(id => {
      if (isAim && id === 'defuser') return false;
      const it = WEAPONS[id] || GEAR[id];
      if (isAim && WEAPONS[id] && (WEAPONS[id].slot === 'primary' || WEAPONS[id].slot === 'secondary')) return true;
      return !it.team || it.team === 'both' || it.team === me.team;
    });
    const id = items[n - 1];
    if (id) { if (g.requestBuy) g.requestBuy(me, id); else g.buy(me, id); }
    this.buyCat = -1; this.renderBuy();
  }

  // ------------------------------------------------------------------
  //  CS2 军械库面板：隐秘级（红皮）枪械皮肤 + ★ CS2 名刀 + 人物建模实时切换
  // ------------------------------------------------------------------
  get knifeOpen() { return !this.knifeEl.classList.contains('hidden'); }
  toggleKnives(show, tab = '') {
    if (show) this.toggleBuy(false);
    this.knifeEl.classList.toggle('hidden', !show);
    const g = this.game, me = g.local;
    if (show) {
      if (tab) this.armoryTab = tab;
      else if (!this.armoryTab) this.armoryTab = (me?.slot === 'knife') ? 'knives' : 'skins';
      if (this.armoryTab === 'skins') {
        const heldGun = (me?.slot === 'primary' && me.inv.primary?.id) || (me?.slot === 'secondary' && me.inv.secondary?.id) || me?.inv.primary?.id || me?.inv.secondary?.id || 'ak47';
        this.selGun = heldGun;
        if (me && me.alive) g.equipWeaponSkin(me, this.selGun, me.skinFor(this.selGun));
      } else if (me && me.alive && me.slot !== 'knife') {
        g.equipKnife(me, me.knifeId, me.knifeFinish);
      }
      this.renderKnives();
    } else {
      g.restoreViewWeapon?.();
    }
    this.onModalChange?.();
    return show;
  }
  renderKnives() {
    const g = this.game, me = g.local;
    if (!me) return;
    const tab = this.armoryTab || 'skins';
    const charStyle = this.settings.characterStyle || 'realistic';
    const tabsHtml = `
      <div class="ktabs">
        <button class="ktab ${tab === 'skins' ? 'on covert' : ''}" data-tab="skins">🔥 武器红皮（隐秘级）</button>
        <button class="ktab ${tab === 'knives' ? 'on' : ''}" data-tab="knives">★ CS2 刀具库</button>
        <div class="kchar-seg" title="保留了原版经典角色模型，可随时对比切换">
          <span>人物建模:</span>
          <button class="${charStyle !== 'classic' ? 'on' : ''}" data-cs="realistic">写实人体</button>
          <button class="${charStyle === 'classic' ? 'on' : ''}" data-cs="classic">经典原版</button>
        </div>
        <button type="button" class="bknife-btn primary" id="k-close-top">✕ 完成</button>
      </div>`;

    if (tab === 'skins') {
      const gunId = this.selGun || me.inv.primary?.id || me.inv.secondary?.id || 'ak47';
      this.selGun = gunId;
      const curSkin = me.skinFor(gunId);
      const gunPills = SKIN_WEAPONS.map(id => {
        const w = WEAPONS[id];
        const owned = me.inv.primary?.id === id || me.inv.secondary?.id === id;
        return `<button class="gpill ${gunId === id ? 'on' : ''} ${owned ? 'owned' : ''}" data-gid="${id}">${w.name}</button>`;
      }).join('');
      const skinCards = GUN_SKINS.map(s => `
        <button class="scard ${curSkin === s.id ? 'on' : ''} ${s.covert ? 'cov' : ''}" data-sid="${s.id}">
          <i class="sw" style="background:${s.swatch}"></i>
          <div class="stxt">
            <span class="sn">${s.name} <em>${s.tier}</em></span>
            <small>${s.desc}</small>
          </div>
        </button>`).join('');
      this.knifeEl.innerHTML = `
        ${tabsHtml}
        <div class="khead covert"><span>隐秘级武器涂装</span><span class="kcur">${weaponSkinLabel(gunId, curSkin)}</span></div>
        <div class="ksec-lbl">选择枪械（绿框为当前回合已持有，未持有枪械点击也可实时试穿检视）</div>
        <div class="gpills">${gunPills}</div>
        <div class="ksec-lbl">选择隐秘级红皮涂装</div>
        <div class="sgrid">${skinCards}</div>
        <div class="kfoot">
          <span>按 <b>F</b> 翻转检视 · 按 <b>K</b> / <b>Esc</b> 返回战斗</span>
          <div class="kacts">
            <button class="bknife-btn" id="k-preset">经典红皮搭配</button>
            <button class="bknife-btn covert" id="k-all">全枪套用此红皮</button>
            <button class="bknife-btn" id="k-inspect">检视 [F]</button>
            <button class="bknife-btn primary" id="k-close">完成</button>
          </div>
        </div>`;
      this.knifeEl.querySelectorAll('.gpill').forEach(b => b.onclick = () => {
        this.selGun = b.dataset.gid;
        g.equipWeaponSkin(me, this.selGun, me.skinFor(this.selGun));
        this.renderKnives();
      });
      this.knifeEl.querySelectorAll('.scard').forEach(b => b.onclick = () => this._applyWeaponSkin(gunId, b.dataset.sid, false));
      const allBtn = $('#k-all', this.knifeEl);
      if (allBtn) allBtn.onclick = () => this._applyWeaponSkin(gunId, curSkin, true);
      const preBtn = $('#k-preset', this.knifeEl);
      if (preBtn) preBtn.onclick = () => {
        this.settings.weaponSkins = { ...DEFAULT_WEAPON_SKINS };
        Object.assign(me.weaponSkins, DEFAULT_WEAPON_SKINS);
        this.onSaveSettings?.();
        g.equipWeaponSkin(me, gunId, me.skinFor(gunId));
        this.showSlots();
        this.renderKnives();
      };
    } else {
      const curK = me.knifeId || 'knife', curF = me.knifeFinish || 'vanilla';
      const kCards = KNIFE_LIST.map((id, i) => {
        const w = WEAPONS[id];
        return `<button class="kcard ${curK === id ? 'on' : ''}" data-kid="${id}"><b>${i + 1}</b><span class="kn">${w.name}</span><small>${w.desc || ''}</small></button>`;
      }).join('');
      const fCards = KNIFE_FINISHES.map(f =>
        `<button class="fchip ${curF === f.id ? 'on' : ''}" data-fid="${f.id}"><i style="background:${f.swatch}"></i><span>${f.name}</span></button>`
      ).join('');
      this.knifeEl.innerHTML = `
        ${tabsHtml}
        <div class="khead"><span>★ CS2 刀具库</span><span class="kcur">${me.knifeLabel()}</span></div>
        <div class="ksec-lbl">选择刀型（数字键 1–7 快捷切换）</div>
        <div class="kgrid">${kCards}</div>
        <div class="ksec-lbl">刀面涂装</div>
        <div class="fgrid">${fCards}</div>
        <div class="kfoot">
          <span>按 <b>F</b> 检视转刀 · 按 <b>K</b> / <b>Esc</b> 返回战斗</span>
          <div class="kacts">
            <button class="bknife-btn" id="k-inspect">检视动作 [F]</button>
            <button class="bknife-btn primary" id="k-close">完成</button>
          </div>
        </div>`;
      this.knifeEl.querySelectorAll('.kcard').forEach(b => b.onclick = () => this._applyKnife(b.dataset.kid, curF));
      this.knifeEl.querySelectorAll('.fchip').forEach(b => b.onclick = () => this._applyKnife(curK, b.dataset.fid));
    }

    this.knifeEl.querySelectorAll('.ktab').forEach(b => b.onclick = () => {
      this.armoryTab = b.dataset.tab;
      if (this.armoryTab === 'knives') { g.restoreViewWeapon?.(); if (me.alive) g.equipKnife(me, me.knifeId, me.knifeFinish); }
      else {
        const gid = this.selGun || me.inv.primary?.id || me.inv.secondary?.id || 'ak47';
        this.selGun = gid;
        if (me.alive) g.equipWeaponSkin(me, gid, me.skinFor(gid));
      }
      this.renderKnives();
    });
    this.knifeEl.querySelectorAll('.kchar-seg button').forEach(b => b.onclick = () => {
      this.settings.characterStyle = b.dataset.cs;
      this.onSaveSettings?.();
      g.setCharacterStyle(b.dataset.cs);
      this.renderKnives();
    });
    const insp = $('#k-inspect', this.knifeEl);
    if (insp) insp.onclick = () => { g.vm && (g.vm.drawT = 1, g.vm.inspect()); g.playKnifeInspect?.(me); };
    bindCloseTap($('#k-close', this.knifeEl), () => this.onCloseKnives?.());
    bindCloseTap($('#k-close-top', this.knifeEl), () => this.onCloseKnives?.());
  }
  _applyWeaponSkin(gid, sid, applyAll = false) {
    const g = this.game, me = g.local;
    if (!this.settings.weaponSkins) this.settings.weaponSkins = { ...DEFAULT_WEAPON_SKINS };
    if (applyAll) {
      for (const w of SKIN_WEAPONS) this.settings.weaponSkins[w] = sid;
    } else {
      this.settings.weaponSkins[gid] = sid;
    }
    this.onSaveSettings?.();
    g.equipWeaponSkin(me, gid, sid, applyAll);
    this.showSlots();
    this.renderKnives();
  }
  _applyKnife(kid, fid) {
    const g = this.game, me = g.local;
    this.settings.knifeId = kid;
    this.settings.knifeFinish = fid;
    this.onSaveSettings?.();
    g.equipKnife(me, kid, fid);
    this.showSlots();
    this.renderKnives();
  }
  knifeKey(n) {
    if (this.armoryTab === 'knives' && n >= 1 && n <= KNIFE_LIST.length) {
      this._applyKnife(KNIFE_LIST[n - 1], this.game.local.knifeFinish || 'vanilla');
    } else if (this.armoryTab !== 'knives' && n >= 1 && n <= GUN_SKINS.length) {
      const gid = this.selGun || 'ak47';
      this._applyWeaponSkin(gid, GUN_SKINS[n - 1].id, false);
    }
  }
}
