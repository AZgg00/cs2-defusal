// ======================================================================
//  iPad / 平板触屏与陀螺仪控制系统 (120Hz ProMotion 多点触控 + 物理角速度陀螺仪)
//  · 支持 iPadOS Safari 桌面 UA 自动识别与全屏主屏幕 PWA 运行
//  · 左摇杆模拟移动（内圈静步/外圈疾跑）+ 右半屏划屏瞄准 + 按住开火同步拖动压枪
//  · 陀螺仪：基于 DeviceMotionEvent.rotationRate 三轴角速度，自动适配横竖屏旋转方向，
//    支持「全程开启 / 仅开镜开启 / 关闭」、灵敏度与 X/Y 轴反转，以及 HTTP→HTTPS 一键升级提示
// ======================================================================
import { WEAPONS } from './config.js';

const DEG = Math.PI / 180;

export function detectTouchTablet() {
  if (typeof window === 'undefined') return false;
  if (window.__nativeHost?.isNative) return false;
  const ua = navigator.userAgent || '';
  const iPadDesktopUA = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  const mobileUA = /iPad|iPhone|iPod|Android|Tablet|HarmonyOS/i.test(ua);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return iPadDesktopUA || mobileUA || (coarse && (navigator.maxTouchPoints || 0) > 1);
}

export class TouchGyroController {
  constructor({ settings, saveSettings, onAction }) {
    this.settings = settings;
    this.saveSettings = saveSettings;
    this.onAction = onAction; // (type, payload) => void

    this.isTabletDevice = detectTouchTablet();
    this.active = false;

    // 触屏连续输入状态
    this.moveX = 0;   // 左右 [-1, 1]
    this.moveY = 0;   // 前后 [-1, 1] (+1 前进)
    this.joyWalk = false;
    this.walkLatch = false;
    this.duckLatch = false;
    this.fireRight = false;
    this.fireLeft = false;
    this.altHeld = false;
    this.jumpPulse = 0;
    this.reloadPulse = 0;
    this.useHeld = false;
    this.plantHeld = false;
    this.touchDX = 0;
    this.touchDY = 0;

    // 陀螺仪状态
    this.gyroSupported = typeof window !== 'undefined' && ('DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window);
    this.gyroNeedsPerm = typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
    this.gyroGranted = !this.gyroNeedsPerm && this.gyroSupported && window.isSecureContext;
    this.gyroListening = false;
    this.gyroEventsCount = 0;
    this.gyroDX = 0;
    this.gyroDY = 0;
    this._lastMotionAt = 0;
    this._prevOrient = null;

    // 多指触控追踪
    this._joyTouchId = null;
    this._joyOrigin = { x: 0, y: 0 };
    this._lookTouchId = null;
    this._lookLast = { x: 0, y: 0 };
    this._fireTouchId = null;
    this._fireLast = { x: 0, y: 0 };

    this.buildDOM();
    this.syncVisibility();
    if (this.gyroSupported && window.isSecureContext) this.startGyroListener();
  }

  shouldShowTouch() {
    const mode = this.settings.touchMode || 'auto';
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    return this.isTabletDevice;
  }

  syncVisibility(inMatch = false) {
    this.active = this.shouldShowTouch();
    document.body.classList.toggle('touch-mode', this.active);
    this.root.classList.toggle('hidden', !(this.active && inMatch));
    this.updateGyroPill();
  }

  resetTransient() {
    this.moveX = 0; this.moveY = 0; this.joyWalk = false;
    this.fireRight = false; this.fireLeft = false; this.altHeld = false;
    this.useHeld = false; this.plantHeld = false;
    this.touchDX = 0; this.touchDY = 0;
    this.gyroDX = 0; this.gyroDY = 0;
    this._joyTouchId = null; this._lookTouchId = null; this._fireTouchId = null;
    if (this.joyKnob) this.joyKnob.style.transform = 'translate(-50%, -50%)';
  }

  buildDOM() {
    const root = document.createElement('div');
    root.id = 'touch-ui';
    root.className = 'touch-ui hidden';
    root.innerHTML = `
      <!-- 左半屏虚拟摇杆区 + 右半屏自由划屏视角区 -->
      <div class="t-joy-zone" id="t-joy-zone">
        <div class="t-joy-base" id="t-joy-base">
          <div class="t-joy-ring"></div>
          <div class="t-joy-knob" id="t-joy-knob"></div>
        </div>
      </div>
      <div class="t-look-zone" id="t-look-zone"></div>

      <!-- 顶部快捷功能条（购买 / 红皮刀库 / 陀螺仪 / 地图 / 计分板 / 暂停） -->
      <div class="t-topbar">
        <button type="button" class="t-pill buy" id="tb-buy">🛒 购买</button>
        <button type="button" class="t-pill cov" id="tb-armory">🔥 红皮/刀</button>
        <button type="button" class="t-pill gyro" id="tb-gyro">🎯 陀螺仪</button>
        <button type="button" class="t-pill" id="tb-map">🗺 地图</button>
        <button type="button" class="t-pill" id="tb-tab">📊 战绩</button>
        <button type="button" class="t-pill" id="tb-pause">⏸ 暂停</button>
      </div>

      <!-- 左上三指/四指开火键 + 静步开关 -->
      <button type="button" class="t-btn t-fire-left" id="tb-fire-l">🔥<span>开火</span></button>
      <button type="button" class="t-btn t-walk" id="tb-walk">👣<span>静步</span></button>

      <!-- 右侧核心战斗按键群（主开火支持按住拖动压枪、开镜/重刀/近抛、跳、蹲、换弹、智能拾取/拆下包） -->
      <button type="button" class="t-btn t-fire-main" id="tb-fire-r">🔥<span>开火</span></button>
      <button type="button" class="t-btn t-scope" id="tb-scope">🎯<span>开镜</span></button>
      <button type="button" class="t-btn t-jump" id="tb-jump">🦘<span>跳跃</span></button>
      <button type="button" class="t-btn t-duck" id="tb-duck">🧎<span>下蹲</span></button>
      <button type="button" class="t-btn t-reload" id="tb-reload">🔄<span>换弹</span></button>
      <button type="button" class="t-btn t-ctx hidden" id="tb-ctx">🖐<span id="tb-ctx-lbl">拾取</span></button>

      <!-- 底部武器直切栏 + 4 种投掷物独立直切按钮 -->
      <div class="t-wbar" id="t-wbar">
        <button type="button" class="tw-slot" data-slot="primary"><b>1</b><span id="tw-pri">主武</span></button>
        <button type="button" class="tw-slot" data-slot="secondary"><b>2</b><span id="tw-sec">副武</span></button>
        <button type="button" class="tw-slot" data-slot="knife"><b>3</b><span id="tw-knf">刀</span></button>
        <button type="button" class="tw-slot hidden" data-slot="c4" id="tw-c4"><b>5</b><span>C4</span></button>
        <i class="tw-sep"></i>
        <button type="button" class="tw-nade" data-nade="he" id="tn-he">雷</button>
        <button type="button" class="tw-nade" data-nade="flash" id="tn-flash">闪</button>
        <button type="button" class="tw-nade" data-nade="smoke" id="tn-smoke">烟</button>
        <button type="button" class="tw-nade" data-nade="fire" id="tn-fire">火</button>
        <i class="tw-sep"></i>
        <button type="button" class="tw-act" id="tb-drop">丢枪</button>
        <button type="button" class="tw-act" id="tb-insp">检视</button>
      </div>
    `;
    document.body.appendChild(root);
    this.root = root;

    this.joyZone = root.querySelector('#t-joy-zone');
    this.joyBase = root.querySelector('#t-joy-base');
    this.joyKnob = root.querySelector('#t-joy-knob');
    this.lookZone = root.querySelector('#t-look-zone');
    this.el = {
      buy: root.querySelector('#tb-buy'),
      armory: root.querySelector('#tb-armory'),
      gyro: root.querySelector('#tb-gyro'),
      map: root.querySelector('#tb-map'),
      tab: root.querySelector('#tb-tab'),
      pause: root.querySelector('#tb-pause'),
      fireL: root.querySelector('#tb-fire-l'),
      fireR: root.querySelector('#tb-fire-r'),
      walk: root.querySelector('#tb-walk'),
      scope: root.querySelector('#tb-scope'),
      jump: root.querySelector('#tb-jump'),
      duck: root.querySelector('#tb-duck'),
      reload: root.querySelector('#tb-reload'),
      ctx: root.querySelector('#tb-ctx'),
      ctxLbl: root.querySelector('#tb-ctx-lbl'),
      pri: root.querySelector('#tw-pri'),
      sec: root.querySelector('#tw-sec'),
      knf: root.querySelector('#tw-knf'),
      c4: root.querySelector('#tw-c4'),
      he: root.querySelector('#tn-he'),
      flash: root.querySelector('#tn-flash'),
      smoke: root.querySelector('#tn-smoke'),
      fire: root.querySelector('#tn-fire'),
      drop: root.querySelector('#tb-drop'),
      insp: root.querySelector('#tb-insp'),
    };

    this.bindTouchEvents();
  }

  bindTouchEvents() {
    const E = this.el;
    const stop = e => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); };

    // 1. 左摇杆多点触控
    const JOY_R = 64;
    this.joyZone.addEventListener('touchstart', e => {
      stop(e);
      this.onAction('audioInit');
      if (this._joyTouchId !== null) return;
      const t = e.changedTouches[0];
      this._joyTouchId = t.identifier;
      const rect = this.joyZone.getBoundingClientRect();
      const ox = Math.max(84, Math.min(rect.width - 70, t.clientX - rect.left));
      const oy = Math.max(70, Math.min(rect.height - 70, t.clientY - rect.top));
      this._joyOrigin = { x: rect.left + ox, y: rect.top + oy };
      this.joyBase.style.left = ox + 'px';
      this.joyBase.style.top = oy + 'px';
      this.joyBase.classList.add('active');
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
      this.moveX = 0; this.moveY = 0; this.joyWalk = false;
    }, { passive: false });

    const updateJoy = (t) => {
      const dx = t.clientX - this._joyOrigin.x;
      const dy = t.clientY - this._joyOrigin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(JOY_R, dist);
      const ang = Math.atan2(dy, dx);
      const kx = Math.cos(ang) * clamped, ky = Math.sin(ang) * clamped;
      this.joyKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;
      const norm = dist / JOY_R;
      if (norm < 0.12) {
        this.moveX = 0; this.moveY = 0; this.joyWalk = false;
      } else {
        this.moveX = Math.cos(ang);
        this.moveY = -Math.sin(ang);
        this.joyWalk = norm < 0.52;
      }
    };

    this.joyZone.addEventListener('touchmove', e => {
      stop(e);
      for (const t of e.changedTouches) if (t.identifier === this._joyTouchId) updateJoy(t);
    }, { passive: false });

    const endJoy = e => {
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyTouchId) {
          this._joyTouchId = null;
          this.moveX = 0; this.moveY = 0; this.joyWalk = false;
          this.joyKnob.style.transform = 'translate(-50%, -50%)';
          this.joyBase.classList.remove('active');
        }
      }
    };
    this.joyZone.addEventListener('touchend', endJoy, { passive: false });
    this.joyZone.addEventListener('touchcancel', endJoy, { passive: false });

    // 2. 右半屏自由划屏瞄准（观战死亡时轻点切换观战队友）
    let lookStartAt = 0, lookMoved = 0;
    this.lookZone.addEventListener('touchstart', e => {
      stop(e);
      this.onAction('audioInit');
      if (this._lookTouchId !== null) return;
      const t = e.changedTouches[0];
      this._lookTouchId = t.identifier;
      this._lookLast = { x: t.clientX, y: t.clientY };
      lookStartAt = performance.now();
      lookMoved = 0;
    }, { passive: false });

    this.lookZone.addEventListener('touchmove', e => {
      stop(e);
      for (const t of e.changedTouches) {
        if (t.identifier === this._lookTouchId) {
          const dx = t.clientX - this._lookLast.x;
          const dy = t.clientY - this._lookLast.y;
          this._lookLast = { x: t.clientX, y: t.clientY };
          lookMoved += Math.abs(dx) + Math.abs(dy);
          this.touchDX += dx * 2.35;
          this.touchDY += dy * 2.35;
        }
      }
    }, { passive: false });

    const endLook = e => {
      for (const t of e.changedTouches) {
        if (t.identifier === this._lookTouchId) {
          this._lookTouchId = null;
          if (lookMoved < 10 && performance.now() - lookStartAt < 240) {
            this.onAction('tapLook');
          }
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook, { passive: false });
    this.lookZone.addEventListener('touchcancel', endLook, { passive: false });

    // 3. 右侧主开火键：支持按住开火的同时滑动手指压枪跟枪！
    E.fireR.addEventListener('touchstart', e => {
      stop(e);
      this.onAction('audioInit');
      const t = e.changedTouches[0];
      this._fireTouchId = t.identifier;
      this._fireLast = { x: t.clientX, y: t.clientY };
      this.fireRight = true;
      E.fireR.classList.add('held');
    }, { passive: false });
    E.fireR.addEventListener('touchmove', e => {
      stop(e);
      for (const t of e.changedTouches) {
        if (t.identifier === this._fireTouchId) {
          const dx = t.clientX - this._fireLast.x;
          const dy = t.clientY - this._fireLast.y;
          this._fireLast = { x: t.clientX, y: t.clientY };
          this.touchDX += dx * 2.2;
          this.touchDY += dy * 2.2;
        }
      }
    }, { passive: false });
    const endFireR = e => {
      for (const t of e.changedTouches) {
        if (t.identifier === this._fireTouchId) {
          this._fireTouchId = null;
          this.fireRight = false;
          E.fireR.classList.remove('held');
        }
      }
    };
    E.fireR.addEventListener('touchend', endFireR, { passive: false });
    E.fireR.addEventListener('touchcancel', endFireR, { passive: false });
    // 桌面鼠标预览测试兼容
    E.fireR.addEventListener('mousedown', e => { stop(e); this.fireRight = true; E.fireR.classList.add('held'); });
    addEventListener('mouseup', () => { if (this.fireRight && this._fireTouchId === null) { this.fireRight = false; E.fireR.classList.remove('held'); } });

    // 通用按住型 / 轻触型按钮绑定（同时兼容 Touch 与 Pointer 桌面调试）
    const bindHold = (btn, onChange) => {
      const down = e => { stop(e); this.onAction('audioInit'); btn.classList.add('held'); onChange(true); };
      const up = e => { stop(e); btn.classList.remove('held'); onChange(false); };
      btn.addEventListener('touchstart', down, { passive: false });
      btn.addEventListener('touchend', up, { passive: false });
      btn.addEventListener('touchcancel', up, { passive: false });
      btn.addEventListener('mousedown', down);
      btn.addEventListener('mouseup', up);
      btn.addEventListener('mouseleave', () => { if (btn.classList.contains('held')) { btn.classList.remove('held'); onChange(false); } });
    };
    const bindTap = (btn, fn) => {
      let lastTap = 0;
      const fire = e => {
        stop(e);
        const now = performance.now();
        if (now - lastTap < 80) return;
        lastTap = now;
        this.onAction('audioInit');
        fn();
      };
      btn.addEventListener('touchstart', fire, { passive: false });
      btn.addEventListener('click', fire);
    };

    bindHold(E.fireL, on => { this.fireLeft = on; });
    bindHold(E.scope, on => { this.altHeld = on; });
    bindTap(E.jump, () => { this.jumpPulse = 0.12; });
    bindTap(E.reload, () => { this.reloadPulse = 0.12; });
    bindTap(E.duck, () => { this.duckLatch = !this.duckLatch; E.duck.classList.toggle('latched', this.duckLatch); });
    bindTap(E.walk, () => { this.walkLatch = !this.walkLatch; E.walk.classList.toggle('latched', this.walkLatch); });

    // 智能交互键（拾取 / 按住拆包 / 按住下包）
    bindHold(E.ctx, on => {
      if (this._ctxMode === 'defuse') this.useHeld = on;
      else if (this._ctxMode === 'plant') {
        if (on) this.onAction('slot', 'c4');
        this.plantHeld = on;
      } else if (on) {
        this.onAction('use');
      }
    });

    // 武器与四类独立投掷物按钮
    this.root.querySelectorAll('.tw-slot').forEach(b => bindTap(b, () => this.onAction('slot', b.dataset.slot)));
    this.root.querySelectorAll('.tw-nade').forEach(b => bindTap(b, () => this.onAction('nade', b.dataset.nade)));
    bindTap(E.drop, () => this.onAction('drop'));
    bindTap(E.insp, () => this.onAction('inspect'));

    // 顶部栏
    bindTap(E.buy, () => this.onAction('buy'));
    bindTap(E.armory, () => this.onAction('armory'));
    bindTap(E.map, () => this.onAction('map'));
    bindHold(E.tab, on => this.onAction('scoreboard', on));
    bindTap(E.pause, () => this.onAction('pause'));

    // 陀螺仪按钮必须在真实用户点击/触摸事件回调栈中直接触发 requestPermission！
    const onGyroClick = async (e) => {
      stop(e);
      await this.handleGyroButtonTap();
    };
    E.gyro.addEventListener('touchend', onGyroClick, { passive: false });
    E.gyro.addEventListener('click', onGyroClick);
  }

  // ---------------- 陀螺仪权限与传感器监听 ----------------
  async handleGyroButtonTap() {
    if (!window.isSecureContext && location.protocol === 'http:') {
      this.onAction('needHttpsForGyro');
      return;
    }
    if (this.gyroNeedsPerm && !this.gyroGranted) {
      const ok = await this.requestGyroPermission();
      if (!ok) {
        this.onAction('toast', '陀螺仪权限未授予（请在 Safari 网站设置中允许“动作与方向”访问）');
        return;
      }
      if ((this.settings.gyroMode || 'always') === 'off') this.settings.gyroMode = 'always';
      this.saveSettings?.();
      this.updateGyroPill();
      this.onAction('toast', '已开启 iPad 陀螺仪瞄准！');
      return;
    }
    // 已授权：在「全程陀螺仪 → 仅开镜陀螺仪 → 关闭」三档间快捷切换
    const order = ['always', 'scope', 'off'];
    const cur = this.settings.gyroMode || 'always';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    this.settings.gyroMode = next;
    this.saveSettings?.();
    if (next !== 'off' && !this.gyroListening) this.startGyroListener();
    this.updateGyroPill();
    const label = { always: '陀螺仪：全程开启', scope: '陀螺仪：仅开镜开启', off: '陀螺仪：已关闭' }[next];
    this.onAction('toast', label);
  }

  async requestGyroPermission() {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const res = await DeviceMotionEvent.requestPermission();
        if (res !== 'granted') return false;
      } else if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') return false;
      }
      this.gyroGranted = true;
      this.startGyroListener();
      this.updateGyroPill();
      return true;
    } catch (err) {
      console.warn('[DEFUSAL] Gyro permission error:', err);
      return false;
    }
  }

  startGyroListener() {
    if (this.gyroListening || typeof window === 'undefined') return;
    this.gyroListening = true;

    // 优先使用无万向节死锁、零罗盘漂移的物理三轴角速度 (DeviceMotionEvent.rotationRate, 单位 deg/s)
    window.addEventListener('devicemotion', (e) => {
      const rr = e.rotationRate;
      if (!rr || (rr.alpha === null && rr.beta === null && rr.gamma === null)) return;
      if (!this.gyroGranted) { this.gyroGranted = true; this.updateGyroPill(); }
      const now = performance.now();
      let rawIv = e.interval > 1 ? e.interval / 1000 : (e.interval > 0 ? e.interval : 1 / 60);
      let dt = this._lastMotionAt > 0 ? (now - this._lastMotionAt) / 1000 : rawIv;
      this._lastMotionAt = now;
      if (dt <= 0.001 || dt > 0.1) dt = rawIv;
      this.gyroEventsCount++;

      const mode = this.settings.gyroMode || 'always';
      if (mode === 'off') return;

      // 设备坐标系 (Portrait 直立面朝自己: +X 右, +Y 上, +Z 朝向屏幕外)
      // 视线向量 -Z 随角速度 ω=(beta, gamma, alpha) 的瞬时角位移：ω × (-Z) = (-gamma)·X_dev + (+beta)·Y_dev
      const bx = rr.beta || 0;   // deg/s around +X_dev
      const gy = rr.gamma || 0;  // deg/s around +Y_dev
      const dDevX = -gy;
      const dDevY = bx;

      // 将设备面内位移旋转到当前屏幕横竖屏方向 (0 / 90 / -90 / 270 / 180)
      const ang = this._screenAngleDeg();
      let dRight = 0, dUp = 0;
      if (ang === 90) {
        // landscape-primary（iPad 逆时针横屏，前置摄像头/顶部在左或上侧）
        dRight = -dDevY;
        dUp = dDevX;
      } else if (ang === -90 || ang === 270) {
        // landscape-secondary（顺时针横屏）
        dRight = dDevY;
        dUp = -dDevX;
      } else if (ang === 180 || ang === -180) {
        dRight = -dDevX;
        dUp = -dDevY;
      } else {
        dRight = dDevX;
        dUp = dDevY;
      }

      // 滤除极微小的手持呼吸底噪（<0.28 deg/s），高速甩枪与微调压枪完整保留
      if (Math.abs(dRight) < 0.28) dRight = 0;
      if (Math.abs(dUp) < 0.28) dUp = 0;
      if (dRight === 0 && dUp === 0) return;

      const invX = this.settings.gyroInvertX ? -1 : 1;
      const invY = this.settings.gyroInvertY ? -1 : 1;
      const sens = +(this.settings.gyroSens ?? 1.35);

      // 累积本帧陀螺仪视角增量（单位：度）
      this.gyroDX += dRight * dt * sens * invX;
      this.gyroDY += -dUp * dt * sens * invY; // mouse.dy 向下为正，故向上抬枪为负 dy
    }, { passive: true });

    // 备用兜底：若个别设备只派发 deviceorientation 无 rotationRate
    window.addEventListener('deviceorientation', (e) => {
      if (this.gyroEventsCount > 0) return;
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const cur = { a: e.alpha, b: e.beta, g: e.gamma };
      if (!this._prevOrient) { this._prevOrient = cur; return; }
      let da = cur.a - this._prevOrient.a;
      if (da > 180) da -= 360; else if (da < -180) da += 360;
      const db = cur.b - this._prevOrient.b;
      const dg = cur.g - this._prevOrient.g;
      this._prevOrient = cur;
      if ((this.settings.gyroMode || 'always') === 'off') return;
      const ang = this._screenAngleDeg();
      const sens = +(this.settings.gyroSens ?? 1.35);
      const dRight = -da;
      const dUp = ang === 90 ? -dg : (ang === -90 || ang === 270) ? dg : db;
      this.gyroDX += dRight * sens * (this.settings.gyroInvertX ? -1 : 1);
      this.gyroDY += -dUp * sens * (this.settings.gyroInvertY ? -1 : 1);
    }, { passive: true });
  }

  _screenAngleDeg() {
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
      return screen.orientation.angle;
    }
    if (typeof window.orientation === 'number') return window.orientation;
    return innerWidth >= innerHeight ? 90 : 0;
  }

  updateGyroPill() {
    const btn = this.el?.gyro;
    if (!btn) return;
    const mode = this.settings.gyroMode || 'always';
    if (!window.isSecureContext && location.protocol === 'http:') {
      btn.textContent = '🎯 启用陀螺仪(HTTPS)';
      btn.className = 't-pill gyro warn';
    } else if (this.gyroNeedsPerm && !this.gyroGranted) {
      btn.textContent = '🎯 点此开启陀螺仪';
      btn.className = 't-pill gyro warn';
    } else if (mode === 'off') {
      btn.textContent = '🎯 陀螺仪: 关';
      btn.className = 't-pill gyro off';
    } else if (mode === 'scope') {
      btn.textContent = '🎯 陀螺仪: 开镜';
      btn.className = 't-pill gyro on';
    } else {
      btn.textContent = '🎯 陀螺仪: 全程';
      btn.className = 't-pill gyro on';
    }
  }

  // 每帧由 main.js 调用：同步 HUD 武器/投掷物/拆下包状态，并输出触控+陀螺仪输入增量
  updateHUDState(game, dt) {
    if (this.jumpPulse > 0) this.jumpPulse = Math.max(0, this.jumpPulse - dt);
    if (this.reloadPulse > 0) this.reloadPulse = Math.max(0, this.reloadPulse - dt);
    if (!this.active || !game?.local) return;

    const me = game.local;
    const E = this.el;

    // 购买按钮高亮
    const canBuy = me.alive && game.canBuy(me);
    E.buy.classList.toggle('ready', canBuy);

    // 武器槽与独立投掷物数量实时同步
    E.pri.textContent = me.inv.primary ? WEAPONS[me.inv.primary.id].name.slice(0, 5) : '主武';
    E.sec.textContent = me.inv.secondary ? WEAPONS[me.inv.secondary.id].name.slice(0, 5) : '副武';
    E.knf.textContent = (WEAPONS[me.knifeId]?.short || '刀').slice(0, 3);
    E.c4.classList.toggle('hidden', !me.inv.c4);

    this.root.querySelectorAll('.tw-slot').forEach(b => {
      const s = b.dataset.slot;
      b.classList.toggle('on', me.slot === s);
      b.classList.toggle('empty', !me.has(s));
    });

    const gList = me.inv.grenades || [];
    const activeNade = me.slot === 'grenade' ? gList[0] : '';
    const syncNade = (btn, ids, label) => {
      let cnt = 0, matchId = '';
      for (const id of gList) if (ids.includes(id)) { cnt++; if (!matchId) matchId = id; }
      btn.textContent = cnt > 1 ? `${label}×${cnt}` : label;
      btn.classList.toggle('empty', cnt === 0);
      btn.classList.toggle('on', cnt > 0 && ids.includes(activeNade));
    };
    syncNade(E.he, ['hegrenade'], '雷');
    syncNade(E.flash, ['flashbang'], '闪');
    syncNade(E.smoke, ['smokegrenade'], '烟');
    syncNade(E.fire, ['molotov', 'incgrenade'], '火');

    // 开镜键文案随当前手持武器自适应
    const w = me.activeWeapon();
    const scopeSpan = E.scope.querySelector('span');
    if (scopeSpan) {
      scopeSpan.textContent = w?.scoped ? (me.zoom ? `镜×${me.zoom}` : '开镜') : w?.slot === 'knife' ? '重刀' : w?.slot === 'grenade' ? '近抛' : '副键';
    }

    // 智能上下文交互键（拆包 > 安包 > 捡枪）
    let ctxMode = '', ctxText = '';
    if (me.alive) {
      if (me.team === 'CT' && game.bomb.state === 'planted' && me.pos.distanceTo(game.bomb.pos) < 74) {
        ctxMode = 'defuse'; ctxText = '拆包';
      } else if (me.team === 'T' && me.inv.c4 && game.phase === 'live' && game.map.inSite(me.pos)) {
        ctxMode = 'plant'; ctxText = '安放C4';
      } else {
        const di = game.lookDropped ? game.lookDropped(me) : -1;
        if (di >= 0 && game.dropped[di]) {
          ctxMode = 'pickup';
          ctxText = '拾取';
        }
      }
    }
    this._ctxMode = ctxMode;
    E.ctx.classList.toggle('hidden', !ctxMode);
    if (ctxMode && E.ctxLbl.textContent !== ctxText) E.ctxLbl.textContent = ctxText;
  }

  // 读取并清空当前帧的陀螺仪角度增量（单位：度）
  consumeGyroDeg(isScoped) {
    const dx = this.gyroDX, dy = this.gyroDY;
    this.gyroDX = 0; this.gyroDY = 0;
    const mode = this.settings.gyroMode || 'always';
    if (mode === 'off') return [0, 0];
    if (mode === 'scope' && !isScoped) return [0, 0];
    return [dx, dy];
  }

  consumeTouchLook() {
    const dx = this.touchDX, dy = this.touchDY;
    this.touchDX = 0; this.touchDY = 0;
    return [dx, dy];
  }
}
