import Cocoa
import WebKit
import CoreGraphics
import QuartzCore
import Darwin

// 抑制 macOS 系统提示音：WKWebView 会把网页未消费的按键（WASD/数字/B 等）沿响应链交还给窗口，
// 到链尾无人处理时系统会播放“咚”的警告音（按住 W 时随键盘重复连续“咚咚咚”）。游戏窗口吞掉这些按键事件。
final class GameWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
    override func cancelOperation(_ sender: Any?) {}
    override func keyDown(with event: NSEvent) {}
    override func keyUp(with event: NSEvent) {}
    override func flagsChanged(with event: NSEvent) {}
    override func noResponder(for eventSelector: Selector) {}
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    var window: GameWindow!
    var webView: WKWebView!

    private var mouseCaptured = false
    private var cursorHidden = false
    private var pendingDX: Double = 0
    private var pendingDY: Double = 0
    private var eventMonitor: Any?
    private var perfActivity: NSObjectProtocol?
    private var displayLinkObj: AnyObject?
    private var fallbackMouseTimer: DispatchSourceTimer?
    private var lanServerProc: Process?
    private var highRefreshUnlocked = false
    private let isSelfTest = CommandLine.arguments.contains("--self-test")

    func applicationDidFinishLaunching(_ notification: Notification) {
        // 告知 macOS 内核进入低延迟高刷游戏模式：禁用定时器合并，优先调度至 M 系列性能核与 120Hz ProMotion
        perfActivity = ProcessInfo.processInfo.beginActivity(
            options: [.userInteractive, .latencyCritical],
            reason: "120Hz ProMotion Tactical FPS Rendering"
        )
        if !isSelfTest {
            setupMainMenu()
            startEmbeddedLanServer()
        }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        highRefreshUnlocked = Self.unlockWebKitHighRefreshRate(config.preferences)

        let maxHz = NSScreen.main?.maximumFramesPerSecond ?? 120
        let localIps = Self.getLocalIPv4s()
        let localIpsJS = "[" + localIps.map { "'\($0)'" }.joined(separator: ",") + "]"
        let userContent = WKUserContentController()
        userContent.add(self, name: "nativeHost")

        // 在页面脚本执行前注入原生桌面端桥接对象
        let bridgeJS = """
        window.__nativeHost = {
          isNative: true,
          platform: 'macos-arm64',
          highRefreshUnlocked: \(highRefreshUnlocked ? "true" : "false"),
          displayMaxHz: \(maxHz),
          localIps: \(localIpsJS),
          setLock(on) {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'lock', value: !!on });
          },
          toggleFullscreen() {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'fullscreen' });
          },
          setTargetFps(fps) {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'fps', value: fps | 0 });
          },
          quit() {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'quit' });
          }
        };
        """
        userContent.addUserScript(WKUserScript(source: bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = userContent

        let screenRect = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1512, height: 940)
        let winW = min(max(1280, floor(screenRect.width * 0.92)), 1720)
        let winH = min(max(800, floor(screenRect.height * 0.92)), 1080)
        let frame = NSRect(
            x: screenRect.midX - winW / 2,
            y: screenRect.midY - winH / 2,
            width: winW,
            height: winH
        )

        window = GameWindow(
            contentRect: frame,
            styleMask: isSelfTest ? [.borderless] : [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "爆破行动 DEFUSAL"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(calibratedRed: 0.04, green: 0.04, blue: 0.05, alpha: 1.0)
        window.collectionBehavior = [.fullScreenPrimary, .managed]
        window.minSize = NSSize(width: 960, height: 600)
        window.acceptsMouseMovedEvents = true
        window.isReleasedWhenClosed = false
        window.delegate = self
        if !isSelfTest {
            window.setFrameAutosaveName("DefusalMainWindow")
        }

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsMagnification = false
        webView.allowsLinkPreview = false
        webView.setValue(false, forKey: "drawsBackground")

        window.contentView?.addSubview(webView)
        setupMouseDisplayLink()
        installMouseDeltaMonitor()

        if let htmlURL = Bundle.main.url(forResource: "index", withExtension: "html") {
            webView.loadFileURL(htmlURL, allowingReadAccessTo: htmlURL.deletingLastPathComponent())
        }

        if isSelfTest {
            // 保持极低非零不透明度以激活 WindowServer ProMotion CVDisplayLink，验证真实 120Hz 图层提交率且不打扰桌面焦点
            window.setFrame(NSRect(x: 24, y: 24, width: 640, height: 400), display: true)
            window.alphaValue = 0.02
            window.orderFrontRegardless()
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            window.makeFirstResponder(webView)
        }
    }

    // 解锁 macOS WKWebView 默认开启的 60FPS 渲染合成锁（_WKFeature: PreferPageRenderingUpdatesNear60FPSEnabled）
    private static func unlockWebKitHighRefreshRate(_ prefs: WKPreferences) -> Bool {
        var unlocked = false
        let featListSels = ["_features", "_experimentalFeatures"]
        let setSel = NSSelectorFromString("_setEnabled:forFeature:")
        let getSel = NSSelectorFromString("_isEnabledForFeature:")

        if prefs.responds(to: setSel) {
            typealias SetFn = @convention(c) (AnyObject, Selector, ObjCBool, AnyObject) -> Void
            typealias GetFn = @convention(c) (AnyObject, Selector, AnyObject) -> ObjCBool
            let setFn = unsafeBitCast(prefs.method(for: setSel), to: SetFn.self)
            let getFn: GetFn? = prefs.responds(to: getSel)
                ? unsafeBitCast(prefs.method(for: getSel), to: GetFn.self)
                : nil

            for listName in featListSels {
                let listSel = NSSelectorFromString(listName)
                guard WKPreferences.responds(to: listSel),
                      let feats = WKPreferences.perform(listSel)?.takeUnretainedValue() as? [NSObject] else { continue }
                for f in feats {
                    guard let key = f.value(forKey: "key") as? String else { continue }
                    if key == "PreferPageRenderingUpdatesNear60FPSEnabled" {
                        setFn(prefs, setSel, false, f)
                        if let gf = getFn {
                            unlocked = !gf(prefs, getSel, f).boolValue
                        } else {
                            unlocked = true
                        }
                    } else if key == "WebAnimationsCustomFrameRateEnabled" {
                        setFn(prefs, setSel, true, f)
                    }
                }
            }
        }

        // 兼容旧版 macOS WebKit 属性选择器回退
        for key in ["preferPageRenderingUpdatesNear60FPSEnabled", "_preferPageRenderingUpdatesNear60FPSEnabled"] {
            let setter1 = "set_preferPageRenderingUpdatesNear60FPSEnabled:"
            let setter2 = "setPreferPageRenderingUpdatesNear60FPSEnabled:"
            if prefs.responds(to: NSSelectorFromString(key)) ||
               prefs.responds(to: NSSelectorFromString(setter1)) ||
               prefs.responds(to: NSSelectorFromString(setter2)) {
                prefs.setValue(false, forKey: key)
                unlocked = true
            }
        }
        return unlocked
    }

    // 读取真实局域网 IPv4（过滤 utun VPN 与虚拟机网桥），用于绕过 WebKit mDNS .local 限制实现同网零跳 UDP 直连
    private static func getLocalIPv4s() -> [String] {
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let firstAddr = ifaddr else { return [] }
        defer { freeifaddrs(ifaddr) }

        var primary: [String] = []
        var secondary: [String] = []
        let skipPrefixes = ["utun", "tun", "tap", "lo", "awdl", "llw", "anpi", "gif", "stf", "bridge1"]

        var ptr: UnsafeMutablePointer<ifaddrs>? = firstAddr
        while let cur = ptr {
            defer { ptr = cur.pointee.ifa_next }
            let flags = UInt32(cur.pointee.ifa_flags)
            guard (flags & UInt32(IFF_UP)) != 0,
                  (flags & UInt32(IFF_LOOPBACK)) == 0,
                  let sa = cur.pointee.ifa_addr,
                  sa.pointee.sa_family == UInt8(AF_INET) else { continue }

            let name = String(cString: cur.pointee.ifa_name)
            let lower = name.lowercased()
            if skipPrefixes.contains(where: { lower.hasPrefix($0) }) { continue }

            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            if getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
                let ip = String(cString: host)
                if ip.hasPrefix("198.18.") || ip.hasPrefix("169.254.") || ip.hasPrefix("127.") || ip.hasPrefix("0.") { continue }
                if lower.hasPrefix("en") && !ip.hasPrefix("10.211.55.") && !ip.hasPrefix("10.37.129.") {
                    primary.append(ip)
                } else {
                    secondary.append(ip)
                }
            }
        }
        var seen = Set<String>()
        return (primary + secondary).filter { seen.insert($0).inserted }
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)

        let appMenu = NSMenu(title: "爆破行动")
        let fsItem = NSMenuItem(title: "切换全屏", action: #selector(toggleFullScreenAction), keyEquivalent: "f")
        fsItem.keyEquivalentModifierMask = [.command, .control]
        appMenu.addItem(fsItem)

        let reloadItem = NSMenuItem(title: "重新载入游戏", action: #selector(reloadGameAction), keyEquivalent: "r")
        reloadItem.keyEquivalentModifierMask = [.command]
        appMenu.addItem(reloadItem)

        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(NSMenuItem(title: "隐藏 爆破行动", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"))
        let minItem = NSMenuItem(title: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        appMenu.addItem(minItem)
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(NSMenuItem(title: "退出 爆破行动", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))

        appMenuItem.submenu = appMenu
        NSApp.mainMenu = mainMenu
    }

    @objc private func toggleFullScreenAction() {
        window?.toggleFullScreen(nil)
    }

    @objc private func reloadGameAction() {
        setMouseCaptured(false)
        webView?.reload()
    }

    // 自动在后台启动内嵌局域网联机与 iPad HTTPS 陀螺仪专道服务（若端口已有 npm start 运行则自动复用）
    private func startEmbeddedLanServer() {
        guard let serverURL = Bundle.main.url(forResource: "server", withExtension: "mjs") else { return }
        let nodeCandidates = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]
        guard let nodeBin = nodeCandidates.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else { return }
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeBin)
        proc.arguments = [serverURL.path]
        proc.currentDirectoryURL = serverURL.deletingLastPathComponent()
        proc.standardOutput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice
        do {
            try proc.run()
            lanServerProc = proc
        } catch { }
    }

    // 使用与屏幕硬件 ProMotion VSync 同步的 CADisplayLink 批量投递 1000Hz HID 鼠标增量，
    // 将跨进程 IPC 调用从 1000 次/秒降至 120 次/秒并消除帧间相位抖动
    private func setupMouseDisplayLink() {
        if #available(macOS 14.0, *) {
            let dl = window.displayLink(target: self, selector: #selector(onMouseDisplayLink(_:)))
            let maxHz = Float(max(120, window.screen?.maximumFramesPerSecond ?? 120))
            dl.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: maxHz, preferred: maxHz)
            dl.isPaused = true
            dl.add(to: .main, forMode: .common)
            displayLinkObj = dl
        }
    }

    private func setMouseSyncActive(_ active: Bool) {
        if #available(macOS 14.0, *) {
            if let dl = displayLinkObj as? CADisplayLink {
                let maxHz = Float(max(120, window?.screen?.maximumFramesPerSecond ?? 120))
                dl.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: maxHz, preferred: maxHz)
                dl.isPaused = !active
                return
            }
        }
        fallbackMouseTimer?.cancel()
        fallbackMouseTimer = nil
        if active {
            let t = DispatchSource.makeTimerSource(flags: .strict, queue: .main)
            t.schedule(deadline: .now(), repeating: .microseconds(8333), leeway: .nanoseconds(0))
            t.setEventHandler { [weak self] in self?.flushPendingMouseDelta() }
            t.resume()
            fallbackMouseTimer = t
        }
    }

    @objc private func onMouseDisplayLink(_ sender: AnyObject) {
        flushPendingMouseDelta()
    }

    private func flushPendingMouseDelta() {
        guard mouseCaptured else { pendingDX = 0; pendingDY = 0; return }
        let dx = pendingDX
        let dy = pendingDY
        guard dx != 0 || dy != 0 else { return }
        pendingDX = 0
        pendingDY = 0
        webView?.evaluateJavaScript("window.__onNativeMouse&&window.__onNativeMouse(\(dx),\(dy));", completionHandler: nil)
    }

    // 捕获 macOS 原始 HID 鼠标输入：
    // 锁定状态下直接消费移动/拖拽/按键/滚轮事件（返回 nil），彻底阻断 WKWebView 高频 DOM 命中测试、拖拽选区、Force Touch 查词与右键菜单卡顿
    private func installMouseDeltaMonitor() {
        let mask: NSEvent.EventTypeMask = [
            .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged,
            .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp
        ]
        eventMonitor = NSEvent.addLocalMonitorForEvents(matching: mask) { [weak self] event in
            guard let self = self, self.mouseCaptured else { return event }
            switch event.type {
            case .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged:
                self.pendingDX += Double(event.deltaX)
                self.pendingDY += Double(event.deltaY)
                return nil
            case .leftMouseDown:
                self.flushPendingMouseDelta()
                self.webView?.evaluateJavaScript("window.__onNativeMouseBtn&&window.__onNativeMouseBtn(0,true);", completionHandler: nil)
                return nil
            case .leftMouseUp:
                self.webView?.evaluateJavaScript("window.__onNativeMouseBtn&&window.__onNativeMouseBtn(0,false);", completionHandler: nil)
                return nil
            case .rightMouseDown:
                self.flushPendingMouseDelta()
                self.webView?.evaluateJavaScript("window.__onNativeMouseBtn&&window.__onNativeMouseBtn(2,true);", completionHandler: nil)
                return nil
            case .rightMouseUp:
                self.webView?.evaluateJavaScript("window.__onNativeMouseBtn&&window.__onNativeMouseBtn(2,false);", completionHandler: nil)
                return nil
            default:
                return event
            }
        }
    }

    private func warpCursorToWindowCenter() {
        guard let win = window else { return }
        let primaryH = NSScreen.screens.first?.frame.height ?? (NSScreen.main?.frame.height ?? 1080)
        let wf = win.frame
        let quartzPt = CGPoint(x: wf.midX, y: primaryH - wf.midY)
        if let src = CGEventSource(stateID: .combinedSessionState) {
            src.localEventsSuppressionInterval = 0.0
        }
        CGWarpMouseCursorPosition(quartzPt)
    }

    func setMouseCaptured(_ capture: Bool) {
        let canCapture = capture && !isSelfTest && NSApp.isActive && (window?.isKeyWindow ?? false)
        if canCapture == mouseCaptured {
            notifyLockState(mouseCaptured)
            return
        }
        if canCapture {
            warpCursorToWindowCenter()
            CGAssociateMouseAndMouseCursorPosition(0)
            if !cursorHidden {
                NSCursor.hide()
                cursorHidden = true
            }
            mouseCaptured = true
            pendingDX = 0
            pendingDY = 0
            setMouseSyncActive(true)
            window?.makeFirstResponder(webView)
            notifyLockState(true)
        } else {
            CGAssociateMouseAndMouseCursorPosition(1)
            if cursorHidden {
                NSCursor.unhide()
                cursorHidden = false
            }
            mouseCaptured = false
            pendingDX = 0
            pendingDY = 0
            setMouseSyncActive(false)
            notifyLockState(false)
        }
    }

    private func notifyLockState(_ on: Bool) {
        let lit = on ? "true" : "false"
        webView?.evaluateJavaScript("window.__onNativeLockChange&&window.__onNativeLockChange(\(lit));", completionHandler: nil)
    }

    // MARK: - WKScriptMessageHandler
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "nativeHost", let dict = message.body as? [String: Any], let cmd = dict["cmd"] as? String else { return }
        switch cmd {
        case "lock":
            let val = (dict["value"] as? Bool) ?? false
            setMouseCaptured(val)
        case "fullscreen":
            window?.toggleFullScreen(nil)
        case "fps":
            if #available(macOS 14.0, *), let dl = displayLinkObj as? CADisplayLink {
                let req = (dict["value"] as? NSNumber)?.intValue ?? 120
                let screenMax = Float(max(120, window?.screen?.maximumFramesPerSecond ?? 120))
                let pref = req > 0 ? min(screenMax, Float(max(60, req))) : screenMax
                dl.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: screenMax, preferred: pref)
            }
        case "quit":
            setMouseCaptured(false)
            NSApp.terminate(nil)
        default:
            break
        }
    }

    // MARK: - Self-Test Hook（实测真实 WindowServer 图层提交率与原生 rAF VSync 帧率）
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard isSelfTest else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) {
            let startJS = """
            (() => {
              document.querySelector('#b-play')?.click();
              document.querySelector('.team-card.ct')?.click();
              if (window.__game) { window.__game.phase = 'live'; window.__game.freeze = false; }
              window.__stRaf = [];
              let last = 0;
              function probe(t) {
                if (last > 0) window.__stRaf.push(t - last);
                last = t;
                if (window.__view) window.__view.yaw += 0.016;
                requestAnimationFrame(probe);
              }
              requestAnimationFrame(probe);
              return true;
            })();
            """
            webView.evaluateJavaScript(startJS) { _, _ in
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                    let c0 = (webView.value(forKey: "_countOfUpdatesWithLayerChanges") as? Int) ?? -1
                    let t0 = CACurrentMediaTime()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
                        let c1 = (webView.value(forKey: "_countOfUpdatesWithLayerChanges") as? Int) ?? -1
                        let elapsed = max(0.001, CACurrentMediaTime() - t0)
                        let layerCommitsHz = Double(c1 - c0) / elapsed
                        let checkJS = """
                        (() => {
                          const a = (window.__stRaf || []).slice(-100);
                          const avg = a.length ? a.reduce((p, c) => p + c, 0) / a.length : 0;
                          const sorted = [...a].sort((x, y) => x - y);
                          return JSON.stringify({
                            native: !!window.__nativeHost?.isNative,
                            highRefreshUnlocked: !!window.__nativeHost?.highRefreshUnlocked,
                            rafHz: avg > 0 ? +(1000 / avg).toFixed(1) : 0,
                            rafP95Ms: sorted.length ? +sorted[Math.floor(sorted.length * 0.95)].toFixed(2) : 0,
                            gameTime: +(window.__game?.time || 0).toFixed(3),
                            phase: window.__game?.phase || 'none',
                            players: window.__game?.players?.length || 0,
                            perf: window.__perf ? window.__perf() : null
                          });
                        })();
                        """
                        webView.evaluateJavaScript(checkJS) { res, err in
                            if let err = err {
                                fputs("SELF_TEST_ERROR: \(err)\n", stderr)
                                exit(1)
                            }
                            print("SELF_TEST_OK: layerCommitsHz=\(String(format: "%.1f", layerCommitsHz)) \(res ?? "{}")")
                            exit(0)
                        }
                    }
                }
            }
        }
    }

    // MARK: - Window & App Lifecycle Safety（切后台/失焦/退出必释放鼠标锁定）
    func windowDidChangeScreen(_ notification: Notification) {
        if mouseCaptured { setMouseSyncActive(true) }
    }
    func windowDidResignKey(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
    }
    func windowWillMiniaturize(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(true);", completionHandler: nil)
    }
    func windowDidDeminiaturize(_ notification: Notification) {
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(false);", completionHandler: nil)
    }
    func applicationDidHide(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(true);", completionHandler: nil)
    }
    func applicationDidUnhide(_ notification: Notification) {
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(false);", completionHandler: nil)
    }
    func applicationDidResignActive(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }
    func applicationWillTerminate(_ notification: Notification) {
        fallbackMouseTimer?.cancel()
        fallbackMouseTimer = nil
        if #available(macOS 14.0, *), let dl = displayLinkObj as? CADisplayLink {
            dl.invalidate()
        }
        displayLinkObj = nil
        if mouseCaptured || cursorHidden {
            CGAssociateMouseAndMouseCursorPosition(1)
            if cursorHidden { NSCursor.unhide(); cursorHidden = false }
        }
        if let monitor = eventMonitor {
            NSEvent.removeMonitor(monitor)
            eventMonitor = nil
        }
        if let proc = lanServerProc, proc.isRunning {
            proc.terminate()
        }
        lanServerProc = nil
    }
}

let app = NSApplication.shared
app.setActivationPolicy(CommandLine.arguments.contains("--self-test") ? .accessory : .regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
