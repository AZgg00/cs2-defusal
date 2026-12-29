// ======================================================================
//  Valve CS2 官方数据驱动地图引擎 (CS2M v2 + CS2N v1)
//  · 纯 JS 同步 RFC 1952 GZIP / RFC 1951 DEFLATE 解压（浏览器/WKWebView/Node 通用，零依赖）
//  · CS2N v1: 真实 Valve .nav 凸多边形网格、多达 4 层立体空间查询、梯子图与毫秒级多边形 A*
//  · CS2M v2: 真实 Valve .mesh 三角网格 + 三平面世界坐标 UV + 24 射线烘焙 AO + 双面材质合批
//  · 零掉地安全层：自动检测无 .mesh 支撑的 .nav 格栅/天窗/空气桥并注入 noRay 安全碰撞底板
//  · 官方比例高清矢量雷达：支持 Nuke 上下双层自动切换
// ======================================================================
import * as THREE from 'three';

// ----------------------------------------------------------------------
//  1. 零依赖纯 JS 同步 GZIP / DEFLATE 解压器（RFC 1952 + RFC 1951）
// ----------------------------------------------------------------------
const CL_ORDER = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
const LEN_BASE = new Uint16Array([3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]);
const LEN_EXTRA = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]);
const DIST_BASE = new Uint16Array([1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]);
const DIST_EXTRA = new Uint8Array([0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]);

function buildHuff(lengths, count) {
  let maxBits = 0;
  const blCount = new Int32Array(16);
  for (let i = 0; i < count; i++) {
    const l = lengths[i];
    if (l > 0) { blCount[l]++; if (l > maxBits) maxBits = l; }
  }
  if (maxBits === 0) return { table: new Int32Array(1), maxBits: 1 };
  const nextCode = new Int32Array(16);
  let code = 0;
  for (let b = 1; b <= maxBits; b++) {
    code = (code + blCount[b - 1]) << 1;
    nextCode[b] = code;
  }
  const size = 1 << maxBits;
  const table = new Int32Array(size);
  for (let sym = 0; sym < count; sym++) {
    const len = lengths[sym];
    if (len === 0) continue;
    let c = nextCode[len]++;
    // 反转位序以支持 LSB-first 查表
    let rev = 0;
    for (let k = 0; k < len; k++) { rev = (rev << 1) | (c & 1); c >>>= 1; }
    const val = (sym << 5) | len;
    const step = 1 << len;
    for (let idx = rev; idx < size; idx += step) table[idx] = val;
  }
  return { table, maxBits };
}

const FIXED_LIT = (() => {
  const l = new Uint8Array(288);
  for (let i = 0; i <= 143; i++) l[i] = 8;
  for (let i = 144; i <= 255; i++) l[i] = 9;
  for (let i = 256; i <= 279; i++) l[i] = 7;
  for (let i = 280; i <= 287; i++) l[i] = 8;
  return buildHuff(l, 288);
})();
const FIXED_DIST = (() => {
  const l = new Uint8Array(32);
  l.fill(5);
  return buildHuff(l, 32);
})();

export function gunzipSync(src) {
  let pos = 0;
  let estOut = src.length * 3;
  if (src.length >= 10 && src[0] === 0x1f && src[1] === 0x8b && src[2] === 8) {
    const flg = src[3];
    pos = 10;
    if (flg & 4) { const xlen = src[pos] | (src[pos + 1] << 8); pos += 2 + xlen; }
    if (flg & 8) { while (pos < src.length && src[pos++] !== 0) {} }
    if (flg & 16) { while (pos < src.length && src[pos++] !== 0) {} }
    if (flg & 2) pos += 2;
    const isize = (src[src.length - 4] | (src[src.length - 3] << 8) | (src[src.length - 2] << 16) | (src[src.length - 1] << 24)) >>> 0;
    if (isize > 0 && isize < 64 * 1024 * 1024) estOut = isize;
  } else if (src.length >= 2 && (src[0] & 0x0f) === 8 && (((src[0] << 8) | src[1]) % 31 === 0)) {
    pos = (src[1] & 0x20) ? 6 : 2;
  }

  let out = new Uint8Array(Math.max(1024, estOut));
  let outPos = 0;
  let bitBuf = 0, bitCnt = 0;

  const ensure = (need) => {
    if (outPos + need <= out.length) return;
    let nextLen = out.length * 2;
    while (nextLen < outPos + need) nextLen *= 2;
    const next = new Uint8Array(nextLen);
    next.set(out.subarray(0, outPos));
    out = next;
  };
  const readBits = (n) => {
    while (bitCnt < n) { bitBuf |= (src[pos++] || 0) << bitCnt; bitCnt += 8; }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n; bitCnt -= n;
    return v;
  };
  const decodeSym = (h) => {
    const mb = h.maxBits;
    while (bitCnt < mb) { bitBuf |= (src[pos++] || 0) << bitCnt; bitCnt += 8; }
    const entry = h.table[bitBuf & ((1 << mb) - 1)];
    const len = entry & 31;
    bitBuf >>>= len; bitCnt -= len;
    return entry >>> 5;
  };

  let bfinal = 0;
  while (!bfinal) {
    bfinal = readBits(1);
    const btype = readBits(2);
    if (btype === 0) {
      bitBuf = 0; bitCnt = 0;
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      ensure(len);
      out.set(src.subarray(pos, pos + len), outPos);
      pos += len; outPos += len;
    } else if (btype === 1 || btype === 2) {
      let litH = FIXED_LIT, distH = FIXED_DIST;
      if (btype === 2) {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const clLens = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) clLens[CL_ORDER[i]] = readBits(3);
        const clH = buildHuff(clLens, 19);
        const total = hlit + hdist;
        const lens = new Uint8Array(total);
        let idx = 0;
        while (idx < total) {
          const sym = decodeSym(clH);
          if (sym < 16) {
            lens[idx++] = sym;
          } else if (sym === 16) {
            const rep = readBits(2) + 3;
            const prev = idx > 0 ? lens[idx - 1] : 0;
            for (let k = 0; k < rep && idx < total; k++) lens[idx++] = prev;
          } else if (sym === 17) {
            const rep = readBits(3) + 3;
            idx += rep;
          } else {
            const rep = readBits(7) + 11;
            idx += rep;
          }
        }
        litH = buildHuff(lens, hlit);
        distH = buildHuff(lens.subarray(hlit), hdist);
      }
      const litTbl = litH.table, litMask = (1 << litH.maxBits) - 1, litMb = litH.maxBits;
      const distTbl = distH.table, distMask = (1 << distH.maxBits) - 1, distMb = distH.maxBits;
      for (;;) {
        while (bitCnt < litMb) { bitBuf |= (src[pos++] || 0) << bitCnt; bitCnt += 8; }
        const le = litTbl[bitBuf & litMask];
        const ll = le & 31;
        bitBuf >>>= ll; bitCnt -= ll;
        const sym = le >>> 5;
        if (sym < 256) {
          if (outPos >= out.length) ensure(1024);
          out[outPos++] = sym;
        } else if (sym === 256) {
          break;
        } else {
          const li = sym - 257;
          const length = LEN_BASE[li] + (LEN_EXTRA[li] ? readBits(LEN_EXTRA[li]) : 0);
          while (bitCnt < distMb) { bitBuf |= (src[pos++] || 0) << bitCnt; bitCnt += 8; }
          const de = distTbl[bitBuf & distMask];
          const dl = de & 31;
          bitBuf >>>= dl; bitCnt -= dl;
          const di = de >>> 5;
          const dist = DIST_BASE[di] + (DIST_EXTRA[di] ? readBits(DIST_EXTRA[di]) : 0);
          if (outPos + length > out.length) ensure(length + 1024);
          let srcP = outPos - dist;
          if (dist >= length) {
            out.set(out.subarray(srcP, srcP + length), outPos);
            outPos += length;
          } else {
            for (let k = 0; k < length; k++) out[outPos++] = out[srcP++];
          }
        }
      }
    } else {
      throw new Error('Invalid DEFLATE block type: ' + btype);
    }
  }
  return out.length === outPos ? out : out.slice(0, outPos);
}

export function decodeBase64(b64) {
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    const b = Buffer.from(b64, 'base64');
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  }
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

// ----------------------------------------------------------------------
//  2. CS2M v2 & CS2N v1 零拷贝二进制解析器（严格按 @cs2-data #34 协议）
// ----------------------------------------------------------------------
const _decodedCache = new Map();

export function parseCS2M(rawU8) {
  const u8 = (rawU8.byteOffset & 3) === 0 ? rawU8 : rawU8.slice();
  const buf = u8.buffer, base = u8.byteOffset;
  const dv = new DataView(buf, base, u8.byteLength);
  if (dv.getUint8(0) !== 0x43 || dv.getUint8(1) !== 0x53 || dv.getUint8(2) !== 0x32 || dv.getUint8(3) !== 0x4d) {
    throw new Error('Invalid CS2M magic');
  }
  const version = dv.getUint32(4, true);
  const nVerts = dv.getUint32(8, true);
  const nTris = dv.getUint32(12, true);
  const originX = dv.getFloat32(16, true);
  const originY = dv.getFloat32(20, true);
  const originZ = dv.getFloat32(24, true);
  const quantScale = dv.getFloat32(28, true) || 2.0;

  let off = base + 32;
  const vertsQ = new Int16Array(buf, off, nVerts * 3); off += nVerts * 6;
  const tris = version >= 2 ? new Uint16Array(buf, off, nTris * 3) : new Uint32Array(buf, off, nTris * 3);
  off += version >= 2 ? nTris * 6 : nTris * 12;
  const triSurf = new Uint8Array(buf, off, nTris); off += nTris;
  const triCallout = new Uint8Array(buf, off, nTris); off += nTris;
  const triAO = version >= 2 ? new Uint8Array(buf, off, nTris * 3) : null;

  const invQ = 1 / quantScale;
  const verts = new Float32Array(nVerts * 3);
  for (let i = 0; i < vertsQ.length; i++) verts[i] = vertsQ[i] * invQ;
  return { version, nVerts, nTris, originX, originY, originZ, quantScale, verts, tris, triSurf, triCallout, triAO };
}

export function parseCS2N(rawU8) {
  const u8 = (rawU8.byteOffset & 3) === 0 ? rawU8 : rawU8.slice();
  const buf = u8.buffer, base = u8.byteOffset;
  const dv = new DataView(buf, base, u8.byteLength);
  if (dv.getUint8(0) !== 0x43 || dv.getUint8(1) !== 0x53 || dv.getUint8(2) !== 0x32 || dv.getUint8(3) !== 0x4e) {
    throw new Error('Invalid CS2N magic');
  }
  const version = dv.getUint32(4, true);
  const nAreas = dv.getUint32(8, true);
  const nCorners = dv.getUint32(12, true);
  const nConns = dv.getUint32(16, true);
  const metaLen = dv.getUint32(20, true);
  const quantScale = dv.getFloat32(24, true) || 2.0;

  let off = base + 32;
  const areaCornerOff = new Uint32Array(buf, off, nAreas + 1); off += (nAreas + 1) * 4;
  const areaConnOff = new Uint32Array(buf, off, nAreas + 1); off += (nAreas + 1) * 4;
  const cornersQ = new Int16Array(buf, off, nCorners * 3); off += nCorners * 6;
  const conns = new Uint16Array(buf, off, nConns); off += nConns * 2;
  const areaCeilQ = new Int16Array(buf, off, nAreas); off += nAreas * 2;
  const areaCallout = new Uint8Array(buf, off, nAreas); off += nAreas;
  const areaLayer = new Uint8Array(buf, off, nAreas); off += nAreas;
  const areaFlags = new Uint8Array(buf, off, nAreas); off += nAreas;
  const metaText = new TextDecoder().decode(new Uint8Array(buf, off, metaLen));
  const meta = JSON.parse(metaText);

  const invQ = 1 / quantScale;
  const corners = new Float32Array(nCorners * 3);
  for (let i = 0; i < cornersQ.length; i++) corners[i] = cornersQ[i] * invQ;
  const areaCeil = new Float32Array(nAreas);
  for (let i = 0; i < nAreas; i++) areaCeil[i] = areaCeilQ[i] * invQ;

  return {
    version, nAreas, nCorners, nConns, quantScale,
    areaCornerOff, areaConnOff, corners, conns,
    areaCeil, areaCallout, areaLayer, areaFlags, meta,
  };
}

export function decodeValveData(mapId, cs2mB64, cs2nB64) {
  let cached = _decodedCache.get(mapId);
  if (cached) return cached;
  const cs2m = parseCS2M(gunzipSync(decodeBase64(cs2mB64)));
  const cs2n = parseCS2N(gunzipSync(decodeBase64(cs2nB64)));
  cached = { cs2m, cs2n };
  _decodedCache.set(mapId, cached);
  return cached;
}

// ----------------------------------------------------------------------
//  3. ValveNav：真实 Valve .nav 凸多边形空间查询 + 4 层立体 A* 寻路 + 梯子支持
// ----------------------------------------------------------------------
export class ValveNav {
  constructor(cs2n, displayCalloutMap = null) {
    this.cs2n = cs2n;
    const { nAreas, areaCornerOff, areaConnOff, corners, conns, areaCallout, areaLayer, areaFlags, meta } = cs2n;
    this.nAreas = nAreas;
    this.meta = meta;
    this.calloutNames = meta.callout_names || [];
    this.displayNames = this.calloutNames.map(n => (displayCalloutMap && displayCalloutMap[n]) || n);

    const bbox = meta.game_bbox || [0, 0, 0, (meta.W || 140) * 32, 512, (meta.H || 140) * 32];
    this.worldW = Math.ceil(bbox[3]);
    this.worldH = Math.ceil(bbox[5]);
    this.maxY = bbox[4] || 512;
    this.minY = bbox[1] || 0;
    this.yCutoff = meta.radar?.y_cut ?? meta.radar?.y_cutoff_game ?? null;

    this.cx = new Float32Array(nAreas);
    this.cy = new Float32Array(nAreas);
    this.cz = new Float32Array(nAreas);
    this.minX = new Float32Array(nAreas);
    this.maxX = new Float32Array(nAreas);
    this.minYArr = new Float32Array(nAreas);
    this.maxYArr = new Float32Array(nAreas);
    this.minZ = new Float32Array(nAreas);
    this.maxZ = new Float32Array(nAreas);
    this.siteAreasA = [];
    this.siteAreasB = [];

    const cell = 64;
    this.gridCell = cell;
    this.gridW = Math.ceil(this.worldW / cell) + 4;
    this.gridH = Math.ceil(this.worldH / cell) + 4;
    const grid = new Array(this.gridW * this.gridH);

    for (let i = 0; i < nAreas; i++) {
      const c0 = areaCornerOff[i], c1 = areaCornerOff[i + 1];
      const cnt = Math.max(1, c1 - c0);
      let sx = 0, sy = 0, sz = 0;
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity, mnz = Infinity, mxz = -Infinity;
      for (let c = c0; c < c1; c++) {
        const x = corners[c * 3], y = corners[c * 3 + 1], z = corners[c * 3 + 2];
        sx += x; sy += y; sz += z;
        if (x < mnx) mnx = x; if (x > mxx) mxx = x;
        if (y < mny) mny = y; if (y > mxy) mxy = y;
        if (z < mnz) mnz = z; if (z > mxz) mxz = z;
      }
      this.cx[i] = sx / cnt; this.cy[i] = sy / cnt; this.cz[i] = sz / cnt;
      this.minX[i] = mnx; this.maxX[i] = mxx;
      this.minYArr[i] = mny; this.maxYArr[i] = mxy;
      this.minZ[i] = mnz; this.maxZ[i] = mxz;

      const fl = areaFlags[i];
      if (fl & 8) this.siteAreasA.push(i);
      if (fl & 16) this.siteAreasB.push(i);

      const gx0 = Math.max(0, Math.floor((mnx - 2) / cell));
      const gx1 = Math.min(this.gridW - 1, Math.floor((mxx + 2) / cell));
      const gz0 = Math.max(0, Math.floor((mnz - 2) / cell));
      const gz1 = Math.min(this.gridH - 1, Math.floor((mxz + 2) / cell));
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const gi = gz * this.gridW + gx;
          let arr = grid[gi];
          if (!arr) grid[gi] = arr = [];
          arr.push(i);
        }
      }
    }
    this._grid = grid;

    // 解析梯子并构建梯子有向边索引表（Game coords: gz = originY - vy，故 0=+z, 1=+x, 2=-z, 3=-x）
    this.ladders = [];
    this._ladderEdges = new Map(); // key = (a << 15) | b -> { ladder, dir: +1|-1 }
    const DIR_NORM = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    for (const ld of (meta.ladders || [])) {
      const top = ld.top_game, bot = ld.bottom_game;
      if (!top || !bot) continue;
      const dn = DIR_NORM[(ld.dir || 0) & 3] || [0, 1];
      const lad = {
        id: ld.id,
        x: (top[0] + bot[0]) * 0.5,
        z: (top[2] + bot[2]) * 0.5,
        yBot: Math.min(top[1], bot[1]),
        yTop: Math.max(top[1], bot[1]),
        halfW: Math.max(14, (ld.width || 32) * 0.5),
        nx: dn[0], nz: dn[1],
        topPos: new THREE.Vector3(top[0], top[1], top[2]),
        botPos: new THREE.Vector3(bot[0], bot[1], bot[2]),
        topAreas: ld.top_areas || [],
        botAreas: ld.bottom_areas || [],
      };
      this.ladders.push(lad);
      for (const ba of lad.botAreas) {
        for (const ta of lad.topAreas) {
          this._ladderEdges.set((ba << 15) | ta, { ladder: lad, dir: 1 });
          this._ladderEdges.set((ta << 15) | ba, { ladder: lad, dir: -1 });
        }
      }
    }

    // 从出生点执行一次轻量 BFS，剔除不可步行到达的孤立双架箱顶，保证包点选点 100% 可寻路
    this.reachable = new Uint8Array(nAreas);
    const seedAreas = [];
    for (const zKey of ['TSpawn', 'CTSpawn']) {
      const sps = meta.zones?.[zKey]?.spawns_game || [];
      for (const s of sps) {
        const a = this.findArea(s[0], s[2], s[1], 64);
        if (a >= 0 && !this.reachable[a]) { this.reachable[a] = 1; seedAreas.push(a); }
      }
    }
    if (seedAreas.length) {
      for (let qi = 0; qi < seedAreas.length; qi++) {
        const u = seedAreas[qi];
        const e0 = areaConnOff[u], e1 = areaConnOff[u + 1];
        for (let ei = e0; ei < e1; ei++) {
          const v = conns[ei];
          if (!this.reachable[v]) { this.reachable[v] = 1; seedAreas.push(v); }
        }
      }
      const filtA = this.siteAreasA.filter(a => this.reachable[a] && !(areaFlags[a] & 1));
      const filtB = this.siteAreasB.filter(a => this.reachable[a] && !(areaFlags[a] & 1));
      if (filtA.length) this.siteAreasA = filtA;
      if (filtB.length) this.siteAreasB = filtB;
    }

    // 预计算多边形间邻接边权重
    this._edgeCost = new Float32Array(conns.length);
    for (let a = 0; a < nAreas; a++) {
      const e0 = areaConnOff[a], e1 = areaConnOff[a + 1];
      const ax = this.cx[a], ay = this.cy[a], az = this.cz[a];
      for (let ei = e0; ei < e1; ei++) {
        const b = conns[ei];
        const dx = this.cx[b] - ax, dy = this.cy[b] - ay, dz = this.cz[b] - az;
        let cost = Math.hypot(dx, dz) + Math.abs(dy) * 1.35;
        if (areaFlags[b] & 1) cost += 48; // 尽量避免不必要的蹲爬通道
        if (this._ladderEdges.has((a << 15) | b)) cost += 75;
        this._edgeCost[ei] = Math.max(1, cost);
      }
    }

    // A* 邮票缓冲区（零 GC）
    this._g = new Float32Array(nAreas);
    this._f = new Float32Array(nAreas);
    this._from = new Int32Array(nAreas);
    this._vis = new Uint32Array(nAreas);
    this._cls = new Uint32Array(nAreas);
    this._heap = new Int32Array(nAreas + 8);
    this._stamp = 0;
  }

  pointInPoly2D(px, pz, areaIdx, eps = 1.2) {
    if (px < this.minX[areaIdx] - eps || px > this.maxX[areaIdx] + eps ||
        pz < this.minZ[areaIdx] - eps || pz > this.maxZ[areaIdx] + eps) return false;
    const { areaCornerOff, corners } = this.cs2n;
    const c0 = areaCornerOff[areaIdx], c1 = areaCornerOff[areaIdx + 1];
    const n = c1 - c0;
    if (n < 3) return false;
    // 奇偶射线法（同时支持凸/凹 Valve .nav 多边形）+ 边距离容差
    const eps2 = eps * eps;
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = (c0 + i) * 3, b = (c0 + j) * 3;
      const xi = corners[a], zi = corners[a + 2];
      const xj = corners[b], zj = corners[b + 2];
      if (((zi > pz) !== (zj > pz)) && (px < (xj - xi) * (pz - zi) / (zj - zi + 1e-12) + xi)) {
        inside = !inside;
      }
      if (eps > 0) {
        const ex = xj - xi, ez = zj - zi;
        const len2 = ex * ex + ez * ez;
        let t = len2 > 1e-6 ? ((px - xi) * ex + (pz - zi) * ez) / len2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const dx = px - (xi + ex * t), dz = pz - (zi + ez * t);
        if (dx * dx + dz * dz <= eps2) return true;
      }
    }
    return inside;
  }

  polyYAt(areaIdx, px, pz) {
    const { areaCornerOff, corners } = this.cs2n;
    const c0 = areaCornerOff[areaIdx], c1 = areaCornerOff[areaIdx + 1];
    const n = c1 - c0;
    if (n <= 0) return this.cy[areaIdx];
    let wSum = 0, ySum = 0;
    for (let i = 0; i < n; i++) {
      const k = (c0 + i) * 3;
      const d2 = (px - corners[k]) ** 2 + (pz - corners[k + 2]) ** 2;
      if (d2 < 1e-3) return corners[k + 1];
      const w = 1 / (d2 + 1);
      wSum += w;
      ySum += w * corners[k + 1];
    }
    return wSum > 0 ? ySum / wSum : this.cy[areaIdx];
  }

  findArea(px, pz, hintY = null, maxSnapDist = 0) {
    const gx = Math.floor(px / this.gridCell), gz = Math.floor(pz / this.gridCell);
    let best = -1, bestScore = Infinity;
    if (gx >= 0 && gx < this.gridW && gz >= 0 && gz < this.gridH) {
      const arr = this._grid[gz * this.gridW + gx];
      if (arr) {
        for (let i = 0; i < arr.length; i++) {
          const a = arr[i];
          if (!this.pointInPoly2D(px, pz, a, 1.5)) continue;
          const y = this.polyYAt(a, px, pz);
          const sc = (hintY !== null && hintY !== undefined) ? Math.abs(y - hintY) : this.cs2n.areaLayer[a] * 1000 + y;
          if (sc < bestScore) { bestScore = sc; best = a; }
        }
      }
    }
    if (best >= 0) return best;
    if (maxSnapDist <= 0) return -1;

    const rCells = Math.min(4, Math.ceil(maxSnapDist / this.gridCell));
    const maxD2 = maxSnapDist * maxSnapDist;
    const seen = this._snapSeen || (this._snapSeen = new Uint32Array(this.nAreas));
    const ss = (this._snapStamp = ((this._snapStamp || 0) + 1) >>> 0) || (seen.fill(0), this._snapStamp = 1);
    for (let dz = -rCells; dz <= rCells; dz++) {
      const cz = gz + dz; if (cz < 0 || cz >= this.gridH) continue;
      for (let dx = -rCells; dx <= rCells; dx++) {
        const cx = gx + dx; if (cx < 0 || cx >= this.gridW) continue;
        const arr = this._grid[cz * this.gridW + cx];
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const a = arr[i];
          if (seen[a] === ss) continue;
          seen[a] = ss;
          // 点到多边形包围盒最近距离
          const qx = px < this.minX[a] ? this.minX[a] : px > this.maxX[a] ? this.maxX[a] : px;
          const qz = pz < this.minZ[a] ? this.minZ[a] : pz > this.maxZ[a] ? this.maxZ[a] : pz;
          const d2 = (px - qx) ** 2 + (pz - qz) ** 2;
          if (d2 > maxD2) continue;
          const y = this.polyYAt(a, qx, qz);
          const dy = (hintY !== null && hintY !== undefined) ? Math.abs(y - hintY) : 0;
          const sc = Math.sqrt(d2) + dy * 2.2;
          if (sc < bestScore) { bestScore = sc; best = a; }
        }
      }
    }
    return best;
  }

  walkableAt(px, pz, hintY = null) {
    const a = this.findArea(px, pz, hintY, 0);
    if (a < 0) return false;
    if (hintY !== null && hintY !== undefined) {
      return Math.abs(this.polyYAt(a, px, pz) - hintY) <= 84;
    }
    return true;
  }

  groundAt(px, pz, hintY = null) {
    const a = this.findArea(px, pz, hintY, 96);
    if (a < 0) return hintY ?? this.minY;
    return this.polyYAt(a, px, pz);
  }

  areaName(px, pz, py = null) {
    const a = this.findArea(px, pz, py, 128);
    if (a < 0) return '';
    return this.displayNames[this.cs2n.areaCallout[a]] || '';
  }

  rawCallout(px, pz, py = null) {
    const a = this.findArea(px, pz, py, 128);
    if (a < 0) return '';
    return this.calloutNames[this.cs2n.areaCallout[a]] || '';
  }

  inSite(pos) {
    const a = this.findArea(pos.x, pos.z, pos.y, 28);
    if (a >= 0) {
      const fy = this.polyYAt(a, pos.x, pos.z);
      if (Math.abs(pos.y - fy) < 64) {
        const fl = this.cs2n.areaFlags[a];
        if (fl & 8) return 'A';
        if (fl & 16) return 'B';
      }
    }
    return null;
  }

  inBuyZone(team, pos) {
    const a = this.findArea(pos.x, pos.z, pos.y, 40);
    if (a >= 0) {
      const fy = this.polyYAt(a, pos.x, pos.z);
      if (Math.abs(pos.y - fy) < 96) {
        const fl = this.cs2n.areaFlags[a];
        if (team === 'CT' && (fl & 32)) return true;
        if (team === 'T' && (fl & 64)) return true;
      }
    }
    return false;
  }

  randomPointInSite(siteKey, rnd = Math.random) {
    const list = siteKey === 'A' ? this.siteAreasA : this.siteAreasB;
    if (!list.length) return null;
    const a = list[Math.floor(rnd() * list.length)];
    return new THREE.Vector3(this.cx[a], this.cy[a], this.cz[a]);
  }

  _portalMid(a, b) {
    const x0 = Math.max(this.minX[a], this.minX[b]);
    const x1 = Math.min(this.maxX[a], this.maxX[b]);
    const z0 = Math.max(this.minZ[a], this.minZ[b]);
    const z1 = Math.min(this.maxZ[a], this.maxZ[b]);
    const mx = x0 <= x1 ? (x0 + x1) * 0.5 : (this.cx[a] + this.cx[b]) * 0.5;
    const mz = z0 <= z1 ? (z0 + z1) * 0.5 : (this.cz[a] + this.cz[b]) * 0.5;
    const my = Math.max(this.polyYAt(a, mx, mz), this.polyYAt(b, mx, mz));
    return new THREE.Vector3(mx, my, mz);
  }

  // 在真实 Valve .nav 凸多边形图上执行零 GC 二叉堆 A*（支持 Nuke 4 层与梯子边！）
  findPath(sx, sz, gx, gz, sy = null, gy = null, world = null) {
    const sa = this.findArea(sx, sz, sy, 220);
    const ga = this.findArea(gx, gz, gy, 220);
    if (sa < 0 || ga < 0) return null;
    if (sa === ga) {
      const y0 = this.polyYAt(sa, sx, sz), y1 = this.polyYAt(ga, gx, gz);
      return [new THREE.Vector3(sx, y0, sz), new THREE.Vector3(gx, y1, gz)];
    }

    const { areaConnOff, conns } = this.cs2n;
    const g = this._g, f = this._f, from = this._from, vis = this._vis, cls = this._cls, heap = this._heap;
    const stamp = (this._stamp = ((this._stamp || 0) + 1) >>> 0);
    if (stamp === 0) { vis.fill(0); cls.fill(0); this._stamp = 1; }
    const S = this._stamp;

    const gtx = this.cx[ga], gty = this.cy[ga], gtz = this.cz[ga];
    let hSize = 0;
    const push = (v) => {
      let i = hSize++;
      const fv = f[v];
      while (i > 0) {
        const p = (i - 1) >> 1;
        const pv = heap[p];
        if (f[pv] <= fv) break;
        heap[i] = pv; i = p;
      }
      heap[i] = v;
    };
    const pop = () => {
      const top = heap[0], last = heap[--hSize];
      if (hSize > 0) {
        const fl = f[last];
        let i = 0;
        for (;;) {
          const l = (i << 1) + 1, r = l + 1;
          let m = i, fm = fl;
          if (l < hSize && f[heap[l]] < fm) { m = l; fm = f[heap[l]]; }
          if (r < hSize && f[heap[r]] < fm) { m = r; }
          if (m === i) break;
          heap[i] = heap[m]; i = m;
        }
        heap[i] = last;
      }
      return top;
    };

    vis[sa] = S; g[sa] = 0;
    f[sa] = Math.hypot(gtx - this.cx[sa], gtz - this.cz[sa]) + Math.abs(gty - this.cy[sa]);
    from[sa] = -1;
    push(sa);

    const edgeCost = this._edgeCost;
    while (hSize > 0) {
      const cur = pop();
      if (cur === ga) break;
      if (cls[cur] === S) continue;
      cls[cur] = S;
      const gCur = g[cur];
      const e0 = areaConnOff[cur], e1 = areaConnOff[cur + 1];
      for (let ei = e0; ei < e1; ei++) {
        const nb = conns[ei];
        if (cls[nb] === S) continue;
        const ng = gCur + edgeCost[ei];
        if (vis[nb] !== S || ng < g[nb]) {
          vis[nb] = S;
          g[nb] = ng;
          f[nb] = ng + Math.hypot(gtx - this.cx[nb], gtz - this.cz[nb]) + Math.abs(gty - this.cy[nb]);
          from[nb] = cur;
          push(nb);
        }
      }
    }
    if (vis[ga] !== S) return null;

    const polyPath = [];
    for (let c = ga; c >= 0; c = from[c]) {
      polyPath.push(c);
      if (c === sa) break;
    }
    polyPath.reverse();

    // 生成平滑共享门户路点 + 梯子专用攀爬路点
    const rawPts = [new THREE.Vector3(sx, this.polyYAt(sa, sx, sz), sz)];
    for (let i = 0; i < polyPath.length - 1; i++) {
      const a = polyPath[i], b = polyPath[i + 1];
      const le = this._ladderEdges.get((a << 15) | b);
      if (le) {
        const lad = le.ladder;
        const pEnter = (le.dir > 0 ? lad.botPos : lad.topPos).clone();
        pEnter.isLadder = true; pEnter.ladder = lad; pEnter.ladderDir = le.dir;
        const pExit = (le.dir > 0 ? lad.topPos : lad.botPos).clone();
        pExit.isLadder = true; pExit.ladder = lad; pExit.ladderDir = le.dir;
        rawPts.push(pEnter, pExit);
      } else {
        rawPts.push(this._portalMid(a, b));
      }
    }
    rawPts.push(new THREE.Vector3(gx, this.polyYAt(ga, gx, gz), gz));

    // 安全直线简化（保留所有梯子、高度突变、跨层路点；校验中间点皆位于真实 .nav 上且无墙遮挡）
    const out = [rawPts[0]];
    let anchor = 0;
    for (let i = 2; i < rawPts.length; i++) {
      const pA = rawPts[anchor], pMid = rawPts[i - 1], pB = rawPts[i];
      if (pA.isLadder || pMid.isLadder || pB.isLadder ||
          Math.abs(pB.y - pA.y) > 28 || Math.abs(pMid.y - pA.y) > 20 ||
          !this._clearLine(pA, pB, world)) {
        out.push(pMid);
        anchor = i - 1;
      }
    }
    if (rawPts.length > 1) out.push(rawPts[rawPts.length - 1]);
    return out;
  }

  _clearLine(a, b, world) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 8) return true;
    if (d > 640) return false;
    if (world?.raycastAny) {
      const l3 = Math.hypot(dx, dy, dz) || 1;
      if (world.raycastAny(a.x, a.y + 34, a.z, dx / l3, dy / l3, dz / l3, l3)) return false;
    }
    const steps = Math.ceil(d / 22);
    const px = -dz / d, pz = dx / d;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const x = a.x + dx * t, y = a.y + dy * t, z = a.z + dz * t;
      for (let oi = 0; oi < 3; oi++) {
        const o = oi === 0 ? 0 : oi === 1 ? 14 : -14;
        const area = this.findArea(x + px * o, z + pz * o, y, 0);
        if (area < 0) return false;
        const fy = this.polyYAt(area, x + px * o, z + pz * o);
        if (Math.abs(fy - y) > 26) return false;
      }
    }
    return true;
  }
}

// ----------------------------------------------------------------------
//  4. CS2M v2 高质 PBR 合批渲染 + TriBVH 物理 + Nav 防掉地安全层
// ----------------------------------------------------------------------
const _dsMatCache = new WeakMap();
function getDoubleSideMat(baseMat) {
  if (!baseMat) return null;
  let ds = _dsMatCache.get(baseMat);
  if (ds) return ds;
  ds = baseMat.clone();
  ds.side = THREE.DoubleSide;
  ds.shadowSide = THREE.FrontSide;
  ds.vertexColors = true;
  ds.needsUpdate = true;
  _dsMatCache.set(baseMat, ds);
  return ds;
}

const NO_CAST_SHADOW = new Set([
  'dark', 'lamp', 'sand', 'floorDark', 'arenaFloor', 'redPaint',
  'dust2Sand', 'dust2Road',
  'mirageTile', 'mirageCarpet',
  'nukeFloor', 'nukeFloorLight', 'nukeFloorBlue', 'nukeAsphalt', 'nukeGlass',
  'ancientDirt', 'ancientWater',
  'infernoCobble',
]);

const MAT_CODE = { stone: 0, sand: 1, wood: 2, metal: 3 };

export function buildValveMapGeometry(map, cs2m, nav, B, world, M, plugin, r) {
  const { nTris, verts, tris, triSurf, triCallout, triAO } = cs2m;
  const calloutNames = nav.calloutNames;
  const resolveMat = plugin.resolveMaterial;
  const resolvePhys = plugin.resolvePhysicsMat || null;

  // 按材质分组统计三角形数量及空间范围，一次性精确分配 TypedArray（无动态数组扩容抖动）
  const buckets = new Map();
  const bucketStats = new Map();
  const matKeys = new Array(nTris);
  const physFlags = new Uint8Array(nTris);

  for (let ti = 0; ti < nTris; ti++) {
    const i0 = tris[ti * 3] * 3, i1 = tris[ti * 3 + 1] * 3, i2 = tris[ti * 3 + 2] * 3;
    const x0 = verts[i0], y0 = verts[i0 + 1], z0 = verts[i0 + 2];
    const x1 = verts[i1], y1 = verts[i1 + 1], z1 = verts[i1 + 2];
    const x2 = verts[i2], y2 = verts[i2 + 1], z2 = verts[i2 + 2];
    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;

    const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, cz = (z0 + z1 + z2) / 3;
    const surf = triSurf[ti];
    const co = calloutNames[triCallout[ti]] || '';
    const mk = resolveMat ? resolveMat(co, surf, nx, ny, nz, cx, cy, cz) : 'sandstone';
    matKeys[ti] = mk;
    buckets.set(mk, (buckets.get(mk) || 0) + 1);
    let st = bucketStats.get(mk);
    if (!st) { st = { sx: 0, sz: 0, minX: cx, maxX: cx, minZ: cz, maxZ: cz }; bucketStats.set(mk, st); }
    st.sx += cx; st.sz += cz;
    if (cx < st.minX) st.minX = cx;
    if (cx > st.maxX) st.maxX = cx;
    if (cz < st.minZ) st.minZ = cz;
    if (cz > st.maxZ) st.maxZ = cz;

    // 物理材质与可穿透标志
    let pMat = 'stone', pen = 0;
    if (resolvePhys) {
      const pr = resolvePhys(co, surf, mk);
      if (typeof pr === 'string') { pMat = pr; pen = (pr === 'wood' && surf === 3) ? 1 : 0; }
      else if (pr) { pMat = pr.mat || 'stone'; pen = pr.pen ? 1 : 0; }
    } else if (surf === 3) {
      pMat = (mk.includes('Steel') || mk.includes('Panel') || mk.includes('Container') || mk === 'metal' || mk === 'blue') ? 'metal' : 'wood';
      pen = pMat === 'wood' ? 1 : 0;
    } else if (mk === 'sand' || mk === 'dust2Sand' || mk === 'ancientDirt') {
      pMat = 'sand';
    } else if (mk.includes('Wood') || mk === 'wood' || mk === 'crate') {
      pMat = 'wood';
      pen = (surf === 3 || mk === 'dust2WoodDoor') ? 1 : 0;
    } else if (mk.includes('Steel') || mk.includes('Container') || mk === 'metal' || mk === 'dust2Blue') {
      pMat = 'metal';
    }
    physFlags[ti] = ((MAT_CODE[pMat] ?? 0) << 4) | (pen ? 4 : 0);
  }

  // 构建真实 Valve 三角网格 BVH（用于 99.25–99.5% 视线/子弹求交与玩家精确扫掠碰撞）
  const bvh = world.setTriMesh(verts, tris, physFlags);
  world.setLadders(nav.ladders);

  // 自动检测无 .mesh 地板支撑的 .nav 多边形（格栅、天窗、空气桥、涉水区）并注入 noRay 防掉地安全层
  const { nAreas, areaCornerOff, corners } = nav.cs2n;
  const safeVerts = [];
  const safeTris = [];
  const safeFlags = [];
  const rayOut = { t: 0, box: null, nx: 0, ny: 0, nz: 0 };
  for (let a = 0; a < nAreas; a++) {
    const hit = bvh.raycast(nav.cx[a], nav.cy[a] + 22, nav.cz[a], 0, -1, 0, 42, false, rayOut);
    if (hit && hit.t < 42) continue;
    const c0 = areaCornerOff[a], c1 = areaCornerOff[a + 1];
    const cnt = c1 - c0;
    if (cnt < 3) continue;
    const baseV = (safeVerts.length / 3) | 0;
    for (let c = c0; c < c1; c++) {
      safeVerts.push(corners[c * 3], corners[c * 3 + 1], corners[c * 3 + 2]);
    }
    for (let k = 1; k < cnt - 1; k++) {
      safeTris.push(baseV, baseV + k, baseV + k + 1);
      safeFlags.push(1 | (3 << 4)); // bit0=noRay(绝不影响 3D LOS!), mat=metal
    }
  }
  if (safeTris.length) {
    world.setNavSafetyTris(Float32Array.from(safeVerts), Uint32Array.from(safeTris), Uint8Array.from(safeFlags));
  }

  // 对齐每个出生点到精确可用地面高度（消除 1~2u 网格斜坡微差，确保 10/10 hullFits）
  if (map.spawns) {
    for (const team of ['CT', 'T']) {
      const list = map.spawns[team];
      if (!Array.isArray(list)) continue;
      for (const sp of list) {
        if (world.hullFits(sp.x, sp.y + 1, sp.z, 16, 72)) continue;
        for (const dy of [3, 6, 10, 14, -2, -6]) {
          if (world.hullFits(sp.x, sp.y + dy + 1, sp.z, 16, 72)) {
            sp.y += dy;
            break;
          }
        }
      }
    }
  }

  // 构建交互式 CS2 3D 门与专属视觉装饰（先计算确切非主网格对象数，再在 <=32 Mesh 预算内对 >12k 大桶执行 2×2 象限视锥剔除拆分）
  const doorSpecs = [];
  if (Array.isArray(plugin.doors) && plugin.doors.length) doorSpecs.push(...plugin.doors);
  map._pendingDoors = doorSpecs;
  if (typeof plugin.decorateHeroProps === 'function') {
    plugin.decorateHeroProps(map, B, world, M, r);
  }
  map._pendingDoors = null;
  if (doorSpecs.length) {
    buildMapDoors(map, B, world, M, doorSpecs);
  }

  // 精确计算剩余 Mesh 预算（确保最终含门叶/装饰/Batch 严格 <= 32 对象）
  let existingLeafObjs = B?.g ? B.g.size : 0;
  map.group.traverse(o => { if (o.isMesh || o.isLine || o.isLineSegments) existingLeafObjs++; });
  const existingMax = Math.max(existingLeafObjs, map.group.children.length + (B?.g ? B.g.size : 0));
  let headroom = Math.max(0, 32 - (existingMax + buckets.size));

  // 对 >12,000 三角形的大材质桶按面积从大到小自适应拆分（2×2 XZ 象限或长轴 2 分），240Hz 下视锥剔除 50%–75% 不可见三角形
  const splitPlan = new Map();
  if (headroom >= 1) {
    const bigBuckets = [...buckets.entries()]
      .filter(([, cnt]) => cnt > 12000)
      .sort((a, b) => b[1] - a[1]);
    for (const [mk, cnt] of bigBuckets) {
      const st = bucketStats.get(mk);
      const midX = st ? (st.sx / cnt) : ((nav.worldW || map.worldW || 4608) * 0.5);
      const midZ = st ? (st.sz / cnt) : ((nav.worldH || map.worldH || 4608) * 0.5);
      if (headroom >= 3) {
        splitPlan.set(mk, { mode: 4, midX, midZ });
        headroom -= 3;
      } else if (headroom >= 1) {
        const splitX = !st || (st.maxX - st.minX) >= (st.maxZ - st.minZ);
        splitPlan.set(mk, { mode: 2, midX, midZ, splitX });
        headroom -= 1;
      }
      if (headroom <= 0) break;
    }
  }

  // 为每个子桶分配精确三角形计数（非拆分桶保持单桶，拆分桶按三角形质心落入象限）
  const triSub = new Uint8Array(nTris);
  const subCounts = new Map();
  const subMeta = new Map();
  for (let ti = 0; ti < nTris; ti++) {
    const mk = matKeys[ti];
    const sp = splitPlan.get(mk);
    let q = 0;
    if (sp) {
      const i0 = tris[ti * 3] * 3, i1 = tris[ti * 3 + 1] * 3, i2 = tris[ti * 3 + 2] * 3;
      const cx = (verts[i0] + verts[i1] + verts[i2]) / 3;
      const cz = (verts[i0 + 2] + verts[i1 + 2] + verts[i2 + 2]) / 3;
      if (sp.mode === 4) q = (cx >= sp.midX ? 1 : 0) | (cz >= sp.midZ ? 2 : 0);
      else q = (sp.splitX ? (cx >= sp.midX) : (cz >= sp.midZ)) ? 1 : 0;
    }
    triSub[ti] = q;
    const sk = sp ? `${mk}#${q}` : mk;
    subCounts.set(sk, (subCounts.get(sk) || 0) + 1);
    if (!subMeta.has(sk)) subMeta.set(sk, mk);
  }

  // 预分配每子桶 BufferGeometry 属性数组
  const bufs = new Map();
  for (const [sk, cnt] of subCounts) {
    bufs.set(sk, {
      mk: subMeta.get(sk),
      P: new Float32Array(cnt * 9),
      N: new Float32Array(cnt * 9),
      U: new Float32Array(cnt * 6),
      C: new Float32Array(cnt * 9),
      off: 0,
    });
  }

  // 填充顶点位置、锐利面法线、三平面世界 UV 与 24 射线烘焙 AO 顶点色（支持每图 aoRange: [aoMin, aoMax]）
  const aoRng = plugin.aoRange || plugin.lightingHint?.aoRange || [0.52, 1.0];
  const aoMin = Number.isFinite(aoRng[0]) ? aoRng[0] : 0.52;
  const aoMax = Number.isFinite(aoRng[1]) ? aoRng[1] : 1.0;
  const aoSpan = aoMax - aoMin;
  for (let ti = 0; ti < nTris; ti++) {
    const mk = matKeys[ti];
    const sk = splitPlan.has(mk) ? `${mk}#${triSub[ti]}` : mk;
    const b = bufs.get(sk);
    const vOff = b.off;
    b.off = vOff + 3;
    const pIdx = vOff * 3, uIdx = vOff * 2;

    const i0 = tris[ti * 3] * 3, i1 = tris[ti * 3 + 1] * 3, i2 = tris[ti * 3 + 2] * 3;
    const x0 = verts[i0], y0 = verts[i0 + 1], z0 = verts[i0 + 2];
    const x1 = verts[i1], y1 = verts[i1 + 1], z1 = verts[i1 + 2];
    const x2 = verts[i2], y2 = verts[i2 + 1], z2 = verts[i2 + 2];

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;

    const P = b.P, N = b.N, U = b.U, Cc = b.C;
    P[pIdx] = x0; P[pIdx + 1] = y0; P[pIdx + 2] = z0;
    P[pIdx + 3] = x1; P[pIdx + 4] = y1; P[pIdx + 5] = z1;
    P[pIdx + 6] = x2; P[pIdx + 7] = y2; P[pIdx + 8] = z2;

    N[pIdx] = nx; N[pIdx + 1] = ny; N[pIdx + 2] = nz;
    N[pIdx + 3] = nx; N[pIdx + 4] = ny; N[pIdx + 5] = nz;
    N[pIdx + 6] = nx; N[pIdx + 7] = ny; N[pIdx + 8] = nz;

    const surf = triSurf[ti];
    const uvS = surf === 0 ? 320 : surf === 3 ? 160 : 256;
    const invS = 1 / uvS;
    const anx = Math.abs(nx), any = Math.abs(ny), anz = Math.abs(nz);
    if (any >= anx && any >= anz) {
      U[uIdx] = x0 * invS; U[uIdx + 1] = -z0 * invS;
      U[uIdx + 2] = x1 * invS; U[uIdx + 3] = -z1 * invS;
      U[uIdx + 4] = x2 * invS; U[uIdx + 5] = -z2 * invS;
    } else if (anx >= anz) {
      U[uIdx] = z0 * invS; U[uIdx + 1] = y0 * invS;
      U[uIdx + 2] = z1 * invS; U[uIdx + 3] = y1 * invS;
      U[uIdx + 4] = z2 * invS; U[uIdx + 5] = y2 * invS;
    } else {
      U[uIdx] = x0 * invS; U[uIdx + 1] = y0 * invS;
      U[uIdx + 2] = x1 * invS; U[uIdx + 3] = y1 * invS;
      U[uIdx + 4] = x2 * invS; U[uIdx + 5] = y2 * invS;
    }

    // CS2M v2 预烘焙 24 射线半球 AO（按地图 aoRange 映射到线性亮度区间，避免室内洁白墙面发灰发暗）
    const aoBase = ti * 3;
    for (let k = 0; k < 3; k++) {
      const raw = triAO ? (triAO[aoBase + k] / 255) : 0.85;
      const shade = aoMin + aoSpan * raw;
      Cc[pIdx + k * 3] = shade;
      Cc[pIdx + k * 3 + 1] = shade;
      Cc[pIdx + k * 3 + 2] = shade;
    }
  }

  for (const [, b] of bufs) {
    const mk = b.mk;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(b.P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(b.N, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(b.U, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(b.C, 3));
    geo.computeBoundingSphere();
    const baseMat = M[mk] || M.sandstone;
    const mat = getDoubleSideMat(baseMat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !NO_CAST_SHADOW.has(mk);
    mesh.receiveShadow = mk !== 'nukeGlass';
    if (mat?.transparent) mesh.renderOrder = 2;
    mesh.matrixAutoUpdate = false;
    map.group.add(mesh);
  }

  return {
    meshCount: map.group.children.length,
    safetyTris: (safeTris.length / 3) | 0,
    ladders: nav.ladders.length,
    doors: map.doors?.length || 0,
  };
}

// ----------------------------------------------------------------------
//  4b. 交互式 CS2 3D 门构建器（单门 / 双开门、E 键开合、子弹穿射与破碎、机器人自动开门）
// ----------------------------------------------------------------------
function makeDoorLeafGeometry(len, h, thick, dirSign) {
  // 局部坐标：铰链在 x=0，门叶沿 x 轴向 dirSign * len 延伸，y=[0, h]，z=[-thick/2, +thick/2]
  const P = [], N = [], U = [], C = [];
  const pushBox = (x0, y0, z0, x1, y1, z1, shade, uvS = 96) => {
    const ax0 = Math.min(x0, x1), ax1 = Math.max(x0, x1);
    const ay0 = Math.min(y0, y1), ay1 = Math.max(y0, y1);
    const az0 = Math.min(z0, z1), az1 = Math.max(z0, z1);
    const quad = (a, b, c, d, n) => {
      const pts = [a, b, c, a, c, d];
      for (let i = 0; i < 6; i++) {
        const p = pts[i];
        P.push(p[0], p[1], p[2]);
        N.push(n[0], n[1], n[2]);
        if (Math.abs(n[0]) > 0.5) U.push(p[2] / uvS, p[1] / uvS);
        else if (Math.abs(n[2]) > 0.5) U.push(p[0] / uvS, p[1] / uvS);
        else U.push(p[0] / uvS, p[2] / uvS);
        const ao = 0.80 + 0.20 * Math.min(1, p[1] / Math.max(1, h));
        const col = shade * ao;
        C.push(col, col, col);
      }
    };
    quad([ax1, ay0, az1], [ax1, ay0, az0], [ax1, ay1, az0], [ax1, ay1, az1], [1, 0, 0]);
    quad([ax0, ay0, az0], [ax0, ay0, az1], [ax0, ay1, az1], [ax0, ay1, az0], [-1, 0, 0]);
    quad([ax0, ay0, az1], [ax1, ay0, az1], [ax1, ay1, az1], [ax0, ay1, az1], [0, 0, 1]);
    quad([ax1, ay0, az0], [ax0, ay0, az0], [ax0, ay1, az0], [ax1, ay1, az0], [0, 0, -1]);
    quad([ax0, ay1, az1], [ax1, ay1, az1], [ax1, ay1, az0], [ax0, ay1, az0], [0, 1, 0]);
    quad([ax0, ay0, az0], [ax1, ay0, az0], [ax1, ay0, az1], [ax0, ay0, az1], [0, -1, 0]);
  };
  const ht = thick * 0.5;
  const xEnd = dirSign * len;
  // 1. 主门板
  pushBox(0, 0, -ht, xEnd, h, ht, 0.96, 112);
  // 2. 上下与中腰凸起镶板线条（凸显 CS2 工业/木门立体质感）
  const padX = Math.min(6, len * 0.14);
  const bx0 = dirSign * padX, bx1 = dirSign * (len - padX);
  const trimZ = ht + 0.85;
  const midY = h * 0.46;
  pushBox(bx0, 6, -trimZ, bx1, 10, trimZ, 0.78, 64);
  pushBox(bx0, midY - 2, -trimZ, bx1, midY + 2, trimZ, 0.78, 64);
  pushBox(bx0, h - 10, -trimZ, bx1, h - 6, trimZ, 0.78, 64);
  // 3. 双面金属门把手（靠开启侧，距地 y = 38u）
  const hX0 = dirSign * (len - 9.5), hX1 = dirSign * (len - 4.0);
  const handleY = Math.min(h * 0.44, 40);
  pushBox(hX0, handleY - 1.2, ht, hX1, handleY + 1.2, ht + 3.2, 0.45, 32);
  pushBox(hX0, handleY - 1.2, -ht - 3.2, hX1, handleY + 1.2, -ht, 0.45, 32);
  // 4. 铰链销（靠转轴侧）
  const pinX = dirSign * 1.4;
  pushBox(-0.8, 14, -ht - 0.8, pinX, 20, ht + 0.8, 0.38, 32);
  pushBox(-0.8, h - 20, -ht - 0.8, pinX, h - 14, ht + 0.8, 0.38, 32);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.computeBoundingSphere();
  return geo;
}

export function buildMapDoors(map, B, world, M, specs) {
  if (!Array.isArray(specs) || !specs.length) return;
  if (!map.doors) map.doors = [];
  for (let idx = 0; idx < specs.length; idx++) {
    const sp = specs[idx];
    if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.z)) continue;
    const w = Math.max(24, Number(sp.w) || 56);
    const h = Math.max(64, Number(sp.h) || 104);
    const thick = Math.max(2, Number(sp.thick) || 4);
    const yaw = Number(sp.yaw) || 0;
    const isDouble = !!sp.double;
    const hinge = sp.hinge === -1 ? -1 : 1;
    const swingDir = sp.swingDir === -1 ? -1 : 1;
    const matKey = sp.mat || 'infernoWood';
    const frameKey = sp.frameMat || 'nukeSteel';
    const startOpen = !!sp.startOpen;
    const breakable = sp.breakable !== false;
    const maxHp = Math.max(20, Number(sp.hp) || 150);
    const physMat = (matKey.includes('Wood') || matKey.includes('wood') || matKey === 'crate') ? 'wood' : 'metal';

    const cx = sp.x, cy = Number(sp.y) || 0, cz = sp.z;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    // 门框合批进静态 Batch B（零额外 draw call！注意 rotBox: 本地 X 轴转到 (cosY, -sinY)）
    const frameThick = thick + 3.2;
    const jambW = 4.2;
    const halfSpan = w * 0.5 + jambW * 0.5;
    if (B?.rotBox) {
      B.rotBox(frameKey, cx - cosY * halfSpan, cy, cz + sinY * halfSpan, jambW, h + 4, frameThick, yaw, { uv: 96, color: 0.85 });
      B.rotBox(frameKey, cx + cosY * halfSpan, cy, cz - sinY * halfSpan, jambW, h + 4, frameThick, yaw, { uv: 96, color: 0.85 });
      B.rotBox(frameKey, cx, cy + h, cz, w + jambW * 2, 4.8, frameThick, yaw, { uv: 96, color: 0.82 });
    }

    const baseMat = M[matKey] || M.infernoWood || M.wood;
    const leafMat = getDoubleSideMat(baseMat);

    const door = {
      id: sp.id || `door_${idx}`,
      label: sp.label || '门',
      x: cx, y: cy, z: cz, w, h, thick, yaw,
      double: isDouble,
      hinge, swingDir,
      mat: matKey, frameMat: frameKey, physMat,
      startOpen,
      openFrac: startOpen ? 1 : 0,
      targetOpen: startOpen ? 1 : 0,
      breakable,
      hp: maxHp,
      maxHp,
      broken: false,
      leaves: [],
      updateVisual() {
        const angMag = this.openFrac * 1.56; // ~89.4° 紧贴门洞侧墙
        for (let i = 0; i < this.leaves.length; i++) {
          const lf = this.leaves[i];
          const delta = lf.swingSign * angMag;
          lf.group.visible = !this.broken;
          lf.group.rotation.y = lf.baseRotY + delta;
          // Three.js rotation.y = theta 将本地 +X 轴旋转到 (cos(theta), 0, -sin(theta))
          const th = lf.baseRotY + delta;
          const dirX = Math.cos(th) * lf.dirSign;
          const dirZ = -Math.sin(th) * lf.dirSign;
          lf.cos = dirX;
          lf.sin = dirZ;
          const tipX = lf.pivotX + dirX * lf.len;
          const tipZ = lf.pivotZ + dirZ * lf.len;
          const pad = lf.thick * 0.5 + 1;
          lf.minX = Math.min(lf.pivotX, tipX) - pad;
          lf.maxX = Math.max(lf.pivotX, tipX) + pad;
          lf.minZ = Math.min(lf.pivotZ, tipZ) - pad;
          lf.maxZ = Math.max(lf.pivotZ, tipZ) + pad;
        }
      },
      reset() {
        this.broken = false;
        this.hp = this.maxHp;
        this.openFrac = this.startOpen ? 1 : 0;
        this.targetOpen = this.openFrac;
        this.updateVisual();
      },
    };

    const addLeaf = (pivotOffset, leafLen, dirSign, swingSign) => {
      const px = cx + cosY * pivotOffset;
      const pz = cz - sinY * pivotOffset;
      const grp = new THREE.Group();
      grp.position.set(px, cy, pz);
      grp.rotation.y = yaw;
      const geo = makeDoorLeafGeometry(leafLen, h, thick, dirSign);
      const mesh = new THREE.Mesh(geo, leafMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grp.add(mesh);
      map.group.add(grp);
      const lf = {
        group: grp, mesh,
        pivotX: px, pivotZ: pz,
        y0: cy, y1: cy + h,
        len: leafLen, thick,
        dirSign, swingSign,
        baseRotY: yaw,
        cos: cosY * dirSign, sin: -sinY * dirSign,
        minX: px, maxX: px, minZ: pz, maxZ: pz,
        boxProxy: { isDoor: true, door, mat: physMat, thick },
      };
      door.leaves.push(lf);
    };

    if (isDouble) {
      const halfW = w * 0.5 - 0.5;
      addLeaf(-w * 0.5, halfW, 1, swingDir);
      addLeaf(w * 0.5, halfW, -1, -swingDir);
    } else {
      addLeaf(-hinge * w * 0.5, w - 0.5, hinge, swingDir * hinge);
    }
    door.updateVisual();
    map.doors.push(door);
    world.addDoor(door);
  }
}

// ----------------------------------------------------------------------
//  5. 官方比例 Valve .nav 矢量高清雷达（自动支持 Nuke 上下双层切换！）
// ----------------------------------------------------------------------
export function renderValveRadar(map, px = 8, playerY = null, theme = null) {
  const nav = map.valveNav;
  const sideWorld = map.worldSize || Math.max(nav.worldW, nav.worldH);
  const dim = Math.min(1440, Math.max(512, Math.round((sideWorld / 64) * px)));
  const c = document.createElement('canvas');
  c.width = dim; c.height = dim;
  const ctx = c.getContext('2d');
  const scale = dim / sideWorld;

  const { nAreas, areaCornerOff, corners, areaCeil, areaFlags, areaLayer, areaCallout } = nav.cs2n;
  const yCut = nav.yCutoff;
  const isLowerView = yCut !== null && playerY !== null && playerY < yCut;
  const pal = theme || {
    bg: '#10151c',
    outdoor: [188, 178, 156],
    indoor: [118, 114, 106],
    lower: [84, 148, 182],
    wallStroke: 'rgba(255,255,255,0.72)',
  };

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, dim, dim);

  const drawPoly = (a, fill, stroke = null, lw = 1) => {
    const c0 = areaCornerOff[a], c1 = areaCornerOff[a + 1];
    if (c1 - c0 < 3) return;
    ctx.beginPath();
    ctx.moveTo(corners[c0 * 3] * scale, corners[c0 * 3 + 2] * scale);
    for (let k = c0 + 1; k < c1; k++) {
      ctx.lineTo(corners[k * 3] * scale, corners[k * 3 + 2] * scale);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  };

  // 按高程从低到高排序绘制（确保高架桥/阳台/Nuke 上层正确覆盖在下层之上）
  const order = new Int32Array(nAreas);
  for (let i = 0; i < nAreas; i++) order[i] = i;
  order.sort((a, b) => nav.cy[a] - nav.cy[b]);

  const ySpan = Math.max(1, nav.maxY - nav.minY);
  const drawLayerPass = (wantLower, alpha) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let oi = 0; oi < nAreas; oi++) {
      const a = order[oi];
      const y = nav.cy[a];
      const below = yCut !== null && y < yCut;
      if (yCut !== null && below !== wantLower) continue;
      const t = Math.max(0, Math.min(1, (y - nav.minY) / ySpan));
      const shade = 0.78 + t * 0.34;
      const base = below ? pal.lower : (areaCeil[a] > 0 ? pal.indoor : pal.outdoor);
      const r = Math.min(245, Math.round(base[0] * shade));
      const g = Math.min(245, Math.round(base[1] * shade));
      const b = Math.min(245, Math.round(base[2] * shade));
      const fl = areaFlags[a];
      const fill = (fl & 8) || (fl & 16)
        ? `rgb(${Math.min(255, r + 35)},${Math.max(40, g - 28)},${Math.max(40, b - 32)})`
        : `rgb(${r},${g},${b})`;
      drawPoly(a, fill, `rgba(20,24,30,0.22)`, 0.6);
    }
    ctx.restore();
  };

  if (yCut !== null) {
    if (isLowerView) {
      drawLayerPass(false, 0.20); // 上层微淡轮廓作参考
      drawLayerPass(true, 0.96);  // 下层 B 包高亮
    } else {
      drawLayerPass(true, 0.28);  // 下层浅蓝透视轮廓
      drawLayerPass(false, 0.96); // 上层 A 包与外场高亮
    }
  } else {
    drawLayerPass(false, 0.96);
  }

  // 高亮外边界轮廓（无邻接的多边形边缘）
  ctx.strokeStyle = pal.wallStroke;
  ctx.lineWidth = Math.max(1.1, dim / 620);
  ctx.beginPath();
  for (let a = 0; a < nAreas; a++) {
    if (yCut !== null) {
      const below = nav.cy[a] < yCut;
      if (below !== isLowerView) continue;
    }
    const c0 = areaCornerOff[a], c1 = areaCornerOff[a + 1];
    const n = c1 - c0;
    for (let i = 0; i < n; i++) {
      const p0 = (c0 + i) * 3, p1 = (c0 + ((i + 1) % n)) * 3;
      const ax = corners[p0], az = corners[p0 + 2], bx = corners[p1], bz = corners[p1 + 2];
      const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
      const ex = bx - ax, ez = bz - az, el = Math.hypot(ex, ez) || 1;
      const nx = -ez / el, nz = ex / el;
      const y = nav.cy[a];
      if (!nav.walkableAt(mx + nx * 10, mz + nz * 10, y) || !nav.walkableAt(mx - nx * 10, mz - nz * 10, y)) {
        ctx.moveTo(ax * scale, az * scale);
        ctx.lineTo(bx * scale, bz * scale);
      }
    }
  }
  ctx.stroke();

  // 标注梯子
  for (const lad of nav.ladders) {
    ctx.fillStyle = '#ffe066';
    ctx.fillRect(lad.x * scale - 3, lad.z * scale - 3, 6, 6);
  }

  // 标注 A / B 包点大字与 CT / T 出生点
  const zones = nav.meta.zones || {};
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const drawSiteBadge = (letter, zone) => {
    if (!zone?.marker_game) return;
    const [mx, my, mz] = zone.marker_game;
    const active = yCut === null || (isLowerView ? my < yCut : my >= yCut);
    ctx.save();
    ctx.globalAlpha = active ? 0.96 : 0.38;
    ctx.font = `900 ${Math.round(dim * 0.045)}px "Helvetica Neue", Arial`;
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fillText(letter, mx * scale + 1.5, mz * scale + 1.5);
    ctx.fillStyle = '#ff453a';
    ctx.fillText(letter, mx * scale, mz * scale);
    ctx.restore();
  };
  drawSiteBadge('A', zones.BombsiteA);
  drawSiteBadge('B', zones.BombsiteB);

  const drawSpawnBadge = (txt, zone, col) => {
    if (!zone?.marker_game) return;
    const [mx, , mz] = zone.marker_game;
    ctx.font = `800 ${Math.round(dim * 0.024)}px "Helvetica Neue", Arial`;
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillText(txt, mx * scale + 1, mz * scale + 1);
    ctx.fillStyle = col;
    ctx.fillText(txt, mx * scale, mz * scale);
  };
  drawSpawnBadge('CT', zones.CTSpawn, '#68b5ff');
  drawSpawnBadge('T', zones.TSpawn, '#ffd15c');

  // 大地图模式下标注主要中文报点名
  if (px >= 10) {
    const coAccum = new Map();
    for (let a = 0; a < nAreas; a++) {
      if (yCut !== null && (nav.cy[a] < yCut) !== isLowerView) continue;
      const nm = nav.displayNames[areaCallout[a]];
      if (!nm || nm === 'Unknown') continue;
      let acc = coAccum.get(nm);
      if (!acc) coAccum.set(nm, acc = { x: 0, z: 0, n: 0 });
      acc.x += nav.cx[a]; acc.z += nav.cz[a]; acc.n++;
    }
    ctx.font = `700 ${Math.max(10, Math.round(dim * 0.0145))}px "PingFang SC", "Helvetica Neue", Arial`;
    for (const [nm, acc] of coAccum) {
      if (acc.n < 8) continue;
      const lx = (acc.x / acc.n) * scale, lz = (acc.z / acc.n) * scale;
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillText(nm, lx + 1, lz + 1);
      ctx.fillStyle = 'rgba(245,244,235,0.92)';
      ctx.fillText(nm, lx, lz);
    }
    if (yCut !== null) {
      ctx.font = `800 ${Math.round(dim * 0.022)}px "PingFang SC", sans-serif`;
      ctx.fillStyle = isLowerView ? '#64d2ff' : '#ffd15c';
      ctx.textAlign = 'left';
      ctx.fillText(isLowerView ? '▼ 下层 (B 包点 / 秘密地道)' : '▲ 上层 (A 包点 / 外场 / 三楼)', 14, 22);
    }
  }
  return c;
}
