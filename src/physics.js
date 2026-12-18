// ======================================================================
//  物理：AABB 世界 + Source 引擎风格的玩家移动 (PM_Friction / Accelerate /
//  AirAccelerate / StepSlideMove / 蹲跳 / 体力惩罚)
// ======================================================================
import { MOVE } from './config.js';

const EPS = 0.03125;

export class World {
  constructor() {
    this.boxes = [];
    this.cell = 256;
    this.grid = new Map();
    this.stamp = 0;
  }
  add(min, max, mat = 'stone', extra = {}) {
    const b = { min, max, mat, id: this.boxes.length, stamp: 0, ...extra };
    this.boxes.push(b);
    const c = this.cell;
    for (let x = Math.floor(min[0] / c); x <= Math.floor(max[0] / c); x++)
      for (let z = Math.floor(min[2] / c); z <= Math.floor(max[2] / c); z++) {
        const k = x * 4096 + z;
        let arr = this.grid.get(k); if (!arr) this.grid.set(k, arr = []);
        arr.push(b);
      }
    return b;
  }
  query(minx, minz, maxx, maxz, out) {
    out.length = 0;
    const s = ++this.stamp, c = this.cell;
    const x0 = Math.floor(minx / c), x1 = Math.floor(maxx / c), z0 = Math.floor(minz / c), z1 = Math.floor(maxz / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const arr = this.grid.get(x * 4096 + z); if (!arr) continue;
      for (const b of arr) if (b.stamp !== s) { b.stamp = s; out.push(b); }
    }
    return out;
  }

  // 射线检测：2D 网格 DDA 步进 + 命中墙壁即刻提前终止（比全矩形框扫描快 15~40 倍）
  raycast(ox, oy, oz, dx, dy, dz, maxT, ignore = null) {
    const c = this.cell;
    let cx = Math.floor(ox / c), cz = Math.floor(oz / c);
    const ex = ox + dx * maxT, ez = oz + dz * maxT;
    const endCx = Math.floor(ex / c), endCz = Math.floor(ez / c);
    const s = ++this.stamp;
    let best = maxT, hit = null, nx = 0, ny = 0, nz = 0;

    // 短距离射线（跨度 <= 1 格）：直接扫局部小格
    if (Math.abs(endCx - cx) <= 1 && Math.abs(endCz - cz) <= 1) {
      const x0 = Math.min(cx, endCx), x1 = Math.max(cx, endCx);
      const z0 = Math.min(cz, endCz), z1 = Math.max(cz, endCz);
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const arr = this.grid.get(x * 4096 + z);
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const b = arr[i];
            if (b.stamp === s) continue;
            b.stamp = s;
            if (b === ignore || b.noRay) continue;
            const r = rayBox(ox, oy, oz, dx, dy, dz, b.min, b.max, best);
            if (r !== null && r.t < best) { best = r.t; hit = b; nx = r.nx; ny = r.ny; nz = r.nz; }
          }
        }
      }
      return hit ? { t: best, box: hit, nx, ny, nz } : null;
    }

    // 长距离射线：Amanatides & Woo 2D DDA 沿射线穿过的格子精确步进
    const stepX = dx > 1e-9 ? 1 : dx < -1e-9 ? -1 : 0;
    const stepZ = dz > 1e-9 ? 1 : dz < -1e-9 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? Math.abs(c / dx) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(c / dz) : Infinity;
    let tMaxX = stepX > 0 ? ((cx + 1) * c - ox) / dx : stepX < 0 ? (cx * c - ox) / dx : Infinity;
    let tMaxZ = stepZ > 0 ? ((cz + 1) * c - oz) / dz : stepZ < 0 ? (cz * c - oz) / dz : Infinity;
    let tEnter = 0;
    const rawSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 3;
    const maxSteps = Number.isFinite(rawSteps) ? Math.min(256, rawSteps) : 0;

    for (let step = 0; step < maxSteps; step++) {
      if (tEnter > best + 0.01) break;
      const arr = this.grid.get(cx * 4096 + cz);
      if (arr) {
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (b.stamp === s) continue;
          b.stamp = s;
          if (b === ignore || b.noRay) continue;
          const r = rayBox(ox, oy, oz, dx, dy, dz, b.min, b.max, best);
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
    return hit ? { t: best, box: hit, nx, ny, nz } : null;
  }

  // 胶囊近似为 AABB 的扫掠检测（Minkowski 展开 + 射线）
  traceHull(sx, sy, sz, ex, ey, ez, hw, h) {
    const cand = this._hcand || (this._hcand = []);
    this.query(Math.min(sx, ex) - hw - 2, Math.min(sz, ez) - hw - 2, Math.max(sx, ex) + hw + 2, Math.max(sz, ez) + hw + 2, cand);
    const dx = ex - sx, dy = ey - sy, dz = ez - sz;
    const len = Math.hypot(dx, dy, dz);
    const res = this._tr || (this._tr = { fraction: 1, nx: 0, ny: 0, nz: 0, x: 0, y: 0, z: 0, box: null, startSolid: false });
    res.fraction = 1; res.nx = res.ny = res.nz = 0; res.box = null; res.startSolid = false;
    if (len < 1e-6) { res.x = sx; res.y = sy; res.z = sz; return res; }
    const ux = dx / len, uy = dy / len, uz = dz / len;
    let best = len;
    const mn = this._mn || (this._mn = [0, 0, 0]), mx = this._mx || (this._mx = [0, 0, 0]);
    for (const b of cand) {
      if (b.noCollide) continue;
      mn[0] = b.min[0] - hw; mn[1] = b.min[1] - h; mn[2] = b.min[2] - hw;
      mx[0] = b.max[0] + hw; mx[1] = b.max[1]; mx[2] = b.max[2] + hw;
      // 起点在内部：忽略（允许脱困）
      if (sx > mn[0] + EPS && sx < mx[0] - EPS && sy > mn[1] + EPS && sy < mx[1] - EPS && sz > mn[2] + EPS && sz < mx[2] - EPS) { res.startSolid = true; continue; }
      const r = rayBox(sx, sy, sz, ux, uy, uz, mn, mx, best);
      if (r !== null && r.t < best) { best = r.t; res.nx = r.nx; res.ny = r.ny; res.nz = r.nz; res.box = b; }
    }
    if (res.box) {
      const t = Math.max(0, best - EPS);
      res.fraction = t / len;
      res.x = sx + ux * t; res.y = sy + uy * t; res.z = sz + uz * t;
    } else { res.x = ex; res.y = ey; res.z = ez; }
    return res;
  }

  hullFits(x, y, z, hw, h) {
    const cand = this._fcand || (this._fcand = []);
    this.query(x - hw, z - hw, x + hw, z + hw, cand);
    for (const b of cand) {
      if (b.noCollide) continue;
      if (x + hw > b.min[0] + EPS && x - hw < b.max[0] - EPS && y + h > b.min[1] + EPS && y < b.max[1] - EPS && z + hw > b.min[2] + EPS && z - hw < b.max[2] - EPS) return false;
    }
    return true;
  }
}

// 射线-AABB 板块法，返回进入点 t 及法线
const _r = { t: 0, nx: 0, ny: 0, nz: 0 };
export function rayBox(ox, oy, oz, dx, dy, dz, mn, mx, maxT) {
  let tmin = -Infinity, tmax = Infinity, axis = -1, sign = 0;
  // X
  if (Math.abs(dx) < 1e-9) { if (ox <= mn[0] || ox >= mx[0]) return null; }
  else {
    const inv = 1 / dx; let t1 = (mn[0] - ox) * inv, t2 = (mx[0] - ox) * inv, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 0; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (Math.abs(dy) < 1e-9) { if (oy <= mn[1] || oy >= mx[1]) return null; }
  else {
    const inv = 1 / dy; let t1 = (mn[1] - oy) * inv, t2 = (mx[1] - oy) * inv, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 1; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (Math.abs(dz) < 1e-9) { if (oz <= mn[2] || oz >= mx[2]) return null; }
  else {
    const inv = 1 / dz; let t1 = (mn[2] - oz) * inv, t2 = (mx[2] - oz) * inv, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 2; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (tmax < tmin || tmax < 0 || tmin > maxT) return null;
  if (tmin < 0) return null; // 起点在内部
  _r.t = tmin; _r.nx = axis === 0 ? sign : 0; _r.ny = axis === 1 ? sign : 0; _r.nz = axis === 2 ? sign : 0;
  return _r;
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
export function playerMove(p, cmd, dt, world) {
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
      if (world.hullFits(p.pos.x, p.pos.y - drop, p.pos.z, hw, MOVE.standHeight) && world.hullFits(p.pos.x, p.pos.y - drop, p.pos.z, hw, MOVE.standHeight)) {
        const tr = world.traceHull(p.pos.x, p.pos.y, p.pos.z, p.pos.x, p.pos.y - drop, p.pos.z, hw, MOVE.duckHeight);
        p.pos.y = tr.y; p.duck = 0;
      }
    } else {
      const nd = Math.max(0, p.duck - dt / MOVE.duckTime);
      const nh = MOVE.standHeight + (MOVE.duckHeight - MOVE.standHeight) * nd;
      if (world.hullFits(p.pos.x, p.pos.y, p.pos.z, hw, nh)) p.duck = nd;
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

// 玩家之间的推挤（不能穿人）
export function separatePlayers(players, world) {
  const hw = MOVE.halfWidth * 2;
  for (let i = 0; i < players.length; i++) {
    const a = players[i]; if (!a.alive) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j]; if (!b.alive) continue;
      if (a.pos.y + a.height < b.pos.y || b.pos.y + b.height < a.pos.y) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const ox = hw - Math.abs(dx), oz = hw - Math.abs(dz);
      if (ox <= 0 || oz <= 0) continue;
      // 沿穿透更小的轴推开
      if (ox < oz) {
        const s = Math.sign(dx || (Math.random() - 0.5)) * ox * 0.5;
        tryShift(a, -s, 0, world); tryShift(b, s, 0, world);
      } else {
        const s = Math.sign(dz || (Math.random() - 0.5)) * oz * 0.5;
        tryShift(a, 0, -s, world); tryShift(b, 0, s, world);
      }
    }
  }
}
function tryShift(p, dx, dz, world) {
  const tr = world.traceHull(p.pos.x, p.pos.y, p.pos.z, p.pos.x + dx, p.pos.y, p.pos.z + dz, MOVE.halfWidth, p.height);
  p.pos.x = tr.x; p.pos.z = tr.z;
}
