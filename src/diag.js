// ======================================================================
//  零 DOM 诊断模块：Windows GPU 分级 + 卡顿瓶颈客观判定（渲染/设备 vs 网络）
// ======================================================================

export function snapVSyncDtMs(rawDtMs, avgFrameMs, vsyncHz, errState) {
  if (!(vsyncHz > 0) || !(rawDtMs > 0)) {
    if (errState) errState.err = 0;
    return rawDtMs;
  }
  const period = 1000 / vsyncHz;
  const mult = Math.round(rawDtMs / period);
  const tol = Math.min(period * 0.34, Math.max(0.85, period * 0.28));
  if (mult >= 1 && mult <= 3 && Math.abs(rawDtMs - mult * period) <= tol && Math.abs(avgFrameMs - period) <= period * 0.18) {
    const snapped = mult * period;
    let err = (errState ? errState.err : 0) + (rawDtMs - snapped);
    let out = snapped;
    if (Math.abs(err) > period * 0.75) {
      const corr = Math.sign(err) * Math.min(Math.abs(err), period * 0.25);
      err -= corr;
      out = snapped + corr;
    }
    if (errState) errState.err = err;
    return out;
  }
  if (errState) errState.err = 0;
  return rawDtMs;
}

export function classifyWinGpuRenderer(rendererStr = '') {
  const s = String(rendererStr || '').trim();
  if (/SwiftShader|Microsoft Basic Render|llvmpipe|Software Adapter|WARP|^none$/i.test(s)) return 'software';
  if (!s || /^ANGLE\s*\(Direct3D11\)$/i.test(s)) return 'igpu';
  if (/Intel|UHD|Iris|HD Graphics|Radeon\(TM\) Graphics|Radeon Graphics|Radeon.*Vega|610M|660M|680M|740M|760M|780M|880M|890M|Adreno|GeForce MX\d|GT \d{3,4}/i.test(s)) return 'igpu';
  return 'dgpu';
}

export function diagnoseLag(sample = {}) {
  const isWindows = !!sample.isWindows;
  const winGpuTier = sample.winGpuTier || 'dgpu';
  const gpuRenderer = String(sample.gpuRenderer || '').trim();
  const fps = Number(sample.fps) || 0;
  const presentHz = Number(sample.presentHz) || 0;
  const refHz = Number(sample.refHz) || 0;
  const targetFps = sample.targetFps !== undefined ? Number(sample.targetFps) : NaN;
  const avgFrameMs = Number(sample.avgFrameMs) || 0;
  const p95FrameMs = Number(sample.p95FrameMs) || 0;
  const avgWorkMs = Number(sample.avgWorkMs) || 0;
  const hitchRatePct = Number(sample.hitchRatePct) || 0;
  const drsScale = Number.isFinite(+sample.drsScale) ? +sample.drsScale : 1;
  const resText = String(sample.resText || '');
  const resScale = Number.isFinite(+sample.resScale)
    ? +sample.resScale
    : (/\((\d+)%\)/.test(resText) ? Number(resText.match(/\((\d+)%\)/)[1]) / 100 : 1);
  const quality = String(sample.quality || '');
  const connected = !!sample.connected;
  const netRole = String(sample.netRole || 'offline');
  const routeLabel = String(sample.routeLabel || '');
  const pingMs = Number(sample.pingMs) || 0;
  const jitterMs = Number(sample.jitterMs) || 0;
  const snapHz = Number(sample.snapHz) || 0;
  const interpMs = Number(sample.interpMs) || 0;
  const extrapPct = Number(sample.extrapPct) || 0;
  const version = String(sample.version || 'dev');
  const isNativeApp = !!sample.isNativeApp;
  const nativeBuild = Number(sample.nativeBuild) || 0;
  const hasNativeBridge = !!sample.hasNativeBridge;
  const physIf = String(sample.physIf || '');

  const isRelay = /中转/.test(routeLabel);
  const isTcpRelay = /TCP/i.test(routeLabel);
  const roleLabel = netRole === 'client' ? '客机' : netRole === 'host' ? '房主' : '单机';
  const gpuLabel = isWindows
    ? ({ software: '软件渲染', igpu: '核显/集显', dgpu: '独显' }[winGpuTier] || winGpuTier)
    : '非Windows';
  const bridgeLabel = hasNativeBridge
    ? `已启用(${physIf || 'en0'})`
    : (isWindows ? '无需(Windows直连)' : '未启用(网页版或旧App)');

  const presentTxt = presentHz > 0 ? ` · 屏幕实呈 ${presentHz.toFixed(0)}Hz` : '';
  const renderSummary = `帧率 ${fps || '-'} FPS${presentTxt} · 均帧 ${avgFrameMs.toFixed(1)}ms · P95 ${p95FrameMs.toFixed(1)}ms · 卡帧率 ${hitchRatePct.toFixed(1)}% · GPU ${gpuLabel}${resText ? ` · ${resText}` : ''}`;
  const netSummary = connected
    ? `路线 ${routeLabel || '未知'} · Ping ${pingMs}ms · 抖动 ±${jitterMs}ms · 快照 ${snapHz || '-'}Hz · 插值 ${interpMs}ms · 外推 ${extrapPct}%`
    : '当前为单机离线模式';

  const nativeTag = (isNativeApp && nativeBuild > 0) ? ` 原生壳=v${nativeBuild}` : '';
  const reportLines = [
    `[DEFUSAL 卡顿诊断报告] 版本=${version} 身份=${roleLabel}`,
    `平台=${isWindows ? 'Windows' : 'Other'} GPU档位=${winGpuTier} 显卡=${gpuRenderer || '未知'} 画质=${quality || '-'} DRS=${Math.round(drsScale * 100)}% 免代理桥=${bridgeLabel}${nativeTag}`,
    `渲染: ${renderSummary} · CPU耗时=${avgWorkMs.toFixed(2)}ms`,
    `网络: ${netSummary}`,
  ];

  let code = 'ok';
  let severity = 'ok';
  let title = '渲染与网络均流畅';
  let detail = `${renderSummary}\n${netSummary}`;
  let advice = '当前帧率、帧间隔与网络状态都处于流畅区间。';
  let suggestNativeRes = false;

  if (isWindows && winGpuTier === 'software') {
    code = 'software_render';
    severity = 'bad';
    title = '渲染瓶颈：浏览器软件渲染（未开硬件加速）';
    advice = '请在 Chrome/Edge 打开「设置 → 系统」，开启“使用图形加速（硬件加速）”并彻底重启浏览器。';
  } else {
    const compositorDropBad = presentHz > 0 && fps >= 90 && presentHz < fps * 0.80;
    const compositorDropWarn = presentHz > 0 && fps >= 90 && presentHz < fps * 0.90;
    const isHighHz = (refHz >= 88 || presentHz >= 88) && (!Number.isFinite(targetFps) || targetFps === 0 || targetFps >= 90);
    const rawHighHz = refHz >= 88 ? Math.round(refHz) : (presentHz >= 88 ? Math.max(120, Math.round(presentHz)) : 60);
    const goalHz = isHighHz
      ? Math.min((Number.isFinite(targetFps) && targetFps > 0) ? targetFps : 360, rawHighHz)
      : 60;
    const goalPeriod = 1000 / Math.max(60, goalHz);
    const highHzBad = isHighHz && ((fps > 0 && fps < goalHz * 0.71) || p95FrameMs >= Math.max(11, goalPeriod * 2.4) || hitchRatePct >= 10);
    const highHzWarn = isHighHz && ((fps > 0 && fps < goalHz * 0.935) || (presentHz > 0 && presentHz < goalHz * 0.917) || avgFrameMs >= goalPeriod * 1.104 || p95FrameMs >= Math.max(7.2, goalPeriod * 1.56) || hitchRatePct >= 2.0);
    const gpuSupersample = resScale > 1.02 && (highHzBad || highHzWarn || compositorDropBad || compositorDropWarn) && (avgWorkMs <= 0 || avgWorkMs < 4.5);
    suggestNativeRes = gpuSupersample;
    const renderBad = compositorDropBad || highHzBad || (fps > 0 && fps < 48) || p95FrameMs >= 30 || hitchRatePct >= 8;
    const netBad = connected && (
      pingMs >= 85 ||
      jitterMs >= 25 ||
      isTcpRelay ||
      (netRole === 'client' && (
        pingMs >= 75 ||
        jitterMs >= 14 ||
        (snapHz > 0 && snapHz < 24) ||
        extrapPct >= 15 ||
        (isRelay && (pingMs >= 65 || jitterMs >= 10))
      ))
    );
    const renderWarn = compositorDropWarn || highHzWarn || (fps > 0 && fps < 58) || p95FrameMs >= 22;
    const netWarn = connected && (pingMs >= 55 || jitterMs >= 9 || isRelay);

    let renderAdvice = gpuSupersample
      ? `CPU 仅耗时 ${avgWorkMs.toFixed(2)}ms，掉帧来自 ${Math.round(resScale * 100)}% 超采样像素填充过重；切回「100% 原生满清」即可保持 Retina 物理清晰度并稳定 ${goalHz} FPS。`
      : (compositorDropBad || compositorDropWarn)
        ? `JS 主循环虽在 ${goalHz}Hz，但全屏高分像素填充过重导致 GPU 实际呈帧偏低：可将渲染分辨率降至 85% 或画质切到「均衡/竞技」即可满帧。`
        : (highHzBad || highHzWarn)
          ? `本地 ${goalHz}Hz 未能稳满帧：建议插电避免电池降频，并将画质切到「均衡」或将渲染分辨率降至 85%~100%。`
          : '问题不在网络：请确认 Chrome/Edge 开启了硬件加速、笔记本插电且未省电，并将画质调低或渲染分辨率降到 75%。';
    if (!gpuSupersample && isNativeApp && nativeBuild > 0 && nativeBuild < 2 && (highHzBad || highHzWarn || compositorDropBad || compositorDropWarn)) {
      renderAdvice += ' 检测到当前运行的是旧版原生壳（热更仅更新网页内核），请改用最新构建的 dist/爆破行动.app 或重新安装最新 DMG 以启用 ProMotion 120Hz 锁定与不透明硬件直出优化。';
    }

    let netAdvice = '尽量双方关闭代理走直连，或改用同一 Wi-Fi / 5G 热点联机。';
    if (isTcpRelay) {
      netAdvice = '当前退化为了 TCP 中转，易发生队头阻塞卡顿；请确保双方 UDP 端口畅通并重试直连。';
    } else if (!isWindows && !hasNativeBridge && isRelay) {
      netAdvice = '检测到未启用免代理物理网卡桥：若 Mac 开着加速器/Shadowrocket，请改用最新构建的桌面版 爆破行动.app 打开（网页版无法绕过 TUN 劫持）。';
    }

    if (renderBad && netBad) {
      code = 'both_bad';
      severity = 'bad';
      title = '双重瓶颈：显卡帧率偏低 + 网络延迟/抖动高';
      advice = gpuSupersample
        ? `${renderAdvice} 网络方面：${netAdvice}`
        : `先将画质切到「竞技」/ 75%~85% 分辨率减轻 GPU 填充；网络方面：${netAdvice}`;
    } else if (renderBad) {
      code = 'render_bad';
      severity = 'bad';
      title = gpuSupersample
        ? `渲染瓶颈：超采样导致 GPU 严重掉帧（未满 ${goalHz}Hz）`
        : compositorDropBad
          ? `渲染瓶颈：全屏 GPU 实际呈帧低于 ${goalHz}Hz`
          : highHzBad
            ? `渲染/设备瓶颈：${goalHz}Hz 掉帧或帧时间尖峰明显`
            : '渲染/设备瓶颈：掉帧或帧时间尖峰明显';
      advice = renderAdvice;
    } else if (netBad) {
      code = 'net_bad';
      severity = 'bad';
      title = '网络瓶颈：高延迟/抖动/外推偏高导致瞬移卡顿';
      advice = `本地渲染本身是流畅的，卡顿来自网络：${netAdvice}`;
    } else if (renderWarn) {
      code = 'render_warn';
      severity = 'warn';
      title = gpuSupersample
        ? `渲染波动：超采样导致 GPU 掉帧（未满 ${goalHz}Hz）`
        : compositorDropWarn
          ? '渲染轻度波动：GPU 实际呈帧略低于目标'
          : highHzWarn
            ? `渲染轻度波动：未稳满 ${goalHz}Hz 或偶发掉帧`
            : '渲染轻度波动：帧率略低或偶发小卡帧';
      advice = renderAdvice;
    } else if (netWarn) {
      code = 'net_warn';
      severity = 'warn';
      title = '网络轻度波动：延迟偏高或当前为中转路线';
      advice = `画面本身正常，偶发拉回或手感偏软来自中转/抖动；${netAdvice}`;
    }
  }

  reportLines.push(`结论=${code} (${title})`);
  return { code, severity, title, detail, advice, reportText: reportLines.join('\n'), suggestNativeRes };
}
