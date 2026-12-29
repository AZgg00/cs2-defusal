// ======================================================================
//  爆破行动 DEFUSAL — 入口：渲染（性能优化版）、输入、相机、菜单、主循环
// ======================================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GameMap, MAPS, C, W, H } from './map.js';
import { World } from './physics.js';
import { Effects, setSmokeCamera } from './effects.js';
import { audio } from './audio.js';
import { Game } from './game.js';
import { HUD } from './hud.js';
import { ViewModel, warmupWorldGunsStep } from './viewmodel.js';
import { skyTexture, warmupSkinsStep } from './textures.js';
import { switchSlot, switchGrenade, inaccuracy } from './weapons.js';
import { WEAPONS, KNIFE_LIST, KNIFE_FINISHES, SKIN_WEAPONS, GUN_SKINS, DEFAULT_WEAPON_SKINS, weaponSkinLabel, normalizeAimWeapons } from './config.js';
import { CharacterModel, rayPlayer } from './characters.js';
import { TouchGyroController, BUILTIN_TOUCH_PRESETS, normalizeTouchLayout, encodeTouchLayout, decodeTouchLayout, detectTouchTablet } from './touch.js';
import { MultiplayerManager, AutoUpdater, drawQrCode } from './net.js';
import { PrivateAssist } from './assist.js';
import { classifyWinGpuRenderer, diagnoseLag, snapVSyncDtMs } from './diag.js';

const DEG = Math.PI / 180;
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uaStr = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
const isTabletDevice = detectTouchTablet();
const isWindows = /Windows/i.test(uaStr);
const isIOSChrome = /CriOS/i.test(uaStr);
const isIOSAltBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(uaStr);
const isStandalonePWA = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true);
const isSafariWebKit = /AppleWebKit/i.test(uaStr) && !/Chrome|CriOS|Firefox|FxiOS|Edg|EdgiOS|OPR|OPiOS/i.test(uaStr);
const allowSoftwarePacer = false;

function detectWinGpuProfile() {
  if (!isWindows) return { tier: 'dgpu', renderer: '' };
  try {
    const cv = document.createElement('canvas');
    cv.width = 1; cv.height = 1;
    const opts = { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false };
    const gl = cv.getContext('webgl2', opts) || cv.getContext('webgl', opts);
    if (!gl) return { tier: 'software', renderer: 'none' };
    let rendererStr = '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    else rendererStr = String(gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { tier: classifyWinGpuRenderer(rendererStr), renderer: rendererStr };
  } catch {
    return { tier: 'igpu', renderer: '' };
  }
}

const winGpu = detectWinGpuProfile();

// ---------------- 设置 ----------------
const DEFAULTS = {
  sens: 1.25, volume: 0.6, voice: true, rawInput: true, wheelJump: false, difficulty: 'normal',
  radarZoom: 0.9, radarRotate: true, name: '你', shadows: true, showFps: true, quality: 'medium',
  resScale: 1.0, autoDrs: false, relayFallback: true,
  aimWeapons: ['pistol', 'rifle', 'sniper'], aimWinRounds: 9,
  touchMode: 'auto', gyroMode: 'always', gyroSpace: 'player', gyroSens: 1.35, gyroSensX: 1.35, gyroSensY: 1.35, gyroInvertX: false, gyroInvertY: false, gyroCal: null,
  touchLayout: null, touchLayoutLibrary: [],
  targetFps: 120, knifeId: 'karambit', knifeFinish: 'fade', characterStyle: 'realistic', perfV2: true, perfV3: true, clarityV1: true, retinaCapV1: true, radarV2: true,
  weaponSkins: { ...DEFAULT_WEAPON_SKINS },
  crosshair: { color: '#4dff50', size: 3, gap: 0, thickness: 2, outline: true, dot: false, dynamic: false, tStyle: false },
};
let settings;
try {
  const saved = JSON.parse(localStorage.getItem('defusal-settings') || '{}');
  // 自动迁移至 120 FPS 高刷锁定与 CS2 原生 Retina 超清物理分辨率（消除低像素比造成的远景模糊）
  if (!saved.perfV3) { saved.quality = 'medium'; saved.targetFps = 120; saved.perfV2 = true; saved.perfV3 = true; }
  if (!saved.clarityV1) { saved.resScale = 1.0; saved.autoDrs = false; saved.clarityV1 = true; }
  if (!saved.radarV2) { saved.radarZoom = 0.9; saved.radarV2 = true; }
  const legacyGyro = Number.isFinite(+saved.gyroSens) ? +saved.gyroSens : 1.35;
  if (saved.gyroSensX === undefined || saved.gyroSensX === null || !Number.isFinite(+saved.gyroSensX)) saved.gyroSensX = legacyGyro;
  if (saved.gyroSensY === undefined || saved.gyroSensY === null || !Number.isFinite(+saved.gyroSensY)) saved.gyroSensY = legacyGyro;
  if (isTabletDevice && !saved.ipadPerfV1) {
    if ((saved.resScale ?? 1.0) >= 0.99) saved.resScale = 0.85;
    saved.autoDrs = true;
    saved.ipadPerfV1 = true;
  }
  if (isWindows && !saved.winPerfV1) {
    saved.autoDrs = true;
    if (winGpu.tier === 'software') {
      saved.quality = 'low';
      saved.shadows = false;
      saved.resScale = 0.75;
    } else if (winGpu.tier === 'igpu' && nativeDeviceDpr() > 1.25) {
      saved.resScale = Math.min(saved.resScale ?? 1.0, Math.max(0.75, +(1.25 / nativeDeviceDpr()).toFixed(2)));
    }
    saved.winPerfV1 = true;
  }
  if (!saved.retinaCapV1) {
    if (!isWindows && nativeDeviceDpr() >= 1.8 && (saved.resScale ?? 1.0) > 1.01) {
      saved.resScale = 1.0;
    }
    saved.retinaCapV1 = true;
  }
  settings = { ...DEFAULTS, ...saved };
  settings.aimWeapons = normalizeAimWeapons(saved.aimWeapons);
  settings.aimWinRounds = Math.max(1, Math.min(30, Math.floor(Number(saved.aimWinRounds) || 9)));
  settings.weaponSkins = { ...DEFAULT_WEAPON_SKINS, ...(saved.weaponSkins || {}) };
  settings.crosshair = { ...DEFAULTS.crosshair, ...(saved.crosshair || {}) };
  settings.touchLayout = normalizeTouchLayout(saved.touchLayout);
  settings.touchLayoutLibrary = Array.isArray(saved.touchLayoutLibrary)
    ? saved.touchLayoutLibrary
        .filter(e => e && typeof e.name === 'string' && typeof e.code === 'string' && decodeTouchLayout(e.code))
        .slice(0, 50)
        .map(e => ({ id: String(e.id || Date.now()), name: e.name.trim().slice(0, 24) || '未命名方案', code: e.code.replace(/\s+/g, ''), createdAt: Number(e.createdAt) || Date.now() }))
    : [];
} catch { settings = structuredClone(DEFAULTS); settings.touchLayout = normalizeTouchLayout(null); }
const saveSettings = () => {
  try { localStorage.setItem('defusal-settings', JSON.stringify(settings)); }
  catch (err) { console.warn('[DEFUSAL] saveSettings failed:', err); }
};
async function copyText(str) {
  try { await navigator.clipboard.writeText(str); return true; } catch { }
  try {
    const ta = document.createElement('textarea');
    ta.value = str; ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch { return false; }
}
function saveLayoutToLibrary(name, codeOrLayout) {
  let code = '';
  if (typeof codeOrLayout === 'string') {
    const dec = decodeTouchLayout(codeOrLayout);
    if (!dec) return { ok: false, msg: '⚠ 键位码无效' };
    code = encodeTouchLayout(dec);
  } else {
    code = encodeTouchLayout(codeOrLayout);
  }
  const cleanName = String(name || '').trim().slice(0, 24) || `自定义方案 ${settings.touchLayoutLibrary.length + 1}`;
  const entry = { id: 'tl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: cleanName, code, createdAt: Date.now() };
  settings.touchLayoutLibrary = [entry, ...settings.touchLayoutLibrary].slice(0, 50);
  saveSettings();
  return { ok: true, msg: `✅ 已将「${cleanName}」保存到键位码库`, entry };
}

// ---------------- 渲染器 ----------------
const canvas = document.getElementById('game');
const wantAA = !isWindows || (winGpu.tier === 'dgpu') || (winGpu.tier === 'igpu' && nativeDeviceDpr() < 1.5);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: wantAA, powerPreference: 'high-performance', stencil: false });
const glCtx = renderer.getContext();
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = settings.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.autoClear = false;

const scene = new THREE.Scene();
// CS2 Source 2 级通透视距：整个可交战视距（0~4600 单位，含 A 大道大坑到包点、中门对狙）零雾化不发灰，仅远景天际线柔和衔接
scene.fog = new THREE.Fog(0xe4ecf4, 8500, 16000);
const BASE_VFOV = 73.74;
const camera = new THREE.PerspectiveCamera(BASE_VFOV, innerWidth / innerHeight, 2, 16500);
camera.rotation.order = 'YXZ';

// 分图写实天空盒与 PMREM 环境反射缓存（支持 dust2/mirage/nuke/ancient/inferno 独立天空与曝光）
const _skyPresets = new Map();
function getSkyPreset(preset = 'dust2') {
  const key = ['dust2', 'mirage', 'nuke', 'ancient', 'inferno'].includes(preset) ? preset : 'dust2';
  let entry = _skyPresets.get(key);
  if (entry) return entry;
  const tex = skyTexture(key);
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide })));
  const envTex = pm.fromScene(envScene, 0.03).texture;
  pm.dispose();
  entry = { tex, envTex };
  _skyPresets.set(key, entry);
  return entry;
}
const bootSky = getSkyPreset('dust2');
const skyTex = bootSky.tex;
const sky = new THREE.Mesh(new THREE.SphereGeometry(12000, 32, 16), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
scene.add(sky);
let sceneEnvTex = bootSky.envTex;
let _curSkyPreset = 'dust2';
scene.environmentIntensity = 0.42;
// 光照：CS2 沙漠正午立体阳光对比（均衡/高画质启用天空 IBL 环境反射，保持背阴面层次与金属真实高光）
const hemiLight = new THREE.HemisphereLight(0x9bc4f0, 0x9b7e58, 0.78);
scene.add(hemiLight);
const sun = new THREE.DirectionalLight(0xfff1d6, 3.75);
const CENTER = new THREE.Vector3(W * C / 2, 0, H * C / 2);
sun.position.copy(CENTER).add(new THREE.Vector3(-1500, 3800, 1700));
sun.target.position.copy(CENTER);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -2380; sc.right = 2380; sc.top = 2380; sc.bottom = -2380; sc.near = 200; sc.far = 8200;
sun.shadow.bias = -0.00035; sun.shadow.normalBias = 1.6;
scene.add(sun); scene.add(sun.target);
const fillLight = new THREE.DirectionalLight(0xffe9cf, 0);
fillLight.position.copy(CENTER).add(new THREE.Vector3(1400, 1800, -1600));
fillLight.target.position.copy(CENTER);
fillLight.castShadow = false;
scene.add(fillLight); scene.add(fillLight.target);

function applyMapLighting(targetMap, hasEnv) {
  const lh = targetMap?.lightingHint;
  const preset = lh?.skyPreset || targetMap?.skyPreset || (targetMap?.id === 'sandline' ? 'dust2' : (['mirage', 'nuke', 'ancient', 'inferno'].includes(targetMap?.id) ? targetMap.id : 'dust2'));
  const skyObj = getSkyPreset(preset);
  if (_curSkyPreset !== preset) {
    _curSkyPreset = preset;
    sky.material.map = skyObj.tex;
    sky.material.needsUpdate = true;
  }
  sceneEnvTex = skyObj.envTex;
  if (hasEnv) {
    scene.environment = skyObj.envTex;
    scene.environmentIntensity = lh?.envIntensity ?? (lh ? 0.42 : 0.55);
  }
  if (!lh) {
    renderer.toneMappingExposure = 1.06;
    sun.color.setHex(0xfff1d6);
    sun.intensity = 3.75;
    if (scene.fog) { scene.fog.color.setHex(0xe4ecf4); scene.fog.near = 8500; scene.fog.far = 16000; }
    if (hasEnv) {
      hemiLight.color.setHex(0x9bc4f0);
      hemiLight.groundColor.setHex(0x9b7e58);
      hemiLight.intensity = 0.78;
      fillLight.color.setHex(0xffe9cf);
      fillLight.intensity = 0;
    } else {
      hemiLight.color.setHex(0xc8def8);
      hemiLight.groundColor.setHex(0xd2b48a);
      hemiLight.intensity = 0.90;
      fillLight.color.setHex(0xffe9cf);
      fillLight.intensity = 0.35;
    }
    return;
  }
  renderer.toneMappingExposure = lh.exposure ?? 0.92;
  sun.color.setHex(lh.sunColor ?? 0xffe4bc);
  sun.intensity = lh.sunIntensity ?? 2.45;
  hemiLight.color.setHex(lh.hemiSky ?? 0x86aad0);
  hemiLight.groundColor.setHex(lh.hemiGround ?? 0x76624a);
  const baseHemi = lh.hemiIntensity ?? 0.58;
  hemiLight.intensity = hasEnv ? baseHemi : +(baseHemi * 1.06).toFixed(3);
  fillLight.color.setHex(lh.fillColor ?? 0xd8c4a6);
  const baseFill = lh.fillIntensity ?? 0.18;
  fillLight.intensity = hasEnv ? +(baseFill * 0.85).toFixed(3) : baseFill;
  if (scene.fog) {
    scene.fog.color.setHex(lh.fogColor ?? 0xc0b096);
    scene.fog.near = lh.fogNear ?? 8500;
    scene.fog.far = lh.fogFar ?? 16000;
  }
}

function syncMapLightBounds(targetMap) {
  const wW = targetMap.worldW || targetMap.W * (targetMap.C || C);
  const wH = targetMap.worldH || targetMap.H * (targetMap.C || C);
  const cY = targetMap.centerY || 0;
  CENTER.set(wW / 2, cY, wH / 2);
  const sunOff = targetMap.lightingHint?.sunOffset || [-1500, 3800, 1700];
  sun.position.copy(CENTER).add(new THREE.Vector3(sunOff[0], sunOff[1], sunOff[2]));
  sun.target.position.copy(CENTER);
  fillLight.position.copy(CENTER).add(new THREE.Vector3(1400, 1800, -1600));
  fillLight.target.position.copy(CENTER);
  const maxSpan = Math.max(wW, wH);
  const half = targetMap.id === 'redline' ? 1500 : Math.max(2380, Math.round(maxSpan * 0.54));
  sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
  sc.far = Math.max(8200, Math.round(maxSpan * 1.45));
  sc.updateProjectionMatrix();
}

// ---------------- 世界 ----------------
let map = new GameMap('sandline');
const world = new World();
map.build(scene, world);
syncMapLightBounds(map);
const effects = new Effects(scene);
const vm = new ViewModel();
vm.initEnv(renderer, skyTex, sceneEnvTex);
const game = new Game({ scene, world, map, effects, audio, hud: null });
const hud = new HUD(game, settings);
hud.audio = audio;
hud.onSaveSettings = saveSettings;
game.botLearner?.setEnabled(true);
game.hud = hud;
game.vm = vm;

function loadMap(mapId = 'sandline') {
  const targetId = MAPS[mapId] ? mapId : 'sandline';
  if (map && map.id === targetId) return;
  map?.dispose?.(scene);
  world.clear();
  map = new GameMap(targetId);
  map.build(scene, world);
  game.map = map;
  syncMapLightBounds(map);
  fillLight.position.copy(CENTER).add(new THREE.Vector3(1400, 1800, -1600));
  applyMapLighting(map, scene.environment != null);
  hud.radarImg = null;
  hud._radarMapId = '';
  hud.overviewImg = null;
  hud._overviewMapId = '';
  menuShadowRendered = false;
  renderer.shadowMap.needsUpdate = true;
}
game.onLoadMap = loadMap;

const _muzOut = new THREE.Vector3(), _muzLocal = new THREE.Vector3();
game.getLocalMuzzle = () => {
  const fp = game.fpPlayer() || game.local;
  if (!vm.gun || camera.fov < 50) {
    fp.eyePos(_muzOut);
    _muzOut.y -= 6;
    return _muzOut;
  }
  _muzLocal.copy(vm.gun.muzzle);
  vm.gun.group.localToWorld(_muzLocal);
  _muzLocal.applyQuaternion(camera.quaternion);
  return _muzOut.copy(camera.position).add(_muzLocal);
};
function resize() {
  const ar = settings.aspectRatio || 'native';
  let w = innerWidth, h = innerHeight;
  if (ar === '4:3') w = h * (4/3);
  else if (ar === '16:9') w = h * (16/9);
  else if (ar === '16:10') w = h * (16/10);
  w = Math.round(w); h = Math.round(h);

  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  vm.camera.aspect = camera.aspect; vm.camera.updateProjectionMatrix();
  if (composer) {
    const pr = renderer.getPixelRatio();
    composer.setSize(w, h);
    gtao?.setSize(Math.max(1, Math.floor(w * pr * 0.5)), Math.max(1, Math.floor(h * pr * 0.5)));
  }
}

// ---------------- 后期处理与高刷分辨率策略 ----------------
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, contrast: { value: 1.07 }, saturation: { value: 0.93 }, vignette: { value: 0.28 }, warm: { value: 0.02 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float contrast, saturation, vignette, warm; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299,0.587,0.114));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      c.rgb = (c.rgb - 0.5) * contrast + 0.5;
      c.rgb += vec3(warm, warm*0.4, -warm);
      vec2 d = vUv - 0.5; c.rgb *= 1.0 - dot(d,d) * vignette * 1.6;
      gl_FragColor = vec4(clamp(c.rgb,0.0,1.0), 1.0); }`,
};
let composer = null, gtao = null, shadowInterval = 3, baseDpr = 1, drsScale = 1;
let menuShadowRendered = false, _lastDrawCalls = 0, _lastTris = 0;
function nativeDeviceDpr() {
  return Math.min(3, Math.max(1, window.devicePixelRatio || 1));
}
function computeTargetDpr() {
  const scale = Math.max(0.5, Math.min(1.25, +(settings.resScale ?? 1.0)));
  return +(nativeDeviceDpr() * scale).toFixed(3);
}
function renderedResolutionText() {
  const pr = renderer.getPixelRatio();
  const pct = Math.round((settings.resScale ?? 1.0) * 100);
  const ar = settings.aspectRatio || 'native';
  let w = innerWidth, h = innerHeight;
  if (ar === '4:3') w = h * (4/3);
  else if (ar === '16:9') w = h * (16/9);
  else if (ar === '16:10') w = h * (16/10);
  w = Math.round(w); h = Math.round(h);
  return `${Math.round(w * pr)} × ${Math.round(h * pr)} (${pct}%)`;
}
function applyDpr() {
  baseDpr = computeTargetDpr();
  renderer.setPixelRatio(Math.max(0.5, +(baseDpr * drsScale).toFixed(3)));
  resize();
}
function setupQuality() {
  const q = settings.quality;
  drsScale = 1;
  baseDpr = computeTargetDpr();
  renderer.setPixelRatio(baseDpr);
  // 高画质启用全场景 PMREM 环境反射；均衡/竞技档使用精确亮度匹配的亮色调半球光 + 反向无阴影补光替代全屏逐像素 PMREM 采样，
  // 节省 ~40–45% 片段着色开销且保持与高画质一致的通透亮度（第一人称武器/刀具 vm.scene 始终保留完整 IBL 金属反射）
  const wantEnv = (q === 'high' && (!isWindows || winGpu.tier !== 'software')) ? sceneEnvTex : null;
  if (scene.environment !== wantEnv) {
    scene.environment = wantEnv;
  }
  if (wantEnv) {
    hemiLight.color.setHex(0x9bc4f0);
    hemiLight.groundColor.setHex(0x9b7e58);
    hemiLight.intensity = 0.78;
    fillLight.intensity = 0;
  } else {
    hemiLight.color.setHex(0xc8def8);
    hemiLight.groundColor.setHex(0xd2b48a);
    hemiLight.intensity = 0.90;
    fillLight.intensity = 0.35;
  }
  if (map?.lightingHint) applyMapLighting(map, !!wantEnv);
  const wantShadowType = isWindows
    ? ((q === 'high' && winGpu.tier === 'dgpu') ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap)
    : isTabletDevice
      ? (q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap)
      : (q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap);
  if (renderer.shadowMap.type !== wantShadowType) {
    renderer.shadowMap.type = wantShadowType;
    scene.traverse(o => {
      if (!o.material) return;
      if (Array.isArray(o.material)) o.material.forEach(m => { if (m) m.needsUpdate = true; });
      else o.material.needsUpdate = true;
    });
  }
  // iPad 移动端阴影降频+降滤波采样；Windows Chrome 按 GPU 档位控频；Mac 桌面版保持逐帧软阴影
  shadowInterval = isTabletDevice ? (q === 'low' ? 3 : 2) : (q === 'low' ? 2 : 1);
  const smSize = isWindows
    ? (winGpu.tier === 'software' ? 1024
      : winGpu.tier === 'igpu' ? (q === 'low' ? 1024 : q === 'medium' ? 1536 : 2048)
      : (q === 'low' ? 1024 : q === 'medium' ? 2048 : 3072))
    : isTabletDevice
      ? (q === 'low' ? 1024 : q === 'medium' ? 1536 : 2048)
      : (q === 'low' ? 1024 : q === 'medium' ? 2048 : 3072);
  if (sun.shadow.mapSize.x !== smSize) {
    sun.shadow.mapSize.set(smSize, smSize);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  renderer.shadowMap.needsUpdate = true;
  menuShadowRendered = false;
  // 全画质档位统一采用原生硬件 MSAA 前向直出渲染，彻底摒弃半分辨率 GTAO 噪点颗粒与离屏 FBO 模糊
  if (composer) { composer.dispose?.(); composer = null; gtao = null; }
  resize();
}
addEventListener('resize', resize); setupQuality();

// 启动期预编译场景及主力步枪/手枪/刀具着色器（消除 Windows D3D11 首次切枪/对枪掉帧），其余红皮/枪模在后台空闲分帧预热
vm.setTeam('CT');
const _warmCT = new CharacterModel('CT', 'realistic'); _warmCT.setWeapon('m4a4', 'vanilla'); scene.add(_warmCT.root);
const _warmT = new CharacterModel('T', 'realistic'); _warmT.setWeapon('ak47', 'vanilla'); scene.add(_warmT.root);
effects.warmupForCompile();
renderer.compile(scene, camera);
for (const wId of ['m4a4', 'usp', 'karambit', 'ak47']) {
  vm.setWeapon(wId, false, 'vanilla');
  renderer.compile(vm.scene, vm.camera);
}
effects.endWarmup();
scene.remove(_warmCT.root); _warmCT.dispose();
scene.remove(_warmT.root); _warmT.dispose();
document.getElementById('loading').remove();

// ---------------- 输入 ----------------
const keys = new Set();
const mouse = { left: false, right: false, dx: 0, dy: 0 };
let view = {
  yaw: 0, pitch: 0, spectating: null, specIdx: 0,
  specMode: 'first', // 'first' | 'third' | 'free'
  specXray: false,
  chaseYaw: 0, chasePitch: -0.22, chaseDist: 108,
  freePos: new THREE.Vector3(), freeYaw: 0, freePitch: -0.25,
};
let state = 'menu'; // menu | playing | paused
let locked = false;
const cmd = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0, attack: false, attack2: false, reload: false, use: false };
let wheelJumpT = 0;

const uiModalOpen = () => hud.buyOpen || hud.knifeOpen || privAssist.isOpen();
const isNativeApp = () => !!window.__nativeHost?.isNative;
let nativePaused = false;
const isDocHidden = () => isNativeApp() ? nativePaused : document.hidden;

function requestLock() {
  if (touchCtl?.active) { locked = true; updateClickHint(); return; }
  if (locked) return;
  if (isNativeApp()) {
    window.__nativeHost.setLock(true);
    return;
  }
  try {
    const p = canvas.requestPointerLock(settings.rawInput ? { unadjustedMovement: true } : undefined);
    if (p && p.catch) p.catch(() => canvas.requestPointerLock());
  } catch { canvas.requestPointerLock(); }
}
function exitLock() {
  if (touchCtl?.active) { locked = false; return; }
  if (isNativeApp()) {
    window.__nativeHost.setLock(false);
    return;
  }
  if (document.pointerLockElement) document.exitPointerLock();
}
hud.onCloseKnives = () => { hud.toggleKnives(false); requestLock(); };
hud.onCloseBuy = () => { hud.toggleBuy(false); requestLock(); };
hud.onModalChange = () => syncTouchUI();

// ---------------- iPad 触屏 + 陀螺仪 & 低延迟联机 & 自动热更新初始化 ----------------
let renderLobbyIfOpen = null;
const privAssist = new PrivateAssist({
  onPanelToggle: (open) => {
    if (open && locked) exitLock();
    syncTouchUI();
  },
});
game.privAssist = privAssist;

const touchCtl = new TouchGyroController({
  settings,
  saveSettings,
  onAction: (type, payload) => {
    const me = game.local;
    switch (type) {
      case 'audioInit': audio.init(); break;
      case 'tapLook':
        if (me && !me.alive && view.specMode === 'first') cycleSpectate(1);
        break;
      case 'specPrev':
        if (me && !me.alive) cycleSpectate(-1);
        break;
      case 'specNext':
        if (me && !me.alive) cycleSpectate(1);
        break;
      case 'specMode':
        if (me && !me.alive) cycleSpecMode();
        break;
      case 'specXray':
        if (me && !me.alive) toggleSpecXray();
        break;
      case 'slot':
        if (me?.alive && (game.requestSlot ? game.requestSlot(me, payload) : switchSlot(game, me, payload))) hud.showSlots();
        break;
      case 'nade':
        if (me?.alive && (game.requestGrenade ? game.requestGrenade(me, payload) : switchGrenade(game, me, payload))) hud.showSlots();
        break;
      case 'drop':
        if (me?.alive) { if (game.requestDrop) game.requestDrop(me); else game.dropActive(me); hud.showSlots(); }
        break;
      case 'inspect':
        if (me?.alive) { vm.inspect(); game.playKnifeInspect(me); }
        else if (view.specMode === 'first' && view.spectating) { vm.inspect(); game.playKnifeInspect(view.spectating); }
        break;
      case 'use':
        if (me?.alive) { if (game.requestUse) game.requestUse(me); else game.useKey(me); }
        break;
      case 'buy':
        if (game.map?.mode === 'aim') {
          if (hud.knifeOpen) hud.toggleKnives(false);
          else hud.toggleKnives(true);
        } else if (hud.buyOpen) hud.toggleBuy(false);
        else { hud.toggleKnives(false); hud.toggleBuy(true); }
        break;
      case 'armory':
        if (hud.knifeOpen) hud.toggleKnives(false);
        else { hud.toggleBuy(false); hud.toggleKnives(true); }
        break;
      case 'map':
        hud.toggleMap();
        break;
      case 'scoreboard':
        hud.toggleBoard(!!payload);
        break;
      case 'pause':
        if (state === 'playing') openPause();
        else if (state === 'paused') resume();
        break;
      case 'toast':
        hud.message(String(payload || ''), 1.5);
        break;
      case 'needHttpsForGyro': {
        const hostIp = location.hostname || '127.0.0.1';
        const httpsTarget = `https://${hostIp}:5443`;
        if (confirm(`iPadOS 要求 HTTPS 安全连接才能启用物理陀螺仪。\n是否立即跳转到加密通道 ${httpsTarget} ？\n（首次进入点“显示详细信息 → 访问此网站”即可）`)) {
          location.href = httpsTarget;
        }
        break;
      }
    }
  },
});

const updater = new AutoUpdater({ getState: () => state });

const reconnEl = document.createElement('div');
reconnEl.className = 'net-reconn hidden';
reconnEl.innerHTML = `<span class="nr-msg">连接中断，正在自动重连…</span><div class="nr-acts"><button type="button" class="nr-retry" id="nr-retry">立即重试</button><button type="button" class="nr-cancel" id="nr-cancel">退出对局</button></div>`;
document.body.appendChild(reconnEl);
reconnEl.querySelector('#nr-retry').onclick = () => netMgr.retryReconnectNow();
reconnEl.querySelector('#nr-cancel').onclick = () => { reconnEl.classList.add('hidden'); netMgr.cancelReconnect(); mainMenu(); };

const netMgr = new MultiplayerManager({
  game,
  settings,
  isTablet: touchCtl.isTabletDevice,
  onRoomUpdate: () => {
    if (menuTouchActive) { pendingLobbyDraw = true; return; }
    renderLobbyIfOpen?.();
  },
  onMatchStart: () => { reconnEl.classList.add('hidden'); enterPlayingUI(); },
  onMatchStop: (reason) => {
    reconnEl.classList.add('hidden');
    if (!reason && netMgr.connected && netMgr.room) {
      returnToLobby();
    } else if (state !== 'menu') {
      mainMenu();
      if (reason) setTimeout(() => alert(reason), 50);
    } else {
      renderLobbyIfOpen?.();
    }
  },
  onHostMigrated: () => {
    reconnEl.classList.add('hidden');
    syncBgHostTicker();
    renderLobbyIfOpen?.();
  },
  onReconnectState: (st) => {
    if (st?.active) {
      const msgEl = reconnEl.querySelector('.nr-msg');
      if (msgEl) msgEl.textContent = st.message || `连接中断，正在自动重连房间 [${st.roomCode}]…`;
      reconnEl.classList.remove('hidden');
      if (locked) exitLock();
    } else {
      reconnEl.classList.add('hidden');
    }
  },
  onVersion: (v) => updater.observeVersion(v),
});

window.__onNativeLockChange = (on) => {
  const wasLocked = locked;
  locked = !!on;
  if (!locked) { mouse.left = false; mouse.right = false; keys.clear(); }
  if (wasLocked && !locked && state === 'playing' && !uiModalOpen() && game.phase !== 'gameover') openPause();
  updateClickHint();
};
window.__onNativeMouse = (dx, dy) => {
  if (!locked || state !== 'playing') return;
  mouse.dx += dx; mouse.dy += dy;
};
window.__onNativeMouseBtn = (btn, down) => {
  audio.init();
  if (down) {
    if (state === 'playing' && !locked && !uiModalOpen()) { requestLock(); return; }
    if (!locked) return;
    if (btn === 0) mouse.left = true;
    if (btn === 2) mouse.right = true;
    if (!game.local?.alive && (btn === 0 || btn === 2)) cycleSpectate(btn === 0 ? 1 : -1);
  } else {
    if (btn === 0) mouse.left = false;
    if (btn === 2) mouse.right = false;
  }
};
window.__onNativePauseRender = (paused) => {
  nativePaused = !!paused;
  syncBgHostTicker();
  if (!nativePaused) restartLoop();
};

document.addEventListener('pointerlockchange', () => {
  if (isNativeApp() || touchCtl.active) return;
  locked = document.pointerLockElement === canvas;
  if (!locked && state === 'playing' && !uiModalOpen() && game.phase !== 'gameover') openPause();
  updateClickHint();
});
canvas.addEventListener('mousedown', e => {
  audio.init();
  if (state === 'playing' && !locked && !uiModalOpen()) { requestLock(); return; }
  if (!locked) return;
  if (e.button === 0) mouse.left = true;
  if (e.button === 2) mouse.right = true;
  if (!game.local.alive && view.specMode !== 'free' && (e.button === 0 || e.button === 2)) cycleSpectate(e.button === 0 ? 1 : -1);
});
addEventListener('mouseup', e => { if (e.button === 0) mouse.left = false; if (e.button === 2) mouse.right = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  if (isNativeApp() || !locked || state !== 'playing') return;
  const dx = e.movementX, dy = e.movementY;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) > 450 || Math.abs(dy) > 450) return;
  mouse.dx += dx; mouse.dy += dy;
}, { passive: true });
addEventListener('wheel', e => {
  if (!locked || state !== 'playing') return;
  if (!game.local?.alive && view.specMode === 'third') {
    view.chaseDist = Math.max(70, Math.min(190, view.chaseDist + Math.sign(e.deltaY) * 14));
    return;
  }
  if (settings.wheelJump) { wheelJumpT = 0.05; return; }
  cycleWeapon(e.deltaY > 0 ? 1 : -1);
}, { passive: true });

// ---------------- 自定义按键（含投掷物独立绑键 + 左上角雷达倍率快捷键）----------------
const KEY_ACTIONS = [
  ['forward', '前进', ['KeyW']], ['back', '后退', ['KeyS']], ['left', '向左', ['KeyA']], ['right', '向右', ['KeyD']],
  ['jump', '跳跃', ['Space']], ['duck', '下蹲', ['ControlLeft', 'KeyC']], ['walk', '静步', ['ShiftLeft']],
  ['reload', '换弹', ['KeyR']], ['use', '安放 C4 / 拆弹 / 拾取', ['KeyE']], ['drop', '丢弃武器', ['KeyG']], ['inspect', '检视武器', ['KeyF']],
  ['lastWeapon', '上一把武器', ['KeyQ']],
  ['slot1', '主武器', ['Digit1']], ['slot2', '副武器', ['Digit2']], ['slot3', '刀', ['Digit3']],
  ['slot4', '投掷物（循环）', ['Digit4']], ['slot5', 'C4 炸弹', ['Digit5']],
  ['nadeHe', '高爆手雷（直切）', ['Digit6']],
  ['nadeFlash', '闪光弹（直切）', ['Digit7', 'KeyV']],
  ['nadeSmoke', '烟雾弹（直切）', ['Digit8', 'KeyX']],
  ['nadeFire', '燃烧瓶 / 燃烧弹（直切）', ['Digit9', 'KeyZ']],
  ['radarOut', '左上角雷达缩小', ['BracketLeft', 'Minus']],
  ['radarIn', '左上角雷达放大', ['BracketRight', 'Equal']],
  ['buy', '购买菜单', ['KeyB']], ['armory', '红皮 / 刀具库', ['KeyK']], ['scoreboard', '计分板 + 全图雷达（按住）', ['Tab']], ['map', '大地图（开/关）', ['KeyM']],
];
const DEFAULT_KEYS = Object.fromEntries(KEY_ACTIONS.map(([a, , k]) => [a, [...k]]));
function loadKeys() {
  const k = {};
  for (const [a] of KEY_ACTIONS) {
    const v = settings.keys?.[a];
    k[a] = Array.isArray(v) ? v.slice(0, 2) : [...DEFAULT_KEYS[a]];
  }
  settings.keys = k;
}
loadKeys();
const SLOT_OF = { slot1: 'primary', slot2: 'secondary', slot3: 'knife', slot4: 'grenade', slot5: 'c4' };
const NADE_OF = { nadeHe: 'he', nadeFlash: 'flash', nadeSmoke: 'smoke', nadeFire: 'fire' };
const actionOf = (code) => { for (const [a] of KEY_ACTIONS) if (settings.keys[a]?.includes(code)) return a; return null; };
const held = (a) => { const b = settings.keys[a]; return !!b && b.some(c => keys.has(c)); };
function keyLabel(code) {
  if (!code) return '—';
  const map = { Space: '空格', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', AltLeft: '左 Alt', AltRight: '右 Alt', MetaLeft: '左 ⌘', MetaRight: '右 ⌘', Tab: 'Tab', CapsLock: 'Caps', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: '回车' };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return '小键盘 ' + code.slice(6);
  return code;
}
let keyCapture = null; // 设置页正在等待录入的按键

addEventListener('keydown', e => {
  if (keyCapture) {
    e.preventDefault(); e.stopImmediatePropagation();
    keyCapture(e.code);
    return;
  }
  if (privAssist.handleKeyDown(e)) return;
  const activeTag = document.activeElement?.tagName || '';
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(activeTag)) {
    if (e.code === 'Escape') document.activeElement.blur();
    return;
  }
  if (e.code === 'Tab' || e.code === 'Escape') e.preventDefault();
  // 游戏内按键一律标记为已处理（不在输入框、非 ⌘ 快捷键），避免桌面版 WebView 把按键交还系统触发“咚”提示音
  if (!e.metaKey) e.preventDefault();
  if (touchCtl.editing) { if (e.code === 'Escape') touchCtl.closeEditor(false); return; }
  if (state !== 'playing') { if (e.code === 'Escape' && state === 'paused') resume(); return; }
  const act = actionOf(e.code);
  const isMove = act === 'forward' || act === 'back' || act === 'left' || act === 'right';
  if (e.repeat && !isMove) { keys.add(e.code); return; }
  keys.add(e.code);
  const me = game.local;
  if (hud.knifeOpen) {
    if (act === 'armory' || e.code === 'Escape') { hud.toggleKnives(false); requestLock(); return; }
    if (act === 'buy') { hud.toggleKnives(false); if (!hud.toggleBuy(true)) requestLock(); return; }
    if (act === 'inspect') { vm.drawT = 1; vm.inspect(); game.playKnifeInspect(me); return; }
    const m = e.code.match(/^Digit(\d)$/); if (m) { hud.knifeKey(+m[1]); return; }
    return;
  }
  if (hud.buyOpen) {
    if (act === 'buy' || e.code === 'Escape') { hud.toggleBuy(false); requestLock(); return; }
    if (act === 'armory') { hud.toggleBuy(false); hud.toggleKnives(true); return; }
    const m = e.code.match(/^Digit(\d)$/); if (m) { hud.buyKey(+m[1]); return; }
    return;
  }
  if (e.code === 'F11' && isNativeApp()) { e.preventDefault(); window.__nativeHost.toggleFullscreen?.(); return; }
  if (e.code === 'Escape') { if (hud.mapOpen) { hud.toggleMap(false); return; } exitLock(); openPause(); return; }
  if (act === 'buy') { if (hud.toggleBuy(true)) exitLock(); return; }
  if (act === 'armory') { hud.toggleKnives(true); exitLock(); return; }
  if (act === 'scoreboard') { hud.toggleBoard(true); return; }
  if (act === 'map') { hud.toggleMap(); return; }
  if (act === 'radarOut') { hud.adjustRadarZoom(-0.15); return; }
  if (act === 'radarIn') { hud.adjustRadarZoom(0.15); return; }
  if (!me.alive) {
    if (e.code === 'Space') { cycleSpecMode(); return; }
    if (e.code === 'KeyX') { toggleSpecXray(); return; }
    if (/^Digit[0-9]$/.test(e.code)) {
      const n = e.code === 'Digit0' ? 9 : (+e.code[5] - 1);
      selectSpectateIndex(n);
      return;
    }
    if (e.code === 'ArrowRight' || (view.specMode !== 'free' && act === 'right')) cycleSpectate(1);
    else if (e.code === 'ArrowLeft' || (view.specMode !== 'free' && act === 'left')) cycleSpectate(-1);
    else if (act === 'inspect' && view.specMode === 'first' && view.spectating) { vm.inspect(); game.playKnifeInspect(view.spectating); }
    return;
  }
  if (SLOT_OF[act]) { if (game.requestSlot ? game.requestSlot(me, SLOT_OF[act]) : switchSlot(game, me, SLOT_OF[act])) hud.showSlots(); }
  if (NADE_OF[act]) { if (game.requestGrenade ? game.requestGrenade(me, NADE_OF[act]) : switchGrenade(game, me, NADE_OF[act])) hud.showSlots(); }
  if (act === 'lastWeapon') { if (me.lastSlot && me.has(me.lastSlot) && (game.requestSlot ? game.requestSlot(me, me.lastSlot) : switchSlot(game, me, me.lastSlot))) hud.showSlots(); }
  if (act === 'drop') { if (game.requestDrop) game.requestDrop(me); else game.dropActive(me); hud.showSlots(); }
  if (act === 'inspect') { vm.inspect(); game.playKnifeInspect(me); }
  if (act === 'use') { if (game.requestUse) game.requestUse(me); else game.useKey(me); }
});
addEventListener('keyup', e => {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
  if (!e.metaKey) e.preventDefault();
  keys.delete(e.code);
  if (settings.keys.scoreboard?.includes(e.code) && game.phase !== 'gameover') hud.toggleBoard(false);
});
addEventListener('blur', () => { keys.clear(); mouse.left = mouse.right = false; });

function cycleWeapon(dir) {
  const me = game.local; if (!me.alive) return;
  const order = ['primary', 'secondary', 'knife', 'grenade', 'c4'].filter(s => me.has(s));
  let i = order.indexOf(me.slot);
  i = (i + dir + order.length) % order.length;
  if (game.requestSlot ? game.requestSlot(me, order[i]) : switchSlot(game, me, order[i])) hud.showSlots();
}

function canSpecEnemies() {
  const me = game.local;
  return !!me && (me.team === 'SPEC' || game.netRole === 'offline');
}

function canFreeSpectate() {
  const me = game.local;
  return !!me && (me.team === 'SPEC' || game.netRole === 'offline');
}

let _lastSpecLockTipAt = 0;

function specList() {
  const all = canSpecEnemies();
  const myTeam = game.local?.team;
  return game.players
    .filter(p => p.alive && (p.team === 'CT' || p.team === 'T') && (all || p.team === myTeam))
    .sort((a, b) => (a.team === b.team ? a.id - b.id : (a.team === 'CT' ? -1 : 1)));
}

function restoreLastSpecModel() {
  if (_lastSpec && _lastSpec.model && _lastSpec.alive) _lastSpec.model.root.visible = true;
  _lastSpec = null;
}

function cycleSpectate(dir) {
  const list = specList();
  if (!list.length) { restoreLastSpecModel(); view.spectating = null; game.spectating = null; return; }
  if (view.specMode === 'free') { view.specMode = 'first'; game.specMode = 'first'; }
  const curIdx = view.spectating ? list.indexOf(view.spectating) : -1;
  view.specIdx = curIdx >= 0 ? (curIdx + dir + list.length) % list.length : 0;
  view.spectating = list[view.specIdx];
  game.spectating = view.spectating;
  view.chaseYaw = view.spectating.yaw;
  hud.showSlots();
}

function selectSpectateIndex(idx) {
  const list = specList();
  if (!list[idx]) return;
  if (view.specMode === 'free') { view.specMode = 'first'; game.specMode = 'first'; }
  view.specIdx = idx;
  view.spectating = list[idx];
  game.spectating = list[idx];
  view.chaseYaw = list[idx].yaw;
  hud.showSlots();
}

function cycleSpecMode() {
  if (!canFreeSpectate()) {
    view.specMode = 'first';
    game.specMode = 'first';
    view.specXray = false;
    if (!view.spectating || !view.spectating.alive || view.spectating.team !== game.local?.team) {
      cycleSpectate(1);
    }
    const now = performance.now();
    if (now - _lastSpecLockTipAt > 1500) {
      _lastSpecLockTipAt = now;
      hud.message('联机对战仅限第一视角观战队友', 1.4);
    }
    return;
  }
  const list = specList();
  const order = ['first', 'third', 'free'];
  let next = order[(order.indexOf(view.specMode) + 1) % order.length];
  if (!list.length) next = 'free';
  if (next !== 'first') restoreLastSpecModel();
  if (next === 'third') {
    const t = view.spectating || list[0];
    if (t) {
      view.spectating = t;
      game.spectating = t;
      view.chaseYaw = _specYaw || t.yaw;
      view.chasePitch = -0.22;
    }
  } else if (next === 'free') {
    view.freePos.copy(camera.position);
    view.freeYaw = camera.rotation.y;
    view.freePitch = Math.max(-85 * DEG, Math.min(85 * DEG, camera.rotation.x));
  } else if (next === 'first' && (!view.spectating || !view.spectating.alive)) {
    cycleSpectate(1);
  }
  view.specMode = next;
  game.specMode = next;
}

function toggleSpecXray() {
  if (!canSpecEnemies() || game.local?.alive) return;
  view.specXray = !view.specXray;
  hud.message(view.specXray ? '透视标识：开' : '透视标识：关', 1.2);
}

function buildCmd(dt) {
  const zoomK = zoomSensMul();
  const k = settings.sens * 0.022 * DEG * zoomK;
  const [tdx, tdy] = touchCtl.consumeTouchLook();
  const isScoped = !!(game.local?.alive && game.local.zoom > 0);
  const [gdxDeg, gdyDeg] = touchCtl.consumeGyroDeg(isScoped, dt);
  const lookDX = mouse.dx + tdx;
  const lookDY = mouse.dy + tdy;

  const isTouch = touchCtl.active;
  if (isTouch && state === 'playing' && !uiModalOpen()) locked = true;
  const blocked = uiModalOpen() || (!locked && !isTouch);

  if (game.local && !game.local.alive) {
    if (!blocked && (lookDX || lookDY || gdxDeg || gdyDeg)) {
      if (view.specMode === 'third') {
        view.chaseYaw -= lookDX * k + gdxDeg * DEG;
        view.chasePitch = Math.max(-1.15, Math.min(0.85, view.chasePitch - lookDY * k - gdyDeg * DEG));
      } else if (view.specMode === 'free') {
        view.freeYaw -= lookDX * k + gdxDeg * DEG;
        view.freePitch = Math.max(-89 * DEG, Math.min(89 * DEG, view.freePitch - lookDY * k - gdyDeg * DEG));
      }
    }
    if (!blocked && view.specMode === 'free') {
      const kbF = (held('forward') ? 1 : 0) - (held('back') ? 1 : 0);
      const kbS = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
      const f = Math.max(-1, Math.min(1, kbF + touchCtl.moveY));
      const s = Math.max(-1, Math.min(1, kbS + touchCtl.moveX));
      const up = (keys.has('KeyE') || touchCtl.specUp ? 1 : 0) - (keys.has('KeyQ') || touchCtl.specDown ? 1 : 0);
      const spd = held('walk') ? 190 : 520;
      const cp = Math.cos(view.freePitch), sy = Math.sin(view.freeYaw), cy = Math.cos(view.freeYaw);
      const fx = -sy * cp, fy = Math.sin(view.freePitch), fz = -cy * cp;
      const rx = cy, rz = -sy;
      const maxBound = (map?.W || 72) * C + 200;
      view.freePos.x = Math.max(-200, Math.min(maxBound, view.freePos.x + (fx * f + rx * s) * spd * dt));
      view.freePos.y = Math.max(-80, Math.min(1500, view.freePos.y + (fy * f + up) * spd * dt));
      view.freePos.z = Math.max(-200, Math.min(maxBound, view.freePos.z + (fz * f + rz * s) * spd * dt));
    }
    mouse.dx = 0; mouse.dy = 0;
    vm._mdx = 0; vm._mdy = 0;
    cmd.forward = 0; cmd.side = 0; cmd.jump = false; cmd.duck = false; cmd.walk = false;
    cmd.attack = false; cmd.attack2 = false; cmd.reload = false; cmd.use = false;
    cmd.yaw = view.yaw; cmd.pitch = view.pitch;
    return cmd;
  }

  const frictionMul = privAssist.getTouchFrictionMul({
    game, world, view, isTouch, touchAimAssist: settings.aimAssist !== false,
  });
  const adjTdx = tdx * frictionMul, adjTdy = tdy * frictionMul;
  const adjGdx = gdxDeg * frictionMul, adjGdy = gdyDeg * frictionMul;
  const adjLookDX = mouse.dx + adjTdx;
  const adjLookDY = mouse.dy + adjTdy;

  view.yaw -= adjLookDX * k + adjGdx * DEG * zoomK;
  view.pitch -= adjLookDY * k + adjGdy * DEG * zoomK;
  view.pitch = Math.max(-89 * DEG, Math.min(89 * DEG, view.pitch));
  vm._mdx = adjLookDX + adjGdx * 16;
  vm._mdy = adjLookDY + adjGdy * 16;
  mouse.dx = 0; mouse.dy = 0;

  const kbF = (held('forward') ? 1 : 0) - (held('back') ? 1 : 0);
  const kbS = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
  cmd.forward = blocked ? 0 : Math.max(-1, Math.min(1, kbF + touchCtl.moveY));
  cmd.side = blocked ? 0 : Math.max(-1, Math.min(1, kbS + touchCtl.moveX));
  wheelJumpT -= dt;
  cmd.jump = !blocked && (held('jump') || wheelJumpT > 0 || touchCtl.jumpPulse > 0);
  cmd.duck = !blocked && (held('duck') || touchCtl.duckLatch);
  cmd.walk = !blocked && (held('walk') || touchCtl.walkLatch || touchCtl.joyWalk);
  cmd.attack = !blocked && (mouse.left || touchCtl.fireRight || touchCtl.fireLeft || touchCtl.plantHeld);
  cmd.attack2 = !blocked && (mouse.right || touchCtl.altHeld);
  cmd.reload = !blocked && (held('reload') || touchCtl.reloadPulse > 0);
  cmd.use = !blocked && (held('use') || touchCtl.useHeld);
  cmd.yaw = view.yaw; cmd.pitch = view.pitch;
  if (!blocked) {
    privAssist.applyAim(dt, {
      game, world, view, cmd, isTouch, isScoped,
      touchAimAssist: settings.aimAssist !== false,
      lookMoved: !!(tdx || tdy || gdxDeg || gdyDeg),
    });
  }
  return cmd;
}

function zoomSensMul() {
  const me = game.local; if (!me || !me.alive || !me.zoom) return 1;
  const w = me.activeWeapon(); if (!w || !w.zoom) return 1;
  return w.zoom[me.zoom - 1] / 90;
}
function hfovToV(h) { return 2 * Math.atan(Math.tan(h * DEG / 2) * 0.75) / DEG; }

// ---------------- 菜单 ----------------
const menus = document.getElementById('menus');
let menuTouchActive = false, menuTouchTimer = 0, pendingLobbyDraw = false;
const endMenuTouch = () => {
  clearTimeout(menuTouchTimer);
  menuTouchActive = false;
  if (pendingLobbyDraw) {
    pendingLobbyDraw = false;
    setTimeout(() => renderLobbyIfOpen?.(), 40);
  }
};
menus.addEventListener('touchstart', () => {
  menuTouchActive = true;
  clearTimeout(menuTouchTimer);
  menuTouchTimer = setTimeout(endMenuTouch, 700);
}, { capture: true, passive: true });
menus.addEventListener('touchend', () => { clearTimeout(menuTouchTimer); setTimeout(endMenuTouch, 50); }, { capture: true, passive: true });
menus.addEventListener('touchcancel', endMenuTouch, { capture: true, passive: true });

function syncTouchUI() {
  const inMatch = state === 'playing' && !uiModalOpen() && !hud.mapOpen && game.phase !== 'gameover';
  if (!inMatch) touchCtl.resetTransient();
  touchCtl.syncVisibility(inMatch);
}
function bindBackTap(el, fn) {
  if (!el) return;
  let lastTap = 0;
  const run = (e) => {
    const now = performance.now();
    if (now - lastTap < 400) return;
    lastTap = now;
    const activeEl = document.activeElement;
    if (activeEl && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) activeEl.blur();
    fn(e);
  };
  el.addEventListener('click', (e) => { e.preventDefault(); run(e); });
}
function showMenu(html, cls = '') { menus.innerHTML = `<div class="menu ${cls}">${html}</div>`; return menus.firstChild; }
function closeMenus() { menus.innerHTML = ''; }

function curKnifeText() {
  const w = WEAPONS[settings.knifeId] || WEAPONS.karambit;
  const f = KNIFE_FINISHES.find(x => x.id === settings.knifeFinish);
  return f && f.id !== 'vanilla' ? `${w.name} | ${f.name}` : w.name;
}

function mainMenu() {
  renderLobbyIfOpen = null;
  pendingLobbyDraw = false;
  state = 'menu';
  stopBgHostTicker();
  if (netMgr.connected) netMgr.disconnect(true);
  syncTouchUI();
  exitLock();
  document.getElementById('hud').classList.add('hidden');
  hud.toggleBuy(false); hud.toggleKnives(false); hud.toggleMap(false);
  const nativeBtns = isNativeApp() ? `
        <button class="btn" id="b-fs">切换全屏模式 <small style="color:#999;font-size:11px;margin-left:6px">⌃⌘F / F11</small></button>
        <button class="btn" id="b-quit-app">退出桌面游戏 <small style="color:#999;font-size:11px;margin-left:6px">⌘Q</small></button>` : '';
  const savedSess = netMgr.getSavedSession();
  const rejoinHtml = savedSess ? `
      <div class="mp-rejoin-bar" style="width:348px;margin-bottom:10px">
        <span>🔄 上次房间 <b>[${escHtml(savedSess.roomCode)}]</b>${savedSess.inMatch ? ' 对局中' : ''}</span>
        <div class="mr-acts">
          <button type="button" class="go" id="b-rejoin-last">⚡ 一键重连</button>
          <button type="button" id="b-rejoin-dismiss" title="忽略">✕</button>
        </div>
      </div>` : '';
  const m = showMenu(`
    <div class="panel">
      <div class="logo">爆破<span>行动</span><small>DEFUSAL · 战术爆破</small></div>
      ${rejoinHtml}
      <div class="btns" style="width:348px">
        <button class="btn primary" id="b-play">开始单机 / 自定义人机赛</button>
        <button class="btn" id="b-mp" style="border-color:rgba(142,224,122,0.55)">⚡ 在线联机对战 (Mac + iPad) <small style="display:block;font-size:11px;color:#8ee07a;font-weight:600;margin-top:2px">跨网 / 同网好友开黑 · 低延迟 · 1v1 / 1v多 / 5v5 / 自定义人机 / 观战</small></button>
        <button class="btn" id="b-knives">🔥 武器红皮与刀具库 <small style="display:block;font-size:11px;color:#ff7b7b;font-weight:500;margin-top:2px">隐秘红皮已装备 · ${curKnifeText()}</small></button>
        <button class="btn" id="b-settings">设置${touchCtl.active ? '（含陀螺仪）' : ''}</button>
        <button class="btn" id="b-keys">操作说明</button>${nativeBtns}
      </div>
    </div>
    <div class="foot">120Hz 高刷 · 好友跨网联机 · 陀螺仪瞄准 · 经典地图「沙城」(A门 / 大坑 / A坡 / A小+警家桥下)${(() => {
      const v = isNativeApp() && window.__nativeHost.appVersion ? String(window.__nativeHost.appVersion).slice(0, 7)
        : (typeof window !== 'undefined' && window.__BUILD_VERSION__) ? String(window.__BUILD_VERSION__).slice(0, 7) : '';
      return v ? ` · 版本 ${escHtml(v)}` : '';
    })()}</div>`, 'main');
  const rjGo = m.querySelector('#b-rejoin-last');
  if (rjGo && savedSess) rjGo.onclick = () => {
    netMgr.adoptSavedSessionIdentity(savedSess);
    netMgr.setTransportMode(savedSess.transport);
    netMgr.customUrl = savedSess.serverAddr || '';
    multiplayerMenu(savedSess.roomCode, savedSess.role === 'host' ? 'host' : 'client');
  };
  const rjDis = m.querySelector('#b-rejoin-dismiss');
  if (rjDis) rjDis.onclick = () => { netMgr.clearSession(); rjDis.closest('.mp-rejoin-bar')?.remove(); };
  m.querySelector('#b-play').onclick = teamMenu;
  m.querySelector('#b-mp').onclick = () => {
    if (touchCtl.active && touchCtl.gyroNeedsPerm && !touchCtl.gyroGranted && window.isSecureContext && (settings.gyroMode || 'always') !== 'off') {
      touchCtl.requestGyroPermission();
    }
    multiplayerMenu();
  };
  m.querySelector('#b-knives').onclick = () => knivesMenu(mainMenu);
  m.querySelector('#b-settings').onclick = () => settingsMenu(mainMenu);
  m.querySelector('#b-keys').onclick = () => keysMenu(mainMenu);
  const fsB = m.querySelector('#b-fs'); if (fsB) fsB.onclick = () => window.__nativeHost.toggleFullscreen?.();
  const qB = m.querySelector('#b-quit-app'); if (qB) qB.onclick = () => window.__nativeHost.quit?.();
  menuCamera = true;
}

function knivesMenu(back) {
  audio.init();
  let tab = 'skins', selGun = 'ak47';
  const render = () => {
    if (!settings.weaponSkins) settings.weaponSkins = { ...DEFAULT_WEAPON_SKINS };
    const curK = settings.knifeId || 'karambit', curF = settings.knifeFinish || 'fade';
    const curSkin = settings.weaponSkins[selGun] || DEFAULT_WEAPON_SKINS[selGun] || 'vanilla';
    const tabs = `
      <div class="ktabs" style="margin-top:12px">
        <button class="ktab ${tab === 'skins' ? 'on covert' : ''}" data-t="skins">🔥 武器红皮（隐秘级）</button>
        <button class="ktab ${tab === 'knives' ? 'on' : ''}" data-t="knives">★ CS2 刀具与涂装</button>
      </div>`;
    let body = '';
    if (tab === 'skins') {
      const pills = SKIN_WEAPONS.map(id => `<button class="gpill ${selGun === id ? 'on' : ''}" data-gid="${id}">${WEAPONS[id].name}</button>`).join('');
      const cards = GUN_SKINS.map(s => `
        <button class="scard ${curSkin === s.id ? 'on' : ''} ${s.covert ? 'cov' : ''}" data-sid="${s.id}">
          <i class="sw" style="background:${s.swatch}"></i>
          <div class="stxt"><span class="sn">${s.name} <em>${s.tier}</em></span><small>${s.desc}</small></div>
        </button>`).join('');
      body = `
        <div class="sub">当前选中：<b style="color:#ff7b7b">${weaponSkinLabel(selGun, curSkin)}</b>（比赛内随时按 <b>K</b> 键实时换肤试穿，按 <b>F</b> 检视）</div>
        <div class="ksec-lbl" style="margin-top:12px">选择武器</div>
        <div class="gpills">${pills}</div>
        <div class="ksec-lbl" style="margin-top:12px">选择隐秘级（红皮）涂装</div>
        <div class="sgrid">${cards}</div>
        <div style="display:flex;gap:10px;margin-top:16px">
          <button class="bknife-btn covert" id="km-all">全枪套用当前红皮</button>
          <button class="bknife-btn" id="km-preset">恢复经典红皮搭配</button>
        </div>`;
    } else {
      const kCards = KNIFE_LIST.map(id => {
        const w = WEAPONS[id];
        return `<button class="kcard ${curK === id ? 'on' : ''}" data-kid="${id}"><span class="kn">${w.name}</span><small>${w.desc || ''}</small></button>`;
      }).join('');
      const fCards = KNIFE_FINISHES.map(f =>
        `<button class="fchip ${curF === f.id ? 'on' : ''}" data-fid="${f.id}"><i style="background:${f.swatch}"></i><span>${f.name}</span></button>`
      ).join('');
      body = `
        <div class="sub">当前装备：<b style="color:#f0b84a">${curKnifeText()}</b>（比赛内按 <b>3</b> 切刀，按 <b>F</b> 检视转刀）</div>
        <div class="ksec-lbl" style="margin-top:12px">选择刀型</div>
        <div class="kgrid">${kCards}</div>
        <div class="ksec-lbl" style="margin-top:12px">选择刀面涂装</div>
        <div class="fgrid">${fCards}</div>`;
    }
    const m = showMenu(`
      <div class="panel">
        <div class="panel-head"><h2>🔥 CS2 隐秘红皮 & ★ 名刀军械库</h2><button type="button" class="btn btn-back-top" id="km-back-top">← 返回</button></div>
        ${tabs}
        ${body}
        <div class="btns panel-foot" style="width:220px;margin-top:18px"><button type="button" class="btn primary" id="km-back">保存并返回</button></div>
      </div>`);
    m.querySelectorAll('.ktab').forEach(b => b.onclick = () => { tab = b.dataset.t; render(); });
    m.querySelectorAll('.gpill').forEach(b => b.onclick = () => { selGun = b.dataset.gid; render(); });
    m.querySelectorAll('.scard').forEach(b => b.onclick = () => {
      settings.weaponSkins[selGun] = b.dataset.sid; saveSettings();
      if (game.local) game.equipWeaponSkin(game.local, selGun, b.dataset.sid, false);
      render();
    });
    const allB = m.querySelector('#km-all');
    if (allB) allB.onclick = () => {
      for (const w of SKIN_WEAPONS) settings.weaponSkins[w] = curSkin;
      saveSettings();
      if (game.local) game.equipWeaponSkin(game.local, selGun, curSkin, true);
      render();
    };
    const preB = m.querySelector('#km-preset');
    if (preB) preB.onclick = () => {
      settings.weaponSkins = { ...DEFAULT_WEAPON_SKINS }; saveSettings();
      if (game.local) Object.assign(game.local.weaponSkins, DEFAULT_WEAPON_SKINS);
      render();
    };
    m.querySelectorAll('.kcard').forEach(b => b.onclick = () => {
      settings.knifeId = b.dataset.kid; saveSettings();
      if (game.local) game.equipKnife(game.local, settings.knifeId, settings.knifeFinish);
      render();
    });
    m.querySelectorAll('.fchip').forEach(b => b.onclick = () => {
      settings.knifeFinish = b.dataset.fid; saveSettings();
      if (game.local) game.equipKnife(game.local, settings.knifeId, settings.knifeFinish);
      render();
    });
    bindBackTap(m.querySelector('#km-back'), back);
    bindBackTap(m.querySelector('#km-back-top'), back);
  };
  render();
}

function teamMenu() {
  audio.init();
  let diff = settings.difficulty;
  let mapId = map?.id || 'sandline';
  let preset = mapId === 'redline' ? '1v1' : '5v5';
  let myBots = mapId === 'redline' ? 0 : 4;
  let enemyBots = mapId === 'redline' ? 1 : 5;
  let startMoney = 800;
  let winRounds = mapId === 'redline' ? (settings.aimWinRounds || 9) : 13;
  let aimWeapons = normalizeAimWeapons(settings.aimWeapons);

  const render = () => {
    const isAim = mapId === 'redline';
    const aimPoolRow = `
        <div class="row"><label>单挑武器 (多选)</label>
          <div class="seg" id="saimwpns">${[['pistol', '🔫 手枪'], ['rifle', '⚡ 步枪'], ['sniper', '🎯 狙击']].map(([k, l]) => `<button type="button" data-aw="${k}" class="${aimWeapons.includes(k) ? 'on' : ''}">${l}</button>`).join('')}</div>
          <span class="sub" style="margin-left:10px">至少选 1 项 · 每回合随机对称发枪满甲</span>
        </div>
        <div class="row"><label>胜利局数</label>
          <div class="seg" id="srounds">${[[5, '先赢5'], [9, '先赢9'], [13, '先赢13'], [16, '先赢16']].map(([v, l]) => `<button type="button" data-r="${v}" class="${winRounds === v ? 'on' : ''}">${l}</button>`).join('')}</div>
          <span style="display:inline-flex;align-items:center;gap:6px;margin-left:10px;font-size:12px;color:#cfd5df">自定义 <input type="number" id="srounds-num" min="1" max="30" value="${winRounds}" style="width:62px;padding:4px 6px"> 局</span>
          <span class="sub" style="margin-left:10px">无经济系统 · 不换边</span>
        </div>`;
    const defusalEconRow = `
        <div class="row"><label>起始金钱 / 赛制</label>
          <div class="seg" id="smoney">${[[800, '$800 竞技'], [16000, '$16000 满钱练枪']].map(([v, l]) => `<button type="button" data-m="${v}" class="${startMoney === v ? 'on' : ''}">${l}</button>`).join('')}</div>
          <div class="seg" id="srounds" style="margin-left:10px">${[[6, '短局(先赢6)'], [9, '中局(先赢9)'], [13, '标准MR12(先赢13)']].map(([v, l]) => `<button type="button" data-r="${v}" class="${winRounds === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        </div>`;
    const teamDescs = {
      mirage: ['售票亭 · VIP 窗口 · 跳台 · 超市<br>防守 A / B 包点或回防拆包 · 默认 USP-S', 'A二楼 / A坡 / B二楼 / 下水道 / B小过街<br>多路夹击安放 C4 · 默认 Glock-18'],
      nuke: ['三楼 Heaven · 铁板 Ramp · 外场大仓 · B控<br>上下双层立体防守 A / B 包点 · 默认 USP-S', '外场大仓 / 铁门黄房 / 管道空降 / 秘密地道<br>上下双层突袭安放 C4 · 默认 Glock-18'],
      ancient: ['神庙 Temple · 红屋 VIP · B长 / B小<br>控制中路与双包点快速回防 · 默认 USP-S', '水池 / A大 / 甜甜圈 / 肘部中路 / 黑屋 B坡<br>多路协同突袭玛雅神庙 · 默认 Glock-18'],
      inferno: ['教堂废墟 · 棺材位 · 拱门书房 · 大坑墓地<br>严防香蕉道与 A 二楼阳台 · 默认 USP-S', '香蕉道 / 中路二道 / 锅炉房 / A二楼阳台<br>多路爆弹攻占意式小镇 · 默认 Glock-18'],
      sandline: ['警家位于 A 小高架桥正下方<br>防守 A / B 包点或回防拆包 · 默认 USP-S', '人机自动跟随你抱团推进与补枪<br>突破 A门/A小/B通安放 C4 · 默认 Glock-18'],
    };
    const [ctDesc, tDesc] = teamDescs[mapId] || teamDescs.sandline;
    const entryCards = isAim
      ? `<div class="team-card ct" data-t="RAND" style="flex:1.6"><h3>⚔️ 随机分边 · 立即开始 1v1</h3><p>自动随机分配红蓝出生边 · 不换边<br>无经济系统 · 每回合按已选武器池对称发枪</p></div>
         <div class="team-card spec" data-t="SPEC"><h3>👁 加入观战</h3><p>旁观人机对枪演练<br>第一 / 第三人称与自由视角</p></div>`
      : `<div class="team-card ct" data-t="CT"><h3>加入 反恐精英 (CT)</h3><p>${ctDesc}</p></div>
         <div class="team-card t" data-t="T"><h3>加入 恐怖分子 (T)</h3><p>${tDesc}</p></div>
         <div class="team-card spec" data-t="SPEC"><h3>👁 加入观战</h3><p>旁观整场对局<br>第一 / 第三人称与自由视角 · 可开透视</p></div>`;
    const m = showMenu(`
      <div class="panel" style="width:min(860px,95vw)">
        <div class="panel-head"><h2>单机 / 自定义人机比赛</h2><button type="button" class="btn btn-back-top" id="b-back-top">← 返回</button></div>
        <div class="sub">地图：${MAPS[mapId]?.name || mapId} · ${MAPS[mapId]?.desc || ''} · 刀具：<b style="color:#f0b84a">${curKnifeText()}</b></div>
        <div class="row" style="margin-top:12px"><label>选择地图</label><div class="seg" id="smap" style="flex-wrap:wrap">
          <button type="button" data-map="sandline" class="${mapId === 'sandline' ? 'on' : ''}">🏜 沙城 (Dust2)</button>
          <button type="button" data-map="mirage" class="${mapId === 'mirage' ? 'on' : ''}">🕌 迷城 (Mirage)</button>
          <button type="button" data-map="nuke" class="${mapId === 'nuke' ? 'on' : ''}">☢️ 核子 (Nuke)</button>
          <button type="button" data-map="ancient" class="${mapId === 'ancient' ? 'on' : ''}">🏛 遗迹 (Ancient)</button>
          <button type="button" data-map="inferno" class="${mapId === 'inferno' ? 'on' : ''}">🔥 小镇 (Inferno)</button>
          <button type="button" data-map="redline" class="${mapId === 'redline' ? 'on' : ''}">🔴 红线 (1v1)</button>
        </div></div>
        <div class="mp-modes" style="margin-top:12px">
          ${[
            ['5v5', '5v5 标准竞技', '4名队友 + 5名对手'],
            ['1v1', '1v1 皇城单挑', '0名队友 vs 1名对手'],
            ['1vN', '1v多 残局挑战', '孤身 1 人单挑 5 名人机'],
            ['custom', '自定义人数/跑图', '自由设置敌我人机数(可0人跑图)'],
          ].map(([k, t, d]) => `<button type="button" class="mp-mode ${preset === k ? 'on' : ''}" data-pm="${k}"><b>${t}</b><small>${d}</small></button>`).join('')}
        </div>
        <div class="row"><label>己方 / 敌方人机</label>
          <div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
            <span>己方队友: <button type="button" class="kb-btn" id="mb-dec" style="width:28px">−</button> <b style="margin:0 6px">${myBots}</b> <button type="button" class="kb-btn" id="mb-inc" style="width:28px">+</button></span>
            <span>敌方对手: <button type="button" class="kb-btn" id="eb-dec" style="width:28px">−</button> <b style="margin:0 6px">${enemyBots}</b> <button type="button" class="kb-btn" id="eb-inc" style="width:28px">+</button></span>
          </div>
        </div>
        <div class="row"><label>人机难度</label><div class="seg" id="diff">
          ${['easy', 'normal', 'hard', 'master', 'expert'].map(d => `<button data-d="${d}" class="${d === diff ? 'on' : ''}">${{ easy: '简单', normal: '普通', hard: '困难', master: '大师', expert: '专家(无上限)' }[d]}</button>`).join('')}
        </div></div>
        ${(() => {
          const bst = game.botLearner?.getStats(mapId, diff);
          if (!bst) return '';
          if (bst.uncapped) return `<div class="sub" style="margin:-4px 0 6px;color:#ff9b70">🔥 专家模式：无上限进化中（当前 Lv.${bst.level} · 已练 ${bst.diffRounds} 回合 · 防退化保护运行中）</div>`;
          if (bst.capped) return `<div class="sub" style="margin:-4px 0 6px;color:#ffd24a;display:flex;align-items:center;gap:8px;flex-wrap:wrap">⚡ 「${bst.diffLabel}」已达学习上限 (Lv.${bst.level}/${bst.maxLevel}) · 不会继续变难，建议升级难度${bst.nextDiff ? `<button type="button" class="kb-btn" id="b-diff-up" data-up="${bst.nextDiff}" style="padding:3px 9px;color:#8ee07a;border-color:#8ee07a">升至「${bst.nextDiffLabel}」→</button>` : ''}</div>`;
          return `<div class="sub" style="margin:-4px 0 6px;color:#8ee07a">🤖 「${bst.diffLabel}」自适应进化：Lv.${bst.level}/${bst.maxLevel}（已练 ${bst.diffRounds}/${bst.capRounds} 回合）</div>`;
        })()}
        ${isAim ? aimPoolRow : defusalEconRow}
        <div class="row"><label>玩家名称</label><input type="text" id="pname" value="${settings.name}" maxlength="12" style="width:180px"></div>
        <div class="teams" style="margin-top:16px">
          ${entryCards}
        </div>
        <div class="btns panel-foot" style="width:200px;margin-top:16px"><button type="button" class="btn" id="b-back">返回主菜单</button></div>
      </div>`);

    m.querySelectorAll('.mp-mode').forEach(b => b.onclick = () => {
      preset = b.dataset.pm;
      if (preset === '5v5') { myBots = 4; enemyBots = 5; }
      else if (preset === '1v1') { myBots = 0; enemyBots = 1; }
      else if (preset === '1vN') { myBots = 0; enemyBots = 5; }
      render();
    });
    const syncName = () => { const v = m.querySelector('#pname')?.value.trim(); if (v) settings.name = v; };
    m.querySelectorAll('#smap button').forEach(b => b.onclick = () => {
      syncName();
      const next = b.dataset.map;
      if (next === mapId) return;
      mapId = next;
      loadMap(mapId);
      if (mapId === 'redline') { preset = '1v1'; myBots = 0; enemyBots = 1; winRounds = settings.aimWinRounds || 9; aimWeapons = normalizeAimWeapons(settings.aimWeapons); }
      else { preset = '5v5'; myBots = 4; enemyBots = 5; startMoney = 800; winRounds = 13; }
      render();
    });
    m.querySelector('#mb-dec').onclick = () => { syncName(); preset = 'custom'; myBots = Math.max(0, myBots - 1); render(); };
    m.querySelector('#mb-inc').onclick = () => { syncName(); preset = 'custom'; myBots = Math.min(5, myBots + 1); render(); };
    m.querySelector('#eb-dec').onclick = () => { syncName(); preset = 'custom'; enemyBots = Math.max(0, enemyBots - 1); render(); };
    m.querySelector('#eb-inc').onclick = () => { syncName(); preset = 'custom'; enemyBots = Math.min(6, enemyBots + 1); render(); };
    m.querySelectorAll('#diff button').forEach(b => b.onclick = () => { syncName(); diff = b.dataset.d; render(); });
    const diffUpBtn = m.querySelector('#b-diff-up');
    if (diffUpBtn) diffUpBtn.onclick = () => { syncName(); diff = diffUpBtn.dataset.up; render(); };
    m.querySelectorAll('#smoney button').forEach(b => b.onclick = () => { syncName(); startMoney = +b.dataset.m; render(); });
    m.querySelectorAll('#srounds button').forEach(b => b.onclick = () => {
      syncName();
      winRounds = +b.dataset.r;
      if (isAim) { settings.aimWinRounds = winRounds; saveSettings(); }
      render();
    });
    const rndNum = m.querySelector('#srounds-num');
    if (rndNum) rndNum.onchange = () => {
      syncName();
      const v = Math.max(1, Math.min(30, Math.floor(Number(rndNum.value) || 9)));
      winRounds = v;
      settings.aimWinRounds = v;
      saveSettings();
      render();
    };
    m.querySelectorAll('#saimwpns button').forEach(b => b.onclick = () => {
      syncName();
      const k = b.dataset.aw;
      if (aimWeapons.includes(k)) {
        if (aimWeapons.length <= 1) return;
        aimWeapons = aimWeapons.filter(x => x !== k);
      } else {
        aimWeapons = normalizeAimWeapons([...aimWeapons, k]);
      }
      settings.aimWeapons = aimWeapons;
      saveSettings();
      render();
    });
    m.querySelectorAll('.team-card').forEach(c => c.onclick = () => {
      if (touchCtl.active && touchCtl.gyroNeedsPerm && !touchCtl.gyroGranted && window.isSecureContext && (settings.gyroMode || 'always') !== 'off') {
        touchCtl.requestGyroPermission();
      }
      const rawTeam = c.dataset.t;
      const team = rawTeam === 'RAND' ? (Math.random() < 0.5 ? 'CT' : 'T') : rawTeam;
      settings.difficulty = diff;
      settings.name = m.querySelector('#pname').value.trim() || '你';
      if (isAim) {
        settings.aimWeapons = normalizeAimWeapons(aimWeapons);
        settings.aimWinRounds = Math.max(1, Math.min(30, Math.floor(Number(winRounds) || 9)));
      }
      saveSettings();
      const customOpts = team === 'SPEC'
        ? {
            botsCT: preset === '5v5' ? 5 : (preset === '1v1' || preset === '1vN') ? 1 : Math.max(0, myBots),
            botsT: preset === '5v5' ? 5 : preset === '1v1' ? 1 : preset === '1vN' ? 5 : Math.max(0, enemyBots),
            startMoney,
            winRounds,
            mapId,
            aimWeapons: isAim ? aimWeapons : undefined,
          }
        : {
            botsCT: team === 'CT' ? myBots : enemyBots,
            botsT: team === 'T' ? myBots : enemyBots,
            startMoney,
            winRounds,
            mapId,
            aimWeapons: isAim ? aimWeapons : undefined,
          };
      startGame(team, diff, customOpts);
    });
    bindBackTap(m.querySelector('#b-back'), mainMenu);
    bindBackTap(m.querySelector('#b-back-top'), mainMenu);
  };
  render();
}

// ---------------- 跨网超低延迟联机大厅（先选「创建房间(房主)」或「加入房间(客机)」→ 再进房间大厅）----------------
async function multiplayerMenu(initRoom = '', initRole = 'choose', reuseExisting = false) {
  audio.init();
  const genRoomCode = () => String(Math.floor(1000 + Math.random() * 9000));

  if (!reuseExisting && initRole === 'choose') {
    netMgr.disconnect(true);
  }

  let draftName = settings.name || (touchCtl.isTabletDevice ? 'iPad玩家' : 'Mac玩家');
  let hostDraftCode = genRoomCode();
  let joinDraftCode = initRoom ? initRoom.toUpperCase() : '';
  let srvDraft = settings.serverAddr || '';
  let connecting = false;
  let connectingMsg = '';
  let connErr = '', connErrDetail = '', connErrLanUrl = '';
  let manualOpen = false, manualCodeOut = '', manualStatus = '';
  let uiActionGen = 0;
  let lastInActiveRoom = null;

  netMgr.fetchLanInfo().catch(() => { });
  netMgr.onProgress = (txt) => {
    connectingMsg = txt || '';
    const el = menus.querySelector('#mp-conn-msg');
    if (el) el.textContent = connectingMsg;
  };

  const commitName = (val) => {
    const clean = (val ?? draftName).trim().slice(0, 12);
    if (clean) {
      draftName = clean;
      settings.name = clean;
      saveSettings();
    }
  };

  const renderNumpad = (target) => `
    <div class="mp-numpad" data-np="${target}">
      ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map(d => `<button type="button" data-k="${d}">${d}</button>`).join('')}
      <button type="button" class="act" data-k="del">⌫ 退格</button>
      <button type="button" class="act" data-k="clr">清空</button>
    </div>`;

  const bindManualOfflineHandlers = (m, roomForInvite) => {
    const togRelay = m.querySelector('#mp-toggle-relay');
    if (togRelay) togRelay.onclick = () => {
      settings.relayFallback = !(settings.relayFallback !== false);
      saveSettings();
      drawUI();
    };
    const togMan = m.querySelector('#mp-toggle-manual');
    if (togMan) togMan.onclick = () => { manualOpen = !manualOpen; drawUI(); };
    const mkInv = m.querySelector('#mp-mk-inv');
    if (mkInv) mkInv.onclick = async () => {
      commitName(m.querySelector('#mp-gate-name, #mp-name')?.value);
      const code = (roomForInvite() || genRoomCode()).toUpperCase();
      manualStatus = '正在生成房间邀请码…'; drawUI();
      manualCodeOut = await netMgr.createManualHostInvite(code);
      try { await navigator.clipboard.writeText(manualCodeOut); } catch { }
      manualStatus = '✅ 已生成并复制房主邀请码！发给朋友粘贴后点 ②，再把朋友的确认码粘回来点 ③';
      drawUI();
    };
    const accInv = m.querySelector('#mp-acc-inv');
    if (accInv) accInv.onclick = async () => {
      commitName(m.querySelector('#mp-gate-name, #mp-name')?.value);
      const val = m.querySelector('#mp-man-in')?.value.trim() || '';
      if (!val) { manualStatus = '⚠ 请先在输入框粘贴房主发来的邀请码'; drawUI(); return; }
      try {
        manualStatus = '正在生成确认码…'; drawUI();
        manualCodeOut = await netMgr.acceptManualHostInvite(val);
        try { await navigator.clipboard.writeText(manualCodeOut); } catch { }
        manualStatus = '✅ 已生成并复制确认码！发回给房主粘贴点 ③ 即可连接';
      } catch {
        manualStatus = '⚠ 邀请码格式无效，请完整复制';
      }
      drawUI();
    };
    const finAns = m.querySelector('#mp-fin-ans');
    if (finAns) finAns.onclick = async () => {
      const val = m.querySelector('#mp-man-in')?.value.trim() || '';
      if (!val) { manualStatus = '⚠ 请先粘贴朋友发回的确认码'; drawUI(); return; }
      try {
        await netMgr.finalizeManualGuestAnswer(val);
        manualCodeOut = '';
        manualStatus = '🎉 正在完成连接…';
      } catch {
        manualStatus = '⚠ 确认码格式无效';
      }
      drawUI();
    };
    const saveTurnBtn = m.querySelector('#mp-save-turn');
    if (saveTurnBtn) saveTurnBtn.onclick = () => {
      settings.turnUrl = m.querySelector('#mp-turn-url')?.value.trim() || '';
      settings.turnUser = m.querySelector('#mp-turn-user')?.value.trim() || '';
      settings.turnPass = m.querySelector('#mp-turn-pass')?.value.trim() || '';
      saveSettings();
      manualStatus = settings.turnUrl ? '✅ 已保存备用中转配置' : '已清空备用中转配置';
      drawUI();
    };
  };

  const doCreateHostRoom = async (rawCode) => {
    const g = ++uiActionGen;
    const code = (rawCode || '').trim().toUpperCase().slice(0, 10) || genRoomCode();
    hostDraftCode = code;
    settings.lastRoom = code;
    saveSettings();
    connErr = ''; connErrDetail = ''; connErrLanUrl = '';
    if (netMgr.transport === 'ws') {
      settings.serverAddr = srvDraft.trim();
      netMgr.customUrl = settings.serverAddr;
      saveSettings();
      connecting = true; connectingMsg = `正在连接服务器并创建房间 [${code}]…`; drawUI();
      await netMgr.fetchLanInfo();
      const ok = await netMgr.connectWS(code);
      if (g !== uiActionGen) return;
      connecting = false;
      if (!ok) connErr = '无法连接同网房间，建议切换到「⚡ 跨网联机」建房。';
      drawUI();
      return;
    }
    connecting = false;
    await netMgr.connectP2P(code, 'host');
    if (g !== uiActionGen) return;
    drawUI();
  };

  const doJoinRoom = async (rawCode) => {
    const code = (rawCode || '').trim().toUpperCase().slice(0, 10);
    if (!code) {
      connErr = '请先在右侧「加入房间」输入或点按房主的房间号！';
      connErrDetail = ''; connErrLanUrl = '';
      drawUI();
      return;
    }
    const g = ++uiActionGen;
    joinDraftCode = code;
    connErr = ''; connErrDetail = ''; connErrLanUrl = '';
    connecting = true;
    connectingMsg = `⚡ 正在跨网连接房间 [${code}] 的房主…`;
    drawUI();

    let ok = false;
    if (netMgr.transport === 'ws') {
      settings.serverAddr = srvDraft.trim();
      netMgr.customUrl = settings.serverAddr;
      saveSettings();
      await netMgr.fetchLanInfo();
      ok = await netMgr.connectWS(code);
    } else {
      ok = await netMgr.connectP2P(code, 'client');
    }
    if (g !== uiActionGen) return;
    connecting = false;
    if (!ok) {
      if (netMgr.transport === 'p2p') {
        const reason = netMgr.lastFailReason;
        if (reason === 'no_signal') {
          connErr = '暂时连不上联机服务，请检查网络或关闭代理后重试（也可使用下方备用邀请码）。';
        } else if (reason === 'ice_failed' || reason === 'offer_error') {
          if (settings.relayFallback === false) {
            connErr = `已找到房间 [${code}] 房主，但直连被当前网络拦截。可打开下方「直连不通自动中转」重试，或关闭代理后重试。`;
          } else {
            connErr = `已找到房间 [${code}] 房主，直连与中转均未连通，请点下方「查看详情」排查网络或检查服务器端口。`;
          }
        } else {
          connErr = `未找到房间 [${code}] 的在线房主：请确认房主页面仍停留在房间大厅且房间号一致。`;
        }
        connErrDetail = netMgr.lastFailDiag || '';
        const lanUrl = netMgr.lastHostHint?.lanHttpsUrl || '';
        if (reason === 'ice_failed' && /^https?:\/\/(\d{1,3}\.){3}\d{1,3}:\d{2,5}$/.test(lanUrl)) {
          connErrLanUrl = `${lanUrl}/?room=${encodeURIComponent(code)}&proto=ws`;
        }
      } else {
        connErr = `连接服务器或加入房间 [${code}] 失败。`;
      }
    }
    drawUI();
  };

  const drawUI = () => {
    if (state !== 'menu' || renderLobbyIfOpen !== drawUI) return;
    const prevScroll = menus.querySelector('.mp-panel')?.scrollTop || 0;
    const prevFocusId = document.activeElement?.id || '';
    const prevSelStart = prevFocusId && document.activeElement?.tagName === 'INPUT' ? document.activeElement.selectionStart : null;
    const prevSelEnd = prevFocusId && document.activeElement?.tagName === 'INPUT' ? document.activeElement.selectionEnd : null;

    const rm = netMgr.room;
    const inActiveRoom = !!(netMgr.connected && rm);
    const sameStage = lastInActiveRoom === inActiveRoom;
    lastInActiveRoom = inActiveRoom;
    const isP2P = netMgr.transport !== 'ws';

    // ==================================================================
    //  阶段 1：尚未进入任何房间 —— 明确选择「我是房主(创建)」或「我是加入者(输号)」
    // ==================================================================
    if (!inActiveRoom) {
      const m = showMenu(`
        <div class="panel mp-panel">
          <div class="mp-top">
            <div>
              <h2 style="margin:0">⚡ 好友联机对战</h2>
              <div class="sub">请选择 <b>创建房间（当房主）</b> 或 <b>输入朋友的房间号加入</b> · 支持不同 Wi-Fi / 5G 联机</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:13px;color:#bbb">我的昵称</span>
              <input type="text" id="mp-gate-name" value="${escHtml(draftName)}" maxlength="12" style="width:124px;padding:7px 10px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.25);color:#fff;border-radius:4px;font-size:15px;font-weight:700">
              <div class="seg" id="mp-proto">
                <button type="button" data-pt="p2p" class="${isP2P ? 'on' : ''}">⚡ 跨网联机</button>
                <button type="button" data-pt="ws" class="${!isP2P ? 'on' : ''}">🏠 同网联机</button>
              </div>
            </div>
          </div>

          ${(() => {
            const savedSess = netMgr.getSavedSession();
            return savedSess ? `<div class="mp-rejoin-bar" style="margin-top:10px"><span>🔄 检测到上次未结束的房间 <b>[${escHtml(savedSess.roomCode)}]</b>${savedSess.inMatch ? '（对局进行中）' : ''}</span><div class="mr-acts"><button type="button" class="go" id="mp-rejoin-last">⚡ 一键重连</button><button type="button" id="mp-rejoin-dismiss">✕</button></div></div>` : '';
          })()}
          ${connErr ? `<div style="margin-top:10px;padding:9px 13px;background:rgba(220,55,45,0.22);border:1px solid #ff6659;font-size:13px;border-radius:5px;color:#ffd6d2"><div>${escHtml(connErr)}</div>${connErrDetail ? `<details style="margin-top:4px;font-size:11px;color:#ffb4ad"><summary style="cursor:pointer">查看详情</summary><div style="font-family:monospace;margin-top:2px">${escHtml(connErrDetail)}</div></details>` : ''}${connErrLanUrl ? `<a href="${escHtml(connErrLanUrl)}" class="kb-btn" style="display:inline-block;margin-top:6px;padding:5px 10px;text-decoration:none;color:#8ee07a;border-color:#8ee07a">🏠 同 Wi-Fi 快捷连接 →</a>` : ''}</div>` : ''}
          ${connecting ? `<div style="margin-top:10px;padding:10px 14px;background:rgba(34,112,185,0.24);border:1px solid #7cc4ff;font-size:14px;border-radius:5px;display:flex;justify-content:space-between;align-items:center"><span id="mp-conn-msg">${escHtml(connectingMsg)}</span><button type="button" class="kb-btn" id="mp-cancel-conn" style="padding:5px 12px">取消</button></div>` : ''}

          ${!isP2P ? `
          <div class="row" style="margin-top:10px;background:rgba(255,255,255,0.04);padding:8px 12px;border-radius:5px">
            <label style="width:110px">房间地址</label>
            <input type="text" id="mp-srv" value="${srvDraft}" placeholder="留空默认搜索当前网络，或手动填房主地址" style="flex:1;font-size:15px">
          </div>` : ''}

          <div class="mp-gate-grid">
            <!-- 左卡：我是房主 · 创建房间 -->
            <div class="mp-gate-card host">
              <div>
                <h3 style="font-size:19px;color:#f0b84a;margin:0 0 6px">🏠 我是房主 · 创建房间</h3>
                <div style="font-size:12px;color:#b8c0cc;line-height:1.5;margin-bottom:10px">自己设定一个 4 位房间号（可直接点下方数字键修改或随机生成），创建后可自由选 1v1 / 1v多 / 5v5 或加人机。</div>
                <div class="mp-code-display">
                  <input type="text" inputmode="numeric" class="mp-code-inp" id="mp-host-code" value="${hostDraftCode}" maxlength="8" placeholder="设定4位房号">
                  <button type="button" class="kb-btn" id="mp-host-rand" style="padding:11px 12px;font-size:13px">🎲 随机号</button>
                </div>
                ${renderNumpad('host')}
              </div>
              <button type="button" class="btn primary" id="mp-do-host" style="width:100%;text-align:center;font-size:17px;padding:13px" ${connecting ? 'disabled' : ''}>🏠 立即创建房间（当房主）</button>
            </div>

            <!-- 右卡：我是加入者 · 输入房号加入 -->
            <div class="mp-gate-card join">
              <div>
                <h3 style="font-size:19px;color:#8ee07a;margin:0 0 6px">🚀 我是加入者 · 输号加入</h3>
                <div style="font-size:12px;color:#b8c0cc;line-height:1.5;margin-bottom:10px">输入朋友（房主）创建的房间号，直接点按下方数字键或用键盘输入即可加入。</div>
                <div class="mp-code-display">
                  <input type="text" inputmode="numeric" class="mp-code-inp" id="mp-join-code" value="${joinDraftCode}" maxlength="8" placeholder="点数字或键盘输入房号">
                </div>
                ${renderNumpad('join')}
              </div>
              <button type="button" class="btn" id="mp-do-join" style="width:100%;text-align:center;font-size:17px;padding:13px;background:linear-gradient(90deg,#3d9e38,#65c458);border-color:#98f28d;color:#081506" ${connecting ? 'disabled' : ''}>🚀 立即加入该房间</button>
            </div>
          </div>

          ${isP2P && manualOpen ? `
          <div class="mp-manual">
            <div><b>🛡 备用邀请码</b>（仅当正常进房连不上时使用）：① 房主点「生成邀请码」发给朋友 → ② 朋友粘贴点「生成确认码」发回房主 → ③ 房主粘贴点「完成连接」</div>
            <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
              <button type="button" class="kb-btn" id="mp-mk-inv" style="padding:5px 10px">① 生成邀请码</button>
              <button type="button" class="kb-btn" id="mp-acc-inv" style="padding:5px 10px">② 粘贴生成确认码</button>
              <button type="button" class="kb-btn" id="mp-fin-ans" style="padding:5px 10px">③ 粘贴完成连接</button>
            </div>
            <input type="text" id="mp-man-in" value="${escHtml(manualCodeOut)}" placeholder="在此粘贴对方发来的邀请码或确认码…">
            <div style="display:flex;gap:6px;align-items:center;margin-top:7px;flex-wrap:wrap">
              <span style="color:#9ad7ff">备用中转（可选）:</span>
              <input type="text" id="mp-turn-url" value="${escHtml(settings.turnUrl || '')}" placeholder="中转地址（一般留空）" style="flex:1.4;min-width:160px;margin-top:0">
              <input type="text" id="mp-turn-user" value="${escHtml(settings.turnUser || '')}" placeholder="用户名" style="flex:0.7;min-width:70px;margin-top:0">
              <input type="text" id="mp-turn-pass" value="${escHtml(settings.turnPass || '')}" placeholder="密码" style="flex:0.7;min-width:70px;margin-top:0">
              <button type="button" class="kb-btn" id="mp-save-turn" style="padding:5px 9px">保存</button>
            </div>
            ${manualStatus ? `<div style="color:#8ee07a;margin-top:4px">${escHtml(manualStatus)}</div>` : ''}
          </div>` : ''}

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;gap:10px;flex-wrap:wrap">
            <button type="button" class="btn" id="mp-back" style="width:180px">← 返回主菜单</button>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              ${touchCtl.isTabletDevice ? `<button type="button" class="bknife-btn primary" id="mp-gyro-perm">🎯 陀螺仪瞄准：${touchCtl.gyroGranted ? '已开启' : '点此开启'}</button>` : ''}
              ${isP2P ? `<button type="button" class="kb-btn" id="mp-toggle-relay" style="padding:7px 12px;${settings.relayFallback !== false ? 'border-color:#8ee07a;color:#8ee07a;background:rgba(142,224,122,0.12)' : 'color:#aab2bf'}">🔄 直连不通自动中转：${settings.relayFallback !== false ? '已开' : '已关'}</button>` : ''}
              ${isP2P ? `<button type="button" class="kb-btn" id="mp-toggle-manual" style="padding:7px 12px">🛡 备用邀请码</button>` : ''}
            </div>
          </div>
        </div>`);

      const nameInp = m.querySelector('#mp-gate-name');
      nameInp.oninput = () => { draftName = nameInp.value; };
      nameInp.onchange = () => commitName(nameInp.value);

      const srvInp = m.querySelector('#mp-srv');
      if (srvInp) srvInp.oninput = () => { srvDraft = srvInp.value; };

      const hostInp = m.querySelector('#mp-host-code');
      const joinInp = m.querySelector('#mp-join-code');
      hostInp.oninput = () => { hostDraftCode = hostInp.value.toUpperCase().replace(/\s+/g, ''); hostInp.value = hostDraftCode; };
      joinInp.oninput = () => { joinDraftCode = joinInp.value.toUpperCase().replace(/\s+/g, ''); joinInp.value = joinDraftCode; };
      hostInp.onkeydown = (e) => { if (e.key === 'Enter') { commitName(nameInp.value); doCreateHostRoom(hostInp.value); } };
      joinInp.onkeydown = (e) => { if (e.key === 'Enter') { commitName(nameInp.value); doJoinRoom(joinInp.value); } };

      // 触屏数字小键盘：直接在 DOM 上改输入框值，零重绘不丢焦点！
      m.querySelectorAll('.mp-numpad').forEach(pad => {
        const isHostPad = pad.dataset.np === 'host';
        const inp = isHostPad ? hostInp : joinInp;
        pad.querySelectorAll('button').forEach(btn => {
          btn.onclick = () => {
            const k = btn.dataset.k;
            let cur = inp.value.toUpperCase();
            if (k === 'clr') cur = '';
            else if (k === 'del') cur = cur.slice(0, -1);
            else if (cur.length < 8) cur += k;
            inp.value = cur;
            if (isHostPad) hostDraftCode = cur; else joinDraftCode = cur;
          };
        });
      });

      m.querySelector('#mp-host-rand').onclick = () => {
        hostDraftCode = genRoomCode();
        hostInp.value = hostDraftCode;
      };

      m.querySelectorAll('#mp-proto button').forEach(b => b.onclick = () => {
        const nextMode = b.dataset.pt;
        if (nextMode === netMgr.transport) return;
        uiActionGen++;
        connecting = false; connErr = '';
        netMgr.disconnect(true);
        netMgr.setTransportMode(nextMode);
        saveSettings();
        drawUI();
      });

      m.querySelector('#mp-do-host').onclick = () => {
        commitName(nameInp.value);
        doCreateHostRoom(hostInp.value);
      };
      m.querySelector('#mp-do-join').onclick = () => {
        commitName(nameInp.value);
        doJoinRoom(joinInp.value);
      };

      const cancelBtn = m.querySelector('#mp-cancel-conn');
      if (cancelBtn) cancelBtn.onclick = () => {
        uiActionGen++;
        connecting = false;
        netMgr.disconnect(true);
        drawUI();
      };

      const mpRjGo = m.querySelector('#mp-rejoin-last');
      if (mpRjGo) mpRjGo.onclick = () => {
        const sv = netMgr.getSavedSession();
        if (!sv) return;
        commitName(nameInp.value);
        netMgr.adoptSavedSessionIdentity(sv);
        netMgr.setTransportMode(sv.transport);
        netMgr.customUrl = sv.serverAddr || '';
        if (sv.role === 'host') doCreateHostRoom(sv.roomCode);
        else doJoinRoom(sv.roomCode);
      };
      const mpRjDis = m.querySelector('#mp-rejoin-dismiss');
      if (mpRjDis) mpRjDis.onclick = () => { netMgr.clearSession(); mpRjDis.closest('.mp-rejoin-bar')?.remove(); };

      bindManualOfflineHandlers(m, () => hostInp.value.trim() || hostDraftCode);

      const gpBtn = m.querySelector('#mp-gyro-perm');
      if (gpBtn) gpBtn.onclick = async () => { await touchCtl.handleGyroButtonTap(); drawUI(); };

      bindBackTap(m.querySelector('#mp-back'), () => { uiActionGen++; pendingLobbyDraw = false; renderLobbyIfOpen = null; netMgr.onProgress = null; netMgr.disconnect(true); mainMenu(); });
      if (sameStage && prevScroll > 0) { const pEl = m.querySelector('.mp-panel'); if (pEl) pEl.scrollTop = prevScroll; }

      if (prevFocusId) {
        const f = m.querySelector('#' + prevFocusId);
        if (f && f.tagName === 'INPUT') {
          f.focus();
          try { if (prevSelStart !== null) f.setSelectionRange(prevSelStart, prevSelEnd); } catch { }
        }
      }
      return;
    }

    // ==================================================================
    //  阶段 2：已创建或成功加入房间 —— 房间战术编队大厅（随时可点「解散/换房号」退回阶段 1）
    // ==================================================================
    const isHost = netMgr.isHost();
    const cfg = rm.config || { mode: 'custom', botsCT: 0, botsT: 0, difficulty: 'normal', startMoney: 800, winRounds: 13, aimWeapons: ['pistol', 'rifle', 'sniper'] };
    const isAim = cfg.mapId === 'redline';
    const aimWpns = normalizeAimWeapons(cfg.aimWeapons);
    const peers = rm.peers || [];
    const ctPeers = peers.filter(p => p.team === 'CT');
    const tPeers = peers.filter(p => p.team === 'T');
    const specPeers = peers.filter(p => p.team === 'SPEC');
    const shareUrl = netMgr.shareableRoomUrl(rm.code);
    const pingGood = netMgr.pingMs < 50;

    let pingBadge;
    if (isP2P && isHost && peers.length <= 1) {
      pingBadge = `⚡ 房间已就绪 · 等待朋友输入 [${rm.code}] 加入`;
    } else {
      const jit = netMgr.jitterMs > 0 ? ` (±${netMgr.jitterMs}ms)` : '';
      pingBadge = `⚡ 延迟 ${netMgr.pingMs}ms${jit}${pingGood ? ' · 流畅' : ''}`;
    }

    const renderTeamBox = (team, label, hList, botN) => {
      const total = hList.length + botN;
      const sideShort = isAim ? (team === 'CT' ? '蓝方' : '红方') : team;
      const pRows = hList.map(p => `
        <div class="mp-pitem ${p.id === netMgr.myId ? 'me' : ''}">
          <span>${p.device === 'ipad' ? '📱' : '💻'} <b>${p.name}</b> ${p.isHost ? '<small style="color:#f0b84a">[房主]</small>' : ''}</span>
          <small style="color:#8ee07a">${p.id === netMgr.myId ? netMgr.pingMs : (p.pingMs || 1)}ms</small>
        </div>`).join('');
      const bRows = Array.from({ length: botN }, (_, i) => `
        <div class="mp-pitem bot"><span>🤖 战术人机 #${i + 1}</span><small>AI</small></div>`).join('');
      const bKey = team === 'CT' ? 'botsCT' : 'botsT';
      return `
        <div class="mp-tbox ${team.toLowerCase()}">
          <div class="mp-thead">
            <span>${label} (${total}人)</span>
            <button type="button" class="mp-tjoin" data-jt="${team}">切换到 ${sideShort}</button>
          </div>
          <div class="mp-plist">${pRows}${bRows}${!total ? '<div style="color:#666;font-size:12px;padding:12px 0;text-align:center">空缺席位</div>' : ''}</div>
          <div class="mp-bstep">
            <span>${sideShort} 人机数量</span>
            <div>
              <button type="button" data-bk="${bKey}" data-bd="-1" ${!isHost || botN <= 0 ? 'disabled' : ''}>−</button>
              <b>${botN}</b>
              <button type="button" data-bk="${bKey}" data-bd="1" ${!isHost || botN >= 5 ? 'disabled' : ''}>+</button>
            </div>
          </div>
        </div>`;
    };

    const m = showMenu(`
      <div class="panel mp-panel">
        <div class="mp-top">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <h2 style="margin:0">${isHost ? '🏠 我的房间' : '🚀 已加入房间'}</h2>
            <span class="mp-room-pill">房间号：${rm.code}</span>
            <button type="button" class="mp-btn-act" id="mp-leave-room">${isHost ? '🔄 解散 / 更换房间号' : '🚪 离开房间 / 换房号'}</button>
          </div>
          <div class="mp-ping ${pingGood ? '' : 'warn'}">${pingBadge}</div>
        </div>

        <div class="mp-grid">
          <!-- 左栏：房间模式与阵营编队 -->
          <div class="mp-card">
            <h3><span>1. 对战模式与人机编队</span><small style="color:#aaa;font-weight:500">${isHost ? '你是房主，可自由配置' : '等待房主配置或直接选边'}</small></h3>
            <div class="row" style="margin:0 0 10px"><label style="width:72px">对战地图</label>
              <div class="seg" id="mp-map" style="flex-wrap:wrap">
                <button type="button" data-map="sandline" class="${(cfg.mapId || 'sandline') === 'sandline' ? 'on' : ''}" ${isHost ? '' : 'disabled'}>🏜 沙城</button>
                <button type="button" data-map="mirage" class="${cfg.mapId === 'mirage' ? 'on' : ''}" ${isHost ? '' : 'disabled'}>🕌 迷城</button>
                <button type="button" data-map="nuke" class="${cfg.mapId === 'nuke' ? 'on' : ''}" ${isHost ? '' : 'disabled'}>☢️ 核子</button>
                <button type="button" data-map="ancient" class="${cfg.mapId === 'ancient' ? 'on' : ''}" ${isHost ? '' : 'disabled'}>🏛 遗迹</button>
                <button type="button" data-map="inferno" class="${cfg.mapId === 'inferno' ? 'on' : ''}" ${isHost ? '' : 'disabled'}>🔥 小镇</button>
                <button type="button" data-map="redline" class="${cfg.mapId === 'redline' ? 'on' : ''}" ${isHost ? '' : 'disabled'}>🔴 红线 (1v1)</button>
              </div>
            </div>
            <div class="mp-modes">
              ${[
                ['1v1', '1对1 单挑', '纯真人 PK (0人机)'],
                ['1vN', '1对多 挑战', '1 人挑战多人/人机'],
                ['5v5', '5v5 标准竞技', '自动补齐人机至 5v5'],
                ['custom', '自定义 + 人机', '自由增减两边人机'],
              ].map(([k, t, d]) => `<button type="button" class="mp-mode ${cfg.mode === k ? 'on' : ''}" data-mm="${k}" ${isHost ? '' : 'disabled'}><b>${t}</b><small>${d}</small></button>`).join('')}
            </div>

            ${isAim ? `<div style="font-size:11px;color:#ffd978;margin:4px 0 6px">⚔️ 单挑模式开局将随机分配红蓝出生边且不换边，无经济系统，每回合对称发枪满甲</div>` : ''}
            <div class="mp-teams">
              ${renderTeamBox('CT', isAim ? '蓝方 (A边)' : '反恐精英 CT', ctPeers, cfg.botsCT || 0)}
              ${renderTeamBox('T', isAim ? '红方 (B边)' : '恐怖分子 T', tPeers, cfg.botsT || 0)}
            </div>
            <div class="mp-specbox">
              <span>👁 观战席 (${specPeers.length}人)：${specPeers.length ? specPeers.map(p => `<b${p.id === netMgr.myId ? ' style="color:#8ee07a"' : ''}>${escHtml(p.name)}</b>`).join(' · ') : '<small style="color:#777">暂无</small>'}</span>
              <button type="button" class="mp-tjoin" data-jt="SPEC">👁 进入观战</button>
            </div>

            <div class="row" style="margin-top:12px"><label style="width:92px">人机难度</label>
              <div class="seg" id="mp-diff">
                ${['easy', 'normal', 'hard', 'master', 'expert'].map(d => `<button type="button" data-d="${d}" class="${cfg.difficulty === d ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${{ easy: '简单', normal: '普通', hard: '困难', master: '大师', expert: '专家(无上限)' }[d]}</button>`).join('')}
              </div>
            </div>
            ${isAim ? `
            <div class="row"><label style="width:92px">武器多选</label>
              <div class="seg" id="mp-aimwpns">
                ${[['pistol', '🔫 手枪'], ['rifle', '⚡ 步枪'], ['sniper', '🎯 狙击']].map(([k, l]) => `<button type="button" data-aw="${k}" class="${aimWpns.includes(k) ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${l}</button>`).join('')}
              </div>
            </div>
            <div class="row"><label style="width:92px">胜利局数</label>
              <div class="seg" id="mp-rnd">
                ${[[5, '5局'], [9, '9局'], [13, '13局'], [16, '16局']].map(([v, l]) => `<button type="button" data-r="${v}" class="${cfg.winRounds === v ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${l}</button>`).join('')}
              </div>
              <span style="display:inline-flex;align-items:center;gap:4px;margin-left:8px;font-size:12px;color:#cfd5df">自定 <input type="number" id="mp-rnd-num" min="1" max="30" value="${cfg.winRounds || 9}" ${isHost ? '' : 'disabled'} style="width:54px;padding:3px 5px"></span>
            </div>` : `
            <div class="row"><label style="width:92px">金钱 / 赛制</label>
              <div class="seg" id="mp-money">
                ${[[800, '$800'], [16000, '$16000满钱']].map(([v, l]) => `<button type="button" data-m="${v}" class="${cfg.startMoney === v ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${l}</button>`).join('')}
              </div>
              <div class="seg" id="mp-rnd" style="margin-left:6px">
                ${[[6, '先赢6局'], [9, '先赢9局'], [13, 'MR12(13胜)']].map(([v, l]) => `<button type="button" data-r="${v}" class="${cfg.winRounds === v ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${l}</button>`).join('')}
              </div>
            </div>`}
          </div>

          <!-- 右栏：邀请朋友跨网进房 -->
          <div class="mp-card">
            <h3><span>2. 邀请朋友加入此房间</span><small style="color:#8ee07a">${isP2P ? '跨网直连' : '同网直连'}</small></h3>

            <div class="mp-netbar">
              <span>状态：<b>${escHtml(netMgr.routeLabel)}</b></span>
            </div>
            ${isP2P && isHost && !netMgr.activeBrokers.some(b => b !== 'Local-Fast') ? `<div style="margin:-4px 0 8px;padding:5px 9px;background:rgba(255,180,50,0.14);border:1px solid rgba(255,180,50,0.4);border-radius:4px;font-size:11px;color:#ffd26a">⚠ 正在准备跨网房间… 请稍等 1–2 秒后再让朋友输入房号加入</div>` : ''}
            ${isP2P && isHost && netMgr.hostLastEvent ? `<div style="margin:-4px 0 8px;padding:5px 9px;background:rgba(255,180,50,0.14);border:1px solid rgba(255,180,50,0.4);border-radius:4px;font-size:11px;color:#ffd26a">⚠ ${escHtml(netMgr.hostLastEvent)}</div>` : ''}

            <div style="background:rgba(240,184,74,0.1);border:1px solid rgba(240,184,74,0.38);border-radius:6px;padding:10px 12px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
              <span style="font-size:13px;color:#ddd">朋友点<b>「我是加入者」</b>输入房间号：</span>
              <b style="font:900 24px/1 monospace;color:#ffd978;letter-spacing:4px">${rm.code}</b>
            </div>

            <div class="row" style="margin-top:6px"><label style="width:72px">我的昵称</label>
              <input type="text" id="mp-name" value="${draftName}" maxlength="12" style="flex:1;font-size:15px">
              <button type="button" class="kb-btn" id="mp-savename" style="padding:6px 10px">更新昵称</button>
            </div>

            <div class="qr-wrap">
              <canvas class="qr-cv" id="mp-qr"></canvas>
              <div style="font-size:12px;line-height:1.5;color:#cfd5df;flex:1">
                <div>或让朋友直接用 <b>iPad / 手机相机扫码</b>（免输房号直进）：</div>
                <div class="mp-url">${shareUrl}</div>
                <div style="display:flex;gap:6px;align-items:center;margin-top:4px;flex-wrap:wrap">
                  <button type="button" class="kb-btn" id="mp-copyurl" style="padding:5px 10px;font-size:11px">📋 复制房间链接</button>
                  ${isP2P ? `<button type="button" class="kb-btn" id="mp-toggle-relay" style="padding:5px 10px;font-size:11px;${settings.relayFallback !== false ? 'border-color:#8ee07a;color:#8ee07a;background:rgba(142,224,122,0.12)' : 'color:#aab2bf'}">🔄 自动中转：${settings.relayFallback !== false ? '开' : '关'}</button>` : ''}
                  ${isP2P ? `<button type="button" class="kb-btn" id="mp-toggle-manual" style="padding:5px 10px;font-size:11px">🛡 备用邀请码</button>` : ''}
                </div>
              </div>
            </div>

            ${isP2P && manualOpen ? `
            <div class="mp-manual">
              <div><b>🛡 备用邀请码</b>：① 房主点「生成邀请码」发给朋友 → ② 朋友粘贴点「生成确认码」发回房主 → ③ 房主粘贴点「完成连接」</div>
              <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
                <button type="button" class="kb-btn" id="mp-mk-inv" style="padding:4px 8px">① 生成邀请码</button>
                <button type="button" class="kb-btn" id="mp-acc-inv" style="padding:4px 8px">② 粘贴生成确认码</button>
                <button type="button" class="kb-btn" id="mp-fin-ans" style="padding:4px 8px">③ 粘贴完成连接</button>
              </div>
              <input type="text" id="mp-man-in" value="${manualCodeOut}" placeholder="在此粘贴对方发来的邀请码或确认码…">
              ${manualStatus ? `<div style="color:#8ee07a;margin-top:4px">${manualStatus}</div>` : ''}
            </div>` : ''}

            ${touchCtl.isTabletDevice ? `
            <div class="row" style="margin-top:10px;background:rgba(34,112,185,0.18);padding:8px 10px;border-radius:5px">
              <span style="flex:1;font-size:12px;color:#bfe3ff">🎯 陀螺仪瞄准：<b>${touchCtl.gyroGranted ? '已开启' : '未开启'}</b></span>
              <button type="button" class="bknife-btn primary" id="mp-gyro-perm">一键开启陀螺仪</button>
            </div>` : ''}
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;gap:12px;flex-wrap:wrap">
          <div style="display:flex;gap:10px">
            <button type="button" class="btn" id="mp-back" style="width:160px">退出回主菜单</button>
            <button type="button" class="btn" id="mp-switch-room" style="width:auto;min-width:190px;white-space:nowrap">${isHost ? '🔄 换房号 / 改加入' : '🚪 退出并换房间'}</button>
          </div>
          ${isHost
            ? `<button type="button" class="btn primary" id="mp-start" style="width:280px;text-align:center">${rm.inMatch ? '重新开始联机比赛' : '🚀 开始联机比赛'}</button>`
            : `<div style="color:#8ee07a;font-size:15px;font-weight:700">${rm.inMatch ? '正在进入战局…' : '✅ 已进入房间，等待房主开始比赛…'}</div>`}
        </div>
      </div>`);

    const qrCv = m.querySelector('#mp-qr');
    if (qrCv) drawQrCode(qrCv, shareUrl);

    const leaveToChooser = () => {
      uiActionGen++;
      connecting = false;
      connErr = '';
      hostDraftCode = genRoomCode();
      netMgr.disconnect(true);
      drawUI();
    };
    bindBackTap(m.querySelector('#mp-leave-room'), leaveToChooser);
    bindBackTap(m.querySelector('#mp-switch-room'), leaveToChooser);

    m.querySelectorAll('#mp-map button').forEach(b => b.onclick = () => {
      const next = b.dataset.map;
      if (next === 'redline') netMgr.setConfig({ mapId: 'redline', mode: '1v1', winRounds: settings.aimWinRounds || 9, aimWeapons: normalizeAimWeapons(settings.aimWeapons) });
      else netMgr.setConfig({ mapId: next });
    });
    m.querySelectorAll('.mp-mode').forEach(b => b.onclick = () => netMgr.setConfig({ mode: b.dataset.mm }));
    m.querySelectorAll('.mp-tjoin').forEach(b => b.onclick = () => netMgr.setTeam(b.dataset.jt));
    m.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => {
      const k = b.dataset.bk, d = +b.dataset.bd;
      netMgr.setConfig({ [k]: Math.max(0, Math.min(5, (cfg[k] || 0) + d)) });
    });
    m.querySelectorAll('#mp-diff button').forEach(b => b.onclick = () => netMgr.setConfig({ difficulty: b.dataset.d }));
    m.querySelectorAll('#mp-money button').forEach(b => b.onclick = () => netMgr.setConfig({ startMoney: +b.dataset.m }));
    m.querySelectorAll('#mp-rnd button').forEach(b => b.onclick = () => netMgr.setConfig({ winRounds: +b.dataset.r }));
    const mpRndNum = m.querySelector('#mp-rnd-num');
    if (mpRndNum) mpRndNum.onchange = () => {
      const v = Math.max(1, Math.min(30, Math.floor(Number(mpRndNum.value) || 9)));
      netMgr.setConfig({ winRounds: v });
    };
    m.querySelectorAll('#mp-aimwpns button').forEach(b => b.onclick = () => {
      const k = b.dataset.aw;
      let next;
      if (aimWpns.includes(k)) {
        if (aimWpns.length <= 1) return;
        next = aimWpns.filter(x => x !== k);
      } else {
        next = normalizeAimWeapons([...aimWpns, k]);
      }
      netMgr.setConfig({ aimWeapons: next });
    });

    const lobNameInp = m.querySelector('#mp-name');
    lobNameInp.oninput = () => { draftName = lobNameInp.value; };
    m.querySelector('#mp-savename').onclick = () => {
      commitName(lobNameInp.value);
      netMgr.syncLoadout();
    };

    const copyBtn = m.querySelector('#mp-copyurl');
    if (copyBtn) copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(shareUrl);
        copyBtn.textContent = '✅ 已复制链接！';
        setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = '📋 复制房间链接'; }, 1800);
      } catch { }
    };

    bindManualOfflineHandlers(m, () => rm.code);

    const gpBtn = m.querySelector('#mp-gyro-perm');
    if (gpBtn) gpBtn.onclick = async () => { await touchCtl.handleGyroButtonTap(); drawUI(); };

    const stBtn = m.querySelector('#mp-start');
    if (stBtn) stBtn.onclick = () => netMgr.hostStartMatch();
    bindBackTap(m.querySelector('#mp-back'), () => { uiActionGen++; pendingLobbyDraw = false; renderLobbyIfOpen = null; netMgr.onProgress = null; netMgr.disconnect(true); mainMenu(); });
    if (sameStage && prevScroll > 0) { const pEl = m.querySelector('.mp-panel'); if (pEl) pEl.scrollTop = prevScroll; }

    if (prevFocusId) {
      const f = m.querySelector('#' + prevFocusId);
      if (f && f.tagName === 'INPUT') {
        f.focus();
        try { if (prevSelStart !== null) f.setSelectionRange(prevSelStart, prevSelEnd); } catch { }
      }
    }
  };

  renderLobbyIfOpen = drawUI;
  drawUI();

  if (reuseExisting && netMgr.connected && netMgr.room) return;
  if (initRoom && initRole === 'client') {
    await doJoinRoom(initRoom);
  } else if (initRoom && initRole === 'host') {
    await doCreateHostRoom(initRoom);
  }
}

function enterPlayingUI() {
  renderLobbyIfOpen = null;
  netMgr.onProgress = null;
  closeMenus();
  hud.toggleMap(false);
  view.yaw = game.local.yaw; view.pitch = 0; view.spectating = null; game.spectating = null;
  view.specMode = 'first'; game.specMode = 'first'; view.specXray = false;
  view.freePos.set(CENTER.x, 420, CENTER.z + 400);
  view.freeYaw = 0; view.freePitch = -0.35;
  if (game.local.team !== 'SPEC') {
    vm.setTeam(game.local.team); vm.id = null; vm.setWeapon(game.local.activeId(), true, game.local.activeFinish());
  }
  document.getElementById('hud').classList.remove('hidden');
  hud.board.classList.remove('final', 'show');
  hud.toggleBoard(false);
  state = 'playing';
  menuCamera = false;
  frameMsHead = 0; frameMsCount = 0;
  vsyncDtState.err = 0;
  syncTouchUI();
  renderer.shadowMap.needsUpdate = true;
  syncBgHostTicker();
  restartLoop();
  requestLock();
  updateClickHint();
}

function returnToLobby() {
  hud.toggleBoard(false);
  hud.board.classList.remove('final', 'show');
  hud.toggleBuy(false);
  hud.toggleKnives(false);
  hud.toggleMap(false);
  exitLock();
  closeMenus();
  game.netRole = 'offline';
  state = 'menu';
  stopBgHostTicker();
  menuCamera = true;
  document.getElementById('hud').classList.add('hidden');
  syncTouchUI();
  if (netMgr.connected && netMgr.room) {
    multiplayerMenu('', 'choose', true);
  } else {
    mainMenu();
  }
}

function startGame(team, diff, customOpts = null) {
  if (netMgr.connected) netMgr.disconnect(true);
  game.startMatch(team, diff, settings.name, settings.knifeId, settings.knifeFinish, settings.weaponSkins, settings.characterStyle, customOpts);
  game.phase = 'freeze';
  enterPlayingUI();
}
hud.onQuit = () => { hud.toggleBoard(false); hud.board.classList.remove('final', 'show'); exitLock(); mainMenu(); };
hud.onReturnLobby = () => {
  if (netMgr.isHost()) netMgr.hostStopMatch();
  returnToLobby();
};
hud.onRematch = () => {
  if (netMgr.isHost()) netMgr.hostStartMatch();
};

function openPause(force = false) {
  if (state === 'paused' && !force) return;
  state = 'paused';
  syncBgHostTicker();
  syncTouchUI();
  exitLock();
  const curT = game.local?.team || 'CT';
  const fsBtn = isNativeApp() ? `<button class="btn" id="p-fs">切换全屏</button>` : '';
  const mpLobbyBtn = netMgr.connected ? `<button class="btn" id="p-lobby">🌐 返回联机大厅</button>` : '';
  const isOnlinePause = game.netRole === 'host' || game.netRole === 'client';
  const pauseTitle = isOnlinePause ? '设置（联机进行中）' : (touchCtl.active ? '设置' : '已暂停');
  const diagBoxHtml = renderDiagCardHtml();
  const m = showMenu(`
    <div class="panel" style="width:390px">
      <h2>${pauseTitle} ${netMgr.connected ? `<small style="font-size:13px;color:#8ee07a">(${netMgr.pingMs}ms)</small>` : ''}</h2>
      <div class="btns" style="width:100%">
        <button class="btn primary" id="p-resume">继续游戏</button>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
          <button type="button" class="kb-btn" data-sw="CT" ${curT === 'CT' ? 'style="border-color:#5aa9ff;color:#8fb5ec"' : ''}>切到 CT</button>
          <button type="button" class="kb-btn" data-sw="T" ${curT === 'T' ? 'style="border-color:#f0b84a;color:#ffd978"' : ''}>切到 T</button>
          <button type="button" class="kb-btn" data-sw="SPEC" ${curT === 'SPEC' ? 'style="border-color:#9b88ff;color:#d6ccff"' : ''}>👁 观战</button>
        </div>
        <button class="btn" id="p-knives">🔥 更换武器红皮与刀具</button>
        <button class="btn" id="p-settings">${touchCtl.active ? '参数设置（灵敏度/陀螺仪/键位）' : '设置（含陀螺仪/雷达）'}</button>
        <button class="btn" id="p-keys">操作说明</button>
        ${mpLobbyBtn}
        ${fsBtn}
        <button class="btn" id="p-quit">退出到主菜单</button>
      </div>
      ${diagBoxHtml}
    </div>`, 'pause');
  bindDiagCard(m);
  m.querySelector('#p-resume').onclick = resume;
  m.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => {
    const t = b.dataset.sw;
    if (netMgr.connected) {
      netMgr.setTeam(t);
    } else if (game.switchLocalTeam(t)) {
      lastRoundSeen = -1;
      if (t !== 'SPEC') vm.setTeam(t);
    }
    restoreLastSpecModel();
    view.specMode = 'first';
    game.specMode = 'first';
    view.spectating = null;
    game.spectating = null;
    if (t === 'SPEC') { hud.toggleBuy(false); hud.toggleKnives(false); }
    resume();
  });
  m.querySelector('#p-knives').onclick = () => { closeMenus(); state = 'playing'; hud.toggleKnives(true); syncTouchUI(); };
  m.querySelector('#p-settings').onclick = () => settingsMenu(() => openPause(true));
  m.querySelector('#p-keys').onclick = () => keysMenu(() => openPause(true));
  const plb = m.querySelector('#p-lobby');
  if (plb) plb.onclick = () => {
    if (netMgr.isHost()) netMgr.hostStopMatch();
    returnToLobby();
  };
  const pfs = m.querySelector('#p-fs'); if (pfs) pfs.onclick = () => window.__nativeHost.toggleFullscreen?.();
  m.querySelector('#p-quit').onclick = () => { closeMenus(); mainMenu(); };
}
function resume() { closeMenus(); state = 'playing'; syncBgHostTicker(); syncTouchUI(); requestLock(); }

function keysMenu(back) {
  const kb = a => (settings.keys[a] || []).map(keyLabel).join(' / ') || '未绑定';
  const k = [
    ['移动', [kb('forward'), kb('left'), kb('back'), kb('right')].join(' ')], ['跳跃', kb('jump')], ['蹲下', kb('duck')], ['静步', kb('walk')],
    ['开火', '左键'], ['开镜 / 重击 / 近投', '右键'], ['换弹', kb('reload')], ['安放 C4 / 拆弹 / 拾取', kb('use')],
    ['主武器 / 副武器 / 刀', `${kb('slot1')} / ${kb('slot2')} / ${kb('slot3')}`], ['投掷物循环 / C4', `${kb('slot4')} / ${kb('slot5')}`],
    ['高爆手雷 / 闪光弹', `${kb('nadeHe')} / ${kb('nadeFlash')}`], ['烟雾弹 / 燃烧瓶·弹', `${kb('nadeSmoke')} / ${kb('nadeFire')}`],
    ['上一把武器 / 丢弃', `${kb('lastWeapon')} / ${kb('drop')}`], ['雷达缩小 / 放大', `${kb('radarOut')} / ${kb('radarIn')}`],
    ['检视武器 / 转刀', kb('inspect')], ['CS2 刀具库', kb('armory')], ['购买菜单', kb('buy')], ['计分板 + 全图雷达', kb('scoreboard')],
    ['大地图', kb('map')], ['观战切换玩家', '左键 / 右键 / 1-9'], ['观战切视角 / 透视', '空格 / X（仅单机或观战席可用）'], ['暂停', 'Esc'],
  ];
  const m = showMenu(`<div class="panel"><div class="panel-head"><h2>操作说明</h2><button type="button" class="btn btn-back-top" id="k-back-top">← 返回</button></div>
    <div class="sub">完全按 CS2 默认键位。按 <b>K</b> 可随时切换爪子刀、蝴蝶刀、M9 刺刀、刺刀、骷髅匕首、廓尔喀刀及 8 款经典涂装，按 <b>3</b> 切刀，按 <b>F</b> 触发专属转刀/甩刀检视动作。</div>
    <div class="keys">${k.map(([a, b]) => `<div><span>${a}</span><kbd>${b}</kbd></div>`).join('')}</div>
    <div class="sub" style="margin-top:14px">投掷物：左键 = 远投，右键 = 近抛，左右键同时 = 中距离。安放 C4：包点内按住 E 自动切包安放，或切换到 C4 按住左键 3.2 秒。拆弹：对准炸弹按住 E（10 秒，拆弹器 5 秒）。</div>
    <div class="btns panel-foot" style="width:200px"><button type="button" class="btn" id="k-back">返回</button></div></div>`);
  bindBackTap(m.querySelector('#k-back'), back);
  bindBackTap(m.querySelector('#k-back-top'), back);
}

function settingsMenu(back) {
  const s = settings, x = s.crosshair;
  const layNorm = normalizeTouchLayout(s.touchLayout);
  const layCustomCount = Object.keys(layNorm.items).length;
  const libTotal = BUILTIN_TOUCH_PRESETS.length + (s.touchLayoutLibrary?.length || 0);
  const laySummary = `${layCustomCount > 0 ? '自定义布局' : '默认布局'} · ${layNorm.split ? '底栏已独立拆开' : '底栏合并'}`;
  const m = showMenu(`<div class="panel"><div class="panel-head"><h2>设置</h2><button type="button" class="btn btn-back-top" id="s-back-top">← 保存并返回</button></div>
    <div class="row"><label>鼠标灵敏度</label><input type="range" id="s-sens" min="0.1" max="6" step="0.01" value="${s.sens}"><input type="number" id="s-sensn" step="0.01" value="${s.sens}"></div>
    <div class="row"><label>原始输入</label><input type="checkbox" id="s-raw" ${s.rawInput ? 'checked' : ''}> <span class="sub">与 CS2 灵敏度换算一致（0.022°/计数）</span></div>
    <div class="row"><label>滚轮跳跃</label><input type="checkbox" id="s-wheel" ${s.wheelJump ? 'checked' : ''}> <span class="sub">开启后滚轮=跳跃（连跳用）</span></div>
    <div class="row"><label>主音量</label><input type="range" id="s-vol" min="0" max="1" step="0.01" value="${s.volume}"></div>
    <div class="row"><label>语音播报</label><input type="checkbox" id="s-voice" ${s.voice ? 'checked' : ''}></div>
    <div class="row"><label>渲染分辨率</label>
      <div style="flex:1;display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;align-items:center;gap:10px">
          <div class="seg" id="s-respre">${[[0.5, '50% 性能'], [0.75, '75% 高清'], [0.85, '85% 超清'], [1.0, '100% 原生满清(推荐)'], [1.25, '125% 超采样(高负载)']].map(([v, lbl]) => `<button data-rs="${v}" class="${Math.abs((s.resScale ?? 1) - v) < 0.02 ? 'on' : ''}">${lbl}</button>`).join('')}</div>
          <b id="s-reslbl" style="color:#8ee07a;font-size:12px;font-variant-numeric:tabular-nums;margin-left:auto">${renderedResolutionText()}</b>
        </div>
        <div style="display:flex;align-items:center;gap:10px">
          <input type="range" id="s-res" min="0.5" max="1.25" step="0.05" value="${s.resScale ?? 1.0}">
          <label style="width:auto;font-size:12px;color:#aaa"><input type="checkbox" id="s-drs" ${s.autoDrs ? 'checked' : ''} style="vertical-align:-2px;margin-right:4px">低帧自动降分辨率</label>
        </div>
        <div id="s-reshint" class="sub" style="display:none;color:#ffd24a;margin-top:-2px"></div>
      </div>
    </div>
    <div class="row"><label>画面比例 (拉伸)</label>
      <div class="seg" id="s-aspect">${[['native', '自动适应'], ['16:9', '16:9 宽屏'], ['16:10', '16:10'], ['4:3', '4:3 经典 (人物拉宽)']].map(([k, l]) => `<button data-ar="${k}" class="${(s.aspectRatio || 'native') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    </div>
    <div class="row"><label>目标帧率</label><div class="seg" id="s-fpscap">${[[120, '120 FPS（高刷推荐）'], [144, '144 FPS'], [240, '240 FPS'], [60, '60 FPS'], [0, '浏览器默认']].map(([v, lbl]) => `<button data-fps="${v}" class="${(s.targetFps ?? 120) === v ? 'on' : ''}">${lbl}</button>`).join('')}</div></div>
    <div class="row"><label>画质</label><div class="seg" id="s-q">${['high', 'medium', 'low'].map(q => `<button data-q="${q}" class="${s.quality === q ? 'on' : ''}">${{ high: '高（软阴影 + 环境反射）', medium: '均衡（推荐高帧）', low: '竞技（极速）' }[q]}</button>`).join('')}</div></div>
    ${isWindows && winGpu.tier === 'software' ? `<div class="sub" style="margin:-2px 0 8px;padding:8px 10px;border-left:3px solid #f0b84a;background:rgba(240,184,74,0.1);border-radius:4px;color:#ffe09a">⚠️ 检测到当前 Windows 浏览器处于<b>软件渲染模式</b>（未启用独立/核显 GPU，会非常卡顿）。请在 Chrome / Edge「设置 → 系统」开启<b>“使用图形加速（硬件加速）”</b>并重启浏览器。</div>` : ''}
    ${renderDiagCardHtml()}
    <div class="row"><label>人物建模</label><div class="seg" id="s-char">${['realistic', 'classic'].map(c => `<button data-cs="${c}" class="${(s.characterStyle || 'realistic') === c ? 'on' : ''}">${{ realistic: '写实人体（新）', classic: '经典原版（保留）' }[c]}</button>`).join('')}</div></div>
    <div class="row"><label>阴影</label><input type="checkbox" id="s-shadow" ${s.shadows ? 'checked' : ''}><label style="width:auto;margin-left:30px">雷达旋转</label><input type="checkbox" id="s-rrot" ${s.radarRotate ? 'checked' : ''}><label style="width:auto;margin-left:30px">显示 FPS</label><input type="checkbox" id="s-fps" ${s.showFps ? 'checked' : ''}></div>
    <div class="row"><label>左上角雷达倍率</label>
      <div style="flex:1;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div class="seg" id="s-rzpre">${[[0.55, '0.55× 全图'], [0.75, '0.75× 广角'], [0.9, '0.9× 标准'], [1.25, '1.25× 近景'], [1.65, '1.65× 特写']].map(([v, lbl]) => `<button data-rzp="${v}" class="${Math.abs((s.radarZoom ?? 0.9) - v) < 0.04 ? 'on' : ''}">${lbl}</button>`).join('')}</div>
        <input type="range" id="s-rz" min="0.45" max="2.2" step="0.05" value="${s.radarZoom}" style="min-width:120px">
        <b id="s-rzlbl" style="color:#ffd24a;font-size:12px;min-width:42px">${(+s.radarZoom || 0.9).toFixed(2).replace(/\.?0+$/, '')}×</b>
      </div>
    </div>
    <h2 style="font-size:18px;margin-top:16px">📱 iPad 触屏与陀螺仪</h2>
    <div class="row"><label>下蹲按键模式</label><div class="seg" id="s-crouch">${[['toggle', '点击切换 (推荐)'], ['hold', '长按']].map(([k, l]) => `<button data-cm="${k}" class="${(s.crouchMode || 'toggle') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row"><label>静步按键模式</label><div class="seg" id="s-walk">${[['toggle', '点击切换 (推荐)'], ['hold', '长按']].map(([k, l]) => `<button data-wm="${k}" class="${(s.walkMode || 'toggle') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row"><label>辅助瞄准 (准星吸附)</label><div class="seg" id="s-aimassist">${[[true, '开启（推荐）'], [false, '关闭']].map(([k, l]) => `<button data-aa="${k}" class="${(s.aimAssist ?? true) === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row"><label>触屏操控界面</label><div class="seg" id="s-touch">${[['auto', '自动识别 iPad'], ['on', '强制开启'], ['off', '关闭']].map(([k, l]) => `<button data-tm="${k}" class="${(s.touchMode || 'auto') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row"><label>陀螺仪模式</label>
      <div class="seg" id="s-gyro">${[['always', '全程开启'], ['scope', '仅开镜开启'], ['off', '关闭']].map(([k, l]) => `<button data-gm="${k}" class="${(s.gyroMode || 'always') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <button type="button" class="bknife-btn" id="s-gyro-perm" style="margin-left:8px">授权 iPad 陀螺仪</button>
    </div>
    <div class="row"><label>陀螺仪空间</label>
      <div class="seg" id="s-gspace">${[['player', '自然空间（推荐，竖持/斜持/平放通用）'], ['local', '屏幕空间（仅跟屏幕，适合躺玩）']].map(([k, l]) => `<button data-gs="${k}" class="${(s.gyroSpace || 'player') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    </div>
    <div class="row"><label>水平灵敏度 (左右)</label>
      <input type="range" id="s-gsensx" min="0.1" max="5" step="0.05" value="${s.gyroSensX ?? s.gyroSens ?? 1.35}">
      <b id="s-gsensxlbl" style="color:#7cc4ff;font-size:12px;min-width:44px">${(+(s.gyroSensX ?? s.gyroSens ?? 1.35)).toFixed(2)}×</b>
      <label style="width:auto;margin-left:14px"><input type="checkbox" id="s-ginvx" ${s.gyroInvertX ? 'checked' : ''}> 水平反转</label>
    </div>
    <div class="row"><label>垂直灵敏度 (上下)</label>
      <input type="range" id="s-gsensy" min="0.1" max="5" step="0.05" value="${s.gyroSensY ?? s.gyroSens ?? 1.35}">
      <b id="s-gsensylbl" style="color:#7cc4ff;font-size:12px;min-width:44px">${(+(s.gyroSensY ?? s.gyroSens ?? 1.35)).toFixed(2)}×</b>
      <label style="width:auto;margin-left:14px"><input type="checkbox" id="s-ginvy" ${s.gyroInvertY ? 'checked' : ''}> 垂直反转</label>
    </div>
    <div class="row"><label>方向测试与校准</label>
      <div style="display:flex;align-items:center;gap:10px;flex:1;flex-wrap:wrap">
        <canvas id="s-gyro-pad" width="112" height="58" style="background:rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.16);border-radius:6px;flex-shrink:0"></canvas>
        <div style="flex:1;min-width:190px;display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <button type="button" class="bknife-btn" id="s-gyro-cal">🎯 一键校准方向</button>
            <button type="button" class="bknife-btn${s.gyroCal ? '' : ' hidden'}" id="s-gyro-cal-reset">恢复默认</button>
          </div>
          <div class="sub" id="s-gyro-cal-msg">${s.gyroCal ? '已使用自定义方向校准，晃动设备可实时预览' : '晃动 iPad 观察绿点：向右转→点右移，向上抬→点上移'}</div>
        </div>
      </div>
    </div>
    ${isIOSAltBrowser ? `<div class="sub" id="s-120hz-tip" style="margin:-2px 0 10px;padding:8px 10px;border-left:3px solid #f0b84a;background:rgba(240,184,74,0.08);border-radius:4px;color:#f3ddb0">⚠️ <b>当前正在使用 ${isIOSChrome ? 'iPad Chrome' : 'iPad 第三方浏览器'}</b>：受苹果系统限制，Chrome 等第三方浏览器<b>没有</b>「高级 / Feature Flags」开关，系统锁死 60Hz。<br>要开启原生 120Hz，请用 <b>Safari 浏览器标签页</b>（不要用桌面快捷方式，需 ProMotion 120Hz 机型如 iPad Pro），再到系统「设置 → App → Safari 浏览器 → 高级 → Feature Flags」关闭 <code>Prefer Page Rendering Updates near 60fps</code>，然后<b>上滑彻底划掉 Safari 后重开</b>。<br><button type="button" class="bknife-btn" id="s-copy-url" style="margin-top:6px">📋 复制网址去 Safari 打开</button></div>`
      : `<div class="sub" id="s-120hz-tip" style="margin:-4px 0 8px">💡 iPad Safari 默认锁定 60Hz：请直接用 <b>Safari 标签页</b>打开（Chrome 无「高级」设置会锁 60Hz），并在系统「设置 → App → Safari 浏览器 → 高级 → Feature Flags」关闭 <code>Prefer Page Rendering Updates near 60fps</code> 后<b>上滑彻底重开 Safari</b> 解锁原生 120Hz。${isStandalonePWA && isTabletDevice ? ' 若从主屏幕快捷方式打开仍锁 60Hz，请改用 Safari 浏览器标签页直接打开。' : ''}</div>`}
    <div class="row"><label>触屏键位布局</label>
      <div style="flex:1;display:flex;flex-direction:column;gap:6px">
        <div class="sub">当前：<b style="color:#ffd978">${laySummary}</b>（支持自由拖动含最底部栏在内的全部按键、单独拆开底栏、分享与导入键位码）</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="bknife-btn primary" id="s-touch-edit">🎛 自定义按键位置 / 拆开底栏</button>
          <button type="button" class="bknife-btn" id="s-touch-lib">📚 键位码库 (${libTotal})</button>
          <button type="button" class="bknife-btn" id="s-touch-copy">📋 复制当前键位码</button>
        </div>
      </div>
    </div>
    <h2 style="font-size:18px;margin-top:18px">准星</h2>
    <div style="display:flex;gap:24px"><div style="flex:1">
      <div class="row"><label>颜色</label><input type="color" id="x-color" value="${x.color}"></div>
      <div class="row"><label>长度</label><input type="range" id="x-size" min="0" max="10" step="0.5" value="${x.size}"></div>
      <div class="row"><label>间隙</label><input type="range" id="x-gap" min="-4" max="10" step="1" value="${x.gap}"></div>
      <div class="row"><label>粗细</label><input type="range" id="x-th" min="1" max="5" step="1" value="${x.thickness}"></div>
      <div class="row"><label>描边 / 中心点 / T 型 / 动态</label><input type="checkbox" id="x-out" ${x.outline ? 'checked' : ''}><input type="checkbox" id="x-dot" ${x.dot ? 'checked' : ''}><input type="checkbox" id="x-t" ${x.tStyle ? 'checked' : ''}><input type="checkbox" id="x-dyn" ${x.dynamic ? 'checked' : ''}></div>
    </div><canvas class="xhair-prev" id="x-prev" width="80" height="80"></canvas></div>
    <div class="btns panel-foot" style="width:420px;flex-direction:row"><button type="button" class="btn primary" id="s-back">保存并返回</button><button type="button" class="btn" id="s-keys">⌨ 自定义按键</button></div></div>`);
  const $ = id => m.querySelector(id);
  const prev = () => {
    const c = $('#x-prev'), ctx = c.getContext('2d'); ctx.clearRect(0, 0, 80, 80);
    const fake = { alive: true, zoom: 0, activeWeapon: () => null };
    const old = hud.cross; hud.cross = c; hud._crossKey = ''; hud.drawCrosshair(fake, {}); hud.cross = old; hud._crossKey = '';
  };
  const syncResUi = () => {
    const lbl = $('#s-reslbl'); if (lbl) lbl.textContent = renderedResolutionText();
    m.querySelectorAll('#s-respre button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.rs - s.resScale) < 0.02));
    const hint = $('#s-reshint');
    if (hint) {
      if (nativeDeviceDpr() >= 1.8 && (s.resScale ?? 1) > 1.01) {
        hint.textContent = '⚠️ Retina 屏 100% 已是物理点对点满清，125% 会超渲染 56% 像素，易导致 120Hz 掉帧。';
        hint.style.display = 'block';
      } else {
        hint.style.display = 'none';
      }
    }
  };
  syncResUi();
  const upd = () => {
    s.sens = +$('#s-sensn').value || s.sens; s.rawInput = $('#s-raw').checked; s.wheelJump = $('#s-wheel').checked;
    s.volume = +$('#s-vol').value; audio.setVolume(s.volume); s.voice = $('#s-voice').checked; audio.voice = s.voice;
    s.radarRotate = $('#s-rrot').checked; s.radarZoom = +$('#s-rz').value; s.showFps = $('#s-fps').checked;
    const rzl = $('#s-rzlbl'); if (rzl) rzl.textContent = `${s.radarZoom.toFixed(2).replace(/\.?0+$/, '')}×`;
    m.querySelectorAll('#s-rzpre button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.rzp - s.radarZoom) < 0.04));
    s.gyroSensX = +$('#s-gsensx').value;
    s.gyroSensY = +$('#s-gsensy').value;
    s.gyroSens = +((s.gyroSensX + s.gyroSensY) * 0.5).toFixed(2);
    s.gyroInvertX = $('#s-ginvx').checked;
    s.gyroInvertY = $('#s-ginvy').checked;
    const gsxl = $('#s-gsensxlbl'); if (gsxl) gsxl.textContent = `${s.gyroSensX.toFixed(2)}×`;
    const gsyl = $('#s-gsensylbl'); if (gsyl) gsyl.textContent = `${s.gyroSensY.toFixed(2)}×`;
    s.autoDrs = $('#s-drs').checked;
    const newRs = +$('#s-res').value;
    if (Math.abs(newRs - (s.resScale ?? 1)) > 0.001) { s.resScale = newRs; drsScale = 1; applyDpr(); syncResUi(); }
    if (!s.autoDrs && drsScale !== 1) { drsScale = 1; applyDpr(); syncResUi(); }
    if (s.shadows !== $('#s-shadow').checked) { s.shadows = $('#s-shadow').checked; renderer.shadowMap.enabled = s.shadows; renderer.shadowMap.needsUpdate = true; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }
    x.color = $('#x-color').value; x.size = +$('#x-size').value; x.gap = +$('#x-gap').value; x.thickness = +$('#x-th').value;
    x.outline = $('#x-out').checked; x.dot = $('#x-dot').checked; x.tStyle = $('#x-t').checked; x.dynamic = $('#x-dyn').checked;
    prev();
  };
  $('#s-sens').oninput = () => { $('#s-sensn').value = $('#s-sens').value; upd(); };
  $('#s-sensn').oninput = () => { $('#s-sens').value = $('#s-sensn').value; upd(); };
  m.querySelectorAll('#s-respre button').forEach(b => b.onclick = () => {
    s.resScale = +b.dataset.rs; $('#s-res').value = s.resScale; drsScale = 1; applyDpr(); syncResUi(); saveSettings();
  });
  m.querySelectorAll('#s-rzpre button').forEach(b => b.onclick = () => {
    s.radarZoom = +b.dataset.rzp; $('#s-rz').value = s.radarZoom; upd(); saveSettings();
  });
  m.querySelectorAll('#s-aspect button').forEach(b => b.onclick = () => {
    s.aspectRatio = b.dataset.ar; m.querySelectorAll('#s-aspect button').forEach(x => x.classList.toggle('on', x === b));
    resize(); syncResUi(); saveSettings();
  });
  m.querySelectorAll('input').forEach(i => { if (!i.oninput) i.oninput = upd; i.onchange = upd; });
  m.querySelectorAll('#s-fpscap button').forEach(b => b.onclick = () => { s.targetFps = +b.dataset.fps; m.querySelectorAll('#s-fpscap button').forEach(x => x.classList.toggle('on', x === b)); saveSettings(); restartLoop(); });
  m.querySelectorAll('#s-q button').forEach(b => b.onclick = () => { s.quality = b.dataset.q; m.querySelectorAll('#s-q button').forEach(x => x.classList.toggle('on', x === b)); setupQuality(); });
  m.querySelectorAll('#s-char button').forEach(b => b.onclick = () => { s.characterStyle = b.dataset.cs; m.querySelectorAll('#s-char button').forEach(x => x.classList.toggle('on', x === b)); game.setCharacterStyle(s.characterStyle); saveSettings(); });
  m.querySelectorAll('#s-crouch button').forEach(b => b.onclick = () => {
    s.crouchMode = b.dataset.cm;
    m.querySelectorAll('#s-crouch button').forEach(x => x.classList.toggle('on', x === b));
    saveSettings();
    if (touchCtl) { touchCtl.duckLatch = false; touchCtl.el?.duck?.classList.remove('latched', 'held'); }
  });
  m.querySelectorAll('#s-walk button').forEach(b => b.onclick = () => {
    s.walkMode = b.dataset.wm;
    m.querySelectorAll('#s-walk button').forEach(x => x.classList.toggle('on', x === b));
    saveSettings();
    if (touchCtl) { touchCtl.walkLatch = false; touchCtl.el?.walk?.classList.remove('latched', 'held'); }
  });
  m.querySelectorAll('#s-aimassist button').forEach(b => b.onclick = () => {
    s.aimAssist = b.dataset.aa === 'true';
    m.querySelectorAll('#s-aimassist button').forEach(x => x.classList.toggle('on', x === b));
    saveSettings();
  });
  m.querySelectorAll('#s-touch button').forEach(b => b.onclick = () => {
    s.touchMode = b.dataset.tm;
    m.querySelectorAll('#s-touch button').forEach(x => x.classList.toggle('on', x === b));
    syncTouchUI();
    saveSettings();
  });
  m.querySelectorAll('#s-gyro button').forEach(b => b.onclick = () => {
    s.gyroMode = b.dataset.gm;
    m.querySelectorAll('#s-gyro button').forEach(x => x.classList.toggle('on', x === b));
    if (s.gyroMode !== 'off' && touchCtl.gyroGranted && !touchCtl.gyroListening) {
      touchCtl.startGyroListener();
    }
    touchCtl.updateGyroPill();
    saveSettings();
  });
  m.querySelectorAll('#s-gspace button').forEach(b => b.onclick = () => {
    s.gyroSpace = b.dataset.gs;
    m.querySelectorAll('#s-gspace button').forEach(x => x.classList.toggle('on', x === b));
    touchCtl.resetTransient();
    saveSettings();
  });
  const copyUrlB = $('#s-copy-url');
  if (copyUrlB) copyUrlB.onclick = async () => {
    const url = (location.protocol === 'https:' || location.protocol === 'http:')
      ? location.href
      : 'https://azgg00.github.io/cs2-defusal/';
    const ok = await copyText(url);
    copyUrlB.textContent = ok ? '✅ 已复制！请打开 Safari 粘贴访问' : '⚠ 复制失败，请手动复制地址栏';
    setTimeout(() => { if (copyUrlB.isConnected) copyUrlB.textContent = '📋 复制网址去 Safari 打开'; }, 2400);
  };
  const gpB = $('#s-gyro-perm');
  if (gpB) gpB.onclick = async () => { await touchCtl.handleGyroButtonTap(); };
  const gPad = $('#s-gyro-pad');
  const gCalBtn = $('#s-gyro-cal');
  const gCalReset = $('#s-gyro-cal-reset');
  const gCalMsg = $('#s-gyro-cal-msg');
  let dotX = 0, dotY = 0, calFailTimer = null;
  const gyroPrevTimer = setInterval(() => {
    if (!m.isConnected) {
      clearInterval(gyroPrevTimer);
      if (calFailTimer) { clearTimeout(calFailTimer); calFailTimer = null; }
      touchCtl.cancelGyroCal();
      return;
    }
    if (!gPad) return;
    const invX = s.gyroInvertX ? -1 : 1;
    const invY = s.gyroInvertY ? -1 : 1;
    const stale = !touchCtl._gyroSampleAt || (performance.now() - touchCtl._gyroSampleAt) > 120;
    const vx = stale ? 0 : (touchCtl._gyroVelX || 0) * invX;
    const vy = stale ? 0 : -(touchCtl._gyroVelY || 0) * invY;
    dotX = Math.max(-44, Math.min(44, dotX * 0.72 + vx * 0.28));
    dotY = Math.max(-21, Math.min(21, dotY * 0.72 + vy * 0.28));
    const ctx = gPad.getContext('2d');
    const w = gPad.width, h = gPad.height, cx = w * 0.5, cy = h * 0.5;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx, 4); ctx.lineTo(cx, h - 4); ctx.moveTo(4, cy); ctx.lineTo(w - 4, cy); ctx.stroke();
    ctx.fillStyle = '#4dff7a';
    ctx.beginPath(); ctx.arc(cx + dotX, cy + dotY, 4.5, 0, Math.PI * 2); ctx.fill();
  }, 33);
  if (gCalBtn) gCalBtn.onclick = async () => {
    if (touchCtl._gyroCalState) {
      touchCtl.cancelGyroCal();
      if (calFailTimer) { clearTimeout(calFailTimer); calFailTimer = null; }
      gCalBtn.textContent = '🎯 一键校准方向';
      if (gCalMsg) gCalMsg.textContent = '已取消校准';
      return;
    }
    if ((s.gyroMode || 'always') === 'off') {
      if (gCalMsg) gCalMsg.textContent = '请先在上方将陀螺仪模式设为「全程开启」或「仅开镜开启」';
      return;
    }
    if (touchCtl.gyroNeedsPerm && !touchCtl.gyroGranted) {
      const ok = await touchCtl.requestGyroPermission();
      if (!ok) {
        if (gCalMsg) gCalMsg.textContent = '请先在系统弹窗中允许访问动作与方向传感器';
        return;
      }
    }
    if (calFailTimer) clearTimeout(calFailTimer);
    gCalBtn.textContent = '取消校准';
    touchCtl.startGyroCal((info) => {
      if (!m.isConnected) return;
      if (gCalMsg && info?.text) gCalMsg.textContent = info.text;
      if (info?.done) {
        if (calFailTimer) { clearTimeout(calFailTimer); calFailTimer = null; }
        gCalBtn.textContent = '🎯 一键校准方向';
        if (gCalReset) gCalReset.classList.remove('hidden');
        saveSettings();
      }
    });
    calFailTimer = setTimeout(() => {
      calFailTimer = null;
      if (!m.isConnected || !touchCtl._gyroCalState) return;
      touchCtl.cancelGyroCal();
      gCalBtn.textContent = '🎯 一键校准方向';
      if (gCalMsg) gCalMsg.textContent = '未检测到明显转动，请授权后重试';
    }, 10000);
  };
  if (gCalReset) gCalReset.onclick = () => {
    s.gyroCal = null;
    touchCtl.cancelGyroCal();
    touchCtl.resetTransient();
    if (calFailTimer) { clearTimeout(calFailTimer); calFailTimer = null; }
    if (gCalBtn) gCalBtn.textContent = '🎯 一键校准方向';
    gCalReset.classList.add('hidden');
    if (gCalMsg) gCalMsg.textContent = '已恢复默认方向';
    saveSettings();
  };
  $('#s-touch-edit').onclick = () => { upd(); saveSettings(); openTouchEditor(back); };
  $('#s-touch-lib').onclick = () => { upd(); saveSettings(); touchLayoutLibraryMenu(() => settingsMenu(back), back); };
  $('#s-touch-copy').onclick = async () => {
    const ok = await copyText(encodeTouchLayout(s.touchLayout));
    const btn = $('#s-touch-copy');
    if (btn) {
      btn.textContent = ok ? '✅ 已复制当前键位码！' : '⚠ 请点「键位码库」手动复制';
      setTimeout(() => { if (btn.isConnected) btn.textContent = '📋 复制当前键位码'; }, 1800);
    }
  };
  prev();
  bindDiagCard(m);
  const doBack = () => {
    try { upd(); saveSettings(); } catch (err) { console.warn('[DEFUSAL] settings back error:', err); }
    finally { back(); }
  };
  bindBackTap($('#s-back'), doBack);
  bindBackTap($('#s-back-top'), doBack);
  privAssist.bindSecretTrigger(m.querySelector('h2'));
  $('#s-keys').onclick = () => { upd(); saveSettings(); keybindMenu(() => settingsMenu(back)); };
}

function openTouchEditor(back) {
  closeMenus();
  touchCtl.openEditor({
    onSave: (draft) => {
      settings.touchLayout = normalizeTouchLayout(draft);
      saveSettings();
      touchCtl.applyLayout(settings.touchLayout);
      settingsMenu(back);
    },
    onSaveToLibrary: (name, draft) => saveLayoutToLibrary(name, draft),
    onCancel: () => {
      settingsMenu(back);
    },
  });
}

function touchLayoutLibraryMenu(back, rootBack = back) {
  const render = (msg = '') => {
    const curCode = encodeTouchLayout(settings.touchLayout);
    const curSplit = normalizeTouchLayout(settings.touchLayout).split;
    const myList = settings.touchLayoutLibrary || [];

    const renderCard = (entry, isBuiltin) => {
      const dec = entry.layout || decodeTouchLayout(entry.code);
      const spTxt = dec?.split ? '拆开底栏' : '合并底栏';
      const isActive = entry.code === curCode;
      return `
        <div class="tl-card ${isActive ? 'active' : ''}">
          <div class="tl-info">
            <div class="tl-name">
              <span class="tl-badge ${isBuiltin ? 'off' : 'usr'}">${isBuiltin ? '官方' : '自存'}</span>
              <b>${escHtml(entry.name)}</b>
              <span class="tl-badge">${spTxt}</span>
              ${isActive ? '<span class="tl-badge cur">当前使用</span>' : ''}
            </div>
            ${entry.desc ? `<div class="tl-desc">${escHtml(entry.desc)}</div>` : ''}
            <div class="tl-code">${escHtml(entry.code)}</div>
          </div>
          <div class="tl-acts">
            <button type="button" class="bknife-btn primary" data-tl-apply="${escHtml(entry.id)}" data-builtin="${isBuiltin ? '1' : '0'}">应用</button>
            <button type="button" class="bknife-btn" data-tl-copy="${escHtml(entry.code)}">复制码</button>
            ${isBuiltin ? '' : `<button type="button" class="bknife-btn" data-tl-del="${escHtml(entry.id)}" style="color:#ff8a80;border-color:rgba(255,100,90,0.45)">删除</button>`}
          </div>
        </div>`;
    };

    const m = showMenu(`
      <div class="panel" style="width:min(860px,95vw)">
        <div class="panel-head"><h2>📚 触屏键位码库</h2><button type="button" class="btn btn-back-top" id="tl-back-top">← 返回设置</button></div>
        <div class="sub">保存、分享或导入 iPad 触屏键位码（以 <code>DF1-</code> 开头），支持一键切换官方四指/陀螺仪狙击与自定义拆键方案。</div>

        <div class="row" style="margin-top:12px">
          <label>当前键位码</label>
          <input type="text" id="tl-cur-code" readonly value="${escHtml(curCode)}" style="flex:1;font-family:monospace;font-size:12px;color:#8ee07a">
          <button type="button" class="bknife-btn" id="tl-copy-cur">📋 复制 (${curSplit ? '已拆底栏' : '合并底栏'})</button>
        </div>

        <div class="row">
          <label>保存当前到库</label>
          <input type="text" id="tl-name" maxlength="24" placeholder="输入方案名称，如 我的四指AWP" style="flex:1">
          <button type="button" class="bknife-btn primary" id="tl-save-cur">💾 保存当前到库</button>
        </div>

        <div class="row">
          <label>导入键位码</label>
          <input type="text" id="tl-code" placeholder="粘贴 DF1-... 键位码" style="flex:1;font-family:monospace;font-size:12px">
          <button type="button" class="bknife-btn primary" id="tl-apply-code">⚡ 立即应用</button>
          <button type="button" class="bknife-btn" id="tl-imp-lib">➕ 导入并存到库</button>
        </div>

        <div class="kb-msg" id="tl-msg">${escHtml(msg)}</div>

        <div class="ksec-lbl" style="margin-top:10px">我的键位码库 (${myList.length})</div>
        <div class="tl-list">${myList.length ? myList.map(e => renderCard(e, false)).join('') : '<div style="color:#777;font-size:12px;padding:8px 0">暂无自存方案，可在上方点「保存当前到库」或从布局编辑器保存。</div>'}</div>

        <div class="ksec-lbl" style="margin-top:14px">官方推荐键位码库 (${BUILTIN_TOUCH_PRESETS.length})</div>
        <div class="tl-list">${BUILTIN_TOUCH_PRESETS.map(e => renderCard(e, true)).join('')}</div>

        <div class="btns panel-foot" style="width:420px;flex-direction:row;margin-top:16px">
          <button type="button" class="btn primary" id="tl-back">返回设置</button>
          <button type="button" class="btn" id="tl-open-edit">🎛 打开布局编辑器</button>
        </div>
      </div>`);

    const $ = id => m.querySelector(id);
    $('#tl-copy-cur').onclick = async () => {
      const ok = await copyText(curCode);
      render(ok ? '✅ 已复制当前键位码' : '⚠ 复制失败，请在左侧输入框长按全选复制');
    };
    $('#tl-save-cur').onclick = () => {
      const res = saveLayoutToLibrary($('#tl-name').value, settings.touchLayout);
      render(res.msg);
    };
    $('#tl-apply-code').onclick = () => {
      const dec = decodeTouchLayout($('#tl-code').value);
      if (!dec) { render('⚠ 键位码无效，请完整复制 DF1-... 内容'); return; }
      settings.touchLayout = dec;
      saveSettings();
      touchCtl.applyLayout(settings.touchLayout);
      render('✅ 已应用导入的键位码！');
    };
    $('#tl-imp-lib').onclick = () => {
      const res = saveLayoutToLibrary($('#tl-name').value || '导入方案', $('#tl-code').value);
      if (!res.ok) { render('⚠ 键位码无效，请完整复制 DF1-... 内容'); return; }
      render(res.msg);
    };
    m.querySelectorAll('[data-tl-apply]').forEach(btn => btn.onclick = () => {
      const id = btn.dataset.tlApply, isB = btn.dataset.builtin === '1';
      const entry = isB ? BUILTIN_TOUCH_PRESETS.find(x => x.id === id) : settings.touchLayoutLibrary.find(x => x.id === id);
      const dec = entry ? decodeTouchLayout(entry.code) : null;
      if (!dec) { render('⚠ 方案解析失败'); return; }
      settings.touchLayout = dec;
      saveSettings();
      touchCtl.applyLayout(settings.touchLayout);
      render(`✅ 已应用方案「${entry.name}」`);
    });
    m.querySelectorAll('[data-tl-copy]').forEach(btn => btn.onclick = async () => {
      const ok = await copyText(btn.dataset.tlCopy);
      render(ok ? '✅ 已复制该方案键位码' : '⚠ 浏览器未授予剪贴板权限');
    });
    m.querySelectorAll('[data-tl-del]').forEach(btn => btn.onclick = () => {
      const id = btn.dataset.tlDel;
      settings.touchLayoutLibrary = settings.touchLayoutLibrary.filter(x => x.id !== id);
      saveSettings();
      render('已删除该自存方案');
    });
    $('#tl-open-edit').onclick = () => openTouchEditor(rootBack);
    bindBackTap($('#tl-back'), back);
    bindBackTap($('#tl-back-top'), back);
  };
  render();
}

// 自定义按键：每个动作可绑定主/副两个按键；点击后按下新键，Esc 取消，Backspace/Delete 清空；重复绑定会自动从旧动作移除
function keybindMenu(back) {
  const render = (msg = '') => {
    const rows = KEY_ACTIONS.map(([a, label]) => {
      const b = settings.keys[a] || [];
      return `<div class="kb-row"><span>${label}</span>${[0, 1].map(i => `<button class="kb-btn${b[i] ? '' : ' empty'}" data-a="${a}" data-i="${i}">${keyLabel(b[i])}</button>`).join('')}</div>`;
    }).join('');
    const m = showMenu(`<div class="panel" style="width:min(820px,94vw)"><div class="panel-head"><h2>自定义按键</h2><button type="button" class="btn btn-back-top" id="kb-back-top">← 返回</button></div>
      <div class="sub">点击按钮后按下新按键 · <b>Esc</b> 取消 · <b>Backspace / Delete</b> 清空 · 开火/开镜固定为鼠标左/右键，Esc 固定为暂停</div>
      <div class="kb-msg">${msg}</div>
      <div class="kb-grid">${'<div class="kb-row kb-head"><span>动作</span><span>主按键</span><span>副按键</span></div>'.repeat(2)}${rows}</div>
      <div class="btns panel-foot" style="width:420px;flex-direction:row;margin-top:18px"><button type="button" class="btn primary" id="kb-back">保存并返回</button><button type="button" class="btn" id="kb-reset">恢复默认</button></div></div>`);
    m.querySelectorAll('.kb-btn').forEach(btn => btn.onclick = () => {
      const a = btn.dataset.a, i = +btn.dataset.i;
      btn.textContent = '按下新按键…'; btn.classList.add('wait');
      keyCapture = (code) => {
        keyCapture = null;
        if (code === 'Escape') { render(); return; }
        const list = settings.keys[a] || (settings.keys[a] = []);
        if (code === 'Backspace' || code === 'Delete') { list[i] = null; settings.keys[a] = list.filter(Boolean); saveSettings(); render('已清空'); return; }
        let moved = '';
        for (const [o, lbl] of KEY_ACTIONS) {
          if (o === a) continue;
          const ol = settings.keys[o] || [];
          if (ol.includes(code)) { settings.keys[o] = ol.filter(c => c !== code); moved = `（已从「${lbl}」移除）`; }
        }
        const cur = [list[0] || null, list[1] || null].map(c => (c === code ? null : c));
        cur[i] = code;
        settings.keys[a] = cur.filter(Boolean);
        saveSettings();
        render(`「${KEY_ACTIONS.find(x => x[0] === a)[1]}」→ ${keyLabel(code)} ${moved}`);
      };
    });
    const doKbBack = () => { keyCapture = null; saveSettings(); back(); };
    bindBackTap(m.querySelector('#kb-back'), doKbBack);
    bindBackTap(m.querySelector('#kb-back-top'), doKbBack);
    m.querySelector('#kb-reset').onclick = () => { settings.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); saveSettings(); render('已恢复默认按键'); };
  };
  render();
}

const clickHint = document.createElement('div'); clickHint.className = 'click-hint hidden'; clickHint.textContent = '点击画面以继续'; document.body.appendChild(clickHint);
let _hintVis = false;
function updateClickHint() {
  const show = state === 'playing' && !locked && !touchCtl.active && !uiModalOpen() && game.phase !== 'gameover';
  if (show !== _hintVis) { _hintVis = show; clickHint.classList.toggle('hidden', !show); }
}

// 队友头顶标识（CS2 风格：队伍色倒三角 + 名字，穿墙可见；被墙挡住或较远时只显示图标）
const allyLayer = document.createElement('div');
allyLayer.className = 'ally-layer';
document.body.appendChild(allyLayer);
const allyEls = new Map();
const _amk = new THREE.Vector3(), _amEye = new THREE.Vector3();
let allyLosT = 0, _allyLayerVis = null;
function updateAllyMarkers(dt) {
  const me = game.local;
  const show = state !== 'menu' && me && !menuCamera;
  if (show !== _allyLayerVis) { _allyLayerVis = show; allyLayer.style.display = show ? '' : 'none'; }
  if (!show) return;
  const fp = game.fpPlayer();
  const xrayOn = !me.alive && view.specXray && canSpecEnemies();
  const W2 = innerWidth / 2, H2 = innerHeight / 2;
  allyLosT -= dt;
  const doLos = allyLosT <= 0;
  if (doLos) allyLosT = 0.12;
  camera.getWorldPosition(_amEye);
  for (const p of game.players) {
    let el = allyEls.get(p.id);
    const want = p.alive && p !== fp && (xrayOn || p.team === me.team);
    if (!want) { if (el && el._vis) { el.style.display = 'none'; el._vis = false; } continue; }
    if (!el) {
      el = document.createElement('div');
      el.innerHTML = '<span class="am-name"></span><i class="am-tri"></i>';
      allyLayer.appendChild(el);
      el._name = el.firstChild; el._vis = false; el._los = true; el._cls = '';
      allyEls.set(p.id, el);
    }
    _amk.set(p.pos.x, p.pos.y + p.height + 10, p.pos.z);
    const dist = _amk.distanceTo(_amEye);
    _amk.project(camera);
    if (_amk.z > 1 || _amk.z < -1 || Math.abs(_amk.x) > 1.05 || Math.abs(_amk.y) > 1.05) {
      if (el._vis) { el.style.display = 'none'; el._vis = false; }
      continue;
    }
    if (xrayOn) {
      el._los = true;
    } else if (doLos) {
      const dx = p.pos.x - _amEye.x, dy = p.pos.y + p.eye - _amEye.y, dz = p.pos.z - _amEye.z;
      const dl = Math.hypot(dx, dy, dz) || 1;
      el._los = !world.raycastAny(_amEye.x, _amEye.y, _amEye.z, dx / dl, dy / dl, dz / dl, dl) && !game.smokeBlocks(_amEye, _sTp.set(p.pos.x, p.pos.y + p.eye, p.pos.z));
    }
    const cls = `ally-mk ${p.team.toLowerCase()}${xrayOn ? ' named xray' : (el._los && dist < 2200 ? ' named' : '')}${p.inv.c4 ? ' c4' : ''}`;
    if (cls !== el._cls) { el._cls = cls; el.className = cls; }
    const label = xrayOn ? `${p.name} · ${p.health}HP${p.inv.c4 ? ' · C4' : ''}` : (p.name + (p.inv.c4 ? ' · C4' : ''));
    if (el._name.textContent !== label) el._name.textContent = label;
    const sc = Math.max(0.62, Math.min(1, 900 / Math.max(1, dist)));
    const tr = `translate3d(${(Math.round((_amk.x * W2 + W2) * 2) * 0.5).toFixed(1)}px,${(Math.round((-_amk.y * H2 + H2) * 2) * 0.5).toFixed(1)}px,0) translate(-50%,-100%) scale(${sc.toFixed(2)})`;
    if (el._tr !== tr) { el._tr = tr; el.style.transform = tr; }
    if (!el._vis) { el.style.display = ''; el._vis = true; }
  }
}

const fpsEl = document.createElement('div');
const smokeVeil = document.createElement('div');
smokeVeil.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4;opacity:0;background:radial-gradient(ellipse at center, rgba(168,164,156,0.9) 0%, rgba(150,146,138,0.97) 60%, rgba(128,124,118,1) 100%)';
document.body.appendChild(smokeVeil);
let _veilOp = '0';
fpsEl.style.cssText = 'position:fixed;right:8px;bottom:110px;font:600 11px monospace;color:#9f9;z-index:11;pointer-events:none;text-shadow:0 1px 1px #000';
document.body.appendChild(fpsEl);

// ---------------- 相机（CS2 原生第一视角 + 第一视角观战，零对象分配）----------------
let menuCamera = true, menuT = 0;
const scopeEl = document.getElementById('scope'), flashEl = document.getElementById('flash');
let _scopeVis = false, _flashOp = '0';
let _lastSpec = null, _specYaw = 0, _specPitch = 0, _specMdx = 0, _specMdy = 0;

function shortAngDiff(a, b) {
  const d = (a - b) % (Math.PI * 2);
  if (!Number.isFinite(d)) return 0;
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

function updateCamera(dt) {
  const me = game.local;
  if (menuCamera || !me) {
    menuT += dt * 0.05;
    const c = CENTER;
    const span = Math.max(map?.worldW || 4608, map?.worldH || 4608);
    const rad = map?.id === 'redline' ? 920 : Math.round(span * 0.33);
    const hgt = (c.y || 0) + (map?.id === 'redline' ? 620 : 900);
    camera.position.set(c.x + Math.cos(menuT) * rad, hgt, c.z + Math.sin(menuT) * rad);
    camera.lookAt(c.x, c.y || 0, c.z);
    if (Math.abs(camera.fov - BASE_VFOV) > 0.01) { camera.fov = BASE_VFOV; camera.updateProjectionMatrix(); }
    return;
  }
  let fov = BASE_VFOV;
  if (me.alive) {
    if (_lastSpec) {
      restoreLastSpecModel();
      vm.setTeam(me.team); vm.id = null; vm.setWeapon(me.activeId(), false, me.activeFinish());
    }
    view.spectating = null;
    game.spectating = null;
    view.specMode = 'first';
    game.specMode = 'first';
    view.specXray = false;
    if (me.model) me.model.root.visible = false;
    const eye = me.pos.y + me.eye + (me.stepSmooth || 0);
    camera.position.set(me.pos.x, eye, me.pos.z);
    const sh = game.shakeAmt;
    const shake = sh > 0 ? (Math.random() - 0.5) * sh * 1.5 * DEG : 0;
    const ap = me.aimPunch;
    camera.rotation.set(
      view.pitch + me.punch.p * 0.45 * DEG + me.viewPunch * 0.25 * DEG + (ap ? ap.p : 0) * DEG + shake,
      view.yaw - me.punch.y * 0.45 * DEG + (ap ? ap.y : 0) * DEG + shake,
      (ap ? ap.r : 0) * DEG
    );
    const w = me.activeWeapon();
    const scoped = !!(w && w.scoped && me.zoom > 0);
    if (scoped && w.zoom) fov = hfovToV(w.zoom[me.zoom - 1]);
    if (scoped !== _scopeVis) { _scopeVis = scoped; scopeEl.classList.toggle('hidden', !scoped); }
    vm.visible = !scoped;
    const r = me.flashUntil - game.time;
    const op = r > 0 ? String(+Math.min(1, r / Math.max(0.6, me.flashDur * 0.55)).toFixed(3)) : '0';
    if (op !== _flashOp) { _flashOp = op; flashEl.style.opacity = op; }
  } else {
    if (!canFreeSpectate() && view.specMode !== 'first') {
      view.specMode = 'first';
      game.specMode = 'first';
      view.specXray = false;
    }
    if (view.specMode === 'free') {
      restoreLastSpecModel();
      game.spectating = null;
      game.specMode = 'free';
      if (me.model && me.team !== 'SPEC') me.model.root.visible = true;
      camera.position.copy(view.freePos);
      camera.rotation.set(view.freePitch, view.freeYaw, 0);
      if (_scopeVis) { _scopeVis = false; scopeEl.classList.add('hidden'); }
      vm.visible = false;
      if (_flashOp !== '0') { _flashOp = '0'; flashEl.style.opacity = '0'; }
    } else {
    // CS2 第一视角 / 第三人称跟随观战
    const allowEnemy = canSpecEnemies();
    let t = view.spectating;
    if (!t || !t.alive || (!allowEnemy && t.team !== me.team)) {
      view.spectating = null;
      cycleSpectate(1);
      t = view.spectating;
    }
    game.spectating = t;
    game.specMode = view.specMode;
    if (!t) {
      restoreLastSpecModel();
      if (_scopeVis) { _scopeVis = false; scopeEl.classList.add('hidden'); }
      vm.visible = false;
      if (_flashOp !== '0') { _flashOp = '0'; flashEl.style.opacity = '0'; }
    } else if (view.specMode === 'third') {
      restoreLastSpecModel();
      if (t.model) t.model.root.visible = true;
      if (me.model && me.team !== 'SPEC') me.model.root.visible = true;
      const px = t.pos.x, py = t.pos.y + t.eye + 8, pz = t.pos.z;
      const cp = Math.cos(view.chasePitch);
      const dx = Math.sin(view.chaseYaw) * cp;
      const dy = -Math.sin(view.chasePitch);
      const dz = Math.cos(view.chaseYaw) * cp;
      const hit = world.raycast(px, py, pz, dx, dy, dz, view.chaseDist);
      const dist = hit ? Math.max(18, hit.t - 10) : view.chaseDist;
      camera.position.set(px + dx * dist, py + dy * dist, pz + dz * dist);
      camera.lookAt(px, py, pz);
      if (_scopeVis) { _scopeVis = false; scopeEl.classList.add('hidden'); }
      vm.visible = false;
      if (_flashOp !== '0') { _flashOp = '0'; flashEl.style.opacity = '0'; }
    } else {
      if (t !== _lastSpec) {
        restoreLastSpecModel();
        _lastSpec = t;
        _specYaw = t.yaw;
        _specPitch = t.pitch;
        _specMdx = 0; _specMdy = 0;
        vm._previewing = false;
        vm.setTeam(t.team);
        vm.id = null;
        vm.setWeapon(t.activeId(), false, t.activeFinish());
        if (t.reloadUntil > game.time && t.activeWeapon()?.reload) {
          const w0 = t.activeWeapon();
          vm.reload(w0.reload);
          vm.reloadT = Math.max(0, w0.reload - (t.reloadUntil - game.time));
        }
      } else {
        // 同步被观战者中途切枪/拾取武器，并以高帧率平滑插值 AI 转向角
        const tid = t.activeId(), tfin = t.activeFinish();
        if (vm.id !== tid || (tid && vm._activeFin !== tfin)) {
          vm.setTeam(t.team);
          vm.setWeapon(tid, true, tfin);
        }
        const kAng = Math.min(1, 1 - Math.exp(-dt * 42));
        const dy = shortAngDiff(t.yaw, _specYaw) * kAng;
        const dp = (t.pitch - _specPitch) * kAng;
        _specYaw += dy;
        _specPitch += dp;
        _specMdx = -dy * 220;
        _specMdy = -dp * 220;
      }
      // 立即隐藏被观战者自身第三人称头部/身体，防止遮挡第一人称镜头，同时显示本地玩家阵亡遗体
      if (t.model) t.model.root.visible = false;
      if (me.model && me.team !== 'SPEC') me.model.root.visible = true;

      const eye = t.pos.y + t.eye + (t.stepSmooth || 0);
      camera.position.set(t.pos.x, eye, t.pos.z);
      const sh = game.shakeAmt;
      const shake = sh > 0 ? (Math.random() - 0.5) * sh * 1.5 * DEG : 0;
      const ap = t.aimPunch;
      camera.rotation.set(
        _specPitch + t.punch.p * 0.45 * DEG + t.viewPunch * 0.25 * DEG + (ap ? ap.p : 0) * DEG + shake,
        _specYaw - t.punch.y * 0.45 * DEG + (ap ? ap.y : 0) * DEG + shake,
        (ap ? ap.r * 0.45 : 0) * DEG
      );

      const w = t.activeWeapon();
      const scoped = !!(w && w.scoped && t.zoom > 0);
      if (scoped && w.zoom) fov = hfovToV(w.zoom[t.zoom - 1]);
      if (scoped !== _scopeVis) { _scopeVis = scoped; scopeEl.classList.toggle('hidden', !scoped); }
      vm.visible = !scoped;

      const r = t.flashUntil - game.time;
      const op = r > 0 ? String(+Math.min(1, r / Math.max(0.6, t.flashDur * 0.55)).toFixed(3)) : '0';
      if (op !== _flashOp) { _flashOp = op; flashEl.style.opacity = op; }
    }
    }
  }
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

// 视野中的敌人（雷达显示）与准星身份识别（支持自身与第一视角观战目标，零对象分配）
let spotT = 0, tidT = 0, targetId = null;
const _sEye = new THREE.Vector3(), _sFwd = new THREE.Vector3(), _sTp = new THREE.Vector3(), _sDir = new THREE.Vector3();
function updateTargetId(dt) {
  tidT -= dt; if (tidT > 0) return; tidT = 0.05;
  const fp = game.fpPlayer(); targetId = null;
  if (!fp || !fp.alive) return;
  fp.eyePos(_sEye); fp.forward(_sFwd);
  const wh = world.raycast(_sEye.x, _sEye.y, _sEye.z, _sFwd.x, _sFwd.y, _sFwd.z, 4000);
  const lim = wh ? wh.t : 4000;
  let best = null, bd = lim;
  for (const p of game.players) {
    if (p === fp || !p.alive) continue;
    const r = rayPlayer(p, _sEye.x, _sEye.y, _sEye.z, _sFwd.x, _sFwd.y, _sFwd.z, bd);
    if (r && r.t < bd && !game.smokeBlocks(_sEye, p.eyePos(_sTp))) { bd = r.t; best = p; }
  }
  targetId = best;
}
function updateSpotting(dt) {
  spotT -= dt; if (spotT > 0) return; spotT = 0.15;
  const me = game.local; if (!me || !me.alive) return;
  me.eyePos(_sEye); me.forward(_sFwd);
  for (const p of game.players) {
    if (p.team === me.team || !p.alive) continue;
    _sTp.set(p.pos.x, p.pos.y + p.height * 0.7, p.pos.z);
    _sDir.subVectors(_sTp, _sEye); const dist = _sDir.length();
    if (dist < 1e-3) continue;
    _sDir.divideScalar(dist);
    if (_sDir.dot(_sFwd) < 0.5) continue;
    if (world.raycastAny(_sEye.x, _sEye.y, _sEye.z, _sDir.x, _sDir.y, _sDir.z, dist)) continue;
    if (game.smokeBlocks(_sEye, _sTp)) continue;
    (p.spottedBy || (p.spottedBy = {}))[me.team] = game.time + 1.2;
  }
}

// ---------------- 120Hz 高精度渲染主循环（突破低电量浏览器节能模式 rAF 30 帧硬限制）----------------
let last = performance.now(), fpsAcc = 0, fpsN = 0, lastRoundSeen = -1, frameCount = 0;
let avgWorkMs = 1.5, avgFrameMs = 8.33, lastShadowAt = 0, rafPeakHz = 0;
let lastRenderStepAt = performance.now(), lastSimStepAt = performance.now();
const FRAME_RING_CAP = 180;
const frameMsRing = new Float32Array(FRAME_RING_CAP);
const frameMsSortBuf = new Float32Array(FRAME_RING_CAP);
let frameMsHead = 0, frameMsCount = 0, lastCurFps = 0, lastP95FrameMs = 8.3, lastHitchRatePct = 0;
let lastPlayAvgFrameMs = 0, lastPlayWorkMs = 0, lastPlayPresentHz = 0;
const vsyncDtState = { err: 0 };
let drsLastChangeAt = 0, drsBadStreak = 0, drsGoodStreak = 0, drsUpCount = 0, drsBouncedUntil = 0, drsLastUpAt = 0;

function computeFrameStats() {
  const nativeMaxHz = isNativeApp() ? Math.max(60, Number(window.__nativeHost?.displayMaxHz) || Number(window.__nativeHost?.maxHz) || 120) : 60;
  const refHz = isWindows
    ? Math.max(60, rafPeakHz || rafNativeHz || 60)
    : Math.max(60, isNativeApp() ? nativeMaxHz : (rafNativeHz || 60));
  if (frameMsCount < 5) return { p95FrameMs: lastPlayAvgFrameMs || avgFrameMs, hitchRatePct: 0, refHz };
  const view = frameMsSortBuf.subarray(0, frameMsCount);
  view.set(frameMsRing.subarray(0, frameMsCount));
  view.sort();
  const p95 = view[Math.min(frameMsCount - 1, Math.floor(frameMsCount * 0.95))];
  const budgetMs = 1000 / Math.min(120, refHz);
  const hitchTh = refHz >= 88 ? Math.max(14.5, budgetMs * 1.72) : Math.max(28, budgetMs * 1.75);
  let hitches = 0;
  for (let i = 0; i < frameMsCount; i++) if (view[i] >= hitchTh) hitches++;
  return { p95FrameMs: +p95.toFixed(1), hitchRatePct: +((hitches / frameMsCount) * 100).toFixed(1), refHz };
}

function getLagDiagnosis() {
  const fs = computeFrameStats();
  lastP95FrameMs = fs.p95FrameMs;
  lastHitchRatePct = fs.hitchRatePct;
  const ver = isNativeApp() && window.__nativeHost.appVersion
    ? String(window.__nativeHost.appVersion).slice(0, 12)
    : (typeof window !== 'undefined' && window.__BUILD_VERSION__) ? String(window.__BUILD_VERSION__) : 'dev';
  return diagnoseLag({
    isWindows,
    winGpuTier: winGpu.tier,
    gpuRenderer: winGpu.renderer,
    fps: lastCurFps || (avgFrameMs > 0 ? Math.round(1000 / avgFrameMs) : 0),
    presentHz: lastPlayPresentHz || (isNativeApp() ? (Number(window.__nativeHost?.presentHz) || 0) : 0),
    refHz: fs.refHz,
    targetFps: settings.targetFps ?? 120,
    avgFrameMs: lastPlayAvgFrameMs || avgFrameMs,
    p95FrameMs: fs.p95FrameMs,
    avgWorkMs: lastPlayWorkMs || avgWorkMs,
    hitchRatePct: fs.hitchRatePct,
    drsScale,
    resScale: settings.resScale ?? 1.0,
    resText: renderedResolutionText(),
    quality: settings.quality,
    connected: !!netMgr.connected,
    netRole: game.netRole,
    routeLabel: netMgr.routeLabel || '',
    pingMs: netMgr.pingMs || 0,
    jitterMs: netMgr.jitterMs || 0,
    snapHz: netMgr.snapHz || 0,
    interpMs: Math.round((netMgr.interpDelay || 0) * 1000),
    extrapPct: netMgr.extrapPct || 0,
    version: ver,
    isNativeApp: isNativeApp(),
    nativeBuild: isNativeApp() ? (Number(window.__nativeHost?.nativeBuild) || 1) : 0,
    hasNativeBridge: Boolean(window.__nativeHost?.netBridge?.directTurnPort),
    physIf: window.__nativeHost?.netBridge?.physIf || '',
  });
}

function renderDiagCardHtml() {
  const d = getLagDiagnosis();
  const color = d.severity === 'bad' ? '#ff7b7b' : d.severity === 'warn' ? '#ffd24a' : '#8ee07a';
  const bg = d.severity === 'bad' ? 'rgba(220,55,45,0.14)' : d.severity === 'warn' ? 'rgba(240,184,74,0.11)' : 'rgba(142,224,122,0.10)';
  const safeDetail = escHtml(d.detail).replace(/\n/g, '<br>');
  const fixResBtn = d.suggestNativeRes
    ? `<button type="button" class="kb-btn" data-diag-native-res="1" style="padding:4px 9px;font-size:11px">⚡ 切回 100% 原生满清</button>`
    : '';
  return `<div class="diag-card" style="margin:10px 0 8px;padding:9px 11px;border-left:3px solid ${color};background:${bg};border-radius:5px;font-size:12px;line-height:1.45;text-align:left">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <b style="color:${color}">🔍 卡顿自检：${escHtml(d.title)}</b>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${fixResBtn}<button type="button" class="kb-btn" data-diag-copy="1" style="padding:4px 9px;font-size:11px">📋 复制诊断报告</button></div>
    </div>
    <div style="color:#d6dce6;margin-top:4px;font-variant-numeric:tabular-nums">${safeDetail}</div>
    <div style="color:#b8c2d0;margin-top:3px">${escHtml(d.advice)}</div>
  </div>`;
}

function bindDiagCard(root) {
  const fixBtn = root?.querySelector('[data-diag-native-res]');
  if (fixBtn) {
    fixBtn.onclick = () => {
      settings.resScale = 1.0;
      drsScale = 1;
      applyDpr();
      saveSettings();
      const rsEl = root.querySelector('#s-res'); if (rsEl) rsEl.value = 1.0;
      root.querySelectorAll('#s-respre button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.rs - 1.0) < 0.02));
      const lbl = root.querySelector('#s-reslbl'); if (lbl) lbl.textContent = renderedResolutionText();
      const hint = root.querySelector('#s-reshint'); if (hint) hint.style.display = 'none';
      fixBtn.textContent = '✅ 已切回 100%';
    };
  }
  const btn = root?.querySelector('[data-diag-copy]');
  if (!btn) return;
  btn.onclick = async () => {
    const d = getLagDiagnosis();
    const ok = await copyText(d.reportText);
    btn.textContent = ok ? '✅ 已复制报告！' : '⚠ 复制失败';
    setTimeout(() => { if (btn.isConnected) btn.textContent = '📋 复制诊断报告'; }, 2000);
  };
}

function renderStep(now) {
  const tWork0 = performance.now();
  lastRenderStepAt = now;
  const rawDtMs = now - last; last = now;
  const clampedMs = Math.min(120, Math.max(0.5, rawDtMs));
  const rawDt = Math.min(0.05, clampedMs / 1000);
  const capFps = settings.targetFps ?? 120;
  const vsyncHz = isNativeApp()
    ? ((capFps > 0 && capFps <= 65) ? 60 : Math.max(60, Number(window.__nativeHost?.displayMaxHz) || 120))
    : (pacerMode === 'raf'
      ? (rafNativeHz >= 100
        ? ((capFps > 0 && capFps < 240 && rafNativeHz > capFps * 1.15) ? capFps : Math.round(rafNativeHz))
        : (rafNativeHz >= 55 && rafNativeHz <= 66 ? 60 : 0))
      : 0);
  const simDtMs = snapVSyncDtMs(rawDtMs, avgFrameMs, vsyncHz, vsyncDtState);
  let dt = Math.min(0.05, Math.max(0.0005, simDtMs / 1000));
  frameCount++;
  // 仅在对局游玩中采样原始帧间隔（绝不美化 FPS/P95/卡帧率），防止按 Esc 暂停查看诊断报告时被静态暂停帧覆盖真实掉帧数据
  if (state === 'playing') {
    frameMsRing[frameMsHead] = clampedMs;
    frameMsHead = (frameMsHead + 1) % FRAME_RING_CAP;
    if (frameMsCount < FRAME_RING_CAP) frameMsCount++;
    lastPlayAvgFrameMs = lastPlayAvgFrameMs > 0 ? (lastPlayAvgFrameMs * 0.92 + clampedMs * 0.08) : clampedMs;
    const curPres = isNativeApp() ? (Number(window.__nativeHost?.presentHz) || 0) : 0;
    if (curPres > 0) lastPlayPresentHz = curPres;
  }
  avgFrameMs = avgFrameMs * 0.92 + clampedMs * 0.08;
  fpsAcc += rawDt; fpsN++;
  if (fpsAcc > 0.45) {
    const curFps = Math.round(fpsN / fpsAcc);
    if (state === 'playing' || !lastCurFps) lastCurFps = curFps;
    const ms = (fpsAcc * 1000 / Math.max(1, fpsN)).toFixed(1);
    const isLowCap = !isNativeApp() && !allowSoftwarePacer && (settings.targetFps ?? 120) >= 90 && rafNativeHz < 72 && curFps <= 64;
    const capTag = (isWindows && winGpu.tier === 'software')
      ? ' · 软件渲染(请开硬件加速)'
      : isLowCap
        ? (isIOSChrome ? ' · Chrome限60Hz(换Safari开120)'
          : isIOSAltBrowser ? ' · 浏览器限60Hz(换Safari开120)'
          : isSafariWebKit ? ' · Safari 60Hz限帧'
          : '')
        : '';
    fpsEl.textContent = settings.showFps ? `${curFps} FPS · ${ms}ms${capTag}` : '';
    fpsAcc = 0; fpsN = 0;
  }

  const isOnline = game.netRole === 'host' || game.netRole === 'client';
  const shouldSim = !!(game.local && (state === 'playing' || (state === 'paused' && isOnline)));
  if (shouldSim) {
    if (game.round !== lastRoundSeen) {
      lastRoundSeen = game.round;
      _lastSpec = null;
      view.yaw = game.local.yaw; view.pitch = 0; view.spectating = null; game.spectating = null;
      if (game.local.team !== 'SPEC') {
        view.specMode = 'first'; game.specMode = 'first'; view.specXray = false;
        vm.setTeam(game.local.team); vm.id = null; vm.setWeapon(game.local.activeId(), true, game.local.activeFinish());
      } else if (view.specMode !== 'free') {
        view.specMode = 'first'; game.specMode = 'first';
      }
    }
    if (game.phase === 'gameover') {
      if (locked) exitLock();
      if (!touchCtl.editing && !touchCtl.root.classList.contains('hidden')) syncTouchUI();
    }
    const c = state === 'playing'
      ? buildCmd(dt)
      : { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: view.yaw, pitch: view.pitch, attack: false, attack2: false, reload: false, use: false };
    // 60Hz/120Hz 全程恒定单步积分（避免 15.6ms~25ms 波动边界处在 1 步与 2 步间往复抖动），仅在 <32FPS 大帧间隔下启用安全子步进
    const n = Math.min(3, Math.max(1, Math.ceil(dt / (1 / 32))));
    const h = dt / n;
    for (let i = 0; i < n; i++) game.update(h, c, i < n - 1, dt);
    lastSimStepAt = now;
    if (!game.local.alive) { view.yaw = game.local.yaw; }
    updateSpotting(dt);
    updateTargetId(dt);
  }
  updateCamera(dt);
  sky.position.copy(camera.position);
  setSmokeCamera(camera.position);
  {
    let veil = 0;
    for (const s of game.grenades.smokes) if (s.camInside > veil) veil = s.camInside;
    const vs = veil > 0.01 ? String(+(veil * 0.9).toFixed(2)) : '0';
    if (vs !== _veilOp) { _veilOp = vs; smokeVeil.style.opacity = vs; }
  }
  audio.updateListener(camera);

  const me = game.local;
  const fp = game.fpPlayer();
  if (me && state !== 'menu') {
    if (fp && fp.alive) {
      const mdx = me.alive ? (vm._mdx || 0) : _specMdx;
      const mdy = me.alive ? (vm._mdy || 0) : _specMdy;
      vm.update(dt, { speed: fp.speed2D(), onGround: fp.onGround, vy: fp.vel.y, mouseDX: mdx, mouseDY: mdy, duck: fp.duck, pinPulled: fp.pinPulled });
    }
    vm._mdx = 0; vm._mdy = 0; _specMdx = 0; _specMdy = 0;
    hud.update(dt, {
      spectating: view.spectating,
      specMode: view.specMode,
      specXray: view.specXray,
      canSeeAll: me.team === 'SPEC' || (!me.alive && canSpecEnemies()) || privAssist.isRadarEspActive(),
      canSwitchSpecMode: canFreeSpectate(),
      freePos: view.freePos,
      freeYaw: view.freeYaw,
      hideCross: !me.alive && (view.specMode !== 'first' || !view.spectating),
      spread: fp && fp.alive ? ((fp === me && privAssist.isNoSpreadActive()) ? 0 : inaccuracy(fp, fp.activeWeapon())) : 0,
      targetId,
    });
    touchCtl.updateHUDState(game, dt, view, canSpecEnemies(), canFreeSpectate());
  }
  if (settings.shadows) {
    if (state === 'menu' && menuCamera) {
      if (!menuShadowRendered) { renderer.shadowMap.needsUpdate = true; lastShadowAt = now; menuShadowRendered = true; }
    } else {
      menuShadowRendered = false;
      const doorDirty = !!map?._doorDirty;
      if (doorDirty) map._doorDirty = false;
      if (isWindows) {
        const isValve = !!map?.isValveMap;
        const winShadowMs = (game.phase === 'freeze' && frameCount > 4) ? (isValve ? 120 : 110)
          : winGpu.tier === 'software' ? (isValve ? 140 : 120)
          : winGpu.tier === 'igpu' ? (isValve ? 75 : 50)
          : (isValve ? (settings.quality === 'low' ? 80 : settings.quality === 'high' ? 33 : 50) : 33);
        if (doorDirty || now - lastShadowAt >= winShadowMs) { renderer.shadowMap.needsUpdate = true; lastShadowAt = now; }
      } else {
        // 120Hz 高刷（含 Mac 原生 ProMotion）均衡档 40Hz / 高画质 60Hz 动态阴影更新，降低 GPU 阴影通道尖峰且保持光影锐利
        let effShadowInt = shadowInterval;
        if (game.phase === 'freeze' && frameCount > 4) effShadowInt = isNativeApp() ? 6 : 8;
        else if (rafNativeHz >= 85) effShadowInt = Math.max(settings.quality === 'high' ? 2 : settings.quality === 'low' ? 4 : 3, shadowInterval);
        else if (!isNativeApp()) effShadowInt = (avgFrameMs > 17.8 || avgWorkMs > 8.5) ? Math.max(2, shadowInterval) : shadowInterval;
        if (doorDirty || frameCount % effShadowInt === 0) renderer.shadowMap.needsUpdate = true;
      }
    }
  }
  renderer.clear();
  if (composer) composer.render(dt); else renderer.render(scene, camera);
  let dc = renderer.info.render.calls, tri = renderer.info.render.triangles;
  if (fp && fp.alive && state !== 'menu' && vm.visible) {
    renderer.clearDepth();
    renderer.render(vm.scene, vm.camera);
    dc += renderer.info.render.calls;
    tri += renderer.info.render.triangles;
  }
  _lastDrawCalls = dc;
  _lastTris = tri;
  // WebKit 原生 rAF 在 prepareForDisplay 阶段统一提交一次 Metal 命令缓冲，避免主动 flush() 触发 ANGLE-Metal 双重提交开销
  privAssist.renderESP(game, camera, world, dt, state);
  updateAllyMarkers(dt);
  updateClickHint();

  // 开启「低帧自动降分辨率」时，采用滞回与冷却机制防 SwapChain 反复重建抖动
  const workMs = performance.now() - tWork0;
  avgWorkMs = avgWorkMs * 0.92 + workMs * 0.08;
  if (state === 'playing') {
    lastPlayWorkMs = lastPlayWorkMs > 0 ? (lastPlayWorkMs * 0.92 + workMs * 0.08) : workMs;
  }
  const drsEvery = rafNativeHz >= 180 ? 120 : 60;
  if (settings.autoDrs && state === 'playing' && (frameCount % drsEvery === 0)) {
    const fs = computeFrameStats();
    lastP95FrameMs = fs.p95FrameMs;
    lastHitchRatePct = fs.hitchRatePct;
    const refHz = isWindows ? Math.max(60, rafPeakHz || rafNativeHz || 60) : rafNativeHz;
    const maxGoal = (settings.targetFps > 0) ? settings.targetFps : 240;
    const activeHz = refHz >= 88 ? Math.min(maxGoal, Math.max(90, Math.round(refHz))) : 60;
    const budgetMs = 1000 / activeHz;
    const minDrs = isWindows
      ? (nativeDeviceDpr() <= 1.05 ? Math.max(0.60, +(0.85 / Math.max(0.5, baseDpr)).toFixed(2)) : 0.60)
      : 0.72;
    const wantDown = avgFrameMs > budgetMs * 1.22 || fs.p95FrameMs > budgetMs * 1.65;
    const wantUp = avgFrameMs < budgetMs * 1.03 && fs.p95FrameMs < budgetMs * 1.25 && drsScale < 1.0;
    if (wantDown) { drsBadStreak++; drsGoodStreak = 0; }
    else if (wantUp) { drsGoodStreak++; drsBadStreak = 0; }
    else { drsBadStreak = 0; drsGoodStreak = 0; }

    if (drsBadStreak >= 2 && drsScale > minDrs && (now - drsLastChangeAt) >= 3000) {
      drsBadStreak = 0;
      if (drsLastUpAt > 0 && (now - drsLastUpAt) < 20000) drsBouncedUntil = now + 60000;
      drsScale = Math.max(minDrs, +(drsScale - 0.08).toFixed(2));
      drsLastChangeAt = now;
      applyDpr();
    } else if (drsGoodStreak >= 8 && now >= drsBouncedUntil && drsUpCount < 2 && drsScale < 1.0 && (now - drsLastChangeAt) >= 10000) {
      drsGoodStreak = 0;
      drsUpCount++;
      drsLastUpAt = now;
      drsScale = Math.min(1.0, +(drsScale + 0.05).toFixed(2));
      drsLastChangeAt = now;
      applyDpr();
    }
  }
}

// 硬件 VSync 优先的 120Hz ProMotion 高刷调度器：
// 1) macOS 原生桌面应用已解锁 WebKit 120Hz PageRenderingUpdate，全程 1:1 绑定硬件 VSync rAF，零异步定时器撕裂与丢帧
// 2) 网页端默认锁定原生 VSync rAF（消除双 rAF 探针开销与单帧波动误切换）；仅当浏览器连续 10 帧被低电量节能锁死在 <=60Hz 且目标 >=90FPS 时接管
// 3) renderStep 全程异常隔离保护，任何单帧异常绝不中断主循环
const pacerCh = new MessageChannel();
let pacerTimer = 0, pacerRaf = 0, nextFrameAt = 0, loopGen = 0, pacerSpins = 0;
let rafProbeId = 0, rafProbeLast = 0, rafNativeHz = 120, throttledStreak = 0, pacerMode = 'raf';

function stopRafProbe() {
  if (rafProbeId) { cancelAnimationFrame(rafProbeId); rafProbeId = 0; }
  rafProbeLast = 0;
}

function startRafProbe() {
  if (rafProbeId || isNativeApp()) return;
  const probe = (t) => {
    if (isDocHidden() || pacerMode === 'raf') { rafProbeId = 0; rafProbeLast = 0; return; }
    if (rafProbeLast > 0) {
      const dtMs = t - rafProbeLast;
      if (dtMs > 1.5 && dtMs < 120) {
        const hz = 1000 / dtMs;
        rafNativeHz = rafNativeHz > 0 ? (rafNativeHz * 0.82 + hz * 0.18) : hz;
      }
    }
    rafProbeLast = t;
    rafProbeId = requestAnimationFrame(probe);
  };
  rafProbeId = requestAnimationFrame(probe);
}

let _renderErrorCount = 0, _lastRenderError = '';
function safeRenderStep(now) {
  try {
    renderStep(now);
  } catch (err) {
    _renderErrorCount++;
    _lastRenderError = String(err?.message || err);
    console.error('[DEFUSAL] renderStep error:', err);
  }
}

function startPacerLoop(gen, forceSoftwarePacer = false) {
  if (isDocHidden()) return;
  const target = settings.targetFps ?? 120;

  // 原生 macOS 桌面应用：全程使用已解锁 120Hz 的 WebKit 原生 VSync requestAnimationFrame
  if (isNativeApp()) {
    pacerMode = 'native-vsync';
    stopRafProbe();
    window.__nativeHost.setTargetFps?.(target);
    let lastPres = 0;
    const onNativeRaf = (now) => {
      if (gen !== loopGen || isDocHidden()) return;
      const cap = settings.targetFps ?? 120;
      // 若用户主动选 60 FPS，则在 120Hz 硬件 VSync 上精确 2:1 整数分频对齐，绝不产生非整数撕裂抖动
      if (cap > 0 && cap <= 65 && lastPres > 0 && (now - lastPres) < (1000 / cap) * 0.78) {
        pacerRaf = requestAnimationFrame(onNativeRaf);
        return;
      }
      // 单机暂停/设置界面静止时降频至 ~30Hz，避免无意义 120Hz 满载耗电发热；游玩与联机保持 100% 满刷
      if (state === 'paused' && game.netRole === 'offline' && lastPres > 0 && (now - lastPres) < 30) {
        pacerRaf = requestAnimationFrame(onNativeRaf);
        return;
      }
      lastPres = now;
      safeRenderStep(now);
      pacerRaf = requestAnimationFrame(onNativeRaf);
    };
    pacerRaf = requestAnimationFrame(onNativeRaf);
    return;
  }

  // 网页端：默认优先走原生硬件 VSync rAF
  if (!forceSoftwarePacer) {
    pacerMode = 'raf';
    stopRafProbe();
    throttledStreak = 0;
    let prevRaf = 0, lastPres = 0;
    const onRaf = (now) => {
      if (gen !== loopGen || isDocHidden()) return;
      if (prevRaf > 0) {
        const dtMs = now - prevRaf;
        if (dtMs > 1.5 && dtMs < 120) {
          const hz = 1000 / dtMs;
          rafNativeHz = rafNativeHz * 0.85 + hz * 0.15;
          if (hz > rafPeakHz) rafPeakHz = hz;
          else rafPeakHz = rafPeakHz * 0.9995 + hz * 0.0005;
          const wantHigh = allowSoftwarePacer && state === 'playing' && (settings.targetFps ?? 120) >= 90;
          // 仅在浏览器低电量/节能锁帧（低于 72Hz）且单帧开销较低时才启用高精度软件起搏器补偿回 120FPS
          if (wantHigh && dtMs > 13.8 && avgWorkMs < 6.5) throttledStreak++;
          else throttledStreak = 0;
          if (throttledStreak >= 10) {
            fpsAcc = 0; fpsN = 0;
            startPacerLoop(gen, true);
            return;
          }
        }
      }
      prevRaf = now;
      const cap = settings.targetFps ?? 120;
      if (cap > 0 && cap < 240 && rafNativeHz > cap * 1.15 && lastPres > 0 && (now - lastPres) < (1000 / cap) * 0.78) {
        pacerRaf = requestAnimationFrame(onRaf);
        return;
      }
      lastPres = now;
      safeRenderStep(now);
      pacerRaf = requestAnimationFrame(onRaf);
    };
    pacerRaf = requestAnimationFrame(onRaf);
    return;
  }

  // 网页端低电量锁帧补偿模式（仅在浏览器将 rAF 限制在 30/60Hz 时激活；一旦恢复高刷立即切回硬件 VSync）
  pacerMode = 'software-pacer';
  startRafProbe();
  const interval = 1000 / Math.max(60, target);
  nextFrameAt = performance.now() + interval;
  pacerSpins = 0;
  const pump = () => {
    if (gen !== loopGen || isDocHidden()) return;
    const curTarget = settings.targetFps ?? 120;
    if (state !== 'playing' || curTarget <= 65 || rafNativeHz >= 88 || avgWorkMs > 8.5) {
      startPacerLoop(gen, false);
      return;
    }
    const now = performance.now();
    const rem = nextFrameAt - now;
    if (rem > 1.15) {
      pacerSpins = 0;
      pacerTimer = setTimeout(pump, Math.max(1, Math.floor(rem - 0.35)));
      return;
    }
    if (rem > 0.25) {
      if (pacerSpins < 5) { pacerSpins++; pacerCh.port2.postMessage(gen); }
      else { pacerSpins = 0; pacerTimer = setTimeout(pump, 0); }
      return;
    }
    pacerSpins = 0;
    nextFrameAt = (now - nextFrameAt > interval) ? (now + interval) : (nextFrameAt + interval);
    safeRenderStep(now);
    const rem2 = nextFrameAt - performance.now();
    if (rem2 > 1.15) pacerTimer = setTimeout(pump, Math.max(1, Math.floor(rem2 - 0.35)));
    else pacerCh.port2.postMessage(gen);
  };
  pacerCh.port1.onmessage = (e) => { if (e.data === loopGen) pump(); };
  pacerTimer = setTimeout(pump, 1);
}

// 后台房主保活看门狗（Web Worker + macOS 原生 DispatchSourceTimer 双保险：
// 无论是最小化、隐藏、Cmd+Tab 切应用、切桌面 Space 还是浏览器后台标签页，只要 rAF 停摆 >38ms 立即自动接管权威物理与网络快照）
let bgHostWorker = null, bgHostWorkerUrl = '', bgHostFallbackTimer = 0;
function stepBgHost(fromNative = false) {
  const wantHostKeepalive = game.netRole === 'host' && (state === 'playing' || state === 'paused');
  if (!wantHostKeepalive) {
    stopBgHostTicker();
    return;
  }
  const now = performance.now();
  // 前台 rAF 正常工作时零开销跳过
  if (!isDocHidden() && (now - lastRenderStepAt) < 38) return;
  // 若 Worker 与原生 Swift 定时器在同一 10ms 窗口内触发，仅执行一次
  if (now - lastSimStepAt < 10) return;
  const dt = Math.min(0.05, Math.max(0.004, (now - lastSimStepAt) / 1000));
  lastSimStepAt = now;
  last = now;
  const idleCmd = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: view.yaw, pitch: view.pitch, attack: false, attack2: false, reload: false, use: false };
  const n = Math.min(3, Math.max(1, Math.ceil(dt / (1 / 45))));
  const h = dt / n;
  try {
    for (let i = 0; i < n; i++) game.update(h, idleCmd, true, dt);
    netMgr.hostTick(dt);
  } catch (err) {
    console.error('[DEFUSAL] bgHost tick error:', err);
  }
}
window.__nativeHostBgTick = () => stepBgHost(true);
function startBgHostTicker() {
  if (bgHostWorker || bgHostFallbackTimer) return;
  lastSimStepAt = performance.now();
  try {
    if (!bgHostWorkerUrl) {
      const blob = new Blob(['const id = setInterval(() => postMessage(0), 16); onmessage = () => clearInterval(id);'], { type: 'application/javascript' });
      bgHostWorkerUrl = URL.createObjectURL(blob);
    }
    bgHostWorker = new Worker(bgHostWorkerUrl);
    bgHostWorker.onmessage = () => stepBgHost(false);
  } catch {
    bgHostFallbackTimer = setInterval(() => stepBgHost(false), 16);
  }
}
function stopBgHostWorkerOnly() {
  if (bgHostWorker) {
    try { bgHostWorker.postMessage(1); bgHostWorker.terminate(); } catch { }
    bgHostWorker = null;
  }
  if (bgHostFallbackTimer) {
    clearInterval(bgHostFallbackTimer);
    bgHostFallbackTimer = 0;
  }
}
function stopBgHostTicker() {
  window.__nativeHost?.setOnlineHost?.(false);
  stopBgHostWorkerOnly();
}
function syncBgHostTicker() {
  const wantHostKeepalive = game.netRole === 'host' && (state === 'playing' || state === 'paused');
  window.__nativeHost?.setOnlineHost?.(wantHostKeepalive);
  if (wantHostKeepalive && (isDocHidden() || !document.hasFocus())) {
    startBgHostTicker();
  } else {
    stopBgHostWorkerOnly();
  }
}

function restartLoop() {
  syncBgHostTicker();
  vsyncDtState.err = 0;
  loopGen++;
  clearTimeout(pacerTimer);
  cancelAnimationFrame(pacerRaf);
  stopRafProbe();
  last = performance.now();
  startPacerLoop(loopGen, false);
}
document.addEventListener('visibilitychange', () => {
  syncBgHostTicker();
  restartLoop();
});
window.addEventListener('blur', syncBgHostTicker);
window.addEventListener('focus', syncBgHostTicker);
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); }, false);
canvas.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate = true; restartLoop(); }, false);

audio.voice = window.__SELF_TEST_MUTE__ ? false : settings.voice;
audio.setVolume(window.__SELF_TEST_MUTE__ ? 0 : settings.volume);
mainMenu();
// 若通过带 ?room=XXXX 的跨网链接或扫码进入，自动作为加入者连接该房间，并清除地址栏残留参数以免后续刷新被锁死在旧房间号
{
  const params = new URLSearchParams(location.search || '');
  const urlRoom = params.get('room');
  const urlProto = params.get('proto');
  if (urlProto === 'ws') netMgr.setTransportMode('ws');
  if (urlRoom && urlRoom.trim()) {
    try { history.replaceState(null, '', location.pathname); } catch { }
    multiplayerMenu(urlRoom.trim().toUpperCase(), 'client');
  }
}
restartLoop();
// 后台空闲分帧渐进预热全部皮肤与第三人称枪模（零阻塞进入菜单，且绝不引起局内首帧掉帧）
{
  let skinDone = false, gunDone = false;
  const idleWarm = () => {
    if (skinDone && gunDone) return;
    if (state === 'menu') {
      if (!skinDone) skinDone = warmupSkinsStep();
      else gunDone = warmupWorldGunsStep();
    }
    if (state === 'menu' && typeof requestIdleCallback === 'function') {
      requestIdleCallback(idleWarm, { timeout: 200 });
    } else {
      setTimeout(idleWarm, state === 'menu' ? 32 : 250);
    }
  };
  setTimeout(idleWarm, 80);
}
window.__game = game;
window.__net = netMgr;
window.__view = view;
window.__touch = touchCtl;
window.__perf = () => {
  const fs = computeFrameStats();
  const diag = getLagDiagnosis();
  return {
    avgWorkMs: +avgWorkMs.toFixed(2), avgFrameMs: +avgFrameMs.toFixed(1), p95FrameMs: fs.p95FrameMs, hitchRatePct: fs.hitchRatePct,
    drsScale, resScale: settings.resScale, pixelRatio: renderer.getPixelRatio(),
    resText: renderedResolutionText(), fps: fpsEl.textContent, targetFps: settings.targetFps,
    presentHz: isNativeApp() ? (Number(window.__nativeHost?.presentHz) || 0) : 0,
    pacerMode, rafNativeHz: +rafNativeHz.toFixed(1),
    isTablet: isTabletDevice, isWindows, winGpuTier: winGpu.tier, gpuRenderer: winGpu.renderer, isSafariWebKit, isIOSChrome, isIOSAltBrowser, isStandalonePWA, allowSoftwarePacer,
    shadowType: renderer.shadowMap.type, shadowSize: sun.shadow.mapSize.x, shadowInterval,
    drawCalls: _lastDrawCalls, triangles: _lastTris,
    geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
    snapHz: netMgr.snapHz || 0, interpMs: Math.round((netMgr.interpDelay || 0) * 1000), extrapPct: netMgr.extrapPct || 0,
    hasNativeBridge: Boolean(window.__nativeHost?.netBridge?.directTurnPort),
    renderErrors: _renderErrorCount, lastRenderError: _lastRenderError,
    diagCode: diag.code, diagTitle: diag.title,
  };
};
