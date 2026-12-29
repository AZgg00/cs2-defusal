// ======================================================================
//  程序化 PBR 贴图：逐像素生成 颜色 + 高度 → 法线贴图
//  全部实时计算，不依赖外部素材
// ======================================================================
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// 可平铺 fBm 值噪声
function fbm(S, base, oct, r, pers = 0.5) {
  const out = new Float32Array(S * S); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const f = base << o; const lat = new Float32Array(f * f);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    const k = f / S;
    for (let y = 0; y < S; y++) {
      const fy = y * k, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % f;
      for (let x = 0; x < S; x++) {
        const fx = x * k, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % f;
        const a = lat[y0 * f + x0], b = lat[y0 * f + x1], c = lat[y1 * f + x0], d = lat[y1 * f + x1];
        out[y * S + x] += ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy) * amp;
      }
    }
    tot += amp; amp *= pers;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

class Tex {
  constructor(S) { this.S = S; this.col = new Float32Array(S * S * 3); this.h = new Float32Array(S * S); this.rough = null; }
  set(i, r, g, b, h) { this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b; this.h[i] = h; }
  build(normalStrength = 1.0, smoothNormals = true) {
    const S = this.S;
    const cd = new Uint8Array(S * S * 4), nd = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      cd[i * 4] = clamp(this.col[i * 3]) * 255; cd[i * 4 + 1] = clamp(this.col[i * 3 + 1]) * 255; cd[i * 4 + 2] = clamp(this.col[i * 3 + 2]) * 255; cd[i * 4 + 3] = 255;
    }
    // 对高度场做 3x3 柔化滤波后再求法线，彻底消除远景高频法线闪烁与椒盐颗粒感，保留清晰砖缝结构
    let H = this.h;
    if (smoothNormals) {
      const sh = new Float32Array(S * S);
      for (let y = 0; y < S; y++) {
        const yu = ((y - 1 + S) % S) * S, ym = y * S, yd = ((y + 1) % S) * S;
        for (let x = 0; x < S; x++) {
          const xl = (x - 1 + S) % S, xr = (x + 1) % S;
          sh[ym + x] = (
            H[ym + x] * 4 +
            (H[ym + xl] + H[ym + xr] + H[yu + x] + H[yd + x]) * 2 +
            (H[yu + xl] + H[yu + xr] + H[yd + xl] + H[yd + xr])
          ) / 16;
        }
      }
      H = sh;
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const xl = (x - 1 + S) % S, xr = (x + 1) % S, yu = (y - 1 + S) % S, yd = (y + 1) % S;
      const dx = (H[y * S + xr] - H[y * S + xl]) * normalStrength;
      const dy = (H[yd * S + x] - H[yu * S + x]) * normalStrength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      nd[i] = (-dx / l * 0.5 + 0.5) * 255; nd[i + 1] = (dy / l * 0.5 + 0.5) * 255; nd[i + 2] = (1 / l * 0.5 + 0.5) * 255; nd[i + 3] = 255;
    }
    const mk = (data, srgb, aniso = 8) => {
      const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = aniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const out = { map: mk(cd, true, 8), normalMap: mk(nd, false, 4) };
    if (this.rough) {
      const rd = new Uint8Array(S * S * 4);
      for (let i = 0; i < S * S; i++) { const v = clamp(this.rough[i]) * 255; rd[i * 4] = v; rd[i * 4 + 1] = v; rd[i * 4 + 2] = v; rd[i * 4 + 3] = 255; }
      out.roughnessMap = mk(rd, false, 1);
    }
    return out;
  }
}

// ---------------- 沙岩砌块墙（CS2 Source 2 干净通透石材：清晰砖缝 + 低噪点平滑石面）----------------
function sandstone(seed, tint = [0.84, 0.73, 0.56], S = 512) {
  const r = rng(seed), t = new Tex(S);
  t.rough = new Float32Array(S * S);
  const n1 = fbm(S, 4, 4, r), n2 = fbm(S, 12, 2, r), streak = fbm(S, 4, 2, r);
  const rows = []; let y = 0;
  while (y < S) { const hgt = Math.round(S / 8 * (0.78 + r() * 0.44)); rows.push({ y0: y, y1: Math.min(S, y + hgt), off: r() * S, blocks: [] }); y += hgt; }
  rows[rows.length - 1].y1 = S;
  for (const row of rows) {
    let x = 0; while (x < S) { const w = Math.round(S / 4 * (0.65 + r() * 0.7)); row.blocks.push({ x0: x, x1: Math.min(S, x + w), c: 0.94 + r() * 0.10, hue: (r() - 0.5) * 0.025, chip: r() }); x += w; }
    row.blocks[row.blocks.length - 1].x1 = S;
  }
  const mortar = 2.0;
  for (const row of rows) for (let py = row.y0; py < row.y1; py++) {
    for (let px = 0; px < S; px++) {
      const sx = (px + row.off) % S;
      let b = row.blocks[0]; for (const bb of row.blocks) if (sx >= bb.x0 && sx < bb.x1) { b = bb; break; }
      const i = py * S + px;
      const ex = Math.min(sx - b.x0, b.x1 - sx), ey = Math.min(py - row.y0, row.y1 - py);
      const e = Math.min(ex, ey);
      const nn = n1[i], soft = n2[i];
      const edge = e + (nn - 0.5) * 1.4 * (0.4 + b.chip * 0.6);
      let h, k;
      if (edge < mortar) { h = 0.34; k = 0.80 + soft * 0.04; t.rough[i] = 0.96; }
      else {
        h = 0.52 + smooth(mortar, mortar + 4.5, edge) * 0.14 + (nn - 0.5) * 0.06 + (soft - 0.5) * 0.03;
        k = b.c * (0.95 + (nn - 0.5) * 0.08 + (soft - 0.5) * 0.035);
        t.rough[i] = 0.72 + nn * 0.14;
      }
      const st = 1 - Math.max(0, streak[(py >> 3) * S + px] - 0.60) * 0.18;
      const c = k * st;
      t.set(i, tint[0] * c * (1 + b.hue), tint[1] * c, tint[2] * c * (1 - b.hue), h);
    }
  }
  return t.build(1.25);
}

// ---------------- 灰泥墙（CS2 明亮干净沙城粉刷墙面，细腻柔和，高角色辨识度）----------------
function plaster(seed, tint = [0.89, 0.83, 0.72], S = 512) {
  const r = rng(seed), t = new Tex(S);
  t.rough = new Float32Array(S * S);
  const n1 = fbm(S, 4, 4, r), n2 = fbm(S, 12, 2, r), patch = fbm(S, 3, 3, r), stain = fbm(S, 4, 3, r);
  const bh = S / 20, bw = S / 8;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    // 仅极少量边缘轻微露底，避免大块深色斑驳干扰远距离索敌
    const exposed = smooth(0.835, 0.86, patch[i] + (n2[i] - 0.5) * 0.03) * 0.65;
    const row = Math.floor(y / bh), bx = (x + (row % 2) * bw / 2) % bw, by = y % bh;
    const mortar = bx < 2 || by < 2;
    const brickC = mortar ? 0.78 : 0.80 + ((row * 7 + Math.floor((x + (row % 2) * bw / 2) / bw) * 13) % 10) / 80;
    const plH = 0.68 + (n1[i] - 0.5) * 0.07 + (n2[i] - 0.5) * 0.025;
    const brH = mortar ? 0.48 : 0.56;
    const h = plH * (1 - exposed) + brH * exposed;
    const st = 1 - Math.max(0, stain[i] - 0.58) * 0.22;
    const pc = (0.96 + (n1[i] - 0.5) * 0.07 + (n2[i] - 0.5) * 0.025) * st;
    t.rough[i] = exposed > 0.2 ? 0.94 : (0.78 + n1[i] * 0.10);
    t.set(i,
      tint[0] * pc * (1 - exposed) + 0.72 * brickC * exposed,
      tint[1] * pc * (1 - exposed) + 0.59 * brickC * exposed,
      tint[2] * pc * (1 - exposed) + 0.47 * brickC * exposed, h);
  }
  return t.build(1.0);
}

// ---------------- 石板铺地（CS2 干净石灰岩石砖，线条锐利无颗粒）----------------
function paving(seed, tint = [0.74, 0.67, 0.56], S = 512) {
  const r = rng(seed), t = new Tex(S);
  t.rough = new Float32Array(S * S);
  const n1 = fbm(S, 6, 3, r), dirt = fbm(S, 3, 3, r), sandM = fbm(S, 4, 3, r);
  const rows = 8; const rh = S / rows;
  const rowData = [];
  for (let k = 0; k < rows; k++) { const bl = []; let x = 0; while (x < S) { const w = Math.round(S / 6 * (0.7 + r() * 0.6)); bl.push({ x0: x, x1: Math.min(S, x + w), c: 0.93 + r() * 0.12, tilt: (r() - 0.5) * 0.04, hue: (r() - 0.5) * 0.03 }); x += w; } bl[bl.length - 1].x1 = S; rowData.push({ off: r() * S, bl }); }
  for (let y = 0; y < S; y++) {
    const k = Math.floor(y / rh), rd = rowData[k], ly = y - k * rh;
    for (let x = 0; x < S; x++) {
      const sx = (x + rd.off) % S; let b = rd.bl[0]; for (const bb of rd.bl) if (sx >= bb.x0 && sx < bb.x1) { b = bb; break; }
      const i = y * S + x;
      const e = Math.min(sx - b.x0, b.x1 - sx, ly, rh - ly) + (n1[i] - 0.5) * 1.2;
      const grout = e < 1.6;
      const sandAmt = Math.max(grout ? 0.75 : 0, smooth(0.62, 0.78, sandM[i]) * 0.55);
      const h = grout ? 0.38 : 0.52 + smooth(1.6, 4.5, e) * 0.10 + (n1[i] - 0.5) * 0.05 + b.tilt * (ly / rh - 0.5);
      const d = 1 - Math.max(0, dirt[i] - 0.56) * 0.22;
      const c = b.c * (0.95 + (n1[i] - 0.5) * 0.07) * d;
      const sc = 0.88 + (n1[i] - 0.5) * 0.06;
      t.rough[i] = (grout || sandAmt > 0.35) ? 0.96 : (0.66 + n1[i] * 0.14);
      t.set(i,
        tint[0] * c * (1 + b.hue) * (1 - sandAmt) + 0.83 * sc * sandAmt,
        tint[1] * c * (1 - sandAmt) + 0.72 * sc * sandAmt,
        tint[2] * c * (1 - b.hue) * (1 - sandAmt) + 0.55 * sc * sandAmt,
        h * (1 - sandAmt * 0.5) + sandAmt * 0.42);
    }
  }
  return t.build(1.2);
}

// ---------------- 沙地（CS2 Source 2 细腻丝滑沙漠细沙，彻底去除黑点碎石颗粒）----------------
function sand(seed, S = 512) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 3, 4, r), n2 = fbm(S, 8, 3, r), rip = fbm(S, 4, 3, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const ripple = Math.sin((y * 0.75 + x * 0.15 + rip[i] * 42) * 0.11) * 0.5 + 0.5;
    const h = 0.48 + (n1[i] - 0.5) * 0.18 + ripple * 0.045 + (n2[i] - 0.5) * 0.04;
    const c = 0.94 + (n1[i] - 0.5) * 0.13 + (ripple - 0.5) * 0.035 + (n2[i] - 0.5) * 0.04;
    t.set(i, 0.83 * c, 0.71 * c, 0.53 * c, h);
  }
  return t.build(0.70);
}

// ---------------- 混凝土（通道平滑水泥地，低噪点高可视度）----------------
function concrete(seed, S = 512) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 4, 4, r), n2 = fbm(S, 12, 2, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const seam = (x % (S / 2) < 2) || (y % (S / 2) < 2);
    const h = seam ? 0.36 : 0.52 + (n1[i] - 0.5) * 0.10 + (n2[i] - 0.5) * 0.03;
    const c = (0.58 + (n1[i] - 0.5) * 0.12 + (n2[i] - 0.5) * 0.03) * (seam ? 0.84 : 1);
    t.set(i, c * 1.02, c * 0.97, c * 0.89, h);
  }
  return t.build(0.85);
}

// ---------------- 木板 ----------------
function planks(seed, base = [0.45, 0.32, 0.20], S = 512, n = 4, vertical = true) {
  const r = rng(seed), t = new Tex(S);
  t.rough = new Float32Array(S * S);
  const n1 = fbm(S, 4, 4, r), grain = fbm(S, 16, 3, r);
  const pw = S / n, pl = [];
  for (let k = 0; k < n; k++) pl.push({ c: 0.8 + r() * 0.35, ph: r() * 100, knot: [r() * S, r() * S] });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const a = vertical ? x : y, b = vertical ? y : x;
    const k = Math.min(n - 1, Math.floor(a / pw)), p = pl[k], la = a - k * pw;
    const gap = n > 1 && (la < 3 || la > pw - 2);
    const kd = Math.hypot(a - p.knot[0], b - p.knot[1]);
    const knot = Math.exp(-kd * kd / 200);
    const gi = vertical ? ((y * 0.1) | 0) * S + x : y * S + ((x * 0.1) | 0);
    const g = Math.sin((a * 0.9 + grain[gi] * 14 + p.ph + knot * 6) * 1.0) * 0.5 + 0.5;
    const h = gap ? 0.1 : 0.6 + g * 0.08 + (n1[i] - 0.5) * 0.15 - knot * 0.1;
    const c = gap ? 0.3 : p.c * (0.82 + g * 0.2 + (n1[i] - 0.5) * 0.2) * (1 - knot * 0.4);
    t.rough[i] = gap ? 0.96 : (0.70 + g * 0.14);
    t.set(i, base[0] * c, base[1] * c, base[2] * c, h);
  }
  return t.build(2.5);
}

// ---------------- 木箱 ----------------
function crate(seed, S = 512) {
  const r = rng(seed), t = new Tex(S);
  t.rough = new Float32Array(S * S);
  const n1 = fbm(S, 4, 5, r), grain = fbm(S, 16, 3, r);
  const frame = S * 0.09;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const inFrame = x < frame || x > S - frame || y < frame || y > S - frame;
    const diag = Math.abs(x - y) < frame * 0.7;
    const pl = Math.floor(y / (S / 6)), ly = y % (S / 6);
    const g = Math.sin((y * 0.9 + grain[y * S + ((x * 0.1) | 0)] * 14 + pl * 13)) * 0.5 + 0.5;
    let h, c, rg = 0.74 + g * 0.12;
    if (inFrame || diag) {
      const vert = x < frame || x > S - frame;
      const gg = Math.sin((vert ? x : y) * 0.9 + (vert ? grain[((y * 0.1) | 0) * S + x] : grain[y * S + ((x * 0.1) | 0)]) * 14) * 0.5 + 0.5;
      h = 0.8 + gg * 0.05 + (n1[i] - 0.5) * 0.1; c = 0.72 + gg * 0.15 + (n1[i] - 0.5) * 0.2;
      rg = 0.74 + gg * 0.12;
      const ed = Math.min(Math.abs(x - frame), Math.abs(x - (S - frame)), Math.abs(y - frame), Math.abs(y - (S - frame)));
      if (ed < 2) { h -= 0.2; rg = 0.96; }
    } else { const gap = ly < 2; h = gap ? 0.2 : 0.5 + g * 0.06; c = gap ? 0.35 : 0.85 + g * 0.18 + (n1[i] - 0.5) * 0.2; if (gap) rg = 0.96; }
    for (const [cx, cy] of [[frame / 2, frame / 2], [S - frame / 2, frame / 2], [frame / 2, S - frame / 2], [S - frame / 2, S - frame / 2]]) {
      const d = Math.hypot(x - cx, y - cy); if (d < 6) { h = 0.95 - d * 0.03; c = 0.3; rg = 0.42; }
    }
    t.rough[i] = rg;
    t.set(i, 0.56 * c, 0.40 * c, 0.24 * c, h);
  }
  return t.build(3);
}

// ---------------- 瓦楞铁皮（中性底纹共享，便于各金属/集装箱/油桶通过 color 独立着色）----------------
function corrugated(seed, base = [0.92, 0.92, 0.92], S = 512) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 4, 5, r), chip = fbm(S, 12, 4, r), rust = fbm(S, 6, 4, r);
  t.rough = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const wave = Math.sin(x / S * Math.PI * 2 * 12);
    const ch = chip[i] > 0.72; const ru = Math.max(0, rust[i] - 0.58) * 1.8;
    const k = 0.86 + (n1[i] - 0.5) * 0.22 + wave * 0.08 - (ch ? 0.24 : 0) - ru * 0.16;
    const edgeY = Math.min(y, S - y) < 10 ? -0.2 : 0;
    t.set(i, base[0] * k, base[1] * k, base[2] * k, wave * 0.28 + (ch ? -0.06 : 0) + edgeY);
    t.rough[i] = ch || ru > 0.3 ? 0.92 : 0.48;
  }
  return t.build(3);
}

function trimStone(seed, S = 512) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 6, 3, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const seam = (x % (S / 2)) < 2.5;
    const h = seam ? 0.32 : 0.6 + (n1[i] - 0.5) * 0.12;
    const c = seam ? 0.62 : 0.86 + (n1[i] - 0.5) * 0.14;
    t.set(i, 0.78 * c, 0.69 * c, 0.55 * c, h);
  }
  return t.build(1.1);
}

// ---------------- 工业黄黑斜纹警示条（Nuke 核电站专用，128px 极轻量）----------------
function hazardStripes(seed, S = 128) {
  const r = rng(seed), t = new Tex(S);
  t.rough = new Float32Array(S * S);
  const n1 = fbm(S, 4, 3, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const band = (((x + y) / (S / 8)) | 0) & 1;
    const wear = 0.88 + (n1[i] - 0.5) * 0.16;
    if (band === 0) {
      t.set(i, 0.90 * wear, 0.70 * wear, 0.10 * wear, 0.56 + (n1[i] - 0.5) * 0.06);
      t.rough[i] = 0.55 + n1[i] * 0.12;
    } else {
      t.set(i, 0.13 * wear, 0.14 * wear, 0.16 * wear, 0.48 + (n1[i] - 0.5) * 0.05);
      t.rough[i] = 0.68 + n1[i] * 0.12;
    }
  }
  return t.build(0.9);
}

// ---------------- 浅水波纹（Ancient 玛雅遗迹浅水池专用，128px 极轻量）----------------
function waterRipples(seed, S = 128) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 4, 3, r), n2 = fbm(S, 8, 2, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const u = x / S * Math.PI * 2, v = y / S * Math.PI * 2;
    const rip = Math.sin(u * 4 + n1[i] * 3.0) * 0.25 + Math.cos(v * 5 + u * 2 + n2[i] * 2.5) * 0.25;
    const h = 0.5 + rip * 0.35 + (n1[i] - 0.5) * 0.18;
    const c = 0.88 + rip * 0.14 + (n2[i] - 0.5) * 0.10;
    t.set(i, 0.76 * c, 0.94 * c, 0.94 * c, h);
  }
  return t.build(0.75);
}

// ---------------- 写实风化工业涂漆混凝土/金属面板底纹（128px，均亮 ~0.86，带细微垂向做旧与板缝，绝不惨白塑料）----------------
function cleanPanel(seed, S = 128) {
  const r = rng(seed), t = new Tex(S);
  t.rough = new Float32Array(S * S);
  const n1 = fbm(S, 4, 4, r), n2 = fbm(S, 12, 2, r), streak = fbm(S, 4, 2, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const seam = (x % (S / 2) < 1) || (y % (S / 2) < 1);
    const micro = (n1[i] - 0.5) * 0.11 + (n2[i] - 0.5) * 0.045;
    const grime = Math.max(0, streak[((y >> 2) % S) * S + x] - 0.54) * 0.16;
    const h = seam ? 0.38 : 0.52 + micro * 1.1;
    const c = (0.86 + micro - grime) * (seam ? 0.84 : 1.0);
    t.rough[i] = seam ? 0.92 : (0.76 + n1[i] * 0.14);
    t.set(i, c, c, c, h);
  }
  return t.build(0.85);
}

// ---------------- 写实突尼斯沙漠细沙（128px，均亮 ~0.76 沉稳沙色，绝不刺眼惨白）----------------
function brightSand(seed, S = 128) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 3, 4, r), n2 = fbm(S, 8, 2, r), rip = fbm(S, 4, 3, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const ripple = Math.sin((y * 1.3 + x * 0.3 + rip[i] * 24) * 0.16) * 0.5 + 0.5;
    const h = 0.48 + (n1[i] - 0.5) * 0.16 + ripple * 0.045 + (n2[i] - 0.5) * 0.03;
    const c = 0.84 + (n1[i] - 0.5) * 0.11 + (ripple - 0.5) * 0.035 + (n2[i] - 0.5) * 0.03;
    t.set(i, 0.87 * c, 0.77 * c, 0.58 * c, h);
  }
  return t.build(0.65);
}

// ---------------- 布料（角色）----------------
export function fabric(seed, base, camo = null, S = 256) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 4, 4, r), c1 = fbm(S, 3, 4, r), c2 = fbm(S, 5, 3, r);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const weave = ((x >> 1) + (y >> 1)) % 2 ? 0.03 : -0.03;
    let R = base[0], G = base[1], B = base[2];
    if (camo) {
      if (c1[i] > 0.56) { R = camo[0][0]; G = camo[0][1]; B = camo[0][2]; }
      if (c2[i] > 0.6) { R = camo[1][0]; G = camo[1][1]; B = camo[1][2]; }
    }
    const k = 0.9 + (n1[i] - 0.5) * 0.25 + weave;
    t.set(i, R * k, G * k, B * k, 0.5 + weave * 4 + (n1[i] - 0.5) * 0.3);
  }
  return t.build(1.5);
}

export function gunMetal(seed, base, S = 256) {
  const r = rng(seed), t = new Tex(S);
  const n1 = fbm(S, 8, 4, r), n2 = fbm(S, 64, 2, r), wear = fbm(S, 4, 4, r);
  for (let i = 0; i < S * S; i++) {
    const w = Math.max(0, wear[i] - 0.62) * 2;
    const k = 0.9 + (n1[i] - 0.5) * 0.2 + (n2[i] - 0.5) * 0.15 + w * 0.8;
    t.set(i, base[0] * k, base[1] * k, base[2] * k, n2[i] * 0.3);
  }
  return t.build(1);
}
export function gunWood(seed, S = 256) { return planks(seed, [0.50, 0.27, 0.13], S, 1, false); }

// ---------------- CS2 刀具涂装材质 ----------------
const finishCache = {};
export function knifeFinishMat(finish = 'vanilla') {
  if (finishCache[finish]) return finishCache[finish];
  const S = 128, r = rng(701 + finish.length * 37), t = new Tex(S);
  const n1 = fbm(S, 4, 4, r), n2 = fbm(S, 16, 3, r);
  let rough = 0.18, metal = 0.92;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const brush = (r() - 0.5) * 0.03;
    let R = 0.78, G = 0.80, B = 0.83, H = 0.5 + brush * 2;
    if (finish === 'fade') {
      // 渐变之色：紫 → 洋红 → 金黄
      const k = clamp(u * 0.75 + v * 0.35);
      if (k < 0.48) { const s = k / 0.48; R = 0.35 + s * 0.58; G = 0.16 + s * 0.06; B = 0.65 - s * 0.12; }
      else { const s = (k - 0.48) / 0.52; R = 0.93 + s * 0.05; G = 0.22 + s * 0.54; B = 0.53 - s * 0.36; }
      rough = 0.15; metal = 0.94;
    } else if (finish === 'doppler') {
      // 多普勒 Phase 4（蓝紫星云旋涡）
      const sw = Math.sin((u * 3 + n1[i] * 4.5 + v * 2) * Math.PI) * 0.5 + 0.5;
      const dark = smooth(0.2, 0.75, n2[i]);
      R = 0.06 + sw * 0.26 * dark; G = 0.15 + (1 - sw) * 0.36 * (0.5 + dark * 0.5); B = 0.42 + (1 - sw * 0.4) * 0.52;
      rough = 0.14; metal = 0.92;
    } else if (finish === 'ruby') {
      const sw = n1[i] * 0.6 + n2[i] * 0.4;
      R = 0.52 + sw * 0.46; G = 0.03 + sw * 0.08; B = 0.09 + sw * 0.12;
      rough = 0.13; metal = 0.92;
    } else if (finish === 'emerald') {
      const sw = n1[i] * 0.6 + n2[i] * 0.4;
      R = 0.03 + sw * 0.10; G = 0.38 + sw * 0.52; B = 0.20 + sw * 0.26;
      rough = 0.13; metal = 0.92;
    } else if (finish === 'tiger') {
      // 虎牙：阳极氧化金橙底 + 虎纹
      const st = Math.sin((v * 11 + n1[i] * 3.8 + u * 2.5) * Math.PI);
      const stripe = smooth(0.68, 0.82, st);
      R = 0.94 * (1 - stripe * 0.80); G = 0.64 * (1 - stripe * 0.84); B = 0.10 * (1 - stripe * 0.85);
      H = 0.5 - stripe * 0.15; rough = 0.16; metal = 0.93;
    } else if (finish === 'crimson') {
      // 猩红之网：半哑光深红 + 黑蛛网
      const cx = u - 0.35, cy = v - 0.5, rad = Math.hypot(cx, cy), ang = Math.atan2(cy, cx);
      const spoke = Math.abs(Math.sin(ang * 7 + n1[i] * 0.8));
      const ring = Math.abs(Math.sin((rad * 15 + spoke * 0.35 + n2[i] * 0.4) * Math.PI));
      const web = Math.max(spoke < 0.07 ? 1 : 0, ring < 0.09 ? 1 : 0);
      const k = 0.88 + (n1[i] - 0.5) * 0.15;
      R = 0.68 * k * (1 - web * 0.88); G = 0.07 * k * (1 - web * 0.88); B = 0.09 * k * (1 - web * 0.88);
      H = 0.5 - web * 0.12; rough = 0.38; metal = 0.35;
    } else if (finish === 'case') {
      // 表面淬火：蓝顶 + 金紫热处理斑纹
      const p = n1[i] * 0.7 + n2[i] * 0.3;
      if (p > 0.53) { const s = clamp((p - 0.53) * 3.2); R = 0.22 - s * 0.06; G = 0.54 + s * 0.16; B = 0.92; }
      else if (p > 0.45) { R = 0.56; G = 0.28; B = 0.74; }
      else { const k = 0.75 + p * 0.5; R = 0.82 * k; G = 0.68 * k; B = 0.42 * k; }
      rough = 0.20; metal = 0.90;
    } else {
      // 原版拉丝钢
      const k = 0.92 + Math.sin(v * 180 + n2[i] * 6) * 0.04 + brush;
      R = 0.77 * k; G = 0.79 * k; B = 0.82 * k;
      rough = 0.22; metal = 0.90;
    }
    t.set(i, R + brush, G + brush, B + brush, H);
  }
  const built = t.build(0.8);
  finishCache[finish] = new THREE.MeshStandardMaterial({ ...built, roughness: rough, metalness: metal });
  return finishCache[finish];
}

// ---------------- CS2 隐秘级（红皮）枪械涂装材质组 ----------------
const gunSkinCache = {};
let sharedGunMicro = null;
export function gunSkinMats(skin = 'vanilla') {
  if (!skin || skin === 'vanilla') return null;
  if (gunSkinCache[skin]) return gunSkinCache[skin];
  if (!sharedGunMicro) sharedGunMicro = gunMetal(808, [0.8, 0.8, 0.8], 128);

  const Wd = 512, Hd = 256;
  const [c, ctx] = canvas(Wd, Hd);
  const [ca, ax] = canvas(128, 128);
  let rough = 0.34, metal = 0.26, accRough = 0.52, accMetal = 0.18;
  let trimCol = 0x22252b, trimRough = 0.35, trimMetal = 0.85;

  const poly = (g, pts, fill) => {
    g.fillStyle = fill; g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath(); g.fill();
  };
  const stripe = (g, x, w, skew, fill, y0 = 0, h = Hd) => poly(g, [[x, y0], [x + w, y0], [x + w + skew, y0 + h], [x + skew, y0 + h]], fill);

  if (skin === 'bloodsport') {
    // 血腥运动：高饱和猩红机身 + 炭黑尾托 + 白黄电竞斜切与战术字标
    ctx.fillStyle = '#181a20'; ctx.fillRect(0, 0, Wd, Hd);
    poly(ctx, [[85, 0], [Wd, 0], [Wd, Hd - 28], [125, Hd - 28]], '#d61c26');
    stripe(ctx, 115, 28, -42, '#f5f6fa');
    stripe(ctx, 152, 10, -42, '#ffd12e');
    stripe(ctx, 310, 34, -45, '#17191f');
    stripe(ctx, 352, 16, -45, '#f5f6fa');
    ctx.fillStyle = '#ffd12e'; ctx.fillRect(190, 34, 108, 8);
    // 闪电与电竞字标
    poly(ctx, [[225, 56], [268, 56], [248, 102], [282, 102], [218, 176], [236, 118], [206, 118]], '#ffffff');
    ctx.fillStyle = '#ffffff'; ctx.font = '900 34px Impact, "Arial Black", sans-serif';
    ctx.fillText('BLOODSPORT', 165, 214);
    ctx.fillStyle = '#ffd12e'; ctx.font = 'bold 20px monospace';
    ctx.fillText('07 // COVERT', 355, 76);
    ctx.fillStyle = '#f5f6fa';
    for (let i = 0; i < 6; i++) ctx.fillRect(380 + i * 14, 150, 8, 34);
    // 弹匣/副件：白底猩红斜纹
    ax.fillStyle = '#f2f3f7'; ax.fillRect(0, 0, 128, 128);
    poly(ax, [[0, 0], [128, 0], [128, 46], [0, 84]], '#d61c26');
    poly(ax, [[0, 96], [128, 62], [128, 128], [0, 128]], '#191b20');
    ax.fillStyle = '#ffd12e'; ax.fillRect(12, 50, 74, 8);
    rough = 0.30; metal = 0.25; trimCol = 0x9e1620;
  } else if (skin === 'howl') {
    // 咆哮：暗黑酒红底 + 炽烈红橙咆哮怒狼与火焰流光
    const bg = ctx.createLinearGradient(0, 0, Wd, Hd);
    bg.addColorStop(0, '#0d0507'); bg.addColorStop(0.55, '#3b090e'); bg.addColorStop(1, '#140507');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, Wd, Hd);
    // 烈焰波浪横贯机身
    for (let k = 0; k < 14; k++) {
      const gx = 120 + k * 27, gy = 135 + Math.sin(k * 0.9) * 32;
      const fg = ctx.createRadialGradient(gx, gy, 4, gx, gy, 55 + (k % 3) * 20);
      fg.addColorStop(0, 'rgba(255,205,70,0.85)');
      fg.addColorStop(0.45, 'rgba(235,38,24,0.75)');
      fg.addColorStop(1, 'rgba(130,8,14,0)');
      ctx.fillStyle = fg; ctx.fillRect(gx - 80, gy - 80, 160, 160);
    }
    // 怒狼轮廓剪影与炽焰鬃毛、獠牙、亮眼
    poly(ctx, [[155, 195], [178, 110], [212, 52], [242, 84], [285, 48], [326, 76], [388, 92], [352, 126], [392, 148], [336, 174], [362, 202], [278, 212], [210, 224]], '#d91e1e');
    poly(ctx, [[196, 176], [220, 96], [268, 72], [332, 95], [304, 126], [350, 142], [295, 168]], '#ff7418');
    // 狼口深渊与森白獠牙
    poly(ctx, [[292, 120], [372, 108], [344, 156], [286, 154]], '#160406');
    for (let f = 0; f < 4; f++) {
      poly(ctx, [[304 + f * 14, 118], [311 + f * 14, 118], [308 + f * 14, 134]], '#fff4d6');
      poly(ctx, [[300 + f * 13, 153], [307 + f * 13, 153], [304 + f * 13, 139]], '#fff4d6');
    }
    // 发光狼眼
    poly(ctx, [[262, 96], [288, 88], [280, 106]], '#ffee55');
    ax.fillStyle = '#1b070a'; ax.fillRect(0, 0, 128, 128);
    poly(ax, [[0, 25], [128, 0], [128, 52], [0, 78]], '#9e141b');
    rough = 0.28; metal = 0.34; trimCol = 0x5c1016;
  } else if (skin === 'killconfirmed') {
    // 杀意大发：深绯红金属底 + 碎骨骷髅 + 飞驰金弹与烈焰尾迹
    const bg = ctx.createLinearGradient(0, 0, Wd, 0);
    bg.addColorStop(0, '#3d060d'); bg.addColorStop(0.5, '#9e111e'); bg.addColorStop(1, '#c91b28');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, Wd, Hd);
    // 飞弹尾迹火焰横贯前段
    const tr = ctx.createLinearGradient(180, 118, 470, 118);
    tr.addColorStop(0, 'rgba(255,60,30,0)'); tr.addColorStop(0.5, '#ff4d22'); tr.addColorStop(1, '#ffd448');
    poly(ctx, [[175, 138], [435, 92], [435, 146], [175, 162]], tr);
    // 碎裂骷髅头（机匣中段）
    ctx.fillStyle = '#f0d8c8';
    ctx.beginPath(); ctx.arc(205, 122, 54, -Math.PI * 0.9, Math.PI * 0.45); ctx.lineTo(228, 192); ctx.lineTo(175, 192); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1c0508';
    ctx.beginPath(); ctx.arc(192, 120, 14, 0, 7); ctx.arc(230, 118, 13, 0, 7); ctx.fill();
    poly(ctx, [[208, 136], [218, 154], [202, 154]], '#1c0508');
    // 飞射金弹头
    poly(ctx, [[430, 102], [472, 108], [492, 119], [472, 130], [430, 136]], '#f5be38');
    // 飞溅碎片
    ctx.fillStyle = '#ff9a3c';
    for (let i = 0; i < 16; i++) ctx.fillRect(250 + i * 12, 68 + ((i * 37) % 110), 10, 5);
    ax.fillStyle = '#5c0a13'; ax.fillRect(0, 0, 128, 128);
    poly(ax, [[0, 48], [128, 22], [128, 60], [0, 86]], '#d4202c');
    rough = 0.28; metal = 0.36; trimCol = 0x7a121b;
  } else if (skin === 'wildfire') {
    // 野火：暗曜石渐变深红 + 烈焰火凤龙徽
    const bg = ctx.createLinearGradient(0, 0, Wd, Hd);
    bg.addColorStop(0, '#11080c'); bg.addColorStop(0.6, '#580b14'); bg.addColorStop(1, '#a8121e');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, Wd, Hd);
    ctx.strokeStyle = '#ff7b1c'; ctx.lineWidth = 7;
    for (let w = 0; w < 5; w++) {
      ctx.beginPath();
      ctx.moveTo(110 + w * 22, 200 - w * 14);
      ctx.quadraticCurveTo(250 + w * 15, 36 + w * 18, 445, 92 + w * 16);
      ctx.stroke();
    }
    poly(ctx, [[165, 175], [228, 72], [312, 54], [270, 110], [392, 78], [335, 138], [442, 124], [322, 185], [235, 198]], '#ff421c');
    poly(ctx, [[205, 156], [255, 88], [348, 86], [298, 136], [386, 130], [285, 172]], '#ffbe32');
    ax.fillStyle = '#180a0f'; ax.fillRect(0, 0, 128, 128);
    ax.fillStyle = '#e02820'; ax.fillRect(0, 48, 128, 18);
    rough = 0.27; metal = 0.38; trimCol = 0xb8221e;
  } else if (skin === 'cyrex') {
    // 赛博红线：编织碳纤维机身 + 亮白装甲上盖 + 猩红激光细腰线
    ctx.fillStyle = '#181a1f'; ctx.fillRect(0, 0, Wd, Hd);
    ctx.fillStyle = '#242830';
    for (let y = 0; y < Hd; y += 8) for (let x = (y % 16 === 0 ? 0 : 8); x < Wd; x += 16) ctx.fillRect(x, y, 7, 6);
    poly(ctx, [[70, 0], [430, 0], [395, 74], [95, 74]], '#eceff4');
    // 猩红激光双腰线
    poly(ctx, [[40, 82], [488, 82], [478, 98], [30, 98]], '#e61c2a');
    poly(ctx, [[65, 108], [460, 108], [454, 115], [58, 115]], '#e61c2a');
    stripe(ctx, 290, 22, -32, '#e61c2a', 115, 140);
    ctx.fillStyle = '#181a1f'; ctx.font = 'bold 22px Impact, sans-serif';
    ctx.fillText('CYREX // M-04', 140, 50);
    ax.fillStyle = '#17191e'; ax.fillRect(0, 0, 128, 128);
    ax.fillStyle = '#e61c2a'; ax.fillRect(0, 32, 128, 14); ax.fillRect(0, 54, 128, 5);
    rough = 0.34; metal = 0.32; trimCol = 0xc91a26;
  } else if (skin === 'printstream') {
    // 印花集：珠光白机身 + 哑光碳黑下缘 + 幻彩粉青珠光带 + XXX 极简几何印记
    ctx.fillStyle = '#f3f4f8'; ctx.fillRect(0, 0, Wd, Hd);
    const pg = ctx.createLinearGradient(80, 30, 460, 160);
    pg.addColorStop(0, 'rgba(245,168,220,0.55)');
    pg.addColorStop(0.5, 'rgba(175,232,250,0.50)');
    pg.addColorStop(1, 'rgba(250,190,225,0.55)');
    poly(ctx, [[60, 48], [490, 32], [470, 106], [45, 122]], pg);
    poly(ctx, [[0, 178], [Wd, 156], [Wd, Hd], [0, Hd]], '#16181d');
    stripe(ctx, 90, 36, -28, '#16181d');
    ctx.fillStyle = '#16181d'; ctx.font = '900 32px "Arial Black", sans-serif';
    ctx.fillText('X X X', 185, 104);
    ctx.font = 'bold 16px monospace';
    ctx.fillText('PEARL // XX-CS2', 185, 134);
    ctx.strokeStyle = '#16181d'; ctx.lineWidth = 4;
    ctx.strokeRect(336, 74, 48, 48);
    ctx.beginPath(); ctx.moveTo(336, 74); ctx.lineTo(384, 122); ctx.moveTo(384, 74); ctx.lineTo(336, 122); ctx.stroke();
    ax.fillStyle = '#15171c'; ax.fillRect(0, 0, 128, 128);
    ax.fillStyle = '#f2f4f8'; ax.font = 'bold 26px sans-serif'; ax.fillText('XX', 42, 74);
    rough = 0.24; metal = 0.22; accRough = 0.65; accMetal = 0.1; trimCol = 0x1c1e24;
  } else if (skin === 'asiimov') {
    // 二西莫夫：白瓷科幻机身 + 亮橙与炭黑斜切块 + 十字圆环标识
    ctx.fillStyle = '#f2f3f6'; ctx.fillRect(0, 0, Wd, Hd);
    stripe(ctx, 130, 56, -56, '#ff6a14');
    stripe(ctx, 198, 28, -56, '#181a1f');
    poly(ctx, [[0, 165], [220, 165], [185, Hd], [0, Hd]], '#181a1f');
    poly(ctx, [[275, 0], [Wd, 0], [Wd, 76], [315, 76]], '#ff6a14');
    poly(ctx, [[295, 84], [Wd, 84], [Wd, 110], [310, 110]], '#181a1f');
    ctx.strokeStyle = '#181a1f'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(262, 146, 24, 0, 7); ctx.stroke();
    ctx.fillStyle = '#ff6a14'; ctx.beginPath(); ctx.arc(262, 146, 10, 0, 7); ctx.fill();
    ax.fillStyle = '#181a1f'; ax.fillRect(0, 0, 128, 128);
    poly(ax, [[0, 36], [128, 12], [128, 46], [0, 70]], '#ff6a14');
    ax.fillStyle = '#f2f3f6'; ax.fillRect(0, 82, 128, 14);
    rough = 0.46; metal = 0.10; trimCol = 0x20232a;
  } else if (skin === 'dlore') {
    // 巨龙传说：皇家金橄榄底 + 凯尔特棋盘格纹边 + 喷火金龙图腾
    const bg = ctx.createLinearGradient(0, 0, Wd, Hd);
    bg.addColorStop(0, '#b5943e'); bg.addColorStop(0.5, '#dfc36d'); bg.addColorStop(1, '#9e7e30');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, Wd, Hd);
    // 上下暗橄榄绿凯尔特棋盘格饰带
    ctx.fillStyle = '#2d351e';
    ctx.fillRect(0, 0, Wd, 30); ctx.fillRect(0, Hd - 34, Wd, 34);
    ctx.fillStyle = '#d4b359';
    for (let x = 0; x < Wd; x += 16) {
      ctx.fillRect(x, 4, 8, 10); ctx.fillRect(x + 8, 15, 8, 10);
      ctx.fillRect(x, Hd - 30, 8, 11); ctx.fillRect(x + 8, Hd - 18, 8, 11);
    }
    // 蜿蜒金红巨龙与龙焰
    ctx.strokeStyle = '#6e1612'; ctx.lineWidth = 22; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(105, 175); ctx.bezierCurveTo(175, 65, 255, 200, 335, 105); ctx.stroke();
    ctx.strokeStyle = '#d49b2a'; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(105, 175); ctx.bezierCurveTo(175, 65, 255, 200, 335, 105); ctx.stroke();
    // 龙头与喷吐烈焰
    poly(ctx, [[320, 82], [376, 70], [362, 102], [385, 118], [332, 128]], '#8f1b14');
    poly(ctx, [[378, 92], [478, 62], [442, 105], [492, 118], [435, 134], [472, 158], [376, 122]], '#e02c1a');
    poly(ctx, [[382, 98], [452, 82], [428, 112], [462, 122], [380, 116]], '#ffbe2e');
    ax.fillStyle = '#2d351e'; ax.fillRect(0, 0, 128, 128);
    ax.fillStyle = '#c8a64b';
    for (let y = 0; y < 128; y += 16) for (let x = (y % 32 ? 16 : 0); x < 128; x += 32) ax.fillRect(x, y, 16, 16);
    rough = 0.28; metal = 0.42; trimCol = 0x9c7c32; trimMetal = 0.9;
  } else if (skin === 'vulcan') {
    // 火神：碳黑底 + 电光青蓝与纯白竞技折线
    ctx.fillStyle = '#14181f'; ctx.fillRect(0, 0, Wd, Hd);
    poly(ctx, [[95, 185], [235, 42], [445, 42], [335, 185]], '#189ee6');
    poly(ctx, [[155, 195], [275, 72], [475, 72], [385, 195]], '#f2f6fa');
    stripe(ctx, 250, 32, -48, '#14181f');
    stripe(ctx, 340, 18, -48, '#189ee6');
    ax.fillStyle = '#14181f'; ax.fillRect(0, 0, 128, 128);
    poly(ax, [[0, 36], [128, 8], [128, 50], [0, 78]], '#189ee6');
    ax.fillStyle = '#f2f6fa'; ax.fillRect(0, 82, 128, 12);
    rough = 0.30; metal = 0.30; trimCol = 0x222a35;
  } else if (skin === 'neonrider') {
    // 霓虹骑士：赛博暗紫底 + 霓虹粉红与电青流光速度线
    const bg = ctx.createLinearGradient(0, 0, Wd, Hd);
    bg.addColorStop(0, '#140824'); bg.addColorStop(0.55, '#52106e'); bg.addColorStop(1, '#121830');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, Wd, Hd);
    poly(ctx, [[65, 168], [240, 36], [485, 36], [350, 168]], '#ff1a7a');
    poly(ctx, [[135, 195], [285, 76], [495, 76], [395, 195]], '#14e0f0');
    stripe(ctx, 235, 24, -55, '#ffe042');
    stripe(ctx, 275, 18, -55, '#160a28');
    ax.fillStyle = '#1e0b33'; ax.fillRect(0, 0, 128, 128);
    poly(ax, [[0, 30], [128, 6], [128, 44], [0, 68]], '#ff1a7a');
    poly(ax, [[0, 74], [128, 50], [128, 76], [0, 100]], '#14e0f0');
    rough = 0.25; metal = 0.38; trimCol = 0x2b1842;
  } else if (skin === 'fade') {
    // 渐变之色：高光阳极氧化紫 → 绯红粉 → 璀璨金
    const fg = ctx.createLinearGradient(60, 20, Wd - 30, Hd - 20);
    fg.addColorStop(0, '#5d26b5'); fg.addColorStop(0.48, '#e82c78'); fg.addColorStop(1, '#f7be2e');
    ctx.fillStyle = fg; ctx.fillRect(0, 0, Wd, Hd);
    ax.fillStyle = '#1c1e24'; ax.fillRect(0, 0, 128, 128);
    rough = 0.16; metal = 0.88; accRough = 0.35; accMetal = 0.65; trimCol = 0x262930; trimRough = 0.22; trimMetal = 0.92;
  }

  // 枪械机械铆钉与边角微磨损，增强真实质感
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, Hd - 6, Wd, 6);
  for (let i = 0; i < 5; i++) {
    ctx.beginPath(); ctx.arc(135 + i * 58, 142, 3.2, 0, 7); ctx.fill();
  }

  const body = new THREE.MeshStandardMaterial({
    map: toTex(c), normalMap: sharedGunMicro.normalMap, normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: rough, metalness: metal,
  });
  const accent = new THREE.MeshStandardMaterial({
    map: toTex(ca), normalMap: sharedGunMicro.normalMap, normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: accRough, metalness: accMetal,
  });
  const trim = new THREE.MeshStandardMaterial({
    map: sharedGunMicro.map, normalMap: sharedGunMicro.normalMap,
    color: trimCol, roughness: trimRough, metalness: trimMetal,
  });
  gunSkinCache[skin] = { body, accent, trim };
  return gunSkinCache[skin];
}

// ---------------- 写实人体面部与肤色贴图 ----------------
const humanFaceCache = {};
export function humanFaceTex(team = 'CT') {
  if (humanFaceCache[team]) return humanFaceCache[team];
  const S = 256; const [c, ctx] = canvas(S);
  const base = team === 'CT' ? [208, 162, 132] : [188, 140, 108];
  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  ctx.fillRect(0, 0, S, S);
  // 面部自然血色与立体明暗（圆柱 UV：u=0.5 为正脸中央，v=0 为下巴，v=1 为头顶）
  const cheek = ctx.createRadialGradient(S * 0.5, S * 0.50, 8, S * 0.5, S * 0.50, S * 0.30);
  cheek.addColorStop(0, 'rgba(215,110,92,0.24)'); cheek.addColorStop(1, 'rgba(215,110,92,0)');
  ctx.fillStyle = cheek; ctx.fillRect(0, 0, S, S);
  // 下颌胡茬与暗部阴影
  const beard = ctx.createLinearGradient(0, S * 0.58, 0, S * 0.96);
  beard.addColorStop(0, 'rgba(42,30,22,0)');
  beard.addColorStop(0.45, team === 'T' ? 'rgba(38,26,18,0.48)' : 'rgba(45,34,26,0.22)');
  beard.addColorStop(1, team === 'T' ? 'rgba(32,22,16,0.62)' : 'rgba(42,30,22,0.32)');
  ctx.fillStyle = beard; ctx.fillRect(S * 0.24, S * 0.58, S * 0.52, S * 0.40);
  // 浓眉与真实双眼（眼白 + 虹膜 + 瞳孔 + 高光）
  const browCol = team === 'T' ? '#241810' : '#35261a';
  const irisCol = team === 'T' ? '#4a301c' : '#3b566b';
  for (const sgn of [-1, 1]) {
    const ex = S * 0.5 + sgn * 18.5, ey = S * 0.44;
    // 眼窝微暗
    const sock = ctx.createRadialGradient(ex, ey, 2, ex, ey, 14);
    sock.addColorStop(0, 'rgba(70,40,28,0.28)'); sock.addColorStop(1, 'rgba(70,40,28,0)');
    ctx.fillStyle = sock; ctx.fillRect(ex - 16, ey - 16, 32, 32);
    // 眉毛
    ctx.strokeStyle = browCol; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ex - sgn * 10.5, ey - 9.5); ctx.quadraticCurveTo(ex, ey - 13, ex + sgn * 11, ey - 8.5); ctx.stroke();
    // 眼白
    ctx.fillStyle = '#f2ede8';
    ctx.beginPath(); ctx.ellipse(ex, ey, 8.2, 4.6, 0, 0, Math.PI * 2); ctx.fill();
    // 虹膜与瞳孔
    ctx.fillStyle = irisCol; ctx.beginPath(); ctx.arc(ex, ey, 4.1, 0, 7); ctx.fill();
    ctx.fillStyle = '#100c0a'; ctx.beginPath(); ctx.arc(ex, ey, 2.0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ex - 1.2, ey - 1.2, 1.0, 0, 7); ctx.fill();
    // 上眼睑线
    ctx.strokeStyle = '#241710'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(ex - 8.5, ey); ctx.quadraticCurveTo(ex, ey - 5.2, ex + 8.5, ey); ctx.stroke();
  }
  // 鼻翼暗影与唇线
  ctx.fillStyle = 'rgba(75,42,30,0.38)';
  ctx.beginPath(); ctx.arc(S * 0.5 - 5, S * 0.58, 2.6, 0, 7); ctx.arc(S * 0.5 + 5, S * 0.58, 2.6, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(145,78,68,0.65)';
  ctx.beginPath(); ctx.ellipse(S * 0.5, S * 0.69, 13, 3.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(70,32,26,0.55)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(S * 0.5 - 13, S * 0.69); ctx.lineTo(S * 0.5 + 13, S * 0.69); ctx.stroke();

  humanFaceCache[team] = toTex(c);
  return humanFaceCache[team];
}

// 启动阶段一次性预热全部红皮、刀具涂装与面部贴图；同时提供后台分帧版本避免阻塞首屏加载
const _skinWarmQueue = [
  ...['vanilla', 'fade', 'doppler', 'ruby', 'emerald', 'tiger', 'crimson', 'case'].map(k => () => knifeFinishMat(k)),
  ...['bloodsport', 'howl', 'killconfirmed', 'wildfire', 'cyrex', 'printstream', 'asiimov', 'dlore', 'vulcan', 'neonrider', 'fade'].map(s => () => gunSkinMats(s)),
  () => humanFaceTex('CT'),
  () => humanFaceTex('T'),
];
let _skinWarmIdx = 0;
export function warmupSkins() {
  for (const fn of _skinWarmQueue) fn();
  _skinWarmIdx = _skinWarmQueue.length;
}
export function warmupSkinsStep() {
  if (_skinWarmIdx >= _skinWarmQueue.length) return true;
  _skinWarmQueue[_skinWarmIdx++]();
  return _skinWarmIdx >= _skinWarmQueue.length;
}

// ======================================================================
//  贴花与粒子
// ======================================================================
function canvas(size, h = size) { const c = document.createElement('canvas'); c.width = size; c.height = h; return [c, c.getContext('2d')]; }
function toTex(c, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function siteDecal(letter) {
  const S = 256; const [c, ctx] = canvas(S); const r = rng(letter.charCodeAt(0));
  ctx.font = 'bold 200px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(176,28,22,0.92)';
  ctx.fillText(letter, S / 2, S / 2 + 8);
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(176,28,22,0.92)';
  ctx.beginPath(); ctx.arc(S / 2, S / 2 + 6, 112, 0, Math.PI * 2); ctx.stroke();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.6})`; ctx.fillRect(r() * S, r() * S, r() * 4, r() * 4); }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(176,28,22,0.55)';
  for (let i = 0; i < 7; i++) { const x = 70 + r() * 120; ctx.fillRect(x, 200 + r() * 15, 2.5, 15 + r() * 35); }
  return toTex(c);
}

export function textDecal(text, color = 'rgba(30,30,30,0.8)', w = 512, h = 128, font = 'bold 70px "Arial Black", sans-serif') {
  const [c, ctx] = canvas(w, h);
  ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(text, w / 2, h / 2);
  const r = rng(text.length * 31);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 600; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.5})`; ctx.fillRect(r() * w, r() * h, r() * 3, r() * 3); }
  return toTex(c);
}

export function grimeDecal(seed, color = [115, 95, 68]) {
  const S = 256; const [c, ctx] = canvas(S); const r = rng(seed);
  for (let i = 0; i < 18; i++) {
    const x = S / 2 + (r() - 0.5) * S * 0.55, y = S / 2 + (r() - 0.5) * S * 0.55, rad = 32 + r() * 64;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${color[0]},${color[1]},${color[2]},${0.03 + r() * 0.035})`); g.addColorStop(1, `rgba(${color[0]},${color[1]},${color[2]},0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  }
  return toTex(c);
}

export function posterDecal(seed) {
  const [c, ctx] = canvas(128, 192); const r = rng(seed);
  const hues = [[180, 60, 40], [40, 90, 140], [200, 170, 60], [60, 120, 70]];
  const h = hues[Math.floor(r() * hues.length)];
  ctx.fillStyle = `rgb(${h[0]},${h[1]},${h[2]})`; ctx.fillRect(6, 6, 116, 180);
  ctx.fillStyle = 'rgba(240,230,200,0.9)'; ctx.fillRect(16, 20, 96, 70);
  ctx.fillStyle = 'rgba(20,20,20,0.8)';
  for (let i = 0; i < 6; i++) ctx.fillRect(16, 105 + i * 12, 40 + r() * 56, 5);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.7})`; ctx.fillRect(r() * 128, r() * 192, r() * 6, r() * 6); }
  ctx.fillStyle = 'rgba(0,0,0,1)'; ctx.beginPath(); ctx.moveTo(90, 192); ctx.lineTo(128, 150); ctx.lineTo(128, 192); ctx.fill();
  return toTex(c);
}

export function softParticle() {
  const S = 128; const [c, ctx] = canvas(S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTex(c);
}

export function smokeParticle() {
  const S = 256; const [c, ctx] = canvas(S); const r = rng(7);
  for (let i = 0; i < 60; i++) {
    const a = r() * Math.PI * 2, d = r() * 60;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, rad = 25 + r() * 55;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  }
  const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTex(c);
}

export function flashStar() {
  const S = 128; const [c, ctx] = canvas(S);
  ctx.translate(S / 2, S / 2);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, S / 2);
  g.addColorStop(0, 'rgba(255,250,225,1)'); g.addColorStop(0.2, 'rgba(255,210,110,0.9)'); g.addColorStop(1, 'rgba(255,120,20,0)');
  ctx.fillStyle = g;
  for (let i = 0; i < 5; i++) { ctx.rotate(Math.PI * 2 / 5 + 0.2); ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(S / 2, 0); ctx.lineTo(0, 5); ctx.fill(); }
  ctx.beginPath(); ctx.arc(0, 0, S * 0.18, 0, 7); ctx.fill();
  return toTex(c);
}

export function bulletHole() {
  const S = 64; const [c, ctx] = canvas(S); const r = rng(3);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(8,6,4,1)'); g.addColorStop(0.18, 'rgba(18,13,9,0.98)'); g.addColorStop(0.3, 'rgba(70,55,38,0.7)'); g.addColorStop(0.55, 'rgba(120,100,75,0.25)'); g.addColorStop(1, 'rgba(120,100,75,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(30,22,15,0.6)'; ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) { const a = r() * 6.28; ctx.beginPath(); ctx.moveTo(S / 2, S / 2); ctx.lineTo(S / 2 + Math.cos(a) * (10 + r() * 14), S / 2 + Math.sin(a) * (10 + r() * 14)); ctx.stroke(); }
  return toTex(c);
}

export function bloodSplat() {
  const S = 256; const [c, ctx] = canvas(S); const r = rng(99);
  const cx = S / 2, cy = S / 2;
  // 中心不规则血团（多层叠加，边缘颜色更深、中心半透明发亮）
  for (let i = 0; i < 26; i++) {
    const a = r() * 6.28, d = r() * 34, rad = 10 + r() * 26;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(120,8,8,0.55)'); g.addColorStop(0.75, 'rgba(85,3,3,0.75)'); g.addColorStop(1, 'rgba(60,2,2,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
  }
  // 向外喷射的拉长血滴与细小飞溅点
  for (let i = 0; i < 40; i++) {
    const a = r() * 6.28, l = 40 + r() * 75, w = 1.5 + r() * 4.5;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
    ctx.fillStyle = `rgba(${70 + r() * 40 | 0},3,3,${0.65 + r() * 0.3})`;
    ctx.beginPath(); ctx.ellipse(l, 0, w * (1.6 + r() * 2), w, 0, 0, 7); ctx.fill();
    if (r() < 0.6) { ctx.beginPath(); ctx.ellipse(l * 0.7, 0, w * 3, w * 0.35, 0, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  for (let i = 0; i < 120; i++) {
    const a = r() * 6.28, l = 20 + r() * 105;
    ctx.fillStyle = `rgba(80,3,3,${0.5 + r() * 0.4})`;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * l, cy + Math.sin(a) * l, 0.6 + r() * 1.8, 0, 7); ctx.fill();
  }
  return toTex(c);
}

const _skyCache = new Map();
export function skyTexture(preset = 'dust2') {
  const key = ['dust2', 'mirage', 'nuke', 'ancient', 'inferno'].includes(preset) ? preset : 'dust2';
  if (_skyCache.has(key)) return _skyCache.get(key);
  const Wd = 1024, Hd = 512; const [c, ctx] = canvas(Wd, Hd);
  const g = ctx.createLinearGradient(0, 0, 0, Hd);
  const r = rng(42 + key.charCodeAt(0) * 19 + key.charCodeAt(1) * 7);

  if (key === 'nuke') {
    // 北欧阴天工业灰云天空（柔和漫射，绝无刺眼烈日）
    g.addColorStop(0, '#465666'); g.addColorStop(0.24, '#5a6b7c'); g.addColorStop(0.41, '#6c7d8d');
    g.addColorStop(0.50, '#8f9ca8'); g.addColorStop(0.57, '#66717c'); g.addColorStop(1, '#434c54');
    ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, Hd);
    for (let i = 0; i < 95; i++) {
      const x = r() * Wd, y = 25 + r() * 225, w = 85 + r() * 280, h = 14 + r() * 34;
      const bright = r() < 0.55;
      const cg = ctx.createRadialGradient(x, y, 0, x, y, w);
      cg.addColorStop(0, bright ? `rgba(175,188,200,${0.09 + r() * 0.11})` : `rgba(60,72,84,${0.10 + r() * 0.12})`);
      cg.addColorStop(1, 'rgba(110,124,136,0)');
      ctx.save(); ctx.translate(x, y); ctx.scale(1, h / w); ctx.translate(-x, -y);
      ctx.fillStyle = cg; ctx.fillRect(x - w, y - w, w * 2, w * 2); ctx.restore();
    }
    const sx = Wd * 0.60, sy = Hd * 0.26;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 180);
    sg.addColorStop(0, 'rgba(205,216,226,0.34)'); sg.addColorStop(0.45, 'rgba(168,180,192,0.14)'); sg.addColorStop(1, 'rgba(140,152,164,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, Wd, Hd);
  } else if (key === 'ancient') {
    // 中美洲阴郁潮湿雨林厚云层天空（暗淡写实，完全无眩光）
    g.addColorStop(0, '#344046'); g.addColorStop(0.26, '#435157'); g.addColorStop(0.42, '#4e5d63');
    g.addColorStop(0.50, '#687575'); g.addColorStop(0.58, '#46524d'); g.addColorStop(1, '#2b332e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, Hd);
    for (let i = 0; i < 110; i++) {
      const x = r() * Wd, y = 20 + r() * 235, w = 90 + r() * 290, h = 16 + r() * 38;
      const dark = r() < 0.58;
      const cg = ctx.createRadialGradient(x, y, 0, x, y, w);
      cg.addColorStop(0, dark ? `rgba(38,48,52,${0.14 + r() * 0.14})` : `rgba(126,142,144,${0.08 + r() * 0.09})`);
      cg.addColorStop(1, 'rgba(72,84,88,0)');
      ctx.save(); ctx.translate(x, y); ctx.scale(1, h / w); ctx.translate(-x, -y);
      ctx.fillStyle = cg; ctx.fillRect(x - w, y - w, w * 2, w * 2); ctx.restore();
    }
  } else if (key === 'inferno') {
    // 托斯卡纳傍晚暖金微光天空（克制柔和，非正午过曝惨白）
    g.addColorStop(0, '#385372'); g.addColorStop(0.28, '#5a738e'); g.addColorStop(0.42, '#6a829a');
    g.addColorStop(0.50, '#bda68a'); g.addColorStop(0.58, '#8d775f'); g.addColorStop(1, '#584a3a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, Hd);
    for (let i = 0; i < 65; i++) {
      const x = r() * Wd, y = 55 + r() * 175, w = 70 + r() * 230, h = 10 + r() * 22;
      const cg = ctx.createRadialGradient(x, y, 0, x, y, w);
      cg.addColorStop(0, `rgba(222,198,172,${0.07 + r() * 0.09})`); cg.addColorStop(1, 'rgba(222,198,172,0)');
      ctx.save(); ctx.translate(x, y); ctx.scale(1, h / w); ctx.translate(-x, -y);
      ctx.fillStyle = cg; ctx.fillRect(x - w, y - w, w * 2, w * 2); ctx.restore();
    }
    const sx = Wd * 0.64, sy = Hd * 0.34;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 150);
    sg.addColorStop(0, 'rgba(255,222,175,0.68)'); sg.addColorStop(0.18, 'rgba(240,196,142,0.34)'); sg.addColorStop(0.55, 'rgba(206,166,125,0.10)'); sg.addColorStop(1, 'rgba(188,154,120,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, Wd, Hd);
  } else if (key === 'mirage') {
    // 摩洛哥上午写实深蓝微尘天空
    g.addColorStop(0, '#2e5684'); g.addColorStop(0.30, '#6087b0'); g.addColorStop(0.45, '#99aec0');
    g.addColorStop(0.51, '#c4b296'); g.addColorStop(0.58, '#9b876a'); g.addColorStop(1, '#6a5943');
    ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, Hd);
    for (let i = 0; i < 55; i++) {
      const x = r() * Wd, y = 60 + r() * 165, w = 65 + r() * 210, h = 8 + r() * 20;
      const cg = ctx.createRadialGradient(x, y, 0, x, y, w);
      cg.addColorStop(0, `rgba(224,218,206,${0.06 + r() * 0.08})`); cg.addColorStop(1, 'rgba(224,218,206,0)');
      ctx.save(); ctx.translate(x, y); ctx.scale(1, h / w); ctx.translate(-x, -y);
      ctx.fillStyle = cg; ctx.fillRect(x - w, y - w, w * 2, w * 2); ctx.restore();
    }
    const sx = Wd * 0.62, sy = Hd * 0.24;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 125);
    sg.addColorStop(0, 'rgba(252,238,208,0.72)'); sg.addColorStop(0.14, 'rgba(242,220,182,0.40)'); sg.addColorStop(0.45, 'rgba(218,192,150,0.12)'); sg.addColorStop(1, 'rgba(200,178,142,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, Wd, Hd);
  } else {
    // Dust2 突尼斯写实沙漠深蓝晴空（柔和克制，非刺眼过曝白）
    g.addColorStop(0, '#2a5280'); g.addColorStop(0.30, '#5a82ad'); g.addColorStop(0.45, '#95a9bc');
    g.addColorStop(0.51, '#c0b095'); g.addColorStop(0.58, '#988568'); g.addColorStop(1, '#665640');
    ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, Hd);
    for (let i = 0; i < 55; i++) {
      const x = r() * Wd, y = 60 + r() * 165, w = 65 + r() * 210, h = 8 + r() * 20;
      const cg = ctx.createRadialGradient(x, y, 0, x, y, w);
      cg.addColorStop(0, `rgba(222,216,204,${0.06 + r() * 0.08})`); cg.addColorStop(1, 'rgba(222,216,204,0)');
      ctx.save(); ctx.translate(x, y); ctx.scale(1, h / w); ctx.translate(-x, -y);
      ctx.fillStyle = cg; ctx.fillRect(x - w, y - w, w * 2, w * 2); ctx.restore();
    }
    const sx = Wd * 0.62, sy = Hd * 0.24;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 125);
    sg.addColorStop(0, 'rgba(250,236,205,0.72)'); sg.addColorStop(0.14, 'rgba(238,216,178,0.38)'); sg.addColorStop(0.45, 'rgba(214,188,148,0.12)'); sg.addColorStop(1, 'rgba(196,174,138,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, Wd, Hd);
  }
  const t = toTex(c); t.mapping = THREE.EquirectangularReflectionMapping;
  _skyCache.set(key, t);
  return t;
}

// ======================================================================
//  材质库
// ======================================================================
let cache = null;
export function getMaterials() {
  if (cache) return cache;
  const std = (tex, opts = {}) => new THREE.MeshStandardMaterial({
    ...tex, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92, metalness: 0, vertexColors: true, ...opts,
  });
  const baseSandstone = sandstone(1, [0.96, 0.96, 0.96], 512);
  const basePlaster = plaster(3, [0.96, 0.96, 0.96], 512);
  const basePaving = paving(5, [0.96, 0.96, 0.96]);
  const baseConcrete = concrete(6, 256);
  const baseCorr = corrugated(9, [0.92, 0.92, 0.92], 256);
  const basePlanks = planks(11, [0.92, 0.92, 0.92], 512, 4, true);
  const baseBeam = planks(15, [0.92, 0.92, 0.92], 256, 1, false);
  const baseFabric = fabric(19, [0.96, 0.96, 0.96]);
  const baseTrim = trimStone(12, 256);
  const baseHazard = hazardStripes(21, 128);
  const baseWater = waterRipples(23, 128);
  const baseCleanPanel = cleanPanel(29, 128);
  const baseBrightSand = brightSand(31, 128);
  const ns95 = () => new THREE.Vector2(0.95, 0.95);
  cache = {
    sandstone: std(baseSandstone, { color: 0xd8b888, normalScale: ns95() }),
    sandstoneDark: std(baseSandstone, { color: 0xbf9b6e }),
    sandstoneLight: std(baseSandstone, { color: 0xe3cba0 }),
    plaster: std(basePlaster, { color: 0xe4d7bc }),
    plasterWarm: std(basePlaster, { color: 0xdeb98e }),
    floor: std(basePaving, { color: 0xc2b094, normalScale: ns95() }),
    floorDark: std(baseConcrete, { color: 0xb0a898 }),
    sand: std(sand(7, 256)),
    crate: std(crate(8), { normalScale: ns95(), roughness: 1.0 }),
    blue: std(baseCorr, { color: 0x2b5086, metalness: 0.38, roughness: 0.95, normalScale: ns95() }),
    metal: std(baseCorr, { color: 0x566052, metalness: 0.48, roughness: 0.9 }),
    wood: std(basePlanks, { color: 0x704e2e, roughness: 1.0 }),
    woodDoor: std(basePlanks, { color: 0x6b5338, normalScale: ns95(), roughness: 1.0 }),
    beam: std(baseBeam, { color: 0x5e4228, roughness: 1.0 }),
    trim: std(baseTrim),
    dark: new THREE.MeshStandardMaterial({ color: 0x15110c, roughness: 0.85, metalness: 0.1 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0xa8502e, roughness: 0.95, side: THREE.DoubleSide }),
    cloth2: new THREE.MeshStandardMaterial({ color: 0x3f6a7a, roughness: 0.95, side: THREE.DoubleSide }),
    wire: new THREE.LineBasicMaterial({ color: 0x1a1612 }),
    foliage: new THREE.MeshStandardMaterial({ color: 0x55702f, roughness: 0.85, side: THREE.DoubleSide }),
    bark: new THREE.MeshStandardMaterial({ ...baseBeam, color: 0x6a523b, roughness: 1 }),
    barrel: new THREE.MeshStandardMaterial({ ...baseCorr, color: 0x7a3822, metalness: 0.45, roughness: 0.9 }),
    barrel2: new THREE.MeshStandardMaterial({ ...baseCorr, color: 0x3c583c, metalness: 0.45, roughness: 0.9 }),
    sandbag: new THREE.MeshStandardMaterial({ ...baseFabric, color: 0x9e8c66, roughness: 1 }),
    arenaWall: std(basePlaster, { color: 0xc6cbd2 }),
    arenaWallDark: std(baseSandstone, { color: 0x7a7f88 }),
    arenaFloor: std(baseConcrete, { color: 0x8e939b }),
    redPaint: new THREE.MeshStandardMaterial({ color: 0xc92424, roughness: 0.58, metalness: 0.12, vertexColors: true }),
    redCrate: std(baseCorr, { color: 0x454a52, metalness: 0.42, roughness: 0.88 }),
    // Dust2 (de_dust2) CS2 Source 2 写实突尼斯日光砂岩与做旧象牙灰泥（绝不过曝惨白）
    dust2PlasterCream: std(basePlaster, { color: 0xc4b69b, roughness: 0.90 }),
    dust2Sandstone: std(baseSandstone, { color: 0xae9672, normalScale: ns95(), roughness: 0.90 }),
    dust2Sand: std(baseBrightSand, { color: 0xdcc7a0, roughness: 0.94 }),
    dust2Road: std(basePaving, { color: 0x80786c, normalScale: ns95(), roughness: 0.88 }),
    dust2Blue: std(baseCorr, { color: 0x234d74, metalness: 0.26, roughness: 0.56, normalScale: ns95() }),
    dust2WoodDoor: std(basePlanks, { color: 0x503821, roughness: 0.92, normalScale: ns95() }),
    dust2Tunnel: std(baseSandstone, { color: 0x6c655a, normalScale: ns95(), roughness: 0.92 }),
    // Mirage 摩洛哥写实暖阳材质（沉稳日晒灰泥，绝不过曝）
    mirageTile: std(basePaving, { color: 0xa4957d, normalScale: ns95(), roughness: 0.88 }),
    mirageCarpet: new THREE.MeshStandardMaterial({ ...baseFabric, color: 0x7d2520, roughness: 0.95, vertexColors: true }),
    miragePlasterCream: std(basePlaster, { color: 0xc6b79c, roughness: 0.90 }),
    miragePlasterWarm: std(basePlaster, { color: 0xb29570, roughness: 0.90 }),
    mirageTerracotta: std(baseSandstone, { color: 0x96573c, roughness: 0.90 }),
    mirageStone: std(baseSandstone, { color: 0xa69276, normalScale: ns95(), roughness: 0.90 }),
    mirageTeal: std(basePlanks, { color: 0x2a5a68, roughness: 0.84, normalScale: ns95() }),
    mirageVan: std(baseCleanPanel, { color: 0xb0aca2, roughness: 0.54, metalness: 0.14 }),
    mirageWood: std(basePlanks, { color: 0x5a3e27, roughness: 0.92, normalScale: ns95() }),
    mirageArch: std(baseSandstone, { color: 0xb29e7e, normalScale: ns95(), roughness: 0.90 }),
    // Nuke 核子危机 CS2 Source 2 写实阴天工业核电站材质（做旧工业灰白/中灰混凝土/低饱和工业蓝黄红，绝不刺眼医院白）
    nukeWallWhite: std(baseCleanPanel, { color: 0xb4bcc4, roughness: 0.84, metalness: 0.04 }),
    nukeWallCream: std(baseCleanPanel, { color: 0xb2aba0, roughness: 0.86, metalness: 0.03 }),
    nukeWallBlueTrim: std(baseCleanPanel, { color: 0x386386, roughness: 0.62, metalness: 0.16 }),
    nukeFloorLight: std(baseCleanPanel, { color: 0x8c949c, roughness: 0.80, metalness: 0.05 }),
    nukeFloorBlue: std(baseCleanPanel, { color: 0x44586a, roughness: 0.68, metalness: 0.08 }),
    nukeSteelBright: std(baseCorr, { color: 0x7a848e, metalness: 0.34, roughness: 0.46, normalScale: ns95() }),
    nukeAsphalt: std(baseCleanPanel, { color: 0x4a5058, roughness: 0.90, metalness: 0.02 }),
    nukeConcrete: std(baseCleanPanel, { color: 0x828b94, roughness: 0.86 }),
    nukeConcreteDark: std(baseCleanPanel, { color: 0x4e565f, roughness: 0.88 }),
    nukeSteel: std(baseCorr, { color: 0x48515a, metalness: 0.38, roughness: 0.48, normalScale: ns95() }),
    nukeBluePanel: std(baseCorr, { color: 0x2d587c, metalness: 0.24, roughness: 0.56, normalScale: ns95() }),
    nukeYellowPanel: std(baseCleanPanel, { color: 0xb38c38, metalness: 0.12, roughness: 0.58 }),
    nukeRedContainer: std(baseCorr, { color: 0x8c312b, metalness: 0.24, roughness: 0.58, normalScale: ns95() }),
    nukeHazard: std(baseHazard, { color: 0xcccccc, roughness: 0.60, metalness: 0.10 }),
    nukeFloor: std(baseCleanPanel, { color: 0x788088, roughness: 0.80, metalness: 0.05 }),
    nukeGlass: new THREE.MeshStandardMaterial({
      color: 0x5c7c90, roughness: 0.18, metalness: 0.16,
      transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, vertexColors: true,
    }),
    // Ancient 远古遗迹 CS2 Source 2 暗淡阴湿雨林玛雅神庙写实材质
    ancientStone: std(baseSandstone, { color: 0x6c7168, normalScale: ns95(), roughness: 0.90 }),
    ancientMossStone: std(baseSandstone, { color: 0x4a5b41, normalScale: ns95(), roughness: 0.93 }),
    ancientWallDark: std(baseSandstone, { color: 0x3f4541, normalScale: ns95(), roughness: 0.92 }),
    ancientDirt: std(basePaving, { color: 0x564c3f, roughness: 0.96 }),
    ancientRedWall: std(basePlaster, { color: 0x7a3c30, roughness: 0.90 }),
    ancientOchre: std(baseSandstone, { color: 0x8a795d, normalScale: ns95(), roughness: 0.90 }),
    ancientWater: new THREE.MeshStandardMaterial({
      ...baseWater, color: 0x2e6060, roughness: 0.20, metalness: 0.14,
      transparent: true, opacity: 0.84, vertexColors: true,
    }),
    ancientWood: std(basePlanks, { color: 0x4a3624, roughness: 0.94, normalScale: ns95() }),
    ancientFoliage: new THREE.MeshStandardMaterial({ color: 0x2a4623, roughness: 0.88, side: THREE.DoubleSide, vertexColors: true }),
    ancientTempleGold: std(baseTrim, { color: 0x94783c, metalness: 0.34, roughness: 0.52 }),
    // Inferno 炼狱小镇 CS2 Source 2 傍晚暖金做旧托斯卡纳小镇写实材质
    infernoStuccoCream: std(basePlaster, { color: 0xc2b69f, roughness: 0.90 }),
    infernoStuccoOchre: std(basePlaster, { color: 0xb28c56, roughness: 0.90 }),
    infernoStuccoPeach: std(basePlaster, { color: 0xa26852, roughness: 0.90 }),
    infernoTerracottaRoof: std(baseCorr, { color: 0x884532, roughness: 0.84, metalness: 0.04, normalScale: ns95() }),
    infernoCobble: std(basePaving, { color: 0x70695e, normalScale: ns95(), roughness: 0.88 }),
    infernoStone: std(baseSandstone, { color: 0x837c70, normalScale: ns95(), roughness: 0.90 }),
    infernoWood: std(basePlanks, { color: 0x503622, roughness: 0.92, normalScale: ns95() }),
    infernoGreenShutter: std(basePlanks, { color: 0x2c4e35, roughness: 0.84, normalScale: ns95() }),
    infernoMarble: std(baseCleanPanel, { color: 0xb2aca0, roughness: 0.40, metalness: 0.05 }),
    infernoBrick: std(baseSandstone, { color: 0x794134, normalScale: ns95(), roughness: 0.92 }),
  };
  return cache;
}
