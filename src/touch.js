// ======================================================================
//  iPad / 平板触屏与陀螺仪控制系统 (120Hz ProMotion 多点触控 + 物理角速度陀螺仪)
//  · 支持 iPadOS Safari 桌面 UA 自动识别与全屏主屏幕 PWA 运行
//  · 左摇杆模拟移动（内圈静步/外圈疾跑）+ 右半屏划屏瞄准 + 按住开火同步拖动压枪
//  · 陀螺仪：基于 DeviceMotionEvent.rotationRate 三轴角速度，自动适配横竖屏旋转方向，
//    支持「全程开启 / 仅开镜开启 / 关闭」、灵敏度与 X/Y 轴反转，以及 HTTP→HTTPS 一键升级提示
// ======================================================================
import { WEAPONS } from './config.js';

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function softDeadzone(v, dz = 0.14) {
  const a = Math.abs(v);
  return a <= dz ? 0 : Math.sign(v) * (a - dz);
}
function oneEuroAlpha(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / Math.max(1e-4, dt));
}
class OneEuro1D {
  constructor(minCutoff = 4.5, beta = 0.08, dCutoff = 2.0) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = null; this.dx = 0;
  }
  reset() { this.x = null; this.dx = 0; }
  filter(val, dt) {
    if (this.x === null) { this.x = val; this.dx = 0; return val; }
    const safeDt = Math.max(1e-4, dt);
    const dRaw = (val - this.x) / safeDt;
    this.dx += oneEuroAlpha(this.dCutoff, safeDt) * (dRaw - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += oneEuroAlpha(cutoff, safeDt) * (val - this.x);
    return this.x;
  }
}
const NADE_GROUPS = [
  ['he', ['hegrenade'], '雷'],
  ['flash', ['flashbang'], '闪'],
  ['smoke', ['smokegrenade'], '烟'],
  ['fire', ['molotov', 'incgrenade'], '火'],
];

export const TOUCH_LAYOUT_ITEMS = [
  { key: 'joy', sel: '#t-joy-base', label: '左移动摇杆' },
  { key: 'buy', sel: '#tb-buy', label: '商店（购买/红皮）' },
  { key: 'tab', sel: '#tb-tab', label: '战绩' },
  { key: 'set', sel: '#tb-pause', label: '设置' },
  { key: 'fl', sel: '#tb-fire-l', label: '左上开火键' },
  { key: 'wk', sel: '#tb-walk', label: '静步开关' },
  { key: 'fr', sel: '#tb-fire-r', label: '主开火键(拖动压枪)' },
  { key: 'sc', sel: '#tb-scope', label: '开镜 / 重刀' },
  { key: 'jp', sel: '#tb-jump', label: '跳跃' },
  { key: 'dk', sel: '#tb-duck', label: '下蹲' },
  { key: 'rl', sel: '#tb-reload', label: '换弹' },
  { key: 'cx', sel: '#tb-ctx', label: '拾取 / 拆包 / 安包' },
  { key: 'wb', sel: '#t-wbar', label: '底部武器栏(整体)' },
  { key: 'wp', sel: '#tb-w-pri', label: '1 主武器', split: true },
  { key: 'ws', sel: '#tb-w-sec', label: '2 副武器', split: true },
  { key: 'wkf', sel: '#tb-w-knf', label: '3 近战刀', split: true },
  { key: 'wc4', sel: '#tw-c4', label: '5 C4 炸弹', split: true },
  { key: 'nhe', sel: '#tn-he', label: '高爆手雷', split: true },
  { key: 'nfl', sel: '#tn-flash', label: '闪光弹', split: true },
  { key: 'nsm', sel: '#tn-smoke', label: '烟雾弹', split: true },
  { key: 'nfi', sel: '#tn-fire', label: '燃烧弹', split: true },
  { key: 'drp', sel: '#tb-drop', label: '丢弃武器', split: true },
  { key: 'ins', sel: '#tb-insp', label: '检视武器', split: true },
];
const ITEM_MAP = Object.fromEntries(TOUCH_LAYOUT_ITEMS.map(it => [it.key, it]));

export const DEFAULT_SPLIT_POS = {
  wp: [0.16, 0.935],
  ws: [0.25, 0.935],
  wkf: [0.33, 0.935],
  wc4: [0.40, 0.935],
  nhe: [0.47, 0.935],
  nfl: [0.53, 0.935],
  nsm: [0.59, 0.935],
  nfi: [0.65, 0.935],
  drp: [0.72, 0.935],
  ins: [0.79, 0.935],
};

export function normalizeTouchLayout(raw) {
  const out = { v: 1, split: !!(raw && raw.split), items: {} };
  const src = raw && typeof raw.items === 'object' && raw.items ? raw.items : {};
  for (const key of Object.keys(src)) {
    if (!hasOwn(ITEM_MAP, key)) continue;
    const it = src[key];
    if (!it || typeof it !== 'object') continue;
    const x = Number(it.x), y = Number(it.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const s = Number.isFinite(Number(it.s)) ? clamp(Number(it.s), 0.65, 1.6) : 1;
    const a = Number.isFinite(Number(it.a)) ? clamp(Number(it.a), 0.35, 1) : 1;
    out.items[key] = {
      x: +clamp(x, 0.03, 0.97).toFixed(4),
      y: +clamp(y, 0.03, 0.97).toFixed(4),
      s: +s.toFixed(2),
      a: +a.toFixed(2),
    };
  }
  return out;
}

export function encodeTouchLayout(raw) {
  const lay = normalizeTouchLayout(raw);
  const k = {};
  for (const [key, cfg] of Object.entries(lay.items)) {
    const meta = ITEM_MAP[key];
    if (!meta) continue;
    if (lay.split && key === 'wb') continue;
    if (!lay.split && meta.split) continue;
    const arr = [
      Math.round(cfg.x * 1000),
      Math.round(cfg.y * 1000),
      Math.round(cfg.s * 100),
      Math.round(cfg.a * 100),
    ];
    while (arr.length > 2 && arr[arr.length - 1] === 100) arr.pop();
    k[key] = arr;
  }
  const json = JSON.stringify({ v: 1, sp: lay.split ? 1 : 0, k });
  const b64 = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `DF1-${b64}`;
}

export function decodeTouchLayout(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/\s+/g, '');
  if (!s.startsWith('DF1-') || s.length > 4096) return null;
  try {
    let b64 = s.slice(4).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const obj = JSON.parse(atob(b64));
    if (!obj || obj.v !== 1 || !obj.k || typeof obj.k !== 'object') return null;
    const items = {};
    for (const [key, val] of Object.entries(obj.k)) {
      if (!hasOwn(ITEM_MAP, key) || !Array.isArray(val) || val.length < 2) continue;
      const x = Number(val[0]) / 1000;
      const y = Number(val[1]) / 1000;
      const sc = val.length >= 3 ? Number(val[2]) / 100 : 1;
      const al = val.length >= 4 ? Number(val[3]) / 100 : 1;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      items[key] = { x, y, s: sc, a: al };
    }
    return normalizeTouchLayout({ v: 1, split: !!obj.sp, items });
  } catch {
    return null;
  }
}

const makePreset = (id, name, desc, rawLayout) => {
  const layout = normalizeTouchLayout(rawLayout);
  return { id, name, desc, tag: '官方', layout, code: encodeTouchLayout(layout) };
};

export const BUILTIN_TOUCH_PRESETS = [
  makePreset('preset-default', '标准默认（合并底栏）', '官方推荐平衡布局，底部武器与投掷物保持一整行居中', { v: 1, split: false, items: {} }),
  makePreset('preset-split', '底栏独立拆开（原位起手）', '保留其它按钮位置，仅将底部武器与 4 种投掷物拆为 10 个独立可拖按键', {
    v: 1,
    split: true,
    items: Object.fromEntries(Object.entries(DEFAULT_SPLIT_POS).map(([k, [x, y]]) => [k, { x, y, s: 1, a: 1 }])),
  }),
  makePreset('preset-gyro-sniper', '陀螺仪狙击（拆开底栏）', '放大主开火与开镜，4 种投掷物独立置右上易点区，适合陀螺仪跟枪甩狙', {
    v: 1,
    split: true,
    items: {
      fl: { x: 0.08, y: 0.49, s: 1.05, a: 0.9 },
      wk: { x: 0.16, y: 0.50, s: 0.95, a: 0.85 },
      fr: { x: 0.81, y: 0.72, s: 1.15, a: 0.95 },
      sc: { x: 0.93, y: 0.62, s: 1.15, a: 0.95 },
      jp: { x: 0.93, y: 0.76, s: 1, a: 0.95 },
      dk: { x: 0.92, y: 0.88, s: 1, a: 0.95 },
      rl: { x: 0.72, y: 0.81, s: 0.95, a: 0.9 },
      wp: { x: 0.24, y: 0.93, s: 1, a: 0.95 },
      ws: { x: 0.33, y: 0.93, s: 1, a: 0.95 },
      wkf: { x: 0.41, y: 0.93, s: 1, a: 0.95 },
      wc4: { x: 0.48, y: 0.93, s: 0.95, a: 0.95 },
      nhe: { x: 0.75, y: 0.25, s: 1.05, a: 0.9 },
      nfl: { x: 0.81, y: 0.25, s: 1.05, a: 0.9 },
      nsm: { x: 0.87, y: 0.25, s: 1.05, a: 0.9 },
      nfi: { x: 0.93, y: 0.25, s: 1.05, a: 0.9 },
      drp: { x: 0.56, y: 0.93, s: 0.95, a: 0.88 },
      ins: { x: 0.63, y: 0.93, s: 0.95, a: 0.88 },
    },
  }),
  makePreset('preset-claw4', '四指爪式竞技（独立拆键）', '左上食指双开火，右上开镜/跳跃，手雷与检视/丢枪贴近指尖独立摆放', {
    v: 1,
    split: true,
    items: {
      fl: { x: 0.08, y: 0.49, s: 1.2, a: 0.95 },
      wk: { x: 0.16, y: 0.50, s: 0.95, a: 0.85 },
      fr: { x: 0.80, y: 0.75, s: 1.1, a: 0.95 },
      sc: { x: 0.92, y: 0.34, s: 1.15, a: 0.95 },
      jp: { x: 0.92, y: 0.56, s: 1.05, a: 0.95 },
      dk: { x: 0.92, y: 0.74, s: 1, a: 0.95 },
      rl: { x: 0.82, y: 0.90, s: 1, a: 0.95 },
      cx: { x: 0.72, y: 0.66, s: 1.05, a: 0.95 },
      wp: { x: 0.31, y: 0.93, s: 1, a: 0.95 },
      ws: { x: 0.40, y: 0.93, s: 1, a: 0.95 },
      wkf: { x: 0.48, y: 0.93, s: 1, a: 0.95 },
      wc4: { x: 0.55, y: 0.93, s: 0.95, a: 0.95 },
      nhe: { x: 0.62, y: 0.93, s: 1.05, a: 0.95 },
      nfl: { x: 0.68, y: 0.93, s: 1.05, a: 0.95 },
      nsm: { x: 0.73, y: 0.80, s: 1.05, a: 0.95 },
      nfi: { x: 0.80, y: 0.60, s: 1.05, a: 0.95 },
      drp: { x: 0.22, y: 0.81, s: 0.95, a: 0.88 },
      ins: { x: 0.29, y: 0.81, s: 0.95, a: 0.88 },
    },
  }),
];

export function detectTouchTablet() {
  if (typeof window === 'undefined') return false;
  if (window.__nativeHost?.isNative) return false;
  const ua = navigator.userAgent || '';
  const iPadDesktopUA = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  const mobileUA = /iPad|iPhone|iPod|Android|Tablet|HarmonyOS/i.test(ua);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return iPadDesktopUA || mobileUA || (coarse && (navigator.maxTouchPoints || 0) > 1);
}

export class TouchGyroController {
  constructor({ settings, saveSettings, onAction }) {
    this.settings = settings;
    this.saveSettings = saveSettings;
    this.onAction = onAction; // (type, payload) => void

    this.isTabletDevice = detectTouchTablet();
    this.active = false;

    // 触屏连续输入状态
    this.moveX = 0;   // 左右 [-1, 1]
    this.moveY = 0;   // 前后 [-1, 1] (+1 前进)
    this.joyWalk = false;
    this.walkLatch = false;
    this.duckLatch = false;
    this.fireRight = false;
    this.fireLeft = false;
    this.altHeld = false;
    this.jumpPulse = 0;
    this.reloadPulse = 0;
    this.useHeld = false;
    this.plantHeld = false;
    this.specUp = false;
    this.specDown = false;
    this.touchDX = 0;
    this.touchDY = 0;

    // 陀螺仪状态
    this.gyroSupported = typeof window !== 'undefined' && ('DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window);
    this.gyroNeedsPerm = typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
    this.gyroGranted = !this.gyroNeedsPerm && this.gyroSupported && window.isSecureContext;
    this.gyroListening = false;
    this.gyroEventsCount = 0;
    this.gyroDX = 0;
    this.gyroDY = 0;
    this._gyroVelX = 0;
    this._gyroVelY = 0;
    this._gyroSampleAt = 0;
    this._gyroInterval = 1 / 60;
    this._gyroFiltX = new OneEuro1D(4.5, 0.08, 2.0);
    this._gyroFiltY = new OneEuro1D(4.5, 0.08, 2.0);
    this._lastMotionAt = 0;
    this._prevOrient = null;
    const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
    this._isAppleMobile = /iPad|iPhone|iPod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
    this._grav = { x: 0, y: 0, z: 0 };
    this._gyroHasGrav = false;
    this._lastLandscapeAng = 0;
    this._gyroDiag = null;
    this._gyroCalState = null;
    this.editing = false;
    this._lastInMatch = false;
    this._joyRest = null;
    this._joyScale = 1;

    // 多指触控追踪
    this._joyTouchId = null;
    this._joyOrigin = { x: 0, y: 0 };
    this._lookTouchId = null;
    this._lookLast = { x: 0, y: 0 };
    this._fireTouchId = null;
    this._fireLast = { x: 0, y: 0 };

    this.buildDOM();
    this.applyLayout(this.settings.touchLayout);
    this.syncVisibility();
    if (this.gyroSupported && window.isSecureContext) this.startGyroListener();
  }

  shouldShowTouch() {
    const mode = this.settings.touchMode || 'auto';
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    return this.isTabletDevice;
  }

  syncVisibility(inMatch = false) {
    this._lastInMatch = inMatch;
    this.active = this.shouldShowTouch();
    document.body.classList.toggle('touch-mode', this.active);
    this.root.classList.toggle('hidden', this.editing ? false : !(this.active && inMatch));
    this.updateGyroPill();
  }

  resetTransient() {
    this.moveX = 0; this.moveY = 0; this.joyWalk = false;
    this.fireRight = false; this.fireLeft = false; this.altHeld = false;
    this.useHeld = false; this.plantHeld = false;
    this.specUp = false; this.specDown = false;
    this.touchDX = 0; this.touchDY = 0;
    this.gyroDX = 0; this.gyroDY = 0;
    this._gyroVelX = 0; this._gyroVelY = 0;
    this._gyroFiltX?.reset(); this._gyroFiltY?.reset();
    if (this._grav) { this._grav.x = 0; this._grav.y = 0; this._grav.z = 0; }
    this._gyroHasGrav = false;
    this._lastLandscapeAng = 0;
    this._gyroCalState = null;
    this._joyTouchId = null; this._lookTouchId = null; this._fireTouchId = null;
    if (this.joyKnob) this.joyKnob.style.transform = 'translate(-50%, -50%)';
    if (this.joyBase) {
      this.joyBase.classList.remove('active');
      if (this._joyRest) {
        this.joyBase.style.left = (this._joyRest.x * 100).toFixed(2) + '%';
        this.joyBase.style.top = (this._joyRest.y * 100).toFixed(2) + '%';
      }
    }
  }

  buildDOM() {
    const root = document.createElement('div');
    root.id = 'touch-ui';
    root.className = 'touch-ui hidden';
    root.innerHTML = `
      <div class="te-backdrop"></div>
      <!-- 左半屏虚拟摇杆区 + 右半屏自由划屏视角区 -->
      <div class="t-joy-zone" id="t-joy-zone">
        <div class="t-joy-base" id="t-joy-base">
          <div class="t-joy-ring"></div>
          <div class="t-joy-knob" id="t-joy-knob"></div>
        </div>
      </div>
      <div class="t-look-zone" id="t-look-zone"></div>

      <!-- 地图固定左上角；战绩/商店/设置各自独立并支持编辑器任意拖动（右上角留给击杀信息，红皮/刀入口在商店内） -->
      <button type="button" class="t-pill t-map" id="tb-map">🗺 大地图</button>
      <button type="button" class="t-pill t-tab t-movable" id="tb-tab">📊 战绩</button>
      <button type="button" class="t-pill buy t-buy t-movable" id="tb-buy">🛒 商店</button>
      <button type="button" class="t-pill t-set t-movable" id="tb-pause">⚙ 设置</button>

      <!-- 左上三指/四指开火键 + 静步开关 -->
      <button type="button" class="t-btn t-fire-left" id="tb-fire-l">🔥<span>开火</span></button>
      <button type="button" class="t-btn t-walk" id="tb-walk">👣<span>静步</span></button>

      <!-- 右侧核心战斗按键群（主开火支持按住拖动压枪、开镜/重刀/近抛、跳、蹲、换弹、智能拾取/拆下包） -->
      <button type="button" class="t-btn t-fire-main" id="tb-fire-r">🔥<span>开火</span></button>
      <button type="button" class="t-btn t-scope" id="tb-scope">🎯<span>开镜</span></button>
      <button type="button" class="t-btn t-jump" id="tb-jump">🦘<span>跳跃</span></button>
      <button type="button" class="t-btn t-duck" id="tb-duck">🧎<span>下蹲</span></button>
      <button type="button" class="t-btn t-reload" id="tb-reload">🔄<span>换弹</span></button>
      <button type="button" class="t-btn t-ctx hidden" id="tb-ctx">🖐<span id="tb-ctx-lbl">拾取</span></button>

      <!-- 底部武器直切栏 + 4 种投掷物独立直切按钮（支持整体拖动或拆开为 10 个独立按键） -->
      <div class="t-wbar" id="t-wbar">
        <button type="button" class="tw-slot" data-slot="primary" id="tb-w-pri"><b>1</b><span id="tw-pri">主武</span></button>
        <button type="button" class="tw-slot" data-slot="secondary" id="tb-w-sec"><b>2</b><span id="tw-sec">副武</span></button>
        <button type="button" class="tw-slot" data-slot="knife" id="tb-w-knf"><b>3</b><span id="tw-knf">刀</span></button>
        <button type="button" class="tw-slot hidden" data-slot="c4" id="tw-c4"><b>5</b><span>C4</span></button>
        <i class="tw-sep"></i>
        <button type="button" class="tw-nade" data-nade="he" id="tn-he">雷</button>
        <button type="button" class="tw-nade" data-nade="flash" id="tn-flash">闪</button>
        <button type="button" class="tw-nade" data-nade="smoke" id="tn-smoke">烟</button>
        <button type="button" class="tw-nade" data-nade="fire" id="tn-fire">火</button>
        <i class="tw-sep"></i>
        <button type="button" class="tw-act" id="tb-drop">丢枪</button>
        <button type="button" class="tw-act" id="tb-insp">检视</button>
      </div>

      <!-- 观战控制条（阵亡或自由观战时显示） -->
      <div class="t-spec-bar" id="t-spec-bar">
        <button type="button" id="ts-prev">◀ 上一位</button>
        <button type="button" id="ts-mode">👁 第一视角</button>
        <button type="button" id="ts-next">下一位 ▶</button>
        <button type="button" id="ts-xray" class="hidden">透视</button>
        <button type="button" id="ts-up" class="ts-fly hidden">↑ 上升</button>
        <button type="button" id="ts-down" class="ts-fly hidden">↓ 下降</button>
      </div>
    `;
    document.body.appendChild(root);
    this.root = root;

    this.joyZone = root.querySelector('#t-joy-zone');
    this.joyBase = root.querySelector('#t-joy-base');
    this.joyKnob = root.querySelector('#t-joy-knob');
    this.lookZone = root.querySelector('#t-look-zone');
    this.el = {
      buy: root.querySelector('#tb-buy'),
      armory: null,
      gyro: null,
      map: root.querySelector('#tb-map'),
      tab: root.querySelector('#tb-tab'),
      pause: root.querySelector('#tb-pause'),
      fireL: root.querySelector('#tb-fire-l'),
      fireR: root.querySelector('#tb-fire-r'),
      walk: root.querySelector('#tb-walk'),
      scope: root.querySelector('#tb-scope'),
      jump: root.querySelector('#tb-jump'),
      duck: root.querySelector('#tb-duck'),
      reload: root.querySelector('#tb-reload'),
      ctx: root.querySelector('#tb-ctx'),
      ctxLbl: root.querySelector('#tb-ctx-lbl'),
      pri: root.querySelector('#tw-pri'),
      sec: root.querySelector('#tw-sec'),
      knf: root.querySelector('#tw-knf'),
      c4: root.querySelector('#tw-c4'),
      he: root.querySelector('#tn-he'),
      flash: root.querySelector('#tn-flash'),
      smoke: root.querySelector('#tn-smoke'),
      fire: root.querySelector('#tn-fire'),
      drop: root.querySelector('#tb-drop'),
      insp: root.querySelector('#tb-insp'),
      tsPrev: root.querySelector('#ts-prev'),
      tsMode: root.querySelector('#ts-mode'),
      tsNext: root.querySelector('#ts-next'),
      tsXray: root.querySelector('#ts-xray'),
      tsUp: root.querySelector('#ts-up'),
      tsDown: root.querySelector('#ts-down'),
    };
    this.el.scopeSpan = this.el.scope.querySelector('span');
    this.slotBtns = [...root.querySelectorAll('.tw-slot')];
    this._hc = {};
    this._ctxCheckT = 0;
    this._ctxDropIdx = -1;

    this.bindTouchEvents();
  }

  bindTouchEvents() {
    const E = this.el;
    const stop = e => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); };

    // 1. 左摇杆多点触控
    const JOY_R = 64;
    this.joyZone.addEventListener('touchstart', e => {
      if (this.editing) return;
      stop(e);
      this.onAction('audioInit');
      if (this._joyTouchId !== null) return;
      const t = e.changedTouches[0];
      this._joyTouchId = t.identifier;
      const sc = this._joyScale || 1;
      const fixedMode = this.joyBase.classList.contains('t-cpos');
      if (fixedMode) {
        const ox = clamp(t.clientX, 74 * sc, innerWidth - 64 * sc);
        const oy = clamp(t.clientY, 64 * sc, innerHeight - 64 * sc);
        this._joyOrigin = { x: ox, y: oy };
        this.joyBase.style.left = ox.toFixed(1) + 'px';
        this.joyBase.style.top = oy.toFixed(1) + 'px';
      } else {
        const rect = this.joyZone.getBoundingClientRect();
        const ox = Math.max(84, Math.min(rect.width - 70, t.clientX - rect.left));
        const oy = Math.max(70, Math.min(rect.height - 70, t.clientY - rect.top));
        this._joyOrigin = { x: rect.left + ox, y: rect.top + oy };
        this.joyBase.style.left = ox + 'px';
        this.joyBase.style.top = oy + 'px';
      }
      this.joyBase.classList.add('active');
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
      this.moveX = 0; this.moveY = 0; this.joyWalk = false;
    }, { passive: false });

    const updateJoy = (t) => {
      const sc = this._joyScale || 1;
      const maxR = JOY_R * sc;
      const dx = t.clientX - this._joyOrigin.x;
      const dy = t.clientY - this._joyOrigin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxR, dist);
      const ang = Math.atan2(dy, dx);
      const kx = (Math.cos(ang) * clamped) / sc, ky = (Math.sin(ang) * clamped) / sc;
      this.joyKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;
      const norm = dist / maxR;
      if (norm < 0.12) {
        this.moveX = 0; this.moveY = 0; this.joyWalk = false;
      } else {
        this.moveX = Math.cos(ang);
        this.moveY = -Math.sin(ang);
        this.joyWalk = norm < 0.52;
      }
    };

    this.joyZone.addEventListener('touchmove', e => {
      if (this.editing) return;
      stop(e);
      for (const t of e.changedTouches) if (t.identifier === this._joyTouchId) updateJoy(t);
    }, { passive: false });

    const endJoy = e => {
      if (this.editing) return;
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyTouchId) {
          this._joyTouchId = null;
          this.moveX = 0; this.moveY = 0; this.joyWalk = false;
          this.joyKnob.style.transform = 'translate(-50%, -50%)';
          this.joyBase.classList.remove('active');
          if (this._joyRest) {
            this.joyBase.style.left = (this._joyRest.x * 100).toFixed(2) + '%';
            this.joyBase.style.top = (this._joyRest.y * 100).toFixed(2) + '%';
          }
        }
      }
    };
    this.joyZone.addEventListener('touchend', endJoy, { passive: false });
    this.joyZone.addEventListener('touchcancel', endJoy, { passive: false });

    // 2. 右半屏自由划屏瞄准（观战死亡时轻点切换观战队友）
    let lookStartAt = 0, lookMoved = 0;
    this.lookZone.addEventListener('touchstart', e => {
      if (this.editing) return;
      stop(e);
      this.onAction('audioInit');
      if (this._lookTouchId !== null) return;
      const t = e.changedTouches[0];
      this._lookTouchId = t.identifier;
      this._lookLast = { x: t.clientX, y: t.clientY };
      lookStartAt = performance.now();
      lookMoved = 0;
    }, { passive: false });

    this.lookZone.addEventListener('touchmove', e => {
      if (this.editing) return;
      stop(e);
      for (const t of e.changedTouches) {
        if (t.identifier === this._lookTouchId) {
          const dx = t.clientX - this._lookLast.x;
          const dy = t.clientY - this._lookLast.y;
          this._lookLast = { x: t.clientX, y: t.clientY };
          lookMoved += Math.abs(dx) + Math.abs(dy);
          this.touchDX += dx * 2.35;
          this.touchDY += dy * 2.35;
        }
      }
    }, { passive: false });

    const endLook = e => {
      if (this.editing) return;
      for (const t of e.changedTouches) {
        if (t.identifier === this._lookTouchId) {
          this._lookTouchId = null;
          if (lookMoved < 10 && performance.now() - lookStartAt < 240) {
            this.onAction('tapLook');
          }
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook, { passive: false });
    this.lookZone.addEventListener('touchcancel', endLook, { passive: false });

    // 3. 右侧主开火键：支持按住开火的同时滑动手指压枪跟枪！
    E.fireR.addEventListener('touchstart', e => {
      if (this.editing) return;
      stop(e);
      this.onAction('audioInit');
      const t = e.changedTouches[0];
      this._fireTouchId = t.identifier;
      this._fireLast = { x: t.clientX, y: t.clientY };
      this.fireRight = true;
      E.fireR.classList.add('held');
    }, { passive: false });
    E.fireR.addEventListener('touchmove', e => {
      if (this.editing) return;
      stop(e);
      for (const t of e.changedTouches) {
        if (t.identifier === this._fireTouchId) {
          const dx = t.clientX - this._fireLast.x;
          const dy = t.clientY - this._fireLast.y;
          this._fireLast = { x: t.clientX, y: t.clientY };
          this.touchDX += dx * 2.2;
          this.touchDY += dy * 2.2;
        }
      }
    }, { passive: false });
    const endFireR = e => {
      if (this.editing) return;
      for (const t of e.changedTouches) {
        if (t.identifier === this._fireTouchId) {
          this._fireTouchId = null;
          this.fireRight = false;
          E.fireR.classList.remove('held');
        }
      }
    };
    E.fireR.addEventListener('touchend', endFireR, { passive: false });
    E.fireR.addEventListener('touchcancel', endFireR, { passive: false });
    // 桌面鼠标预览测试兼容
    E.fireR.addEventListener('mousedown', e => { if (this.editing) return; stop(e); this.fireRight = true; E.fireR.classList.add('held'); });
    addEventListener('mouseup', () => { if (this.fireRight && this._fireTouchId === null) { this.fireRight = false; E.fireR.classList.remove('held'); } });

    // 通用按住型 / 轻触型按钮绑定（同时兼容 Touch 与 Pointer 桌面调试）
    const bindHold = (btn, onChange) => {
      const down = e => { if (this.editing) return; stop(e); this.onAction('audioInit'); btn.classList.add('held'); onChange(true); };
      const up = e => { if (this.editing) return; stop(e); btn.classList.remove('held'); onChange(false); };
      btn.addEventListener('touchstart', down, { passive: false });
      btn.addEventListener('touchend', up, { passive: false });
      btn.addEventListener('touchcancel', up, { passive: false });
      btn.addEventListener('mousedown', down);
      btn.addEventListener('mouseup', up);
      btn.addEventListener('mouseleave', () => { if (this.editing) return; if (btn.classList.contains('held')) { btn.classList.remove('held'); onChange(false); } });
    };
    const bindTap = (btn, fn) => {
      let lastTap = 0;
      const fire = e => {
        if (this.editing) return;
        stop(e);
        const now = performance.now();
        if (now - lastTap < 80) return;
        lastTap = now;
        this.onAction('audioInit');
        fn();
      };
      btn.addEventListener('touchstart', fire, { passive: false });
      btn.addEventListener('click', fire);
    };

    bindHold(E.fireL, on => { this.fireLeft = on; });
    bindHold(E.scope, on => { this.altHeld = on; });
    bindTap(E.jump, () => { this.jumpPulse = 0.12; });
    bindTap(E.reload, () => { this.reloadPulse = 0.12; });
    const bindToggleOrHold = (btn, stateKey, modeKey) => {
      if (!btn) return;
      const setSt = (on) => { this[stateKey] = on; btn.classList.toggle('latched', on); };
      btn.addEventListener('touchstart', e => {
        if (this.editing) return; stop(e); this.onAction('audioInit');
        if (this.settings[modeKey] === 'hold') setSt(true);
        else setSt(!this[stateKey]);
      }, { passive: false });
      const up = e => {
        if (this.editing) return; stop(e);
        if (this.settings[modeKey] === 'hold') setSt(false);
      };
      btn.addEventListener('touchend', up, { passive: false });
      btn.addEventListener('touchcancel', up, { passive: false });
    };
    bindToggleOrHold(E.duck, 'duckLatch', 'crouchMode');
    bindToggleOrHold(E.walk, 'walkLatch', 'walkMode');

    // 智能交互键（拾取 / 按住拆包 / 按住下包）
    bindHold(E.ctx, on => {
      if (this._ctxMode === 'defuse') this.useHeld = on;
      else if (this._ctxMode === 'plant') {
        if (on) this.onAction('slot', 'c4');
        this.useHeld = on;
        this.plantHeld = on;
      } else if (on) {
        this.onAction('use');
      }
    });

    // 武器与四类独立投掷物按钮
    this.root.querySelectorAll('.tw-slot').forEach(b => bindTap(b, () => this.onAction('slot', b.dataset.slot)));
    this.root.querySelectorAll('.tw-nade').forEach(b => bindTap(b, () => this.onAction('nade', b.dataset.nade)));
    bindTap(E.drop, () => this.onAction('drop'));
    bindTap(E.insp, () => this.onAction('inspect'));

    // 快捷功能键（商店 / 大地图 / 战绩 / 设置）
    bindTap(E.buy, () => this.onAction('buy'));
    bindTap(E.map, () => this.onAction('map'));
    bindHold(E.tab, on => this.onAction('scoreboard', on));
    bindTap(E.pause, () => this.onAction('pause'));

    // 观战栏
    bindTap(E.tsPrev, () => this.onAction('specPrev'));
    bindTap(E.tsMode, () => this.onAction('specMode'));
    bindTap(E.tsNext, () => this.onAction('specNext'));
    bindTap(E.tsXray, () => this.onAction('specXray'));
    bindHold(E.tsUp, on => { this.specUp = on; });
    bindHold(E.tsDown, on => { this.specDown = on; });
  }

  // ---------------- 自定义键位布局应用与可视化拖拽编辑器 ----------------
  applyLayout(rawLayout) {
    const lay = normalizeTouchLayout(rawLayout);
    this.currentLayout = lay;
    const wbar = this.root.querySelector('#t-wbar');
    if (wbar) wbar.classList.toggle('split', !!lay.split);
    this.root.classList.toggle('wbar-split', !!lay.split);

    for (const meta of TOUCH_LAYOUT_ITEMS) {
      const el = this.root.querySelector(meta.sel);
      if (!el) continue;
      el.classList.remove('t-cpos');
      el.style.left = '';
      el.style.top = '';
      el.style.removeProperty('--ts');
      el.style.removeProperty('--ta');
    }
    this.joyZone.style.cssText = '';
    this.lookZone.style.cssText = '';
    this._joyRest = null;
    this._joyScale = 1;

    for (const meta of TOUCH_LAYOUT_ITEMS) {
      const el = this.root.querySelector(meta.sel);
      if (!el) continue;
      if (meta.split && !lay.split) continue;
      if (meta.key === 'wb' && lay.split) continue;
      let cfg = lay.items[meta.key];
      if (!cfg && meta.split && lay.split) {
        const dp = DEFAULT_SPLIT_POS[meta.key] || [0.5, 0.9];
        cfg = { x: dp[0], y: dp[1], s: 1, a: 1 };
      }
      if (!cfg) continue;
      el.classList.add('t-cpos');
      el.style.left = (cfg.x * 100).toFixed(2) + '%';
      el.style.top = (cfg.y * 100).toFixed(2) + '%';
      el.style.setProperty('--ts', String(cfg.s));
      el.style.setProperty('--ta', String(cfg.a));
      if (meta.key === 'joy') {
        this._joyRest = { x: cfg.x, y: cfg.y };
        this._joyScale = cfg.s;
        if (cfg.x > 0.55) {
          this.joyZone.style.left = 'auto'; this.joyZone.style.right = '0';
          this.lookZone.style.right = 'auto'; this.lookZone.style.left = '0';
        }
        if (cfg.y < 0.45) {
          this.joyZone.style.height = Math.min(100, Math.round((1 - cfg.y) * 100 + 24)) + 'vh';
        }
      }
    }
  }

  openEditor({ onSave, onSaveToLibrary, onCancel } = {}) {
    if (this.editing) return;
    this.editing = true;
    this._editorCb = { onSave, onSaveToLibrary, onCancel };
    this._draft = normalizeTouchLayout(this.settings.touchLayout);
    this._edSelected = null;
    this._edDrag = null;
    this._edDrawer = '';

    this.root.classList.add('editing');
    this.root.classList.remove('hidden');
    document.body.classList.add('touch-editing');
    this.applyLayout(this._draft);

    const bar = document.createElement('div');
    bar.id = 'te-bar';
    bar.className = 'te-bar';
    bar.innerHTML = `
      <div class="te-row te-head">
        <span class="te-title">🎛 自定义触屏键位 <small id="te-sel">点按并拖动任意按键，或切换「拆开底部栏」</small></span>
        <button type="button" class="te-btn" id="te-dock">⇅ 移至底部</button>
      </div>
      <div class="te-row te-props hidden" id="te-props">
        <label>大小 <input type="range" id="te-scale" min="0.65" max="1.6" step="0.05" value="1"> <b id="te-scale-v">1.00×</b></label>
        <label>透明 <input type="range" id="te-alpha" min="0.35" max="1" step="0.05" value="1"> <b id="te-alpha-v">100%</b></label>
        <button type="button" class="te-btn" id="te-reset-one">归位此键</button>
      </div>
      <div class="te-row te-acts">
        <button type="button" class="te-btn" id="te-split"></button>
        <button type="button" class="te-btn" id="te-copy">📋 复制键位码</button>
        <button type="button" class="te-btn" id="te-import-btn">📥 导入键位码</button>
        <button type="button" class="te-btn" id="te-lib-btn">💾 存到键位码库</button>
        <button type="button" class="te-btn" id="te-reset">↺ 恢复默认</button>
        <button type="button" class="te-btn" id="te-cancel">取消</button>
        <button type="button" class="te-btn primary" id="te-save">✅ 保存并返回</button>
      </div>
      <div class="te-drawer hidden" id="te-drawer">
        <input type="text" id="te-in" value="">
        <button type="button" class="te-btn primary" id="te-in-ok">确定</button>
        <button type="button" class="te-btn" id="te-in-no">关闭</button>
      </div>
      <div class="te-msg" id="te-msg"></div>`;
    document.body.appendChild(bar);
    this._edBar = bar;

    const $ = id => bar.querySelector(id);
    const setMsg = (txt) => { $('#te-msg').textContent = txt || ''; };
    const syncToolbar = () => {
      $('#te-split').textContent = this._draft.split ? '🔗 合并底部栏' : '✂ 拆开底部栏';
      $('#te-split').classList.toggle('on', !!this._draft.split);
      const key = this._edSelected;
      const meta = key ? ITEM_MAP[key] : null;
      const props = $('#te-props');
      if (!meta || (meta.split && !this._draft.split) || (key === 'wb' && this._draft.split)) {
        props.classList.add('hidden');
        $('#te-sel').textContent = '商店 / 战绩 / 设置 / 底部栏均可单独拖动，地图固定在左上角';
        return;
      }
      props.classList.remove('hidden');
      const cfg = this._draft.items[key] || this._measureItem(key);
      $('#te-sel').textContent = `${meta.label} · X ${Math.round(cfg.x * 100)}% Y ${Math.round(cfg.y * 100)}% · ${cfg.s.toFixed(2)}×`;
      $('#te-scale').value = String(cfg.s);
      $('#te-scale-v').textContent = `${cfg.s.toFixed(2)}×`;
      $('#te-alpha').value = String(cfg.a);
      $('#te-alpha-v').textContent = `${Math.round(cfg.a * 100)}%`;
    };
    this._syncEditorToolbar = syncToolbar;

    const selectKey = (key) => {
      this.root.querySelectorAll('.te-active').forEach(el => el.classList.remove('te-active'));
      this._edSelected = key;
      if (key && ITEM_MAP[key]) {
        const el = this.root.querySelector(ITEM_MAP[key].sel);
        if (el) el.classList.add('te-active');
      }
      syncToolbar();
    };

    const ensureDraftItem = (key) => {
      if (!this._draft.items[key]) this._draft.items[key] = this._measureItem(key);
      const cfg = this._draft.items[key];
      const el = this.root.querySelector(ITEM_MAP[key]?.sel || '');
      if (el) {
        el.classList.add('t-cpos');
        el.style.left = (cfg.x * 100).toFixed(2) + '%';
        el.style.top = (cfg.y * 100).toFixed(2) + '%';
        el.style.setProperty('--ts', String(cfg.s));
        el.style.setProperty('--ta', String(cfg.a));
      }
      return cfg;
    };

    const resolveKeyFromTarget = (target) => {
      if (!target || target === this.root) return null;
      for (const meta of TOUCH_LAYOUT_ITEMS) {
        if (meta.split && !this._draft.split) continue;
        if (meta.key === 'wb' && this._draft.split) continue;
        const el = this.root.querySelector(meta.sel);
        if (el && (el === target || el.contains(target))) return meta.key;
      }
      return null;
    };

    this._onEdDown = (e) => {
      if (!this.editing || !e.isPrimary) return;
      if (bar.contains(e.target)) return;
      const key = resolveKeyFromTarget(e.target);
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      const el = this.root.querySelector(ITEM_MAP[key].sel);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      ensureDraftItem(key);
      selectKey(key);
      this._edDrag = { key, el, pid: e.pointerId, offX: e.clientX - cx, offY: e.clientY - cy };
      try { el.setPointerCapture?.(e.pointerId); } catch { }
    };
    this._onEdMove = (e) => {
      const d = this._edDrag;
      if (!d || e.pointerId !== d.pid) return;
      e.preventDefault();
      const x = +clamp((e.clientX - d.offX) / Math.max(1, innerWidth), 0.03, 0.97).toFixed(4);
      const y = +clamp((e.clientY - d.offY) / Math.max(1, innerHeight), 0.03, 0.97).toFixed(4);
      const cfg = ensureDraftItem(d.key);
      cfg.x = x; cfg.y = y;
      d.el.style.left = (x * 100).toFixed(2) + '%';
      d.el.style.top = (y * 100).toFixed(2) + '%';
      syncToolbar();
    };
    this._onEdUp = (e) => {
      const d = this._edDrag;
      if (!d || e.pointerId !== d.pid) return;
      try { d.el.releasePointerCapture?.(e.pointerId); } catch { }
      this._edDrag = null;
      this.applyLayout(this._draft);
      if (this._edSelected) {
        this.root.querySelector(ITEM_MAP[this._edSelected]?.sel || '')?.classList.add('te-active');
      }
      syncToolbar();
    };
    this.root.addEventListener('pointerdown', this._onEdDown);
    window.addEventListener('pointermove', this._onEdMove);
    window.addEventListener('pointerup', this._onEdUp);
    window.addEventListener('pointercancel', this._onEdUp);

    $('#te-dock').onclick = () => {
      const bot = bar.classList.toggle('dock-bottom');
      $('#te-dock').textContent = bot ? '⇅ 移至顶部' : '⇅ 移至底部';
    };
    $('#te-scale').oninput = () => {
      if (!this._edSelected) return;
      const cfg = ensureDraftItem(this._edSelected);
      cfg.s = +clamp(+$('#te-scale').value, 0.65, 1.6).toFixed(2);
      this.root.querySelector(ITEM_MAP[this._edSelected]?.sel || '')?.style.setProperty('--ts', String(cfg.s));
      syncToolbar();
    };
    $('#te-alpha').oninput = () => {
      if (!this._edSelected) return;
      const cfg = ensureDraftItem(this._edSelected);
      cfg.a = +clamp(+$('#te-alpha').value, 0.35, 1).toFixed(2);
      this.root.querySelector(ITEM_MAP[this._edSelected]?.sel || '')?.style.setProperty('--ta', String(cfg.a));
      syncToolbar();
    };
    $('#te-reset-one').onclick = () => {
      const key = this._edSelected;
      if (!key) return;
      if (ITEM_MAP[key]?.split) {
        const dp = DEFAULT_SPLIT_POS[key] || [0.5, 0.9];
        this._draft.items[key] = { x: dp[0], y: dp[1], s: 1, a: 1 };
      } else {
        delete this._draft.items[key];
      }
      this.applyLayout(this._draft);
      if (key) this.root.querySelector(ITEM_MAP[key]?.sel || '')?.classList.add('te-active');
      syncToolbar();
      setMsg(`已归位「${ITEM_MAP[key]?.label || key}」`);
    };

    $('#te-split').onclick = () => {
      if (!this._draft.split) {
        for (const meta of TOUCH_LAYOUT_ITEMS) {
          if (!meta.split) continue;
          if (!this._draft.items[meta.key]) this._draft.items[meta.key] = this._measureItem(meta.key);
        }
        this._draft.split = true;
        if (this._edSelected === 'wb') this._edSelected = 'wp';
        setMsg('已拆开底部武器与投掷物，可逐个拖动位置！');
      } else {
        this._draft.split = false;
        if (this._edSelected && ITEM_MAP[this._edSelected]?.split) this._edSelected = 'wb';
        setMsg('已合并为整行底部武器栏');
      }
      this.applyLayout(this._draft);
      selectKey(this._edSelected);
    };

    $('#te-copy').onclick = async () => {
      const code = encodeTouchLayout(this._draft);
      let ok = false;
      try { await navigator.clipboard.writeText(code); ok = true; } catch { }
      setMsg(ok ? `✅ 已复制键位码：${code.slice(0, 26)}…` : `键位码：${code}`);
    };

    const openDrawer = (mode) => {
      this._edDrawer = mode;
      const dr = $('#te-drawer'), inp = $('#te-in');
      dr.classList.remove('hidden');
      if (mode === 'import') {
        inp.value = ''; inp.maxLength = 4096; inp.placeholder = '在此粘贴 DF1-... 键位码';
        $('#te-in-ok').textContent = '应用键位码';
      } else {
        inp.value = ''; inp.maxLength = 24; inp.placeholder = '输入方案名称，如 四指AWP';
        $('#te-in-ok').textContent = '保存到库';
      }
      inp.focus();
    };
    $('#te-import-btn').onclick = () => openDrawer('import');
    $('#te-lib-btn').onclick = () => openDrawer('savelib');
    $('#te-in-no').onclick = () => { this._edDrawer = ''; $('#te-drawer').classList.add('hidden'); };
    $('#te-in-ok').onclick = () => {
      const val = $('#te-in').value.trim();
      if (this._edDrawer === 'import') {
        const parsed = decodeTouchLayout(val);
        if (!parsed) { setMsg('⚠ 键位码无效，请完整复制 DF1-... 开头的内容'); return; }
        this._draft = parsed;
        this.applyLayout(this._draft);
        selectKey(null);
        $('#te-drawer').classList.add('hidden');
        this._edDrawer = '';
        setMsg('✅ 已导入并应用键位码！点「保存并返回」生效');
      } else if (this._edDrawer === 'savelib') {
        const res = this._editorCb?.onSaveToLibrary?.(val, this._draft);
        $('#te-drawer').classList.add('hidden');
        this._edDrawer = '';
        setMsg(res?.msg || '✅ 已保存到键位码库');
      }
    };

    $('#te-reset').onclick = () => {
      this._draft = { v: 1, split: false, items: {} };
      this.applyLayout(this._draft);
      selectKey(null);
      setMsg('已恢复默认按键布局');
    };
    $('#te-cancel').onclick = () => this.closeEditor(false);
    $('#te-save').onclick = () => this.closeEditor(true);

    syncToolbar();
  }

  _measureItem(key) {
    const meta = ITEM_MAP[key];
    const el = meta ? this.root.querySelector(meta.sel) : null;
    if (!el) {
      const dp = DEFAULT_SPLIT_POS[key] || [0.5, 0.5];
      return { x: dp[0], y: dp[1], s: 1, a: 1 };
    }
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) {
      const dp = DEFAULT_SPLIT_POS[key] || [0.5, 0.5];
      return { x: dp[0], y: dp[1], s: 1, a: 1 };
    }
    return {
      x: +clamp((r.left + r.width / 2) / Math.max(1, innerWidth), 0.03, 0.97).toFixed(4),
      y: +clamp((r.top + r.height / 2) / Math.max(1, innerHeight), 0.03, 0.97).toFixed(4),
      s: 1,
      a: 1,
    };
  }

  closeEditor(save = false) {
    if (!this.editing) return;
    const draft = normalizeTouchLayout(this._draft);
    const cb = this._editorCb || {};
    this.editing = false;
    this._edDrag = null;
    this._editorCb = null;
    this.root.removeEventListener('pointerdown', this._onEdDown);
    window.removeEventListener('pointermove', this._onEdMove);
    window.removeEventListener('pointerup', this._onEdUp);
    window.removeEventListener('pointercancel', this._onEdUp);
    this._edBar?.remove();
    this._edBar = null;
    this.root.classList.remove('editing');
    this.root.querySelectorAll('.te-active').forEach(el => el.classList.remove('te-active'));
    document.body.classList.remove('touch-editing');
    if (save) {
      this.settings.touchLayout = draft;
      this.applyLayout(draft);
      this.syncVisibility(this._lastInMatch);
      cb.onSave?.(draft);
    } else {
      this.applyLayout(this.settings.touchLayout);
      this.syncVisibility(this._lastInMatch);
      cb.onCancel?.();
    }
  }

  // ---------------- 陀螺仪权限与传感器监听 ----------------
  async handleGyroButtonTap() {
    if (!window.isSecureContext && location.protocol === 'http:') {
      this.onAction('needHttpsForGyro');
      return;
    }
    if (this.gyroNeedsPerm && !this.gyroGranted) {
      const ok = await this.requestGyroPermission();
      if (!ok) {
        this.onAction('toast', '陀螺仪权限未授予（请在浏览器网站设置中允许“动作与方向”访问）');
        return;
      }
      if ((this.settings.gyroMode || 'always') === 'off') this.settings.gyroMode = 'always';
      this.saveSettings?.();
      this.updateGyroPill();
      this.onAction('toast', '已开启 iPad 陀螺仪瞄准！');
      return;
    }
    // 已授权：在「全程陀螺仪 → 仅开镜陀螺仪 → 关闭」三档间快捷切换
    const order = ['always', 'scope', 'off'];
    const cur = this.settings.gyroMode || 'always';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    this.settings.gyroMode = next;
    this.saveSettings?.();
    if (next !== 'off' && !this.gyroListening) this.startGyroListener();
    this.updateGyroPill();
    const label = { always: '陀螺仪：全程开启', scope: '陀螺仪：仅开镜开启', off: '陀螺仪：已关闭' }[next];
    this.onAction('toast', label);
  }

  async requestGyroPermission() {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const res = await DeviceMotionEvent.requestPermission();
        if (res !== 'granted') return false;
      } else if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') return false;
      }
      this.gyroGranted = true;
      this.startGyroListener();
      this.updateGyroPill();
      return true;
    } catch (err) {
      console.warn('[DEFUSAL] Gyro permission error:', err);
      return false;
    }
  }

  startGyroListener() {
    if (this.gyroListening || typeof window === 'undefined') return;
    this.gyroListening = true;

    // 优先使用无万向节死锁、零罗盘漂移的物理三轴角速度 (DeviceMotionEvent.rotationRate, 单位 deg/s)
    // 通过 One-Euro 自适应低通滤波 + 按渲染帧 dt 连续角速度积分，彻底消除 iPad 传感器 60Hz 与 120Hz 渲染错频引起的“一顿一顿”阶梯抖动
    window.addEventListener('devicemotion', (e) => {
      const rr = e.rotationRate;
      if (!rr || (rr.alpha === null && rr.beta === null && rr.gamma === null)) return;
      if (!this.gyroGranted) { this.gyroGranted = true; this.updateGyroPill(); }
      const now = performance.now();
      const rawIv = clamp(e.interval > 1 ? e.interval / 1000 : (e.interval > 0 ? e.interval : 1 / 60), 0.004, 0.05);
      const elapsed = this._lastMotionAt > 0 ? (now - this._lastMotionAt) / 1000 : rawIv;
      const sampleDt = (this._lastMotionAt > 0 && elapsed >= rawIv * 0.25 && elapsed <= rawIv * 2.5)
        ? rawIv
        : clamp(elapsed || rawIv, 0.004, 0.05);
      this._lastMotionAt = now;
      this._gyroInterval = rawIv;
      this.gyroEventsCount++;

      const mode = this.settings.gyroMode || 'always';
      if (mode === 'off') {
        this._gyroVelX = 0; this._gyroVelY = 0;
        this._gyroFiltX.reset(); this._gyroFiltY.reset();
        return;
      }

      // 从 accelerationIncludingGravity（扣除线性加速度）提取稳定单位“世界向上”向量，区分 iOS 与 Android 符号约定
      const ag = e.accelerationIncludingGravity;
      if (ag && Number.isFinite(ag.x) && Number.isFinite(ag.y) && Number.isFinite(ag.z)) {
        const la = e.acceleration;
        const hasLin = !!(la && Number.isFinite(la.x) && Number.isFinite(la.y) && Number.isFinite(la.z));
        const sign = this._isAppleMobile ? -1 : 1;
        const rx = (ag.x - (hasLin ? la.x : 0)) * sign;
        const ry = (ag.y - (hasLin ? la.y : 0)) * sign;
        const rz = (ag.z - (hasLin ? la.z : 0)) * sign;
        const len = Math.hypot(rx, ry, rz);
        if (len > 2.5 && len < 25) {
          const nx = rx / len, ny = ry / len, nz = rz / len;
          if (!this._gyroHasGrav) {
            this._grav.x = nx; this._grav.y = ny; this._grav.z = nz;
            this._gyroHasGrav = true;
          } else {
            const tau = hasLin ? 0.08 : 0.18;
            const k = 1 - Math.exp(-sampleDt / tau);
            const gx = this._grav.x + (nx - this._grav.x) * k;
            const gy2 = this._grav.y + (ny - this._grav.y) * k;
            const gz = this._grav.z + (nz - this._grav.z) * k;
            const gl = Math.hypot(gx, gy2, gz);
            if (gl > 1e-4) { this._grav.x = gx / gl; this._grav.y = gy2 / gl; this._grav.z = gz / gl; }
          }
        }
      }

      // W3C 现行规范与 WebKit/Blink/Gecko 实现一致：rotationRate.{beta,gamma,alpha} 依次对应物理 (X_dev, Y_dev, Z_dev) 轴角速度 (deg/s)
      const rx = rr.beta || 0;   // 绕 +X_dev 轴（设备水平轴，俯仰）
      const ry = rr.gamma || 0;  // 绕 +Y_dev 轴（设备垂直轴，翻滚）
      const rz = rr.alpha || 0;  // 绕 +Z_dev 轴（垂直屏幕轴，偏航）
      const ang = this._screenAngleDeg();
      const { x: gx, y: gyv, z: gz } = this._grav;
      let wx = rx, wy = ry, wz = rz;
      let ux = gx, uy = gyv, uz = gz;
      if (ang === 90) {
        // landscape-primary（逆时针横屏: +X_s = -Y_dev, +Y_s = +X_dev）
        wx = -ry; wy = rx; wz = rz;
        ux = -gyv; uy = gx; uz = gz;
      } else if (ang === 270 || ang === -90) {
        // landscape-secondary（顺时针横屏: +X_s = +Y_dev, +Y_s = -X_dev）
        wx = ry; wy = -rx; wz = rz;
        ux = gyv; uy = -gx; uz = gz;
      } else if (ang === 180 || ang === -180) {
        wx = -rx; wy = -ry; wz = rz;
        ux = -gx; uy = -gyv; uz = gz;
      }

      if (this._gyroCalState) this._stepGyroCal(wx, wy, wz, sampleDt);

      // Jibb Smart Player Space：垂直保持屏幕局部俯仰，水平绕重力竖直轴旋转（竖持/斜持/平放都准；仰卧举在头顶朝下时平滑切回屏幕轴）
      const cal = this.settings.gyroCal;
      const hasCal = !!(
        cal &&
        (cal.yawAxis === 0 || cal.yawAxis === 1 || cal.yawAxis === 2) &&
        (cal.pitchAxis === 0 || cal.pitchAxis === 1 || cal.pitchAxis === 2) &&
        cal.yawAxis !== cal.pitchAxis &&
        (cal.yawSign === 1 || cal.yawSign === -1) &&
        (cal.pitchSign === 1 || cal.pitchSign === -1)
      );
      const space = this.settings.gyroSpace === 'local' ? 'local' : 'player';
      let dRight, dUp;
      if (hasCal) {
        const sv = [wx, wy, wz];
        dRight = sv[cal.yawAxis] * cal.yawSign;
        dUp = sv[cal.pitchAxis] * cal.pitchSign;
      } else {
        dUp = wx;
        if (space === 'player' && this._gyroHasGrav) {
          const overheadBlend = uz < -0.35 ? clamp((-0.35 - uz) / 0.35, 0, 1) : 0;
          const worldYaw = wx * ux + wy * uy + wz * uz;
          const mag = Math.hypot(wy, wz);
          const playerYaw = clamp(worldYaw * 1.41, -mag, mag);
          dRight = playerYaw * (1 - overheadBlend) + wy * overheadBlend;
        } else {
          dRight = wy;
        }
      }
      this._gyroDiag = { ang, space, hasGrav: this._gyroHasGrav, ux, uy, uz, rx, ry, rz, wx, wy, wz, dRight, dUp, cal: hasCal };

      const fx = this._gyroFiltX.filter(dRight, sampleDt);
      const fy = this._gyroFiltY.filter(dUp, sampleDt);
      this._gyroVelX = softDeadzone(fx, 0.14);
      this._gyroVelY = softDeadzone(fy, 0.14);
      this._gyroSampleAt = now;
    }, { passive: true });

    window.addEventListener('orientationchange', () => {
      this._gyroFiltX.reset();
      this._gyroFiltY.reset();
    }, { passive: true });

    // 备用兜底：若个别设备只派发 deviceorientation 无 rotationRate
    window.addEventListener('deviceorientation', (e) => {
      if (this.gyroEventsCount > 0) return;
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const cur = { a: e.alpha, b: e.beta, g: e.gamma };
      if (!this._prevOrient) { this._prevOrient = cur; return; }
      let da = cur.a - this._prevOrient.a;
      if (da > 180) da -= 360; else if (da < -180) da += 360;
      const db = cur.b - this._prevOrient.b;
      const dg = cur.g - this._prevOrient.g;
      this._prevOrient = cur;
      if ((this.settings.gyroMode || 'always') === 'off') return;
      const ang = this._screenAngleDeg();
      const dRight = -da;
      const dUp = ang === 90 ? -dg : (ang === -90 || ang === 270) ? dg : db;
      this.gyroDX += dRight;
      this.gyroDY += -dUp;
    }, { passive: true });
  }

  startGyroCal(onUpdate) {
    if (!this.gyroListening && typeof window !== 'undefined') this.startGyroListener();
    this._gyroCalState = { step: 1, acc: [0, 0, 0], yaw: null, onUpdate };
    onUpdate?.({ step: 1, text: '第 1/2 步：请平稳向右转动 iPad…' });
  }

  cancelGyroCal() {
    this._gyroCalState = null;
  }

  _stepGyroCal(wx, wy, wz, dt) {
    const st = this._gyroCalState;
    if (!st) return;
    if (Math.hypot(wx, wy, wz) < 8) return;
    st.acc[0] += wx * dt;
    st.acc[1] += wy * dt;
    st.acc[2] += wz * dt;
    let best = -1, bestAbs = 0;
    for (let i = 0; i < 3; i++) {
      if (st.step === 2 && st.yaw && i === st.yaw.axis) continue;
      const a = Math.abs(st.acc[i]);
      if (a > bestAbs) { bestAbs = a; best = i; }
    }
    if (best < 0 || bestAbs < 12) return;
    const sign = st.acc[best] >= 0 ? 1 : -1;
    if (st.step === 1) {
      st.yaw = { axis: best, sign };
      st.step = 2;
      st.acc = [0, 0, 0];
      st.onUpdate?.({ step: 2, text: '第 2/2 步：请平稳向上抬起 iPad…' });
    } else {
      const cal = { yawAxis: st.yaw.axis, yawSign: st.yaw.sign, pitchAxis: best, pitchSign: sign };
      const cb = st.onUpdate;
      this._gyroCalState = null;
      this.settings.gyroCal = cal;
      this._gyroFiltX.reset();
      this._gyroFiltY.reset();
      this.saveSettings?.();
      cb?.({ done: true, cal, text: '✅ 校准完成，已保存' });
    }
  }

  _screenAngleDeg() {
    const norm = (a) => ((Math.round(a / 90) * 90) % 360 + 360) % 360;
    let ang = 0;
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
      ang = norm(screen.orientation.angle);
    } else if (typeof window !== 'undefined' && typeof window.orientation === 'number') {
      ang = norm(window.orientation);
    } else if (typeof innerWidth !== 'undefined' && typeof innerHeight !== 'undefined') {
      ang = innerWidth > innerHeight ? 90 : 0;
    }

    // 修复 iPadOS Stage Manager / Safari 中横屏时 ang 依旧返回 0 的严重 Bug
    if (ang === 0 && typeof innerWidth !== 'undefined' && innerWidth > innerHeight && this._isAppleMobile) {
      if (this._gyroHasGrav) {
        const { x, y } = this._grav;
        // 如果重力主要在 X 轴上，说明设备是横屏持握。
        // iOS 中 ag 被 sign=-1 翻转后代表“抵抗重力的支持力”（即永远指向上方）。
        // Home 键在右（Landscape Primary）：物理 X 指向上，所以 x > 0。此时应为 90 度。
        // Home 键在左（Landscape Secondary）：物理 X 指向下，所以 x < 0。此时应为 270 度。
        if (Math.abs(x) > Math.abs(y) + 0.15 && Math.abs(x) > 0.25) {
          this._lastLandscapeAng = x > 0 ? 90 : 270;
        } else if (Math.abs(y) > Math.abs(x) + 0.35 && Math.abs(y) > 0.5) {
          return y > 0 ? 0 : 180;
        }
        if (this._lastLandscapeAng) return this._lastLandscapeAng;
      }
      return 90; // 强制兜底横屏
    }
    return ang;
  }

  updateGyroPill() {
    const btn = this.el?.gyro;
    if (!btn) return;
    const mode = this.settings.gyroMode || 'always';
    if (!window.isSecureContext && location.protocol === 'http:') {
      btn.textContent = '🎯 启用陀螺仪(HTTPS)';
      btn.className = 't-pill gyro warn';
    } else if (this.gyroNeedsPerm && !this.gyroGranted) {
      btn.textContent = '🎯 点此开启陀螺仪';
      btn.className = 't-pill gyro warn';
    } else if (mode === 'off') {
      btn.textContent = '🎯 陀螺仪: 关';
      btn.className = 't-pill gyro off';
    } else if (mode === 'scope') {
      btn.textContent = '🎯 陀螺仪: 开镜';
      btn.className = 't-pill gyro on';
    } else {
      btn.textContent = '🎯 陀螺仪: 全程';
      btn.className = 't-pill gyro on';
    }
  }

  _txt(k, el, val) {
    if (!el) return;
    const s = String(val);
    if (this._hc[k] !== s) { this._hc[k] = s; el.textContent = s; }
  }
  _cls(k, el, cls, on) {
    if (!el) return;
    const b = !!on;
    if (this._hc[k] !== b) { this._hc[k] = b; el.classList.toggle(cls, b); }
  }

  // 每帧由 main.js 调用：同步 HUD 武器/投掷物/拆下包状态（带脏检查缓存，稳态零 DOM 写入），并输出触控+陀螺仪输入增量
  updateHUDState(game, dt, view = null, canXray = false, canSwitchMode = true) {
    if (this.jumpPulse > 0) this.jumpPulse = Math.max(0, this.jumpPulse - dt);
    if (this.reloadPulse > 0) this.reloadPulse = Math.max(0, this.reloadPulse - dt);
    if (this.editing) {
      this._cls('isSpec', this.root, 'spectating', false);
      this._cls('specFree', this.root, 'spec-free', false);
      return;
    }
    if (!this.active || !game?.local) return;

    const me = game.local;
    const E = this.el;
    const isSpec = !me.alive;
    this._cls('isSpec', this.root, 'spectating', isSpec);
    if (isSpec) {
      const mode = canSwitchMode ? (view?.specMode || 'first') : 'first';
      this._cls('specFree', this.root, 'spec-free', mode === 'free');
      this._cls('tsModeH', E.tsMode, 'hidden', !canSwitchMode);
      this._txt('tsMode', E.tsMode, mode === 'free' ? '👁 自由视角' : mode === 'third' ? '👁 第三人称' : '👁 第一视角');
      this._cls('tsXrayH', E.tsXray, 'hidden', !canXray);
      this._cls('tsXrayOn', E.tsXray, 'on', !!view?.specXray);
      this._cls('tsUpH', E.tsUp, 'hidden', mode !== 'free');
      this._cls('tsDnH', E.tsDown, 'hidden', mode !== 'free');
      return;
    }
    this._cls('specFree', this.root, 'spec-free', false);

    // 购买按钮高亮
    this._cls('buyReady', E.buy, 'ready', me.alive && game.canBuy(me));

    // 武器槽与独立投掷物数量实时同步
    this._txt('pri', E.pri, me.inv.primary ? WEAPONS[me.inv.primary.id].name.slice(0, 5) : '主武');
    this._txt('sec', E.sec, me.inv.secondary ? WEAPONS[me.inv.secondary.id].name.slice(0, 5) : '副武');
    this._txt('knf', E.knf, (WEAPONS[me.knifeId]?.short || '刀').slice(0, 3));
    this._cls('c4Hid', E.c4, 'hidden', !me.inv.c4);

    for (let i = 0; i < this.slotBtns.length; i++) {
      const b = this.slotBtns[i];
      const s = b.dataset.slot;
      this._cls('slOn_' + s, b, 'on', me.slot === s);
      this._cls('slEm_' + s, b, 'empty', !me.has(s));
    }

    const gList = me.inv.grenades || [];
    const activeNade = me.slot === 'grenade' ? gList[0] : '';
    for (let i = 0; i < NADE_GROUPS.length; i++) {
      const [key, ids, label] = NADE_GROUPS[i];
      const btn = E[key];
      let cnt = 0;
      let isActive = false;
      for (let j = 0; j < gList.length; j++) {
        const id = gList[j];
        if (ids.includes(id)) {
          cnt++;
          if (id === activeNade) isActive = true;
        }
      }
      this._txt('ndT_' + key, btn, cnt > 1 ? `${label}×${cnt}` : label);
      this._cls('ndE_' + key, btn, 'empty', cnt === 0);
      this._cls('ndO_' + key, btn, 'on', cnt > 0 && isActive);
    }

    // 开镜键文案随当前手持武器自适应
    const w = me.activeWeapon();
    if (E.scopeSpan) {
      const sTxt = w?.scoped ? (me.zoom ? `镜×${me.zoom}` : '开镜') : w?.slot === 'knife' ? '重刀' : w?.slot === 'grenade' ? '近抛' : '副键';
      this._txt('scopeSpan', E.scopeSpan, sTxt);
    }

    // 智能上下文交互键（拆包 > 安包 > 捡枪；射线检测 12Hz 节流）
    let ctxMode = '', ctxText = '';
    if (me.alive) {
      if (me.team === 'CT' && game.bomb.state === 'planted' && me.pos.distanceTo(game.bomb.pos) < 74) {
        ctxMode = 'defuse'; ctxText = '拆包';
      } else if (me.team === 'T' && me.inv.c4 && game.phase === 'live' && game.map.inSite(me.pos)) {
        ctxMode = 'plant'; ctxText = '安放C4';
      } else {
        this._ctxCheckT -= dt;
        if (this._ctxCheckT <= 0) {
          this._ctxCheckT = 0.08;
          this._ctxDropIdx = game.lookDropped ? game.lookDropped(me) : -1;
        }
        const di = this._ctxDropIdx;
        if (di >= 0 && game.dropped[di]) {
          ctxMode = 'pickup';
          ctxText = '拾取';
        }
      }
    }
    this._ctxMode = ctxMode;
    this._cls('ctxHid', E.ctx, 'hidden', !ctxMode);
    if (ctxMode) this._txt('ctxLbl', E.ctxLbl, ctxText);
  }

  // 按渲染帧 dt 连续积分并输出当前帧陀螺仪视角增量（单位：度，水平/垂直独立灵敏度）
  consumeGyroDeg(isScoped, dt = 1 / 60) {
    const orientDX = this.gyroDX, orientDY = this.gyroDY;
    this.gyroDX = 0; this.gyroDY = 0;
    const mode = this.settings.gyroMode || 'always';
    if (mode === 'off' || (mode === 'scope' && !isScoped)) return [0, 0];

    const safeDt = clamp(Number.isFinite(dt) ? dt : (1 / 60), 0.0005, 0.05);
    const iv = this._gyroInterval || (1 / 60);
    const age = this._gyroSampleAt > 0 ? (performance.now() - this._gyroSampleAt) / 1000 : 1;
    let vx = this._gyroVelX, vy = this._gyroVelY;
    if (age > Math.max(0.14, iv * 6)) {
      vx = 0; vy = 0;
      this._gyroVelX = 0; this._gyroVelY = 0;
      this._gyroFiltX.reset(); this._gyroFiltY.reset();
    } else if (age > Math.max(0.036, iv * 2.1)) {
      const decay = Math.exp(-safeDt * 28);
      vx *= decay; vy *= decay;
      this._gyroVelX = vx; this._gyroVelY = vy;
    }

    const sensX = +(this.settings.gyroSensX ?? this.settings.gyroSens ?? 1.35);
    const sensY = +(this.settings.gyroSensY ?? this.settings.gyroSens ?? 1.35);
    const invX = this.settings.gyroInvertX ? -1 : 1;
    const invY = this.settings.gyroInvertY ? -1 : 1;
    const dx = vx * safeDt * sensX * invX + orientDX * sensX * invX;
    const dy = -vy * safeDt * sensY * invY + orientDY * sensY * invY;
    return [dx, dy];
  }

  consumeTouchLook() {
    const dx = this.touchDX, dy = this.touchDY;
    this.touchDX = 0; this.touchDY = 0;
    return [dx, dy];
  }
}
