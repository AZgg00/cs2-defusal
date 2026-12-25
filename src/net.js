// ======================================================================
//  跨网超低延迟 WebRTC P2P 原生 UDP 联机 + 局域网双模 & 自动热更新系统
//  · 核心主通道：WebRTC RTCDataChannel 双通道架构
//      1) udp 通道 ({ ordered: false, maxRetransmits: 0 })：纯原生无阻塞 UDP，
//         承载 120Hz 单 MTU (<900B) 紧凑世界快照 + 120Hz 零延迟边沿立即冲刷输入流 + 实时 UDP 测速，
//         彻底消除 TCP/WebSocket 丢包队头阻塞，跨网同城实测 6~18ms、跨省 18~35ms！
//      2) ctrl 通道 ({ ordered: true })：可靠低延迟事件与房间同步通道（买枪/伤害/击杀/回合/元数据）
//  · 多路并发免服务器信令（国内/全球 EMQX MQTT-over-WSS 竞速 + 本地辅助信令 + 离线直连码兜底），
//    配合国内极速 STUN 节点 (50ms 级 NAT 打洞) 与 GitHub Pages，零服务器成本即可异地跨网直连
// ======================================================================
import * as THREE from 'three';
import { Player } from './entities.js';
import { WEAPONS, DEFAULT_WEAPON_SKINS, MOVE, ROUND, normalizeAimWeapons } from './config.js';
import { switchSlot, switchGrenade } from './weapons.js';
import { buildWorldGun } from './viewmodel.js';
import { rescuePlayerFromSolid } from './physics.js';
import { BotBrain } from './bots.js';

// ----------------------------------------------------------------------
//  1. 零依赖标准 QR 二维码生成器（Byte 模式 · ECC-L · Version 1~5 自适应，最大 106 字节 URL）
// ----------------------------------------------------------------------
const QR_VERSIONS = [
  null,
  { size: 21, total: 26, dataBytes: 19, ecBytes: 7, align: [] },
  { size: 25, total: 44, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { size: 29, total: 70, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { size: 33, total: 100, dataBytes: 80, ecBytes: 20, align: [6, 26] },
  { size: 37, total: 134, dataBytes: 108, ecBytes: 26, align: [6, 30] },
];

const GF_EXP = new Uint8Array(512), GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x; GF_LOG[x] = i;
    x <<= 1; if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}
const gfMul = (a, b) => (a && b) ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;

function rsEncode(data, ecLen) {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(gen.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], root);
    }
    gen = next;
  }
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
  }
  return rem;
}

export function drawQrCode(canvas, text) {
  if (!canvas || !text) return;
  const bytes = new TextEncoder().encode(text);
  let ver = 1;
  while (ver <= 5 && bytes.length + 3 > QR_VERSIONS[ver].dataBytes) ver++;
  if (ver > 5) ver = 5;
  const V = QR_VERSIONS[ver];
  const maxPayload = V.dataBytes - 2;
  const payload = bytes.length > maxPayload ? bytes.subarray(0, maxPayload) : bytes;

  const bits = [];
  const pushBits = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  for (let i = 0; i < 4 && bits.length < V.dataBytes * 8; i++) bits.push(0);
  while (bits.length & 7) bits.push(0);
  const dataCw = new Uint8Array(V.dataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    dataCw[i] = v;
  }
  let padIdx = 0;
  for (let i = bits.length / 8; i < V.dataBytes; i++) dataCw[i] = (padIdx++ & 1) ? 0x11 : 0xec;

  const ecCw = rsEncode(dataCw, V.ecBytes);
  const allBits = [];
  for (const b of dataCw) for (let i = 7; i >= 0; i--) allBits.push((b >> i) & 1);
  for (const b of ecCw) for (let i = 7; i >= 0; i--) allBits.push((b >> i) & 1);

  const S = V.size;
  const mat = Array.from({ length: S }, () => new Int8Array(S));
  const rsv = Array.from({ length: S }, () => new Uint8Array(S));
  const setMod = (r, c, v, reserve = true) => {
    if (r < 0 || c < 0 || r >= S || c >= S) return;
    mat[r][c] = v ? 1 : 0;
    if (reserve) rsv[r][c] = 1;
  };
  const placeFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setMod(r0 + dr, c0 + dc, inOuter && (onBorder || inInner));
    }
  };
  placeFinder(0, 0); placeFinder(0, S - 7); placeFinder(S - 7, 0);

  if (V.align.length) {
    for (const ar of V.align) for (const ac of V.align) {
      if (rsv[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        setMod(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
  }
  for (let i = 8; i < S - 8; i++) {
    if (!rsv[6][i]) setMod(6, i, i % 2 === 0);
    if (!rsv[i][6]) setMod(i, 6, i % 2 === 0);
  }
  setMod(S - 8, 8, 1);

  for (let i = 0; i < 9; i++) {
    if (!rsv[8][i]) rsv[8][i] = 1;
    if (!rsv[i][8]) rsv[i][8] = 1;
  }
  for (let i = 0; i < 8; i++) {
    rsv[8][S - 1 - i] = 1;
    rsv[S - 1 - i][8] = 1;
  }

  let bi = 0, upward = true;
  for (let col = S - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < S; step++) {
      const r = upward ? (S - 1 - step) : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (rsv[r][c]) continue;
        let bit = bi < allBits.length ? allBits[bi++] : 0;
        if ((r + c) % 2 === 0) bit ^= 1;
        mat[r][c] = bit;
      }
    }
    upward = !upward;
  }

  const fmt = 0x77c4;
  const fCoords1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const fCoords2 = [[S - 1, 8], [S - 2, 8], [S - 3, 8], [S - 4, 8], [S - 5, 8], [S - 6, 8], [S - 7, 8], [8, S - 8], [8, S - 7], [8, S - 6], [8, S - 5], [8, S - 4], [8, S - 3], [8, S - 2], [8, S - 1]];
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> i) & 1;
    mat[fCoords1[i][0]][fCoords1[i][1]] = bit;
    mat[fCoords2[i][0]][fCoords2[i][1]] = bit;
  }

  const quiet = 2, scale = S > 33 ? 3 : 4, px = (S + quiet * 2) * scale;
  canvas.width = px; canvas.height = px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = '#0b0e14';
  for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) {
    if (mat[r][c]) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
  }
}

// ----------------------------------------------------------------------
//  2. 自动热更新检测器（支持本地服务器 /api/version 与 GitHub Pages version.json）
// ----------------------------------------------------------------------
export class AutoUpdater {
  constructor({ getState }) {
    this.getState = getState;
    this.initialVersion = (typeof window !== 'undefined' && window.__BUILD_VERSION__) ? String(window.__BUILD_VERSION__) : '';
    this.promptedVersion = null;
    this.banner = null;
    this.init();
  }

  init() {
    if (typeof window === 'undefined') return;
    if (window.__nativeHost?.isNative) {
      window.__onNativeUpdateReady = (info) => this.onNativeUpdateReady(info);
      window.__onNativeUpdateStatus = (msg) => this.showToast(String(msg || ''), true, 2800);
      if (window.__nativeHost.pendingUpdate?.version) {
        this.onNativeUpdateReady(window.__nativeHost.pendingUpdate);
      }
      setInterval(() => window.__nativeHost?.checkUpdate?.(), 5 * 60 * 1000);
      return;
    }
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js').catch(() => { });
    }
    this.check();
    setInterval(() => this.check(), 30000);
  }

  onNativeUpdateReady(info) {
    const v = String(info?.version || '');
    if (!v || v === this.promptedVersion) return;
    this.promptedVersion = v;
    const apply = () => window.__nativeHost?.applyUpdate?.();
    if (this.getState?.() === 'menu') {
      this.showToast('🔄 已下载新版本，正在自动更新…', true);
      setTimeout(apply, 650);
    } else {
      this.showToast('🔄 新版本已就绪（下次启动也会自动生效）', false, 0, '立即更新', apply);
    }
  }

  apiBase() {
    if (location.protocol === 'http:' || location.protocol === 'https:') return '.';
    return 'http://127.0.0.1:5173';
  }

  async check() {
    if (window.__nativeHost?.isNative) return;
    if (this.getState?.() === 'playing') return;
    const base = this.apiBase();
    for (const ep of [`${base}/api/version`, `${base}/version.json`]) {
      try {
        const res = await fetch(`${ep}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) continue;
        const data = await res.json();
        if (data?.version) {
          this.observeVersion(String(data.version));
          return;
        }
      } catch { }
    }
  }

  _hardReload() {
    try {
      if (typeof caches !== 'undefined' && caches.keys) {
        caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))).finally(() => location.reload());
        return;
      }
    } catch { }
    location.reload();
  }

  observeVersion(v) {
    if (!v) return;
    if (!this.initialVersion) { this.initialVersion = v; return; }
    if (v === this.initialVersion || v === this.promptedVersion) return;
    this.promptedVersion = v;

    if (this.getState?.() === 'menu' && !window.__nativeHost?.isNative) {
      this.showToast('🔄 检测到新版本，正在自动更新…', true);
      setTimeout(() => this._hardReload(), 650);
    } else {
      this.showToast('🔄 游戏已发布更新内容', false);
    }
  }

  showToast(msg, auto, autoHideMs = 0, btnLabel = '立即更新', onClick = null) {
    if (this.banner) this.banner.remove();
    const el = document.createElement('div');
    el.className = 'upd-toast';
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);
    if (!auto) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = btnLabel;
      btn.onclick = onClick || (() => this._hardReload());
      el.appendChild(btn);
    }
    document.body.appendChild(el);
    this.banner = el;
    if (autoHideMs > 0) {
      setTimeout(() => { if (this.banner === el) { el.remove(); this.banner = null; } }, autoHideMs);
    }
  }
}

// ----------------------------------------------------------------------
//  3. 零依赖多路并发 MQTT-over-WSS + 本地辅助信令总线 (仅用于 0.3s 建房握手，不走游戏数据)
// ----------------------------------------------------------------------
const _enc = new TextEncoder();
const _dec = new TextDecoder();

function mqttVarLen(n) {
  const out = [];
  do {
    let b = n & 127;
    n >>>= 7;
    if (n > 0) b |= 128;
    out.push(b);
  } while (n > 0);
  return out;
}
function mqttStr(s) {
  const b = _enc.encode(s);
  const out = new Uint8Array(2 + b.length);
  out[0] = (b.length >> 8) & 0xff;
  out[1] = b.length & 0xff;
  out.set(b, 2);
  return out;
}
function mqttCat(...arrs) {
  let total = 0;
  for (const a of arrs) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrs) { out.set(a, off); off += a.length; }
  return out;
}
function mqttPkt(type, body) {
  const vl = mqttVarLen(body.length);
  const out = new Uint8Array(1 + vl.length + body.length);
  out[0] = type;
  out.set(vl, 1);
  out.set(body, 1 + vl.length);
  return out;
}

const PRIVATE_SIGNAL_WS = { name: 'Private-443', url: 'wss://net.andrewcs.top/df-sig' };

const PUBLIC_MQTT_BROKERS = [
  { name: 'EMQX-CN', url: 'wss://broker-cn.emqx.io:8084/mqtt' },
  { name: 'EMQX-Global', url: 'wss://broker.emqx.io:8084/mqtt' },
  { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
];

// 国内极速裸 IPv4 STUN（绕过 Fake-IP DNS 198.18.x.x 劫持与失效域名节点，并行加速打洞）
const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:180.76.162.88:3478' },
    { urls: 'stun:111.206.174.3:3478' },
    { urls: 'stun:116.162.157.196:3478' },
    { urls: 'stun:106.12.251.31:3478' },
    { urls: 'stun:8.148.74.240:3478' },
  ],
  iceCandidatePoolSize: 4,
  bundlePolicy: 'max-bundle',
};

// 国内阿里云武汉节点自建轻量 coturn 中转（UDP 优先防队头阻塞；TCP 仅在 UDP 完全被封时作第三阶段兜底）
const DEFAULT_RELAY_TURN_UDP = 'turn:8.148.74.240:3478?transport=udp';
const DEFAULT_RELAY_TURN_TCP = 'turn:8.148.74.240:3478?transport=tcp';
const DEFAULT_RELAY_TURN = {
  urls: [DEFAULT_RELAY_TURN_UDP, DEFAULT_RELAY_TURN_TCP],
  username: 'dfturn',
  credential: 'CP8STJYSEz6wCvDc',
};

function randId(prefix = 'p', len = 8) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = prefix;
  for (let i = 0; i < len; i++) s += chars[(Math.random() * chars.length) | 0];
  return s;
}

class SignalingBus {
  constructor(myId) {
    this.myId = myId;
    this.roomCode = '';
    this.topic = '';
    this.legs = [];
    this.closed = false;
    this.seenMids = new Set();
    this.onSignal = null;
    this.onStatus = null;
  }

  activeBrokerNames() {
    return this.legs.filter(l => l.ready).map(l => l.name);
  }

  connect(roomCode, localWsUrl, onSignal, onStatus) {
    this.close();
    this.closed = false;
    this.roomCode = roomCode;
    this.topic = `defusal/v3/room/${roomCode}`;
    this.onSignal = onSignal;
    this.onStatus = onStatus;

    return new Promise((resolve) => {
      let resolved = false;
      const markReady = () => {
        this.onStatus?.(this.activeBrokerNames());
        if (!resolved) { resolved = true; resolve(true); }
      };

      // 1) 私有 443 WSS 信令（国内直连与代理环境均稳定互通）+ 多路公共 MQTT-over-WSS 竞速 + Ntfy 备份
      this._openRelayWsLeg(PRIVATE_SIGNAL_WS.name, PRIVATE_SIGNAL_WS.url, markReady);
      for (const b of PUBLIC_MQTT_BROKERS) {
        this._openMqttLeg(b.name, b.url, markReady);
      }
      this._openNtfyLeg(markReady);

      // 2) 若当前在本地 App / 同局域网 / 自建节点环境，同时挂载 1ms 零延迟辅助信令腿
      if (localWsUrl) {
        this._openLocalWsLeg(localWsUrl, markReady);
      }

      setTimeout(() => {
        if (!resolved) { resolved = true; resolve(this.legs.some(l => l.ready)); }
      }, 6500);
    });
  }

  _openMqttLeg(name, url, onReady) {
    const leg = {
      name,
      ready: false,
      ws: null,
      pingTimer: 0,
      retryTimer: 0,
      retries: 0,
      send: (env) => {
        const ws = leg.ws;
        if (!leg.ready || !ws || ws.readyState !== WebSocket.OPEN) return;
        try {
          const payload = _enc.encode(JSON.stringify(env));
          ws.send(mqttPkt(0x30, mqttCat(mqttStr(this.topic), payload)));
        } catch { }
      },
      close: () => {
        leg.ready = false;
        clearInterval(leg.pingTimer);
        clearTimeout(leg.retryTimer);
        leg.pingTimer = 0;
        leg.retryTimer = 0;
        try { leg.ws?.close(); } catch { }
      },
    };
    this.legs.push(leg);

    const dial = () => {
      if (this.closed) return;
      let ws;
      try { ws = new WebSocket(url, 'mqtt'); } catch { return; }
      ws.binaryType = 'arraybuffer';
      leg.ws = ws;

      let buf = new Uint8Array(0);
      ws.onopen = () => {
        if (this.closed || leg.ws !== ws) { try { ws.close(); } catch { } return; }
        leg.retries = 0;
        const cid = `df_${this.myId}_${randId('', 5)}`;
        try {
          ws.send(mqttPkt(0x10, mqttCat(mqttStr('MQTT'), new Uint8Array([4, 2, 0, 25]), mqttStr(cid))));
        } catch { }
        clearInterval(leg.pingTimer);
        leg.pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try { ws.send(new Uint8Array([0xc0, 0x00])); } catch { }
          }
        }, 18000);
      };

      ws.onmessage = (ev) => {
        if (this.closed || leg.ws !== ws || !(ev.data instanceof ArrayBuffer)) return;
        const chunk = new Uint8Array(ev.data);
        buf = buf.length ? mqttCat(buf, chunk) : chunk;
        while (buf.length >= 2) {
          let mul = 1, remLen = 0, idx = 1, b;
          do {
            if (idx >= buf.length) return;
            b = buf[idx++];
            remLen += (b & 127) * mul;
            mul *= 128;
            if (mul > 2097152) { try { ws.close(); } catch { } return; }
          } while (b & 128);
          if (buf.length < idx + remLen) return;
          const type = buf[0] & 0xf0;
          const flags = buf[0] & 0x0f;
          const body = buf.subarray(idx, idx + remLen);
          buf = buf.subarray(idx + remLen);

          if (type === 0x20) {
            // CONNACK -> 订阅当前房间专属信令主题
            if (body[1] === 0) {
              try { ws.send(mqttPkt(0x82, mqttCat(new Uint8Array([0, 1]), mqttStr(this.topic), new Uint8Array([0])))); } catch { }
            }
          } else if (type === 0x90) {
            // SUBACK -> 该信令通道就绪！
            leg.ready = true;
            onReady();
          } else if (type === 0x30) {
            // PUBLISH
            const tLen = (body[0] << 8) | body[1];
            let pOff = 2 + tLen;
            if (((flags >> 1) & 3) > 0) pOff += 2;
            try {
              const env = JSON.parse(_dec.decode(body.subarray(pOff)));
              this._deliver(env);
            } catch { }
          }
        }
      };

      ws.onclose = () => {
        if (leg.ws !== ws) return;
        const wasReady = leg.ready;
        leg.ready = false;
        clearInterval(leg.pingTimer);
        leg.pingTimer = 0;
        if (wasReady && !this.closed) this.onStatus?.(this.activeBrokerNames());
        if (!this.closed) {
          const delay = Math.min(15000, 2000 * Math.pow(2, Math.min(3, leg.retries)));
          leg.retries++;
          clearTimeout(leg.retryTimer);
          leg.retryTimer = setTimeout(dial, delay);
        }
      };
      ws.onerror = () => { };
    };
    dial();
  }

  _openNtfyLeg(onReady) {
    const safeCode = this.roomCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
    const ntfyTopic = `defusal_az_v3_${safeCode || '8866'}`;
    const leg = {
      name: 'Ntfy-443',
      ready: false,
      ws: null,
      retryTimer: 0,
      retries: 0,
      lastWhoAt: 0,
      iceSent: 0,
      send: (env) => {
        if (!leg.ready) return;
        if (env.k === 'whoIsHost') {
          const now = Date.now();
          if (now - leg.lastWhoAt < 1200) return;
          leg.lastWhoAt = now;
        }
        if (env.k === 'ice') {
          const isRelay = /typ relay/i.test(env.d?.cand?.candidate || '');
          if (!isRelay) {
            if (leg.iceSent >= 60) return;
            leg.iceSent++;
          }
        }
        try {
          fetch(`https://ntfy.sh/${ntfyTopic}`, { method: 'POST', body: JSON.stringify(env) }).catch(() => { });
        } catch { }
      },
      close: () => {
        leg.ready = false;
        clearTimeout(leg.retryTimer);
        leg.retryTimer = 0;
        try { leg.ws?.close(); } catch { }
      },
    };
    this.legs.push(leg);

    const dial = () => {
      if (this.closed) return;
      let ws;
      try { ws = new WebSocket(`wss://ntfy.sh/${ntfyTopic}/ws`); } catch { return; }
      leg.ws = ws;
      ws.onmessage = (ev) => {
        if (this.closed || leg.ws !== ws) return;
        for (const line of String(ev.data || '').split('\n')) {
          if (!line.trim()) continue;
          let frame;
          try { frame = JSON.parse(line); } catch { continue; }
          if (frame.event === 'open') {
            leg.retries = 0;
            leg.ready = true;
            onReady();
          } else if (frame.event === 'message' && frame.message) {
            try {
              const env = JSON.parse(frame.message);
              this._deliver(env);
            } catch { }
          }
        }
      };
      ws.onclose = () => {
        if (leg.ws !== ws) return;
        const wasReady = leg.ready;
        leg.ready = false;
        if (wasReady && !this.closed) this.onStatus?.(this.activeBrokerNames());
        if (!this.closed) {
          const delay = Math.min(15000, 2000 * Math.pow(2, Math.min(3, leg.retries)));
          leg.retries++;
          clearTimeout(leg.retryTimer);
          leg.retryTimer = setTimeout(dial, delay);
        }
      };
      ws.onerror = () => { };
    };
    dial();
  }

  _openRelayWsLeg(name, wsUrl, onReady) {
    const leg = {
      name,
      ready: false,
      ws: null,
      pingTimer: 0,
      retryTimer: 0,
      retries: 0,
      send: (env) => {
        const ws = leg.ws;
        if (!leg.ready || !ws || ws.readyState !== WebSocket.OPEN) return;
        try { ws.send(JSON.stringify({ t: 'rtcPub', room: this.roomCode, env })); } catch { }
      },
      close: () => {
        leg.ready = false;
        clearInterval(leg.pingTimer);
        clearTimeout(leg.retryTimer);
        leg.pingTimer = 0;
        leg.retryTimer = 0;
        try { leg.ws?.close(); } catch { }
      },
    };
    this.legs.push(leg);

    const dial = () => {
      if (this.closed) return;
      let ws;
      try { ws = new WebSocket(wsUrl); } catch { return; }
      leg.ws = ws;

      ws.onopen = () => {
        if (this.closed || leg.ws !== ws) { try { ws.close(); } catch { } return; }
        leg.retries = 0;
        try { ws.send(JSON.stringify({ t: 'rtcSub', room: this.roomCode })); } catch { }
        clearInterval(leg.pingTimer);
        leg.pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try { ws.send('{"t":"ping"}'); } catch { }
          }
        }, 20000);
      };

      ws.onmessage = (ev) => {
        if (this.closed || leg.ws !== ws) return;
        try {
          const msg = JSON.parse(ev.data);
          if (msg.t === 'rtcSubAck') {
            leg.ready = true;
            onReady();
          } else if (msg.t === 'rtcMsg' && msg.env) {
            this._deliver(msg.env);
          }
        } catch { }
      };

      ws.onclose = () => {
        if (leg.ws !== ws) return;
        const wasReady = leg.ready;
        leg.ready = false;
        clearInterval(leg.pingTimer);
        leg.pingTimer = 0;
        if (wasReady && !this.closed) this.onStatus?.(this.activeBrokerNames());
        if (!this.closed) {
          const delays = [1500, 3000, 6000, 10000];
          const delay = delays[Math.min(delays.length - 1, leg.retries)];
          leg.retries++;
          clearTimeout(leg.retryTimer);
          leg.retryTimer = setTimeout(dial, delay);
        }
      };
      ws.onerror = () => { };
    };
    dial();
  }

  _openLocalWsLeg(wsUrl, onReady) {
    let ws;
    try { ws = new WebSocket(wsUrl); } catch { return; }
    const leg = {
      name: 'Local-Fast',
      ready: false,
      ws,
      send: (env) => {
        if (!leg.ready || ws.readyState !== WebSocket.OPEN) return;
        try { ws.send(JSON.stringify({ t: 'rtcPub', room: this.roomCode, env })); } catch { }
      },
      close: () => {
        leg.ready = false;
        try { ws.close(); } catch { }
      },
    };
    this.legs.push(leg);

    ws.onopen = () => {
      if (this.closed) { leg.close(); return; }
      try { ws.send(JSON.stringify({ t: 'rtcSub', room: this.roomCode })); } catch { }
    };
    ws.onmessage = (ev) => {
      if (this.closed) return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg.t === 'rtcSubAck') {
          leg.ready = true;
          onReady();
        } else if (msg.t === 'rtcMsg' && msg.env) {
          this._deliver(msg.env);
        }
      } catch { }
    };
    ws.onclose = () => {
      const wasReady = leg.ready;
      leg.ready = false;
      if (wasReady && !this.closed) this.onStatus?.(this.activeBrokerNames());
    };
    ws.onerror = () => { };
  }

  _deliver(env) {
    if (!env || env.room !== this.roomCode || env.from === this.myId) return;
    if (env.to && env.to !== '*' && env.to !== this.myId) return;
    if (env.mid) {
      if (this.seenMids.has(env.mid)) return;
      this.seenMids.add(env.mid);
      if (this.seenMids.size > 600) {
        const first = this.seenMids.values().next().value;
        this.seenMids.delete(first);
      }
    }
    this.onSignal?.(env);
  }

  publish(kind, payload = {}, to = '*') {
    const env = {
      mid: randId('m', 9),
      room: this.roomCode,
      from: this.myId,
      to,
      k: kind,
      d: payload,
    };
    for (const leg of this.legs) leg.send(env);
  }

  close() {
    this.closed = true;
    for (const leg of this.legs) leg.close();
    this.legs = [];
    this.seenMids.clear();
  }
}

// ----------------------------------------------------------------------
//  4. WebRTC 双通道原生 UDP 点对点直连链路 (P2PPeerLink)
//     · id=0 'ctrl' : 可靠事件通道 (ordered: true)
//     · id=1 'udp'  : 纯原生非可靠无序 UDP 通道 (ordered: false, maxRetransmits: 0)
// ----------------------------------------------------------------------
class P2PPeerLink {
  constructor({ peerId, isInitiator, rtcConfig = RTC_CONFIG, onIce, onOpen, onClose, onMessage, onRoute }) {
    this.peerId = peerId;
    this.isInitiator = isInitiator;
    this.onIce = onIce;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.onMessage = onMessage;
    this.onRoute = onRoute;

    this.pc = new RTCPeerConnection(rtcConfig || RTC_CONFIG);
    this.remoteDescSet = false;
    this.pendingIce = [];
    this.opened = false;
    this.closed = false;
    this.pingMs = 8;
    this.jitterMs = 1;
    this._hasOwnRtt = false;
    this.routeDesc = '正在连接…';
    this._statsTimer = 0;
    this._staleTimer = 0;
    this._predTimer = 0;
    this._predScheduled = false;
    this._predSingleTimer = 0;
    this._predSingleScheduled = false;
    this._remoteSrflx = [];
    this._seenRemoteCands = new Set();
    this.localCounts = { host: 0, srflx: 0, relay: 0 };
    this.remoteCounts = { host: 0, srflx: 0, relay: 0 };

    // 预协商双通道（省去 DCEP 额外一轮 RTT 握手，双端对称即开！）
    this.ctrl = this.pc.createDataChannel('ctrl', { negotiated: true, id: 0, ordered: true });
    this.udp = this.pc.createDataChannel('udp', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });

    const checkOpen = () => {
      if (this.closed || this.opened) return;
      if (this.ctrl.readyState === 'open' && this.udp.readyState === 'open') {
        this.opened = true;
        this._inspectRoute();
        this._statsTimer = setInterval(() => this._inspectRoute(), 2500);
        this.onOpen?.(this);
      }
    };

    this.ctrl.onopen = checkOpen;
    this.udp.onopen = checkOpen;
    this.ctrl.onmessage = (e) => this._handleRaw(e.data, false);
    this.udp.onmessage = (e) => this._handleRaw(e.data, true);

    const handleDisconnect = () => {
      if (this.closed) return;
      const st = this.pc.iceConnectionState;
      const cst = this.pc.connectionState;
      if (st === 'failed' || cst === 'failed' || cst === 'closed' || this.ctrl.readyState === 'closed') {
        this.close(true);
      }
    };
    this.ctrl.onclose = handleDisconnect;
    this.pc.oniceconnectionstatechange = handleDisconnect;
    this.pc.onconnectionstatechange = handleDisconnect;

    this.pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.closed) {
        const raw = ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate;
        this._countCand(this.localCounts, raw?.candidate);
        this.onIce?.(raw);
      }
    };
  }

  _countCand(bucket, candStr) {
    if (!candStr || candStr.includes('PRED')) return;
    const m = /\btyp (host|srflx|relay)\b/i.exec(candStr);
    if (m) {
      const k = m[1].toLowerCase();
      if (k in bucket) bucket[k]++;
    }
  }

  diagString() {
    const l = this.localCounts, r = this.remoteCounts;
    return `本地(h${l.host}/s${l.srflx}/r${l.relay}) 远端(h${r.host}/s${r.srflx}/r${r.relay}) ICE:${this.pc.iceConnectionState}`;
  }

  _handleRaw(data, isUdp) {
    if (this.closed) return;
    let msg;
    try {
      msg = typeof data === 'string' ? JSON.parse(data) : JSON.parse(_dec.decode(data));
    } catch { return; }

    // 硬件级纯 UDP 通道零排队回环测速：收到 'p' 立刻在当前微任务原路弹回 'o'
    if (msg.t === 'p') {
      if (!this._hasOwnRtt && typeof msg.r === 'number' && msg.r > 0 && msg.r < 9999) this.pingMs = msg.r;
      if (!this._hasOwnRtt && typeof msg.j === 'number' && msg.j >= 0 && msg.j < 999) this.jitterMs = msg.j;
      this.sendUdpRaw(`{"t":"o","c":${Number(msg.c) || 0}}`);
      return;
    }
    if (msg.t === 'o') {
      const rtt = Math.max(1, +(performance.now() - msg.c).toFixed(1));
      const wasInit = !this._hasOwnRtt;
      this._hasOwnRtt = true;
      // 抑制单次后台切标签/调度抖动产生的离群毛刺
      let effRtt = rtt;
      if (!wasInit && this.pingMs < 80 && rtt > 250) effRtt = this.pingMs * 0.8 + Math.min(rtt, 160) * 0.2;
      else if (!wasInit && this.pingMs < 200 && rtt > 1200) effRtt = Math.min(rtt, 350);
      const diff = Math.abs(effRtt - this.pingMs);
      this.jitterMs = wasInit ? Math.min(10, Math.round(diff * 0.3)) : Math.max(0, Math.round(this.jitterMs * 0.7 + diff * 0.3));
      if (wasInit || this.pingMs <= 1) {
        this.pingMs = Math.max(1, Math.round(effRtt));
      } else if (effRtt < this.pingMs) {
        this.pingMs = Math.max(1, Math.round(this.pingMs * 0.55 + effRtt * 0.45));
      } else {
        this.pingMs = Math.max(1, Math.round(this.pingMs * 0.7 + effRtt * 0.3));
      }
      this.onMessage?.({ t: '_udpPong', rtt: this.pingMs, jitter: this.jitterMs }, this, true);
      return;
    }

    this.onMessage?.(msg, this, isUdp);
  }

  sendCtrl(obj) {
    if (this.closed || this.ctrl.readyState !== 'open') return false;
    try { this.ctrl.send(JSON.stringify(obj)); return true; } catch { return false; }
  }

  sendCtrlRaw(str) {
    if (this.closed || this.ctrl.readyState !== 'open') return false;
    try { this.ctrl.send(str); return true; } catch { return false; }
  }

  sendUdp(obj) {
    if (this.closed || this.udp.readyState !== 'open') return false;
    if (this.udp.bufferedAmount > 8192) return false; // 严格防微突发堆积，宁丢旧帧不攒延迟
    try { this.udp.send(JSON.stringify(obj)); return true; } catch { return false; }
  }

  sendUdpRaw(str, maxBuf = 8192) {
    if (this.closed || this.udp.readyState !== 'open') return false;
    if (this.udp.bufferedAmount > maxBuf) return false;
    try { this.udp.send(str); return true; } catch { return false; }
  }

  sendProbe() {
    this.sendUdpRaw(`{"t":"p","c":${performance.now().toFixed(2)},"r":${this.pingMs},"j":${this.jitterMs}}`, 16384);
  }

  async createOffer() {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return { type: offer.type, sdp: offer.sdp };
  }

  async acceptOfferAndCreateAnswer(offer) {
    await this.pc.setRemoteDescription(offer);
    this.remoteDescSet = true;
    await this._flushPendingIce();
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    return { type: answer.type, sdp: answer.sdp };
  }

  async acceptAnswer(answer) {
    if (this.pc.signalingState !== 'have-local-offer') return;
    await this.pc.setRemoteDescription(answer);
    this.remoteDescSet = true;
    await this._flushPendingIce();
  }

  async addIce(cand) {
    if (!cand || this.closed) return;
    const cs = String(cand.candidate || '');
    if (cs) {
      if (this._seenRemoteCands.has(cs)) return;
      this._seenRemoteCands.add(cs);
      this._countCand(this.remoteCounts, cs);
      const m = /^candidate:(\S+)\s+1\s+udp\s+\d+\s+(\d{1,3}(?:\.\d{1,3}){3})\s+(\d+)\s+typ\s+(?:srflx|relay)\b/i.exec(cs);
      if (m && m[2] !== '8.148.74.240' && !m[2].startsWith('127.') && !m[2].startsWith('198.18.') && !m[2].startsWith('192.168.') && !m[2].startsWith('10.') && !/^172\.(1[6-9]|2\d|3[01])\./.test(m[2])) {
        const ip = m[2], port = +m[3];
        this._remoteSrflx.push({ ip, port, cand });
        this._maybeScheduleNat4Predict(ip);
      }
    }
    if (!this.remoteDescSet) {
      this.pendingIce.push(cand);
      return;
    }
    try { await this.pc.addIceCandidate(cand); } catch { }
  }

  async _flushPendingIce() {
    const list = this.pendingIce.splice(0);
    for (const c of list) {
      try { await this.pc.addIceCandidate(c); } catch { }
    }
  }

  // 对有序递增端口分配的对称型 NAT (NAT4) 在打洞受阻时补充相邻端口预测候选
  _maybeScheduleNat4Predict(ip) {
    if (this._predScheduled || this.closed || this.opened) return;
    const ports = [...new Set(this._remoteSrflx.filter(x => x.ip === ip).map(x => x.port))].sort((a, b) => a - b);
    const injectGuesses = async (upCount, downCount, maxTotal, tag) => {
      if (this.closed || this.opened || !this.remoteDescSet) return;
      const st = this.pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') return;
      const forIp = this._remoteSrflx.filter(x => x.ip === ip);
      const curPorts = [...new Set(forIp.map(x => x.port))].sort((a, b) => a - b);
      const tpl = forIp[forIp.length - 1]?.cand;
      if (!tpl?.candidate || !curPorts.length) return;
      const minP = curPorts[0], maxP = curPorts[curPorts.length - 1];
      const known = new Set(curPorts);
      const guesses = [];
      for (let d = 1; d <= upCount && guesses.length < maxTotal; d++) {
        const p = maxP + d;
        if (p >= 1024 && p <= 65534 && !known.has(p)) guesses.push(p);
      }
      for (let d = 1; d <= downCount && guesses.length < maxTotal; d++) {
        const p = minP - d;
        if (p >= 1024 && p <= 65534 && !known.has(p)) guesses.push(p);
      }
      for (let i = 0; i < guesses.length; i++) {
        if (this.closed || this.opened) break;
        const p = guesses[i];
        const s = tpl.candidate
          .replace(/^candidate:(\S+)\s+1\s+udp\s+\d+\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\d+(\s+typ\s+(?:srflx|relay)\b)/i,
            `candidate:${tag}${i} 1 udp 1000000 $2 ${p}$3`);
        try { await this.pc.addIceCandidate({ ...tpl, candidate: s }); } catch { }
      }
    };

    if (ports.length < 2) {
      if (ports.length === 1 && !this._predSingleScheduled) {
        this._predSingleScheduled = true;
        this._predSingleTimer = setTimeout(() => {
          if (this._predScheduled) return;
          const st = this.pc.iceConnectionState;
          if (st !== 'checking' && st !== 'new') return;
          injectGuesses(12, 4, 16, 'PREDS');
        }, 1600);
      }
      return;
    }

    let minStep = Infinity;
    for (let i = 1; i < ports.length; i++) minStep = Math.min(minStep, ports[i] - ports[i - 1]);
    if (minStep < 1 || minStep > 24) return;

    clearTimeout(this._predSingleTimer);
    this._predSingleTimer = 0;
    this._predScheduled = true;
    this._predTimer = setTimeout(() => {
      injectGuesses(24, 8, 32, 'PRED');
    }, 800);
  }

  async _inspectRoute() {
    if (this.closed || !this.pc.getStats) return;
    try {
      const stats = await this.pc.getStats();
      let pair = null;
      stats.forEach((r) => {
        if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded')) {
          if (!pair || r.nominated) pair = r;
        }
      });
      if (!pair) return;
      const loc = stats.get(pair.localCandidateId);
      const rem = stats.get(pair.remoteCandidateId);
      const lType = loc?.candidateType || '';
      const rType = rem?.candidateType || '';
      const locAddr = String(loc?.address || loc?.ip || '');
      const locUrl = String(loc?.url || '');
      const nb = (typeof window !== 'undefined') ? window.__nativeHost?.netBridge : null;
      const directPort = nb?.directTurnPort | 0;
      const relayPort = nb?.relayTurnPort | 0;
      const isLocalDirectBridge = directPort > 0 && (
        locUrl.includes(`127.0.0.1:${directPort}`) ||
        (lType === 'relay' && locAddr && locAddr !== '8.148.74.240' && (loc?.relatedAddress === '127.0.0.1' || !relayPort || !locUrl.includes(`127.0.0.1:${relayPort}`)))
      );
      const isLocalRelayBridge = relayPort > 0 && (
        locUrl.includes(`127.0.0.1:${relayPort}`) ||
        (lType === 'relay' && locAddr === '8.148.74.240' && loc?.relatedAddress === '127.0.0.1')
      );
      const isRealRelay = isLocalRelayBridge || rType === 'relay' || (lType === 'relay' && !isLocalDirectBridge);
      const remAddr = String(rem?.address || rem?.ip || '');
      const remIsLan = remAddr.startsWith('10.') || remAddr.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(remAddr);
      const rawProto = String(loc?.relayProtocol || loc?.protocol || rem?.relayProtocol || rem?.protocol || '').toLowerCase();
      const protoTag = rawProto.includes('tcp') ? 'TCP' : rawProto.includes('udp') ? 'UDP' : '';
      let relayDesc = '国内中转';
      if (isRealRelay) {
        const bypass = isLocalRelayBridge || isLocalDirectBridge;
        const suffix = [bypass ? '免代理' : '', protoTag].filter(Boolean).join('/');
        relayDesc = suffix ? `国内中转(${suffix})` : '国内中转';
      }
      this.routeDesc = isRealRelay
        ? relayDesc
        : (rType === 'host' && lType === 'host') ? '同网直连'
        : (isLocalDirectBridge && remIsLan) ? '同网直连(免代理)'
        : (isLocalDirectBridge ? '跨网直连(免代理)' : '跨网直连');
      this.onRoute?.(this.routeDesc);
      if (pair.nominated && this._statsTimer) {
        clearInterval(this._statsTimer);
        this._statsTimer = 0;
      }
    } catch { }
  }

  close(notify = false) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this._statsTimer);
    clearTimeout(this._staleTimer);
    clearTimeout(this._predTimer);
    clearTimeout(this._predSingleTimer);
    try { this.ctrl.close(); } catch { }
    try { this.udp.close(); } catch { }
    try { this.pc.close(); } catch { }
    if (notify) this.onClose?.(this);
  }
}

// ----------------------------------------------------------------------
//  5. 低延迟跨网联机管理器 (MultiplayerManager)
// ----------------------------------------------------------------------
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const SLOT_LIST = ['primary', 'secondary', 'knife', 'grenade', 'c4'];
const WEAP_IDS = Object.keys(WEAPONS);
const WEAP_IDX = new Map(WEAP_IDS.map((k, i) => [k, i + 1]));

const SESSION_KEY = 'defusal-mp-session-v1';
const TAB_ID_KEY = 'defusal-tab-peer-id';
const DISCONNECT_GRACE_MS = 120000;
const SESSION_MAX_AGE_MS = 10 * 60 * 1000;

function getOrInitTabId() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const saved = sessionStorage.getItem(TAB_ID_KEY);
      if (saved && /^[a-z0-9_-]{4,24}$/i.test(saved)) return saved;
      const fresh = randId('u', 7);
      sessionStorage.setItem(TAB_ID_KEY, fresh);
      return fresh;
    }
  } catch { }
  return randId('u', 7);
}

export class MultiplayerManager {
  constructor({ game, settings, isTablet, onRoomUpdate, onMatchStart, onMatchStop, onHostMigrated, onReconnectState, onVersion }) {
    this.game = game;
    this.settings = settings;
    this.isTablet = isTablet;
    this.onRoomUpdate = onRoomUpdate;
    this.onMatchStart = onMatchStart;
    this.onMatchStop = onMatchStop;
    this.onHostMigrated = onHostMigrated || null;
    this.onReconnectState = onReconnectState || null;
    this.onVersion = onVersion;

    game.net = this;

    this.transport = settings.netMode === 'ws' ? 'ws' : 'p2p'; // 默认 WebRTC P2P 原生 UDP 跨网直连
    this.p2pRole = ''; // 'host' | 'client' | ''
    this.ws = null;
    this.sigBus = null;
    this.hostPeers = new Map(); // peerId -> P2PPeerLink (当本机为 P2P 房主)
    this.hostRoom = null;       // 房主权威房间状态
    this.clientLink = null;     // P2PPeerLink (当本机为 P2P 客机)
    this._manualPendingLink = null;

    this.connected = false;
    this.myId = getOrInitTabId();
    this.clientToken = this.myId;
    this.disconnectedSeats = new Map(); // token -> { peerId, clientToken, playerId, timer, disconnectedAt }
    this.reconnecting = false;
    this._reconnectTimer = 0;
    this._reconnectAttempts = 0;
    this._reconnectTarget = null;
    this._reconnectGen = 0;
    this._onBrowserOnline = () => { if (this.reconnecting) this.retryReconnectNow(); };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', this._onBrowserOnline);
    }
    this.pingMs = 1;
    this.jitterMs = 0;
    this.routeLabel = '跨网直连';
    this.activeBrokers = [];
    this.room = null;
    this.lanInfo = null;
    this.customUrl = settings.serverAddr || '';
    this.lastFailReason = '';
    this.lastFailDiag = '';
    this.lastHostHint = null;
    this.hostLastEvent = '';
    this.onProgress = null;
    this._joinRoomResolver = null;
    this._earlyHostIce = new Map(); // peerId -> { cands: [], at: number }

    this._pingTimer = 0;
    this._hostAnnounceTimer = 0;
    this._hostWatchTimer = 0;
    this._lastSnapRecvAt = 0;
    this._migrating = false;
    this._intentionalClose = false;
    this._ignoreHostId = '';
    this._migExpectedPeers = null;
    this._migCleanupTimer = 0;
    this._snapAcc = 0;
    this._metaAcc = 0;
    this._metaDirty = true;
    this._snapSeq = 0;
    this._lastSnapSeq = 0;

    this._cmdAcc = 0;
    this._cmdSeq = 0;
    this._a1EdgeSeq = 0;
    this._a2EdgeSeq = 0;
    this._prevA1 = false;
    this._prevA2 = false;
    this._prevJump = false;
    this._jEdgeSeq = 0;
    this._prevReload = false;
    this._prevUse = false;
    this._pingRoomTick = 0;
    this._srvClockOff = null;
    this._estServerTime = 0;
    this._lastSnapSrvT = 0;
    this._lastSnapRecvMs = 0;
    this._snapInterval = 1 / 60;
    this._snapJitter = 0.005;
    this._snapJitterPeak = 0.008;
    this._jitRing = new Float32Array(8);
    this._jitHead = 0;
    this._jitCount = 0;
    this._jitTmp = new Float32Array(8);
    this._snapBombRow = ['', 0, 0, 0, '', 0, 0];
    this._snapPkt = { t: 's', v: 2, q: 0, tm: 0, rnd: 1, ph: 'live', frz: 0, pt: 0, rc: 0, b: this._snapBombRow, p: [] };
    this._idleRemoteCmd = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0, attack: false, attack2: false, reload: false, use: false };
    this._extrapBoost = 0;
    this._extrapRate = 0;
    this.extrapPct = 0;
    this.snapHz = 0;
    this.interpDelay = 0.032;
    this._playerById = new Map();

    this.remoteInputs = new Map(); // peerId -> cmdState
    this.clientMeta = new Map();   // player.id -> cached static metadata
    this.flyMeshes = new Map();    // uid -> THREE.Object3D
  }

  setTransportMode(mode) {
    this.transport = mode === 'ws' ? 'ws' : 'p2p';
    this.settings.netMode = this.transport;
  }

  saveSession(extra = {}) {
    try {
      if (typeof localStorage === 'undefined') return;
      const roomCode = extra.roomCode || this.room?.code || this.hostRoom?.code || '';
      if (!roomCode) return;
      const data = {
        roomCode: String(roomCode).toUpperCase(),
        transport: this.transport === 'ws' ? 'ws' : 'p2p',
        serverAddr: this.customUrl || '',
        peerId: this.clientToken || this.myId,
        role: this.isHost() ? 'host' : 'client',
        team: this.game?.local?.team || '',
        inMatch: !!(this.room?.inMatch || this.game?.netRole === 'host' || this.game?.netRole === 'client'),
        updatedAt: Date.now(),
        ...extra,
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(data));
    } catch { }
  }

  clearSession() {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(SESSION_KEY);
    } catch { }
  }

  getSavedSession() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.roomCode || !data.updatedAt) { this.clearSession(); return null; }
      if (Date.now() - Number(data.updatedAt) > SESSION_MAX_AGE_MS) { this.clearSession(); return null; }
      return data;
    } catch { return null; }
  }

  adoptSavedSessionIdentity(saved) {
    if (!saved?.peerId) return;
    this.myId = String(saved.peerId);
    this.clientToken = String(saved.peerId);
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(TAB_ID_KEY, this.clientToken);
    } catch { }
  }

  defaultWsUrl() {
    if (this.customUrl && this.customUrl.trim()) {
      const raw = this.customUrl.trim();
      if (raw.startsWith('ws://') || raw.startsWith('wss://')) return raw.endsWith('/ws') ? raw : raw.replace(/\/$/, '') + '/ws';
      const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      return `${proto}${raw.replace(/^https?:\/\//, '').replace(/\/$/, '')}/ws`;
    }
    if (location.protocol === 'https:') return `wss://${location.host}/ws`;
    if (location.protocol === 'http:') return `ws://${location.host}/ws`;
    return 'ws://127.0.0.1:5173/ws';
  }

  // 仅当本机或局域网存在 server.mjs 时返回本地辅助信令 URL（GitHub Pages 下返回 ''，纯走跨网公共 MQTT WSS）
  _optionalLocalSigWsUrl() {
    if (this.customUrl && this.customUrl.trim()) return this.defaultWsUrl();
    const h = typeof location !== 'undefined' ? location.hostname : '';
    if (typeof window !== 'undefined' && window.__nativeHost?.isNative) return 'ws://127.0.0.1:5173/ws';
    if (h === 'localhost' || h === '127.0.0.1' || /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) {
      return this.defaultWsUrl();
    }
    return '';
  }

  apiHttpBase() {
    if (this.customUrl && this.customUrl.trim()) {
      const clean = this.customUrl.trim().replace(/^wss?:\/\//, '').replace(/^https?:\/\//, '').replace(/\/ws$/, '').replace(/\/$/, '');
      const proto = (this.customUrl.startsWith('wss:') || location.protocol === 'https:') ? 'https://' : 'http://';
      return `${proto}${clean}`;
    }
    if (location.protocol === 'http:' || location.protocol === 'https:') return '';
    return 'http://127.0.0.1:5173';
  }

  async fetchLanInfo() {
    const h = typeof location !== 'undefined' ? location.hostname : '';
    if (h.endsWith('.github.io') && !this.customUrl) return null;
    try {
      const res = await fetch(`${this.apiHttpBase()}/api/lan-info?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) this.lanInfo = await res.json();
    } catch { }
    return this.lanInfo;
  }

  // 生成可跨网扫码/分享的联机网址（P2P 模式下自动指向已部署的 GitHub Pages 公网正规 HTTPS 陀螺仪版！）
  shareableRoomUrl(roomCode) {
    const code = encodeURIComponent((roomCode || this.room?.code || '8866').toUpperCase());
    if (typeof location !== 'undefined' && (location.protocol === 'https:' || location.protocol === 'http:')) {
      const h = location.hostname;
      const isPrivate = h === 'localhost' || h === '127.0.0.1' || /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(h);
      if (!isPrivate) {
        const base = `${location.origin}${location.pathname}`;
        return `${base}?room=${code}`;
      }
    }
    if (this.transport !== 'ws') {
      return `https://azgg00.github.io/cs2-defusal/?room=${code}`;
    }
    if (this.lanInfo?.httpsUrl) return `${this.lanInfo.httpsUrl}/?room=${code}`;
    return `https://127.0.0.1:5443/?room=${code}`;
  }

  // 统一连接入口：默认走 WebRTC P2P 原生 UDP 跨网直连；切到 'ws' 时走 WebSocket 服务器
  async connect(roomCode = '8866', roleOrMode = 'auto') {
    const code = String(roomCode || '8866').trim().toUpperCase().slice(0, 12) || '8866';
    if (this.transport === 'ws') {
      return this.connectWS(code, roleOrMode === 'auto' || roleOrMode === 'host' || roleOrMode === 'client' ? '' : roleOrMode);
    }
    return this.connectP2P(code, roleOrMode);
  }

  // ======================================================================
  //  A. WebRTC P2P 跨网原生 UDP 直连模式（零服务器 · 120Hz 单 MTU 无队头阻塞）
  // ======================================================================
  _hasRelayServer() {
    return Boolean(this.settings.turnUrl?.trim() || DEFAULT_RELAY_TURN?.urls);
  }

  _normalizeRelayMode(relayMode = 'none') {
    if (relayMode === 'tcp') return 'tcp';
    if (relayMode === 'udp' || relayMode === true) return 'udp';
    return 'none';
  }

  _buildRtcConfig(relayMode = 'none') {
    const mode = this._normalizeRelayMode(relayMode);
    const nb = (typeof window !== 'undefined') ? window.__nativeHost?.netBridge : null;
    if (nb?.directTurnPort && nb?.user && nb?.pass) {
      // 强制 relay 策略，彻底阻止 WebRTC 选用 Shadowrocket/VPN 的 utun10 host 候选导致高延迟绕路
      const iceServers = [
        { urls: `turn:127.0.0.1:${nb.directTurnPort}?transport=udp`, username: nb.user, credential: nb.pass },
      ];
      if (mode === 'none') {
        return { iceServers, iceTransportPolicy: 'relay', iceCandidatePoolSize: 2, bundlePolicy: 'max-bundle' };
      }
      const tUrl = this.settings.turnUrl?.trim();
      if (tUrl) {
        const entry = { urls: tUrl };
        if (this.settings.turnUser?.trim()) entry.username = this.settings.turnUser.trim();
        if (this.settings.turnPass?.trim()) entry.credential = this.settings.turnPass.trim();
        iceServers.push(entry);
      }
      if (nb.relayTurnPort) {
        iceServers.push({
          urls: `turn:127.0.0.1:${nb.relayTurnPort}?transport=udp`,
          username: DEFAULT_RELAY_TURN.username,
          credential: DEFAULT_RELAY_TURN.credential,
        });
      }
      if (mode === 'tcp') {
        iceServers.push({
          urls: DEFAULT_RELAY_TURN_TCP,
          username: DEFAULT_RELAY_TURN.username,
          credential: DEFAULT_RELAY_TURN.credential,
        });
      }
      return { iceServers, iceTransportPolicy: 'relay', iceCandidatePoolSize: 2, bundlePolicy: 'max-bundle' };
    }

    const iceServers = [...RTC_CONFIG.iceServers];
    if (mode !== 'none') {
      const tUrl = this.settings.turnUrl?.trim();
      if (tUrl) {
        const entry = { urls: tUrl };
        if (this.settings.turnUser?.trim()) entry.username = this.settings.turnUser.trim();
        if (this.settings.turnPass?.trim()) entry.credential = this.settings.turnPass.trim();
        iceServers.push(entry);
      }
      iceServers.push({
        urls: DEFAULT_RELAY_TURN_UDP,
        username: DEFAULT_RELAY_TURN.username,
        credential: DEFAULT_RELAY_TURN.credential,
      });
      if (mode === 'tcp') {
        iceServers.push({
          urls: DEFAULT_RELAY_TURN_TCP,
          username: DEFAULT_RELAY_TURN.username,
          credential: DEFAULT_RELAY_TURN.credential,
        });
      }
    }
    return { ...RTC_CONFIG, iceServers };
  }

  _getKnownLocalIps() {
    const raw = [];
    if (typeof window !== 'undefined' && Array.isArray(window.__nativeHost?.localIps)) {
      raw.push(...window.__nativeHost.localIps);
    }
    if (Array.isArray(this.lanInfo?.ips)) {
      raw.push(...this.lanInfo.ips);
    }
    const out = [];
    const ipv4Re = /^(?:\d{1,3}\.){3}\d{1,3}$/;
    for (const ip of raw) {
      if (typeof ip !== 'string' || !ipv4Re.test(ip)) continue;
      if (ip.startsWith('127.') || ip.startsWith('169.254.') || ip.startsWith('198.18.') || ip.startsWith('0.')) continue;
      if (!out.includes(ip)) out.push(ip);
    }
    return out;
  }

  // 当 WebKit 隐藏真实内网 IP 为 mDNS `.local` 或 Mac 原生桥走 DirectEn0TurnServer 时，注入真实局域网 IPv4 候选以实现 1~3ms 同网直连
  _expandLocalIce(cand) {
    if (!cand?.candidate) return [cand];
    const cs = cand.candidate;
    if (/\btyp host\b/i.test(cs) && /\b[a-z0-9-]+\.local\b/i.test(cs)) {
      const ips = this._getKnownLocalIps();
      if (ips.length) {
        const list = [];
        ips.forEach((ip, idx) => {
          const rewritten = cs
            .replace(/^candidate:(\S+)/i, `candidate:$1L${idx}`)
            .replace(/\b[a-z0-9-]+\.local\b/i, ip);
          list.push({ ...cand, candidate: rewritten });
        });
        list.push(cand);
        return list;
      }
    }
    const nb = (typeof window !== 'undefined') ? window.__nativeHost?.netBridge : null;
    if (nb?.physIp && /\btyp relay\b/i.test(cs) && /\braddr 127\.0\.0\.1\b/i.test(cs)) {
      const m = /^candidate:(\S+)\s+1\s+udp\s+\d+\s+(\d{1,3}(?:\.\d{1,3}){3})\s+(\d+)\s+typ\s+relay\b/i.exec(cs);
      if (m) {
        const ip = m[2], pubPort = +m[3];
        if (ip !== '8.148.74.240' && ip !== '127.0.0.1' && !ip.startsWith('198.18.')) {
          const lanPort = (nb.allocPorts && nb.allocPorts[pubPort]) ? nb.allocPorts[pubPort] : pubPort;
          const hostCand = `candidate:${m[1]}H 1 udp 2122260223 ${nb.physIp} ${lanPort} typ host generation 0`;
          return [{ ...cand, candidate: hostCand }, cand];
        }
      }
    }
    return [cand];
  }

  _hostLanHint() {
    const ips = this._getKnownLocalIps();
    let lanHttpsUrl = this.lanInfo?.httpsUrl || '';
    if (!lanHttpsUrl && ips[0] && typeof window !== 'undefined' && window.__nativeHost?.isNative) {
      lanHttpsUrl = `https://${ips[0]}:5443`;
    }
    if (!/^https?:\/\/(\d{1,3}\.){3}\d{1,3}:\d{2,5}$/.test(lanHttpsUrl)) {
      lanHttpsUrl = '';
    }
    return { lanIps: ips, lanHttpsUrl };
  }

  async connectP2P(roomCode = '8866', rolePref = 'auto') {
    const gen = (this.connGen = (this.connGen || 0) + 1);
    this._intentionalClose = false;
    this.disconnect(false);
    this._intentionalClose = false;
    this.connGen = gen;
    this.transport = 'p2p';
    this.lastFailReason = '';
    this.lastFailDiag = '';
    this.lastHostHint = null;
    this.hostLastEvent = '';
    this.myId = this.myId || randId('u', 7);
    const code = String(roomCode || '8866').trim().toUpperCase().slice(0, 12) || '8866';

    // 异步拉取真实局域网 IP（供浏览器托管的 Mac 房主同样能注入局域网候选与 1 键直连提示）
    this.fetchLanInfo().catch(() => { });

    const bus = new SignalingBus(this.myId);
    this.sigBus = bus;

    // 1. 明确要求创建房间（当房主）：0ms 立即激活房主房间 UI，信令在后台并发就绪后自动广播在线状态
    if (rolePref === 'host') {
      this._initP2PHostRoom(code);
      bus.connect(
        code,
        this._optionalLocalSigWsUrl(),
        (env) => this._onP2PSignal(env),
        (names) => {
          if (this.sigBus !== bus) return;
          this.activeBrokers = names;
          if (this.p2pRole === 'host' && this.hostRoom) {
            bus.publish('hostHere', { hostId: this.myId, ...this._hostLanHint() });
          }
          this.onRoomUpdate?.(this.room);
        }
      );
      return true;
    }

    this.onProgress?.('① 正在连接联机服务…');
    const sigOk = await bus.connect(
      code,
      this._optionalLocalSigWsUrl(),
      (env) => this._onP2PSignal(env),
      (names) => {
        if (this.sigBus !== bus) return;
        this.activeBrokers = names;
        if (this._hostProbeResolver && names.length) {
          bus.publish('whoIsHost', {});
        }
        this.onRoomUpdate?.(this.room);
      }
    );

    if (this.sigBus !== bus || this.connGen !== gen) return false; // 已被新连接取代

    const brokers = bus.activeBrokerNames();
    if (rolePref === 'client' && !brokers.length) {
      this.lastFailReason = 'no_signal';
      this.lastFailDiag = '无法连接联机服务，请检查网络';
      if (this.sigBus === bus) { bus.close(); this.sigBus = null; this.activeBrokers = []; }
      this.p2pRole = '';
      this.room = null;
      this.hostRoom = null;
      this.connected = false;
      return false;
    }

    // 2. 明确加入他人房间 或 自动探测房间是否已有房主
    this.onProgress?.(`② 正在查找房间 [${code}]…`);
    const probeMs = rolePref === 'client' ? 7000 : 720;
    const foundHostId = await this._probeExistingHost(probeMs);
    if (this.sigBus !== bus || this.connGen !== gen) return false;

    if (foundHostId) {
      this.onProgress?.(`③ 已找到房间 [${code}]，正在加入…`);
      const dialed = await this._dialP2PHost(code, foundHostId);
      if (!dialed) {
        if (!this.lastFailReason) this.lastFailReason = 'ice_failed';
        if (this.sigBus === bus) { bus.close(); this.sigBus = null; this.activeBrokers = []; }
        this.p2pRole = '';
        this.room = null;
        this.hostRoom = null;
        this.connected = false;
        return false;
      }
      return true;
    }

    if (rolePref === 'client') {
      // 未找到该房间号的在线房主：彻底清理本次信令连接，绝不残留假房主状态
      this.lastFailReason = 'host_not_found';
      this.lastFailDiag = `超时未收到房主响应（已连信令: ${bus.activeBrokerNames().join(', ') || '无'}）`;
      if (this.sigBus === bus) { bus.close(); this.sigBus = null; this.activeBrokers = []; }
      this.p2pRole = '';
      this.room = null;
      this.hostRoom = null;
      this.connected = false;
      return false;
    }

    // auto 模式下当前房间尚无房主 -> 自动建房成为房主，立即可玩或等待朋友输入同一房间号加入
    if (!sigOk && !bus.activeBrokerNames().length) {
      // 即使处于完全断网环境，也允许作为本地房主建房并用离线邀请码/局域网接入
    }
    this._initP2PHostRoom(code);
    return true;
  }

  _probeExistingHost(timeoutMs, ignoreHostId = '') {
    return new Promise((resolve) => {
      let done = false;
      this._ignoreHostId = ignoreHostId || '';
      const finish = (hostId) => {
        if (done) return;
        done = true;
        clearInterval(retry);
        clearTimeout(timer);
        this._hostProbeResolver = null;
        this._ignoreHostId = '';
        resolve(hostId);
      };
      this._hostProbeResolver = finish;
      this.sigBus?.publish('whoIsHost', {});
      const retry = setInterval(() => {
        if (!done) this.sigBus?.publish('whoIsHost', {});
      }, 480);
      const timer = setTimeout(() => finish(null), timeoutMs);
    });
  }

  _startHostStallWatchdog() {
    clearInterval(this._hostWatchTimer);
    this._hostWatchTimer = setInterval(() => {
      if (this.transport !== 'p2p' || this.p2pRole !== 'client' || this.game.netRole !== 'client') return;
      if (this._migrating || this.reconnecting || this._intentionalClose || !this.room?.code) return;
      if (this._lastSnapRecvAt > 0 && performance.now() - this._lastSnapRecvAt > 4500) {
        this._beginAutoReconnect('与房主信号中断');
      }
    }, 1000);
  }

  _beginAutoReconnect(reason = '连接中断') {
    if (this._intentionalClose || this.reconnecting) return;
    const prevRoom = this.room;
    const roomCode = prevRoom?.code || this._reconnectTarget?.roomCode || '';
    if (!roomCode) return;
    const wasInMatch = this.game.netRole === 'client';
    const transport = this.transport === 'ws' ? 'ws' : 'p2p';
    this.reconnecting = true;
    this._reconnectGen++;
    this._reconnectAttempts = 0;
    this._reconnectTarget = {
      roomCode,
      transport,
      oldHostId: prevRoom?.hostId || '',
      prevRoom: prevRoom ? { ...prevRoom, peers: [...(prevRoom.peers || [])] } : null,
      keepTeam: this.game.local?.team || '',
      wasInMatch,
      startedAt: Date.now(),
    };
    this.saveSession({ roomCode, transport, inMatch: wasInMatch, role: 'client', team: this.game.local?.team || '' });
    clearInterval(this._hostWatchTimer);
    this._hostWatchTimer = 0;
    clearInterval(this._pingTimer);
    this._pingTimer = 0;
    this.connected = false;
    if (this.clientLink) {
      const old = this.clientLink;
      this.clientLink = null;
      try { old.close(false); } catch { }
    }
    if (this.ws) {
      const oldWs = this.ws;
      this.ws = null;
      try { oldWs.onclose = null; oldWs.onerror = null; oldWs.close(); } catch { }
    }
    this.onReconnectState?.({
      active: true,
      attempt: 0,
      maxAttempts: 24,
      roomCode,
      message: `${reason}，正在自动重连房间 [${roomCode}]…`,
    });
    this._scheduleReconnectAttempt(600);
  }

  _stopAutoReconnect(notify = true) {
    const was = this.reconnecting;
    this.reconnecting = false;
    this._reconnectGen++;
    clearTimeout(this._reconnectTimer);
    this._reconnectTimer = 0;
    this._reconnectAttempts = 0;
    this._reconnectTarget = null;
    if (was && notify) {
      this.onReconnectState?.({ active: false, roomCode: '', message: '' });
    }
  }

  _scheduleReconnectAttempt(delayMs) {
    clearTimeout(this._reconnectTimer);
    const gen = this._reconnectGen;
    this._reconnectTimer = setTimeout(() => {
      if (this.reconnecting && gen === this._reconnectGen) this._attemptReconnect(gen);
    }, delayMs);
  }

  retryReconnectNow() {
    if (!this.reconnecting) return;
    clearTimeout(this._reconnectTimer);
    this._attemptReconnect(this._reconnectGen);
  }

  cancelReconnect() {
    this._stopAutoReconnect(true);
    this.disconnect(true);
    this.onMatchStop?.('');
  }

  async _attemptReconnect(gen) {
    if (!this.reconnecting || gen !== this._reconnectGen || this._intentionalClose) return;
    const tgt = this._reconnectTarget;
    if (!tgt) { this._stopAutoReconnect(true); return; }

    this._reconnectAttempts++;
    const attempt = this._reconnectAttempts;
    const elapsed = Date.now() - tgt.startedAt;
    if (attempt > 24 || elapsed > 90000) {
      this._stopAutoReconnect(true);
      this.room = null;
      this.onRoomUpdate?.(null);
      if (tgt.wasInMatch) {
        this.game.netRole = 'offline';
        this._clearFlyMeshes();
        this.onMatchStop?.('重连超时，与房主的连接已断开');
      }
      return;
    }

    this.onReconnectState?.({
      active: true,
      attempt,
      maxAttempts: 24,
      roomCode: tgt.roomCode,
      message: `正在重连房间 [${tgt.roomCode}]（第 ${attempt} 次）…`,
    });

    const code = tgt.roomCode;
    const joinOpts = { rejoin: tgt.wasInMatch, keepTeam: tgt.keepTeam };

    if (tgt.transport === 'ws') {
      const ok = await this._connectWSInternal(code, '', joinOpts);
      if (!this.reconnecting || gen !== this._reconnectGen) return;
      if (ok) {
        this._stopAutoReconnect(true);
        this._lastSnapSeq = 0;
        this._lastSnapRecvAt = performance.now();
        this._resetClientNetClock();
        this.saveSession({ roomCode: code, transport: 'ws', inMatch: tgt.wasInMatch, role: 'client' });
        if (tgt.wasInMatch) {
          this.game.hud?.message(`✅ 已自动重连回到房间 [${code}]`, 2.8, true);
        }
        return;
      }
    } else {
      if (!this.sigBus || this.sigBus.closed || !this.sigBus.activeBrokerNames().length) {
        const bus = new SignalingBus(this.myId);
        this.sigBus = bus;
        await bus.connect(
          code,
          this._optionalLocalSigWsUrl(),
          (env) => this._onP2PSignal(env),
          (names) => {
            if (this.sigBus !== bus) return;
            this.activeBrokers = names;
            if (this._hostProbeResolver && names.length) bus.publish('whoIsHost', {});
            this.onRoomUpdate?.(this.room);
          }
        );
        if (!this.reconnecting || gen !== this._reconnectGen) return;
      }

      // 优先探测原房主与现存房主（不忽略 oldHostId），避免短暂抖动误触发迁移
      const foundHostId = await this._probeExistingHost(3200, '');
      if (!this.reconnecting || gen !== this._reconnectGen) return;

      if (foundHostId) {
        const ok = await this._dialP2PHost(code, foundHostId, joinOpts);
        if (!this.reconnecting || gen !== this._reconnectGen) return;
        if (ok) {
          this._stopAutoReconnect(true);
          this._lastSnapSeq = 0;
          this._lastSnapRecvAt = performance.now();
          this._resetClientNetClock();
          if (tgt.wasInMatch) {
            this._startHostStallWatchdog();
            this.game.hud?.message(`✅ 已自动重连回到房间 [${code}]`, 2.8, true);
          }
          this.saveSession({ roomCode: code, transport: 'p2p', inMatch: tgt.wasInMatch, role: 'client' });
          return;
        }
      } else {
        // 仅当本机信令确认在线（而非本机断网）、原房主持续无响应且本机为第一顺位接管者时才晋升新房主
        const onlineBrokers = this.sigBus?.activeBrokerNames().length || 0;
        const remaining = (tgt.prevRoom?.peers || []).filter(p => p.id !== tgt.oldHostId);
        if (attempt >= 2 && onlineBrokers > 0 && remaining.length > 0 && remaining[0].id === this.myId) {
          this._stopAutoReconnect(true);
          this._migrating = true;
          try {
            await this._promoteSelfToP2PHost(tgt.prevRoom, tgt.oldHostId, tgt.wasInMatch);
            this.saveSession({ roomCode: code, transport: 'p2p', inMatch: tgt.wasInMatch, role: 'host' });
          } finally {
            this._migrating = false;
          }
          return;
        }
      }
    }

    const nextDelay = Math.min(4000, 1500 + attempt * 500);
    this._scheduleReconnectAttempt(nextDelay);
  }

  _startHostPingTimer() {
    clearInterval(this._pingTimer);
    this._pingTimer = setInterval(() => {
      let minRtt = Infinity, maxJit = 0, any = false;
      for (const [pid, link] of this.hostPeers) {
        if (!link.opened) continue;
        link.sendProbe();
        any = true;
        const p = this.hostRoom?.peers.get(pid);
        if (p) { p.pingMs = link.pingMs; p.jitterMs = link.jitterMs; }
        const gp = this.game.players.find(x => x.peerId === pid);
        if (gp) gp.pingMs = link.pingMs;
        if (link.pingMs < minRtt) minRtt = link.pingMs;
        if (link.jitterMs > maxJit) maxJit = link.jitterMs;
      }
      if (any) {
        this.pingMs = minRtt;
        this.jitterMs = maxJit;
        if (!this.hostRoom?.inMatch || (++this._pingRoomTick % 8 === 0)) {
          this._syncP2PHostRoom(false);
        }
      } else {
        this.pingMs = 1;
        this.jitterMs = 0;
      }
    }, 500);
  }

  async _tryMigrateFromLostHost() {
    if (this._migrating || this._intentionalClose) return;
    this._migrating = true;
    clearInterval(this._hostWatchTimer);
    this._hostWatchTimer = 0;
    const prevRoom = this.room;
    const oldHostId = prevRoom?.hostId || '';
    const wasInMatch = this.game.netRole === 'client';
    if (this.clientLink) {
      const oldLink = this.clientLink;
      this.clientLink = null;
      try { oldLink.close(false); } catch { }
    }
    clearInterval(this._pingTimer);
    this._pingTimer = 0;

    const remaining = (prevRoom?.peers || []).filter(p => p.id !== oldHostId);
    if (!prevRoom?.code || !remaining.length) {
      this._migrating = false;
      this.connected = false;
      this.room = null;
      this.onRoomUpdate?.(null);
      if (wasInMatch) {
        this.game.netRole = 'offline';
        this._clearFlyMeshes();
        this.onMatchStop?.('与房主的连接已断开');
      }
      return;
    }

    if (remaining[0].id === this.myId) {
      try {
        await this._promoteSelfToP2PHost(prevRoom, oldHostId, wasInMatch);
      } finally {
        this._migrating = false;
      }
      return;
    }

    await this._followMigratedP2PHost(prevRoom, oldHostId, remaining, wasInMatch);
  }

  async _promoteSelfToP2PHost(prevRoom, oldHostId, wasInMatch) {
    const code = prevRoom.code;
    if (!this.sigBus || !this.sigBus.activeBrokerNames().length) {
      const bus = new SignalingBus(this.myId);
      this.sigBus = bus;
      await bus.connect(
        code,
        this._optionalLocalSigWsUrl(),
        (env) => this._onP2PSignal(env),
        (names) => {
          if (this.sigBus !== bus) return;
          this.activeBrokers = names;
          if (this.p2pRole === 'host' && this.hostRoom) {
            bus.publish('hostHere', { hostId: this.myId, migrated: true, inMatch: this.hostRoom.inMatch, ...this._hostLanHint() });
          }
          this.onRoomUpdate?.(this.room);
        }
      );
    }

    this.p2pRole = 'host';
    this.connected = true;
    this.pingMs = 1;
    this.jitterMs = 0;
    this.routeLabel = '已自动接管房主';

    const prevMe = (prevRoom.peers || []).find(p => p.id === this.myId);
    const mePeer = {
      id: this.myId,
      name: (prevMe?.name || this.settings.name || (this.isTablet ? 'iPad房主' : 'Mac房主')).trim().slice(0, 14),
      team: prevMe?.team || this.game.local?.team || 'CT',
      isHost: true,
      pingMs: 1,
      jitterMs: 0,
      device: this.isTablet ? 'ipad' : 'pc',
      knifeId: this.settings.knifeId || 'karambit',
      knifeFinish: this.settings.knifeFinish || 'fade',
      weaponSkins: { ...DEFAULT_WEAPON_SKINS, ...(this.settings.weaponSkins || {}) },
    };
    this.hostRoom = {
      code,
      hostId: this.myId,
      inMatch: wasInMatch,
      config: { ...prevRoom.config },
      peers: new Map([[this.myId, mePeer]]),
    };
    this._startHostPingTimer();

    if (wasInMatch) {
      const g = this.game;
      g.netRole = 'host';
      g.difficulty = prevRoom.config?.difficulty || g.difficulty || 'normal';
      const oldIdx = g.players.findIndex(p => p.peerId === oldHostId);
      if (oldIdx >= 0) {
        const oldP = g.players[oldIdx];
        if (oldP.inv.c4) g.dropBomb(oldP);
        if (oldP.model) { g.scene.remove(oldP.model.root); oldP.model.dispose?.(); }
        g.players.splice(oldIdx, 1);
      }
      const expected = new Set();
      for (const p of g.players) {
        if (p.peerId === this.myId) {
          p.isRemote = false;
          g.local = p;
        } else if (p.isBot) {
          p.isRemote = false;
          if (!p.brain) p.brain = new BotBrain(g, p, g.difficulty || 'normal');
        } else if (p.peerId) {
          p.isRemote = true;
          expected.add(p.peerId);
        }
      }
      if (!g.teamAI.T.plan) g.teamAI.T.newRound();
      if (!g.teamAI.CT.plan) g.teamAI.CT.newRound();
      this.remoteInputs.clear();
      this._snapSeq = 0;
      this._metaDirty = true;
      this._migExpectedPeers = expected.size ? expected : null;
      clearTimeout(this._migCleanupTimer);
      if (expected.size) {
        this._migCleanupTimer = setTimeout(() => {
          if (!this._migExpectedPeers || this.game.netRole !== 'host') return;
          for (const pid of this._migExpectedPeers) {
            if (!this.hostPeers.has(pid)) {
              const i = this.game.players.findIndex(x => x.peerId === pid);
              if (i >= 0) {
                const lp = this.game.players[i];
                if (lp.inv.c4) this.game.dropBomb(lp);
                if (lp.model) { this.game.scene.remove(lp.model.root); lp.model.dispose?.(); }
                this.game.players.splice(i, 1);
                this._metaDirty = true;
              }
            }
          }
          this._migExpectedPeers = null;
          this.game.checkRoundEnd();
        }, 10000);
      }
      g.hud?.message('原房主已离线，你已自动接管房主继续对局', 3.2, true);
      g.checkRoundEnd();
    }

    this._syncP2PHostRoom(true);
    const announce = () => {
      if (this.p2pRole === 'host' && this.hostRoom) {
        this.sigBus?.publish('hostHere', { hostId: this.myId, migrated: true, inMatch: wasInMatch, name: mePeer.name, ...this._hostLanHint() });
      }
    };
    announce();
    setTimeout(announce, 400);
    setTimeout(announce, 1200);
    this.onHostMigrated?.('host');
    if (wasInMatch) {
      this._broadcastMeta();
      this._broadcastFastSnapshot();
    }
  }

  async _followMigratedP2PHost(prevRoom, oldHostId, remaining, wasInMatch) {
    const code = prevRoom.code;
    const keepTeam = this.game.local?.team || '';
    if (wasInMatch) this.game.hud?.message('房主已离线，正在自动切换新房主…', 2.8, true);
    await new Promise(r => setTimeout(r, 350));
    if (this._intentionalClose) { this._migrating = false; return; }

    if (!this.sigBus || !this.sigBus.activeBrokerNames().length) {
      const bus = new SignalingBus(this.myId);
      this.sigBus = bus;
      await bus.connect(
        code,
        this._optionalLocalSigWsUrl(),
        (env) => this._onP2PSignal(env),
        (names) => {
          if (this.sigBus !== bus) return;
          this.activeBrokers = names;
          if (this._hostProbeResolver && names.length) bus.publish('whoIsHost', {});
        }
      );
    }

    const newHostId = await this._probeExistingHost(6500, oldHostId);
    if (this._intentionalClose) { this._migrating = false; return; }

    if (newHostId) {
      const ok = await this._dialP2PHost(code, newHostId, { rejoin: wasInMatch, keepTeam });
      if (ok) {
        this._migrating = false;
        this._lastSnapRecvAt = performance.now();
        if (wasInMatch) {
          this._lastSnapSeq = 0;
          this._resetClientNetClock();
          this._startHostStallWatchdog();
          this.game.hud?.message('已自动连接新房主，对局继续', 2.4, true);
        }
        this.onHostMigrated?.('client');
        return;
      }
    }

    // 若原顺位接管者也未上线，次顺位节点自动接管成为房主
    const myIdx = remaining.findIndex(p => p.id === this.myId);
    if (myIdx === 1 || (!newHostId && myIdx >= 0 && remaining.every((p, idx) => idx >= myIdx || p.id === remaining[0].id))) {
      try {
        await this._promoteSelfToP2PHost(prevRoom, oldHostId, wasInMatch);
      } finally {
        this._migrating = false;
      }
      return;
    }

    this._migrating = false;
    this.connected = false;
    this.room = null;
    this.onRoomUpdate?.(null);
    if (wasInMatch) {
      this.game.netRole = 'offline';
      this._clearFlyMeshes();
      this.onMatchStop?.('与房主的连接已断开');
    }
  }

  _initP2PHostRoom(code) {
    this.p2pRole = 'host';
    this.connected = true;
    this.pingMs = 1;
    this.jitterMs = 0;
    this.routeLabel = '房间已就绪';

    const mePeer = {
      id: this.myId,
      name: (this.settings.name || (this.isTablet ? 'iPad房主' : 'Mac房主')).trim().slice(0, 14),
      team: 'CT',
      isHost: true,
      pingMs: 1,
      jitterMs: 0,
      device: this.isTablet ? 'ipad' : 'pc',
      knifeId: this.settings.knifeId || 'karambit',
      knifeFinish: this.settings.knifeFinish || 'fade',
      weaponSkins: { ...DEFAULT_WEAPON_SKINS, ...(this.settings.weaponSkins || {}) },
    };

    this.hostRoom = {
      code,
      hostId: this.myId,
      inMatch: false,
      config: {
        mode: 'custom',
        botsCT: 0,
        botsT: 0,
        autoFill5v5: false,
        difficulty: this.settings.difficulty || 'normal',
        startMoney: 800,
        winRounds: 13,
        mapId: 'sandline',
        aimWeapons: normalizeAimWeapons(this.settings.aimWeapons),
      },
      peers: new Map([[this.myId, mePeer]]),
    };

    this._syncP2PHostRoom();
    this.saveSession({ roomCode: code, transport: 'p2p', role: 'host', inMatch: false });
    this.sigBus?.publish('hostHere', { hostId: this.myId, name: mePeer.name, ...this._hostLanHint() });
    this._startHostPingTimer();
  }

  async _dialP2PHost(code, hostId, joinOpts = {}) {
    this.p2pRole = 'client';
    const allowRelay = this.settings.relayFallback !== false && this._hasRelayServer();

    // 第 1 阶段：纯 P2P 直连（en0 / 裸 IPv4 STUN，0 中转开销）
    const res1 = await this._dialP2PAttempt(code, hostId, { relayMode: 'none', timeoutMs: 5600, joinOpts });
    if (res1.ok) return true;
    if (this.p2pRole !== 'client' || !this.sigBus || res1.aborted) {
      this.lastFailReason = this.lastFailReason || res1.reason || 'ice_failed';
      this.lastFailDiag = res1.diag || '';
      return false;
    }

    if (allowRelay) {
      // 第 2 阶段：纯 UDP 国内武汉中转（无 TCP 队头阻塞）
      this.onProgress?.('③ 直连受限，正在切换国内 UDP 中转…');
      const res2 = await this._dialP2PAttempt(code, hostId, { relayMode: 'udp', timeoutMs: 7000, joinOpts });
      if (res2.ok) return true;
      if (this.p2pRole !== 'client' || !this.sigBus || res2.aborted) {
        this.lastFailReason = this.lastFailReason || res2.reason || 'ice_failed';
        this.lastFailDiag = `直连: ${res1.diag} | UDP中转: ${res2.diag}`;
        return false;
      }

      // 第 3 阶段：TCP 中转最后兜底（仅在两端 UDP 完全被防火墙封锁时启用）
      this.onProgress?.('④ UDP 受阻，正在尝试 TCP 备用中转…');
      const res3 = await this._dialP2PAttempt(code, hostId, { relayMode: 'tcp', timeoutMs: 7500, joinOpts });
      if (res3.ok) return true;
      this.lastFailReason = res3.reason || 'ice_failed';
      this.lastFailDiag = `直连: ${res1.diag} | UDP中转: ${res2.diag} | TCP中转: ${res3.diag}`;
      return false;
    }

    this.lastFailReason = res1.reason || 'ice_failed';
    this.lastFailDiag = res1.diag;
    return false;
  }

  _dialP2PAttempt(code, hostId, { relayMode = 'none', useRelay = false, timeoutMs = 5600, joinOpts = {} } = {}) {
    const mode = this._normalizeRelayMode(relayMode !== 'none' ? relayMode : useRelay);
    return new Promise(async (resolve) => {
      let settled = false;
      let retrying = false;
      let offerSent = false;
      let joinWaitTimer = 0;
      const sid = randId('s', 6);
      const queuedIce = [];
      const finish = (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(joinWaitTimer);
        this._joinRoomResolver = null;
        resolve(res);
      };

      const link = new P2PPeerLink({
        peerId: hostId,
        isInitiator: true,
        rtcConfig: this._buildRtcConfig(mode),
        onIce: (cand) => {
          const expanded = this._expandLocalIce(cand);
          if (!offerSent) {
            for (const c of expanded) queuedIce.push(c);
            return;
          }
          for (const c of expanded) {
            this.sigBus?.publish('ice', { cand: c, sid }, hostId);
          }
        },
        onRoute: (desc) => { this.routeLabel = desc; this.onRoomUpdate?.(this.room); },
        onOpen: () => {
          if (settled || retrying) return;
          this.connected = true;
          this.routeLabel = link.routeDesc;
          link.sendProbe();
          clearInterval(this._pingTimer);
          this._pingTimer = setInterval(() => link.sendProbe(), 450);
          link.sendCtrl({
            t: 'join',
            room: code,
            peerId: this.myId,
            clientToken: this.clientToken,
            rejoin: !!joinOpts.rejoin,
            team: joinOpts.keepTeam || undefined,
            name: (this.settings.name || (this.isTablet ? 'iPad玩家' : 'Mac玩家')).trim().slice(0, 14),
            device: this.isTablet ? 'ipad' : 'pc',
            knifeId: this.settings.knifeId,
            knifeFinish: this.settings.knifeFinish,
            weaponSkins: this.settings.weaponSkins,
          });
          this.saveSession({ roomCode: code, transport: 'p2p', role: 'client', inMatch: !!joinOpts.rejoin });
          this.onProgress?.('④ 即将进入房间…');
          this._joinRoomResolver = () => finish({ ok: true, diag: link.diagString(), reason: '' });
          joinWaitTimer = setTimeout(() => finish({ ok: true, diag: link.diagString(), reason: '' }), 3000);
        },
        onClose: () => {
          if (retrying) return;
          const diag = link.diagString();
          if (!settled) {
            finish({ ok: false, diag, reason: 'ice_failed', aborted: this.p2pRole !== 'client' || !this.sigBus });
            return;
          }
          if (!this._intentionalClose && !this._migrating && !this.reconnecting && this.room?.code && this.p2pRole === 'client') {
            this._beginAutoReconnect('连接中断');
            return;
          }
          if (this.reconnecting) return;
          const wasInMatch = this.game.netRole === 'client';
          if (this.clientLink === link) this._cleanupSocket();
          this.room = null;
          this.onRoomUpdate?.(null);
          if (wasInMatch) {
            this.game.netRole = 'offline';
            this._clearFlyMeshes();
            this.onMatchStop?.('与房主的连接已断开');
          }
        },
        onMessage: (msg) => {
          if (msg.t === '_udpPong') {
            this.pingMs = msg.rtt;
            this.jitterMs = msg.jitter;
            this.game.localPingMs = this.pingMs;
            if (this.game.local) this.game.local.pingMs = this.pingMs;
            return;
          }
          this._handleMessage(msg);
        },
      });
      link.sid = sid;
      this.clientLink = link;

      const timer = setTimeout(() => {
        if (!settled) {
          const diag = link.diagString();
          retrying = true;
          link.close(false);
          if (this.clientLink === link) this.clientLink = null;
          finish({ ok: false, diag, reason: 'ice_failed', aborted: this.p2pRole !== 'client' || !this.sigBus });
        }
      }, timeoutMs);

      try {
        const offer = await link.createOffer();
        if (settled || retrying || this.clientLink !== link) return;
        this.sigBus?.publish('offer', { sdp: offer, relay: mode !== 'none', relayMode: mode, sid }, hostId);
        offerSent = true;
        for (const c of queuedIce.splice(0)) {
          this.sigBus?.publish('ice', { cand: c, sid }, hostId);
        }
      } catch (err) {
        const diag = String(err?.message || err || 'createOffer failed');
        retrying = true;
        link.close(false);
        if (this.clientLink === link) this.clientLink = null;
        finish({ ok: false, diag, reason: 'offer_error', aborted: false });
      }
    });
  }

  async _onP2PSignal(env) {
    const { from, k, d } = env;

    // 探测响应
    if (k === 'hostHere' && this._hostProbeResolver) {
      if (this._ignoreHostId && from === this._ignoreHostId) return;
      if (d && (d.lanHttpsUrl || d.lanIps)) {
        this.lastHostHint = {
          lanHttpsUrl: String(d.lanHttpsUrl || ''),
          lanIps: Array.isArray(d.lanIps) ? d.lanIps : [],
        };
      }
      this._hostProbeResolver(from);
      return;
    }

    // 房主失联恢复防脑裂：若旧房主苏醒且当前无人连接自己，发现已有新迁移房主则主动退位加入
    if (k === 'hostHere' && this.p2pRole === 'host' && d?.migrated && from !== this.myId && this.hostPeers.size === 0 && !this._migrating && this.hostRoom?.code) {
      const code = this.hostRoom.code;
      const keepTeam = this.game.local?.team || '';
      const wasInMatch = this.game.netRole === 'host';
      this._migrating = true;
      this.hostRoom = null;
      clearInterval(this._pingTimer);
      if (wasInMatch) this.game.netRole = 'client';
      this._dialP2PHost(code, from, { rejoin: wasInMatch, keepTeam }).then(ok => {
        this._migrating = false;
        if (ok) {
          this._lastSnapSeq = 0;
          this._lastSnapRecvAt = performance.now();
          this._startHostStallWatchdog();
          this.onHostMigrated?.('client');
        }
      });
      return;
    }

    // 房主侧信令处理
    if (this.p2pRole === 'host' && this.hostRoom) {
      if (k === 'whoIsHost') {
        this.sigBus?.publish('hostHere', {
          hostId: this.myId,
          inMatch: this.hostRoom.inMatch,
          players: this.hostRoom.peers.size,
          ...this._hostLanHint(),
        }, from);
        return;
      }

      if (k === 'offer' && d?.sdp) {
        const old = this.hostPeers.get(from);
        if (old) old.close(false);

        const rawRelayMode = d.relayMode ? d.relayMode : (d.relay ? 'udp' : 'none');
        const hostRelayMode = (rawRelayMode !== 'none' && this.settings.relayFallback !== false && this._hasRelayServer())
          ? this._normalizeRelayMode(rawRelayMode)
          : 'none';
        const hostSid = String(d.sid || '');
        let answerSent = false;
        const queuedHostIce = [];

        const link = new P2PPeerLink({
          peerId: from,
          isInitiator: false,
          rtcConfig: this._buildRtcConfig(hostRelayMode),
          onIce: (cand) => {
            const expanded = this._expandLocalIce(cand);
            if (!answerSent) {
              for (const c of expanded) queuedHostIce.push(c);
              return;
            }
            for (const c of expanded) {
              this.sigBus?.publish('ice', { cand: c, sid: hostSid }, from);
            }
          },
          onRoute: (desc) => { this.routeLabel = desc; this.onRoomUpdate?.(this.room); },
          onOpen: () => {
            clearTimeout(link._staleTimer);
            link._staleTimer = 0;
            this.hostLastEvent = '';
            this.routeLabel = link.routeDesc;
            link.sendCtrl({ t: 'welcome', id: from });
            link.sendProbe();
          },
          onClose: () => {
            if (this.hostPeers.get(from) === link) {
              this.hostPeers.delete(from);
              this._p2pHostRemovePeer(from, !!link._voluntaryLeave);
            }
          },
          onMessage: (msg) => {
            if (msg.t === '_udpPong') {
              const rp = this.hostRoom?.peers.get(from);
              if (rp) { rp.pingMs = msg.rtt; rp.jitterMs = msg.jitter; }
              const gp = this.game.players.find(x => x.peerId === from);
              if (gp) gp.pingMs = msg.rtt;
              return;
            }
            this._p2pHostHandlePeerMsg(from, link, msg);
          },
        });
        link._staleTimer = setTimeout(() => {
          if (!link.opened && !link.closed && this.hostPeers.get(from) === link) {
            this.hostLastEvent = `有玩家尝试加入但打洞超时 (${link.diagString()})`;
            link.close(false);
            this.hostPeers.delete(from);
            this.onRoomUpdate?.(this.room);
          }
        }, 15000);
        link.sid = hostSid;
        this.hostPeers.set(from, link);
        try {
          const answer = await link.acceptOfferAndCreateAnswer(d.sdp);
          this.sigBus?.publish('answer', { sdp: answer, sid: hostSid }, from);
          answerSent = true;
          for (const c of queuedHostIce.splice(0)) {
            this.sigBus?.publish('ice', { cand: c, sid: hostSid }, from);
          }
          // 补灌 offer 到达前抢跑的客户端 ICE 候选（仅匹配当前 sid）
          const early = this._earlyHostIce?.get(from);
          if (early) {
            this._earlyHostIce.delete(from);
            for (const item of early.cands) {
              if (item.sid && hostSid && item.sid !== hostSid) continue;
              await link.addIce(item.cand);
            }
          }
        } catch {
          link.close(false);
          this.hostPeers.delete(from);
        }
        return;
      }

      if (k === 'ice' && d?.cand) {
        const link = this.hostPeers.get(from);
        const iceSid = String(d.sid || '');
        if (link) {
          if (iceSid && link.sid && iceSid !== link.sid) return;
          await link.addIce(d.cand);
        } else {
          // 缓存先于 offer 到达的早期 ICE 候选（最多 40 条，清理 20s 过期项）
          const now = Date.now();
          if (!this._earlyHostIce) this._earlyHostIce = new Map();
          for (const [pid, ent] of this._earlyHostIce) {
            if (now - ent.at > 20000) this._earlyHostIce.delete(pid);
          }
          let ent = this._earlyHostIce.get(from);
          if (!ent) { ent = { cands: [], at: now }; this._earlyHostIce.set(from, ent); }
          ent.at = now;
          if (ent.cands.length < 40) ent.cands.push({ cand: d.cand, sid: iceSid });
        }
        return;
      }
    }

    // 客机侧信令处理
    if (this.p2pRole === 'client' && this.clientLink && this.clientLink.peerId === from) {
      if (d?.sid && this.clientLink.sid && d.sid !== this.clientLink.sid) return;
      if (k === 'answer' && d?.sdp) {
        try { await this.clientLink.acceptAnswer(d.sdp); } catch { }
      } else if (k === 'ice' && d?.cand) {
        await this.clientLink.addIce(d.cand);
      }
    }
  }

  // ---------------- 免信令离线直连码（极端校园网防火墙屏蔽外部端口时微信/隔空投送一键复制直连） ----------------
  async createManualHostInvite(roomCode = '8866') {
    if (this.p2pRole !== 'host' || !this.hostRoom) {
      this.disconnect(false);
      this.transport = 'p2p';
      this._initP2PHostRoom(roomCode);
    }
    const guestId = randId('g', 6);
    if (this._manualPendingLink) this._manualPendingLink.close(false);
    const cands = [];
    const link = new P2PPeerLink({
      peerId: guestId,
      isInitiator: true,
      rtcConfig: this._buildRtcConfig(this.settings.relayFallback !== false),
      onIce: (c) => {
        for (const item of this._expandLocalIce(c)) cands.push(item);
      },
      onRoute: (desc) => { this.routeLabel = desc; this.onRoomUpdate?.(this.room); },
      onOpen: () => {
        this._manualPendingLink = null;
        this.hostPeers.set(guestId, link);
        this.routeLabel = link.routeDesc;
        link.sendCtrl({ t: 'welcome', id: guestId });
        link.sendProbe();
      },
      onClose: () => {
        if (this.hostPeers.get(guestId) === link) {
          this.hostPeers.delete(guestId);
          this._p2pHostRemovePeer(guestId);
        }
      },
      onMessage: (msg) => {
        if (msg.t === '_udpPong') {
          const rp = this.hostRoom?.peers.get(guestId);
          if (rp) { rp.pingMs = msg.rtt; rp.jitterMs = msg.jitter; }
          return;
        }
        this._p2pHostHandlePeerMsg(guestId, link, msg);
      },
    });
    this._manualPendingLink = link;
    const offer = await link.createOffer();
    await new Promise(r => setTimeout(r, 850));
    return btoa(unescape(encodeURIComponent(JSON.stringify({
      r: this.hostRoom.code,
      h: this.myId,
      g: guestId,
      s: link.pc.localDescription || offer,
      c: cands.slice(0, 16),
    }))));
  }

  async acceptManualHostInvite(inviteCode) {
    const raw = JSON.parse(decodeURIComponent(escape(atob(inviteCode.trim()))));
    this.disconnect(false);
    this.transport = 'p2p';
    this.p2pRole = 'client';
    this.myId = raw.g || this.myId;
    const cands = [];
    const link = new P2PPeerLink({
      peerId: raw.h,
      isInitiator: false,
      rtcConfig: this._buildRtcConfig(this.settings.relayFallback !== false),
      onIce: (c) => {
        for (const item of this._expandLocalIce(c)) cands.push(item);
      },
      onRoute: (desc) => { this.routeLabel = desc; this.onRoomUpdate?.(this.room); },
      onOpen: () => {
        this.connected = true;
        this.routeLabel = link.routeDesc;
        link.sendProbe();
        clearInterval(this._pingTimer);
        this._pingTimer = setInterval(() => link.sendProbe(), 450);
        link.sendCtrl({
          t: 'join',
          room: raw.r || '8866',
          name: (this.settings.name || (this.isTablet ? 'iPad玩家' : 'Mac玩家')).trim().slice(0, 14),
          device: this.isTablet ? 'ipad' : 'pc',
          knifeId: this.settings.knifeId,
          knifeFinish: this.settings.knifeFinish,
          weaponSkins: this.settings.weaponSkins,
        });
      },
      onClose: () => {
        this._cleanupSocket();
        this.room = null;
        this.onRoomUpdate?.(null);
      },
      onMessage: (msg) => {
        if (msg.t === '_udpPong') {
          this.pingMs = msg.rtt;
          this.jitterMs = msg.jitter;
          return;
        }
        this._handleMessage(msg);
      },
    });
    this.clientLink = link;
    const answer = await link.acceptOfferAndCreateAnswer(raw.s);
    for (const c of (raw.c || [])) await link.addIce(c);
    await new Promise(r => setTimeout(r, 850));
    return btoa(unescape(encodeURIComponent(JSON.stringify({
      s: link.pc.localDescription || answer,
      c: cands.slice(0, 16),
    }))));
  }

  async finalizeManualGuestAnswer(answerCode) {
    if (!this._manualPendingLink) return false;
    const raw = JSON.parse(decodeURIComponent(escape(atob(answerCode.trim()))));
    await this._manualPendingLink.acceptAnswer(raw.s);
    for (const c of (raw.c || [])) await this._manualPendingLink.addIce(c);
    return true;
  }

  // ---------------- P2P 房主端权威房间状态机 ----------------
  _applyHostRoomPreset(mode) {
    const rm = this.hostRoom;
    if (!rm) return;
    const c = rm.config;
    c.mode = mode;
    if (mode === '1v1') {
      c.autoFill5v5 = false;
      c.botsCT = 0;
      c.botsT = 0;
    } else if (mode === '1vN') {
      c.autoFill5v5 = false;
      const hostPeer = rm.peers.get(this.myId);
      const hostTeam = hostPeer?.team === 'T' ? 'T' : 'CT';
      const otherTeam = hostTeam === 'CT' ? 'T' : 'CT';
      const otherHumans = [...rm.peers.values()].filter(p => p.team === otherTeam).length;
      c[hostTeam === 'CT' ? 'botsCT' : 'botsT'] = 0;
      c[otherTeam === 'CT' ? 'botsCT' : 'botsT'] = Math.max(0, 3 - otherHumans);
    } else if (mode === '5v5') {
      c.autoFill5v5 = true;
      const hCT = [...rm.peers.values()].filter(p => p.team === 'CT').length;
      const hT = [...rm.peers.values()].filter(p => p.team === 'T').length;
      c.botsCT = Math.max(0, 5 - hCT);
      c.botsT = Math.max(0, 5 - hT);
    } else {
      c.autoFill5v5 = false;
    }
  }

  _rebalanceHostRoomBots() {
    const rm = this.hostRoom;
    if (!rm) return;
    if (rm.config.mode === '5v5' || rm.config.autoFill5v5) this._applyHostRoomPreset('5v5');
    else if (rm.config.mode === '1v1') this._applyHostRoomPreset('1v1');
  }

  _serializeHostRoom() {
    const rm = this.hostRoom;
    if (!rm) return null;
    return {
      code: rm.code,
      hostId: rm.hostId,
      inMatch: rm.inMatch,
      config: { ...rm.config },
      peers: [...rm.peers.values()].map(p => ({ ...p })),
    };
  }

  _syncP2PHostRoom(notifyUI = true) {
    const snap = this._serializeHostRoom();
    if (!snap) return;
    this.room = snap;
    const raw = JSON.stringify({ t: 'room', room: snap });
    for (const link of this.hostPeers.values()) link.sendCtrlRaw(raw);
    if (notifyUI) this.onRoomUpdate?.(this.room);
  }

  _clearAllDisconnectedSeats(removeEntities = false) {
    for (const [token, seat] of this.disconnectedSeats) {
      clearTimeout(seat.timer);
      if (removeEntities && this.game.netRole === 'host') {
        const idx = this.game.players.findIndex(p => p.id === seat.playerId || p.clientToken === token);
        if (idx >= 0) {
          const gp = this.game.players[idx];
          if (gp.model) this.game.scene.remove(gp.model.root);
          this.game.players.splice(idx, 1);
        }
      }
    }
    this.disconnectedSeats.clear();
  }

  _holdDisconnectedSeatOnHost(peerId, clientToken) {
    const g = this.game;
    const token = String(clientToken || peerId || '');
    const gp = g.players.find(p => !p.isBot && (p.peerId === peerId || (token && p.clientToken === token)));
    if (!gp) return false;
    this.remoteInputs.delete(peerId);
    gp.disconnected = true;
    gp.pingMs = 0;
    if (gp.inv.c4) g.dropBomb(gp);
    if (this.hostRoom?.peers.has(peerId)) {
      const rp = this.hostRoom.peers.get(peerId);
      rp.disconnected = true;
      rp.pingMs = 0;
    }
    const existing = this.disconnectedSeats.get(token);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => this._finalizeDisconnectedSeat(token), DISCONNECT_GRACE_MS);
    this.disconnectedSeats.set(token, {
      peerId,
      clientToken: token,
      playerId: gp.id,
      timer,
      disconnectedAt: Date.now(),
    });
    const note = `⚠ ${gp.name} 连接中断，已保留席位 2 分钟等待重连`;
    g.hud?.message(note, 3.0, true);
    this.emitEvent({ kind: 'toast', text: note, dur: 3.0, important: true });
    this._metaDirty = true;
    if (this.transport === 'p2p' && this.hostRoom) this._syncP2PHostRoom(true);
    return true;
  }

  _finalizeDisconnectedSeat(token) {
    const seat = this.disconnectedSeats.get(token);
    if (!seat) return;
    clearTimeout(seat.timer);
    this.disconnectedSeats.delete(token);
    const g = this.game;
    if (this.hostRoom?.peers.has(seat.peerId)) {
      this.hostRoom.peers.delete(seat.peerId);
      this._rebalanceHostRoomBots();
      this._syncP2PHostRoom(true);
    }
    const idx = g.players.findIndex(p => p.id === seat.playerId || p.clientToken === token);
    if (idx >= 0) {
      const p = g.players[idx];
      if (p.inv.c4) g.dropBomb(p);
      if (p.model) g.scene.remove(p.model.root);
      g.players.splice(idx, 1);
      const note = `${p.name} 重连超时，已移出对局`;
      g.hud?.message(note, 2.4);
      this.emitEvent({ kind: 'toast', text: note, dur: 2.4 });
      this._metaDirty = true;
      g.checkRoundEnd();
    }
  }

  _p2pHostRemovePeer(peerId, voluntary = false) {
    const rm = this.hostRoom;
    if (!rm) return;
    const peer = rm.peers.get(peerId);
    const token = peer?.clientToken || peerId;
    if (this.game.netRole === 'host' && rm.inMatch && !voluntary) {
      if (this._holdDisconnectedSeatOnHost(peerId, token)) return;
    }
    if (this.disconnectedSeats.has(token)) {
      clearTimeout(this.disconnectedSeats.get(token).timer);
      this.disconnectedSeats.delete(token);
    }
    if (!rm.peers.has(peerId)) return;
    rm.peers.delete(peerId);
    this._rebalanceHostRoomBots();
    this._metaDirty = true;
    this._syncP2PHostRoom(true);
    this._handleMessage({ t: 'peerLeft', peerId, clientToken: token, voluntary: true, hostChanged: false });
  }

  _rebindOrHotJoinHumanOnHost(peer) {
    const g = this.game;
    const token = String(peer.clientToken || peer.id || '');
    const seat = token ? this.disconnectedSeats.get(token) : null;
    const existing = seat
      ? g.players.find(p => !p.isBot && (p.id === seat.playerId || p.clientToken === token))
      : g.players.find(p => !p.isBot && (p.clientToken === token || p.peerId === peer.id));
    if (existing) {
      const oldPeerId = existing.peerId;
      if (seat) {
        clearTimeout(seat.timer);
        this.disconnectedSeats.delete(token);
      }
      if (oldPeerId && oldPeerId !== peer.id) {
        this.remoteInputs.delete(oldPeerId);
        if (this.hostRoom?.peers.has(oldPeerId)) this.hostRoom.peers.delete(oldPeerId);
      }
      peer.team = existing.team;
      existing.peerId = peer.id;
      existing.clientToken = token;
      existing.disconnected = false;
      existing.isRemote = true;
      existing.pingMs = peer.pingMs || 8;
      if (peer.name) existing.name = peer.name;
      if (WEAPONS[peer.knifeId]?.slot === 'knife') existing.knifeId = peer.knifeId;
      if (peer.knifeFinish) existing.knifeFinish = peer.knifeFinish;
      if (peer.weaponSkins) Object.assign(existing.weaponSkins, peer.weaponSkins);
      existing._forceReconcile = true;
      if (this.hostRoom) {
        const rp = this.hostRoom.peers.get(peer.id);
        if (rp) { rp.team = existing.team; rp.disconnected = false; }
      }
      const note = `✅ ${existing.name} 已重连回到对局`;
      g.hud?.message(note, 2.8, true);
      this.emitEvent({ kind: 'toast', text: note, dur: 2.8, important: true });
      this._metaDirty = true;
      if (this.transport === 'p2p' && this.hostRoom) this._syncP2PHostRoom(true);
      this._broadcastMeta();
      this._broadcastFastSnapshot();
      this.syncRemotePurchases(existing);
      return true;
    }
    this._hotJoinHumanOnHost(peer);
    return false;
  }

  _p2pHostHandlePeerMsg(peerId, link, msg) {
    const rm = this.hostRoom;
    if (!rm || !msg) return;

    switch (msg.t) {
      case 'join': {
        const token = String(msg.clientToken || peerId).trim().slice(0, 32) || peerId;
        const ctN = [...rm.peers.values()].filter(p => p.team === 'CT').length;
        const tN = [...rm.peers.values()].filter(p => p.team === 'T').length;
        const existingPlayer = this.game.netRole === 'host'
          ? this.game.players.find(p => !p.isBot && (p.clientToken === token || p.peerId === peerId))
          : null;
        const peer = {
          id: peerId,
          clientToken: token,
          disconnected: false,
          name: String(msg.name || '跨网玩家').trim().slice(0, 14) || '跨网玩家',
          team: existingPlayer ? existingPlayer.team : ((msg.team === 'CT' || msg.team === 'T' || msg.team === 'SPEC') ? msg.team : (ctN <= tN ? 'CT' : 'T')),
          isHost: false,
          pingMs: link.pingMs || 8,
          jitterMs: link.jitterMs || 1,
          device: msg.device === 'ipad' ? 'ipad' : 'pc',
          knifeId: msg.knifeId || 'karambit',
          knifeFinish: msg.knifeFinish || 'fade',
          weaponSkins: { ...DEFAULT_WEAPON_SKINS, ...(msg.weaponSkins || {}) },
        };
        if (this._migExpectedPeers) this._migExpectedPeers.delete(peerId);
        rm.peers.set(peerId, peer);
        this._rebalanceHostRoomBots();
        this._metaDirty = true;
        this._syncP2PHostRoom(true);
        if (this.game.netRole === 'host') {
          const rebound = this._rebindOrHotJoinHumanOnHost(peer);
          if (!rebound) {
            this._broadcastMeta();
            this._broadcastFastSnapshot();
          }
        }
        break;
      }

      case 'leave':
        link._voluntaryLeave = true;
        link.close(true);
        break;

      case 'team': {
        const p = rm.peers.get(peerId);
        if (p && (msg.team === 'CT' || msg.team === 'T' || msg.team === 'SPEC')) {
          p.team = msg.team;
          this._rebalanceHostRoomBots();
          this._metaDirty = true;
          this._syncP2PHostRoom(true);
          this._handleMessage({ t: 'peerTeam', peerId, team: msg.team });
        }
        break;
      }

      case 'loadout': {
        const p = rm.peers.get(peerId);
        if (p) {
          if (msg.name) p.name = String(msg.name).trim().slice(0, 14) || p.name;
          if (msg.knifeId) p.knifeId = msg.knifeId;
          if (msg.knifeFinish) p.knifeFinish = msg.knifeFinish;
          if (msg.weaponSkins) p.weaponSkins = { ...p.weaponSkins, ...msg.weaponSkins };
          const gp = this.game.players.find(x => x.peerId === peerId);
          if (gp) gp.name = p.name;
          this._metaDirty = true;
          this._syncP2PHostRoom(true);
        }
        break;
      }

      case 'cmd':
        msg.from = peerId;
        msg.ping = msg.pg || link.pingMs;
        this._handleMessage(msg);
        break;

      case 'act':
        msg.from = peerId;
        this._handleMessage(msg);
        this._metaDirty = true;
        break;
    }
  }

  // ======================================================================
  //  B. 备用局域网 / 云服务器 WebSocket 模式（保留 100% 兼容）
  // ======================================================================
  connectWS(roomCode = 'SAND-1', initMode = '') {
    const gen = (this.connGen = (this.connGen || 0) + 1);
    this._intentionalClose = false;
    this.disconnect(false);
    this._intentionalClose = false;
    this.connGen = gen;
    this.transport = 'ws';
    return this._connectWSInternal(roomCode, initMode, {});
  }

  _connectWSInternal(roomCode = 'SAND-1', initMode = '', joinOpts = {}) {
    const url = this.defaultWsUrl();
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      let ws;
      try { ws = new WebSocket(url); } catch { done(false); return; }
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) { try { ws.close(); } catch { } done(false); }
      }, 3500);

      ws.onopen = () => {
        clearTimeout(timeout);
        this.connected = true;
        this.routeLabel = '同网连接';
        this._sendWsPing();
        clearInterval(this._pingTimer);
        this._pingTimer = setInterval(() => this._sendWsPing(), 1000);
        this.send({
          t: 'join',
          room: roomCode,
          initMode,
          clientToken: this.clientToken,
          rejoin: !!joinOpts.rejoin,
          team: joinOpts.keepTeam || undefined,
          name: this.settings.name || (this.isTablet ? 'iPad玩家' : 'Mac玩家'),
          device: this.isTablet ? 'ipad' : 'pc',
          knifeId: this.settings.knifeId,
          knifeFinish: this.settings.knifeFinish,
          weaponSkins: this.settings.weaponSkins,
        });
        this.saveSession({ roomCode, transport: 'ws', inMatch: !!joinOpts.rejoin });
        done(true);
      };

      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        this._handleMessage(msg);
      };

      ws.onclose = () => {
        clearTimeout(timeout);
        const wasMe = this.ws === ws;
        if (!wasMe) { done(false); return; }
        const hadRoom = !!this.room?.code;
        const wasClient = this.game.netRole === 'client';
        this._cleanupSocket();
        done(false);
        if (!this._intentionalClose && !this.reconnecting && hadRoom && wasClient) {
          this._beginAutoReconnect('服务器连接中断');
          return;
        }
        if (!this.reconnecting) this.onRoomUpdate?.(null);
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        done(false);
      };
    });
  }

  disconnect(leaveMatch = true) {
    this._intentionalClose = true;
    this._migrating = false;
    this._stopAutoReconnect(true);
    this._clearAllDisconnectedSeats(false);
    clearTimeout(this._migCleanupTimer);
    this._migCleanupTimer = 0;
    this._migExpectedPeers = null;
    if (this.ws) {
      try { if (this.connected) this.ws.send(JSON.stringify({ t: 'leave' })); } catch { }
      try { this.ws.close(); } catch { }
    }
    if (this.clientLink) {
      try { this.clientLink.sendCtrl({ t: 'leave' }); } catch { }
      this.clientLink.close(false);
    }
    for (const link of this.hostPeers.values()) link.close(false);
    this.hostPeers.clear();
    if (this._earlyHostIce) this._earlyHostIce.clear();
    if (this._manualPendingLink) { this._manualPendingLink.close(false); this._manualPendingLink = null; }
    if (this.sigBus) { this.sigBus.close(); this.sigBus = null; }
    this.activeBrokers = [];
    this._hostProbeResolver = null;
    this._joinRoomResolver = null;
    this._cleanupSocket();
    this.room = null;
    this.hostRoom = null;
    this.p2pRole = '';
    if (leaveMatch) {
      this.clearSession();
      this.game.netRole = 'offline';
      this.clientMeta.clear();
      this._clearFlyMeshes();
    }
  }

  _cleanupSocket() {
    clearInterval(this._pingTimer);
    clearInterval(this._hostAnnounceTimer);
    clearInterval(this._hostWatchTimer);
    this._pingTimer = 0;
    this._hostAnnounceTimer = 0;
    this._hostWatchTimer = 0;
    this.connected = false;
    this.ws = null;
    this.clientLink = null;
  }

  // 控制面可靠发送（自动适配 P2P ctrl 通道 或 WS）
  send(obj, preferUdp = false) {
    if (this.transport === 'p2p') {
      if (this.p2pRole === 'host') {
        if (obj.t === 'stopMatch') { this.hostStopMatch(); return; }
        const target = obj.to ? this.hostPeers.get(obj.to) : null;
        if (target) {
          preferUdp ? target.sendUdp(obj) : target.sendCtrl(obj);
        } else {
          const raw = JSON.stringify(obj);
          for (const link of this.hostPeers.values()) {
            preferUdp ? link.sendUdpRaw(raw) : link.sendCtrlRaw(raw);
          }
        }
        return;
      }
      if (this.p2pRole === 'client' && this.clientLink) {
        preferUdp ? this.clientLink.sendUdp(obj) : this.clientLink.sendCtrl(obj);
        return;
      }
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (preferUdp && this.ws.bufferedAmount > 32768) return;
      this.ws.send(JSON.stringify(obj));
    }
  }

  _sendWsPing() {
    this.send({ t: 'ping', c: +(performance.now().toFixed(2)), lastRtt: this.pingMs });
  }

  isHost() {
    if (this.transport === 'p2p' && this.p2pRole === 'host') return true;
    return !!(this.room && this.myId && this.room.hostId === this.myId);
  }

  hudBadgeText() {
    if (!this.connected || !this.room) return '';
    const modeLbl = { '1v1': '1v1单挑', '1vN': '1v多', '5v5': '5v5竞技', 'custom': '自定义联机' }[this.room.config?.mode] || '联机';
    const routeTag = this.transport === 'ws' ? '' : (/中转/.test(this.routeLabel || '') ? '中转 ' : /直连/.test(this.routeLabel || '') ? '直连 ' : '');
    const jit = this.jitterMs > 0 ? ` ±${this.jitterMs}ms` : '';
    return `${modeLbl} · ${routeTag}${this.pingMs}ms${jit}`;
  }

  setTeam(team) {
    if (this.transport === 'p2p' && this.p2pRole === 'host' && this.hostRoom) {
      const me = this.hostRoom.peers.get(this.myId);
      if (me && (team === 'CT' || team === 'T' || team === 'SPEC')) {
        me.team = team;
        this._rebalanceHostRoomBots();
        this._metaDirty = true;
        this._syncP2PHostRoom(true);
        this._handleMessage({ t: 'peerTeam', peerId: this.myId, team });
      }
      return;
    }
    this.send({ t: 'team', team });
  }

  setConfig(patch) {
    if (this.transport === 'p2p' && this.p2pRole === 'host' && this.hostRoom) {
      const c = this.hostRoom.config;
      if (patch.mode && patch.mode !== c.mode) this._applyHostRoomPreset(patch.mode);
      if (typeof patch.botsCT === 'number') { c.botsCT = Math.max(0, Math.min(6, patch.botsCT | 0)); c.mode = 'custom'; c.autoFill5v5 = false; }
      if (typeof patch.botsT === 'number') { c.botsT = Math.max(0, Math.min(6, patch.botsT | 0)); c.mode = 'custom'; c.autoFill5v5 = false; }
      if (patch.difficulty && ['easy', 'normal', 'hard', 'master', 'expert'].includes(patch.difficulty)) c.difficulty = patch.difficulty;
      if (typeof patch.startMoney === 'number') c.startMoney = patch.startMoney;
      if (typeof patch.winRounds === 'number') c.winRounds = Math.max(1, Math.min(50, Math.floor(patch.winRounds)));
      if (Array.isArray(patch.aimWeapons)) c.aimWeapons = normalizeAimWeapons(patch.aimWeapons);
      if (patch.mapId === 'sandline' || patch.mapId === 'mirage' || patch.mapId === 'redline') c.mapId = patch.mapId;
      this._syncP2PHostRoom(true);
      return;
    }
    this.send({ t: 'config', ...patch });
  }

  syncLoadout() {
    if (this.transport === 'p2p' && this.p2pRole === 'host' && this.hostRoom) {
      const me = this.hostRoom.peers.get(this.myId);
      if (me) {
        me.name = (this.settings.name || me.name).trim().slice(0, 14) || me.name;
        me.knifeId = this.settings.knifeId;
        me.knifeFinish = this.settings.knifeFinish;
        me.weaponSkins = { ...DEFAULT_WEAPON_SKINS, ...(this.settings.weaponSkins || {}) };
        if (this.game.local) this.game.local.name = me.name;
        this._metaDirty = true;
        this._syncP2PHostRoom(true);
      }
      return;
    }
    this.send({
      t: 'loadout',
      name: this.settings.name,
      knifeId: this.settings.knifeId,
      knifeFinish: this.settings.knifeFinish,
      weaponSkins: this.settings.weaponSkins,
    });
    if (this.game.netRole === 'client') {
      this.sendAction({
        kind: 'skins',
        knifeId: this.settings.knifeId,
        knifeFinish: this.settings.knifeFinish,
        weaponSkins: this.settings.weaponSkins,
      });
    }
  }

  // 房主启动联机对局
  hostStartMatch() {
    if (!this.room || !this.isHost()) return;
    if (this.transport === 'p2p' && this.hostRoom) {
      this.hostRoom.inMatch = true;
      this._syncP2PHostRoom(false);
    }
    const cfg = this.room.config;
    const isAim = cfg.mapId === 'redline';
    const aimWeapons = normalizeAimWeapons(cfg.aimWeapons);
    let botsCT = cfg.botsCT;
    let botsT = cfg.botsT;
    if (isAim) {
      const activePeers = this.room.peers.filter(p => p.team === 'CT' || p.team === 'T');
      if (cfg.mode === '1v1' && activePeers.length === 2 && activePeers[0].team === activePeers[1].team) {
        activePeers[1].team = activePeers[0].team === 'CT' ? 'T' : 'CT';
      }
      if (Math.random() < 0.5) {
        for (const p of activePeers) p.team = p.team === 'CT' ? 'T' : 'CT';
        const tmp = botsCT; botsCT = botsT; botsT = tmp;
      }
      if (this.transport === 'p2p' && this.hostRoom) {
        for (const p of activePeers) {
          const hp = this.hostRoom.peers.get(p.id);
          if (hp) hp.team = p.team;
        }
        this._syncP2PHostRoom(false);
      }
    }
    const humans = this.room.peers.map(p => ({
      peerId: p.id,
      clientToken: p.clientToken || p.id,
      name: p.name,
      team: p.team,
      isLocal: p.id === this.myId,
      pingMs: p.pingMs || 1,
      knifeId: p.knifeId,
      knifeFinish: p.knifeFinish,
      weaponSkins: p.weaponSkins,
    }));
    this._clearAllDisconnectedSeats(false);
    this.remoteInputs.clear();
    this._snapSeq = 0;
    this._metaDirty = true;
    this.game.startCustomMatch({
      role: 'host',
      humans,
      botsCT,
      botsT,
      difficulty: cfg.difficulty || 'normal',
      startMoney: cfg.startMoney || 800,
      winRounds: cfg.winRounds || (isAim ? 9 : 13),
      mapId: cfg.mapId || 'sandline',
      aimWeapons,
      characterStyle: this.settings.characterStyle,
    });
    if (this.transport === 'p2p') {
      this.send({ t: 'matchStarted', room: this.room });
    } else {
      this.send({ t: 'startMatch' });
    }
    this.saveSession({ inMatch: true, role: 'host' });
    this.onMatchStart?.('host');
    this._broadcastMeta();
    this._broadcastFastSnapshot();
  }

  hostStopMatch() {
    this._clearAllDisconnectedSeats(false);
    if (this.transport === 'p2p' && this.hostRoom) {
      this.hostRoom.inMatch = false;
      this._syncP2PHostRoom(true);
      this.send({ t: 'matchStopped' });
    } else {
      this.send({ t: 'stopMatch' });
    }
    this.saveSession({ inMatch: false, role: 'host' });
  }

  _resetClientNetClock() {
    this._srvClockOff = null;
    this._estServerTime = 0;
    this._lastSnapSrvT = 0;
    this._lastSnapRecvMs = 0;
    this._snapInterval = 1 / 60;
    this._snapJitter = 0.005;
    this._snapJitterPeak = 0.008;
    this._jitHead = 0;
    this._jitCount = 0;
    this._jitRing.fill(0);
    this._extrapBoost = 0;
    this._extrapRate = 0;
    this.extrapPct = 0;
    this.snapHz = 0;
    this.interpDelay = 0.032;
    this._playerById.clear();
  }

  _clientEnterMatch(rm) {
    const cfg = rm.config;
    const humans = rm.peers.map(p => ({
      peerId: p.id,
      name: p.name,
      team: p.team,
      isLocal: p.id === this.myId,
      pingMs: p.pingMs || 1,
      knifeId: p.knifeId,
      knifeFinish: p.knifeFinish,
      weaponSkins: p.weaponSkins,
    }));
    this._lastSnapSeq = 0;
    this._lastSnapRecvAt = performance.now();
    this._resetClientNetClock();
    this.clientMeta.clear();
    this._clearFlyMeshes();
    this.game.startCustomMatch({
      role: 'client',
      humans,
      botsCT: cfg.botsCT,
      botsT: cfg.botsT,
      difficulty: cfg.difficulty || 'normal',
      startMoney: cfg.startMoney || 800,
      winRounds: cfg.winRounds || (cfg.mapId === 'redline' ? 9 : 13),
      mapId: cfg.mapId || 'sandline',
      aimWeapons: normalizeAimWeapons(cfg.aimWeapons),
      characterStyle: this.settings.characterStyle,
    });
    this._startHostStallWatchdog();
    this.onMatchStart?.('client');
  }

  // ---------------- 消息分发（兼容 P2P 双通道 与 WebSocket） ----------------
  _handleMessage(msg) {
    switch (msg.t) {
      case 'welcome':
        this.myId = msg.id;
        if (msg.version) this.onVersion?.(msg.version);
        break;

      case 'pong': {
        const rtt = Math.max(1, Math.round(performance.now() - msg.c));
        const diff = Math.abs(rtt - this.pingMs);
        this.jitterMs = Math.max(0, Math.round(this.jitterMs * 0.7 + diff * 0.3));
        this.pingMs = this.pingMs <= 1 ? rtt : Math.round(this.pingMs * 0.65 + rtt * 0.35);
        this.game.localPingMs = this.pingMs;
        if (this.game.local) this.game.local.pingMs = this.pingMs;
        if (msg.v) this.onVersion?.(msg.v);
        break;
      }

      case 'room': {
        this.room = msg.room;
        if (this._joinRoomResolver) {
          const r = this._joinRoomResolver;
          this._joinRoomResolver = null;
          r();
        }
        if (this.room?.peers) {
          for (const rp of this.room.peers) {
            const gp = this.game.players.find(x => x.peerId === rp.id);
            if (gp) gp.pingMs = rp.id === this.myId ? this.pingMs : (rp.pingMs || 1);
          }
        }
        this.onRoomUpdate?.(this.room);
        if (this.room.inMatch && !this.isHost() && this.game.netRole !== 'client' && !this._migrating) {
          this._clientEnterMatch(this.room);
        }
        break;
      }

      case 'peerJoined': {
        if (this.game.netRole === 'host' && msg.peer) {
          this._rebindOrHotJoinHumanOnHost(msg.peer);
          this._metaDirty = true;
        }
        break;
      }

      case 'peerLeft': {
        if (this.game.netRole === 'host' && msg.peerId) {
          const token = String(msg.clientToken || msg.peerId);
          if (!msg.voluntary && this._holdDisconnectedSeatOnHost(msg.peerId, token)) {
            break;
          }
          if (this.disconnectedSeats.has(token)) {
            clearTimeout(this.disconnectedSeats.get(token).timer);
            this.disconnectedSeats.delete(token);
          }
          this.remoteInputs.delete(msg.peerId);
          const idx = this.game.players.findIndex(p => p.peerId === msg.peerId);
          if (idx >= 0) {
            const p = this.game.players[idx];
            if (p.inv.c4) this.game.dropBomb(p);
            if (p.model) this.game.scene.remove(p.model.root);
            this.game.players.splice(idx, 1);
            this._metaDirty = true;
            this.game.checkRoundEnd();
          }
        } else if (msg.hostChanged && this.game.netRole === 'client') {
          const g = this.game;
          // 先移除离线原房主实体
          if (msg.peerId) {
            const oldIdx = g.players.findIndex(p => p.peerId === msg.peerId);
            if (oldIdx >= 0) {
              const oldP = g.players[oldIdx];
              if (oldP.inv.c4) g.dropBomb(oldP);
              if (oldP.model) { g.scene.remove(oldP.model.root); oldP.model.dispose?.(); }
              g.players.splice(oldIdx, 1);
            }
          }
          if (msg.newHostId === this.myId) {
            // WS 模式无缝接管房主：保留比分/回合/位置/装备，为人机重新挂载 BotBrain
            g.netRole = 'host';
            for (const p of g.players) {
              if (p.peerId === this.myId) { p.isRemote = false; g.local = p; }
              else if (p.isBot) {
                p.isRemote = false;
                if (!p.brain) p.brain = new BotBrain(g, p, g.difficulty || this.room?.config?.difficulty || 'normal');
              } else {
                p.isRemote = true;
              }
            }
            if (!g.teamAI.T.plan) g.teamAI.T.newRound();
            if (!g.teamAI.CT.plan) g.teamAI.CT.newRound();
            this.remoteInputs.clear();
            this._snapSeq = 0;
            this._metaDirty = true;
            g.hud?.message('原房主已离线，你已自动接管房主继续对局', 3.2, true);
            g.checkRoundEnd();
            this.onHostMigrated?.('host');
            this._broadcastMeta();
            this._broadcastFastSnapshot();
          } else {
            this._lastSnapSeq = 0;
            this._lastSnapRecvAt = performance.now();
            this._resetClientNetClock();
            g.hud?.message('房主已自动切换，对局继续', 2.4, true);
            this.onHostMigrated?.('client');
          }
        }
        break;
      }

      case 'peerTeam': {
        if (this.game.netRole === 'host') {
          const p = this.game.players.find(x => x.peerId === msg.peerId);
          if (p && p.team !== msg.team && (msg.team === 'CT' || msg.team === 'T' || msg.team === 'SPEC')) {
            if (p.inv.c4) this.game.dropBomb(p);
            p.team = msg.team;
            p.standingOn = null; p.stackDepth = 0;
            this.game.makeModel(p);
            if (msg.team === 'SPEC') {
              p.alive = false;
              p.health = 0;
            } else if (this.game.phase === 'freeze') {
              p.resetInventory();
              const idx = this.game.players.filter(x => x.team === p.team && x !== p).length % 5;
              const sp = this.game.map.spawns[p.team][idx].clone();
              sp.y = this.game.map.groundAt(sp.x, sp.z) + 0.1;
              p.spawn(sp, p.team === 'T' ? 0 : Math.PI);
              rescuePlayerFromSolid(p, this.game.world, this.game.map);
            } else {
              p.alive = false;
              p.health = 0;
            }
            this.game.checkRoundEnd();
            this._metaDirty = true;
            this._broadcastMeta();
            this._broadcastFastSnapshot();
          }
        }
        break;
      }

      case 'matchStarted':
        this.room = msg.room;
        if (!this.isHost() && this.game.netRole !== 'client' && !this._migrating) this._clientEnterMatch(msg.room);
        break;

      case 'matchStopped':
        if (this.game.netRole === 'client') {
          this.game.netRole = 'offline';
          this._clearFlyMeshes();
          this.onMatchStop?.();
        }
        break;

      case 'cmd':
        if (this.game.netRole === 'host' && msg.from) {
          const st = this.remoteInputs.get(msg.from) || { a1Pulse: 0, a2Pulse: 0, jPulse: 0, lastSeq: 0, seenA1s: undefined, seenA2s: undefined, seenJs: undefined };
          // 无序 UDP 乱序旧包过滤：只接受更新序列号的输入帧
          if (msg.q && st.lastSeq && msg.q <= st.lastSeq) break;
          if (msg.q) st.lastSeq = msg.q;

          // 单调边沿序列号抗丢包机制：即便前 1~2 个 UDP 包在 5G/Wi-Fi 空中丢失，只要后续任意一帧送达即可精确恢复单点开火/开镜/起跳脉冲！
          if (typeof msg.a1s === 'number') {
            if (st.seenA1s === undefined) st.seenA1s = msg.a1s - (msg.a1p ? 1 : 0);
            if (msg.a1s > st.seenA1s) {
              st.a1Pulse = Math.min(4, (st.a1Pulse || 0) + (msg.a1s - st.seenA1s));
              st.seenA1s = msg.a1s;
            }
          } else if (msg.a1p) {
            st.a1Pulse = (st.a1Pulse || 0) + msg.a1p;
          }

          if (typeof msg.a2s === 'number') {
            if (st.seenA2s === undefined) st.seenA2s = msg.a2s - (msg.a2p ? 1 : 0);
            if (msg.a2s > st.seenA2s) {
              st.a2Pulse = Math.min(4, (st.a2Pulse || 0) + (msg.a2s - st.seenA2s));
              st.seenA2s = msg.a2s;
            }
          } else if (msg.a2p) {
            st.a2Pulse = (st.a2Pulse || 0) + msg.a2p;
          }

          if (typeof msg.js === 'number') {
            if (st.seenJs === undefined) st.seenJs = msg.js;
            if (msg.js > st.seenJs) {
              st.jPulse = Math.min(2, (st.jPulse || 0) + (msg.js - st.seenJs));
              st.seenJs = msg.js;
            }
          }

          st.pkt = msg;
          this.remoteInputs.set(msg.from, st);
          const gp = this.game.players.find(x => x.peerId === msg.from);
          if (gp) {
            if (msg.ping || msg.pg) gp.pingMs = msg.ping || msg.pg;
            gp.interpMs = typeof msg.it === 'number' ? Math.max(0, Math.min(120, msg.it)) : 0;
          }
        }
        break;

      case 'act':
        if (this.game.netRole === 'host' && msg.from) {
          this._handleRemoteActionOnHost(msg.from, msg.act);
          this._metaDirty = true;
        }
        break;

      case 'm':
        if (this.game.netRole === 'client') {
          this._applyMetaOnClient(msg);
        }
        break;

      case 's':
        if (this.game.netRole === 'client') {
          this._applyFastSnapshotOnClient(msg);
        }
        break;

      case 'snap':
        if (this.game.netRole === 'client') {
          this._applyLegacySnapshotOnClient(msg);
        }
        break;

      case 'ev':
        if (this.game.netRole === 'client' && msg.ev) {
          this._applyEventOnClient(msg.ev);
        }
        break;
    }
  }

  _hotJoinHumanOnHost(peer) {
    const g = this.game;
    if (g.players.some(p => p.peerId === peer.id)) return;
    if (peer.team === 'SPEC') {
      const hp = new Player(peer.name || '玩家', 'SPEC', false);
      hp.peerId = peer.id;
      hp.clientToken = String(peer.clientToken || peer.id);
      hp.isRemote = true;
      hp.pingMs = peer.pingMs || 8;
      hp.alive = false;
      hp.health = 0;
      hp.model = null;
      g.players.push(hp);
      this._metaDirty = true;
      return;
    }
    if (this.room?.config?.autoFill5v5 || this.room?.config?.mode === '5v5') {
      const bi = g.players.findIndex(p => p.isBot && p.team === peer.team);
      if (bi >= 0) {
        const bot = g.players[bi];
        if (bot.inv.c4) g.dropBomb(bot);
        if (bot.model) g.scene.remove(bot.model.root);
        g.players.splice(bi, 1);
      }
    }
    const hp = new Player(peer.name || '玩家', peer.team || 'CT', false);
    hp.peerId = peer.id;
    hp.clientToken = String(peer.clientToken || peer.id);
    hp.isRemote = true;
    hp.pingMs = peer.pingMs || 8;
    hp.knifeId = WEAPONS[peer.knifeId]?.slot === 'knife' ? peer.knifeId : 'karambit';
    hp.knifeFinish = peer.knifeFinish || 'fade';
    hp.weaponSkins = { ...DEFAULT_WEAPON_SKINS, ...(peer.weaponSkins || {}) };
    hp.money = g.startMoney;
    g.makeModel(hp);
    const sp = g.map.spawns[hp.team][g.players.filter(x => x.team === hp.team).length % 5].clone();
    sp.y = g.map.groundAt(sp.x, sp.z) + 0.1;
    if (g.phase === 'freeze' || g.time - (g.roundStartTime || 0) < 12) {
      hp.spawn(sp, hp.team === 'T' ? 0 : Math.PI);
      rescuePlayerFromSolid(hp, g.world, g.map);
    } else {
      hp.pos.copy(sp);
      hp.alive = false;
    }
    g.players.push(hp);
    this._metaDirty = true;
  }

  // ---------------- Host 端：消费客机输入与离散动作（零分配对象复用） ----------------
  consumeRemoteCmd(p) {
    const st = this.remoteInputs.get(p.peerId);
    if (!st || !st.pkt) {
      const idle = this._idleRemoteCmd;
      idle.yaw = p.yaw; idle.pitch = p.pitch;
      return idle;
    }
    const m = st.pkt;
    const freshPos = !!(st.lastSeq && st.lastSeq !== p._lastConsumedSeq);
    p._lastConsumedSeq = st.lastSeq || 0;
    p._ackedCmdSeq = st.lastSeq || 0;
    let attack = !!m.a1;
    let attack2 = !!m.a2;
    let jump = !!m.j;
    if (st.a1Pulse > 0) {
      if (!p.attackHeld) { attack = true; st.a1Pulse--; }
      else attack = false;
    }
    if (st.a2Pulse > 0) {
      if (!p.attack2Held) { attack2 = true; st.a2Pulse--; }
      else attack2 = false;
    }
    if (st.jPulse > 0 && !p.jumpHeld && p.onGround) {
      jump = true;
      st.jPulse--;
    }
    const out = st.cmdOut || (st.cmdOut = {
      forward: 0, side: 0, jump: false, duck: false, walk: false,
      yaw: 0, pitch: 0, attack: false, attack2: false, reload: false, use: false,
      hasPos: false, freshPos: false, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
      dk: 0, gn: true, rnd: 0, spn: 0,
    });
    out.forward = m.f || 0;
    out.side = m.s || 0;
    out.jump = jump;
    out.duck = !!m.d;
    out.walk = !!m.w;
    out.yaw = typeof m.yaw === 'number' ? m.yaw : p.yaw;
    out.pitch = typeof m.pitch === 'number' ? m.pitch : p.pitch;
    out.attack = attack;
    out.attack2 = attack2;
    out.reload = !!m.r;
    out.use = !!m.u;
    out.hasPos = typeof m.px === 'number' && typeof m.py === 'number' && typeof m.pz === 'number';
    out.freshPos = freshPos;
    out.px = m.px; out.py = m.py; out.pz = m.pz;
    out.vx = m.vx || 0; out.vy = m.vy || 0; out.vz = m.vz || 0;
    out.dk = typeof m.dk === 'number' ? m.dk : (m.d ? 1 : 0);
    out.gn = m.gn !== undefined ? !!m.gn : true;
    out.rnd = m.rnd;
    out.spn = m.spn;
    return out;
  }

  _handleRemoteActionOnHost(peerId, act) {
    if (!act) return;
    const g = this.game;
    const p = g.players.find(x => x.peerId === peerId);
    if (!p) return;
    switch (act.kind) {
      case 'buy':
        if (g.buy(p, act.id)) this.syncRemotePurchases(p);
        break;
      case 'refund': {
        const entry = (p.roundPurchases || [])[act.idx];
        if (g.refund(p, entry)) this.syncRemotePurchases(p);
        break;
      }
      case 'refundAll': {
        const list = p.roundPurchases || [];
        for (let i = list.length - 1; i >= 0; i--) g.refund(p, list[i]);
        this.syncRemotePurchases(p);
        break;
      }
      case 'slot':
        switchSlot(g, p, act.slot);
        break;
      case 'nade':
        switchGrenade(g, p, act.nadeKind);
        break;
      case 'drop':
        g.dropActive(p);
        break;
      case 'use':
        g.useKey(p);
        break;
      case 'skins':
        if (act.knifeId) p.knifeId = act.knifeId;
        if (act.knifeFinish) p.knifeFinish = act.knifeFinish;
        if (act.weaponSkins) Object.assign(p.weaponSkins, act.weaponSkins);
        if (p.inv.primary) p.inv.primary.skin = p.skinFor(p.inv.primary.id);
        if (p.inv.secondary) p.inv.secondary.skin = p.skinFor(p.inv.secondary.id);
        break;
    }
  }

  syncRemotePurchases(p) {
    if (!p?.peerId) return;
    const list = (p.roundPurchases || []).map(e => ({ id: e.id, price: e.price, ok: this.game.canRefund(p, e) }));
    this.send({ t: 'ev', to: p.peerId, ev: { kind: 'purchases', list } }, false);
    this._metaDirty = true;
  }

  emitEvent(ev) {
    if (!this.connected || this.game.netRole !== 'host') return;
    if (ev.kind === 'kill' || ev.kind === 'roundStart' || ev.kind === 'roundEnd' || ev.kind === 'throw') {
      this._metaDirty = true;
    }
    if (ev.kind === 'gameOver') {
      if (this.transport === 'p2p' && this.hostRoom) {
        this.hostRoom.inMatch = false;
        this._syncP2PHostRoom(true);
      } else {
        this.send({ t: 'matchEnded' });
      }
    }
    this.send({ t: 'ev', ev }, false);
  }

  // ---------------- Host 端：120Hz 单 MTU 原生 UDP 快照引擎 ----------------
  hostTick(dt) {
    if (!this.connected || this.game.netRole !== 'host') return;
    if (this.transport === 'p2p' && this.hostPeers.size === 0) return;

    this._metaAcc += dt;
    if (this._metaDirty || this._metaAcc >= 3.0) {
      this._metaDirty = false;
      this._metaAcc = 0;
      this._broadcastMeta();
    }

    // 智能发包率：超低延迟直连 P2P 跑 ~118Hz，中低延迟直连 (<65ms) ~90Hz，中转低带宽防拥塞 30~40Hz，5+ 客机 45Hz
    const peerN = this.transport === 'p2p' ? this.hostPeers.size : 1;
    const isRelay = /中转/.test(this.routeLabel || '');
    const ultraLan = !isRelay && this.transport === 'p2p' && peerN <= 2 && this.pingMs < 25 && this.jitterMs <= 6;
    const fastP2P = !isRelay && this.transport === 'p2p' && peerN <= 3 && this.pingMs < 65 && this.jitterMs <= 14;
    const tickInterval = isRelay
      ? ((this.jitterMs >= 25 || peerN >= 3) ? (1 / 30) : (1 / 40))
      : (ultraLan ? 0.0085 : fastP2P ? 0.011 : peerN <= 4 ? 0.0152 : (1 / 45));
    this._snapAcc += dt;
    if (this._snapAcc >= tickInterval) {
      this._snapAcc = Math.min(tickInterval * 0.5, this._snapAcc - tickInterval);
      this._broadcastFastSnapshot();
    }
  }

  // 可靠通道元数据帧（昵称 / 阵营 / KDA / 皮肤 / 投掷物列表 / 地面掉落枪械，与高频坐标解耦使 UDP 包稳压 < 900B 单 MTU！）
  _broadcastMeta() {
    const g = this.game;
    const pls = g.players.map(p => [
      p.id, p.peerId || '', p.name, p.team, p.isBot ? 1 : 0,
      p.kills, p.deaths, p.assists, p.mvps, p.score, p.pingMs || 1,
      p.knifeId, p.knifeFinish,
      p.inv.primary?.skin || 'vanilla',
      p.inv.secondary?.skin || 'vanilla',
      p.inv.grenades,
      p.disconnected ? 1 : 0,
    ]);
    const dropped = g.dropped.map(d => [d.item.id, d.item.skin || 'vanilla', Math.round(d.pos.x * 10) / 10, Math.round(d.pos.y * 10) / 10, Math.round(d.pos.z * 10) / 10]);
    this.send({
      t: 'm',
      sc: [g.scores.CT, g.scores.T],
      ls: [g.lossStreak.CT, g.lossStreak.T],
      hist: g.history,
      pls,
      dropped,
    }, false);
  }

  // 紧凑 v2 单 MTU (<1000B 满编 5v5) 无阻塞 UDP 快照（复用包对象与行数组降 GC）
  _broadcastFastSnapshot() {
    const g = this.game;
    const pArr = this._snapPkt.p;
    pArr.length = 0;
    const players = g.players;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const slotIdx = Math.max(0, SLOT_LIST.indexOf(p.slot || 'secondary'));
      const forceRec = p._forceReconcile ? 1024 : 0;
      if (p._forceReconcile) p._forceReconcile = false;
      const spnBits = ((p._spawnSeq || 0) & 15) << 12;
      const flg = (p.alive ? 1 : 0) | (p.helmet ? 2 : 0) | (p.defuser ? 4 : 0) | (p.onGround ? 8 : 0) | (p.inv.c4 ? 16 : 0) | ((slotIdx & 7) << 5) | (((p.zoom || 0) & 3) << 8) | forceRec | 2048 | spnBits;
      const ack = p.isRemote ? (p._ackedCmdSeq || 0) : 0;
      if (!p.alive) {
        const dr = p._snapDeadRow || (p._snapDeadRow = [0, 0, 0, 0, 0]);
        dr[0] = p.id; dr[1] = flg; dr[2] = 0; dr[3] = p.money; dr[4] = ack;
        pArr.push(dr);
        continue;
      }
      const priIdx = p.inv.primary ? (WEAP_IDX.get(p.inv.primary.id) || 0) : 0;
      const secIdx = p.inv.secondary ? (WEAP_IDX.get(p.inv.secondary.id) || 0) : 0;
      const rel = p.reloadUntil > g.time ? Math.round((p.reloadUntil - g.time) * 100) / 100 : 0;
      const fls = p.flashUntil > g.time ? Math.round((p.flashUntil - g.time) * 100) / 100 : 0;
      const fld = fls > 0 ? Math.round((p.flashDur || 0) * 100) / 100 : 0;
      const pt = Math.round(p.plantT * 100) / 100, dt2 = Math.round(p.defuseT * 100) / 100;
      const row = p._snapRow || (p._snapRow = new Array(21));
      row[0] = p.id; row[1] = flg; row[2] = p.health; row[3] = p.armor; row[4] = p.money;
      row[5] = Math.round(p.pos.x * 10) / 10; row[6] = Math.round(p.pos.y * 10) / 10; row[7] = Math.round(p.pos.z * 10) / 10;
      row[8] = Math.round(p.vel.x); row[9] = Math.round(p.vel.y); row[10] = Math.round(p.vel.z);
      row[11] = Math.round(p.yaw * 1000) / 1000; row[12] = Math.round(p.pitch * 1000) / 1000; row[13] = Math.round(p.duck * 100) / 100;
      row[14] = priIdx; row[15] = p.inv.primary ? p.inv.primary.mag : 0; row[16] = p.inv.primary ? p.inv.primary.reserve : 0;
      row[17] = secIdx; row[18] = p.inv.secondary ? p.inv.secondary.mag : 0; row[19] = p.inv.secondary ? p.inv.secondary.reserve : 0;
      row[20] = ack;
      if (pt || dt2 || rel || fls) {
        row.length = 26;
        row[21] = pt; row[22] = dt2; row[23] = rel; row[24] = fls; row[25] = fld;
      } else {
        row.length = 21;
      }
      pArr.push(row);
    }
    const b = g.bomb;
    const bomb = this._snapBombRow;
    bomb[0] = b.state;
    bomb[1] = Math.round(b.pos.x * 10) / 10; bomb[2] = Math.round(b.pos.y * 10) / 10; bomb[3] = Math.round(b.pos.z * 10) / 10;
    bomb[4] = b.site || ''; bomb[5] = Math.round(b.timer * 100) / 100; bomb[6] = b.carrier?.id || 0;
    const pkt = this._snapPkt;
    pkt.q = ++this._snapSeq;
    pkt.tm = Math.round(g.time * 1000) / 1000;
    pkt.rnd = g.round;
    pkt.ph = g.phase;
    pkt.frz = g.freeze ? 1 : 0;
    pkt.pt = Math.round(g.phaseT * 100) / 100;
    pkt.rc = Math.round(g.roundClock * 100) / 100;
    pkt.b = bomb;
    if (g.grenades.list.length) {
      pkt.fly = g.grenades.list.map((n, idx) => [idx + '_' + n.id, n.id, Math.round(n.pos.x * 10) / 10, Math.round(n.pos.y * 10) / 10, Math.round(n.pos.z * 10) / 10]);
    } else if ('fly' in pkt) {
      delete pkt.fly;
    }

    this.send(pkt, true); // preferUdp = true!
  }

  // ---------------- Client 端：120Hz + 0ms 边沿立即冲刷操作流 ----------------
  sendAction(act) {
    this.send({ t: 'act', act }, false);
  }

  clientTick(dt, cmd) {
    if (!this.connected || this.game.netRole !== 'client' || !cmd || !this.game.local?.alive) return;

    let urgentEdge = false;
    if (cmd.attack && !this._prevA1) { this._a1EdgeSeq++; urgentEdge = true; }
    if (cmd.attack2 && !this._prevA2) { this._a2EdgeSeq++; urgentEdge = true; }
    if (cmd.jump && !this._prevJump) { this._jEdgeSeq++; urgentEdge = true; }
    if ((cmd.reload && !this._prevReload) || (cmd.use && !this._prevUse)) {
      urgentEdge = true;
    }
    this._prevA1 = cmd.attack;
    this._prevA2 = cmd.attack2;
    this._prevJump = cmd.jump;
    this._prevReload = cmd.reload;
    this._prevUse = cmd.use;

    // 超低延迟直连 128Hz，中低延迟直连 (<65ms) ~92Hz，中转防拥塞 32~40Hz；按键边沿仍 0ms 立即冲刷
    const isRelay = /中转/.test(this.routeLabel || '');
    const ultraLan = !isRelay && this.transport === 'p2p' && this.pingMs < 25 && this.jitterMs <= 6;
    const fastP2P = !isRelay && this.transport === 'p2p' && this.pingMs < 65 && this.jitterMs <= 14;
    const cmdInterval = isRelay
      ? (this.jitterMs >= 25 ? (1 / 32) : (1 / 40))
      : (ultraLan ? 0.0078 : fastP2P ? 0.0108 : 0.0152);
    this._cmdAcc += dt;
    if (!urgentEdge && this._cmdAcc < cmdInterval) return;
    this._cmdAcc = urgentEdge ? 0 : Math.min(cmdInterval * 0.5, this._cmdAcc - cmdInterval);

    const q = ++this._cmdSeq;
    const me = this.game.local;
    if (me) {
      let ring = me._predRing;
      if (!ring) {
        ring = me._predRing = new Array(128);
        for (let i = 0; i < 128; i++) ring[i] = { seq: 0, t: 0, x: 0, y: 0, z: 0 };
        me._predHead = 0; me._predCount = 0;
      }
      const slot = ring[me._predHead];
      slot.seq = q; slot.t = performance.now();
      slot.x = me.pos.x; slot.y = me.pos.y; slot.z = me.pos.z;
      me._predHead = (me._predHead + 1) & 127;
      if (me._predCount < 128) me._predCount++;
    }

    this.send({
      t: 'cmd',
      q,
      f: Math.round(cmd.forward * 100) / 100,
      s: Math.round(cmd.side * 100) / 100,
      j: cmd.jump ? 1 : 0,
      js: this._jEdgeSeq,
      d: cmd.duck ? 1 : 0,
      w: cmd.walk ? 1 : 0,
      yaw: Math.round(cmd.yaw * 10000) / 10000,
      pitch: Math.round(cmd.pitch * 10000) / 10000,
      a1: cmd.attack ? 1 : 0,
      a2: cmd.attack2 ? 1 : 0,
      a1s: this._a1EdgeSeq,
      a2s: this._a2EdgeSeq,
      r: cmd.reload ? 1 : 0,
      u: cmd.use ? 1 : 0,
      pg: this.pingMs,
      it: Math.round(this.interpDelay * 1000),
      px: me ? Math.round(me.pos.x * 10) / 10 : 0,
      py: me ? Math.round(me.pos.y * 10) / 10 : 0,
      pz: me ? Math.round(me.pos.z * 10) / 10 : 0,
      vx: me ? Math.round(me.vel.x) : 0,
      vy: me ? Math.round(me.vel.y) : 0,
      vz: me ? Math.round(me.vel.z) : 0,
      dk: me ? Math.round(me.duck * 100) / 100 : 0,
      gn: me && me.onGround ? 1 : 0,
      rnd: this.game.round,
      spn: me && typeof me._srvSpawnSeq === 'number' ? me._srvSpawnSeq : 0,
    }, true); // preferUdp = true!
  }

  _applyMetaOnClient(m) {
    this._lastSnapRecvAt = performance.now();
    const g = this.game;
    if (Array.isArray(m.sc)) { g.scores.CT = m.sc[0]; g.scores.T = m.sc[1]; }
    if (Array.isArray(m.ls)) { g.lossStreak.CT = m.ls[0]; g.lossStreak.T = m.ls[1]; }
    if (Array.isArray(m.hist)) g.history = [...m.hist];

    const seenIds = new Set();
    if (Array.isArray(m.pls)) {
      for (const row of m.pls) {
        const [id, peerId, name, team, isBot, k, deaths, a, mvp, score, ping, knifeId, knifeFin, priSkin, secSkin, nades, dis] = row;
        seenIds.add(id);
        this.clientMeta.set(id, { peerId, name, team, isBot, k, deaths, a, mvp, score, ping, knifeId, knifeFin, priSkin, secSkin, nades, dis: !!dis });

        let p = (peerId && peerId === this.myId && g.local)
          ? g.local
          : g.players.find(q => (peerId && q.peerId === peerId) || (!peerId && q.id === id) || q.id === id);
        if (!p) {
          p = new Player(name, team, !!isBot);
          p.id = id;
          p.peerId = peerId;
          p.isRemote = peerId !== this.myId;
          g.makeModel(p);
          g.players.push(p);
          if (peerId && peerId === this.myId) g.local = p;
        }
        p.id = id;
        p.peerId = peerId;
        p.name = name;
        p.isBot = !!isBot;
        p.disconnected = !!dis;
        p.pingMs = peerId === this.myId ? this.pingMs : ping;
        if (p.team !== team) { p.team = team; g.makeModel(p); }
        if (p.team === 'SPEC') p.alive = false;
        p.kills = k; p.deaths = deaths; p.assists = a; p.mvps = mvp; p.score = score;
        p.knifeId = knifeId || p.knifeId;
        p.knifeFinish = knifeFin || p.knifeFinish;
        if (p.inv.primary && priSkin) p.inv.primary.skin = priSkin;
        if (p.inv.secondary && secSkin) p.inv.secondary.skin = secSkin;
        if (Array.isArray(nades)) p.inv.grenades = [...nades];
      }
      for (let i = g.players.length - 1; i >= 0; i--) {
        const p = g.players[i];
        if (!seenIds.has(p.id) && p !== g.local) {
          if (p.model) g.scene.remove(p.model.root);
          this._playerById.delete(p.id);
          g.players.splice(i, 1);
        }
      }
    }

    if (Array.isArray(m.dropped)) this._syncDroppedOnClient(m.dropped);
  }

  _applyFastSnapshotOnClient(s) {
    // 严格单调序列号过滤：丢弃偶发乱序晚到的旧 UDP 包，彻底杜绝人物回弹抖动
    if (s.q && this._lastSnapSeq && s.q <= this._lastSnapSeq) return;
    if (s.q) this._lastSnapSeq = s.q;
    const nowMs = performance.now();
    this._lastSnapRecvAt = nowMs;

    const g = this.game;
    const prevRound = g.round;
    const roundChanged = s.rnd !== prevRound;

    // 非对称时钟滤波 + 到达抖动估计（绝不硬覆盖 g.time，消除网络抖动导致的时钟倒跳与开火预测卡顿）
    const nowSec = nowMs * 0.001;
    const srvT = s.tm;
    if (roundChanged) {
      this._jitHead = 0;
      this._jitCount = 0;
    }
    if (this._lastSnapRecvMs > 0 && !roundChanged && srvT > this._lastSnapSrvT) {
      const realGap = Math.max(0.002, Math.min(0.25, (nowMs - this._lastSnapRecvMs) * 0.001));
      const srvGap = srvT - this._lastSnapSrvT;
      if (srvGap > 0.002 && srvGap < 0.12) {
        this._snapInterval = this._snapInterval * 0.85 + srvGap * 0.15;
        this.snapHz = this._snapInterval > 0.002 ? Math.round(1 / this._snapInterval) : 0;
        const jit = Math.abs(realGap - srvGap);
        this._snapJitter = this._snapJitter * 0.86 + jit * 0.14;
        // 抗毛刺截尾抖动峰：滑窗 8 帧取次大值，过滤孤立单包 Wi-Fi 尖峰，连续 2 包抖动则快速响应
        this._jitRing[this._jitHead] = jit;
        this._jitHead = (this._jitHead + 1) & 7;
        if (this._jitCount < 8) this._jitCount++;
        let max1 = 0, max2 = 0;
        for (let ji = 0; ji < this._jitCount; ji++) {
          const v = this._jitRing[ji];
          if (v > max1) { max2 = max1; max1 = v; }
          else if (v > max2) { max2 = v; }
        }
        const trimmed = this._jitCount >= 4 ? max2 : max1;
        if (trimmed > this._snapJitterPeak) this._snapJitterPeak = this._snapJitterPeak * 0.65 + trimmed * 0.35;
        else this._snapJitterPeak = this._snapJitterPeak * 0.975 + trimmed * 0.025;
      }
    }
    this._lastSnapRecvMs = nowMs;
    this._lastSnapSrvT = srvT;

    const rawOff = srvT - nowSec;
    if (this._srvClockOff === null || roundChanged || Math.abs(rawOff - this._srvClockOff) > 0.25) {
      this._srvClockOff = rawOff;
      this._estServerTime = srvT;
    } else if (rawOff > this._srvClockOff) {
      this._srvClockOff += (rawOff - this._srvClockOff) * 0.18;
    } else {
      this._srvClockOff += (rawOff - this._srvClockOff) * 0.05;
    }
    if (roundChanged || !this._estServerTime || Math.abs(g.time - srvT) > 0.25) {
      g.time = srvT;
      this._estServerTime = srvT;
    }

    g.round = s.rnd;
    g.phase = s.ph;
    g.freeze = !!s.frz;
    g.phaseT = s.pt;
    g.roundClock = s.rc;
    {
      const isAim = g.map?.mode === 'aim';
      const buyWin = isAim ? ROUND.aimBuyTime : ROUND.buyTime;
      const fullRound = isAim ? ROUND.aimRoundTime : ROUND.roundTime;
      g.roundTime = fullRound;
      g.buyTime = buyWin;
      g.buyUntil = g.phase === 'freeze'
        ? g.time + g.phaseT + buyWin
        : g.time + Math.max(0, buyWin - Math.max(0, fullRound - g.roundClock));
    }

    const isV2 = s.v === 2;
    const pById = this._playerById;
    for (const d of s.p) {
      let id, alive, hp, ar, helm, kit, money, x, y, z, vx, vy, vz, yaw, pitch, duck, gnd, slotIdx,
        priId, priMag, priRes, secId, secMag, secRes, c4, plantT, defuseT, zoom, reloadRem, flashRem, flashDur, ack = 0;
      let hasPos = true, forceRec = false, clientAuth = false, spn = 0;

      if (isV2) {
        id = d[0];
        const flg = d[1];
        alive = !!(flg & 1);
        helm = !!(flg & 2);
        kit = !!(flg & 4);
        gnd = !!(flg & 8);
        c4 = !!(flg & 16);
        slotIdx = (flg >> 5) & 7;
        zoom = (flg >> 8) & 3;
        forceRec = !!(flg & 1024);
        clientAuth = !!(flg & 2048);
        spn = (flg >> 12) & 15;
        if (!alive) {
          hp = d[2] || 0; ar = 0; money = d[3] || 0; ack = d[4] || 0;
          hasPos = false;
        } else {
          hp = d[2]; ar = d[3]; money = d[4];
          x = d[5]; y = d[6]; z = d[7];
          vx = d[8]; vy = d[9]; vz = d[10];
          yaw = d[11]; pitch = d[12]; duck = d[13];
          priId = d[14] > 0 ? (WEAP_IDS[d[14] - 1] || '') : '';
          priMag = d[15]; priRes = d[16];
          secId = d[17] > 0 ? (WEAP_IDS[d[17] - 1] || '') : '';
          secMag = d[18]; secRes = d[19];
          ack = d[20] || 0;
          plantT = d[21] || 0; defuseT = d[22] || 0;
          reloadRem = d[23] || 0; flashRem = d[24] || 0; flashDur = d[25] || 0;
        }
      } else {
        [id, alive, hp, ar, helm, kit, money, x, y, z, vx, vy, vz, yaw, pitch, duck, gnd, slotIdx,
          priId, priMag, priRes, secId, secMag, secRes, c4, plantT, defuseT, zoom, reloadRem, flashRem, flashDur] = d;
        alive = !!alive; helm = !!helm; kit = !!kit; gnd = !!gnd; c4 = !!c4;
      }

      const meta = this.clientMeta.get(id);
      let p = pById.get(id);
      if (!p || p.id !== id) {
        p = g.players.find(q => q.id === id || (meta?.peerId && q.peerId === meta.peerId));
        if (p) pById.set(id, p);
      }
      if (!p) {
        if (!meta) continue;
        p = new Player(meta.name, meta.team, !!meta.isBot);
        p.id = id;
        p.peerId = meta.peerId;
        p.isRemote = meta.peerId !== this.myId;
        if (hasPos) p.pos.set(x, y, z);
        g.makeModel(p);
        g.players.push(p);
        pById.set(id, p);
        if (meta.peerId && meta.peerId === this.myId) g.local = p;
      }

      const wasAlive = p.alive;
      p.alive = alive;
      if (p.alive && !wasAlive && p.model) p.model.resetPose?.();
      p.health = hp; p.armor = ar; p.helmet = helm; p.defuser = kit; p.money = money;
      if (p.peerId === this.myId) p.pingMs = this.pingMs;

      const isMe = p === g.local;
      if (!hasPos) {
        p.inv.c4 = c4;
        if (isMe) { p._corrVec = null; p._predCount = 0; }
        continue;
      }

      p._authPos = (p._authPos || new THREE.Vector3()).set(x, y, z);
      p._authVel = (p._authVel || new THREE.Vector3()).set(vx, vy, vz);
      p._snapAge = 0;
      const spnChanged = isV2 && typeof p._srvSpawnSeq === 'number' && p._srvSpawnSeq !== spn;
      if (isV2) p._srvSpawnSeq = spn;
      const needSnap = (!wasAlive && p.alive) || roundChanged || spnChanged || !p._hadFirstSnap;
      p._hadFirstSnap = true;
      if (needSnap) {
        p.pos.set(x, y, z);
        p.vel.set(0, 0, 0);
        p._snapCount = 0;
        p._snapHead = 0;
        if (p._visErr) { p._visErr.x = p._visErr.y = p._visErr.z = 0; }
        p._wasExtrap = false;
        if (p.aimPunch) { p.aimPunch.p = 0; p.aimPunch.y = 0; p.aimPunch.r = 0; }
        p.punch.p = 0; p.punch.y = 0; p.punchTarget.p = 0; p.punchTarget.y = 0; p.viewPunch = 0; p.flinchT = 0;
        if (isMe) {
          if (p._corrVec) { p._corrVec.x = p._corrVec.y = p._corrVec.z = 0; }
          p._predCount = 0;
          p._lastAckHandled = 0;
          p._idleSince = 0;
        }
      }

      if (!isMe) {
        p.vel.set(vx, vy, vz);
        p._authYaw = yaw;
        p._authPitch = pitch;
        p.zoom = zoom;
        if (p.alive) {
          let buf = p._snapBuf;
          if (!buf) {
            buf = p._snapBuf = new Array(32);
            for (let i = 0; i < 32; i++) buf[i] = { t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, duck: 0, gnd: true };
            p._snapHead = 0; p._snapCount = 0;
          }
          const sl = buf[p._snapHead];
          sl.t = srvT; sl.x = x; sl.y = y; sl.z = z;
          sl.vx = vx; sl.vy = vy; sl.vz = vz;
          sl.yaw = yaw; sl.pitch = pitch; sl.duck = duck; sl.gnd = gnd;
          p._snapHead = (p._snapHead + 1) & 31;
          if (p._snapCount < 32) p._snapCount++;
        } else {
          p.duck = duck;
          p.height = MOVE.standHeight + (MOVE.duckHeight - MOVE.standHeight) * p.duck;
          p.eye = MOVE.standEye + (MOVE.duckEye - MOVE.standEye) * p.duck;
          p.onGround = gnd;
        }
      } else if (!p.alive) {
        p.pos.set(x, y, z);
        p.yaw = yaw; p.pitch = pitch;
      } else if (!needSnap) {
        const cv = p._corrVec || (p._corrVec = { x: 0, y: 0, z: 0 });
        if (clientAuth) {
          // 混合客户端预测 + 房主校验模式：房主验证合法时零拉回、零瞬移；仅在非法/冻结/卡墙救援时平滑纠偏
          const dist = Math.hypot(x - p.pos.x, y - p.pos.y, z - p.pos.z);
          if (dist > 260) {
            p.pos.set(x, y, z); p.vel.set(vx, vy, vz);
            rescuePlayerFromSolid(p, g.world, g.map);
            cv.x = cv.y = cv.z = 0;
          } else if (forceRec || (g.freeze && Math.hypot(x - p.pos.x, z - p.pos.z) > 10)) {
            cv.x = x - p.pos.x; cv.y = y - p.pos.y; cv.z = z - p.pos.z;
          } else {
            cv.x = cv.y = cv.z = 0;
          }
        } else {
          // 兼容旧版房主安全回退（大死区防止急停/变向拉回震荡）
          const distRaw = Math.hypot(x - p.pos.x, y - p.pos.y, z - p.pos.z);
          if (distRaw > 260) {
            p.pos.set(x, y, z); p.vel.set(vx, vy, vz);
            rescuePlayerFromSolid(p, g.world, g.map);
            cv.x = cv.y = cv.z = 0;
            p._predCount = 0;
          } else if (ack > 0 && ack !== p._lastAckHandled) {
            p._lastAckHandled = ack;
            const ring = p._predRing, cnt = p._predCount || 0;
            let matched = null;
            if (ring && cnt > 0) {
              const head = p._predHead || 0;
              for (let i = 0; i < cnt; i++) {
                const e = ring[(head - 1 - i + 128) & 127];
                if (e.seq === ack) { matched = e; break; }
                if (e.seq < ack) {
                  if (ack - e.seq <= 2) matched = e;
                  break;
                }
              }
            }
            if (matched) {
              const dx = x - matched.x, dy = y - matched.y, dz = z - matched.z;
              const spd = Math.hypot(vx, vz);
              const hDist = Math.hypot(dx, dz);
              const hDead = Math.max(6, Math.min(18, spd * 0.05));
              const vDead = gnd ? 3.5 : Math.max(6, Math.abs(vy) * 0.04);
              if (p.standingOn != null && Math.abs(dy) < 3 && hDist < 10) cv.x = cv.y = cv.z = 0;
              else if (hDist > hDead || Math.abs(dy) > vDead) { cv.x = dx; cv.y = dy; cv.z = dz; }
              else cv.x = cv.y = cv.z = 0;
            }
          } else if (!ack) {
            const rtt = Math.min(0.18, Math.max(0, (this.pingMs || 0) * 0.001));
            const spd = Math.hypot(vx, vz);
            if (distRaw > Math.max(48, spd * rtt * 1.5 + 18)) {
              cv.x = x - p.pos.x; cv.y = y - p.pos.y; cv.z = z - p.pos.z;
            }
          }
          if (Math.hypot(vx, vy, vz) < 1 && p.speed2D() < 1 && Math.abs(p.vel.y) < 1) {
            if (!p._idleSince) p._idleSince = nowMs;
            else if (nowMs - p._idleSince > 180 && distRaw > 4) {
              cv.x = x - p.pos.x; cv.y = y - p.pos.y; cv.z = z - p.pos.z;
            }
          } else {
            p._idleSince = 0;
          }
        }
      }

      const priSkin = meta?.priSkin || p.inv.primary?.skin || p.skinFor?.(priId) || 'vanilla';
      const secSkin = meta?.secSkin || p.inv.secondary?.skin || p.skinFor?.(secId) || 'vanilla';
      if (priId) {
        if (p.inv.primary && p.inv.primary.id === priId) {
          p.inv.primary.mag = priMag; p.inv.primary.reserve = priRes; p.inv.primary.skin = priSkin;
        } else {
          p.inv.primary = { id: priId, mag: priMag, reserve: priRes, skin: priSkin };
        }
      } else p.inv.primary = null;
      if (secId) {
        if (p.inv.secondary && p.inv.secondary.id === secId) {
          p.inv.secondary.mag = secMag; p.inv.secondary.reserve = secRes; p.inv.secondary.skin = secSkin;
        } else {
          p.inv.secondary = { id: secId, mag: secMag, reserve: secRes, skin: secSkin };
        }
      } else p.inv.secondary = null;
      p.inv.c4 = c4;
      p.plantT = plantT;
      p.defuseT = defuseT;
      p.reloadUntil = reloadRem > 0 ? g.time + reloadRem : 0;
      if (flashRem > 0) { p.flashUntil = g.time + flashRem; p.flashDur = flashDur || 2; }

      const slot = SLOT_LIST[slotIdx] || 'secondary';
      if (p.slot !== slot && (!isMe || g.time > (p._localSwitchLock || 0))) {
        p.slot = slot;
        if (isMe) g.onSwitch(p);
      }
    }

    if (s.b) this._syncBombOnClient(s.b);
    this._syncFlyOnClient(s.fly || []);
  }

  _syncBombOnClient(bombArr) {
    const g = this.game;
    const [bState, bx, by, bz, bSite, bTimer, carrierId] = bombArr;
    const prevState = g.bomb.state;
    g.bomb.state = bState;
    g.bomb.pos.set(bx, by, bz);
    g.bomb.site = bSite || null;
    g.bomb.timer = bTimer;
    g.bomb.carrier = g.players.find(p => p.id === carrierId) || null;
    const wantMesh = bState === 'dropped' || bState === 'planted';
    if (wantMesh && (!g.bomb.mesh || prevState !== bState)) {
      g.makeBombMesh(g.bomb.pos);
      if (bState === 'dropped' && g.bomb.mesh) g.bomb.mesh.userData.led.visible = false;
    } else if (!wantMesh && g.bomb.mesh) {
      g.scene.remove(g.bomb.mesh); g.bomb.mesh = null;
    } else if (wantMesh && g.bomb.mesh) {
      g.bomb.mesh.position.set(bx, by + 2.2, bz);
    }
  }

  _syncDroppedOnClient(droppedArr) {
    const g = this.game;
    while (g.dropped.length > droppedArr.length) {
      const rem = g.dropped.pop();
      if (rem?.mesh) g.scene.remove(rem.mesh);
    }
    for (let i = 0; i < droppedArr.length; i++) {
      const [did, dskin, dx, dy, dz] = droppedArr[i];
      const cur = g.dropped[i];
      if (!cur || cur.item.id !== did || cur.item.skin !== dskin) {
        if (cur?.mesh) g.scene.remove(cur.mesh);
        const isNade = WEAPONS[did]?.slot === 'grenade';
        const mesh = buildWorldGun(did, dskin);
        if (mesh) {
          mesh.scale.setScalar(isNade ? 1.3 : 1.0);
          mesh.rotation.set(0, 0, isNade ? 0 : Math.PI / 2);
          mesh.position.set(dx, dy, dz);
          g.scene.add(mesh);
        }
        g.dropped[i] = { item: { id: did, skin: dskin }, mesh, pos: new THREE.Vector3(dx, dy, dz), settled: true, nade: isNade };
      } else {
        cur.pos.set(dx, dy, dz);
        if (cur.mesh) cur.mesh.position.set(dx, dy, dz);
      }
    }
  }

  _syncFlyOnClient(flyArr) {
    if (!flyArr.length && !this.flyMeshes.size) return;
    const g = this.game;
    const activeKeys = new Set();
    for (const [uid, nid, nx, ny, nz] of flyArr) {
      activeKeys.add(uid);
      let m = this.flyMeshes.get(uid);
      if (!m) {
        m = buildWorldGun(nid);
        if (m) {
          m.scale.setScalar(1.3);
          m.position.set(nx, ny, nz);
          m.userData._tpos = new THREE.Vector3(nx, ny, nz);
          g.scene.add(m);
          this.flyMeshes.set(uid, m);
        }
      } else {
        m.userData._tpos = (m.userData._tpos || new THREE.Vector3()).set(nx, ny, nz);
      }
    }
    for (const [uid, m] of this.flyMeshes) {
      if (!activeKeys.has(uid)) { g.scene.remove(m); this.flyMeshes.delete(uid); }
    }
  }

  // 兼容旧版完整帧快照
  _applyLegacySnapshotOnClient(s) {
    this._lastSnapRecvAt = performance.now();
    const g = this.game;
    const roundChanged = s.rnd !== g.round;
    g.time = s.tm; g.round = s.rnd; g.phase = s.ph; g.freeze = !!s.frz; g.phaseT = s.pt; g.roundClock = s.rc;
    g.scores.CT = s.sc[0]; g.scores.T = s.sc[1];
    g.lossStreak.CT = s.ls[0]; g.lossStreak.T = s.ls[1];
    {
      const isAim = g.map?.mode === 'aim';
      const buyWin = isAim ? ROUND.aimBuyTime : ROUND.buyTime;
      const fullRound = isAim ? ROUND.aimRoundTime : ROUND.roundTime;
      g.roundTime = fullRound;
      g.buyTime = buyWin;
      g.buyUntil = g.phase === 'freeze'
        ? g.time + g.phaseT + buyWin
        : g.time + Math.max(0, buyWin - Math.max(0, fullRound - g.roundClock));
    }
    const seenIds = new Set();
    for (const d of s.pls) {
      const [id, peerId, name, team, isBot, alive, hp, ar, helm, kit, money, k, deaths, a, mvp, score, ping,
        x, y, z, vx, vy, vz, yaw, pitch, duck, gnd, slot, pri, sec, knifeId, knifeFin, nades, c4, plantT, defuseT, zoom, reloadRem, flashRem, flashDur] = d;
      seenIds.add(id);
      let p = g.players.find(q => (peerId && q.peerId === peerId) || (!peerId && q.id === id));
      if (!p) {
        p = new Player(name, team, !!isBot);
        p.id = id; p.peerId = peerId; p.isRemote = peerId !== this.myId;
        p.pos.set(x, y, z); g.makeModel(p); g.players.push(p);
        if (peerId === this.myId) g.local = p;
      }
      p.id = id; p.name = name; p.isBot = !!isBot;
      p.pingMs = peerId === this.myId ? this.pingMs : ping;
      if (p.team !== team) { p.team = team; g.makeModel(p); }
      const wasAlive = p.alive;
      p.alive = !!alive;
      if (p.alive && !wasAlive && p.model) p.model.resetPose?.();
      p.health = hp; p.armor = ar; p.helmet = !!helm; p.defuser = !!kit; p.money = money;
      p.kills = k; p.deaths = deaths; p.assists = a; p.mvps = mvp; p.score = score;
      p._authPos = (p._authPos || new THREE.Vector3()).set(x, y, z);
      p._snapAge = 0;
      const needSnap = (!wasAlive && p.alive) || roundChanged || !p._hadFirstSnap;
      p._hadFirstSnap = true;
      if (needSnap) {
        p.pos.set(x, y, z);
        p.vel.set(0, 0, 0);
        if (p.aimPunch) { p.aimPunch.p = 0; p.aimPunch.y = 0; p.aimPunch.r = 0; }
        p.punch.p = 0; p.punch.y = 0; p.punchTarget.p = 0; p.punchTarget.y = 0; p.viewPunch = 0; p.flinchT = 0;
      }
      const isMe = p === g.local;
      if (!isMe) {
        p.vel.set(vx, vy, vz); p._authYaw = yaw; p._authPitch = pitch; p.duck = duck; p.onGround = !!gnd; p.zoom = zoom;
        p.height = MOVE.standHeight + (MOVE.duckHeight - MOVE.standHeight) * p.duck;
        p.eye = MOVE.standEye + (MOVE.duckEye - MOVE.standEye) * p.duck;
      } else if (!p.alive) {
        p.pos.set(x, y, z); p.yaw = yaw; p.pitch = pitch;
      }
      p.knifeId = knifeId || p.knifeId; p.knifeFinish = knifeFin || p.knifeFinish;
      p.inv.primary = pri ? { id: pri[0], mag: pri[1], reserve: pri[2], skin: pri[3] } : null;
      p.inv.secondary = sec ? { id: sec[0], mag: sec[1], reserve: sec[2], skin: sec[3] } : null;
      p.inv.grenades = Array.isArray(nades) ? [...nades] : [];
      p.inv.c4 = !!c4; p.plantT = plantT; p.defuseT = defuseT;
      p.reloadUntil = reloadRem > 0 ? g.time + reloadRem : 0;
      if (flashRem > 0) { p.flashUntil = g.time + flashRem; p.flashDur = flashDur || 2; }
      if (p.slot !== slot && (!isMe || g.time > (p._localSwitchLock || 0))) {
        p.slot = slot;
        if (isMe) g.onSwitch(p);
      }
    }
    for (let i = g.players.length - 1; i >= 0; i--) {
      const p = g.players[i];
      if (!seenIds.has(p.id) && p !== g.local) {
        if (p.model) g.scene.remove(p.model.root);
        g.players.splice(i, 1);
      }
    }
    if (s.bomb) this._syncBombOnClient(s.bomb);
    if (Array.isArray(s.dropped)) this._syncDroppedOnClient(s.dropped);
    if (Array.isArray(s.fly)) this._syncFlyOnClient(s.fly);
  }

  _clearFlyMeshes() {
    for (const m of this.flyMeshes.values()) this.game.scene.remove(m);
    this.flyMeshes.clear();
  }

  _applyEventOnClient(ev) {
    const g = this.game;
    const byId = id => g.players.find(p => p.id === id) || null;
    const fp = g.fpPlayer() || g.local;

    switch (ev.kind) {
      case 'shot': {
        const p = byId(ev.pid), w = WEAPONS[ev.wid];
        if (!p || !w) break;
        const end = ev.ex !== null ? _v1.set(ev.ex, ev.ey, ev.ez) : null;
        // 若本地已在扣扳机当帧 0ms 预播放了枪声与后坐力，则不重复触发声音，仅补绘权威弹道曳光
        if (p === g.local && p._predShotsPending > 0 && performance.now() - (p._predShotAt || 0) < 380) {
          p._predShotsPending--;
          if (end && w.tracer) {
            const muz = g.getLocalMuzzle ? g.getLocalMuzzle() : p.eyePos(_v2);
            p.tracerCount = (p.tracerCount || 0) + 1;
            if (p.tracerCount % w.tracer === 0 || w.tracer === 1) g.effects.tracer(muz, end);
          }
          break;
        }
        const noRecoil = !!(p === g.local && g.privAssist?.isNoRecoilActive?.());
        p.fireKick = noRecoil ? 0.25 : 1;
        if (p === g.local) {
          if (!noRecoil) {
            p.viewPunch += w.dmg > 60 ? 2.2 : 0.6;
            p.punchTarget.p = Math.min(9, p.punchTarget.p + (w.dmg > 60 ? 4 : 1.3));
          }
          if (w.scoped && p.zoom > 0) p.zoom = 0;
        }
        g.onShot(p, w, end);
        break;
      }

      case 'hit': {
        const attacker = byId(ev.aid), victim = byId(ev.vid);
        if (victim && !ev.burn) {
          const hpPos = _v1.set(victim.pos.x, victim.pos.y + (ev.head ? 62 : 42), victim.pos.z);
          const dir = _v2.set(victim.pos.x - ev.fx, 0, victim.pos.z - ev.fz).normalize();
          g.effects.blood(hpPos, dir, ev.head, victim === fp);
          if (ev.head) g.audio.play(ev.armored ? 'dink' : 'headshot', { pos: hpPos, vol: 1.0, ref: 320 });
          else g.audio.play('hitBody', { pos: hpPos, vol: victim === g.local ? 0.9 : 0.7, ref: 250 });
          if (ev.apP || ev.apY || ev.apR || ev.flinch) {
            g.applyAimPunch?.(victim, ev.apP || 0, ev.apY || 0, ev.apR || 0, ev.flinch || 0);
          }
        }
        if (victim === g.local) {
          g.hud?.damage(_v3.set(ev.fx, ev.fy, ev.fz), ev.dealt);
          if (ev.head && !ev.burn) g.punchLocal = (g.punchLocal || 0) + 3;
        }
        if (ev.ff && attacker === g.local && victim && victim !== attacker) {
          if (g.time > (g._ffWarnAt || 0)) {
            g._ffWarnAt = g.time + 1.5;
            g.hud?.message('⚠ 你的道具误伤了队友 ' + victim.name, 1.8);
          }
        }
        if (attacker && attacker === fp && victim && victim !== attacker && victim.team !== attacker.team && !ev.willDie && !ev.burn) {
          g.hud?.hitConfirm(ev.head, false);
          g.audio.play(ev.head ? 'dink' : 'hitTick', { vol: ev.head ? 0.45 : 0.25 });
        }
        break;
      }

      case 'kill': {
        const attacker = byId(ev.aid), victim = byId(ev.vid), assister = byId(ev.asid);
        if (victim) {
          victim.alive = false; victim.health = 0;
          if (victim.model) { victim.model.deathDir = ev.deathDir || 1; victim.model.root.visible = true; }
          g.effects.bloodPool(victim.pos.clone(), g.world);
        }
        if (attacker && ev.card) {
          attacker.roundCards.push(ev.card);
          if (attacker === g.local) g.hud?.moneyPopup(ev.reward, WEAPONS[ev.weapon]?.name || '');
          if (attacker === fp) {
            g.audio.play(ev.hs ? 'killHeadshot' : 'killConfirm', { vol: ev.hs ? 0.88 : 0.8 });
            g.hud?.hitConfirm(ev.hs, true);
            g.hud?.onKillCard(attacker, ev.card);
          }
        }
        if (victim) {
          g.hud?.killfeed({ attacker, victim, weapon: ev.weapon, weaponLabel: ev.wLabel, headshot: ev.hs, wallbang: ev.wb, assister, blind: ev.blind });
          if (victim === g.local) g.hud?.died(attacker, ev.weapon, ev.hs, ev.wLabel);
        }
        break;
      }

      case 'detonate':
        g.grenades.clientDetonate(ev.id, new THREE.Vector3(ev.x, ev.y, ev.z), ev.team, byId(ev.tid));
        break;

      case 'bombPlanted':
        g.bomb.state = 'planted'; g.bomb.site = ev.site; g.bomb.pos.set(ev.x, ev.y, ev.z); g.bomb.timer = 40;
        g.makeBombMesh(g.bomb.pos);
        g.audio.say('Bomb has been planted.');
        g.hud?.message('炸弹已安放', 3, true);
        break;

      case 'bombDefused':
        g.bomb.state = 'defused';
        g.audio.say('Bomb has been defused.');
        break;

      case 'bombExploded':
        g.bomb.state = 'exploded';
        g.effects.bombExplosion(_v1.set(ev.x, ev.y, ev.z));
        g.audio.play('explosion', { vol: 1.5 });
        g.shake(_v1, 3000, 3);
        if (g.bomb.mesh) { g.scene.remove(g.bomb.mesh); g.bomb.mesh = null; }
        break;

      case 'roundStart':
        if (ev.aimWeapon) g.aimRoundWeapon = ev.aimWeapon;
        if (ev.aimCat) g.aimRoundCat = ev.aimCat;
        g.effects.clearRound();
        g.grenades.clear();
        this._clearFlyMeshes();
        for (const p of g.players) {
          p.roundCards = []; p.dmgFrom.clear(); p.roundPurchases = []; p._predShotsPending = 0; p._predZoomPending = 0;
          if (p.aimPunch) { p.aimPunch.p = 0; p.aimPunch.y = 0; p.aimPunch.r = 0; }
          p.punch.p = 0; p.punch.y = 0; p.punchTarget.p = 0; p.punchTarget.y = 0; p.viewPunch = 0; p.flinchT = 0;
          if (p.model) p.model.resetPose?.();
        }
        g.hud?.roundStart(g);
        break;

      case 'roundLive':
        g.phase = 'live'; g.freeze = false;
        g.audio.play('roundStart', { vol: 0.5 });
        break;

      case 'roundEnd': {
        g.phase = 'over';
        if (ev.scores) { g.scores.CT = ev.scores.CT; g.scores.T = ev.scores.T; }
        if (ev.history) g.history = ev.history;
        g.matchOver = !!ev.matchOver;
        const mvp = byId(ev.mvpId);
        g.audio.play(ev.winner === 'CT' ? 'winCT' : 'winT', { vol: 0.45 });
        setTimeout(() => g.audio.say(ev.winner === 'CT' ? 'Counter-terrorists win.' : 'Terrorists win.'), ev.reason === 'bomb' || ev.reason === 'defused' ? 1700 : 300);
        g.hud?.roundEnd(g, ev.winner, ev.reason, mvp);
        break;
      }

      case 'gameOver':
        g.phase = 'gameover';
        g.hud?.gameOver(g);
        break;

      case 'reload': {
        const p = byId(ev.pid), w = WEAPONS[ev.wid];
        if (p && w) g.onReload(p, w);
        break;
      }
      case 'zoom': {
        const p = byId(ev.pid);
        if (!p) break;
        if (p === g.local && p._predZoomPending > 0 && performance.now() - (p._predZoomAt || 0) < 400) {
          p._predZoomPending--;
          break;
        }
        if (typeof ev.zoom === 'number') p.zoom = ev.zoom;
        g.onZoom(p);
        break;
      }
      case 'knife': {
        const p = byId(ev.pid);
        if (p) g.onKnife(p, ev.heavy);
        break;
      }
      case 'pin': {
        const p = byId(ev.pid);
        if (p) g.onPin(p);
        break;
      }
      case 'throw': {
        const p = byId(ev.pid);
        if (p) g.onThrow(p);
        break;
      }
      case 'purchases': {
        if (g.local && Array.isArray(ev.list)) {
          g.local.roundPurchases = ev.list.map(x => ({ id: x.id, price: x.price, _clientOk: x.ok }));
          if (g.hud?.buyOpen) g.hud.renderBuy();
        }
        break;
      }
      case 'toast': {
        if (ev.text) g.hud?.message(String(ev.text), ev.dur || 2.8, !!ev.important);
        break;
      }
    }
  }
}
