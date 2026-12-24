// ======================================================================
//  物理：AABB 世界 + Source 引擎风格的玩家移动 (PM_Friction / Accelerate /
//  AirAccelerate / StepSlideMove / 蹲跳 / 体力惩罚)
// ======================================================================
import { MOVE } from './config.js';

const EPS = 0.03125;

const GRID_N = 24;

export class World {
  constructor() {
    this.boxes = [];
    this.cell = 256;
    this._cells = new Array(GRID_N * GRID_N);
    this._overflow = new Map();
    this.grid = { get size() { return 0; } };
    this.stamp = 0;
  }
  clear() {
    this.boxes.length = 0;
    this._cells.fill(undefined);
    this._overflow.clear();
    this.stamp = 0;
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
    if (!hit) return null;
    if (out) { out.t = best; out.box = hit; out.nx = nx; out.ny = ny; out.nz = nz; return out; }
    return { t: best, box: hit, nx, ny, nz };
  }

  // 纯遮挡测试：命中任意盒子立即早退，零对象分配（供视线、AI 感知、头顶标识等高频判定）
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
      return false;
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
    return false;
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

// 计算穿透厚度（射线进入后多远离开该盒子）
export function exitDistance(ox, oy, oz, dx, dy, dz, b) {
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
  p.stamina = Math.max(0, p.stamina - MOVE.staminaRecover * dt);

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
  wishSpeed *= p.tagMul;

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
  const groundY = map?.groundAt ? map.groundAt(x, z) : 0;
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
      const ng = map?.groundAt ? map.groundAt(nx, nz) + EPS : EPS;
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
    const sy = (map.groundAt ? map.groundAt(sp.x, sp.z) : sp.y) + 0.1;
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
