// ======================================================================
//  程序化音效（WebAudio 实时合成，HRTF 3D 定位——听脚步很重要）
// ======================================================================

const isTestMuted = () => typeof window !== 'undefined' && !!window.__SELF_TEST_MUTE__;

export class AudioSys {
  constructor() {
    this.ctx = null; this.buffers = {}; this.volume = 0.7; this.voice = true;
    this._lx = 0; this._ly = 0; this._lz = 0;
    this._activeVoices = 0;
    this._lastPlay = {};
    this._cachedVoice = undefined;
    this._utterance = null;
  }

  init() {
    if (isTestMuted()) return;
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
    this.master.connect(comp); comp.connect(this.ctx.destination);
    this.sr = this.ctx.sampleRate;
    this.generate();
    setTimeout(() => { try { this._resolveVoice(); } catch (e) { /* ignore */ } }, 0);
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = isTestMuted() ? 0 : v; }

  buf(dur, fn) {
    const n = Math.floor(dur * this.sr);
    const b = this.ctx.createBuffer(1, n, this.sr);
    const d = b.getChannelData(0);
    fn(d, this.sr);
    // 归一化
    let mx = 0; for (let i = 0; i < n; i++) mx = Math.max(mx, Math.abs(d[i]));
    if (mx > 0) for (let i = 0; i < n; i++) d[i] /= mx;
    return b;
  }

  gun(p) {
    return this.buf(p.tail + 0.2, (d, sr) => {
      let lp = 0, lp2 = 0, tl = 0, hp = 0, prev = 0, ph = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr, n = Math.random() * 2 - 1;
        lp += (n - lp) * p.body; lp2 += (lp - lp2) * p.body;
        tl += (n - tl) * p.tailLp;
        hp = n - prev; prev = n;
        const crack = p.crack * hp * Math.exp(-t * 180);
        const body = lp2 * Math.exp(-t / p.decay) * 2.2;
        const f = p.thump * (1 + 1.5 * Math.exp(-t * 30));
        ph += 2 * Math.PI * f / sr;
        const thump = Math.sin(ph) * Math.exp(-t / (p.decay * 0.9)) * p.thumpGain;
        const tail = tl * Math.exp(-t / p.tail * 3.2) * p.tailGain * Math.min(1, t * 40);
        const mech = p.mech ? Math.sin(t * 2 * Math.PI * 2800) * Math.exp(-t * 90) * p.mech : 0;
        d[i] = crack + body + thump + tail + mech;
      }
    });
  }

  generate() {
    const B = this.buffers;
    B.ak = this.gun({ crack: 0.9, body: 0.22, decay: 0.11, thump: 85, thumpGain: 1.0, tail: 0.7, tailLp: 0.05, tailGain: 0.5 });
    B.galil = this.gun({ crack: 0.8, body: 0.27, decay: 0.09, thump: 95, thumpGain: 0.8, tail: 0.6, tailLp: 0.06, tailGain: 0.45 });
    B.m4 = this.gun({ crack: 1.0, body: 0.32, decay: 0.085, thump: 105, thumpGain: 0.75, tail: 0.55, tailLp: 0.07, tailGain: 0.45 });
    B.famas = this.gun({ crack: 1.0, body: 0.35, decay: 0.07, thump: 115, thumpGain: 0.6, tail: 0.5, tailLp: 0.08, tailGain: 0.4 });
    B.m4s = this.gun({ crack: 0.05, body: 0.09, decay: 0.05, thump: 140, thumpGain: 0.35, tail: 0.18, tailLp: 0.04, tailGain: 0.12, mech: 0.35 });
    B.usp = this.gun({ crack: 0.05, body: 0.1, decay: 0.045, thump: 160, thumpGain: 0.3, tail: 0.15, tailLp: 0.05, tailGain: 0.1, mech: 0.4 });
    B.glock = this.gun({ crack: 0.8, body: 0.4, decay: 0.05, thump: 150, thumpGain: 0.5, tail: 0.35, tailLp: 0.1, tailGain: 0.35 });
    B.p250 = this.gun({ crack: 0.9, body: 0.36, decay: 0.06, thump: 130, thumpGain: 0.6, tail: 0.4, tailLp: 0.09, tailGain: 0.38 });
    B.tec9 = this.gun({ crack: 0.8, body: 0.38, decay: 0.055, thump: 140, thumpGain: 0.5, tail: 0.38, tailLp: 0.1, tailGain: 0.35 });
    B.deagle = this.gun({ crack: 1.0, body: 0.2, decay: 0.15, thump: 70, thumpGain: 1.1, tail: 0.95, tailLp: 0.04, tailGain: 0.6 });
    B.smg = this.gun({ crack: 0.7, body: 0.42, decay: 0.05, thump: 140, thumpGain: 0.45, tail: 0.35, tailLp: 0.1, tailGain: 0.3 });
    B.mac10 = this.gun({ crack: 0.65, body: 0.48, decay: 0.042, thump: 165, thumpGain: 0.4, tail: 0.3, tailLp: 0.12, tailGain: 0.28, mech: 0.12 });
    B.mp9 = this.gun({ crack: 0.78, body: 0.38, decay: 0.05, thump: 128, thumpGain: 0.5, tail: 0.38, tailLp: 0.09, tailGain: 0.32 });
    B.fiveseven = this.gun({ crack: 1.0, body: 0.42, decay: 0.05, thump: 145, thumpGain: 0.45, tail: 0.42, tailLp: 0.1, tailGain: 0.36 });
    B.ssg = this.gun({ crack: 1.0, body: 0.3, decay: 0.12, thump: 80, thumpGain: 0.9, tail: 1.1, tailLp: 0.05, tailGain: 0.55 });
    // AWP：更重的超音速爆裂 + 深沉胸腔低频 + 长尾音回响
    B.awp = this.gun({ crack: 1.2, body: 0.15, decay: 0.28, thump: 46, thumpGain: 1.7, tail: 2.2, tailLp: 0.03, tailGain: 0.95 });
    // 远处枪声的山谷/建筑回声（只对大口径武器叠加）
    B.farEcho = this.buf(2.4, (d, sr) => {
      let lp = 0, lp2 = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr; const n = Math.random() * 2 - 1;
        lp += (n - lp) * 0.03; lp2 += (lp - lp2) * 0.05;
        const env = Math.min(1, t * 12) * Math.exp(-t * 1.7);
        const slap = t > 0.18 && t < 0.24 ? Math.exp(-(t - 0.18) * 60) * 0.8 : 0;
        d[i] = lp2 * env * 3 + lp * slap;
      }
    });

    // 脚步：按地面材质（沙地/石板/木箱/金属集装箱）物理建模，脚跟+前掌两段着地，每种 4 个随机变体
    for (const mat of ['sand', 'stone', 'wood', 'metal']) {
      B['steps_' + mat] = [0, 1, 2, 3].map(k => this.footstep(mat, k, false));
      B['land_' + mat] = [0, 1].map(k => this.footstep(mat, k + 7, true));
    }
    B.steps = B.steps_sand;
    B.land = B.land_sand;
    // 起跳：前掌蹬地 + 衣物装备摩擦（CS2 的起跳声非常轻）
    B.jump = [0, 1].map(k => this.buf(0.2, (d, sr) => {
      const push = new Float32Array(d.length), cloth = new Float32Array(d.length);
      const t0 = 0.004;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        if (t >= t0) push[i] = (Math.random() * 2 - 1) * Math.exp(-(t - t0) * 160);
        const ce = Math.sin(Math.min(1, t / 0.16) * Math.PI);
        cloth[i] = (Math.random() * 2 - 1) * ce * ce;
      }
      biquad(push, sr, 'lowpass', 900 + k * 120, 0.7);
      biquad(cloth, sr, 'bandpass', 2400 + k * 300, 0.6);
      for (let i = 0; i < d.length; i++) d[i] = push[i] * 1.0 + cloth[i] * 0.22;
    }));
    // ---------------- 武器操作拟音（衣物摩擦 + 金属件碰撞的非谐波模态，告别电子“滴”声） ----------------
    const H = (dur, events, opts = {}) => this.buf(dur, (d, sr) => {
      const n = d.length, cloth = new Float32Array(n), metal = new Float32Array(n), body = new Float32Array(n);
      // 衣物/手套摩擦底噪
      if (opts.cloth) {
        const [c0, c1, ca] = opts.cloth;
        for (let i = 0; i < n; i++) {
          const t = i / sr; if (t < c0 || t > c1) continue;
          const e = Math.sin(Math.PI * (t - c0) / (c1 - c0));
          cloth[i] = (Math.random() * 2 - 1) * e * e * ca;
        }
      }
      // 金属滑动摩擦（拔刀/拉枪栓的“唰”）
      if (opts.slide) {
        const [s0, s1, sa] = opts.slide;
        for (let i = 0; i < n; i++) {
          const t = i / sr; if (t < s0 || t > s1) continue;
          const u = (t - s0) / (s1 - s0);
          metal[i] += (Math.random() * 2 - 1) * Math.sin(Math.PI * u) * sa * (0.6 + 0.4 * Math.sin(u * 60));
        }
      }
      // 金属件碰撞：每个事件 = 极短宽带瞬态 + 若干非谐波衰减模态 + 少量低频机身共振
      for (const ev of events) {
        const i0 = Math.floor(ev.t * sr);
        const modes = ev.modes || [[2300, 55], [3710, 70], [5590, 95]];
        for (let i = i0; i < n; i++) {
          const t = (i - i0) / sr;
          const tr = Math.exp(-t * 900);
          let m = 0;
          for (let k = 0; k < modes.length; k++) m += Math.sin(2 * Math.PI * modes[k][0] * t + k) * Math.exp(-t * modes[k][1]) / (k + 1);
          metal[i] += ((Math.random() * 2 - 1) * tr * 0.9 + m * 0.5) * ev.a;
          body[i] += (Math.random() * 2 - 1) * Math.exp(-t * (ev.bodyDecay || 120)) * ev.a * (ev.body ?? 0.5);
          if (t > 0.25) break;
        }
      }
      biquad(cloth, sr, 'bandpass', opts.clothHz || 1800, 0.55);
      biquad(metal, sr, 'highpass', 900, 0.7);
      biquad(body, sr, 'bandpass', opts.bodyHz || 650, 0.9);
      for (let i = 0; i < n; i++) d[i] = cloth[i] * 0.5 + metal[i] + body[i] * 0.8;
    });
    // 换弹：弹匣脱出（卡榫 + 弹匣滑出）、弹匣插入（摩擦 + 结实的咔哒锁定）、拉栓（后拉摩擦 + 弹簧复位撞击）
    B.magOut = H(0.22, [{ t: 0.01, a: 0.7, modes: [[1850, 60], [2950, 80], [4300, 110]], body: 0.6 }, { t: 0.09, a: 0.35, modes: [[1400, 70], [2600, 90]], body: 0.7, bodyHz: 500 }], { slide: [0.02, 0.1, 0.18], cloth: [0, 0.2, 0.25] });
    B.magIn = H(0.24, [{ t: 0.07, a: 1.0, modes: [[1620, 45], [2780, 65], [4150, 90]], body: 0.9, bodyDecay: 90 }], { slide: [0.0, 0.07, 0.22], cloth: [0, 0.18, 0.2], bodyHz: 520 });
    B.bolt = H(0.32, [{ t: 0.01, a: 0.45, modes: [[2100, 70], [3400, 90]] }, { t: 0.14, a: 1.0, modes: [[1750, 40], [2900, 55], [4600, 75]], body: 0.8, bodyDecay: 80 }], { slide: [0.015, 0.12, 0.28], cloth: [0, 0.3, 0.18] });
    B.empty = H(0.07, [{ t: 0.002, a: 0.7, modes: [[3100, 120], [4700, 150]], body: 0.2 }]);
    // 切枪：手部衣物摩擦 + 枪身轻碰 + 握把入手
    B.draw = [0, 1].map(k => H(0.34, [{ t: 0.06 + k * 0.02, a: 0.32, modes: [[2050 + k * 140, 60], [3300, 85], [5100, 110]], body: 0.5 }, { t: 0.2 + k * 0.02, a: 0.5, modes: [[1500, 55], [2600 + k * 120, 75]], body: 0.8, bodyHz: 480 }], { cloth: [0, 0.3, 0.55], clothHz: 1500 + k * 200 }));
    B.pickup = H(0.28, [{ t: 0.05, a: 0.45, modes: [[1700, 55], [2900, 75]], body: 0.7 }, { t: 0.16, a: 0.35, modes: [[2300, 70], [3900, 95]] }], { cloth: [0, 0.26, 0.5] });
    // 门开/关：机械门锁咔哒 + 短促合页转动低噪
    B.doorOpen = H(0.28, [
      { t: 0.005, a: 0.85, modes: [[1350, 55], [2480, 80]], body: 0.85, bodyHz: 320 },
      { t: 0.14, a: 0.42, modes: [[920, 48], [1680, 70]], body: 0.75, bodyHz: 260 },
    ], { slide: [0.02, 0.22, 0.22], cloth: [0.03, 0.24, 0.18], clothHz: 680 });
    // 门碎裂（枪击/HE 手雷炸开）
    B.doorBreak = this.buf(0.38, (d, sr) => {
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr, n = Math.random() * 2 - 1;
        lp += (n - lp) * 0.18;
        const crack = n * Math.exp(-t * 28) * 0.85;
        const thump = Math.sin(2 * Math.PI * (120 * Math.exp(-t * 8)) * t) * Math.exp(-t * 18) * 0.9;
        const debris = lp * Math.exp(-t * 9) * (0.55 + 0.45 * Math.sin(t * 95));
        d[i] = crack + thump + debris;
      }
    });
    // 开镜：瞄准镜清脆机械双段“咔哒”（支持远近距离辨位）
    B.zoom = H(0.09, [
      { t: 0.002, a: 0.72, modes: [[2550, 95], [4050, 125]], body: 0.42 },
      { t: 0.022, a: 0.32, modes: [[3200, 110], [5100, 145]], body: 0.2 },
    ]);
    // 拔刀出鞘：刀刃与刀鞘的金属滑擦“唰”+ 刀身轻微余振（安静、短促）
    B.knifeDraw = this.buf(0.42, (d, sr) => {
      const n = d.length, x = new Float32Array(n), ring = new Float32Array(n);
      let ph1 = 0, ph2 = 0, ph3 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const u = Math.min(1, t / 0.22);
        const env = t < 0.22 ? Math.sin(Math.PI * u) ** 1.5 : 0;
        x[i] = (Math.random() * 2 - 1) * env * (0.7 + 0.3 * Math.sin(t * 380));
        if (t > 0.18) {
          const tt = t - 0.18;
          ph1 += 2 * Math.PI * 4180 / sr; ph2 += 2 * Math.PI * 6230 / sr; ph3 += 2 * Math.PI * 8470 / sr;
          ring[i] = (Math.sin(ph1) * 0.5 + Math.sin(ph2) * 0.3 + Math.sin(ph3) * 0.2) * Math.exp(-tt * 14) * 0.22;
        }
      }
      // 带通中心随拔刀过程由 3k 扫向 6k（刀刃越拔越出，摩擦频率越高）
      const a = x.slice(), b = x.slice();
      biquad(a, sr, 'bandpass', 3200, 1.2); biquad(b, sr, 'bandpass', 6200, 1.2);
      for (let i = 0; i < n; i++) { const u = Math.min(1, (i / sr) / 0.22); d[i] = a[i] * (1 - u) + b[i] * u + ring[i]; }
    });
    // 蝴蝶刀/折刀锁扣：小而清脆的金属咔哒
    B.knifeClick = H(0.1, [{ t: 0.002, a: 0.8, modes: [[2870, 75], [4510, 95], [6930, 130]], body: 0.15 }]);
    // 转刀：手中翻转带起的轻微空气声
    B.knifeSpin = this.buf(0.26, (d, sr) => {
      const n = d.length;
      for (let i = 0; i < n; i++) { const t = i / sr; d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * Math.min(1, t / 0.26)) ** 2; }
      biquad(d, sr, 'bandpass', 1400, 0.8);
    });
    B.whoosh = this.buf(0.3, (d, sr) => { let bp = 0, lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; const n = Math.random() * 2 - 1; const c = 0.05 + 0.25 * Math.sin(Math.PI * t / 0.3); lp += (n - lp) * c; bp = lp - bp * 0.3; d[i] = bp * Math.sin(Math.PI * t / 0.3); } });
    B.knifeHit = this.buf(0.2, (d, sr) => { let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.15; d[i] = lp * Math.exp(-t * 30) + Math.sin(t * 6000) * Math.exp(-t * 60) * 0.3; } });
    B.hitBody = this.buf(0.15, (d, sr) => { let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.2; d[i] = lp * Math.exp(-t * 40) + Math.sin(t * 2 * Math.PI * 180) * Math.exp(-t * 35) * 0.6; } });
    // 爆头"叮"（头盔）
    B.dink = this.buf(0.5, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = (Math.sin(t * 2 * Math.PI * 3150) * 0.6 + Math.sin(t * 2 * Math.PI * 4720) * 0.35 + Math.sin(t * 2 * Math.PI * 2210) * 0.3) * Math.exp(-t * 11) + (Math.random() * 2 - 1) * Math.exp(-t * 200) * 0.5; } });
    B.headshot = this.buf(0.25, (d, sr) => { let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.35; d[i] = lp * Math.exp(-t * 25) + Math.sin(t * 2 * Math.PI * 1100) * Math.exp(-t * 40) * 0.4; } });
    // CS2 第一人称命中轻响 & 击杀发牌低频重击确认音 & 爆头击杀清脆金属碎裂音
    B.hitTick = this.buf(0.05, (d, sr) => {
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        d[i] = (Math.sin(t * 2 * Math.PI * 1950) * 0.45 + (Math.random() * 2 - 1) * 0.55) * Math.exp(-t * 115);
      }
    });
    B.killConfirm = this.buf(0.26, (d, sr) => {
      let ph = 0, lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const f = 52 + 88 * Math.exp(-t * 36);
        ph += 2 * Math.PI * f / sr;
        const sub = Math.sin(ph) * Math.exp(-t * 14) * 1.15;
        const cardTick = (Math.sin(t * 2 * Math.PI * 2480) * 0.55 + Math.sin(t * 2 * Math.PI * 3920) * 0.35) * Math.exp(-t * 58);
        lp += ((Math.random() * 2 - 1) - lp) * 0.28;
        const snap = lp * Math.exp(-t * 42) * 0.55;
        d[i] = sub + cardTick + snap;
      }
    });
    B.killHeadshot = this.buf(0.34, (d, sr) => {
      let ph = 0, lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const f = 54 + 96 * Math.exp(-t * 38);
        ph += 2 * Math.PI * f / sr;
        const sub = Math.sin(ph) * Math.exp(-t * 13) * 1.05;
        const bell = (Math.sin(t * 2 * Math.PI * 3280) * 0.65 + Math.sin(t * 2 * Math.PI * 4920) * 0.42 + Math.sin(t * 2 * Math.PI * 2180) * 0.30) * Math.exp(-t * 13);
        lp += ((Math.random() * 2 - 1) - lp) * 0.42;
        const crunch = lp * Math.exp(-t * 36) * 0.75;
        d[i] = sub + bell + crunch;
      }
    });
    B.beep = this.buf(0.14, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = Math.sin(t * 2 * Math.PI * 2350) * Math.min(1, t * 400) * (t < 0.11 ? 1 : Math.exp(-(t - 0.11) * 200)); } });
    B.key = this.buf(0.09, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = Math.sin(t * 2 * Math.PI * 1450) * (t < 0.07 ? 1 : 0) * Math.min(1, t * 300); } });
    B.defuse = this.buf(0.4, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; const k = Math.floor(t * 30) % 3 === 0 ? 1 : 0.2; d[i] = (Math.random() * 2 - 1) * Math.exp(-((t * 30) % 1) * 8) * k; } });
    B.explosion = this.buf(2.6, (d, sr) => {
      let lp = 0, lp2 = 0, ph = 0;
      for (let i = 0; i < d.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.06; lp2 += (lp - lp2) * 0.06; ph += 2 * Math.PI * (45 + 60 * Math.exp(-t * 8)) / sr; d[i] = lp2 * Math.exp(-t * 1.6) * 3 + Math.sin(ph) * Math.exp(-t * 3) * 1.2 + (Math.random() * 2 - 1) * Math.exp(-t * 40) * 0.6; }
    });
    B.he = this.buf(1.4, (d, sr) => {
      let lp = 0, ph = 0;
      for (let i = 0; i < d.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.12; ph += 2 * Math.PI * (60 + 90 * Math.exp(-t * 12)) / sr; d[i] = lp * Math.exp(-t * 3.5) * 2 + Math.sin(ph) * Math.exp(-t * 6) + (Math.random() * 2 - 1) * Math.exp(-t * 60) * 0.8; }
    });
    B.flashbang = this.buf(0.9, (d, sr) => { let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.3; d[i] = lp * Math.exp(-t * 6) + (Math.random() * 2 - 1) * Math.exp(-t * 80); } });
    B.ring = this.buf(3.0, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = Math.sin(t * 2 * Math.PI * 3600) * Math.min(1, t * 10) * Math.exp(-t * 0.9) * 0.5; } });
    B.smoke = this.buf(2.2, (d, sr) => { let hp = 0, prev = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; const n = Math.random() * 2 - 1; hp = n - prev * 0.6; prev = n; d[i] = hp * Math.min(1, t * 8) * Math.exp(-t * 1.2); } });
    B.fire = this.buf(2.0, (d, sr) => { let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.1; const crackle = Math.random() < 0.0015 ? (Math.random() * 2 - 1) * 4 : 0; d[i] = lp * 0.6 + crackle * 0.3; } });
    B.glass = this.buf(0.5, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; let s = 0; for (const f of [3100, 4400, 5900, 7300]) s += Math.sin(t * 2 * Math.PI * f + f) * Math.exp(-t * (8 + f / 900)); d[i] = s * 0.3 + (Math.random() * 2 - 1) * Math.exp(-t * 25); } });
    // 投掷物落地弹跳：金属罐体撞地（低沉 + 短促金属感）
    B.bounce = H(0.14, [{ t: 0.002, a: 0.8, modes: [[980, 45], [1730, 60], [2890, 85]], body: 1.0, bodyHz: 380, bodyDecay: 70 }]);
    // 拔保险销：拉环金属轻响
    B.pin = H(0.2, [{ t: 0.01, a: 0.5, modes: [[3300, 70], [5100, 95]], body: 0.15 }, { t: 0.09, a: 0.7, modes: [[2700, 55], [4400, 80], [6600, 110]], body: 0.2 }]);
    const chord = (freqs, dur, minor) => this.buf(dur, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; let s = 0; freqs.forEach((f, k) => { const st = k * 0.09; if (t > st) s += (Math.sin((t - st) * 2 * Math.PI * f) + 0.3 * Math.sin((t - st) * 4 * Math.PI * f)) * Math.exp(-(t - st) * (minor ? 1.6 : 1.2)); }); d[i] = s; } });
    B.winCT = chord([392, 494, 587, 784], 2.2);
    B.winT = chord([330, 392, 494, 659], 2.2, true);
    B.roundStart = chord([523, 659], 0.6);
    B.radio = this.buf(0.25, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = (Math.random() * 2 - 1) * 0.3 * Math.exp(-t * 15) + Math.sin(t * 2 * Math.PI * 1000) * (t < 0.08 ? 0.5 : 0); } });
  }

  // 物理建模脚步：脚跟冲击（短促低频闷响）+ 前掌落地 + 材质表面响应
  //   sand  — 沙粒颗粒摩擦（高密度随机微冲击 + 带通）
  //   stone — 硬底靴磕击石板的清脆短促 click + 细微沙砾摩擦
  //   wood  — 空心木箱板低中频模态共振
  //   metal — 集装箱钢板非谐波模态短混响
  footstep(mat, seed, heavy) {
    let s = (seed + 1) * 9301 + (mat.length * 49297);
    const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    const dur = heavy ? 0.36 : (mat === 'metal' ? 0.3 : 0.22);
    return this.buf(dur, (d, sr) => {
      const n = d.length;
      const low = new Float32Array(n), tex = new Float32Array(n);
      const events = heavy
        ? [{ t: 0.003, a: 1.0 }, { t: 0.016 + rnd() * 0.012, a: 0.85 }]
        : [{ t: 0.003, a: 1.0 }, { t: 0.038 + rnd() * 0.03, a: 0.5 + rnd() * 0.2 }];
      const imp = heavy ? 1.35 : 1.0;
      for (const ev of events) {
        const i0 = Math.floor(ev.t * sr);
        // 脚跟/前掌对地的短促冲击（低通噪声而非正弦，避免“哚”的电子音感）
        const thumpDecay = heavy ? 90 : 160;
        for (let i = i0; i < n; i++) {
          const t = (i - i0) / sr;
          const e = Math.exp(-t * thumpDecay);
          if (e < 1e-4) break;
          low[i] += (Math.random() * 2 - 1) * e * ev.a * imp;
        }
        if (mat === 'sand') {
          // 沙粒挤压的颗粒噪声：随时间衰减的微冲击密度
          const len = Math.floor((heavy ? 0.16 : 0.11) * sr);
          for (let i = 0; i < len && i0 + i < n; i++) {
            const t = i / sr;
            const dens = Math.exp(-t * (heavy ? 22 : 34)) * 0.12;
            if (Math.random() < dens) {
              const amp = (Math.random() * 2 - 1) * ev.a * (0.4 + Math.random() * 0.6);
              const gl = 8 + Math.floor(Math.random() * 30);
              for (let j = 0; j < gl && i0 + i + j < n; j++) tex[i0 + i + j] += amp * Math.exp(-j / (gl * 0.3));
            }
            tex[i0 + i] += (Math.random() * 2 - 1) * Math.exp(-t * 40) * 0.12 * ev.a;
          }
        } else if (mat === 'stone') {
          for (let i = i0; i < n; i++) {
            const t = (i - i0) / sr;
            const e = Math.exp(-t * 260) + Math.exp(-t * 55) * 0.18;
            if (e < 1e-4) break;
            tex[i] += (Math.random() * 2 - 1) * e * ev.a;
          }
        } else if (mat === 'wood') {
          const modes = [[165 + rnd() * 20, 34, 0.9], [372 + rnd() * 30, 46, 0.55], [690 + rnd() * 40, 70, 0.35], [1240, 110, 0.2]];
          for (let i = i0; i < n; i++) {
            const t = (i - i0) / sr;
            let v = (Math.random() * 2 - 1) * Math.exp(-t * 300) * 0.6;
            for (const [f, dc, a] of modes) v += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * dc) * a;
            tex[i] += v * ev.a;
          }
        } else {
          const modes = [[318 + rnd() * 30, 14, 0.5], [847 + rnd() * 40, 18, 0.45], [1523, 22, 0.35], [2389, 28, 0.25], [3611, 36, 0.15]];
          for (let i = i0; i < n; i++) {
            const t = (i - i0) / sr;
            let v = (Math.random() * 2 - 1) * Math.exp(-t * 220) * 0.7;
            for (const [f, dc, a] of modes) v += Math.sin(2 * Math.PI * f * t + f) * Math.exp(-t * dc) * a;
            tex[i] += v * ev.a * 0.8;
          }
        }
      }
      // 材质滤波：闷响低通 + 表面纹理带通
      // 鞋底冲击：中低频短促“嗒”而不是低频“咚”（去掉 150Hz 以下的闷响能量）
      biquad(low, sr, 'bandpass', mat === 'metal' ? 420 : mat === 'wood' ? 380 : mat === 'stone' ? 620 : 520, 0.8);
      biquad(low, sr, 'highpass', 160, 0.7);
      if (mat === 'sand') { biquad(tex, sr, 'bandpass', 3400 + rnd() * 1200, 0.5); biquad(tex, sr, 'highpass', 1100, 0.7); }
      else if (mat === 'stone') { biquad(tex, sr, 'bandpass', 3000 + rnd() * 1200, 0.9); }
      else if (mat === 'wood') { biquad(tex, sr, 'lowpass', 3200, 0.7); }
      else { biquad(tex, sr, 'highpass', 220, 0.7); }
      const lowGain = heavy ? 0.55 : mat === 'sand' ? 0.32 : mat === 'stone' ? 0.4 : 0.3;
      const texGain = mat === 'sand' ? 1.0 : mat === 'stone' ? 0.75 : mat === 'wood' ? 0.6 : 0.5;
      for (let i = 0; i < n; i++) d[i] = low[i] * lowGain + tex[i] * texGain;
    });
  }

  updateListener(cam) {
    if (!this.ctx) return;
    const L = this.ctx.listener;
    const p = cam.position;
    this._lx = p.x; this._ly = p.y; this._lz = p.z;
    const f = cam.getWorldDirection(this._f || (this._f = cam.position.clone()));
    const u = this._u || (this._u = cam.up.clone()); u.set(0, 1, 0).applyQuaternion(cam.quaternion);
    if (L.positionX) {
      L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
      L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z;
      L.upX.value = u.x; L.upY.value = u.y; L.upZ.value = u.z;
    } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }

  play(name, opts = {}) {
    if (isTestMuted() || !this.ctx || this.volume <= 0.001) return null;
    let b = this.buffers[name];
    if (Array.isArray(b)) b = b[Math.floor(Math.random() * b.length)];
    if (!b) return null;

    const now = this.ctx.currentTime;
    // 距离裁剪：过滤超出有效听距的脚步/弹跳等高频环境声，避免无意义的音频节点创建
    if (opts.pos && !opts.loop) {
      const dx = opts.pos.x - this._lx, dy = opts.pos.y - this._ly, dz = opts.pos.z - this._lz;
      const d2 = dx * dx + dy * dy + dz * dz;
      const maxD = opts.range ? opts.range : (name.startsWith('steps') || name.startsWith('land') || name === 'jump' || name === 'bounce' || name === 'whoosh') ? 1450
        : (name === 'explosion' || name === 'he' || name === 'awp' || name === 'beep') ? 7500 : 4200;
      if (d2 > maxD * maxD) return null;
    }
    // 同音效同毫秒突发限流 & 最大并发声部上限，彻底消除 10 人混战时的音频线程阻塞（击杀确认音绝不限流漏播）
    if (!opts.loop && !opts.delay && name !== 'killConfirm' && name !== 'killHeadshot') {
      const minGap = name.startsWith('steps') ? 0.035 : 0.016;
      if (now - (this._lastPlay[name] || 0) < minGap) return null;
      if (this._activeVoices >= 20 && opts.pos) return null;
      this._lastPlay[name] = now;
    }

    const src = this.ctx.createBufferSource(); src.buffer = b;
    src.playbackRate.value = (opts.rate || 1) * (opts.jitter ? 1 + (Math.random() - 0.5) * opts.jitter : 1);
    const g = this.ctx.createGain(); g.gain.value = opts.vol ?? 1;
    src.connect(g);
    let out = g;
    if (opts.pos) {
      const pn = this.ctx.createPanner();
      // equalpower 立体声 3D 定位保留完整左右方位与距离衰减，CPU 开销仅为 HRTF 卷积的 1/20
      pn.panningModel = 'equalpower'; pn.distanceModel = 'inverse';
      pn.refDistance = opts.ref || 180; pn.rolloffFactor = opts.rolloff ?? 1.1; pn.maxDistance = 20000;
      if (pn.positionX) { pn.positionX.value = opts.pos.x; pn.positionY.value = opts.pos.y; pn.positionZ.value = opts.pos.z; }
      else pn.setPosition(opts.pos.x, opts.pos.y, opts.pos.z);
      g.connect(pn); out = pn;
      if (opts.muffle) {
        const lpf = this.ctx.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = opts.muffle;
        pn.connect(lpf); out = lpf;
      }
    }
    out.connect(this.master);
    if (opts.loop) {
      src.loop = true;
      src.onended = () => { try { out.disconnect(); } catch (e) { /* ignore */ } };
    } else {
      this._activeVoices++;
      src.onended = () => {
        this._activeVoices = Math.max(0, this._activeVoices - 1);
        try { out.disconnect(); } catch (e) { /* ignore */ }
      };
    }
    src.start(now + (opts.delay || 0));
    return { src, gain: g };
  }

  _resolveVoice() {
    if (this._cachedVoice !== undefined) return this._cachedVoice;
    const list = window.speechSynthesis?.getVoices?.() || [];
    if (!list.length) return null;
    this._cachedVoice = list.find(v => /en-US|en_US/.test(v.lang) && /Male|Daniel|Alex|Fred/i.test(v.name))
      || list.find(v => /^en/.test(v.lang)) || null;
    return this._cachedVoice;
  }

  say(text) {
    if (isTestMuted() || !this.voice || !window.speechSynthesis) return;
    setTimeout(() => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US'; u.rate = 1.05; u.pitch = 0.8; u.volume = Math.min(1, this.volume * 1.2);
        const v = this._resolveVoice();
        if (v) u.voice = v;
        this._utterance = u;
        u.onend = u.onerror = () => { if (this._utterance === u) this._utterance = null; };
        if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
        speechSynthesis.speak(u);
      } catch (e) { /* ignore */ }
    }, 0);
  }
}

export const audio = new AudioSys();

// RBJ 二阶滤波器（就地处理，用于离线合成音效）
function biquad(x, sr, type, f0, q) {
  const w0 = 2 * Math.PI * Math.min(f0, sr * 0.45) / sr, cw = Math.cos(w0), sw = Math.sin(w0), al = sw / (2 * q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
  else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
  else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * cw, a2 = 1 - al;
  b0 /= a0; b1 /= a0; b2 /= a0; const c1 = a1 / a0, c2 = a2 / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const y = b0 * xi + b1 * x1 + b2 * x2 - c1 * y1 - c2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}
