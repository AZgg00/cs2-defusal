// ======================================================================
//  Private Assist & ESP Overlay Module
// ======================================================================
import * as THREE from 'three';
import { headPos } from './characters.js';
import { patternAt } from './weapons.js';
import { exitDistance } from './physics.js';

const DEG = Math.PI / 180;
const STORAGE_KEY = 'df_priv_cfg';
const PIN_SALT = 'df26:';
const PIN_HASH = '41404ef85fdfade471072c7298345485902b831e991c4012e568f4cbd0516698';

const DEFAULT_CFG = {
  unlocked: false,
  esp: false,
  espBox: true,
  espRadar: true,
  aim: false,
  aimStrength: 35,
  aimFov: 14,
  aimBone: 'head',      // 'head' | 'chest' | 'smart'
  aimTrigger: 'fire',   // 'fire' | 'always'
  aimVisOnly: true,
  aimFovCircle: false,
  noRecoil: false,
  noSpread: false,
  autoFire: false,
  autoStop: false,
  silentAim: false,
};

// Pure-JS SHA-256 (works identically on HTTPS and LAN HTTP)
const _K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const _rotr = (x, n) => (x >>> n) | (x << (32 - n));
function sha256Hex(str) {
  const utf8 = new TextEncoder().encode(str);
  const bitLen = utf8.length * 8;
  const padLen = ((utf8.length + 9 + 63) & ~63);
  const buf = new Uint8Array(padLen);
  buf.set(utf8);
  buf[utf8.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let i = 0; i < padLen; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = _rotr(w[j - 15], 7) ^ _rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = _rotr(w[j - 2], 17) ^ _rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let j = 0; j < 64; j++) {
      const S1 = _rotr(e, 6) ^ _rotr(e, 11) ^ _rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + _K[j] + w[j]) >>> 0;
      const S0 = _rotr(a, 2) ^ _rotr(a, 13) ^ _rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('');
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapPi = (a) => {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
};

export class PrivateAssist {
  constructor({ onPanelToggle } = {}) {
    this.onPanelToggle = onPanelToggle || null;
    this.cfg = this._loadCfg();
    this._tapTimes = [];
    this._modalEl = null;
    this._panelEl = null;
    this._espCv = null;
    this._espCtx = null;
    this._losCache = new Map();

    // Reusable scratch vectors (zero per-frame allocations)
    this._eye = new THREE.Vector3();
    this._camFwd = new THREE.Vector3();
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpH = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
  }

  _loadCfg() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        ...DEFAULT_CFG,
        ...raw,
        unlocked: !!raw.unlocked,
        esp: !!raw.esp,
        espBox: raw.espBox !== false,
        espRadar: raw.espRadar !== false,
        aim: !!raw.aim,
        aimStrength: clamp(Number.isFinite(+raw.aimStrength) ? +raw.aimStrength : 35, 0, 100),
        aimFov: clamp(Number.isFinite(+raw.aimFov) ? +raw.aimFov : 14, 4, 180),
        aimBone: raw.aimBone === 'chest' || raw.aimBone === 'smart' ? raw.aimBone : 'head',
        aimTrigger: raw.aimTrigger === 'always' ? 'always' : 'fire',
        aimVisOnly: raw.aimVisOnly !== false,
        aimFovCircle: !!raw.aimFovCircle,
        noRecoil: !!raw.noRecoil,
        noSpread: !!raw.noSpread,
        autoFire: !!raw.autoFire,
        autoStop: !!raw.autoStop,
        silentAim: !!raw.silentAim,
      };
    } catch {
      return { ...DEFAULT_CFG };
    }
  }

  _saveCfg() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.cfg)); } catch { }
  }

  isOpen() {
    return !!(this._modalEl || this._panelEl);
  }

  isRadarEspActive() {
    return Boolean(this.cfg.unlocked && this.cfg.esp && this.cfg.espRadar);
  }

  isNoRecoilActive() {
    return Boolean(this.cfg.unlocked && this.cfg.aim && this.cfg.noRecoil);
  }

  isNoSpreadActive() {
    return Boolean(this.cfg.unlocked && this.cfg.aim && this.cfg.noSpread);
  }

  bindSecretTrigger(el) {
    if (!el) return;
    el.style.userSelect = 'none';
    el.style.webkitUserSelect = 'none';
    el.addEventListener('click', () => {
      const now = performance.now();
      this._tapTimes = this._tapTimes.filter(t => now - t < 2500);
      this._tapTimes.push(now);
      const need = this.cfg.unlocked ? 3 : 5;
      if (this._tapTimes.length >= need) {
        this._tapTimes = [];
        this.openOrPrompt();
      }
    });
  }

  handleKeyDown(e) {
    const tag = e.target?.tagName || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (typing) return false;
    if (e.shiftKey && e.altKey && e.code === 'Backslash') {
      e.preventDefault();
      this.openOrPrompt();
      return true;
    }
    if (this.cfg.unlocked && (e.code === 'Backslash' || e.code === 'Insert')) {
      e.preventDefault();
      this.togglePanel();
      return true;
    }
    if (e.code === 'Escape' && this.isOpen()) {
      e.preventDefault();
      this.closeAll();
      return true;
    }
    return false;
  }

  openOrPrompt() {
    if (this.cfg.unlocked) this.openPanel();
    else this.openPinPrompt();
  }

  togglePanel() {
    if (this._panelEl) this.closeAll();
    else this.openPanel();
  }

  closeAll() {
    let changed = false;
    if (this._modalEl) { this._modalEl.remove(); this._modalEl = null; changed = true; }
    if (this._panelEl) { this._panelEl.remove(); this._panelEl = null; changed = true; }
    if (changed) this.onPanelToggle?.(false);
  }

  openPinPrompt() {
    if (this._modalEl) return;
    this.closeAll();
    const wrap = document.createElement('div');
    wrap.id = 'priv-pin-wrap';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:96;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.62);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);pointer-events:auto';
    wrap.innerHTML = `
      <div style="width:min(320px,88vw);background:rgba(16,19,27,0.96);border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:18px;box-shadow:0 18px 48px rgba(0,0,0,0.75);color:#eef2f8;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif">
        <div style="font-size:15px;font-weight:700;margin-bottom:10px">🔐 输入口令</div>
        <input type="password" inputmode="numeric" id="priv-pin-inp" maxlength="16" placeholder="请输入 6 位数字口令" autocomplete="off"
          style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.24);background:rgba(0,0,0,0.45);color:#fff;font-size:16px;letter-spacing:3px;outline:none">
        <div id="priv-pin-err" style="min-height:18px;font-size:12px;color:#ff6b63;margin-top:6px"></div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button type="button" id="priv-pin-cancel" style="flex:1;padding:9px;border-radius:7px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.08);color:#d7dde8;font-size:13px;font-weight:600;cursor:pointer">取消</button>
          <button type="button" id="priv-pin-ok" style="flex:1;padding:9px;border-radius:7px;border:1px solid #f0b84a;background:#f0b84a;color:#141008;font-size:13px;font-weight:800;cursor:pointer">解锁</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    this._modalEl = wrap;
    this.onPanelToggle?.(true);

    const inp = wrap.querySelector('#priv-pin-inp');
    const err = wrap.querySelector('#priv-pin-err');
    const submit = () => {
      const val = (inp.value || '').trim();
      if (sha256Hex(PIN_SALT + val) === PIN_HASH) {
        this.cfg.unlocked = true;
        this._saveCfg();
        wrap.remove();
        this._modalEl = null;
        this.openPanel();
      } else {
        err.textContent = '口令错误';
        inp.value = '';
        inp.focus();
      }
    };
    wrap.querySelector('#priv-pin-cancel').onclick = () => this.closeAll();
    wrap.querySelector('#priv-pin-ok').onclick = submit;
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') submit();
      else if (e.key === 'Escape') this.closeAll();
    });
    setTimeout(() => inp.focus(), 30);
  }

  openPanel() {
    if (!this.cfg.unlocked) { this.openPinPrompt(); return; }
    if (this._panelEl) return;
    this.closeAll();
    const c = this.cfg;
    const wrap = document.createElement('div');
    wrap.id = 'priv-panel';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:95;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.48);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);pointer-events:auto';

    const segBtn = (on, attr, val, label) =>
      `<button type="button" data-${attr}="${val}" style="flex:1;padding:7px 8px;border-radius:6px;border:1px solid ${on ? '#f0b84a' : 'rgba(255,255,255,0.18)'};background:${on ? 'rgba(240,184,74,0.22)' : 'rgba(255,255,255,0.06)'};color:${on ? '#ffd97d' : '#cfd6e3'};font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap">${label}</button>`;

    const presetBtn = (key, label, active, danger = false) =>
      `<button type="button" data-pre="${key}" style="padding:5px 8px;border-radius:6px;border:1px solid ${active ? (danger ? '#ff5f56' : '#8ee07a') : 'rgba(255,255,255,0.16)'};background:${active ? (danger ? 'rgba(255,95,86,0.22)' : 'rgba(142,224,122,0.2)') : 'rgba(255,255,255,0.06)'};color:${active ? (danger ? '#ffb4ad' : '#aef29e') : '#cbd2de'};font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap">${label}</button>`;

    wrap.innerHTML = `
      <div style="width:min(420px,92vw);max-height:90vh;overflow-y:auto;background:rgba(13,16,23,0.95);border:1px solid rgba(240,184,74,0.45);border-radius:12px;padding:16px 18px;box-shadow:0 20px 56px rgba(0,0,0,0.82);color:#eef2f8;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;font-size:13px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.1)">
          <div style="font-size:15px;font-weight:800;color:#ffd978">⚙ 调试控制</div>
          <div style="font-size:11px;color:#8e99ad">Mac 按 <b>\\</b> 开关 · iPad 设置标题连点 3 次</div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0">
          <span style="min-width:86px;color:#c9d1df;font-weight:600">透视开关</span>
          <div style="display:flex;gap:6px;flex:1" id="pp-esp">
            ${segBtn(c.esp, 'esp', '1', '开启')}
            ${segBtn(!c.esp, 'esp', '0', '关闭')}
          </div>
        </div>
        <div style="display:flex;gap:16px;margin:4px 0 12px 96px;font-size:12px;color:#b8c2d2">
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-esp-box" ${c.espBox ? 'checked' : ''}> 方框/血条/名字</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-esp-rad" ${c.espRadar ? 'checked' : ''}> 雷达全显</label>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0">
          <span style="min-width:86px;color:#c9d1df;font-weight:600">自瞄开关</span>
          <div style="display:flex;gap:6px;flex:1" id="pp-aim">
            ${segBtn(c.aim, 'aim', '1', '开启')}
            ${segBtn(!c.aim, 'aim', '0', '关闭')}
          </div>
        </div>

        <div style="margin:10px 0">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
            <span style="color:#c9d1df;font-weight:600">自瞄力度</span>
            <b id="pp-str-lbl" style="color:#ffd24a;font-variant-numeric:tabular-nums">${c.aimStrength}%</b>
          </div>
          <input type="range" id="pp-str" min="0" max="100" step="1" value="${c.aimStrength}" style="width:100%;accent-color:#f0b84a">
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px" id="pp-presets">
            ${presetBtn('legit', '演技 35%', c.aim && c.aimStrength === 35 && !c.autoFire && !c.silentAim)}
            ${presetBtn('strong', '强锁 85%', c.aim && c.aimStrength === 85 && c.noRecoil && !c.autoFire)}
            ${presetBtn('rage', '💀 暴力满锁', c.aim && c.aimStrength === 100 && c.aimFov === 180 && c.autoFire && c.aimVisOnly, true)}
            ${presetBtn('hvh', '☠ 陀螺穿墙', c.aim && c.aimStrength === 100 && c.aimFov === 180 && c.silentAim && !c.aimVisOnly, true)}
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:10px 0">
          <span style="min-width:86px;color:#c9d1df;font-weight:600">瞄准部位</span>
          <div style="display:flex;gap:6px;flex:1" id="pp-bone">
            ${segBtn(c.aimBone === 'head', 'bone', 'head', '头部')}
            ${segBtn(c.aimBone === 'chest', 'bone', 'chest', '胸部')}
            ${segBtn(c.aimBone === 'smart', 'bone', 'smart', '智能')}
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:10px 0">
          <span style="min-width:86px;color:#c9d1df;font-weight:600">触发时机</span>
          <div style="display:flex;gap:6px;flex:1" id="pp-trig">
            ${segBtn(c.aimTrigger === 'fire', 'trig', 'fire', '开火/开镜时')}
            ${segBtn(c.aimTrigger === 'always', 'trig', 'always', '全程跟枪')}
          </div>
        </div>

        <div style="margin:10px 0">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
            <span style="color:#c9d1df;font-weight:600">自瞄范围 (FOV)</span>
            <b id="pp-fov-lbl" style="color:#7cc4ff;font-variant-numeric:tabular-nums">${c.aimFov >= 180 ? '180° (全向)' : `${c.aimFov}°`}</b>
          </div>
          <input type="range" id="pp-fov" min="4" max="180" step="1" value="${c.aimFov}" style="width:100%;accent-color:#5aa9ff">
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;margin:8px 0 14px;font-size:12px;color:#cfd7e5">
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-norecoil" ${c.noRecoil ? 'checked' : ''}> 无后座压枪</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-nospread" ${c.noSpread ? 'checked' : ''}> 零散布必中</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-autofire" ${c.autoFire ? 'checked' : ''}> 自动开火</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-autostop" ${c.autoStop ? 'checked' : ''}> 开火急停</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-silent" ${c.silentAim ? 'checked' : ''}> 静默自瞄</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-vis" ${c.aimVisOnly ? 'checked' : ''}> 仅瞄可见 (不隔墙)</label>
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="pp-fovc" ${c.aimFovCircle ? 'checked' : ''}> 显示范围圈</label>
        </div>

        <div style="display:flex;gap:8px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.1)">
          <button type="button" id="pp-lock" style="padding:9px 12px;border-radius:7px;border:1px solid rgba(255,95,86,0.55);background:rgba(255,95,86,0.16);color:#ff9e98;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap">🔒 锁定并隐藏</button>
          <button type="button" id="pp-close" style="flex:1;padding:9px 12px;border-radius:7px;border:1px solid #f0b84a;background:#f0b84a;color:#141008;font-size:13px;font-weight:800;cursor:pointer">收起面板</button>
        </div>
      </div>`;

    document.body.appendChild(wrap);
    this._panelEl = wrap;
    this.onPanelToggle?.(true);

    const rerender = () => {
      this._saveCfg();
      wrap.remove();
      this._panelEl = null;
      this.openPanel();
    };

    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) this.closeAll();
    });
    wrap.querySelectorAll('#pp-esp button').forEach(b => b.onclick = () => {
      this.cfg.esp = b.dataset.esp === '1';
      rerender();
    });
    wrap.querySelectorAll('#pp-aim button').forEach(b => b.onclick = () => {
      this.cfg.aim = b.dataset.aim === '1';
      rerender();
    });
    wrap.querySelectorAll('#pp-bone button').forEach(b => b.onclick = () => {
      this.cfg.aimBone = b.dataset.bone;
      rerender();
    });
    wrap.querySelectorAll('#pp-trig button').forEach(b => b.onclick = () => {
      this.cfg.aimTrigger = b.dataset.trig;
      rerender();
    });
    wrap.querySelectorAll('#pp-presets button').forEach(b => b.onclick = () => {
      const k = b.dataset.pre;
      if (k === 'legit') {
        Object.assign(this.cfg, { aim: true, aimStrength: 35, aimFov: 12, aimBone: 'head', aimTrigger: 'fire', aimVisOnly: true, noRecoil: false, noSpread: false, autoFire: false, autoStop: false, silentAim: false });
      } else if (k === 'strong') {
        Object.assign(this.cfg, { aim: true, aimStrength: 85, aimFov: 35, aimBone: 'head', aimTrigger: 'fire', aimVisOnly: true, noRecoil: true, noSpread: false, autoFire: false, autoStop: false, silentAim: false });
      } else if (k === 'rage') {
        Object.assign(this.cfg, { aim: true, aimStrength: 100, aimFov: 180, aimBone: 'head', aimTrigger: 'always', aimVisOnly: true, noRecoil: true, noSpread: true, autoFire: true, autoStop: true, silentAim: false });
      } else if (k === 'hvh') {
        Object.assign(this.cfg, { aim: true, aimStrength: 100, aimFov: 180, aimBone: 'head', aimTrigger: 'always', aimVisOnly: false, noRecoil: true, noSpread: true, autoFire: true, autoStop: true, silentAim: true });
      }
      rerender();
    });

    const strInp = wrap.querySelector('#pp-str');
    const strLbl = wrap.querySelector('#pp-str-lbl');
    strInp.oninput = () => {
      this.cfg.aimStrength = +strInp.value;
      strLbl.textContent = `${this.cfg.aimStrength}%`;
      this._saveCfg();
    };
    const fovInp = wrap.querySelector('#pp-fov');
    const fovLbl = wrap.querySelector('#pp-fov-lbl');
    fovInp.oninput = () => {
      this.cfg.aimFov = +fovInp.value;
      fovLbl.textContent = this.cfg.aimFov >= 180 ? '180° (全向)' : `${this.cfg.aimFov}°`;
      this._saveCfg();
    };

    wrap.querySelector('#pp-esp-box').onchange = (e) => { this.cfg.espBox = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-esp-rad').onchange = (e) => { this.cfg.espRadar = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-norecoil').onchange = (e) => { this.cfg.noRecoil = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-nospread').onchange = (e) => { this.cfg.noSpread = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-autofire').onchange = (e) => { this.cfg.autoFire = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-autostop').onchange = (e) => { this.cfg.autoStop = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-silent').onchange = (e) => { this.cfg.silentAim = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-vis').onchange = (e) => { this.cfg.aimVisOnly = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-fovc').onchange = (e) => { this.cfg.aimFovCircle = e.target.checked; this._saveCfg(); };
    wrap.querySelector('#pp-close').onclick = () => this.closeAll();
    wrap.querySelector('#pp-lock').onclick = () => {
      this.cfg.unlocked = false;
      this.cfg.esp = false;
      this.cfg.aim = false;
      this._saveCfg();
      this._hideEspCanvas();
      this.closeAll();
    };
  }

  _ensureEspCanvas() {
    if (this._espCv) return this._espCv;
    const cv = document.createElement('canvas');
    cv.id = 'priv-esp-cv';
    cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:11;display:none';
    document.body.appendChild(cv);
    this._espCv = cv;
    this._espCtx = cv.getContext('2d');
    return cv;
  }

  _hideEspCanvas() {
    if (this._espCv && this._espCv.style.display !== 'none') {
      this._espCv.style.display = 'none';
      if (this._espCtx) this._espCtx.clearRect(0, 0, this._espCv.width, this._espCv.height);
    }
  }

  renderESP(game, camera, world, _dt, state) {
    const me = game?.local;
    const active = this.cfg.unlocked && state === 'playing' && me?.alive && me.team !== 'SPEC'
      && ((this.cfg.esp && this.cfg.espBox) || (this.cfg.aim && this.cfg.aimFovCircle));
    if (!active) {
      this._hideEspCanvas();
      return;
    }

    const cv = this._ensureEspCanvas();
    const ctx = this._espCtx;
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw;
      cv.height = ph;
    }
    if (cv.style.display !== 'block') cv.style.display = 'block';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cx0 = w * 0.5, cy0 = h * 0.5;
    if (this.cfg.aim && this.cfg.aimFovCircle && this.cfg.aimFov < 85) {
      const r = Math.tan(this.cfg.aimFov * DEG) / Math.max(0.05, Math.tan(camera.fov * 0.5 * DEG)) * cy0;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 224, 120, 0.45)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(cx0, cy0, Math.min(r, Math.max(w, h)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (!(this.cfg.esp && this.cfg.espBox)) return;

    camera.getWorldPosition(this._eye);
    camera.getWorldDirection(this._camFwd);
    const nowMs = performance.now();
    ctx.font = '700 11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';

    for (const p of game.players) {
      if (!p.alive || p === me || p.team === me.team || p.team === 'SPEC') continue;
      // Behind-camera reject using dot with forward vector
      const tx = p.pos.x - this._eye.x;
      const ty = (p.pos.y + p.height * 0.5) - this._eye.y;
      const tz = p.pos.z - this._eye.z;
      if (tx * this._camFwd.x + ty * this._camFwd.y + tz * this._camFwd.z <= 8) continue;

      this._tmpA.set(p.pos.x, p.pos.y, p.pos.z).project(camera);
      this._tmpB.set(p.pos.x, p.pos.y + p.height + 2, p.pos.z).project(camera);
      if (this._tmpA.z < -1 || this._tmpA.z > 1 || this._tmpB.z < -1 || this._tmpB.z > 1) continue;

      const fx = this._tmpA.x * cx0 + cx0, fy = -this._tmpA.y * cy0 + cy0;
      const hx = this._tmpB.x * cx0 + cx0, hy = -this._tmpB.y * cy0 + cy0;
      const bxMid = (fx + hx) * 0.5;
      const bh = Math.max(14, fy - hy);
      const bw = bh * 0.52;
      const bx = bxMid - bw * 0.5;
      const by = hy;
      if (bx + bw < -20 || bx > w + 20 || by + bh < -20 || by > h + 20) continue;

      // Throttle LOS raycasts to ~15Hz per enemy
      let cache = this._losCache.get(p.id);
      if (!cache || nowMs - cache.at > 66) {
        const ey = p.pos.y + p.eye;
        const dx = p.pos.x - this._eye.x, dy = ey - this._eye.y, dz = p.pos.z - this._eye.z;
        const dl = Math.hypot(dx, dy, dz) || 1;
        const blocked = !!world.raycast(this._eye.x, this._eye.y, this._eye.z, dx / dl, dy / dl, dz / dl, dl);
        cache = { vis: !blocked, at: nowMs };
        this._losCache.set(p.id, cache);
      }
      const col = cache.vis ? '#ff3b30' : '#ffb830';

      // 2D box + corner accents
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(bx, by, bw, bh);

      const cl = Math.min(10, bw * 0.28, bh * 0.22);
      ctx.strokeStyle = cache.vis ? '#ff7d75' : '#ffe082';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(bx, by + cl); ctx.lineTo(bx, by); ctx.lineTo(bx + cl, by);
      ctx.moveTo(bx + bw - cl, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + cl);
      ctx.moveTo(bx, by + bh - cl); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + cl, by + bh);
      ctx.moveTo(bx + bw - cl, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - cl);
      ctx.stroke();

      // Head dot
      this._tmpH.set(p.pos.x, p.pos.y + p.height - 7 - p.duck * 0.5, p.pos.z).project(camera);
      if (this._tmpH.z >= -1 && this._tmpH.z <= 1) {
        const px = this._tmpH.x * cx0 + cx0, py = -this._tmpH.y * cy0 + cy0;
        ctx.fillStyle = cache.vis ? '#ff3b30' : '#ffe082';
        ctx.beginPath();
        ctx.arc(px, py, Math.max(2, Math.min(4.5, bh * 0.045)), 0, Math.PI * 2);
        ctx.fill();
      }

      // Left vertical HP bar
      const hpPct = clamp((p.health || 0) / 100, 0, 1);
      const hpCol = p.health > 60 ? '#4dff50' : (p.health > 30 ? '#ffd24a' : '#ff3b30');
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(bx - 6, by, 3.5, bh);
      ctx.fillStyle = hpCol;
      ctx.fillRect(bx - 5.5, by + bh * (1 - hpPct), 2.5, bh * hpPct);

      // Top name & HP
      const topTxt = `${p.name} · ${p.health}HP`;
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillText(topTxt, bxMid + 1, by - 2);
      ctx.fillStyle = cache.vis ? '#ffd6d3' : '#ffecb3';
      ctx.fillText(topTxt, bxMid, by - 3);

      // Bottom weapon & distance (1m ≈ 39.37 source units)
      const distM = Math.max(1, Math.round(Math.hypot(tx, ty, tz) / 39.37));
      const wpnName = p.activeWeapon?.()?.name || '';
      const botTxt = wpnName ? `${wpnName} · ${distM}m` : `${distM}m`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillText(botTxt, bxMid + 1, by + bh + 3);
      ctx.fillStyle = '#e5ebf5';
      ctx.fillText(botTxt, bxMid, by + bh + 2);
    }
  }

  _targetPoint(p, mode, out, leadSec = 0) {
    if (mode === 'chest' || (mode === 'smart' && p.health <= 40)) {
      const chestY = (36 - p.duck * 18) + 19;
      out.set(p.pos.x, p.pos.y + chestY, p.pos.z);
    } else {
      headPos(p, out);
    }
    if (leadSec > 0 && !p.standingOn && p.vel) {
      const vx = p.vel.x || 0, vz = p.vel.z || 0;
      if (Number.isFinite(vx) && Number.isFinite(vz)) {
        out.x += vx * leadSec;
        out.z += vz * leadSec;
      }
    }
    return out;
  }

  _findTarget(game, world, view, fovDeg, visOnly, boneMode, weapon = null, leadSec = 0) {
    const me = game?.local;
    if (!me?.alive || me.team === 'SPEC') return null;
    me.eyePos(this._eye);
    const cp = Math.cos(view.pitch);
    const fx = -Math.sin(view.yaw) * cp;
    const fy = Math.sin(view.pitch);
    const fz = -Math.cos(view.yaw) * cp;

    let best = null;
    let bestTier = -1; // 2 = visible, 1 = wallbangable, 0 = occluded
    let bestAng = Infinity;

    for (const p of game.players) {
      if (!p.alive || p === me || p.team === me.team || p.team === 'SPEC') continue;
      this._targetPoint(p, boneMode, this._tmpDir, leadSec);
      const dx = this._tmpDir.x - this._eye.x;
      const dy = this._tmpDir.y - this._eye.y;
      const dz = this._tmpDir.z - this._eye.z;
      const horiz = Math.hypot(dx, dz);
      const dist = Math.hypot(horiz, dy);
      if (dist < 1e-2) continue;

      const ux = dx / dist, uy = dy / dist, uz = dz / dist;
      const dot = clamp(fx * ux + fy * uy + fz * uz, -1, 1);
      const angDeg = Math.acos(dot) / DEG;
      if (fovDeg < 179.5 && angDeg > fovDeg) continue;

      const hitWall = world.raycast(this._eye.x, this._eye.y, this._eye.z, ux, uy, uz, dist);
      let visible = !hitWall && !game.smokeBlocks?.(this._eye, this._tmpDir);
      let wallbangable = false;
      if (visOnly && !visible) continue;
      if (!visible && hitWall && hitWall.box) {
        const enterX = this._eye.x + ux * hitWall.t;
        const enterY = this._eye.y + uy * hitWall.t;
        const enterZ = this._eye.z + uz * hitWall.t;
        const thick = exitDistance(enterX + ux * 0.05, enterY + uy * 0.05, enterZ + uz * 0.05, ux, uy, uz, hitWall.box);
        const matK = hitWall.box.mat === 'wood' ? 42 : hitWall.box.mat === 'metal' ? 14 : 9;
        const maxThick = (weapon?.wallPen || 1) * matK;
        if (thick > 0 && thick < maxThick && thick < 200) {
          const ex = enterX + ux * (thick + 0.5);
          const ey = enterY + uy * (thick + 0.5);
          const ez = enterZ + uz * (thick + 0.5);
          const rem = dist - (hitWall.t + thick + 0.5);
          if (rem <= 1 || !world.raycast(ex, ey, ez, ux, uy, uz, rem, hitWall.box)) {
            wallbangable = true;
          }
        }
      }

      const tier = visible ? 2 : wallbangable ? 1 : 0;
      if (tier < bestTier || (tier === bestTier && angDeg >= bestAng)) continue;

      const tYaw = Math.atan2(-dx, -dz);
      const tPitch = Math.atan2(dy, horiz);
      const dYaw = wrapPi(tYaw - view.yaw);
      const dPitch = tPitch - view.pitch;
      bestTier = tier;
      bestAng = angDeg;
      best = { dYaw, dPitch, tYaw, tPitch, angDeg, dist, player: p, visible, wallbangable };
    }
    return best;
  }

  getTouchFrictionMul({ game, world, view, isTouch, touchAimAssist }) {
    if (!isTouch || !touchAimAssist) return 1;
    if (this.cfg.unlocked && this.cfg.aim) return 1;
    const t = this._findTarget(game, world, view, 5.5, true, 'chest');
    return t ? 0.58 : 1;
  }

  applyAim(dt, { game, world, view, cmd, isTouch, isScoped, touchAimAssist, lookMoved }) {
    const me = game?.local;
    if (!me?.alive || me.team === 'SPEC') return;
    const safeDt = clamp(Number.isFinite(dt) ? dt : (1 / 60), 0.001, 0.05);

    // 1) Private aimbot branch (rage-capable)
    if (this.cfg.unlocked && this.cfg.aim && this.cfg.aimStrength > 0) {
      const w = me.activeWeapon?.();
      const it = me.activeItem?.();
      const isGun = !!(w && (w.slot === 'primary' || w.slot === 'secondary'));
      const triggered = this.cfg.aimTrigger === 'always' || this.cfg.autoFire || cmd.attack || cmd.attack2 || isScoped;
      if (isGun && triggered) {
        const s = this.cfg.aimStrength / 100;
        const baseLead = game.netRole === 'host' ? 0.02 : clamp((game.localPingMs || 30) * 0.0005, 0.015, 0.045);
        const leadSec = baseLead * s;
        const target = this._findTarget(game, world, view, this.cfg.aimFov, this.cfg.aimVisOnly, this.cfg.aimBone, w, leadSec);
        if (target) {
          let rcP = 0, rcY = 0;
          if (this.cfg.noRecoil && game.netRole === 'client' && me.recoilIndex > 0) {
            const pat = patternAt(w, me.recoilIndex);
            rcP = pat[0] || 0;
            rcY = pat[1] || 0;
          }
          const aimYaw = wrapPi(target.tYaw + rcY * DEG);
          const aimPitch = clamp(target.tPitch - rcP * DEG, -89 * DEG, 89 * DEG);

          // Auto-fire on valid visible / wallbangable target
          const canShoot = target.visible || (!this.cfg.aimVisOnly && target.wallbangable);
          let remAngDeg = target.angDeg;
          if (!this.cfg.silentAim) {
            const wantsTrack = this.cfg.aimTrigger === 'always' || cmd.attack || cmd.attack2 || isScoped || (this.cfg.autoFire && canShoot);
            if (wantsTrack) {
              const alpha = this.cfg.aimStrength >= 95 ? 1 : (1 - Math.exp(-(4 + 42 * s * s) * safeDt));
              view.yaw = wrapPi(view.yaw + target.dYaw * alpha);
              view.pitch = clamp(view.pitch + target.dPitch * alpha, -89 * DEG, 89 * DEG);
              remAngDeg = target.angDeg * (1 - alpha);
            }
          }

          const readyWeapon = !game.freeze && game.phase === 'live' && it && it.mag > 0 && me.reloadUntil === 0 && game.time >= me.drawUntil;
          const lockedEnough = this.cfg.silentAim || this.cfg.aimStrength >= 95 || remAngDeg <= 3.2;
          if (this.cfg.autoFire && canShoot && readyWeapon && lockedEnough) {
            if (w.auto) {
              cmd.attack = true;
            } else {
              const readyAt = game.netRole === 'client' ? (me._predNextFire || 0) : (me.nextFire || 0);
              cmd.attack = !me.attackHeld && game.time >= readyAt;
            }
          }

          if (this.cfg.autoStop && cmd.attack) {
            cmd.forward = 0;
            cmd.side = 0;
          }

          if (this.cfg.silentAim) {
            if (cmd.attack) {
              cmd.yaw = aimYaw;
              cmd.pitch = aimPitch;
            }
          } else {
            cmd.yaw = wrapPi(view.yaw + rcY * DEG);
            cmd.pitch = clamp(view.pitch - rcP * DEG, -89 * DEG, 89 * DEG);
          }
        }
      }
      return;
    }

    // 2) Standard iPad touch/gyro aim assist (subtle pull only, never locks)
    if (isTouch && touchAimAssist && (cmd.attack || lookMoved)) {
      const target = this._findTarget(game, world, view, 8, true, 'chest');
      if (target) {
        const rate = cmd.attack ? 3.5 : 1.5;
        const alpha = 1 - Math.exp(-rate * safeDt);
        view.yaw = wrapPi(view.yaw + target.dYaw * alpha);
        view.pitch = clamp(view.pitch + target.dPitch * alpha, -89 * DEG, 89 * DEG);
        cmd.yaw = view.yaw;
        cmd.pitch = view.pitch;
      }
    }
  }
}
