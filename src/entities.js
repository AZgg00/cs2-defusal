// 玩家实体（真人与机器人共用同一套移动/武器逻辑）
import * as THREE from 'three';
import { MOVE, WEAPONS, KNIFE_FINISHES, DEFAULT_WEAPON_SKINS, weaponSkinLabel } from './config.js';

let NEXT_ID = 1;

export function makeItem(id, skin = '') {
  const w = WEAPONS[id];
  return { id, mag: w.mag || 0, reserve: w.reserve || 0, skin: skin || DEFAULT_WEAPON_SKINS[id] || 'vanilla' };
}

export class Player {
  constructor(name, team, isBot) {
    this.id = NEXT_ID++;
    this.name = name; this.team = team; this.isBot = isBot;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.onGround = true; this.duck = 0; this.height = MOVE.standHeight; this.eye = MOVE.standEye;
    this.stamina = 0; this.tagMul = 1; this.tagT = 0; this.jumpHeld = false; this.stepSmooth = 0;
    this.standingOn = null; this.stackDepth = 0; this._spawnSeq = 0;
    this._prevX = this.pos.x; this._prevY = this.pos.y; this._prevZ = this.pos.z;
    this._prevH = this.height; this._wasStandingOn = null; this._wasOnGround = false; this._tripleBlockedBy = null;
    this.alive = false; this.health = 100; this.armor = 0; this.helmet = false; this.defuser = false;
    this.money = 800;
    this.kills = 0; this.deaths = 0; this.assists = 0; this.mvps = 0; this.score = 0;
    this.roundKills = 0; this.roundDamage = 0;
    this.roundCards = [];
    this.dmgFrom = new Map();
    this.knifeId = 'knife';
    this.knifeFinish = 'vanilla';
    this.weaponSkins = { ...DEFAULT_WEAPON_SKINS };
    this.resetInventory();
    this.model = null;
    this.flashUntil = 0; this.flashDur = 0;
    this.plantT = 0; this.defuseT = 0;
    this.lastGrenadeId = null;
  }

  skinFor(id) {
    return this.weaponSkins?.[id] || DEFAULT_WEAPON_SKINS[id] || 'vanilla';
  }

  resetInventory() {
    const secId = this.team === 'T' ? 'glock' : 'usp';
    this.inv = { primary: null, secondary: makeItem(secId, this.skinFor(secId)), knife: true, grenades: [], c4: false };
    this.slot = 'secondary'; this.lastSlot = 'knife';
    this.lastGrenadeId = null;
    this.resetWeaponState();
  }
  resetWeaponState() {
    this.nextFire = 0; this.reloadUntil = 0; this.reloadItem = null; this.drawUntil = 0; this.recoilIndex = 0; this.fireInacc = 0;
    this.punch = { p: 0, y: 0 }; this.punchTarget = { p: 0, y: 0 }; this.viewPunch = 0;
    this.aimPunch = { p: 0, y: 0, r: 0 }; this.flinchT = 0;
    this.lastShot = -10; this.attackHeld = false; this.attack2Held = false; this.zoom = 0; this.rezoom = 0; this.pinPulled = false; this.pinAlt = false;
    this.firing = false; this.fireKick = 0; this.shotsInBurst = 0;
  }

  // CS2 规则：每回合出生时，上一局保留下来的主武器与副武器均自动免费补满弹匣 + 备弹
  refillAmmo() {
    for (const slot of ['primary', 'secondary']) {
      const it = this.inv?.[slot];
      if (!it) continue;
      const w = WEAPONS[it.id];
      if (!w) continue;
      if (w.mag) it.mag = w.mag;
      if (typeof w.reserve === 'number') it.reserve = w.reserve;
    }
  }

  activeId() {
    switch (this.slot) {
      case 'primary': return this.inv.primary?.id || null;
      case 'secondary': return this.inv.secondary?.id || null;
      case 'knife': return this.knifeId || 'knife';
      case 'grenade': return this.inv.grenades[0] || null;
      case 'c4': return this.inv.c4 ? 'c4' : null;
    }
    return null;
  }
  knifeLabel() {
    const w = WEAPONS[this.knifeId || 'knife'] || WEAPONS.knife;
    if (!this.knifeFinish || this.knifeFinish === 'vanilla') return w.name;
    const f = KNIFE_FINISHES.find(x => x.id === this.knifeFinish);
    return f ? `${w.name} | ${f.name}` : w.name;
  }
  activeFinish() {
    if (this.slot === 'knife') return this.knifeFinish || 'vanilla';
    const it = this.activeItem();
    if (it) return it.skin || this.skinFor(it.id);
    return '';
  }
  activeLabel() {
    const w = this.activeWeapon();
    if (!w) return '';
    if (w.slot === 'knife') return this.knifeLabel();
    const it = this.activeItem();
    if (it) return weaponSkinLabel(it.id, it.skin || this.skinFor(it.id));
    return w.name;
  }
  itemLabel(slot) {
    const it = this.inv?.[slot];
    if (!it) return null;
    return weaponSkinLabel(it.id, it.skin || this.skinFor(it.id));
  }
  weaponLabelFor(id) {
    const w = WEAPONS[id];
    if (!w) return id || '';
    if (w.slot === 'knife') return this.knifeLabel();
    const held = (this.inv.primary?.id === id && this.inv.primary) || (this.inv.secondary?.id === id && this.inv.secondary);
    if (held) return weaponSkinLabel(id, held.skin || this.skinFor(id));
    if (w.slot === 'primary' || w.slot === 'secondary') return weaponSkinLabel(id, this.skinFor(id));
    return w.name;
  }
  activeItem() {
    if (this.slot === 'primary') return this.inv.primary;
    if (this.slot === 'secondary') return this.inv.secondary;
    return null;
  }
  activeWeapon() { const id = this.activeId(); return id ? WEAPONS[id] : null; }

  maxSpeed() {
    const w = this.activeWeapon();
    if (!w) return 250;
    if (this.zoom > 0 && w.scopedSpeed) return w.scopedSpeed;
    return w.speed || 250;
  }

  has(slot) {
    if (slot === 'primary') return !!this.inv.primary;
    if (slot === 'secondary') return !!this.inv.secondary;
    if (slot === 'knife') return true;
    if (slot === 'grenade') return this.inv.grenades.length > 0;
    if (slot === 'c4') return this.inv.c4;
    return false;
  }

  bestSlot() { return this.inv.primary ? 'primary' : this.inv.secondary ? 'secondary' : 'knife'; }

  eyePos(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + this.eye, this.pos.z); }
  forward(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
  speed2D() { return Math.hypot(this.vel.x, this.vel.z); }

  spawn(pos, yaw) {
    this.pos.copy(pos); this.vel.set(0, 0, 0); this.yaw = yaw; this.pitch = 0;
    this.alive = true; this.health = 100; this.duck = 0; this.height = MOVE.standHeight; this.eye = MOVE.standEye;
    this.onGround = true; this.stamina = 0; this.tagMul = 1; this.flashUntil = 0; this.stepSmooth = 0;
    this.standingOn = null; this.stackDepth = 0;
    this._spawnSeq = ((this._spawnSeq || 0) + 1) & 15;
    this._prevX = this.pos.x; this._prevY = this.pos.y; this._prevZ = this.pos.z;
    this._prevH = this.height; this._wasStandingOn = null; this._wasOnGround = false; this._tripleBlockedBy = null;
    this.plantT = 0; this.defuseT = 0; this.roundKills = 0; this.roundDamage = 0; this.roundCards.length = 0; this.dmgFrom.clear();
    this.lastGrenadeId = null;
    this.refillAmmo();
    this.resetWeaponState();
    this.slot = this.bestSlot();
    this.drawUntil = 0;
  }
}
