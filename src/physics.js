// ======================================================================
//  物理：AABB 世界 + Source 引擎风格的玩家移动 (PM_Friction / Accelerate /
//  AirAccelerate / StepSlideMove / 蹲跳 / 体力惩罚)
// ======================================================================
import { MOVE } from './config.js';

const EPS = 0.03125;

const GRID_N = 32;
const TRI_MAT_NAMES = ['stone', 'sand', 'wood', 'metal'];
const TRI_PROXIES = [];
for (let m = 0; m < 4; m++) {
  for (let pen = 0; pen < 2; pen++) {
    TRI_PROXIES.push({
      mat: TRI_MAT_NAMES[m],
      pen: pen === 1,
      noDecal: false,
      isTriMesh: true,
      thick: pen === 1 ? 18 : 48,
      id: -1 - (m * 2 + pen),
    });
  }
}

// ======================================================================
//  零 GC 扁平数组 3D 三角形 BVH（支持 40k~120k Valve CS2 .mesh 实时 120FPS 射线与扫掠碰撞）
// ======================================================================
export class TriBVH {
  constructor(verts, tris, triFlags = null) {
    const nt = (tris.length / 3) | 0;
    this.nt = nt;
    this.tv = new Float32Array(nt * 9);  // 排布后三角形顶点 v0,v1,v2
    this.tn = new Float32Array(nt * 3);  // 排布后单位法线
    this.tb = new Float32Array(nt * 6);  // 排布后包围盒 mn,mx
    this.tf = new Uint8Array(nt);        // bit0=noRay, bit1=noCollide, bit2=pen, bits4..5=matCode(0..3)
    this._stack = new Int32Array(96);

    if (nt === 0) {
      this.nodeMin = new Float32Array(0);
      this.nodeMax = new Float32Array(0);
      this.nodeLeft = new Int32Array(0);
      this.nodeRight = new Int32Array(0);
      this.nNodes = 0;
      return;
    }

    // 预计算每个三角形的 AABB 与质心（用于极速非递归 BVH 划分）
    const order = new Uint32Array(nt);
    const bMin = new Float32Array(nt * 3);
    const bMax = new Float32Array(nt * 3);
    const cent = new Float32Array(nt * 3);
    for (let i = 0; i < nt; i++) {
      order[i] = i;
      const i0 = tris[i * 3] * 3, i1 = tris[i * 3 + 1] * 3, i2 = tris[i * 3 + 2] * 3;
      const x0 = verts[i0], y0 = verts[i0 + 1], z0 = verts[i0 + 2];
      const x1 = verts[i1], y1 = verts[i1 + 1], z1 = verts[i1 + 2];
      const x2 = verts[i2], y2 = verts[i2 + 1], z2 = verts[i2 + 2];
      const mnx = x0 < x1 ? (x0 < x2 ? x0 : x2) : (x1 < x2 ? x1 : x2);
      const mny = y0 < y1 ? (y0 < y2 ? y0 : y2) : (y1 < y2 ? y1 : y2);
      const mnz = z0 < z1 ? (z0 < z2 ? z0 : z2) : (z1 < z2 ? z1 : z2);
      const mxx = x0 > x1 ? (x0 > x2 ? x0 : x2) : (x1 > x2 ? x1 : x2);
      const mxy = y0 > y1 ? (y0 > y2 ? y0 : y2) : (y1 > y2 ? y1 : y2);
      const mxz = z0 > z1 ? (z0 > z2 ? z0 : z2) : (z1 > z2 ? z1 : z2);
      const o3 = i * 3;
      bMin[o3] = mnx; bMin[o3 + 1] = mny; bMin[o3 + 2] = mnz;
      bMax[o3] = mxx; bMax[o3 + 1] = mxy; bMax[o3 + 2] = mxz;
      cent[o3] = (mnx + mxx) * 0.5;
      cent[o3 + 1] = (mny + mxy) * 0.5;
      cent[o3 + 2] = (mnz + mxz) * 0.5;
    }

    const maxNodes = Math.max(2, nt * 2);
    const nMin = new Float32Array(maxNodes * 3);
    const nMax = new Float32Array(maxNodes * 3);
    const nLeft = new Int32Array(maxNodes);
    const nRight = new Int32Array(maxNodes);
    let nNodes = 1;

    // 迭代栈构建 BVH（每叶 <= 6 三角形）
    const sNode = new Int32Array(128);
    const sStart = new Int32Array(128);
    const sCount = new Int32Array(128);
    let sp = 0;
    sNode[0] = 0; sStart[0] = 0; sCount[0] = nt; sp = 1;

    while (sp > 0) {
      sp--;
      const ni = sNode[sp], start = sStart[sp], count = sCount[sp];
      let mnx = Infinity, mny = Infinity, mnz = Infinity;
      let mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
      let cmnx = Infinity, cmny = Infinity, cmnz = Infinity;
      let cmxx = -Infinity, cmxy = -Infinity, cmxz = -Infinity;
      const end = start + count;
      for (let i = start; i < end; i++) {
        const ti = order[i] * 3;
        const a0 = bMin[ti], a1 = bMin[ti + 1], a2 = bMin[ti + 2];
        const b0 = bMax[ti], b1 = bMax[ti + 1], b2 = bMax[ti + 2];
        if (a0 < mnx) mnx = a0; if (a1 < mny) mny = a1; if (a2 < mnz) mnz = a2;
        if (b0 > mxx) mxx = b0; if (b1 > mxy) mxy = b1; if (b2 > mxz) mxz = b2;
        const c0 = cent[ti], c1 = cent[ti + 1], c2 = cent[ti + 2];
        if (c0 < cmnx) cmnx = c0; if (c1 < cmny) cmny = c1; if (c2 < cmnz) cmnz = c2;
        if (c0 > cmxx) cmxx = c0; if (c1 > cmxy) cmxy = c1; if (c2 > cmxz) cmxz = c2;
      }
      const no3 = ni * 3;
      nMin[no3] = mnx; nMin[no3 + 1] = mny; nMin[no3 + 2] = mnz;
      nMax[no3] = mxx; nMax[no3 + 1] = mxy; nMax[no3 + 2] = mxz;

      if (count <= 6 || sp + 2 >= 126) {
        nLeft[ni] = -(start + 1);
        nRight[ni] = count;
        continue;
      }

      let axis = 0, ext = cmxx - cmnx;
      const ey = cmxy - cmny, ez = cmxz - cmnz;
      if (ey > ext) { axis = 1; ext = ey; }
      if (ez > ext) { axis = 2; ext = ez; }

      let mid;
      if (ext < 1e-4) {
        mid = start + (count >> 1);
      } else {
        const split = axis === 0 ? (cmnx + cmxx) * 0.5 : axis === 1 ? (cmny + cmxy) * 0.5 : (cmnz + cmxz) * 0.5;
        let i = start, j = end - 1;
        while (i <= j) {
          if (cent[order[i] * 3 + axis] < split) {
            i++;
          } else {
            const tmp = order[i]; order[i] = order[j]; order[j] = tmp; j--;
          }
        }
        mid = i;
        if (mid === start || mid === end) mid = start + (count >> 1);
      }

      const lc = nNodes++;
      const rc = nNodes++;
      nLeft[ni] = lc;
      nRight[ni] = rc;
      sNode[sp] = rc; sStart[sp] = mid; sCount[sp] = end - mid; sp++;
      sNode[sp] = lc; sStart[sp] = start; sCount[sp] = mid - start; sp++;
    }

    this.nodeMin = nMin.subarray(0, nNodes * 3);
    this.nodeMax = nMax.subarray(0, nNodes * 3);
    this.nodeLeft = nLeft.subarray(0, nNodes);
    this.nodeRight = nRight.subarray(0, nNodes);
    this.nNodes = nNodes;

    // 按 BVH 叶序紧密重排三角形数据（极大提升 L1/L2 缓存命中率）
    const tv = this.tv, tn = this.tn, tb = this.tb, tf = this.tf;
    for (let i = 0; i < nt; i++) {
      const src = order[i];
      const i0 = tris[src * 3] * 3, i1 = tris[src * 3 + 1] * 3, i2 = tris[src * 3 + 2] * 3;
      const x0 = verts[i0], y0 = verts[i0 + 1], z0 = verts[i0 + 2];
      const x1 = verts[i1], y1 = verts[i1 + 1], z1 = verts[i1 + 2];
      const x2 = verts[i2], y2 = verts[i2 + 1], z2 = verts[i2 + 2];
      const o9 = i * 9;
      tv[o9] = x0; tv[o9 + 1] = y0; tv[o9 + 2] = z0;
      tv[o9 + 3] = x1; tv[o9 + 4] = y1; tv[o9 + 5] = z1;
      tv[o9 + 6] = x2; tv[o9 + 7] = y2; tv[o9 + 8] = z2;
      const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
      const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 1e-8) { const inv = 1 / nl; nx *= inv; ny *= inv; nz *= inv; }
      else { nx = 0; ny = 1; nz = 0; }
      const o3 = i * 3;
      tn[o3] = nx; tn[o3 + 1] = ny; tn[o3 + 2] = nz;
      const o6 = i * 6, s3 = src * 3;
      tb[o6] = bMin[s3]; tb[o6 + 1] = bMin[s3 + 1]; tb[o6 + 2] = bMin[s3 + 2];
      tb[o6 + 3] = bMax[s3]; tb[o6 + 4] = bMax[s3 + 1]; tb[o6 + 5] = bMax[s3 + 2];
      tf[i] = triFlags ? triFlags[src] : 0;
    }
  }

  // Möller-Trumbore 双面射线求交（前近后远子节点排序，零分配）
  raycast(ox, oy, oz, dx, dy, dz, maxT, anyOnly, out) {
    if (this.nNodes === 0) return anyOnly ? false : null;
    const ix = Math.abs(dx) > 1e-12 ? 1 / dx : (dx >= 0 ? 1e30 : -1e30);
    const iy = Math.abs(dy) > 1e-12 ? 1 / dy : (dy >= 0 ? 1e30 : -1e30);
    const iz = Math.abs(dz) > 1e-12 ? 1 / dz : (dz >= 0 ? 1e30 : -1e30);
    const nMin = this.nodeMin, nMax = this.nodeMax, nLeft = this.nodeLeft, nRight = this.nodeRight;
    const tv = this.tv, tn = this.tn, tf = this.tf;
    const stack = this._stack;
    let sp = 0;
    stack[sp++] = 0;
    let bestT = maxT;
    let bestTi = -1;

    while (sp > 0) {
      const ni = stack[--sp];
      const no3 = ni * 3;
      let t1 = (nMin[no3] - ox) * ix, t2 = (nMax[no3] - ox) * ix;
      let tmin = t1 < t2 ? t1 : t2, tmax = t1 > t2 ? t1 : t2;
      t1 = (nMin[no3 + 1] - oy) * iy; t2 = (nMax[no3 + 1] - oy) * iy;
      const ty0 = t1 < t2 ? t1 : t2, ty1 = t1 > t2 ? t1 : t2;
      if (ty0 > tmin) tmin = ty0; if (ty1 < tmax) tmax = ty1;
      t1 = (nMin[no3 + 2] - oz) * iz; t2 = (nMax[no3 + 2] - oz) * iz;
      const tz0 = t1 < t2 ? t1 : t2, tz1 = t1 > t2 ? t1 : t2;
      if (tz0 > tmin) tmin = tz0; if (tz1 < tmax) tmax = tz1;
      if (tmax < (tmin > 0 ? tmin : 0) || tmin > bestT) continue;

      const left = nLeft[ni];
      if (left < 0) {
        const first = -(left + 1);
        const end = first + nRight[ni];
        for (let ti = first; ti < end; ti++) {
          if (tf[ti] & 1) continue; // noRay
          const o9 = ti * 9;
          const v0x = tv[o9], v0y = tv[o9 + 1], v0z = tv[o9 + 2];
          const e1x = tv[o9 + 3] - v0x, e1y = tv[o9 + 4] - v0y, e1z = tv[o9 + 5] - v0z;
          const e2x = tv[o9 + 6] - v0x, e2y = tv[o9 + 7] - v0y, e2z = tv[o9 + 8] - v0z;
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-8 && det < 1e-8) continue;
          const invDet = 1 / det;
          const tx = ox - v0x, ty = oy - v0y, tz = oz - v0z;
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < 0 || u > 1) continue;
          const qx = ty * e1z - tz * e1y;
          const qy = tz * e1x - tx * e1z;
          const qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * invDet;
          if (v < 0 || u + v > 1) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
          if (t > 1e-4 && t < bestT) {
            if (anyOnly) return true;
            bestT = t;
            bestTi = ti;
          }
        }
      } else {
        const right = nRight[ni];
        const l3 = left * 3, r3 = right * 3;
        // 计算两子节点粗略近端距离，先探索更近的子节点以加速剪枝
        const ltx = (nMin[l3] - ox) * ix, ltx2 = (nMax[l3] - ox) * ix;
        const rtx = (nMin[r3] - ox) * ix, rtx2 = (nMax[r3] - ox) * ix;
        const lNear = ltx < ltx2 ? ltx : ltx2;
        const rNear = rtx < rtx2 ? rtx : rtx2;
        if (lNear < rNear) {
          stack[sp++] = right;
          stack[sp++] = left;
        } else {
          stack[sp++] = left;
          stack[sp++] = right;
        }
      }
    }
    if (anyOnly) return false;
    if (bestTi < 0) return null;
    const o3 = bestTi * 3;
    let nx = tn[o3], ny = tn[o3 + 1], nz = tn[o3 + 2];
    if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz; }
    const fl = tf[bestTi];
    const matCode = (fl >> 4) & 3;
    const pen = (fl & 4) ? 1 : 0;
    const box = TRI_PROXIES[matCode * 2 + pen];
    if (out) { out.t = bestT; out.box = box; out.nx = nx; out.ny = ny; out.nz = nz; return out; }
    return { t: bestT, box, nx, ny, nz };
  }

  // 精确 13 轴 Akenine-Möller 静态 AABB-三角形相交测试（用于站姿/蹲起净空校验）
  hullFits(x, y, z, hw, h) {
    if (this.nNodes === 0) return true;
    const ex = Math.max(0.5, hw - 0.2), ey = Math.max(0.5, h * 0.5 - 0.5), ez = ex;
    const cx = x, cy = y + h * 0.5, cz = z;
    const qMinX = cx - ex, qMaxX = cx + ex;
    const qMinY = cy - ey, qMaxY = cy + ey;
    const qMinZ = cz - ez, qMaxZ = cz + ez;

    const nMin = this.nodeMin, nMax = this.nodeMax, nLeft = this.nodeLeft, nRight = this.nodeRight;
    const tv = this.tv, tn = this.tn, tb = this.tb, tf = this.tf;
    const stack = this._stack;
    let sp = 0;
    stack[sp++] = 0;

    while (sp > 0) {
      const ni = stack[--sp];
      const no3 = ni * 3;
      if (nMax[no3] < qMinX || nMin[no3] > qMaxX ||
          nMax[no3 + 1] < qMinY || nMin[no3 + 1] > qMaxY ||
          nMax[no3 + 2] < qMinZ || nMin[no3 + 2] > qMaxZ) continue;
      const left = nLeft[ni];
      if (left < 0) {
        const first = -(left + 1);
        const end = first + nRight[ni];
        for (let ti = first; ti < end; ti++) {
          if (tf[ti] & 2) continue; // noCollide
          const o6 = ti * 6;
          if (tb[o6 + 3] < qMinX || tb[o6] > qMaxX ||
              tb[o6 + 4] < qMinY || tb[o6 + 1] > qMaxY ||
              tb[o6 + 5] < qMinZ || tb[o6 + 2] > qMaxZ) continue;
          const o9 = ti * 9, o3 = ti * 3;
          const v0x = tv[o9] - cx, v0y = tv[o9 + 1] - cy, v0z = tv[o9 + 2] - cz;
          const v1x = tv[o9 + 3] - cx, v1y = tv[o9 + 4] - cy, v1z = tv[o9 + 5] - cz;
          const v2x = tv[o9 + 6] - cx, v2y = tv[o9 + 7] - cy, v2z = tv[o9 + 8] - cz;
          // 1) 三角形平面轴
          const nx = tn[o3], ny = tn[o3 + 1], nz = tn[o3 + 2];
          const rPlane = ex * Math.abs(nx) + ey * Math.abs(ny) + ez * Math.abs(nz);
          const dPlane = nx * v0x + ny * v0y + nz * v0z;
          if (dPlane > rPlane || dPlane < -rPlane) continue;
          // 2) 9 条边叉乘轴
          if (triBoxEdgeSep(v0x, v0y, v0z, v1x, v1y, v1z, v2x, v2y, v2z, ex, ey, ez)) continue;
          return false;
        }
      } else {
        stack[sp++] = nRight[ni];
        stack[sp++] = left;
      }
    }
    return true;
  }

  // 精确 13 轴动态 SAT 扫掠 AABB vs 三角形（支持任意斜墙/斜坡/阶梯，防地板接缝卡脚）
  traceHull(sx, sy, sz, ex, ey, ez, hw, h, curBestDist, res) {
    if (this.nNodes === 0) return curBestDist;
    const vx = ex - sx, vy = ey - sy, vz = ez - sz;
    const len = Math.hypot(vx, vy, vz);
    if (len < 1e-6) return curBestDist;
    const hh = h * 0.5;
    const cx = sx, cy = sy + hh, cz = sz;
    const hx = hw, hy = hh, hz = hw;

    const qMinX = (sx < ex ? sx : ex) - hw - 1;
    const qMaxX = (sx > ex ? sx : ex) + hw + 1;
    const qMinY = (sy < ey ? sy : ey) - 1;
    const qMaxY = (sy > ey ? sy : ey) + h + 1;
    const qMinZ = (sz < ez ? sz : ez) - hw - 1;
    const qMaxZ = (sz > ez ? sz : ez) + hw + 1;

    const nMin = this.nodeMin, nMax = this.nodeMax, nLeft = this.nodeLeft, nRight = this.nodeRight;
    const tv = this.tv, tn = this.tn, tb = this.tb, tf = this.tf;
    const stack = this._stack;
    let sp = 0;
    stack[sp++] = 0;
    let bestU = curBestDist / len;
    let hitTi = -1;
    let bestNx = 0, bestNy = 0, bestNz = 0;

    while (sp > 0) {
      const ni = stack[--sp];
      const no3 = ni * 3;
      if (nMax[no3] < qMinX || nMin[no3] > qMaxX ||
          nMax[no3 + 1] < qMinY || nMin[no3 + 1] > qMaxY ||
          nMax[no3 + 2] < qMinZ || nMin[no3 + 2] > qMaxZ) continue;
      const left = nLeft[ni];
      if (left < 0) {
        const first = -(left + 1);
        const end = first + nRight[ni];
        for (let ti = first; ti < end; ti++) {
          if (tf[ti] & 2) continue; // noCollide
          const o6 = ti * 6;
          if (tb[o6 + 3] < qMinX || tb[o6] > qMaxX ||
              tb[o6 + 4] < qMinY || tb[o6 + 1] > qMaxY ||
              tb[o6 + 5] < qMinZ || tb[o6 + 2] > qMaxZ) continue;

          const o3 = ti * 3;
          let fnx = tn[o3], fny = tn[o3 + 1], fnz = tn[o3 + 2];
          // 防脚底共面地板接缝卡脚：脚底下方纯平地面在非向下运动时不可能阻挡前进
          if (Math.abs(fny) > 0.85 && tb[o6 + 4] <= sy + 0.35 && vy >= -1e-4) continue;
          // 头顶上方纯平天花板在非向上运动时不可能阻挡
          if (Math.abs(fny) > 0.85 && tb[o6 + 1] >= sy + h - 0.35 && vy <= 1e-4) continue;

          const o9 = ti * 9;
          const v0x = tv[o9], v0y = tv[o9 + 1], v0z = tv[o9 + 2];
          const v1x = tv[o9 + 3], v1y = tv[o9 + 4], v1z = tv[o9 + 5];
          const v2x = tv[o9 + 6], v2y = tv[o9 + 7], v2z = tv[o9 + 8];

          // 朝向玩家起点一致化法线（双面 Valve .mesh 必需）
          const sideDot = (cx - v0x) * fnx + (cy - v0y) * fny + (cz - v0z) * fnz;
          if (sideDot < 0) { fnx = -fnx; fny = -fny; fnz = -fnz; }

          // 动态 SAT：13 轴区间扫掠
          let tFirst = -Infinity, tLast = bestU;
          let hnx = fnx, hny = fny, hnz = fnz;
          let sep = false;

          // 内联轴测试宏函数（通过局部状态避免闭包分配）
          // 轴 0: 三角形法线（优先面法线，避免边缝假法线）
          {
            const bc = cx * fnx + cy * fny + cz * fnz;
            const br = hx * Math.abs(fnx) + hy * Math.abs(fny) + hz * Math.abs(fnz);
            const bv = vx * fnx + vy * fny + vz * fnz;
            const tp = v0x * fnx + v0y * fny + v0z * fnz;
            const bMin = bc - br, bMax = bc + br;
            if (Math.abs(bv) < 1e-9) {
              if (bMax < tp || bMin > tp) sep = true;
            } else if (bv > 0) {
              if (bMin > tp) sep = true;
              else {
                const u0 = (tp - bMax) / bv, u1 = (tp - bMin) / bv;
                if (u0 > tFirst) { tFirst = u0; hnx = -fnx; hny = -fny; hnz = -fnz; }
                if (u1 < tLast) tLast = u1;
              }
            } else {
              if (bMax < tp) sep = true;
              else {
                const u0 = (tp - bMin) / bv, u1 = (tp - bMax) / bv;
                if (u0 > tFirst) { tFirst = u0; hnx = fnx; hny = fny; hnz = fnz; }
                if (u1 < tLast) tLast = u1;
              }
            }
          }
          if (sep || tFirst > tLast || tLast < 0 || tFirst > bestU) continue;

          // 轴 1..3: 世界主轴 X, Y, Z（AABB vs 三角形包围盒）
          for (let ax = 0; ax < 3; ax++) {
            const bMin = (ax === 0 ? cx - hx : ax === 1 ? cy - hy : cz - hz);
            const bMax = (ax === 0 ? cx + hx : ax === 1 ? cy + hy : cz + hz);
            const bv = ax === 0 ? vx : ax === 1 ? vy : vz;
            const tMin = tb[o6 + ax], tMax = tb[o6 + 3 + ax];
            if (Math.abs(bv) < 1e-9) {
              if (bMax < tMin || bMin > tMax) { sep = true; break; }
            } else if (bv > 0) {
              if (bMin > tMax) { sep = true; break; }
              const u0 = (tMin - bMax) / bv, u1 = (tMax - bMin) / bv;
              if (u0 > tFirst + 1e-6) { tFirst = u0; hnx = ax === 0 ? -1 : 0; hny = ax === 1 ? -1 : 0; hnz = ax === 2 ? -1 : 0; }
              if (u1 < tLast) tLast = u1;
            } else {
              if (bMax < tMin) { sep = true; break; }
              const u0 = (tMax - bMin) / bv, u1 = (tMin - bMax) / bv;
              if (u0 > tFirst + 1e-6) { tFirst = u0; hnx = ax === 0 ? 1 : 0; hny = ax === 1 ? 1 : 0; hnz = ax === 2 ? 1 : 0; }
              if (u1 < tLast) tLast = u1;
            }
            if (tFirst > tLast || tLast < 0 || tFirst > bestU) { sep = true; break; }
          }
          if (sep) continue;

          // 轴 4..12: 9 条边叉乘轴
          const e0x = v1x - v0x, e0y = v1y - v0y, e0z = v1z - v0z;
          const e1x = v2x - v1x, e1y = v2y - v1y, e1z = v2z - v1z;
          const e2x = v0x - v2x, e2y = v0y - v2y, e2z = v0z - v2z;
          for (let ei = 0; ei < 3 && !sep; ei++) {
            const ex_ = ei === 0 ? e0x : ei === 1 ? e1x : e2x;
            const ey_ = ei === 0 ? e0y : ei === 1 ? e1y : e2y;
            const ez_ = ei === 0 ? e0z : ei === 1 ? e1z : e2z;
            for (let ui = 0; ui < 3; ui++) {
              let ax_, ay_, az_;
              if (ui === 0) { ax_ = 0; ay_ = -ez_; az_ = ey_; }
              else if (ui === 1) { ax_ = ez_; ay_ = 0; az_ = -ex_; }
              else { ax_ = -ey_; ay_ = ex_; az_ = 0; }
              const al2 = ax_ * ax_ + ay_ * ay_ + az_ * az_;
              if (al2 < 1e-10) continue;
              const bc = cx * ax_ + cy * ay_ + cz * az_;
              const br = hx * Math.abs(ax_) + hy * Math.abs(ay_) + hz * Math.abs(az_);
              const bv = vx * ax_ + vy * ay_ + vz * az_;
              const p0 = v0x * ax_ + v0y * ay_ + v0z * az_;
              const p1 = v1x * ax_ + v1y * ay_ + v1z * az_;
              const p2 = v2x * ax_ + v2y * ay_ + v2z * az_;
              const tMin = p0 < p1 ? (p0 < p2 ? p0 : p2) : (p1 < p2 ? p1 : p2);
              const tMax = p0 > p1 ? (p0 > p2 ? p0 : p2) : (p1 > p2 ? p1 : p2);
              const bMin = bc - br, bMax = bc + br;
              if (Math.abs(bv) < 1e-9) {
                if (bMax < tMin || bMin > tMax) { sep = true; break; }
              } else if (bv > 0) {
                if (bMin > tMax) { sep = true; break; }
                const u0 = (tMin - bMax) / bv, u1 = (tMax - bMin) / bv;
                if (u0 > tFirst + 1e-6) { tFirst = u0; hnx = -ax_; hny = -ay_; hnz = -az_; }
                if (u1 < tLast) tLast = u1;
              } else {
                if (bMax < tMin) { sep = true; break; }
                const u0 = (tMax - bMin) / bv, u1 = (tMin - bMax) / bv;
                if (u0 > tFirst + 1e-6) { tFirst = u0; hnx = ax_; hny = ay_; hnz = az_; }
                if (u1 < tLast) tLast = u1;
              }
              if (tFirst > tLast || tLast < 0 || tFirst > bestU) { sep = true; break; }
            }
          }
          if (sep) continue;

          if (tFirst >= -1e-4 && tFirst < bestU) {
            const hl = Math.hypot(hnx, hny, hnz);
            if (hl > 1e-8) {
              bestU = tFirst > 0 ? tFirst : 0;
              hitTi = ti;
              bestNx = hnx / hl; bestNy = hny / hl; bestNz = hnz / hl;
            }
          } else if (tFirst < -1e-4) {
            // 起点轻微相交：若朝向表面内部运动且穿透浅（<= 3.5u 贴墙滑行），在 u=0 沿面法线阻挡；深嵌入则忽略以允许脱困
            const vn = vx * fnx + vy * fny + vz * fnz;
            if (vn < -1e-4) {
              const planeDist = ((cx - v0x) * fnx + (cy - v0y) * fny + (cz - v0z) * fnz)
                - (hx * Math.abs(fnx) + hy * Math.abs(fny) + hz * Math.abs(fnz));
              if (planeDist >= -3.5) {
                if (0 < bestU) {
                  bestU = 0;
                  hitTi = ti;
                  bestNx = fnx; bestNy = fny; bestNz = fnz;
                }
              } else {
                res.startSolid = true;
              }
            }
          }
        }
      } else {
        stack[sp++] = nRight[ni];
        stack[sp++] = left;
      }
    }

    if (hitTi >= 0) {
      const fl = tf[hitTi];
      const matCode = (fl >> 4) & 3;
      const pen = (fl & 4) ? 1 : 0;
      res.nx = bestNx; res.ny = bestNy; res.nz = bestNz;
      res.box = TRI_PROXIES[matCode * 2 + pen];
      return bestU * len;
    }
    return curBestDist;
  }
}

function triBoxEdgeSep(v0x, v0y, v0z, v1x, v1y, v1z, v2x, v2y, v2z, ex, ey, ez) {
  let a, b, p0, p1, p2, mn, mx, rad;
  // e0 = v1 - v0
  let fx = v1x - v0x, fy = v1y - v0y, fz = v1z - v0z;
  let afx = Math.abs(fx), afy = Math.abs(fy), afz = Math.abs(fz);
  // X x e0 = (0, -fz, fy)
  p0 = -fz * v0y + fy * v0z; p2 = -fz * v2y + fy * v2z;
  mn = p0 < p2 ? p0 : p2; mx = p0 > p2 ? p0 : p2; rad = afz * ey + afy * ez;
  if (mn > rad || mx < -rad) return true;
  // Y x e0 = (fz, 0, -fx)
  p0 = fz * v0x - fx * v0z; p2 = fz * v2x - fx * v2z;
  mn = p0 < p2 ? p0 : p2; mx = p0 > p2 ? p0 : p2; rad = afz * ex + afx * ez;
  if (mn > rad || mx < -rad) return true;
  // Z x e0 = (-fy, fx, 0)
  p1 = -fy * v1x + fx * v1y; p2 = -fy * v2x + fx * v2y;
  mn = p1 < p2 ? p1 : p2; mx = p1 > p2 ? p1 : p2; rad = afy * ex + afx * ey;
  if (mn > rad || mx < -rad) return true;

  // e1 = v2 - v1
  fx = v2x - v1x; fy = v2y - v1y; fz = v2z - v1z;
  afx = Math.abs(fx); afy = Math.abs(fy); afz = Math.abs(fz);
  p0 = -fz * v0y + fy * v0z; p2 = -fz * v2y + fy * v2z;
  mn = p0 < p2 ? p0 : p2; mx = p0 > p2 ? p0 : p2; rad = afz * ey + afy * ez;
  if (mn > rad || mx < -rad) return true;
  p0 = fz * v0x - fx * v0z; p2 = fz * v2x - fx * v2z;
  mn = p0 < p2 ? p0 : p2; mx = p0 > p2 ? p0 : p2; rad = afz * ex + afx * ez;
  if (mn > rad || mx < -rad) return true;
  p0 = -fy * v0x + fx * v0y; p1 = -fy * v1x + fx * v1y;
  mn = p0 < p1 ? p0 : p1; mx = p0 > p1 ? p0 : p1; rad = afy * ex + afx * ey;
  if (mn > rad || mx < -rad) return true;

  // e2 = v0 - v2
  fx = v0x - v2x; fy = v0y - v2y; fz = v0z - v2z;
  afx = Math.abs(fx); afy = Math.abs(fy); afz = Math.abs(fz);
  p0 = -fz * v0y + fy * v0z; p1 = -fz * v1y + fy * v1z;
  mn = p0 < p1 ? p0 : p1; mx = p0 > p1 ? p0 : p1; rad = afz * ey + afy * ez;
  if (mn > rad || mx < -rad) return true;
  p0 = fz * v0x - fx * v0z; p1 = fz * v1x - fx * v1z;
  mn = p0 < p1 ? p0 : p1; mx = p0 > p1 ? p0 : p1; rad = afz * ex + afx * ez;
  if (mn > rad || mx < -rad) return true;
  p1 = -fy * v1x + fx * v1y; p2 = -fy * v2x + fx * v2y;
  mn = p1 < p2 ? p1 : p2; mx = p1 > p2 ? p1 : p2; rad = afy * ex + afx * ey;
  if (mn > rad || mx < -rad) return true;
  return false;
}

export class World {
  constructor() {
    this.boxes = [];
    this.cell = 256;
    this._cells = new Array(GRID_N * GRID_N);
    this._overflow = new Map();
    this.grid = { get size() { return 0; } };
    this.stamp = 0;
    this.triBVH = null;
    this.safetyBVH = null;
    this.ladders = [];
    this.doors = [];
  }
  clear() {
    this.boxes.length = 0;
    this._cells.fill(undefined);
    this._overflow.clear();
    this.stamp = 0;
    this.triBVH = null;
    this.safetyBVH = null;
    this.ladders.length = 0;
    this.doors.length = 0;
  }
  setTriMesh(verts, tris, triFlags = null) {
    this.triBVH = (verts && tris && tris.length) ? new TriBVH(verts, tris, triFlags) : null;
    return this.triBVH;
  }
  setNavSafetyTris(verts, tris, triFlags = null) {
    this.safetyBVH = (verts && tris && tris.length) ? new TriBVH(verts, tris, triFlags) : null;
    return this.safetyBVH;
  }
  setLadders(list) {
    this.ladders = Array.isArray(list) ? list : [];
  }
  setDoors(list) {
    this.doors = Array.isArray(list) ? list : [];
  }
  addDoor(door) {
    if (door) this.doors.push(door);
    return door;
  }

  // 动态交互门叶片精确 OBB 射线求交（与静态 triBVH 独立，绝不影响 400-pair Valve 静态 LOS）
  raycastDoors(ox, oy, oz, dx, dy, dz, maxT, ignore = null, out = null) {
    const doors = this.doors;
    if (!doors || !doors.length) return null;
    let bestT = maxT, bestBox = null, bnx = 0, bny = 0, bnz = 0;
    for (let di = 0; di < doors.length; di++) {
      const door = doors[di];
      if (door.broken || !door.leaves) continue;
      for (let li = 0; li < door.leaves.length; li++) {
        const lf = door.leaves[li];
        const proxy = lf.boxProxy;
        if (proxy === ignore) continue;
        // 转换到叶片局部坐标系：u 沿门宽 [0, len]，y 沿门高 [y0, y1]，v 沿门厚 [-ht, +ht]
        const rx = ox - lf.pivotX, rz = oz - lf.pivotZ;
        const c = lf.cos, s = lf.sin;
        const ou = rx * c + rz * s;
        const ov = -rx * s + rz * c;
        const du = dx * c + dz * s;
        const dv = -dx * s + dz * c;
        const ht = lf.thick * 0.5;
        let tmin = -Infinity, tmax = Infinity, axis = -1, sign = 0;
        if (Math.abs(du) < 1e-9) { if (ou < 0 || ou > lf.len) continue; }
        else {
          let t1 = (0 - ou) / du, t2 = (lf.len - ou) / du, sg = -1;
          if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sg = 1; }
          if (t1 > tmin) { tmin = t1; axis = 0; sign = sg; }
          if (t2 < tmax) tmax = t2;
        }
        if (Math.abs(dy) < 1e-9) { if (oy < lf.y0 || oy > lf.y1) continue; }
        else {
          let t1 = (lf.y0 - oy) / dy, t2 = (lf.y1 - oy) / dy, sg = -1;
          if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sg = 1; }
          if (t1 > tmin) { tmin = t1; axis = 1; sign = sg; }
          if (t2 < tmax) tmax = t2;
        }
        if (Math.abs(dv) < 1e-9) { if (ov < -ht || ov > ht) continue; }
        else {
          let t1 = (-ht - ov) / dv, t2 = (ht - ov) / dv, sg = -1;
          if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sg = 1; }
          if (t1 > tmin) { tmin = t1; axis = 2; sign = sg; }
          if (t2 < tmax) tmax = t2;
        }
        if (tmax < tmin || tmax < 0 || tmin < 0 || tmin >= bestT) continue;
        bestT = tmin;
        bestBox = proxy;
        if (axis === 0) { bnx = c * sign; bny = 0; bnz = s * sign; }
        else if (axis === 1) { bnx = 0; bny = sign; bnz = 0; }
        else { bnx = -s * sign; bny = 0; bnz = c * sign; }
      }
    }
    if (!bestBox) return null;
    if (out) { out.t = bestT; out.box = bestBox; out.nx = bnx; out.ny = bny; out.nz = bnz; return out; }
    return { t: bestT, box: bestBox, nx: bnx, ny: bny, nz: bnz };
  }
  _getCell(cx, cz) {
    if (cx >= 0 && cx < GRID_N && cz >= 0 && cz < GRID_N) return this._cells[cz * GRID_N + cx];
    return this._overflow.get(cx * 4096 + cz);
  }
  add(min, max, mat = 'stone', extra = {}) {
    const b = { min, max, mat, id: this.boxes.length, stamp: 0, ...extra };
    this.boxes.push(b);
    const c = this.cell;
    for (let x = Math.floor(min[0] / c); x <= Math.floor(max[0] / c); x++)
      for (let z = Math.floor(min[2] / c); z <= Math.floor(max[2] / c); z++) {
        if (x >= 0 && x < GRID_N && z >= 0 && z < GRID_N) {
          const idx = z * GRID_N + x;
          let arr = this._cells[idx];
          if (!arr) this._cells[idx] = arr = [];
          arr.push(b);
        } else {
          const k = x * 4096 + z;
          let arr = this._overflow.get(k);
          if (!arr) this._overflow.set(k, arr = []);
          arr.push(b);
        }
      }
    return b;
  }
  query(minx, minz, maxx, maxz, out) {
    out.length = 0;
    const s = ++this.stamp, c = this.cell;
    const x0 = Math.floor(minx / c), x1 = Math.floor(maxx / c), z0 = Math.floor(minz / c), z1 = Math.floor(maxz / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const arr = this._getCell(x, z); if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const b = arr[i];
        if (b.stamp !== s) { b.stamp = s; out.push(b); }
      }
    }
    return out;
  }

  // 射线检测：2D 网格 DDA 步进 + Y 轴早剪 + 预计算方向倒数 + 可选复用 out 零分配输出
  raycast(ox, oy, oz, dx, dy, dz, maxT, ignore = null, out = null) {
    const c = this.cell;
    let cx = Math.floor(ox / c), cz = Math.floor(oz / c);
    const ex = ox + dx * maxT, ey = oy + dy * maxT, ez = oz + dz * maxT;
    const endCx = Math.floor(ex / c), endCz = Math.floor(ez / c);
    const rMinY = oy < ey ? oy : ey;
    const rMaxY = oy > ey ? oy : ey;
    const ix = Math.abs(dx) < 1e-9 ? 0 : 1 / dx;
    const iy = Math.abs(dy) < 1e-9 ? 0 : 1 / dy;
    const iz = Math.abs(dz) < 1e-9 ? 0 : 1 / dz;
    const s = ++this.stamp;
    let best = maxT, hit = null, nx = 0, ny = 0, nz = 0;

    // 短距离射线（跨度 <= 1 格）：直接扫局部小格
    if (Math.abs(endCx - cx) <= 1 && Math.abs(endCz - cz) <= 1) {
      const x0 = Math.min(cx, endCx), x1 = Math.max(cx, endCx);
      const z0 = Math.min(cz, endCz), z1 = Math.max(cz, endCz);
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const arr = this._getCell(x, z);
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const b = arr[i];
            if (b.stamp === s) continue;
            b.stamp = s;
            if (b === ignore || b.noRay) continue;
            if (b.max[1] < rMinY || b.min[1] > rMaxY) continue;
            const r = rayBoxInv(ox, oy, oz, ix, iy, iz, b.min, b.max, best);
            if (r !== null && r.t < best) { best = r.t; hit = b; nx = r.nx; ny = r.ny; nz = r.nz; }
          }
        }
      }
      if (this.triBVH) {
        const th = this.triBVH.raycast(ox, oy, oz, dx, dy, dz, best, false, this._triOut || (this._triOut = { t: 0, box: null, nx: 0, ny: 0, nz: 0 }));
        if (th && th.t < best) { best = th.t; hit = th.box; nx = th.nx; ny = th.ny; nz = th.nz; }
      }
      if (!hit) return null;
      if (out) { out.t = best; out.box = hit; out.nx = nx; out.ny = ny; out.nz = nz; return out; }
      return { t: best, box: hit, nx, ny, nz };
    }

    // 长距离射线：Amanatides & Woo 2D DDA 沿射线穿过的格子精确步进
    const stepX = dx > 1e-9 ? 1 : dx < -1e-9 ? -1 : 0;
    const stepZ = dz > 1e-9 ? 1 : dz < -1e-9 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? Math.abs(c * ix) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(c * iz) : Infinity;
    let tMaxX = stepX > 0 ? ((cx + 1) * c - ox) * ix : stepX < 0 ? (cx * c - ox) * ix : Infinity;
    let tMaxZ = stepZ > 0 ? ((cz + 1) * c - oz) * iz : stepZ < 0 ? (cz * c - oz) * iz : Infinity;
    let tEnter = 0;
    const rawSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 3;
    const maxSteps = Number.isFinite(rawSteps) ? Math.min(256, rawSteps) : 0;

    for (let step = 0; step < maxSteps; step++) {
      if (tEnter > best + 0.01) break;
      const arr = this._getCell(cx, cz);
      if (arr) {
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (b.stamp === s) continue;
          b.stamp = s;
          if (b === ignore || b.noRay) continue;
          if (b.max[1] < rMinY || b.min[1] > rMaxY) continue;
          const r = rayBoxInv(ox, oy, oz, ix, iy, iz, b.min, b.max, best);
          if (r !== null && r.t < best) { best = r.t; hit = b; nx = r.nx; ny = r.ny; nz = r.nz; }
        }
      }
      if (cx === endCx && cz === endCz) break;
      if (tMaxX < tMaxZ) {
        tEnter = tMaxX; tMaxX += tDeltaX; cx += stepX;
      } else {
        tEnter = tMaxZ; tMaxZ += tDeltaZ; cz += stepZ;
      }
    }
    if (this.triBVH) {
      const th = this.triBVH.raycast(ox, oy, oz, dx, dy, dz, best, false, this._triOut || (this._triOut = { t: 0, box: null, nx: 0, ny: 0, nz: 0 }));
      if (th && th.t < best) { best = th.t; hit = th.box; nx = th.nx; ny = th.ny; nz = th.nz; }
    }
    if (!hit) return null;
    if (out) { out.t = best; out.box = hit; out.nx = nx; out.ny = ny; out.nz = nz; return out; }
    return { t: best, box: hit, nx, ny, nz };
  }

  // 纯遮挡测试：命中任意盒子或 BVH 三角形立即早退，零对象分配（供视线、AI 感知、头顶标识等高频判定）
  raycastAny(ox, oy, oz, dx, dy, dz, maxT, ignore = null) {
    const c = this.cell;
    let cx = Math.floor(ox / c), cz = Math.floor(oz / c);
    const ex = ox + dx * maxT, ey = oy + dy * maxT, ez = oz + dz * maxT;
    const endCx = Math.floor(ex / c), endCz = Math.floor(ez / c);
    const rMinY = oy < ey ? oy : ey;
    const rMaxY = oy > ey ? oy : ey;
    const ix = Math.abs(dx) < 1e-9 ? 0 : 1 / dx;
    const iy = Math.abs(dy) < 1e-9 ? 0 : 1 / dy;
    const iz = Math.abs(dz) < 1e-9 ? 0 : 1 / dz;
    const s = ++this.stamp;

    if (Math.abs(endCx - cx) <= 1 && Math.abs(endCz - cz) <= 1) {
      const x0 = Math.min(cx, endCx), x1 = Math.max(cx, endCx);
      const z0 = Math.min(cz, endCz), z1 = Math.max(cz, endCz);
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const arr = this._getCell(x, z);
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const b = arr[i];
            if (b.stamp === s) continue;
            b.stamp = s;
            if (b === ignore || b.noRay) continue;
            if (b.max[1] < rMinY || b.min[1] > rMaxY) continue;
            const r = rayBoxInv(ox, oy, oz, ix, iy, iz, b.min, b.max, maxT);
            if (r !== null && r.t < maxT) return true;
          }
        }
      }
      return this.triBVH ? this.triBVH.raycast(ox, oy, oz, dx, dy, dz, maxT, true, null) : false;
    }

    const stepX = dx > 1e-9 ? 1 : dx < -1e-9 ? -1 : 0;
    const stepZ = dz > 1e-9 ? 1 : dz < -1e-9 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? Math.abs(c * ix) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(c * iz) : Infinity;
    let tMaxX = stepX > 0 ? ((cx + 1) * c - ox) * ix : stepX < 0 ? (cx * c - ox) * ix : Infinity;
    let tMaxZ = stepZ > 0 ? ((cz + 1) * c - oz) * iz : stepZ < 0 ? (cz * c - oz) * iz : Infinity;
    const rawSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 3;
    const maxSteps = Number.isFinite(rawSteps) ? Math.min(256, rawSteps) : 0;

    for (let step = 0; step < maxSteps; step++) {
      const arr = this._getCell(cx, cz);
      if (arr) {
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (b.stamp === s) continue;
          b.stamp = s;
          if (b === ignore || b.noRay) continue;
          if (b.max[1] < rMinY || b.min[1] > rMaxY) continue;
          const r = rayBoxInv(ox, oy, oz, ix, iy, iz, b.min, b.max, maxT);
          if (r !== null && r.t < maxT) return true;
        }
      }
      if (cx === endCx && cz === endCz) break;
      if (tMaxX < tMaxZ) { tMaxX += tDeltaX; cx += stepX; }
      else { tMaxZ += tDeltaZ; cz += stepZ; }
    }
    return this.triBVH ? this.triBVH.raycast(ox, oy, oz, dx, dy, dz, maxT, true, null) : false;
  }

  // 胶囊近似为 AABB 的扫掠检测（扫掠包围盒早剪 + 预计算倒数 + Minkowski 展开）
  traceHull(sx, sy, sz, ex, ey, ez, hw, h) {
    const minX = (sx < ex ? sx : ex) - hw, maxX = (sx > ex ? sx : ex) + hw;
    const minY = sy < ey ? sy : ey, maxY = (sy > ey ? sy : ey) + h;
    const minZ = (sz < ez ? sz : ez) - hw, maxZ = (sz > ez ? sz : ez) + hw;
    const cand = this._hcand || (this._hcand = []);
    this.query(minX - 2, minZ - 2, maxX + 2, maxZ + 2, cand);
    const dx = ex - sx, dy = ey - sy, dz = ez - sz;
    const len = Math.hypot(dx, dy, dz);
    const res = this._tr || (this._tr = { fraction: 1, nx: 0, ny: 0, nz: 0, x: 0, y: 0, z: 0, box: null, startSolid: false });
    res.fraction = 1; res.nx = res.ny = res.nz = 0; res.box = null; res.startSolid = false;
    if (len < 1e-6) { res.x = sx; res.y = sy; res.z = sz; return res; }
    const invLen = 1 / len;
    const ux = dx * invLen, uy = dy * invLen, uz = dz * invLen;
    const ix = Math.abs(ux) < 1e-9 ? 0 : 1 / ux;
    const iy = Math.abs(uy) < 1e-9 ? 0 : 1 / uy;
    const iz = Math.abs(uz) < 1e-9 ? 0 : 1 / uz;
    let best = len;
    const mn = this._mn || (this._mn = [0, 0, 0]), mx = this._mx || (this._mx = [0, 0, 0]);
    for (let i = 0; i < cand.length; i++) {
      const b = cand[i];
      if (b.noCollide) continue;
      const bmn = b.min, bmx = b.max;
      if (maxY < bmn[1] || minY > bmx[1] || maxX < bmn[0] || minX > bmx[0] || maxZ < bmn[2] || minZ > bmx[2]) continue;
      mn[0] = bmn[0] - hw; mn[1] = bmn[1] - h; mn[2] = bmn[2] - hw;
      mx[0] = bmx[0] + hw; mx[1] = bmx[1]; mx[2] = bmx[2] + hw;
      // 起点在内部：忽略（允许脱困）
      if (sx > mn[0] + EPS && sx < mx[0] - EPS && sy > mn[1] + EPS && sy < mx[1] - EPS && sz > mn[2] + EPS && sz < mx[2] - EPS) { res.startSolid = true; continue; }
      const r = rayBoxInv(sx, sy, sz, ix, iy, iz, mn, mx, best);
      if (r !== null && r.t < best) { best = r.t; res.nx = r.nx; res.ny = r.ny; res.nz = r.nz; res.box = b; }
    }
    if (this.triBVH) {
      best = this.triBVH.traceHull(sx, sy, sz, ex, ey, ez, hw, h, best, res);
    }
    if (this.safetyBVH) {
      best = this.safetyBVH.traceHull(sx, sy, sz, ex, ey, ez, hw, h, best, res);
    }
    // 动态交互门叶片精确 OBB-vs-AABB 扫掠碰撞（仅检测未破坏的门扇；起点已重叠时跳过防夹人）
    if (this.doors && this.doors.length) {
      const doors = this.doors;
      for (let di = 0; di < doors.length; di++) {
        const door = doors[di];
        if (door.broken || !door.leaves) continue;
        for (let li = 0; li < door.leaves.length; li++) {
          const lf = door.leaves[li];
          if (maxY < lf.y0 || minY > lf.y1 || maxX < lf.minX || minX > lf.maxX || maxZ < lf.minZ || minZ > lf.maxZ) continue;
          const c = lf.cos, s = lf.sin;
          const ac = Math.abs(c), as = Math.abs(s);
          const halfU = lf.len * 0.5, halfV = lf.thick * 0.5;
          const lcx = lf.pivotX + c * halfU, lcz = lf.pivotZ + s * halfU;
          const rx0 = sx - lcx, rz0 = sz - lcz;
          // 4 个 2D 分离轴 + Y 轴（精确 Minkowski 扫掠）
          const eU = halfU + hw * (ac + as);
          const eV = halfV + hw * (as + ac);
          const eX = halfU * ac + halfV * as + hw;
          const eZ = halfU * as + halfV * ac + hw;
          const su = rx0 * c + rz0 * s, sv = -rx0 * s + rz0 * c;
          const du = ux * c + uz * s, dv = -ux * s + uz * c;
          const insideStart = Math.abs(su) < eU - EPS && Math.abs(sv) < eV - EPS && Math.abs(rx0) < eX - EPS && Math.abs(rz0) < eZ - EPS && sy < lf.y1 - EPS && sy + h > lf.y0 + EPS;
          if (insideStart) { res.startSolid = true; continue; }
          let tEnter = -Infinity, tExit = Infinity, hitNx = 0, hitNy = 0, hitNz = 0;
          const slab = (p0, d0, lo, hi, nx0, ny0, nz0) => {
            if (Math.abs(d0) < 1e-9) return p0 >= lo && p0 <= hi;
            let t1 = (lo - p0) / d0, t2 = (hi - p0) / d0, sg = -1;
            if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sg = 1; }
            if (t1 > tEnter) { tEnter = t1; hitNx = nx0 * sg; hitNy = ny0 * sg; hitNz = nz0 * sg; }
            if (t2 < tExit) tExit = t2;
            return tEnter <= tExit;
          };
          if (!slab(su, du, -eU, eU, c, 0, s)) continue;
          if (!slab(sv, dv, -eV, eV, -s, 0, c)) continue;
          if (!slab(rx0, ux, -eX, eX, 1, 0, 0)) continue;
          if (!slab(rz0, uz, -eZ, eZ, 0, 0, 1)) continue;
          if (!slab(sy, uy, lf.y0 - h, lf.y1, 0, 1, 0)) continue;
          if (tEnter >= 0 && tEnter < best && tExit >= 0) {
            best = tEnter;
            res.nx = hitNx; res.ny = hitNy; res.nz = hitNz;
            res.box = lf.boxProxy;
          }
        }
      }
    }
    if (res.box) {
      const t = Math.max(0, best - EPS);
      res.fraction = t * invLen;
      res.x = sx + ux * t; res.y = sy + uy * t; res.z = sz + uz * t;
    } else { res.x = ex; res.y = ey; res.z = ez; }
    return res;
  }

  hullFits(x, y, z, hw, h) {
    const cand = this._fcand || (this._fcand = []);
    this.query(x - hw, z - hw, x + hw, z + hw, cand);
    for (let i = 0; i < cand.length; i++) {
      const b = cand[i];
      if (b.noCollide) continue;
      if (x + hw > b.min[0] + EPS && x - hw < b.max[0] - EPS && y + h > b.min[1] + EPS && y < b.max[1] - EPS && z + hw > b.min[2] + EPS && z - hw < b.max[2] - EPS) return false;
    }
    if (this.triBVH && !this.triBVH.hullFits(x, y, z, hw, h)) return false;
    if (this.safetyBVH && !this.safetyBVH.hullFits(x, y, z, hw, h)) return false;
    if (this.doors && this.doors.length) {
      const doors = this.doors;
      for (let di = 0; di < doors.length; di++) {
        const door = doors[di];
        if (door.broken || !door.leaves) continue;
        for (let li = 0; li < door.leaves.length; li++) {
          const lf = door.leaves[li];
          if (y + h <= lf.y0 + EPS || y >= lf.y1 - EPS) continue;
          if (x + hw <= lf.minX + EPS || x - hw >= lf.maxX - EPS || z + hw <= lf.minZ + EPS || z - hw >= lf.maxZ - EPS) continue;
          const c = lf.cos, s = lf.sin, ac = Math.abs(c), as = Math.abs(s);
          const halfU = lf.len * 0.5, halfV = lf.thick * 0.5;
          const dx = x - (lf.pivotX + c * halfU), dz = z - (lf.pivotZ + s * halfU);
          const su = Math.abs(dx * c + dz * s), sv = Math.abs(-dx * s + dz * c);
          if (su < halfU + hw * (ac + as) - EPS && sv < halfV + hw * (as + ac) - EPS) return false;
        }
      }
    }
    return true;
  }
}

// 射线-AABB 板块法（预计算倒数版，0 表示轴向分量近零）
const _r = { t: 0, nx: 0, ny: 0, nz: 0 };
function rayBoxInv(ox, oy, oz, ix, iy, iz, mn, mx, maxT) {
  let tmin = -Infinity, tmax = Infinity, axis = -1, sign = 0;
  if (ix === 0) { if (ox <= mn[0] || ox >= mx[0]) return null; }
  else {
    let t1 = (mn[0] - ox) * ix, t2 = (mx[0] - ox) * ix, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 0; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (iy === 0) { if (oy <= mn[1] || oy >= mx[1]) return null; }
  else {
    let t1 = (mn[1] - oy) * iy, t2 = (mx[1] - oy) * iy, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 1; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (iz === 0) { if (oz <= mn[2] || oz >= mx[2]) return null; }
  else {
    let t1 = (mn[2] - oz) * iz, t2 = (mx[2] - oz) * iz, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 2; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (tmax < tmin || tmax < 0 || tmin > maxT || tmin < 0) return null;
  _r.t = tmin; _r.nx = axis === 0 ? sign : 0; _r.ny = axis === 1 ? sign : 0; _r.nz = axis === 2 ? sign : 0;
  return _r;
}
export function rayBox(ox, oy, oz, dx, dy, dz, mn, mx, maxT) {
  return rayBoxInv(
    ox, oy, oz,
    Math.abs(dx) < 1e-9 ? 0 : 1 / dx,
    Math.abs(dy) < 1e-9 ? 0 : 1 / dy,
    Math.abs(dz) < 1e-9 ? 0 : 1 / dz,
    mn, mx, maxT
  );
}

// 计算穿透厚度（射线进入后多远离开该盒子；Triangle BVH 返回材质估算厚度）
export function exitDistance(ox, oy, oz, dx, dy, dz, b) {
  if (!b) return 24;
  if (b.isDoor) return b.thick || 4;
  if (b.isTriMesh || !b.min || !b.max) return b.thick || 24;
  let tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) continue;
    const t1 = (b.min[i] - o[i]) / d[i], t2 = (b.max[i] - o[i]) / d[i];
    tmax = Math.min(tmax, Math.max(t1, t2));
  }
  return tmax;
}

// ======================================================================
//  玩家移动 (Source PMove)
// ======================================================================
function canExpandHeight(p, nh, world, players) {
  const hw = MOVE.halfWidth;
  if (!world.hullFits(p.pos.x, p.pos.y, p.pos.z, hw, nh)) return false;
  if (players) {
    const fullW = hw * 2;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (!q.alive || q === p) continue;
      if (Math.abs(q.pos.x - p.pos.x) >= fullW - 0.1 || Math.abs(q.pos.z - p.pos.z) >= fullW - 0.1) continue;
      if (q.pos.y >= p.pos.y + p.height - 2 && q.pos.y < p.pos.y + nh + 0.5) {
        if (!world.hullFits(q.pos.x, p.pos.y + nh, q.pos.z, hw, q.height)) return false;
      }
    }
  }
  return true;
}

export function playerMove(p, cmd, dt, world, players = null) {
  const hw = MOVE.halfWidth;
  if (p.stepSmooth) p.stepSmooth = Math.abs(p.stepSmooth) < 0.01 ? 0 : p.stepSmooth * Math.exp(-dt * 15);

  // ---- 蹲伏 ----
  const prevH = p.height;
  if (cmd.duck) {
    if (!p.onGround && p.duck < 1) {
      // 空中蹲：瞬间收腿，脚抬高
      const lift = MOVE.airDuckLift * (1 - p.duck);
      if (world.hullFits(p.pos.x, p.pos.y + lift, p.pos.z, hw, MOVE.duckHeight)) {
        p.pos.y += lift; p.duck = 1;
      }
    } else p.duck = Math.min(1, p.duck + dt / MOVE.duckTime);
  } else if (p.duck > 0) {
    if (!p.onGround) {
      const drop = MOVE.airDuckLift * p.duck;
      let blockedByPlayer = false;
      if (players) {
        const fullW = hw * 2;
        for (let i = 0; i < players.length; i++) {
          const q = players[i];
          if (!q.alive || q === p) continue;
          if (Math.abs(q.pos.x - p.pos.x) >= fullW - 0.1 || Math.abs(q.pos.z - p.pos.z) >= fullW - 0.1) continue;
          if (p.pos.y - drop < q.pos.y + q.height && p.pos.y - drop + MOVE.standHeight > q.pos.y) {
            blockedByPlayer = true;
            break;
          }
        }
      }
      if (!blockedByPlayer && world.hullFits(p.pos.x, p.pos.y - drop, p.pos.z, hw, MOVE.standHeight)) {
        const tr = world.traceHull(p.pos.x, p.pos.y, p.pos.z, p.pos.x, p.pos.y - drop, p.pos.z, hw, MOVE.duckHeight);
        p.pos.y = tr.y; p.duck = 0;
      }
    } else {
      const nd = Math.max(0, p.duck - dt / MOVE.duckTime);
      const nh = MOVE.standHeight + (MOVE.duckHeight - MOVE.standHeight) * nd;
      if (canExpandHeight(p, nh, world, players)) p.duck = nd;
    }
  }
  p.height = MOVE.standHeight + (MOVE.duckHeight - MOVE.standHeight) * p.duck;
  p.eye = MOVE.standEye + (MOVE.duckEye - MOVE.standEye) * p.duck;
  if (p.height !== prevH) p.heightChanged = true;

  // ---- 体力 ----
  p.stamina = Math.max(0, (p.stamina || 0) - MOVE.staminaRecover * dt);

  // ---- 期望方向 ----
  const sy = Math.sin(cmd.yaw), cy = Math.cos(cmd.yaw);
  const fx = -sy, fz = -cy, rx = cy, rz = -sy;
  let wx = fx * cmd.forward + rx * cmd.side, wz = fz * cmd.forward + rz * cmd.side;
  const wl = Math.hypot(wx, wz);
  if (wl > 1e-4) { wx /= wl; wz /= wl; }
  let maxSpeed = p.maxSpeed();
  let mul = 1;
  if (cmd.walk) mul = MOVE.walkMul;
  if (p.duck > 0.5) mul = Math.min(mul, MOVE.duckMul);
  let wishSpeed = wl > 1e-4 ? maxSpeed * mul : 0;
  if (p.onGround) wishSpeed *= (1 - p.stamina / 100);
  wishSpeed *= (p.tagMul ?? 1);

  // ---- 梯子攀爬（Source 风格：支持 Nuke 6 梯与 Mirage 2 梯，玩家与机器人通用）----
  if (world.ladders && world.ladders.length) {
    let hitLad = null;
    for (let li = 0; li < world.ladders.length; li++) {
      const lad = world.ladders[li];
      const pad = (lad.halfW || 18) + hw + 10;
      const cx = lad.x + (lad.nx || 0) * 12;
      const cz = lad.z + (lad.nz || 0) * 12;
      if (Math.abs(p.pos.x - cx) <= pad && Math.abs(p.pos.z - cz) <= pad &&
          p.pos.y + p.height > lad.yBot - 2 && p.pos.y < lad.yTop + 8) {
        hitLad = lad;
        break;
      }
    }
    if (hitLad) {
      if (cmd.jump && !p.jumpHeld) {
        p.vel.x = (hitLad.nx || 0) * 190;
        p.vel.z = (hitLad.nz || 0) * 190;
        p.vel.y = 160;
        p.onGround = false;
        p.onLadder = false;
        p.jumpHeld = true;
      } else {
        const wantClimb = Math.abs(cmd.forward) > 0.05 || (cmd.ladderDir && cmd.ladderDir !== 0) || !p.onGround;
        if (wantClimb) {
          p.onLadder = true;
          p.onGround = false;
          const ladSpd = cmd.walk ? 105 : 200;
          let climbDir = 0;
          if (cmd.ladderDir) {
            climbDir = cmd.ladderDir;
          } else if (Math.abs(cmd.forward) > 0.05) {
            climbDir = (cmd.pitch > -0.28 ? 1 : -1) * Math.sign(cmd.forward);
          }
          // 居中吸附到梯面前侧安全净空中心（远离背墙 18u），防止蹭墙卡死
          const standX = hitLad.x + (hitLad.nx || 0) * 18;
          const standZ = hitLad.z + (hitLad.nz || 0) * 18;
          const toX = standX - p.pos.x, toZ = standZ - p.pos.z;
          p.vel.x = Math.max(-160, Math.min(160, toX * 6.0)) + rx * cmd.side * 100;
          p.vel.z = Math.max(-160, Math.min(160, toZ * 6.0)) + rz * cmd.side * 100;
          p.vel.y = climbDir * ladSpd;
          if (climbDir > 0 && p.pos.y >= hitLad.yTop - 8) {
            // 抵达梯顶：抬升至平台高度并向平台方向平滑迈出
            p.vel.y = Math.max(85, (hitLad.yTop + 3 - p.pos.y) / Math.max(dt, 0.01));
            const outX = Math.abs(cmd.forward) > 0.05 ? (fx * cmd.forward + rx * cmd.side) : -(hitLad.nx || 0);
            const outZ = Math.abs(cmd.forward) > 0.05 ? (fz * cmd.forward + rz * cmd.side) : -(hitLad.nz || 0);
            p.vel.x = outX * 160;
            p.vel.z = outZ * 160;
          }
          slideMove(p, dt, world);
          p.groundMat = 'metal';
          p.jumpHeld = cmd.jump;
          return;
        }
      }
    } else {
      p.onLadder = false;
    }
  } else {
    p.onLadder = false;
  }

  // ---- 跳跃 ----
  if (cmd.jump && p.onGround && !p.jumpHeld) {
    p.vel.y = MOVE.jumpImpulse * (1 - p.stamina / 100 * 0.4);
    p.onGround = false;
    p.standingOn = null;
    p.stackDepth = 0;
    p.stamina = Math.min(100, p.stamina + 100 * MOVE.staminaJumpCost * 3);
    p.jumped = true;
  }
  p.jumpHeld = cmd.jump;

  if (p.onGround) {
    // 摩擦
    const sp = Math.hypot(p.vel.x, p.vel.z);
    if (sp > 0.1) {
      const control = sp < MOVE.stopSpeed ? MOVE.stopSpeed : sp;
      const drop = control * MOVE.friction * dt;
      const ns = Math.max(0, sp - drop) / sp;
      p.vel.x *= ns; p.vel.z *= ns;
    } else { p.vel.x = 0; p.vel.z = 0; }
    accelerate(p, wx, wz, wishSpeed, MOVE.accelerate, dt, maxSpeed * mul);
    // CS: 地面速度不超过当前上限
    const s2 = Math.hypot(p.vel.x, p.vel.z), cap = Math.max(wishSpeed, 1);
    if (s2 > cap && wl > 1e-4) { p.vel.x *= cap / s2; p.vel.z *= cap / s2; }
    p.vel.y = 0;
    walkMove(p, dt, world);
  } else {
    // 空中加速 (允许空中扫射)
    const wish = Math.min(wishSpeed, MOVE.airMaxWish);
    const cur = p.vel.x * wx + p.vel.z * wz;
    const add = wish - cur;
    if (add > 0 && wl > 1e-4) {
      const acc = Math.min(MOVE.airAccelerate * wishSpeed * dt, add);
      p.vel.x += acc * wx; p.vel.z += acc * wz;
    }
    p.vel.y -= MOVE.gravity * dt * 0.5;
    slideMove(p, dt, world);
    p.vel.y -= MOVE.gravity * dt * 0.5;
  }
  categorize(p, world);
}

function accelerate(p, wx, wz, wishSpeed, accel, dt, accelBase) {
  const cur = p.vel.x * wx + p.vel.z * wz;
  const add = wishSpeed - cur;
  if (add <= 0) return;
  const acc = Math.min(accel * dt * Math.max(wishSpeed, accelBase * 0.5), add);
  p.vel.x += acc * wx; p.vel.z += acc * wz;
}

const _planes = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
const _aPos = { x: 0, y: 0, z: 0 }, _aVel = { x: 0, y: 0, z: 0 };
const _bPos = { x: 0, y: 0, z: 0 }, _bVel = { x: 0, y: 0, z: 0 };

function slideMoveFrom(pos, vel, dt, h, world) {
  const hw = MOVE.halfWidth;
  let time = dt, np = 0, hitHoriz = false;
  for (let bump = 0; bump < 4; bump++) {
    const ex = pos.x + vel.x * time, ey = pos.y + vel.y * time, ez = pos.z + vel.z * time;
    const tr = world.traceHull(pos.x, pos.y, pos.z, ex, ey, ez, hw, h);
    pos.x = tr.x; pos.y = tr.y; pos.z = tr.z;
    if (tr.fraction >= 1) break;
    if (Math.abs(tr.ny) <= 0.7) hitHoriz = true;
    time -= time * tr.fraction;
    const pl = _planes[np++];
    pl[0] = tr.nx; pl[1] = tr.ny; pl[2] = tr.nz;
    for (let i = 0; i < np; i++) {
      const n = _planes[i];
      const d = vel.x * n[0] + vel.y * n[1] + vel.z * n[2];
      if (d < 0) { vel.x -= n[0] * d; vel.y -= n[1] * d; vel.z -= n[2] * d; }
    }
    if (Math.abs(vel.x) + Math.abs(vel.y) + Math.abs(vel.z) < 0.01) break;
  }
  return hitHoriz;
}

function slideMove(p, dt, world) {
  slideMoveFrom(p.pos, p.vel, dt, p.height, world);
}

function walkMove(p, dt, world) {
  const hw = MOVE.halfWidth, h = p.height;
  const sx = p.pos.x, sy = p.pos.y, sz = p.pos.z;
  const vx = p.vel.x, vz = p.vel.z;
  if (Math.abs(vx) + Math.abs(vz) < 0.001) return;

  // 方案 1：直接平移（平地无阻挡时跳过方案 2 的 3 次额外台阶扫掠检测，节省 ~65% 物理开销）
  _aPos.x = sx; _aPos.y = sy; _aPos.z = sz;
  _aVel.x = vx; _aVel.y = 0; _aVel.z = vz;
  const hitWall = slideMoveFrom(_aPos, _aVel, dt, h, world);

  let useB = false, downX = 0, downY = 0, downZ = 0;
  if (hitWall) {
    // 方案 2：仅在撞到水平障碍/台阶侧面时尝试上台阶
    const up = world.traceHull(sx, sy, sz, sx, sy + MOVE.stepSize, sz, hw, h);
    _bPos.x = up.x; _bPos.y = up.y; _bPos.z = up.z;
    _bVel.x = vx; _bVel.y = 0; _bVel.z = vz;
    slideMoveFrom(_bPos, _bVel, dt, h, world);
    const down = world.traceHull(_bPos.x, _bPos.y, _bPos.z, _bPos.x, _bPos.y - MOVE.stepSize - 1, _bPos.z, hw, h);
    if (down.fraction < 1 && down.ny > 0.7) {
      const da = (_aPos.x - sx) ** 2 + (_aPos.z - sz) ** 2;
      const db = (down.x - sx) ** 2 + (down.z - sz) ** 2;
      if (db > da + 0.01) { useB = true; downX = down.x; downY = down.y; downZ = down.z; }
    }
  }
  if (useB) {
    p.pos.x = downX; p.pos.y = downY; p.pos.z = downZ; p.vel.x = _bVel.x; p.vel.z = _bVel.z;
    p.stepSmooth = Math.max(-28, Math.min(28, (p.stepSmooth || 0) + (sy - downY)));
  } else {
    p.pos.x = _aPos.x; p.pos.y = _aPos.y; p.pos.z = _aPos.z; p.vel.x = _aVel.x; p.vel.z = _aVel.z;
  }
  // 贴地（下坡/下台阶）
  const snap = world.traceHull(p.pos.x, p.pos.y, p.pos.z, p.pos.x, p.pos.y - MOVE.stepSize, p.pos.z, hw, h);
  if (snap.fraction < 1 && snap.ny > 0.7 && snap.fraction > 0) {
    p.stepSmooth = Math.max(-28, Math.min(28, (p.stepSmooth || 0) + (p.pos.y - snap.y)));
    p.pos.y = snap.y;
  }
}

function categorize(p, world) {
  const hw = MOVE.halfWidth;
  if (p.vel.y > 140) { p.onGround = false; return; }
  const tr = world.traceHull(p.pos.x, p.pos.y, p.pos.z, p.pos.x, p.pos.y - 2, p.pos.z, hw, p.height);
  const was = p.onGround;
  if (tr.fraction < 1 && tr.ny > 0.7) {
    p.onGround = true;
    p.groundMat = tr.box?.mat || 'sand';
    p.pos.y = tr.y;
    if (!was) {
      p.landSpeed = -p.vel.y;
      p.stamina = Math.min(100, p.stamina + 100 * MOVE.staminaLandCost * 2);
      p.landed = true;
    }
    if (p.vel.y < 0) p.vel.y = 0;
  } else p.onGround = false;
}

const _alive = [];
const _riders = new Set();
const _CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function findAliveById(id) {
  for (let i = 0; i < _alive.length; i++) {
    if (_alive[i].id === id) return _alive[i];
  }
  return null;
}

function ejectTripleBoost(a, b, world, dt, hw) {
  const fullW = hw * 2;
  a.standingOn = null;
  a.stackDepth = 0;
  a.onGround = false;
  a._tripleBlockedBy = b;
  const bTop = b.pos.y + b.height;
  if (a.pos.y < bTop) {
    const tu = world.traceHull(a.pos.x, a.pos.y, a.pos.z, a.pos.x, bTop, a.pos.z, hw, a.height);
    a.pos.y = tu.y;
  }
  let dx = a.pos.x - b.pos.x;
  let dz = a.pos.z - b.pos.z;
  const dl = Math.hypot(dx, dz);
  if (dl < 0.01) {
    dx = (a.id & 1) ? 1 : -1;
    dz = 0;
  } else {
    dx /= dl;
    dz /= dl;
  }
  const sortedCard = _CARDINALS.slice().sort((c1, c2) => (c2[0] * dx + c2[1] * dz) - (c1[0] * dx + c1[1] * dz));
  const cands = [[dx, dz], ...sortedCard];
  let bestTr = null;
  let bestU = cands[0];
  for (let i = 0; i < cands.length; i++) {
    const [ux, uz] = cands[i];
    const remX = fullW - Math.abs(a.pos.x - b.pos.x) + 0.5;
    const remZ = fullW - Math.abs(a.pos.z - b.pos.z) + 0.5;
    const rem = Math.min(
      Math.abs(ux) > 0.1 ? remX / Math.abs(ux) : 1e6,
      Math.abs(uz) > 0.1 ? remZ / Math.abs(uz) : 1e6,
    );
    const step = Math.min(rem, Math.max(200 * dt, 3.0));
    const tr = world.traceHull(a.pos.x, a.pos.y, a.pos.z, a.pos.x + ux * step, a.pos.y, a.pos.z + uz * step, hw, a.height);
    if (!bestTr || tr.fraction > bestTr.fraction) {
      bestTr = tr;
      bestU = [ux, uz];
    }
    if (tr.fraction > 0.25) break;
  }
  if (bestTr) {
    a.pos.x = bestTr.x;
    a.pos.z = bestTr.z;
  }
  const [ux, uz] = bestU;
  const proj = a.vel.x * ux + a.vel.z * uz;
  if (proj < 230) {
    a.vel.x += (230 - proj) * ux;
    a.vel.z += (230 - proj) * uz;
  }
  if (Math.abs(a.pos.x - b.pos.x) < fullW - 0.05 && Math.abs(a.pos.z - b.pos.z) < fullW - 0.05 && a.vel.y < -20) {
    a.vel.y = -20;
  }
}

// CS2 实体碰撞盒 (32×32×72/54 HU)：支持双人架人、蹲起顶升、移动携带，并禁止三层叠罗汉
export function resolvePlayerCollisions(players, world, dt = 1 / 60, onlyPlayer = null) {
  const hw = MOVE.halfWidth;
  const fullW = hw * 2;
  const ovEps = 0.05;

  _alive.length = 0;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p.alive) _alive.push(p);
  }
  if (_alive.length < 2) {
    if (_alive.length === 1) {
      _alive[0].standingOn = null;
      _alive[0].stackDepth = 0;
      _alive[0]._tripleBlockedBy = null;
    }
    return;
  }
  _alive.sort((a, b) => (a.pos.y - b.pos.y) || (a.id - b.id));

  // 1. 携带：底下队友移动或站起时，上面的人随同平移与抬升
  for (let i = 0; i < _alive.length; i++) {
    const a = _alive[i];
    if (a._wasStandingOn == null || a.jumped || a.vel.y > 0) continue;
    if (onlyPlayer && a !== onlyPlayer) continue;
    const b = findAliveById(a._wasStandingOn);
    if (!b || b === a) continue;
    if (Math.abs(a._prevX - b._prevX) < fullW && Math.abs(a._prevZ - b._prevZ) < fullW) {
      const bdx = b.pos.x - b._prevX;
      const bdz = b.pos.z - b._prevZ;
      if (bdx || bdz) tryShift(a, bdx, bdz, world);
      const bPrevTop = b._prevY + b._prevH;
      const bTop = b.pos.y + b.height;
      if (a.pos.y <= bPrevTop + 4 && Math.abs(a.pos.y - bTop) <= Math.max(22, Math.abs(bTop - bPrevTop) + 2)) {
        const tr = world.traceHull(a.pos.x, a.pos.y, a.pos.z, a.pos.x, bTop, a.pos.z, hw, a.height);
        a.pos.y = tr.y;
      }
    }
  }

  _alive.sort((a, b) => (a.pos.y - b.pos.y) || (a.id - b.id));
  for (let i = 0; i < _alive.length; i++) {
    _alive[i]._tripleBlockedBy = null;
    _alive[i].standingOn = null;
    _alive[i].stackDepth = 0;
  }

  // 2. 垂直踩头判定（允许 2 层双架，3 层强制滑落）
  for (let i = 0; i < _alive.length; i++) {
    const a = _alive[i];
    const isRemoteInPred = !!(onlyPlayer && a !== onlyPlayer);
    if (!isRemoteInPred && (a.jumped || a.vel.y > 40)) continue;
    let bestB = null;
    let bestTop = -Infinity;
    for (let j = 0; j < _alive.length; j++) {
      const b = _alive[j];
      if (b === a) continue;
      if (Math.abs(a.pos.x - b.pos.x) >= fullW - ovEps || Math.abs(a.pos.z - b.pos.z) >= fullW - ovEps) continue;
      const bTop = b.pos.y + b.height;
      const bPrevTop = b._prevY + b._prevH;
      const wasHoriz = Math.abs(a._prevX - b._prevX) < fullW - ovEps && Math.abs(a._prevZ - b._prevZ) < fullW - ovEps;
      const wasAbove = (a._wasStandingOn === b.id) || (a._prevY >= bPrevTop - 2) || (wasHoriz && a._prevY >= bPrevTop - 8) || (isRemoteInPred && a.pos.y >= bTop - 4);
      const nearTop = a.pos.y <= bTop + 2.5 && a.pos.y >= bTop - Math.max(12, Math.abs(a.vel.y * dt) + 8);
      if (wasAbove && nearTop && bTop > bestTop) {
        bestB = b;
        bestTop = bTop;
      }
    }
    if (!bestB) continue;
    if (isRemoteInPred) {
      a.standingOn = bestB.id;
      a.stackDepth = bestB.stackDepth + 1;
      continue;
    }
    if (bestB.stackDepth === 0) {
      if (a.pos.y >= bestTop - 0.1 || world.hullFits(a.pos.x, bestTop, a.pos.z, hw, a.height)) {
        a.pos.y = bestTop;
        if (!a._wasOnGround && a._wasStandingOn !== bestB.id && a.vel.y < -180) {
          a.landed = true;
          a.landSpeed = -a.vel.y;
          a.stamina = Math.min(100, a.stamina + 100 * MOVE.staminaLandCost * 2);
        }
        a.onGround = true;
        if (a.vel.y < 0) a.vel.y = 0;
        a.groundMat = 'sand';
        a.standingOn = bestB.id;
        a.stackDepth = 1;
      }
    } else {
      ejectTripleBoost(a, bestB, world, dt, hw);
    }
  }

  // 3. 链深度 / 成环 / 底部插队保护
  for (let i = 0; i < _alive.length; i++) {
    const a = _alive[i];
    if (a.standingOn == null) continue;
    let cur = a;
    let depth = 0;
    let cycle = false;
    while (cur && cur.standingOn != null && depth < 4) {
      const parent = findAliveById(cur.standingOn);
      if (!parent || parent === a) {
        if (parent === a) cycle = true;
        break;
      }
      depth++;
      cur = parent;
    }
    if (depth >= 2 || cycle) {
      if (!onlyPlayer || a === onlyPlayer) {
        const b = findAliveById(a.standingOn);
        if (b) ejectTripleBoost(a, b, world, dt, hw);
        else { a.standingOn = null; a.stackDepth = 0; a.onGround = false; }
      } else {
        a.stackDepth = Math.min(depth, 2);
      }
    } else {
      a.stackDepth = depth;
    }
  }

  // 4. 水平实体碰撞推挤（2 次迭代）+ 顶头碰撞
  _riders.clear();
  for (let i = 0; i < _alive.length; i++) {
    if (_alive[i].standingOn != null) _riders.add(_alive[i].standingOn);
  }
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < _alive.length; i++) {
      const a = _alive[i];
      for (let j = i + 1; j < _alive.length; j++) {
        const b = _alive[j];
        if (a.standingOn === b.id || b.standingOn === a.id || a._tripleBlockedBy === b || b._tripleBlockedBy === a) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const ox = fullW - Math.abs(dx);
        const oz = fullW - Math.abs(dz);
        if (ox <= 0 || oz <= 0) continue;

        if (a.vel.y > 0 && a._prevY + a._prevH <= b._prevY + 8 && a.pos.y + a.height > b.pos.y && ox > 0.5 && oz > 0.5 && (!onlyPlayer || a === onlyPlayer)) {
          const targetY = b.pos.y - a.height - EPS;
          const tr = world.traceHull(a.pos.x, a.pos.y, a.pos.z, a.pos.x, targetY, a.pos.z, hw, a.height);
          a.pos.y = tr.y;
          a.vel.y = 0;
          continue;
        }
        if (b.vel.y > 0 && b._prevY + b._prevH <= a._prevY + 8 && b.pos.y + b.height > a.pos.y && ox > 0.5 && oz > 0.5 && (!onlyPlayer || b === onlyPlayer)) {
          const targetY = a.pos.y - b.height - EPS;
          const tr = world.traceHull(b.pos.x, b.pos.y, b.pos.z, b.pos.x, targetY, b.pos.z, hw, b.height);
          b.pos.y = tr.y;
          b.vel.y = 0;
          continue;
        }

        if (a.pos.y + a.height <= b.pos.y + 0.5 || b.pos.y + b.height <= a.pos.y + 0.5) continue;

        let wA, wB;
        if (onlyPlayer) {
          wA = a === onlyPlayer ? 1 : 0;
          wB = b === onlyPlayer ? 1 : 0;
        } else {
          const aSpd = Math.hypot(a.vel.x, a.vel.z);
          const bSpd = Math.hypot(b.vel.x, b.vel.z);
          if (aSpd > 10 && bSpd <= 5 && !_riders.has(a.id)) { wA = 1; wB = 0; }
          else if (bSpd > 10 && aSpd <= 5 && !_riders.has(b.id)) { wA = 0; wB = 1; }
          else if (_riders.has(b.id) && !_riders.has(a.id)) { wA = 0.85; wB = 0.15; }
          else if (_riders.has(a.id) && !_riders.has(b.id)) { wA = 0.15; wB = 0.85; }
          else { wA = 0.5; wB = 0.5; }
        }

        if (ox < oz) {
          const sgn = dx !== 0 ? Math.sign(dx) : (a.id < b.id ? 1 : -1);
          if (wA > 0) tryShift(a, -sgn * ox * wA, 0, world);
          if (wB > 0) tryShift(b, sgn * ox * wB, 0, world);
          if (wA > 0 && a.vel.x * sgn > 0) a.vel.x = 0;
          if (wB > 0 && b.vel.x * sgn < 0) b.vel.x = 0;
        } else {
          const sgn = dz !== 0 ? Math.sign(dz) : (a.id < b.id ? 1 : -1);
          if (wA > 0) tryShift(a, 0, -sgn * oz * wA, world);
          if (wB > 0) tryShift(b, 0, sgn * oz * wB, world);
          if (wA > 0 && a.vel.z * sgn > 0) a.vel.z = 0;
          if (wB > 0 && b.vel.z * sgn < 0) b.vel.z = 0;
        }
      }
    }
  }
}

const _rescueCand = [];
const _RADIAL_DIRS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
];
const _RADIAL_RADII = [4, 10, 20, 36];

export function rescuePlayerFromSolid(p, world, map) {
  if (!p || !world) return false;
  const hw = MOVE.halfWidth;
  const h = p.height || MOVE.standHeight;
  if (p.pos.y >= -70 && world.hullFits(p.pos.x, p.pos.y, p.pos.z, hw, h)) return false;

  const x = p.pos.x, z = p.pos.z;
  const groundY = map?.groundAt ? map.groundAt(x, z, p.pos.y) : 0;
  const maxLift = p.pos.y < -70 ? 256 : p.pos.y + 96;
  const cands = [groundY + EPS];
  if (p.pos.y < -70) cands.push(EPS);

  world.query(x - hw, z - hw, x + hw, z + hw, _rescueCand);
  for (let i = 0; i < _rescueCand.length; i++) {
    const b = _rescueCand[i];
    if (b.noCollide) continue;
    const top = b.max[1];
    if (top >= p.pos.y - 2 && top <= maxLift) cands.push(top + EPS);
  }
  cands.sort((a, b) => a - b);

  let prev = -Infinity;
  for (let i = 0; i < cands.length; i++) {
    const y = cands[i];
    if (y - prev < 0.05) continue;
    prev = y;
    if (y < -70) continue;
    if (world.hullFits(x, y, z, hw, h)) {
      p.pos.y = y;
      if (p.vel.y < 0) p.vel.y = 0;
      p.onGround = true;
      return true;
    }
  }

  for (let ri = 0; ri < _RADIAL_RADII.length; ri++) {
    const rad = _RADIAL_RADII[ri];
    for (let di = 0; di < _RADIAL_DIRS.length; di++) {
      const nx = x + _RADIAL_DIRS[di][0] * rad;
      const nz = z + _RADIAL_DIRS[di][1] * rad;
      const ng = map?.groundAt ? map.groundAt(nx, nz, p.pos.y) + EPS : EPS;
      const ys = [p.pos.y, p.pos.y + 18, ng];
      for (let yi = 0; yi < ys.length; yi++) {
        const ny = ys[yi];
        if (ny < -70) continue;
        if (world.hullFits(nx, ny, nz, hw, h)) {
          p.pos.set(nx, ny, nz);
          if (p.vel.y < 0) p.vel.y = 0;
          return true;
        }
      }
    }
  }

  const sp = map?.spawns?.[p.team]?.[0] || map?.spawns?.CT?.[0];
  if (sp) {
    const sy = (map.groundAt ? map.groundAt(sp.x, sp.z, sp.y) : sp.y) + 0.1;
    p.pos.set(sp.x, sy, sp.z);
    p.vel.set(0, 0, 0);
    p.onGround = true;
    return true;
  }
  return false;
}

export function separatePlayers(players, world) {
  resolvePlayerCollisions(players, world, 1 / 60);
}
function tryShift(p, dx, dz, world) {
  const tr = world.traceHull(p.pos.x, p.pos.y, p.pos.z, p.pos.x + dx, p.pos.y, p.pos.z + dz, MOVE.halfWidth, p.height);
  p.pos.x = tr.x; p.pos.z = tr.z;
}
