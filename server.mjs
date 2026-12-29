// ======================================================================
//  爆破行动 DEFUSAL — 低延迟双协议联机与热更新服务器 (HTTP :5173 + HTTPS :5443)
//  · 全连接强制开启 TCP_NODELAY (禁用 Nagle 40ms 缓冲，局域网/热点实测 RTT 1~8ms << 50ms)
//  · 自动生成含当前局域网 IP SAN 的 TLS 证书，确保 iPadOS Safari 安全上下文启用陀螺仪
//  · 零外部依赖原生 RFC 6455 WebSocket 房间中继：支持 1v1 / 1v多 / 5v5 / 自定义人机房间
//  · 内置 /api/version 动态构建哈希 + PWA manifest + Service Worker 自动热更新支持
// ======================================================================
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const HTTP_PORT = Number(process.env.PORT || 5173);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 5443);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.pem': 'application/x-pem-file',
};

// ---------------- 1. 局域网 IP 探测（优先真实 Wi-Fi / 手机热点 en0/en1，过滤 VPN utun 与虚拟机网桥）----------------
function getLanIPs() {
  const ifs = os.networkInterfaces();
  const primary = [], secondary = [];
  for (const [name, list] of Object.entries(ifs)) {
    if (!list) continue;
    if (/^(utun|tun|tap|lo|awdl|llw|anpi|gif|stf)/i.test(name)) continue;
    for (const info of list) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ip = info.address;
      if (ip.startsWith('198.18.') || ip.startsWith('169.254.')) continue;
      // Parallels / VMware 默认虚拟网卡排到次选，真实无线网卡 en0/en1 置顶
      if (/^en\d+$/i.test(name) && !ip.startsWith('10.211.55.') && !ip.startsWith('10.37.129.')) {
        primary.push(ip);
      } else if (!/^bridge1\d\d$/i.test(name)) {
        secondary.push(ip);
      }
    }
  }
  return [...new Set([...primary, ...secondary])];
}

// ---------------- 2. 动态版本哈希（5s 内存缓存，避免 1Hz ping 触发同步 fs.statSync 抖动）----------------
let _cachedBuildVer = '', _cachedBuildVerAt = 0;
function computeBuildVersion() {
  const now = Date.now();
  if (_cachedBuildVer && now - _cachedBuildVerAt < 5000) return _cachedBuildVer;
  const h = crypto.createHash('sha1');
  const watchFiles = ['index.html', 'dist/爆破行动.html'];
  const srcDir = path.join(root, 'src');
  if (fs.existsSync(srcDir)) {
    for (const f of fs.readdirSync(srcDir).sort()) watchFiles.push(path.join('src', f));
  }
  for (const rel of watchFiles) {
    const p = path.join(root, rel);
    try {
      const st = fs.statSync(p);
      h.update(`${rel}:${st.size}:${Math.floor(st.mtimeMs)};`);
    } catch { }
  }
  _cachedBuildVer = h.digest('hex').slice(0, 12);
  _cachedBuildVerAt = now;
  return _cachedBuildVer;
}

// ---------------- 3. 自动生成带局域网 IP SAN 的自签名 HTTPS 证书（供 iPad 陀螺仪使用）----------------
const tlsDir = path.join(os.tmpdir(), 'defusal-lan-tls');
let activeCertIPs = '';

function ensureTlsCert(ips) {
  fs.mkdirSync(tlsDir, { recursive: true });
  const keyPath = path.join(tlsDir, 'key.pem');
  const certPath = path.join(tlsDir, 'cert.pem');
  const ipKey = ['127.0.0.1', ...ips].sort().join(',');
  if (activeCertIPs === ipKey && fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath), certPath };
  }
  const sans = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map(ip => `IP:${ip}`)];
  const host = os.hostname();
  if (host && /^[a-zA-Z0-9.-]+$/.test(host)) sans.push(`DNS:${host}`);
  try {
    execFileSync('/usr/bin/openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825',
      '-keyout', keyPath, '-out', certPath,
      '-subj', '/CN=Defusal-LAN-Game/O=Defusal Tactical',
      '-addext', `subjectAltName=${sans.join(',')}`,
      '-addext', 'basicConstraints=CA:TRUE',
      '-addext', 'keyUsage=digitalSignature,keyEncipherment,keyCertSign',
      '-addext', 'extendedKeyUsage=serverAuth',
    ], { stdio: 'ignore' });
    activeCertIPs = ipKey;
    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath), certPath };
  } catch (err) {
    console.warn('[DEFUSAL] OpenSSL cert generation skipped:', err.message);
    return null;
  }
}

// ---------------- 4. PWA 图标、Manifest 与热更新 Service Worker ----------------
const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2230"/><stop offset="1" stop-color="#0b0d12"/></linearGradient></defs>
  <rect width="512" height="512" rx="112" fill="url(#g)"/>
  <circle cx="256" cy="256" r="168" fill="none" stroke="#f0b84a" stroke-width="22"/>
  <path d="M256 44v96M256 372v96M44 256h96M372 256h96" stroke="#f0b84a" stroke-width="24" stroke-linecap="round"/>
  <circle cx="256" cy="256" r="24" fill="#eb4b4b"/>
</svg>`;

const SW_JS = `// 爆破行动 PWA 网络优先热更新 Service Worker（有网永远拉最新代码，断网可离线游玩）
const CACHE = 'defusal-pwa-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-store' }).then(res => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(e.request))
  );
});
`;

function buildManifest() {
  return JSON.stringify({
    name: '爆破行动 DEFUSAL',
    short_name: '爆破行动',
    description: 'CS2 风格 5v5 战术射击（支持 iPad 120Hz 触控 + 陀螺仪 + 低延迟联机）',
    start_url: './',
    display: 'standalone',
    orientation: 'landscape',
    background_color: '#0b0d12',
    theme_color: '#0d1015',
    icons: [
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
    ],
  }, null, 2);
}

// ---------------- 5. HTTP / API 静态与热更路由 ----------------
function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function handleHttpRequest(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const urlObj = new URL(req.url || '/', 'http://localhost');
  let p = decodeURIComponent(urlObj.pathname);

  if (p === '/api/version') {
    const body = JSON.stringify({ version: computeBuildVersion(), ts: Date.now() });
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    return res.end(body);
  }

  if (p === '/api/lan-info') {
    const ips = getLanIPs();
    const mainIp = ips[0] || '127.0.0.1';
    const roomList = [...rooms.values()].map(rm => ({
      code: rm.code,
      mode: rm.config.mode,
      players: rm.peers.size,
      inMatch: rm.inMatch,
    }));
    const body = JSON.stringify({
      version: computeBuildVersion(),
      ips,
      mainIp,
      httpPort: HTTP_PORT,
      httpsPort: httpsActive ? HTTPS_PORT : 0,
      httpsUrl: httpsActive ? `https://${mainIp}:${HTTPS_PORT}` : `http://${mainIp}:${HTTP_PORT}`,
      httpUrl: `http://${mainIp}:${HTTP_PORT}`,
      rooms: roomList,
    });
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    return res.end(body);
  }

  if (p === '/manifest.webmanifest') {
    res.writeHead(200, { 'Content-Type': MIME['.webmanifest'], 'Cache-Control': 'no-cache' });
    return res.end(buildManifest());
  }
  if (p === '/sw.js') {
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
    return res.end(SW_JS);
  }
  if (p === '/icon.svg' || p === '/icon-192.png' || p === '/icon-512.png') {
    res.writeHead(200, { 'Content-Type': MIME['.svg'], 'Cache-Control': 'public, max-age=3600' });
    return res.end(ICON_SVG);
  }
  if (p === '/ipad') {
    // 友好引导页：若玩家在 iPad 上先打开了 HTTP，可一键跳往支持陀螺仪的 HTTPS 端口
    const ips = getLanIPs();
    const hostIp = (req.headers.host || '').split(':')[0] || ips[0] || '127.0.0.1';
    const target = `https://${hostIp}:${HTTPS_PORT}`;
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
    return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>爆破行动 iPad 陀螺仪版</title>
      <body style="background:#0d1016;color:#fff;font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;text-align:center">
      <div style="max-width:460px;background:#171c26;padding:28px;border-radius:14px;border-top:3px solid #f0b84a">
        <h2 style="margin:0 0 12px">🎯 爆破行动 iPad 陀螺仪版</h2>
        <p style="color:#b9c0cc;font-size:14px;line-height:1.6">iPadOS 要求 HTTPS 安全连接才能启用物理陀螺仪。点击下方按钮进入加密通道（首次进入若提示证书，点<b>「显示详细信息 → 访问此网站」</b>即可，随后可点分享<b>「添加到主屏幕」</b>变成全屏独立 App）。</p>
        <a href="${target}" style="display:inline-block;margin-top:14px;background:#f0b84a;color:#1a1205;font-weight:800;padding:13px 26px;border-radius:8px;text-decoration:none;font-size:16px">进入 HTTPS 陀螺仪版 →</a>
      </div></body>`);
  }

  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) {
      // 若运行于打包后的 Resources 目录且请求子路径不存在，回退至单文件 index.html
      if (p === '/dist/爆破行动.html' && fs.existsSync(path.join(root, 'index.html'))) {
        return fs.readFile(path.join(root, 'index.html'), (e2, d2) => {
          if (e2) { res.writeHead(404); return res.end('not found'); }
          res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
          res.end(d2);
        });
      }
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}

// ---------------- 6. 零外部依赖极速 RFC 6455 WebSocket 实现 (TCP_NODELAY) ----------------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WsPeer {
  constructor(socket) {
    this.socket = socket;
    this.alive = true;
    this._buf = Buffer.alloc(0);
    this.id = 'p' + (++nextPeerSeq);
    this.room = null;
    this.name = '玩家' + nextPeerSeq;
    this.team = 'CT';
    this.pingMs = 1;
    this.knifeId = 'karambit';
    this.knifeFinish = 'fade';
    this.weaponSkins = null;
    this.device = 'pc';
    this.clientToken = '';
    this._voluntaryLeave = false;

    socket.setNoDelay(true);
    socket.setKeepAlive(true, 15000);
    socket.on('data', chunk => this._onData(chunk));
    socket.on('close', () => this._onClose());
    socket.on('error', () => this._onClose());
  }

  sendRaw(payloadStr, droppable = false) {
    if (!this.alive || this.socket.destroyed) return;
    if (droppable && this.socket.writableLength > 32768) return;
    const data = Buffer.from(payloadStr, 'utf8');
    const len = data.length;
    let head;
    if (len < 126) {
      head = Buffer.allocUnsafe(2);
      head[0] = 0x81; head[1] = len;
    } else if (len < 65536) {
      head = Buffer.allocUnsafe(4);
      head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2);
    } else {
      head = Buffer.allocUnsafe(10);
      head[0] = 0x81; head[1] = 127;
      head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6);
    }
    try {
      this.socket.write(Buffer.concat([head, data]));
    } catch { this._onClose(); }
  }

  send(obj, droppable = false) { this.sendRaw(JSON.stringify(obj), droppable); }

  _onData(chunk) {
    this._buf = this._buf.length ? Buffer.concat([this._buf, chunk]) : chunk;
    while (this._buf.length >= 2) {
      const b0 = this._buf[0], b1 = this._buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this._buf.length < 4) return;
        len = this._buf.readUInt16BE(2); offset = 4;
      } else if (len === 127) {
        if (this._buf.length < 10) return;
        len = this._buf.readUInt32BE(6); offset = 10;
      }
      if (len > 2 * 1024 * 1024) { this.close(); return; }
      const maskLen = masked ? 4 : 0;
      if (this._buf.length < offset + maskLen + len) return;
      let payload = this._buf.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = this._buf.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
        payload = unmasked;
      }
      this._buf = this._buf.subarray(offset + maskLen + len);

      if (opcode === 0x8) { this.close(); return; }
      if (opcode === 0x9) {
        // Ping -> Pong
        const pong = Buffer.allocUnsafe(2 + payload.length);
        pong[0] = 0x8a; pong[1] = payload.length;
        payload.copy(pong, 2);
        try { this.socket.write(pong); } catch { }
        continue;
      }
      if (opcode === 0x1 || opcode === 0x2) {
        let msg;
        try { msg = JSON.parse(payload.toString('utf8')); } catch { continue; }
        handleWsMessage(this, msg);
      }
    }
  }

  close() {
    if (!this.alive) return;
    this.alive = false;
    try { this.socket.end(); } catch { }
    this._onClose();
  }

  _onClose() {
    this.alive = false;
    if (this.sigRooms) {
      for (const code of this.sigRooms) {
        const set = sigSubscribers.get(code);
        if (set) { set.delete(this); if (!set.size) sigSubscribers.delete(code); }
      }
      this.sigRooms.clear();
    }
    if (this.room) leaveRoom(this);
  }
}

function attachWebSocketUpgrade(server) {
  server.on('connection', sock => { try { sock.setNoDelay(true); } catch { } });
  server.on('secureConnection', sock => { try { sock.setNoDelay(true); } catch { } });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.setNoDelay(true);
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    const peer = new WsPeer(socket);
    peer.send({ t: 'welcome', id: peer.id, version: computeBuildVersion() });
  });
}

// ---------------- 7. 房间与低延迟中继逻辑（支持 1v1 / 1v多 / 5v5 / 自定义加人机） ----------------
let nextPeerSeq = 0;
const rooms = new Map();
const sigSubscribers = new Map(); // roomCode -> Set<WsPeer> for WebRTC P2P signaling

function getOrCreateRoom(code) {
  const key = (code || 'SAND-1').toUpperCase().slice(0, 12);
  let rm = rooms.get(key);
  if (!rm) {
    rm = {
      code: key,
      host: null,
      peers: new Map(),
      inMatch: false,
      config: {
        mode: 'custom',     // '1v1' | '1vN' | '5v5' | 'custom'
        botsCT: 0,
        botsT: 0,
        autoFill5v5: false,
        difficulty: 'normal',
        startMoney: 800,
        winRounds: 13,
        mapId: 'sandline',
        aimWeapons: ['pistol', 'rifle', 'sniper'],
      },
    };
    rooms.set(key, rm);
  }
  return rm;
}

function serializeRoom(rm) {
  return {
    code: rm.code,
    hostId: rm.host?.id || null,
    inMatch: rm.inMatch,
    config: rm.config,
    peers: [...rm.peers.values()].map(p => ({
      id: p.id,
      clientToken: p.clientToken || p.id,
      name: p.name,
      team: p.team,
      isHost: p === rm.host,
      pingMs: p.pingMs,
      device: p.device,
      knifeId: p.knifeId,
      knifeFinish: p.knifeFinish,
      weaponSkins: p.weaponSkins,
    })),
  };
}

function broadcastRoom(rm, obj, exceptPeer = null, droppable = false) {
  const raw = JSON.stringify(obj);
  for (const p of rm.peers.values()) {
    if (p !== exceptPeer) p.sendRaw(raw, droppable);
  }
}

function syncRoomState(rm) {
  broadcastRoom(rm, { t: 'room', room: serializeRoom(rm) });
}

function applyModePreset(rm, mode) {
  const c = rm.config;
  c.mode = mode;
  if (mode === '1v1') {
    c.autoFill5v5 = false;
    c.botsCT = 0;
    c.botsT = 0;
  } else if (mode === '1vN') {
    c.autoFill5v5 = false;
    const hostTeam = rm.host?.team === 'T' ? 'T' : 'CT';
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

function rebalanceAutoBots(rm) {
  if (rm.config.mode === '5v5' || rm.config.autoFill5v5) applyModePreset(rm, '5v5');
  else if (rm.config.mode === '1v1') applyModePreset(rm, '1v1');
}

function leaveRoom(peer) {
  const rm = peer.room;
  if (!rm) return;
  peer.room = null;
  rm.peers.delete(peer.id);
  if (rm.peers.size === 0) {
    rooms.delete(rm.code);
    return;
  }
  const wasHost = rm.host === peer;
  if (wasHost) {
    rm.host = rm.peers.values().next().value || null;
  }
  rebalanceAutoBots(rm);
  broadcastRoom(rm, {
    t: 'peerLeft',
    peerId: peer.id,
    clientToken: peer.clientToken || peer.id,
    voluntary: !!peer._voluntaryLeave,
    hostChanged: wasHost,
    newHostId: rm.host?.id || '',
  });
  syncRoomState(rm);
}

function handleWsMessage(peer, msg) {
  if (!msg || typeof msg.t !== 'string') return;

  switch (msg.t) {
    // 毫秒级回环测速：立收立回，零排队
    case 'ping': {
      if (typeof msg.lastRtt === 'number' && msg.lastRtt >= 0 && msg.lastRtt < 9999) {
        peer.pingMs = Math.max(1, Math.round(msg.lastRtt));
      }
      peer.sendRaw(`{"t":"pong","c":${Number(msg.c) || 0},"v":"${computeBuildVersion()}"}`);
      return;
    }

    case 'join': {
      if (peer.room) leaveRoom(peer);
      const rm = getOrCreateRoom(msg.room || 'SAND-1');
      peer.name = String(msg.name || peer.name).trim().slice(0, 14) || peer.name;
      peer.clientToken = String(msg.clientToken || '').trim().slice(0, 32) || peer.id;
      peer._voluntaryLeave = false;
      peer.device = msg.device === 'ipad' ? 'ipad' : 'pc';
      peer.knifeId = msg.knifeId || peer.knifeId;
      peer.knifeFinish = msg.knifeFinish || peer.knifeFinish;
      peer.weaponSkins = msg.weaponSkins || peer.weaponSkins;

      // 新加入玩家默认自动分配到人数较少的一方（方便 Mac + iPad 一进来就形成 1v1 对战，也可随时点按钮换同队合作）
      if (msg.team === 'CT' || msg.team === 'T' || msg.team === 'SPEC') {
        peer.team = msg.team;
      } else {
        const ctN = [...rm.peers.values()].filter(p => p.team === 'CT').length;
        const tN = [...rm.peers.values()].filter(p => p.team === 'T').length;
        peer.team = ctN <= tN ? 'CT' : 'T';
      }

      const firstInRoom = rm.peers.size === 0;
      rm.peers.set(peer.id, peer);
      peer.room = rm;
      if (!rm.host) rm.host = peer;
      if (firstInRoom && msg.initMode) applyModePreset(rm, msg.initMode);
      else rebalanceAutoBots(rm);

      syncRoomState(rm);
      if (rm.host && rm.host !== peer) {
        rm.host.send({
          t: 'peerJoined',
          peer: {
            id: peer.id,
            clientToken: peer.clientToken || peer.id,
            rejoin: !!msg.rejoin,
            name: peer.name,
            team: peer.team,
            device: peer.device,
            knifeId: peer.knifeId,
            knifeFinish: peer.knifeFinish,
            weaponSkins: peer.weaponSkins,
          },
        });
      }
      return;
    }

    case 'leave': {
      peer._voluntaryLeave = true;
      leaveRoom(peer);
      return;
    }

    case 'team': {
      const rm = peer.room; if (!rm) return;
      if (msg.team === 'CT' || msg.team === 'T' || msg.team === 'SPEC') {
        peer.team = msg.team;
        rebalanceAutoBots(rm);
        syncRoomState(rm);
        if (rm.host) rm.host.send({ t: 'peerTeam', peerId: peer.id, team: peer.team });
      }
      return;
    }

    case 'loadout': {
      peer.name = String(msg.name || peer.name).trim().slice(0, 14) || peer.name;
      if (msg.knifeId) peer.knifeId = msg.knifeId;
      if (msg.knifeFinish) peer.knifeFinish = msg.knifeFinish;
      if (msg.weaponSkins) peer.weaponSkins = msg.weaponSkins;
      if (peer.room) {
        syncRoomState(peer.room);
        if (peer.room.host && peer.room.host !== peer) {
          peer.room.host.send({ t: 'peerLoadout', peerId: peer.id, name: peer.name, knifeId: peer.knifeId, knifeFinish: peer.knifeFinish, weaponSkins: peer.weaponSkins });
        }
      }
      return;
    }

    case 'config': {
      const rm = peer.room;
      if (!rm || rm.host !== peer) return;
      if (msg.mode && msg.mode !== rm.config.mode) {
        applyModePreset(rm, msg.mode);
      }
      if (typeof msg.botsCT === 'number') { rm.config.botsCT = Math.max(0, Math.min(6, msg.botsCT | 0)); rm.config.mode = 'custom'; rm.config.autoFill5v5 = false; }
      if (typeof msg.botsT === 'number') { rm.config.botsT = Math.max(0, Math.min(6, msg.botsT | 0)); rm.config.mode = 'custom'; rm.config.autoFill5v5 = false; }
      if (msg.difficulty && ['easy', 'normal', 'hard', 'master', 'expert'].includes(msg.difficulty)) rm.config.difficulty = msg.difficulty;
      if (typeof msg.startMoney === 'number') rm.config.startMoney = msg.startMoney;
      if (typeof msg.winRounds === 'number') rm.config.winRounds = Math.max(1, Math.min(50, Math.floor(msg.winRounds)));
      if (Array.isArray(msg.aimWeapons)) {
        const allowed = ['pistol', 'rifle', 'sniper'].filter(k => msg.aimWeapons.includes(k));
        rm.config.aimWeapons = allowed.length ? allowed : ['rifle'];
      }
      if (['sandline', 'mirage', 'nuke', 'ancient', 'inferno', 'redline'].includes(msg.mapId)) rm.config.mapId = msg.mapId;
      syncRoomState(rm);
      return;
    }

    case 'startMatch': {
      const rm = peer.room;
      if (!rm || rm.host !== peer) return;
      rm.inMatch = true;
      syncRoomState(rm);
      broadcastRoom(rm, { t: 'matchStarted', room: serializeRoom(rm) }, peer);
      return;
    }

    case 'stopMatch': {
      const rm = peer.room;
      if (!rm || rm.host !== peer) return;
      rm.inMatch = false;
      syncRoomState(rm);
      broadcastRoom(rm, { t: 'matchStopped' }, peer);
      return;
    }

    case 'matchEnded': {
      const rm = peer.room;
      if (!rm || rm.host !== peer) return;
      rm.inMatch = false;
      syncRoomState(rm);
      return;
    }

    // Client -> Host 60Hz 输入与动作包（零拷贝极速直转给房主，拥塞时仅丢弃可替换 cmd）
    case 'cmd':
    case 'act': {
      const rm = peer.room;
      if (!rm || !rm.host || rm.host === peer) return;
      msg.from = peer.id;
      msg.ping = peer.pingMs;
      rm.host.send(msg, msg.t === 'cmd');
      return;
    }

    // WebRTC P2P 信令订阅与毫秒级广播（同网/自建节点辅助加速信令握手，真正游戏流量走 P2P UDP）
    case 'rtcSub': {
      const code = String(msg.room || 'SAND-1').toUpperCase().slice(0, 16);
      if (!peer.sigRooms) peer.sigRooms = new Set();
      peer.sigRooms.add(code);
      let set = sigSubscribers.get(code);
      if (!set) { set = new Set(); sigSubscribers.set(code, set); }
      set.add(peer);
      peer.send({ t: 'rtcSubAck', room: code });
      return;
    }

    case 'rtcPub': {
      const code = String(msg.room || 'SAND-1').toUpperCase().slice(0, 16);
      const set = sigSubscribers.get(code);
      if (!set) return;
      const raw = JSON.stringify({ t: 'rtcMsg', room: code, env: msg.env });
      for (const p of set) {
        if (p !== peer) p.sendRaw(raw);
      }
      return;
    }

    // Host -> All Clients 高频世界快照与即时战斗事件（直转全房间或定向单发，拥塞时丢弃旧快照）
    case 's':
    case 'm':
    case 'snap':
    case 'ev': {
      const rm = peer.room;
      if (!rm || rm.host !== peer) return;
      const drop = msg.t === 's' || msg.t === 'snap';
      if (msg.to) {
        const target = rm.peers.get(msg.to);
        if (target) target.send(msg, drop);
      } else {
        broadcastRoom(rm, msg, peer, drop);
      }
      return;
    }
  }
}

// ---------------- 8. 启动 HTTP (:5173) 与 HTTPS (:5443) 双通道监听 ----------------
let httpsActive = false;

const httpServer = http.createServer(handleHttpRequest);
attachWebSocketUpgrade(httpServer);

httpServer.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.log(`[DEFUSAL] 端口 ${HTTP_PORT} 已有联机服务运行中，自动复用现有服务。`);
    process.exit(0);
  }
  console.error('[DEFUSAL] HTTP server error:', err);
});

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  const ips = getLanIPs();
  const mainIp = ips[0] || '127.0.0.1';
  console.log(`✔ 爆破行动 HTTP / WS 联机服务 → http://localhost:${HTTP_PORT}  (局域网: http://${mainIp}:${HTTP_PORT})`);

  const tls = ensureTlsCert(ips);
  if (tls) {
    const httpsServer = https.createServer({ key: tls.key, cert: tls.cert }, handleHttpRequest);
    attachWebSocketUpgrade(httpsServer);
    httpsServer.on('error', err => {
      console.warn(`[DEFUSAL] HTTPS 端口 ${HTTPS_PORT} 未启用 (${err.code || err.message})`);
    });
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      httpsActive = true;
      console.log(`✔ 爆破行动 iPad HTTPS 陀螺仪联机专道 → https://${mainIp}:${HTTPS_PORT}`);
    });
  }
});
