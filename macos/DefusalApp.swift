import Cocoa
import WebKit
import CoreGraphics
import QuartzCore
import CryptoKit
import Darwin

private struct UpdateManifest: Codable {
    let version: String
    let builtAt: String
    let appFile: String
    let appSha256: String
    let appBytes: Int
}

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
    private var isOnlineHost = false
    private var bgHostTimer: DispatchSourceTimer?
    private var bgTickInFlight = false
    private var bgTickSentAt: TimeInterval = 0
    private let isSelfTest = CommandLine.arguments.contains("--self-test")
    private let updateTestDir = AppDelegate.argValue("--self-test-update-dir")
    private var isUpdateSelfTest: Bool { updateTestDir != nil }
    private lazy var updateTestApply = CommandLine.arguments.contains("--self-test-update-apply")
    private lazy var updateBaseURL: String = {
        if updateTestDir != nil,
           let custom = AppDelegate.argValue("--self-test-update-url"),
           let comp = URLComponents(string: custom),
           comp.scheme == "http",
           comp.host == "127.0.0.1",
           let port = comp.port {
            let trimmedPath = comp.path.hasSuffix("/") ? String(comp.path.dropLast()) : comp.path
            return "http://127.0.0.1:\(port)\(trimmedPath)"
        }
        return Self.defaultUpdateBaseURL
    }()

    private static let defaultUpdateBaseURL = "https://azgg00.github.io/cs2-defusal"

    private var userContentController: WKUserContentController!
    private var bundledManifest: UpdateManifest?
    private var activeVersion = "dev"
    private var activeBuiltAt = ""
    private var activeSource = "bundle"
    private var initialResolvedSource = "bundle"
    private var initialResolvedVersion = "dev"
    private var loadedFromCache = false
    private var didFallbackToBundle = false
    private var pendingUpdateVersion: String?
    private var updateCheckInFlight = false
    private var isApplyingUpdate = false
    private var didRunUpdateSelfTestCheck = false
    private var didReloadForUpdateTest = false
    private var updateTestStatus = "none"
    private var updateTestDownloadedVersion: String?
    private var cachedBridgeLocalIpsJS = "[]"
    private var cachedBridgeMaxHz = 120

    private lazy var updateDir: URL = {
        if let dir = updateTestDir {
            return URL(fileURLWithPath: dir, isDirectory: true)
        }
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support", isDirectory: true)
        return appSupport
            .appendingPathComponent("com.defusal.tactical", isDirectory: true)
            .appendingPathComponent("update", isDirectory: true)
    }()

    private lazy var updateSession: URLSession = {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        cfg.urlCache = nil
        cfg.timeoutIntervalForRequest = 12
        cfg.timeoutIntervalForResource = 30
        return URLSession(configuration: cfg)
    }()

    private static func argValue(_ flag: String) -> String? {
        let args = CommandLine.arguments
        guard let idx = args.firstIndex(of: flag), idx + 1 < args.count else { return nil }
        return args[idx + 1]
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // 告知 macOS 内核进入低延迟高刷游戏模式：禁用定时器合并，优先调度至 M 系列性能核与 120Hz ProMotion
        perfActivity = ProcessInfo.processInfo.beginActivity(
            options: [.userInteractive, .latencyCritical, .idleSystemSleepDisabled],
            reason: "120Hz ProMotion Tactical FPS Rendering"
        )
        if !isSelfTest && !isUpdateSelfTest {
            setupMainMenu()
            startEmbeddedLanServer()
        }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        highRefreshUnlocked = Self.unlockWebKitHighRefreshRate(config.preferences)

        cachedBridgeMaxHz = NSScreen.main?.maximumFramesPerSecond ?? 120
        let localIps = Self.getLocalIPv4s()
        cachedBridgeLocalIpsJS = "[" + localIps.map { "'\($0)'" }.joined(separator: ",") + "]"
        let userContent = WKUserContentController()
        userContent.add(self, name: "nativeHost")
        userContentController = userContent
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

        let headlessTest = isSelfTest || isUpdateSelfTest
        window = GameWindow(
            contentRect: frame,
            styleMask: headlessTest ? [.borderless] : [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "爆破行动 DEFUSAL"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(calibratedRed: 0.04, green: 0.04, blue: 0.05, alpha: 1.0)
        window.collectionBehavior = headlessTest ? [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle] : [.fullScreenPrimary, .managed]
        window.minSize = NSSize(width: 960, height: 600)
        window.acceptsMouseMovedEvents = true
        window.isReleasedWhenClosed = false
        window.delegate = self
        if !headlessTest {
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

        loadActiveGame(recordInitial: true)

        if isSelfTest {
            // 保持极低非零不透明度以激活 WindowServer ProMotion CVDisplayLink，验证真实 120Hz 图层提交率且不打扰桌面焦点
            window.setFrame(NSRect(x: 24, y: 24, width: 640, height: 400), display: true)
            window.alphaValue = 0.02
            window.ignoresMouseEvents = true
            window.orderFrontRegardless()
        } else if isUpdateSelfTest {
            window.setFrame(NSRect(x: 24, y: 24, width: 480, height: 320), display: false)
            window.alphaValue = 0.0
            window.orderBack(nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 15.0) {
                fputs("UPDATE_TEST_TIMEOUT\n", stderr)
                exit(1)
            }
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            window.makeFirstResponder(webView)
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
                self?.checkForUpdates(manual: false)
            }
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

        appMenu.addItem(NSMenuItem(title: "检查更新…", action: #selector(checkForUpdatesAction), keyEquivalent: ""))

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
        loadActiveGame()
    }

    @objc private func checkForUpdatesAction() {
        checkForUpdates(manual: true)
    }

    // MARK: - 在线内核热更新（SHA-256 校验 + 原子替换 + 断网/旧包自动回退 + localStorage 继承）
    private static func isValidHex(_ s: String, len: Int) -> Bool {
        guard s.count == len else { return false }
        for ch in s.unicodeScalars {
            let v = ch.value
            if !((v >= 48 && v <= 57) || (v >= 97 && v <= 102)) { return false }
        }
        return true
    }

    private static func isSafeFilename(_ s: String) -> Bool {
        guard !s.isEmpty, s != ".", s != ".." else { return false }
        for ch in s.unicodeScalars {
            let v = ch.value
            let ok = (v >= 48 && v <= 57) || (v >= 65 && v <= 90) || (v >= 97 && v <= 122) || v == 46 || v == 45 || v == 95
            if !ok { return false }
        }
        return true
    }

    private func isValidManifest(_ m: UpdateManifest) -> Bool {
        let minBytes = isUpdateSelfTest ? 32 : 100_000
        return Self.isValidHex(m.version, len: 12)
            && !m.builtAt.isEmpty
            && Self.isSafeFilename(m.appFile)
            && Self.isValidHex(m.appSha256, len: 64)
            && m.appBytes >= minBytes
            && m.appBytes <= 25_000_000
    }

    private static func parseISO8601(_ s: String) -> Date? {
        let f1 = ISO8601DateFormatter()
        f1.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f1.date(from: s) { return d }
        let f2 = ISO8601DateFormatter()
        f2.formatOptions = [.withInternetDateTime]
        return f2.date(from: s)
    }

    private static func isNewer(_ a: String, than b: String) -> Bool {
        if let da = parseISO8601(a), let db = parseISO8601(b) {
            return da > db
        }
        return a > b
    }

    private static func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private func loadBundledManifest() -> UpdateManifest? {
        if isUpdateSelfTest,
           let raw = Self.argValue("--self-test-bundle-version"),
           let data = raw.data(using: .utf8),
           let m = try? JSONDecoder().decode(UpdateManifest.self, from: data) {
            return m
        }
        guard let url = Bundle.main.url(forResource: "version", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(UpdateManifest.self, from: data)
    }

    private func validateHtmlPayload(_ data: Data, against manifest: UpdateManifest) -> Bool {
        guard isValidManifest(manifest),
              data.count == manifest.appBytes,
              Self.sha256Hex(data) == manifest.appSha256,
              let text = String(data: data, encoding: .utf8),
              text.contains("<script type=\"module\">") else {
            return false
        }
        return true
    }

    private func validCachedUpdate() -> (url: URL, manifest: UpdateManifest)? {
        let manifestURL = updateDir.appendingPathComponent("version.json")
        let htmlURL = updateDir.appendingPathComponent("index.html")
        guard let mData = try? Data(contentsOf: manifestURL),
              let manifest = try? JSONDecoder().decode(UpdateManifest.self, from: mData),
              let htmlData = try? Data(contentsOf: htmlURL),
              validateHtmlPayload(htmlData, against: manifest) else {
            return nil
        }
        if let b = bundledManifest {
            if manifest.version == b.version { return nil }
            if !Self.isNewer(manifest.builtAt, than: b.builtAt) { return nil }
        }
        return (htmlURL, manifest)
    }

    private func removeUpdateCache() {
        if FileManager.default.fileExists(atPath: updateDir.path) {
            try? FileManager.default.removeItem(at: updateDir)
        }
    }

    private func resolveInitialActiveGame() -> URL? {
        bundledManifest = loadBundledManifest()
        if let cached = validCachedUpdate() {
            activeVersion = cached.manifest.version
            activeBuiltAt = cached.manifest.builtAt
            activeSource = "cache"
            loadedFromCache = true
            return cached.url
        }
        removeUpdateCache()
        activeVersion = bundledManifest?.version ?? "dev"
        activeBuiltAt = bundledManifest?.builtAt ?? ""
        activeSource = "bundle"
        loadedFromCache = false
        return Bundle.main.url(forResource: "index", withExtension: "html")
    }

    private func makeBridgeJS() -> String {
        let safeVer = Self.isValidHex(activeVersion, len: 12) ? activeVersion : "dev"
        let pendingLit: String = {
            if let pv = pendingUpdateVersion, Self.isValidHex(pv, len: 12) {
                return "{ version: '\(pv)' }"
            }
            return "null"
        }()
        return """
        window.__nativeHost = {
          isNative: true,
          platform: 'macos-arm64',
          highRefreshUnlocked: \(highRefreshUnlocked ? "true" : "false"),
          displayMaxHz: \(cachedBridgeMaxHz),
          localIps: \(cachedBridgeLocalIpsJS),
          appVersion: '\(safeVer)',
          updateSource: '\(activeSource)',
          pendingUpdate: \(pendingLit),
          setLock(on) {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'lock', value: !!on });
          },
          toggleFullscreen() {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'fullscreen' });
          },
          setTargetFps(fps) {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'fps', value: fps | 0 });
          },
          setOnlineHost(on) {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'onlineHost', value: !!on });
          },
          applyUpdate() {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'applyUpdate' });
          },
          checkUpdate() {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'checkUpdate' });
          },
          quit() {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'quit' });
          }
        };
        """
    }

    private func installBridgeScript() {
        userContentController?.removeAllUserScripts()
        userContentController?.addUserScript(WKUserScript(source: makeBridgeJS(), injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    private func loadActiveGame(recordInitial: Bool = false) {
        didFallbackToBundle = false
        let targetURL = resolveInitialActiveGame()
        if recordInitial {
            initialResolvedSource = activeSource
            initialResolvedVersion = activeVersion
        }
        installBridgeScript()
        if let url = targetURL {
            webView?.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }

    private func jsStringLiteral(_ s: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [s]),
              let arrStr = String(data: data, encoding: .utf8),
              arrStr.count >= 2 else { return "\"\"" }
        return String(arrStr.dropFirst().dropLast())
    }

    private func notifyUpdateReady(_ version: String) {
        guard Self.isValidHex(version, len: 12) else { return }
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.__onNativeUpdateReady&&window.__onNativeUpdateReady({version:'\(version)'});", completionHandler: nil)
        }
    }

    private func notifyUpdateStatus(_ msg: String) {
        let lit = jsStringLiteral(msg)
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.__onNativeUpdateStatus&&window.__onNativeUpdateStatus(\(lit));", completionHandler: nil)
        }
    }

    private func applyPendingUpdate() {
        guard validCachedUpdate() != nil else {
            notifyUpdateStatus("未发现可用的更新缓存")
            return
        }
        setMouseCaptured(false)
        pendingUpdateVersion = nil
        isApplyingUpdate = true
        loadActiveGame()
    }

    private func checkForUpdates(manual: Bool, completion: ((String, String?) -> Void)? = nil) {
        guard !isSelfTest, !updateCheckInFlight else {
            completion?("busy", nil)
            return
        }
        updateCheckInFlight = true
        let finish: (String, String?) -> Void = { [weak self] status, ver in
            DispatchQueue.main.async {
                self?.updateCheckInFlight = false
                completion?(status, ver)
            }
        }

        let ts = Int(Date().timeIntervalSince1970 * 1000)
        guard let manifestURL = URL(string: "\(updateBaseURL)/version.json?t=\(ts)") else {
            if manual { notifyUpdateStatus("更新地址无效") }
            finish("error", nil)
            return
        }

        updateSession.dataTask(with: manifestURL) { [weak self] data, resp, err in
            guard let self = self else { return }
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            guard err == nil, (200..<300).contains(code),
                  let data = data,
                  let remote = try? JSONDecoder().decode(UpdateManifest.self, from: data) else {
                if manual { self.notifyUpdateStatus("离线或网络异常，无法检查更新") }
                finish("error", nil)
                return
            }

            guard self.isValidManifest(remote) else {
                if manual { self.notifyUpdateStatus("更新清单校验失败") }
                finish("invalid", nil)
                return
            }

            if remote.version == self.pendingUpdateVersion {
                if manual { self.notifyUpdateReady(remote.version) }
                finish("ready", remote.version)
                return
            }

            if remote.version == self.activeVersion || (!self.activeBuiltAt.isEmpty && !Self.isNewer(remote.builtAt, than: self.activeBuiltAt)) {
                if manual { self.notifyUpdateStatus("当前已是最新版本 (\(String(self.activeVersion.prefix(7))))") }
                finish("uptodate", nil)
                return
            }

            guard let appURL = URL(string: "\(self.updateBaseURL)/\(remote.appFile)?v=\(remote.version)") else {
                if manual { self.notifyUpdateStatus("下载地址无效") }
                finish("error", nil)
                return
            }

            if manual { self.notifyUpdateStatus("正在下载更新 (\(String(remote.version.prefix(7))))…") }
            self.updateSession.dataTask(with: appURL) { [weak self] appData, appResp, appErr in
                guard let self = self else { return }
                let appCode = (appResp as? HTTPURLResponse)?.statusCode ?? 0
                guard appErr == nil, (200..<300).contains(appCode),
                      let appData = appData,
                      self.validateHtmlPayload(appData, against: remote) else {
                    if manual { self.notifyUpdateStatus("更新包下载或完整性校验失败") }
                    finish("invalid", nil)
                    return
                }

                do {
                    try FileManager.default.createDirectory(at: self.updateDir, withIntermediateDirectories: true)
                    let htmlDst = self.updateDir.appendingPathComponent("index.html")
                    let manDst = self.updateDir.appendingPathComponent("version.json")
                    try appData.write(to: htmlDst, options: .atomic)
                    let manData = try JSONEncoder().encode(remote)
                    try manData.write(to: manDst, options: .atomic)
                    DispatchQueue.main.async {
                        self.pendingUpdateVersion = remote.version
                        self.notifyUpdateReady(remote.version)
                        finish("downloaded", remote.version)
                    }
                } catch {
                    if manual { self.notifyUpdateStatus("写入更新缓存失败") }
                    finish("error", nil)
                }
            }.resume()
        }.resume()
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
        let canCapture = capture && !isSelfTest && !isUpdateSelfTest && NSApp.isActive && (window?.isKeyWindow ?? false)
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
        case "applyUpdate":
            applyPendingUpdate()
        case "checkUpdate":
            checkForUpdates(manual: false)
        case "onlineHost":
            isOnlineHost = (dict["value"] as? Bool) ?? false
            syncNativeBgHostTimer()
        case "quit":
            setMouseCaptured(false)
            NSApp.terminate(nil)
        default:
            break
        }
    }

    private func reportUpdateTestAndExit(_ payload: [String: Any]) {
        if let data = try? JSONSerialization.data(withJSONObject: payload),
           let s = String(data: data, encoding: .utf8) {
            print("UPDATE_TEST_OK: \(s)")
        } else {
            print("UPDATE_TEST_OK: {}")
        }
        exit(0)
    }

    private func finishUpdateSelfTestReadback() {
        let js = """
        (() => {
          const probe = localStorage.getItem('__upd_ls_probe') || null;
          localStorage.removeItem('__upd_ls_probe');
          return JSON.stringify({
            appVersion: window.__nativeHost?.appVersion || '',
            updateSource: window.__nativeHost?.updateSource || '',
            lsProbe: probe,
            marker: window.__updMarker || null
          });
        })();
        """
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in
            guard let self = self else { return }
            self.webView.evaluateJavaScript(js) { [weak self] res, _ in
                guard let self = self else { return }
                let jsInfo = (res as? String).flatMap { $0.data(using: .utf8) }
                    .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
                let cacheExists = FileManager.default.fileExists(atPath: self.updateDir.appendingPathComponent("version.json").path)
                self.reportUpdateTestAndExit([
                    "initialSource": self.initialResolvedSource,
                    "initialVersion": self.initialResolvedVersion,
                    "status": self.updateTestStatus,
                    "downloadedVersion": self.updateTestDownloadedVersion ?? NSNull(),
                    "activeSource": self.activeSource,
                    "activeVersion": self.activeVersion,
                    "cacheExists": cacheExists,
                    "jsAppVersion": jsInfo["appVersion"] ?? "",
                    "jsUpdateSource": jsInfo["updateSource"] ?? "",
                    "lsProbe": jsInfo["lsProbe"] ?? NSNull(),
                    "marker": jsInfo["marker"] ?? NSNull(),
                ])
            }
        }
    }

    // MARK: - Navigation Fallback & Self-Test Hooks
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        if loadedFromCache && !didFallbackToBundle {
            didFallbackToBundle = true
            removeUpdateCache()
            pendingUpdateVersion = nil
            loadActiveGame()
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        if loadedFromCache && !didFallbackToBundle {
            didFallbackToBundle = true
            removeUpdateCache()
            pendingUpdateVersion = nil
            loadActiveGame()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if isUpdateSelfTest {
            if didReloadForUpdateTest {
                finishUpdateSelfTestReadback()
                return
            }
            if didRunUpdateSelfTestCheck { return }
            didRunUpdateSelfTestCheck = true
            checkForUpdates(manual: false) { [weak self] status, ver in
                guard let self = self else { return }
                self.updateTestStatus = status
                self.updateTestDownloadedVersion = ver
                if self.updateTestApply && (status == "downloaded" || status == "ready") {
                    webView.evaluateJavaScript("localStorage.setItem('__upd_ls_probe','KEEP_ME'); true;") { _, _ in
                        self.didReloadForUpdateTest = true
                        self.applyPendingUpdate()
                    }
                } else {
                    self.finishUpdateSelfTestReadback()
                }
            }
            return
        }
        if !isSelfTest {
            if let pv = pendingUpdateVersion {
                notifyUpdateReady(pv)
            }
            return
        }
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

    // MARK: - Native Background Host Timer (保持房主切到后台/被遮挡/切桌面时 60Hz 权威物理模拟不暂停)
    private func syncNativeBgHostTimer() {
        let isOccluded = !(window?.occlusionState.contains(.visible) ?? true)
        let isHiddenOrMin = (window?.isMiniaturized ?? false) || NSApp.isHidden
        let shouldRun = isOnlineHost && (!NSApp.isActive || isOccluded || isHiddenOrMin)
        if shouldRun {
            if bgHostTimer == nil {
                let t = DispatchSource.makeTimerSource(flags: .strict, queue: .main)
                t.schedule(deadline: .now() + .milliseconds(16), repeating: .microseconds(16667), leeway: .milliseconds(2))
                t.setEventHandler { [weak self] in
                    guard let self = self, self.isOnlineHost else { return }
                    let now = CACurrentMediaTime()
                    if self.bgTickInFlight && (now - self.bgTickSentAt) < 0.15 { return }
                    self.bgTickInFlight = true
                    self.bgTickSentAt = now
                    self.webView?.evaluateJavaScript("window.__nativeHostBgTick&&window.__nativeHostBgTick();") { [weak self] _, _ in
                        self?.bgTickInFlight = false
                    }
                }
                t.resume()
                bgHostTimer = t
            }
        } else if let t = bgHostTimer {
            t.cancel()
            bgHostTimer = nil
            bgTickInFlight = false
        }
    }

    // MARK: - Window & App Lifecycle Safety（切后台/失焦/退出必释放鼠标锁定；联机房主自动切入原生后台时钟）
    func windowDidChangeScreen(_ notification: Notification) {
        if mouseCaptured { setMouseSyncActive(true) }
    }
    func windowDidChangeOcclusionState(_ notification: Notification) {
        if isSelfTest { return }
        let isOccluded = !(window?.occlusionState.contains(.visible) ?? true)
        let paused = isOccluded || (window?.isMiniaturized ?? false) || NSApp.isHidden
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(\(paused ? "true" : "false"));", completionHandler: nil)
        syncNativeBgHostTimer()
    }
    func windowDidBecomeKey(_ notification: Notification) {
        syncNativeBgHostTimer()
    }
    func windowDidResignKey(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        syncNativeBgHostTimer()
    }
    func windowWillMiniaturize(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(true);", completionHandler: nil)
        syncNativeBgHostTimer()
    }
    func windowDidDeminiaturize(_ notification: Notification) {
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(false);", completionHandler: nil)
        syncNativeBgHostTimer()
    }
    func applicationDidHide(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(true);", completionHandler: nil)
        syncNativeBgHostTimer()
    }
    func applicationDidUnhide(_ notification: Notification) {
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(false);", completionHandler: nil)
        syncNativeBgHostTimer()
    }
    func applicationDidBecomeActive(_ notification: Notification) {
        syncNativeBgHostTimer()
    }
    func applicationDidResignActive(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        syncNativeBgHostTimer()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }
    func applicationWillTerminate(_ notification: Notification) {
        bgHostTimer?.cancel()
        bgHostTimer = nil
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
app.setActivationPolicy((CommandLine.arguments.contains("--self-test") || CommandLine.arguments.contains("--self-test-update-dir")) ? .accessory : .regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
