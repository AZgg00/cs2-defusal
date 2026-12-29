// 投掷物：抛物线 + 反弹物理，引爆效果（高爆 / 闪光 / 烟雾 / 燃烧）
import * as THREE from 'three';
import { buildWorldGun } from './viewmodel.js';
import { WEAPONS } from './config.js';
import { SmokeCloud, FireArea } from './effects.js';

const DEG = Math.PI / 180;
const GRAV = 800 * 0.4;      // CS 投掷物重力系数 0.4
const ELASTIC = 0.45;

export class GrenadeSystem {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.smokes = [];
    this.fires = [];
  }

  throw(p, id, strength) {
    const g = this.game;
    // CS 投掷角修正：水平视线时向上 10°
    const pitchDeg = p.pitch / DEG;
    const tp = (10 + pitchDeg * (80 / 90)) * DEG;
    const speed = 675 * (0.3 + 0.7 * strength);
    const dir = new THREE.Vector3(-Math.sin(p.yaw) * Math.cos(tp), Math.sin(tp), -Math.cos(p.yaw) * Math.cos(tp));
    const pos = p.eyePos(new THREE.Vector3());
    // 起点前移（避免卡墙）
    const h = g.world.raycast(pos.x, pos.y, pos.z, dir.x, dir.y, dir.z, 18);
    pos.addScaledVector(dir, h ? Math.max(0, h.t - 4) : 16);
    if (strength < 0.5) pos.y -= 12;
    const vel = dir.multiplyScalar(speed).addScaledVector(p.vel, 1.25);
    const mesh = buildWorldGun(id);
    mesh.scale.setScalar(1.3);
    mesh.position.copy(pos);
    g.scene.add(mesh);
    this.list.push({ id, pos, vel, t: 0, thrower: p, team: p.team, mesh, still: 0, spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, 0) });
    if (!p.isBot || Math.random() < 0.7) {
      const call = { hegrenade: 'Fire in the hole!', flashbang: 'Flashbang out!', smokegrenade: 'Smoke out!', molotov: 'Molotov out!', incgrenade: 'Incendiary out!' }[id];
      g.radio(p, call);
    }
  }

  update(dt) {
    const g = this.game;
    if (g.netRole === 'client') {
      for (let i = this.smokes.length - 1; i >= 0; i--) {
        if (!this.smokes[i].update(dt)) { this.smokes[i].dispose(); this.smokes.splice(i, 1); }
      }
      for (let i = this.fires.length - 1; i >= 0; i--) {
        if (!this.fires[i].update(dt)) { this.fires[i].dispose(); this.fires.splice(i, 1); }
      }
      return;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i];
      n.t += dt;
      // 子步积分
      const steps = 3; const h = dt / steps;
      let landed = false;
      for (let s = 0; s < steps && !landed; s++) {
        n.vel.y -= GRAV * h;
        const sp = n.vel.length();
        if (sp < 0.01) continue;
        const d = n.vel.clone().divideScalar(sp);
        const move = sp * h;
        const hit = g.world.raycast(n.pos.x, n.pos.y, n.pos.z, d.x, d.y, d.z, move + 2);
        if (hit && hit.t <= move + 2) {
          n.pos.addScaledVector(d, Math.max(0, hit.t - 2));
          const nn = new THREE.Vector3(hit.nx, hit.ny, hit.nz);
          if ((n.id === 'molotov' || n.id === 'incgrenade') && hit.ny > 0.7) { this.detonate(n); landed = true; break; }
          const vn = n.vel.dot(nn);
          n.vel.addScaledVector(nn, -2 * vn).multiplyScalar(ELASTIC);
          if (hit.ny > 0.7) n.vel.x *= 0.8, n.vel.z *= 0.8;
          if (Math.abs(vn) > 60) g.audio.play('bounce', { pos: n.pos, vol: Math.min(1, Math.abs(vn) / 400), jitter: 0.2 });
          if (hit.ny > 0.7 && n.vel.length() < 25) n.vel.set(0, 0, 0);
        } else n.pos.addScaledVector(d, move);
      }
      if (landed) { this.remove(i); continue; }
      n.mesh.position.copy(n.pos);
      if (n.vel.lengthSq() > 1) { n.mesh.rotation.x += n.spin.x * dt; n.mesh.rotation.y += n.spin.y * dt; }
      const speed = n.vel.length();
      if (speed < 5) n.still += dt; else n.still = 0;
      let boom = false;
      if (n.id === 'hegrenade' || n.id === 'flashbang') boom = n.t >= 1.6;
      else if (n.id === 'smokegrenade') boom = (n.still > 0.25 && n.t > 1) || n.t > 8;
      else boom = n.t >= 2.0;
      if (boom) { this.detonate(n); this.remove(i); }
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      if (!this.smokes[i].update(dt)) { this.smokes[i].dispose(); this.smokes.splice(i, 1); }
    }
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.dmgT = (f.dmgT || 0) + dt;
      if (f.dmgT > 0.25) {
        f.dmgT = 0;
        for (const p of g.players) {
          if (!p.alive || !f.contains(p.pos)) continue;
          const isTeamFF = !!(f.thrower && p !== f.thrower && p.team === f.team);
          g.applyDamage(p, f.thrower, isTeamFF ? 8.5 : 10, 'chest', f.weapon, { armorPen: 1, dot: true, utilityFF: isTeamFF, point: f.pos });
        }
      }
      if (!f.update(dt)) { f.dispose(); this.fires.splice(i, 1); }
    }
  }

  remove(i) { this.game.scene.remove(this.list[i].mesh); this.list.splice(i, 1); }

  detonate(n) {
    const g = this.game, pos = n.pos.clone();
    g.onGrenadeDetonate?.(n.id, pos, n.team, n.thrower);
    switch (n.id) {
      case 'hegrenade': {
        g.effects.explosion(pos);
        g.audio.play('he', { pos, vol: 1.4, ref: 400 });
        g.shake(pos, 600, 1.2);
        for (const p of g.players) {
          if (!p.alive) continue;
          const c = p.pos.clone().setY(p.pos.y + p.height * 0.6);
          const d = c.distanceTo(pos);
          if (d > 350) continue;
          const dir = c.clone().sub(pos).normalize();
          const wh = g.world.raycast(pos.x, pos.y + 4, pos.z, dir.x, dir.y, dir.z, d);
          if (wh && wh.t < d - 10) continue;
          const dmg = 98 * Math.pow(1 - d / 350, 1.3);
          if (dmg < 1) continue;
          const isTeamFF = !!(n.thrower && p !== n.thrower && p.team === n.team);
          g.applyDamage(p, n.thrower, isTeamFF ? dmg * 0.85 : dmg, 'chest', 'hegrenade', { armorPen: 0.5, point: c, dir, utilityFF: isTeamFF });
        }
        if (g.world?.doors?.length && g.damageDoor) {
          for (const door of g.world.doors) {
            if (door.broken || !door.breakable) continue;
            const dDoor = Math.hypot(door.x - pos.x, (door.y + door.h * 0.5) - pos.y, door.z - pos.z);
            if (dDoor <= 160) g.damageDoor(door, 220, pos, n.thrower);
          }
        }
        g.noise(pos, 2000, n.thrower);
        break;
      }
      case 'flashbang': {
        g.effects.flashPop(pos);
        g.audio.play('flashbang', { pos, vol: 1.2, ref: 300 });
        for (const p of g.players) {
          if (!p.alive) continue;
          const eye = p.eyePos(new THREE.Vector3());
          const d = eye.distanceTo(pos);
          if (d > 2400) continue;
          const dir = pos.clone().sub(eye).normalize();
          const wh = g.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, d);
          if (wh && wh.t < d - 6) continue;
          if (g.smokeBlocks(eye, pos)) continue;
          const fwd = p.forward(new THREE.Vector3());
          const dot = fwd.dot(dir);
          const backMin = d < 520 ? 0.24 : 0.14;
          const angK = dot > 0.45 ? 1 : dot > -0.25 ? (backMin + (1 - backMin) * (dot + 0.25) / 0.7) : backMin;
          const distK = Math.max(0, 1 - Math.pow(d / 2400, 1.5));
          const dur = 4.9 * angK * distK;
          if (dur < 0.25) continue;
          const until = g.time + dur;
          if (until > p.flashUntil) { p.flashUntil = until; p.flashDur = dur; }
          if (p === g.local && dur > 1.2) g.audio.play('ring', { vol: Math.min(0.5, dur / 8) });
          if (n.thrower && p.team !== n.thrower.team && dur > 1.5) g.addFlashAssist(p, n.thrower);
        }
        break;
      }
      case 'smokegrenade': {
        const sc = new SmokeCloud(g.scene, g.effects.tex.smoke, pos, g.world);
        this.smokes.push(sc);
        g.audio.play('smoke', { pos, vol: 0.9 });
        // 熄灭燃烧
        for (const f of this.fires) if (f.pos.distanceTo(pos) < 200) f.t = Math.max(f.t, f.life - 0.5);
        break;
      }
      case 'molotov': case 'incgrenade': {
        // 向下找地面
        const h = g.world.raycast(pos.x, pos.y + 5, pos.z, 0, -1, 0, 160);
        g.audio.play('glass', { pos, vol: 1 });
        if (!h) break;
        const fp = pos.clone(); fp.y = pos.y + 5 - h.t;
        if (this.smokes.some(s => s.contains(fp.clone().setY(fp.y + 30)))) break;
        const f = new FireArea(g.scene, g.effects.tex.soft, fp, g.world, g.effects);
        f.team = n.team; f.thrower = n.thrower; f.weapon = n.id;
        this.fires.push(f);
        const snd = g.audio.play('fire', { pos: fp, vol: 0.8, loop: true });
        f.snd = snd;
        if (snd) setTimeout(() => { try { snd.src.stop(); } catch (e) { } }, 7200);
        break;
      }
    }
  }

  clientDetonate(id, pos, team = 'T', thrower = null) {
    const g = this.game;
    switch (id) {
      case 'hegrenade':
        g.effects.explosion(pos);
        g.audio.play('he', { pos, vol: 1.4, ref: 400 });
        g.shake(pos, 600, 1.2);
        break;
      case 'flashbang': {
        g.effects.flashPop(pos);
        g.audio.play('flashbang', { pos, vol: 1.2, ref: 300 });
        const me = g.fpPlayer() || g.local;
        if (me && me.alive) {
          const eye = me.eyePos(new THREE.Vector3());
          const d = eye.distanceTo(pos);
          if (d <= 2400) {
            const dir = pos.clone().sub(eye).normalize();
            const wh = g.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, d);
            if (!(wh && wh.t < d - 6) && !g.smokeBlocks(eye, pos)) {
              const fwd = me.forward(new THREE.Vector3());
              const dot = fwd.dot(dir);
              const backMin = d < 520 ? 0.24 : 0.14;
              const angK = dot > 0.45 ? 1 : dot > -0.25 ? (backMin + (1 - backMin) * (dot + 0.25) / 0.7) : backMin;
              const distK = Math.max(0, 1 - Math.pow(d / 2400, 1.5));
              const dur = 4.9 * angK * distK;
              if (dur >= 1.2) g.audio.play('ring', { vol: Math.min(0.5, dur / 8) });
            }
          }
        }
        break;
      }
      case 'smokegrenade': {
        const sc = new SmokeCloud(g.scene, g.effects.tex.smoke, pos, g.world);
        this.smokes.push(sc);
        g.audio.play('smoke', { pos, vol: 0.9 });
        for (const f of this.fires) if (f.pos.distanceTo(pos) < 200) f.t = Math.max(f.t, f.life - 0.5);
        break;
      }
      case 'molotov': case 'incgrenade': {
        const h = g.world.raycast(pos.x, pos.y + 5, pos.z, 0, -1, 0, 160);
        g.audio.play('glass', { pos, vol: 1 });
        if (!h) break;
        const fp = pos.clone(); fp.y = pos.y + 5 - h.t;
        if (this.smokes.some(s => s.contains(fp.clone().setY(fp.y + 30)))) break;
        const f = new FireArea(g.scene, g.effects.tex.soft, fp, g.world, g.effects);
        f.team = team; f.thrower = thrower; f.weapon = id;
        this.fires.push(f);
        const snd = g.audio.play('fire', { pos: fp, vol: 0.8, loop: true });
        f.snd = snd;
        if (snd) setTimeout(() => { try { snd.src.stop(); } catch (e) { } }, 7200);
        break;
      }
    }
  }

  clear() {
    for (const n of this.list) this.game.scene.remove(n.mesh);
    this.list.length = 0;
    this.smokes.forEach(s => s.dispose()); this.smokes.length = 0;
    this.fires.forEach(f => f.dispose()); this.fires.length = 0;
  }
}
