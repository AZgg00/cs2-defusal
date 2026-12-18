// 一键打包 macOS 原生 Apple Silicon 桌面应用：dist/爆破行动.app（无需浏览器、无需本地服务器、双击即玩）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const appPath = path.join(distDir, '爆破行动.app');
const contentsDir = path.join(appPath, 'Contents');
const macosDir = path.join(contentsDir, 'MacOS');
const resDir = path.join(contentsDir, 'Resources');

// 1. 先打包最新单文件游戏内核 dist/爆破行动.html
execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { stdio: 'inherit' });

// 2. 重建 .app 目录结构
fs.rmSync(appPath, { recursive: true, force: true });
fs.mkdirSync(macosDir, { recursive: true });
fs.mkdirSync(resDir, { recursive: true });

// 3. 写入 Info.plist（开启 Retina 原生高分屏与 120Hz ProMotion 高刷支持）
const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>爆破行动</string>
  <key>CFBundleName</key>
  <string>爆破行动</string>
  <key>CFBundleExecutable</key>
  <string>DefusalApp</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.defusal.tactical</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.3.0</string>
  <key>CFBundleVersion</key>
  <string>130</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
  <key>LSApplicationCategoryType</key>
  <string>public.app-category.action-games</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>CADisableMinimumFrameDuration</key>
  <true/>
  <key>CADisableMinimumFrameDurationOnPhone</key>
  <true/>
  <key>NSPrincipalClass</key>
  <string>NSApplication</string>
</dict>
</plist>
`;
fs.writeFileSync(path.join(contentsDir, 'Info.plist'), infoPlist);
fs.writeFileSync(path.join(contentsDir, 'PkgInfo'), 'APPL????');

// 4. 生成 1024x1024 图标并打包为标准 macOS AppIcon.icns
const tmpIconRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'defusal-icon-'));
try {
  const masterPng = path.join(tmpIconRoot, 'master.png');
  const iconsetDir = path.join(tmpIconRoot, 'AppIcon.iconset');
  fs.mkdirSync(iconsetDir, { recursive: true });

  execFileSync('/usr/bin/swift', [path.join(root, 'macos/make_icon.swift'), masterPng], { stdio: 'inherit' });

  const sizes = [
    [16, 'icon_16x16.png'],
    [32, 'icon_16x16@2x.png'],
    [32, 'icon_32x32.png'],
    [64, 'icon_32x32@2x.png'],
    [128, 'icon_128x128.png'],
    [256, 'icon_128x128@2x.png'],
    [256, 'icon_256x256.png'],
    [512, 'icon_256x256@2x.png'],
    [512, 'icon_512x512.png'],
    [1024, 'icon_512x512@2x.png'],
  ];
  for (const [px, name] of sizes) {
    execFileSync('/usr/bin/sips', ['-z', String(px), String(px), masterPng, '--out', path.join(iconsetDir, name)], { stdio: 'ignore' });
  }
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconsetDir, '-o', path.join(resDir, 'AppIcon.icns')], { stdio: 'inherit' });
} finally {
  fs.rmSync(tmpIconRoot, { recursive: true, force: true });
}

// 5. 嵌入完整离线游戏资源包、版本清单与内置局域网/iPad HTTPS 陀螺仪联机服务
fs.copyFileSync(path.join(distDir, '爆破行动.html'), path.join(resDir, 'index.html'));
fs.copyFileSync(path.join(distDir, 'pwa/version.json'), path.join(resDir, 'version.json'));
fs.copyFileSync(path.join(root, 'server.mjs'), path.join(resDir, 'server.mjs'));

// 6. 编译原生 Apple Silicon (arm64) Swift 宿主二进制
const binPath = path.join(macosDir, 'DefusalApp');
execFileSync('/usr/bin/swiftc', [
  '-O',
  '-swift-version', '5',
  '-framework', 'Cocoa',
  '-framework', 'WebKit',
  '-framework', 'CoreGraphics',
  '-framework', 'QuartzCore',
  path.join(root, 'macos/DefusalApp.swift'),
  '-o', binPath,
], { stdio: 'inherit' });

// 7. 本地 Ad-hoc 代码签名，确保双击直接运行不被系统拦截
execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });

const binSizeKB = (fs.statSync(binPath).size / 1024).toFixed(0);
const htmlSizeKB = (fs.statSync(path.join(resDir, 'index.html')).size / 1024).toFixed(0);
console.log(`✔ 已生成原生 macOS 桌面应用: dist/爆破行动.app  (原生宿主 ${binSizeKB} KB + 游戏内核 ${htmlSizeKB} KB)`);

// 8. 打包 macOS 通用拖拽安装镜像: dist/爆破行动.dmg（含 /Applications 快捷方式与安装说明）
const dmgPath = path.join(distDir, '爆破行动.dmg');
const tmpDmgRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'defusal-dmg-'));
try {
  execFileSync('/bin/cp', ['-R', appPath, path.join(tmpDmgRoot, '爆破行动.app')], { stdio: 'inherit' });
  fs.symlinkSync('/Applications', path.join(tmpDmgRoot, 'Applications'));
  const installReadme = [
    '【爆破行动 DEFUSAL — macOS 安装说明】',
    '',
    '1. 将「爆破行动.app」拖入右侧「Applications（应用程序）」文件夹完成安装。',
    '2. 仅支持 Apple Silicon（M1/M2/M3/M4）Mac，要求 macOS 13 或更高版本。',
    '3. 首次打开如 macOS 提示“无法验证开发者”，请在「应用程序」中右键点「爆破行动.app」→「打开」，或在「系统设置 → 隐私与安全性」点击「仍要打开」。',
    '4. 若系统提示“已损坏，无法打开”（因未使用付费苹果开发者证书公证），打开「终端」运行：',
    '   xattr -cr /Applications/爆破行动.app',
    '   运行后即可正常双击打开。',
    '5. 安装完成后，以后有游戏更新时启动会自动联网下载最新内容，无需重复安装。',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(tmpDmgRoot, '安装说明.txt'), installReadme, 'utf8');
  fs.rmSync(dmgPath, { force: true });
  execFileSync('/usr/bin/hdiutil', [
    'create',
    '-volname', '爆破行动',
    '-srcfolder', tmpDmgRoot,
    '-fs', 'HFS+',
    '-ov',
    '-format', 'UDZO',
    '-imagekey', 'zlib-level=9',
    dmgPath,
  ], { stdio: 'inherit' });
} finally {
  fs.rmSync(tmpDmgRoot, { recursive: true, force: true });
}
const dmgSizeMB = (fs.statSync(dmgPath).size / (1024 * 1024)).toFixed(2);
console.log(`✔ 已生成 macOS 安装镜像: dist/爆破行动.dmg  (${dmgSizeMB} MB)`);
