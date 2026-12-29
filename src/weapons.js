// ======================================================================
//  武器逻辑：射击 / 扩散 / 后坐力 / 穿透 / 换弹 / 开镜 / 刀 / 投掷
// ======================================================================
import * as THREE from 'three';
import { WEAPONS, HIT_MULT } from './config.js';
import { exitDistance } from './physics.js';
import { rayPlayer } from './characters.js';

const DEG = Math.PI / 180;
const _v = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
const _dirF = new THREE.Vector3(), _bOrig = new THREE.Vector3(), _bHp = new THREE.Vector3(), _bExit = new THREE.Vector3();

export function patternAt(w, idx) {
  const pat = w.recoil; if (!pat) return [0, 0];
  const i0 = Math.floor(idx), f = idx - i0;
  const a = pat[Math.min(i0, pat.length - 1)], b = pat[Math.min(i0 + 1, pat.length - 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

export function inaccuracy(p, w) {
  if (!w || !w.spread) return 0;
  const s = w.spread;
  let base = p.duck > 0.5 ? s.crouch : s.base;
  if (w.scoped && p.zoom === 0) base = w.unscopedSpread;
  const spd = p.speed2D(), max = w.speed;
  const mf = Math.max(0, Math.min(1, (spd - max * 0.34) / (max * 0.66)));
  let inac = base + s.move * mf * mf * (3 - 2 * mf) + p.fireInacc;
  if (!p.onGround) {
    // SSG08 跳狙：最高点附近精准
    const apex = Math.min(1, Math.abs(p.vel.y) / 90);
    inac += w.id === 'ssg08' ? s.jump + 0.1 * apex : s.jump;
  }
  return inac;
}

export function drawTime(id) {
  const w = WEAPONS[id]; if (!w) return 0.3;
  if (w.slot === 'primary') return w.scoped ? 1.0 : 0.85;
  if (w.slot === 'secondary') return 0.55;
  if (w.slot === 'knife') return 0.4;
  return 0.45;
}

export function switchSlot(game, p, slot) {
  if (!p.has(slot)) return false;
  if (p.slot === slot) {
    if (slot === 'grenade' && p.inv.grenades.length > 1 && !p.pinPulled) {
      // 循环切换投掷物
      const g = p.inv.grenades; const cur = g[0];
      const order = ['hegrenade', 'flashbang', 'smokegrenade', 'molotov', 'incgrenade'];
      let idx = order.indexOf(cur);
      for (let k = 1; k <= order.length; k++) {
        const nid = order[(idx + k) % order.length];
        const j = g.indexOf(nid); if (j > 0) { g.splice(j, 1); g.unshift(nid); break; }
      }
      p.lastGrenadeId = g[0] || null;
      p.drawUntil = game.time + drawTime(g[0]);
      game.onSwitch(p);
      return true;
    }
    return false;
  }
  p.lastSlot = p.slot; p.slot = slot;
  if (slot === 'grenade') p.lastGrenadeId = p.inv.grenades[0] || null;
  p.reloadUntil = 0; p.zoom = 0; p.rezoom = 0; p.pinPulled = false; p.plantT = 0;
  p.drawUntil = game.time + drawTime(p.activeId());
  game.onSwitch(p);
  return true;
}

const NADE_MATCH = {
  he: ['hegrenade'],
  hegrenade: ['hegrenade'],
  flash: ['flashbang'],
  flashbang: ['flashbang'],
  smoke: ['smokegrenade'],
  smokegrenade: ['smokegrenade'],
  fire: ['molotov', 'incgrenade'],
  molotov: ['molotov', 'incgrenade'],
  incgrenade: ['incgrenade', 'molotov'],
};

// 独立投掷物按键直切（高爆手雷 / 闪光弹 / 烟雾弹 / 燃烧瓶·燃烧弹）
export function switchGrenade(game, p, kind) {
  if (!p || !p.alive || p.pinPulled) return false;
  const g = p.inv?.grenades;
  if (!g || !g.length) return false;
  const cands = NADE_MATCH[kind] || [kind];
  let idx = -1;
  for (const id of cands) { idx = g.indexOf(id); if (idx >= 0) break; }
  if (idx < 0) return false;
  const targetId = g[idx];
  if (p.slot === 'grenade' && g[0] === targetId) return false;
  if (idx > 0) { g.splice(idx, 1); g.unshift(targetId); }
  if (p.slot !== 'grenade') p.lastSlot = p.slot;
  p.slot = 'grenade';
  p.lastGrenadeId = targetId;
  p.reloadUntil = 0; p.zoom = 0; p.rezoom = 0; p.pinPulled = false; p.plantT = 0;
  p.drawUntil = game.time + drawTime(targetId);
  game.onSwitch(p);
  return true;
}

export function startReload(game, p) {
  const w = p.activeWeapon(), it = p.activeItem();
  if (!w || !it || !w.mag) return;
  if (it.mag >= w.mag || it.reserve <= 0 || p.reloadUntil > game.time) return;
  p.reloadUntil = game.time + w.reload;
  p.reloadItem = it;
  p.zoom = 0; p.rezoom = 0;
  game.onReload(p, w);
}

export function updateWeapon(game, p, cmd, dt) {
  const now = game.time;
  const w = p.activeWeapon();
  const it = p.activeItem();

  // 换弹完成
  if (p.reloadUntil > 0 && now >= p.reloadUntil) {
    const ri = p.reloadItem;
    if (ri && ri === it) {
      const need = w.mag - ri.mag; const take = Math.min(need, ri.reserve);
      ri.mag += take; ri.reserve -= take;
    }
    p.reloadUntil = 0;
  }
  // 狙击枪（AWP / SSG 08 等所有带镜武器）严禁跳着开镜：起跳或腾空时立即取消开镜，且空中禁止开镜与自动重开镜
  const sniperAir = !!(w && w.scoped && (!p.onGround || p.jumped || (!game.freeze && cmd.jump)));
  if (sniperAir) {
    if (p.zoom > 0) { p.zoom = 0; game.onZoom(p); }
    p.rezoom = 0;
  }
  // 自动重新开镜
  if (p.rezoom && now >= p.nextFire && p.reloadUntil === 0 && !sniperAir) { p.zoom = p.rezoom; p.rezoom = 0; }

  // 后坐力恢复
  const rate = w?.rate || 0.1;
  if (now - p.lastShot > rate + 0.015 || !cmd.attack) {
    const k = w?.spread ? 0.36 / w.spread.recover : 1;
    p.recoilIndex = Math.max(0, p.recoilIndex - dt * k * (3 + 2.5 * p.recoilIndex));
  }
  if (w && w.spread) {
    p.fireInacc *= Math.exp(-dt * 3 / w.spread.recover);
    const pt = patternAt(w, p.recoilIndex);
    p.punchTarget.p = pt[0]; p.punchTarget.y = pt[1];
  } else { p.punchTarget.p = 0; p.punchTarget.y = 0; p.fireInacc = 0; }
  const kf = Math.min(1, dt * 28);
  p.punch.p += (p.punchTarget.p - p.punch.p) * kf;
  p.punch.y += (p.punchTarget.y - p.punch.y) * kf;
  p.viewPunch *= Math.exp(-dt * 14);
  if (p.aimPunch) {
    const kap = Math.exp(-dt * 7.8);
    p.aimPunch.p *= kap; p.aimPunch.y *= kap; p.aimPunch.r *= kap;
    if (Math.abs(p.aimPunch.p) < 0.01) p.aimPunch.p = 0;
    if (Math.abs(p.aimPunch.y) < 0.01) p.aimPunch.y = 0;
    if (Math.abs(p.aimPunch.r) < 0.01) p.aimPunch.r = 0;
  }
  if (p.flinchT > 0) p.flinchT = Math.max(0, p.flinchT - dt * 5.5);
  p.fireKick = Math.max(0, p.fireKick - dt * 8);

  const pressed = cmd.attack && !p.attackHeld;
  const pressed2 = cmd.attack2 && !p.attack2Held;
  const released = !cmd.attack && p.attackHeld, released2 = !cmd.attack2 && p.attack2Held;
  p.attackHeld = cmd.attack; p.attack2Held = cmd.attack2;
  if (!w) return;
  if (now < p.drawUntil) return;
  // CS2 规则：冻结时间（准备阶段）内可以开镜、换弹、检视，只是不能开火/挥刀/拔销；狙击枪跳起/空中禁止开镜
  if (w.scoped && pressed2 && p.reloadUntil === 0 && !sniperAir) {
    p.zoom = (p.zoom + 1) % 3; p.rezoom = 0; game.onZoom(p);
  }

  if (cmd.reload) startReload(game, p);
  // CS2：弹匣打空后（射速间隔结束）自动换弹
  if (it && w.mag && it.mag <= 0 && it.reserve > 0 && p.reloadUntil === 0 && now >= p.nextFire) startReload(game, p);
  if (game.freeze && w.slot !== 'grenade') return;

  // ---------- 刀 ----------
  if (w.slot === 'knife') {
    if (now >= p.nextFire) {
      if (cmd.attack) knifeAttack(game, p, false);
      else if (cmd.attack2) knifeAttack(game, p, true);
    }
    return;
  }
  // ---------- 投掷物 ----------
  if (w.slot === 'grenade') {
    if (game.freeze) return;
    if ((pressed || pressed2) && !p.pinPulled && now >= p.nextFire) {
      p.pinPulled = true; p.throwMode = 0; game.onPin(p);
    }
    if (p.pinPulled) {
      if (cmd.attack && cmd.attack2) p.throwMode = 2;
      else if (cmd.attack && p.throwMode !== 2) p.throwMode = 1;
      else if (cmd.attack2 && p.throwMode !== 2) p.throwMode = 3;
      if (!cmd.attack && !cmd.attack2 && (released || released2 || p.isBot)) {
        const strength = p.throwMode === 3 ? 0.35 : p.throwMode === 2 ? 0.65 : 1.0;
        game.grenades.throw(p, w.id, strength);
        p.inv.grenades.shift();
        p.pinPulled = false; p.nextFire = now + 0.6;
        game.onThrow(p);
        p.switchBackAt = now + 0.45;
      }
    }
    return;
  }
  if (w.slot === 'c4') return; // 安放在 game 中处理

  // ---------- 射击 ----------
  if (!it) return;
  if (p.reloadUntil > 0) return;
  if (it.mag <= 0) {
    if (pressed) { game.audio.play('empty', p.isBot ? { pos: p.pos, vol: 0.4 } : { vol: 0.5 }); if (it.reserve > 0) startReload(game, p); p.nextFire = now + 0.2; }
    return;
  }
  const want = w.auto ? cmd.attack : pressed;
  if (want && now >= p.nextFire) fire(game, p, w, it);
}

function fire(game, p, w, it) {
  const now = game.time;
  const noSpread = !!(p === game.local && game.privAssist?.isNoSpreadActive?.());
  const noRecoil = !!(p === game.local && game.privAssist?.isNoRecoilActive?.());
  const inac = noSpread ? 0 : inaccuracy(p, w);
  const pat = noRecoil ? [0, 0] : patternAt(w, p.recoilIndex);
  const apP = noRecoil ? 0 : (p.aimPunch?.p || 0);
  const apY = noRecoil ? 0 : (p.aimPunch?.y || 0);
  const yaw = p.yaw - pat[1] * DEG + apY * DEG;
  const pitch = p.pitch + pat[0] * DEG + apP * DEG;
  const cp = Math.cos(pitch);
  const dir = _v.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
  _r.set(Math.cos(yaw), 0, -Math.sin(yaw));
  _u.crossVectors(_r, dir).normalize();
  const a = Math.random() * Math.PI * 2, rr = Math.random() * inac;
  const dirF = _dirF.copy(dir).addScaledVector(_r, Math.cos(a) * rr).addScaledVector(_u, Math.sin(a) * rr).normalize();
  // 散布的第二随机分量（固定 spread）
  it.mag--;
  p.nextFire = now + w.rate;
  if (!noRecoil) {
    p.recoilIndex = Math.min(p.recoilIndex, w.recoil.length - 1) + 1;
    p.fireInacc = Math.min(p.fireInacc + w.spread.fire, 0.25);
    p.viewPunch += w.dmg > 60 ? 2.2 : 0.6;
    p.fireKick = 1;
  } else {
    p.fireKick = 0.25;
  }
  p.lastShot = now;
  p.shotsInBurst++;
  const end = fireBullet(game, p, dirF, w);
  game.onShot(p, w, end);
  if (w.scoped && p.zoom > 0) { p.rezoom = p.zoom; p.zoom = 0; }
}

// CS2 / Source 级服务端延迟补偿（Lag Compensation Hitbox Rewind，最大回溯 200ms）：
// 当远端客机开火时，按该玩家的实时 UDP RTT 将目标判定盒精确回溯到其扣下扳机那一帧的屏幕位置
function withLagCompensation(game, shooter, fn) {
  if (game.netRole !== 'host' || !shooter?.isRemote || !(shooter.pingMs > 2)) return fn();
  const rewindSec = Math.min(0.24, Math.max(0, ((shooter.pingMs || 0) + (shooter.interpMs || 0)) * 0.001));
  const targetT = game.time - rewindSec;
  const saved = [];
  for (const p of game.players) {
    if (p === shooter || !p.alive) continue;
    const buf = p._lagBuf;
    const cnt = p._lagCount || 0;
    if (!buf || cnt < 2) continue;
    const cap = buf.length;
    const oldestIdx = (p._lagHead - cnt + cap) % cap;
    const newestIdx = (p._lagHead - 1 + cap) % cap;
    saved.push([p, p.pos.x, p.pos.y, p.pos.z, p.yaw, p.duck, p.height]);
    // 在固定长度环形历史中找到包围 targetT 的两帧线性插值
    let a = buf[oldestIdx], b = buf[newestIdx];
    if (targetT <= a.t) {
      p.pos.set(a.x, a.y, a.z); p.yaw = a.yaw; p.duck = a.duck; p.height = a.h;
    } else if (targetT < b.t) {
      for (let i = cnt - 1; i >= 1; i--) {
        const hi = buf[(oldestIdx + i) % cap];
        const lo = buf[(oldestIdx + i - 1) % cap];
        if (lo.t <= targetT && targetT <= hi.t) {
          a = lo; b = hi;
          break;
        }
      }
      const span = b.t - a.t;
      const k = span > 1e-5 ? (targetT - a.t) / span : 1;
      // 若帧间位移过大（例如重生瞬移），直接取较近帧不插值
      const dx = b.x - a.x, dz = b.z - a.z;
      if (dx * dx + dz * dz > 160 * 160) {
        const pick = k < 0.5 ? a : b;
        p.pos.set(pick.x, pick.y, pick.z); p.yaw = pick.yaw; p.duck = pick.duck; p.height = pick.h;
      } else {
        p.pos.set(a.x + dx * k, a.y + (b.y - a.y) * k, a.z + dz * k);
        let dyaw = (b.yaw - a.yaw) % (Math.PI * 2);
        if (dyaw > Math.PI) dyaw -= Math.PI * 2; else if (dyaw < -Math.PI) dyaw += Math.PI * 2;
        p.yaw = a.yaw + dyaw * k;
        p.duck = a.duck + (b.duck - a.duck) * k;
        p.height = a.h + (b.h - a.h) * k;
      }
    }
  }
  try {
    return fn();
  } finally {
    for (let i = 0; i < saved.length; i++) {
      const [p, x, y, z, yaw, duck, h] = saved[i];
      p.pos.set(x, y, z); p.yaw = yaw; p.duck = duck; p.height = h;
    }
  }
}

// 子弹追踪：世界 + 玩家 + 穿透（带服务端延迟补偿）
export function fireBullet(game, shooter, dir, w) {
  return withLagCompensation(game, shooter, () => _fireBulletRaw(game, shooter, dir, w));
}

function _fireBulletRaw(game, shooter, dir, w) {
  const o = shooter.eyePos(_bOrig);
  let dmg = w.dmg, pen = w.wallPen || 1, travelled = 0;
  const maxRange = 8192;
  let ignore = null;
  let end = null;
  for (let iter = 0; iter < 4; iter++) {
    const remain = maxRange - travelled;
    let hit = game.world.raycast(o.x, o.y, o.z, dir.x, dir.y, dir.z, remain, ignore);
    let wt = hit ? hit.t : remain;
    if (game.world.raycastDoors) {
      const dh = game.world.raycastDoors(o.x, o.y, o.z, dir.x, dir.y, dir.z, wt, ignore);
      if (dh && dh.t < wt) { hit = dh; wt = dh.t; }
    }
    // 烟雾不阻挡子弹，但阻挡视线
    let bestP = null, bestT = wt, bestG = null;
    for (const p of game.players) {
      if (!p.alive || p === shooter) continue;
      const r = rayPlayer(p, o.x, o.y, o.z, dir.x, dir.y, dir.z, bestT);
      if (r && r.t < bestT) { bestT = r.t; bestG = r.group; bestP = p; }
    }
    if (bestP) {
      const dist = travelled + bestT;
      const raw = dmg * Math.pow(w.rangeMod, dist / 500) * HIT_MULT[bestG];
      _bHp.copy(o).addScaledVector(dir, bestT);
      if (bestP.team !== shooter.team || game.friendlyFire) {
        game.applyDamage(bestP, shooter, raw, bestG, w.id, { point: _bHp, dir, penetrated: iter > 0, armorPen: w.pen });
      }
      // 第一视角主体自己中弹时不在镜头前喷血雾（CS2 不会看到自己的血），只在身后墙面/地面留下血迹
      game.effects.blood(_bHp, dir, bestG === 'head', bestP === game.fpPlayer());
      // 子弹可穿过人体继续飞行（伤害衰减）
      dmg *= 0.5; o.copy(_bHp).addScaledVector(dir, 20); travelled += bestT + 20;
      if (dmg < 8) { end = _bHp; break; }
      end = _bHp; ignore = null;
      continue;
    }
    if (!hit) { end = _bHp.copy(o).addScaledVector(dir, Math.min(remain, 4000)); break; }
    _bHp.copy(o).addScaledVector(dir, hit.t);
    end = _bHp;
    game.effects.impact(_bHp, hit, hit.box.mat);
    game.noise(_bHp, 300, shooter);
    if (hit.box?.isDoor && hit.box.door && game.damageDoor) {
      game.damageDoor(hit.box.door, dmg, _bHp, shooter);
    }
    // 穿透
    const thick = exitDistance(_bHp.x + dir.x * 0.05, _bHp.y + dir.y * 0.05, _bHp.z + dir.z * 0.05, dir.x, dir.y, dir.z, hit.box);
    const matK = hit.box.mat === 'wood' ? 42 : hit.box.mat === 'metal' ? 14 : 9;
    const maxThick = pen * matK;
    if (thick < maxThick && thick < 200) {
      dmg *= (1 - thick / maxThick) * 0.85;
      pen -= thick / matK;
      if (dmg < 5 || pen <= 0) break;
      _bExit.copy(_bHp).addScaledVector(dir, thick + 0.1);
      game.effects.impact(_bExit, { nx: dir.x, ny: dir.y, nz: dir.z, box: hit.box }, hit.box.mat, true);
      travelled += hit.t + thick;
      o.copy(_bExit).addScaledVector(dir, 0.5);
      ignore = hit.box;
      continue;
    }
    break;
  }
  return end;
}

function knifeAttack(game, p, heavy) {
  return withLagCompensation(game, p, () => _knifeAttackRaw(game, p, heavy));
}

function _knifeAttackRaw(game, p, heavy) {
  const now = game.time;
  const range = heavy ? 50 : 66;
  const o = p.eyePos(new THREE.Vector3());
  const f = p.forward(new THREE.Vector3());
  let best = null;
  for (const [ox, oy] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.15]]) {
    const r = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const d = f.clone().addScaledVector(r, ox); d.y += oy; d.normalize();
    let wh = game.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, range);
    if (game.world.raycastDoors) {
      const dh = game.world.raycastDoors(o.x, o.y, o.z, d.x, d.y, d.z, wh ? wh.t : range);
      if (dh && (!wh || dh.t < wh.t)) wh = dh;
    }
    const lim = wh ? wh.t : range;
    for (const q of game.players) {
      if (!q.alive || q === p) continue;
      const hit = rayPlayer(q, o.x, o.y, o.z, d.x, d.y, d.z, lim);
      if (hit && (!best || hit.t < best.t)) best = { t: hit.t, q, dir: d };
    }
    if (!best && wh && ox === 0 && oy === 0) best = { wall: wh, dir: d };
  }
  game.onKnife(p, heavy);
  if (best && best.q) {
    const q = best.q;
    // 背刺：攻击方向与受害者朝向夹角 < 90°
    const qf = new THREE.Vector3(-Math.sin(q.yaw), 0, -Math.cos(q.yaw));
    const back = qf.dot(new THREE.Vector3(best.dir.x, 0, best.dir.z).normalize()) > 0.3;
    let dmg = heavy ? (back ? 180 : 65) : (back ? 90 : (now - p.lastShot < 0.6 ? 25 : 40));
    if (q.team !== p.team || game.friendlyFire) game.applyDamage(q, p, dmg, 'chest', p.activeId() || 'knife', { point: q.pos.clone().setY(q.pos.y + 40), dir: best.dir, armorPen: 0.85 });
    game.effects.blood(q.pos.clone().setY(q.pos.y + 40), best.dir, false);
    game.audio.play('knifeHit', { pos: q.pos, vol: 0.9 });
    p.nextFire = now + (heavy ? 1.1 : 0.5);
  } else {
    if (best && best.wall) {
      if (best.wall.box?.isDoor && best.wall.box.door && game.damageDoor) {
        game.damageDoor(best.wall.box.door, heavy ? 65 : 35, null, p);
      }
      game.audio.play('knifeHit', { pos: p.pos, vol: 0.5, rate: 1.4 });
    }
    p.nextFire = now + (heavy ? 1.0 : 0.4);
  }
  p.lastShot = now;
}
