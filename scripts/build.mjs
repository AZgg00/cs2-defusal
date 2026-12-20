// 打包：
//  1) dist/爆破行动.html —— 单文件完整离线版（双击即玩，并嵌入 macOS 原生 爆破行动.app）
//  2) dist/pwa/          —— GitHub Pages / 云端托管版（含 PWA manifest、Service Worker 与 version.json 自动热更）
import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const pwaDir = path.join(out, 'pwa');
fs.mkdirSync(pwaDir, { recursive: true });

const res = await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true, minify: true, format: 'esm', write: false, target: 'es2020',
  legalComments: 'none',
});
const js = res.outputFiles[0].text.replace(/<\/script>/g, '<\\/script>');
const css = fs.readFileSync(path.join(root, 'src/style.css'), 'utf8');
const rawHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const inlineCore = (src, keepPwaLinks) => {
  let h = src
    .replace(/<link rel="stylesheet"[^>]*>/, `<style>${css}</style>`)
    .replace(/<script type="importmap">[\s\S]*?<\/script>/, '')
    .replace(/<script type="module" src="src\/main\.js"><\/script>/, () => `<script type="module">${js}</script>`);
  if (!keepPwaLinks) {
    h = h
      .replace(/<link rel="manifest"[^>]*>\s*/g, '')
      .replace(/<link rel="apple-touch-icon"[^>]*>\s*/g, '');
  } else {
    h = h.replace('href="icon-192.png"', 'href="icon.svg"');
  }
  return h;
};

// 1. 单文件离线版
const singleHtml = inlineCore(rawHtml, false);
const singleFile = path.join(out, '爆破行动.html');
fs.writeFileSync(singleFile, singleHtml);

// 2. PWA / GitHub Pages 自动热更新版（同时发布单文件桌面内核 app.html 与校验清单供 macOS .app 自动在线更新）
const version = crypto.createHash('sha1').update(singleHtml).digest('hex').slice(0, 12);
const pwaHtml = inlineCore(rawHtml, true).replace(
  '<script type="module">',
  () => `<script>window.__BUILD_VERSION__=${JSON.stringify(version)};</script><script type="module">`
);
const appSha256 = crypto.createHash('sha256').update(singleHtml, 'utf8').digest('hex');
const appBytes = Buffer.byteLength(singleHtml, 'utf8');
const builtAt = new Date().toISOString();
fs.writeFileSync(path.join(pwaDir, 'index.html'), pwaHtml);
fs.writeFileSync(path.join(pwaDir, 'app.html'), singleHtml);
fs.writeFileSync(path.join(pwaDir, 'version.json'), JSON.stringify({ version, builtAt, appFile: 'app.html', appSha256, appBytes }, null, 2));

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2230"/><stop offset="1" stop-color="#0b0d12"/></linearGradient></defs>
  <rect width="512" height="512" rx="112" fill="url(#g)"/>
  <circle cx="256" cy="256" r="168" fill="none" stroke="#f0b84a" stroke-width="22"/>
  <path d="M256 44v96M256 372v96M44 256h96M372 256h96" stroke="#f0b84a" stroke-width="24" stroke-linecap="round"/>
  <circle cx="256" cy="256" r="24" fill="#eb4b4b"/>
</svg>`;
fs.writeFileSync(path.join(pwaDir, 'icon.svg'), ICON_SVG);

fs.writeFileSync(path.join(pwaDir, 'manifest.webmanifest'), JSON.stringify({
  name: '爆破行动 DEFUSAL',
  short_name: '爆破行动',
  description: 'CS2 风格 5v5 战术射击（支持 iPad 120Hz 触控 + 陀螺仪 + 低延迟联机）',
  start_url: './',
  display: 'standalone',
  orientation: 'landscape',
  background_color: '#0b0d12',
  theme_color: '#0d1015',
  icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
}, null, 2));

fs.writeFileSync(path.join(pwaDir, 'sw.js'), `const CACHE = 'defusal-pwa-${version}';
const SHELL = ['./', './index.html', './icon.svg', './manifest.webmanifest'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || url.pathname.endsWith('/version.json') || url.pathname.endsWith('/api/version')) {
    return;
  }
  const baseUrl = url.origin + url.pathname;
  const isNav = e.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  if (isNav) {
    e.respondWith(
      fetch(baseUrl, { cache: 'no-store' }).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(baseUrl, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(baseUrl, { ignoreSearch: true }))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(cached => {
      const bgFetch = fetch(baseUrl, { cache: 'no-store' }).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(baseUrl, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      if (cached) {
        e.waitUntil(bgFetch);
        return cached;
      }
      return bgFetch;
    })
  );
});
`);

console.log(`✔ 已生成 ${path.relative(root, singleFile)} (${(singleHtml.length / 1024).toFixed(0)} KB) 与 dist/pwa/ 热更包 (version=${version})`);
