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

// MARK: - 物理网卡直通网络桥（绕过 Shadowrocket / VPN 虚拟 TUN 网卡，零额外服务器实现直连打洞与免代理中转）
final class PhysicalNetBridge {
    private static let relayHost = "8.148.74.240"
    private static let relayPort: UInt16 = 3478
    private static let stunMagic: UInt32 = 0x2112A442
    private static let stunMagicBytes: [UInt8] = [0x21, 0x12, 0xA4, 0x42]
    private static let fpXor: UInt32 = 0x5354554E
    private static let stunSeeds: [(String, UInt16)] = [
        ("180.76.162.88", 3478),    // stun.chat.bilibili.com (~10ms)
        ("111.206.174.3", 3478),    // stun.miwifi.com (~11ms)
        ("116.162.157.196", 3478),  // stun.hitv.com (~29ms)
        ("106.12.251.31", 3478),    // stun.chat.bilibili.com (~33ms)
        ("8.148.74.240", 3478),     // backup (~43ms)
    ]
    private static let crc32Table: [UInt32] = {
        (0..<256).map { i -> UInt32 in
            var c = UInt32(i)
            for _ in 0..<8 {
                c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1)
            }
            return c
        }
    }()

    private struct PeerKey: Hashable {
        let ip: UInt32 // host byte order
        let port: UInt16
    }

    private final class RelaySession {
        let clientPort: UInt16
        let upstreamFd: Int32
        let readSource: DispatchSourceRead
        var lastActive: TimeInterval
        var closed = false

        init(clientPort: UInt16, upstreamFd: Int32, readSource: DispatchSourceRead, now: TimeInterval) {
            self.clientPort = clientPort
            self.upstreamFd = upstreamFd
            self.readSource = readSource
            self.lastActive = now
        }

        func close() {
            guard !closed else { return }
            closed = true
            readSource.cancel()
        }
    }

    private final class Allocation {
        let clientPort: UInt16
        let extFd: Int32
        let localPort: UInt16
        let readSource: DispatchSourceRead
        let stunTxnId: [UInt8]
        var pendingAllocTxnId: [UInt8]
        var discovering = true
        var discoveryTimer: DispatchSourceTimer?
        var publicIP: UInt32?
        var publicPort: UInt16?
        var permissions = Set<UInt32>()
        var chanToPeer: [UInt16: PeerKey] = [:]
        var peerToChan: [PeerKey: UInt16] = [:]
        var outboundPorts: [UInt32: Set<UInt16>] = [:]
        var receivedFromPeers = Set<UInt32>()
        var pinholeScheduledPeers = Set<UInt32>()
        var pinholeTimers: [UInt32: DispatchSourceTimer] = [:]
        var expiresAt: TimeInterval
        var closed = false

        init(clientPort: UInt16, extFd: Int32, localPort: UInt16, readSource: DispatchSourceRead, stunTxnId: [UInt8], allocTxnId: [UInt8], expiresAt: TimeInterval) {
            self.clientPort = clientPort
            self.extFd = extFd
            self.localPort = localPort
            self.readSource = readSource
            self.stunTxnId = stunTxnId
            self.pendingAllocTxnId = allocTxnId
            self.expiresAt = expiresAt
        }

        func cancelPinhole(for ip: UInt32) {
            if let t = pinholeTimers.removeValue(forKey: ip) {
                t.cancel()
            }
        }

        func close() {
            guard !closed else { return }
            closed = true
            discoveryTimer?.cancel()
            discoveryTimer = nil
            for (_, t) in pinholeTimers { t.cancel() }
            pinholeTimers.removeAll()
            readSource.cancel()
        }
    }

    private let queue = DispatchQueue(label: "com.defusal.netbridge", qos: .userInteractive)
    private let realm = "defusal.local"
    let username: String
    let password: String
    private let nonce: String
    private let md5Key: SymmetricKey
    private(set) var directTurnPort: UInt16 = 0
    private(set) var relayTurnPort: UInt16 = 0
    private(set) var physIfName: String = ""
    private(set) var physIp: String = ""
    var onAllocMapped: ((UInt16, UInt16) -> Void)?

    private var directFd: Int32 = -1
    private var relayFd: Int32 = -1
    private var directSource: DispatchSourceRead?
    private var relaySource: DispatchSourceRead?
    private var cleanupTimer: DispatchSourceTimer?
    private var relaySessions: [UInt16: RelaySession] = [:]
    private var allocations: [UInt16: Allocation] = [:]
    private let relayDestIP: UInt32
    private var stopped = false

    private static func randomHex(bytes: Int) -> String {
        var arr = [UInt8](repeating: 0, count: bytes)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes, &arr)
        return arr.map { String(format: "%02x", $0) }.joined()
    }

    private static func randomBytes(_ count: Int) -> [UInt8] {
        var arr = [UInt8](repeating: 0, count: count)
        _ = SecRandomCopyBytes(kSecRandomDefault, count, &arr)
        return arr
    }

    private static func parseIPv4(_ s: String) -> UInt32? {
        var addr = in_addr()
        guard inet_pton(AF_INET, s, &addr) == 1 else { return nil }
        return UInt32(bigEndian: addr.s_addr)
    }

    private static func formatIPv4(_ ip: UInt32) -> String {
        let b0 = (ip >> 24) & 0xFF
        let b1 = (ip >> 16) & 0xFF
        let b2 = (ip >> 8) & 0xFF
        let b3 = ip & 0xFF
        return "\(b0).\(b1).\(b2).\(b3)"
    }

    private static func isPrivateLanIPv4(_ ip: UInt32) -> Bool {
        let a = (ip >> 24) & 0xFF
        let b = (ip >> 16) & 0xFF
        if a == 10 { return true }
        if a == 172 && b >= 16 && b <= 31 { return true }
        if a == 192 && b == 168 { return true }
        return false
    }

    private static func isPublicIPv4(_ ip: UInt32) -> Bool {
        let a = (ip >> 24) & 0xFF
        let b = (ip >> 16) & 0xFF
        if a == 0 || a == 10 || a == 127 || a >= 224 { return false }
        if a == 100 && b >= 64 && b <= 127 { return false }
        if a == 169 && b == 254 { return false }
        if a == 172 && b >= 16 && b <= 31 { return false }
        if a == 192 && b == 168 { return false }
        if a == 198 && (b == 18 || b == 19) { return false }
        return true
    }

    private static func crc32(_ bytes: [UInt8], count: Int) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        for i in 0..<count {
            let idx = Int((crc ^ UInt32(bytes[i])) & 0xFF)
            crc = crc32Table[idx] ^ (crc >> 8)
        }
        return crc ^ 0xFFFFFFFF
    }

    private static func makeSockAddr(ip: UInt32, port: UInt16) -> sockaddr_in {
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr = in_addr(s_addr: ip.bigEndian)
        return addr
    }

    private static func sendUDP(fd: Int32, bytes: UnsafeRawPointer, count: Int, toIP ip: UInt32, port: UInt16) {
        var addr = makeSockAddr(ip: ip, port: port)
        withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                _ = sendto(fd, bytes, count, 0, sa, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
    }

    private static func sendUDPData(fd: Int32, data: [UInt8], toIP ip: UInt32, port: UInt16) {
        data.withUnsafeBytes { raw in
            guard let base = raw.baseAddress else { return }
            sendUDP(fd: fd, bytes: base, count: data.count, toIP: ip, port: port)
        }
    }

    static func findPhysicalInterface() -> (name: String, index: UInt32, ip: String)? {
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let firstAddr = ifaddr else { return nil }
        defer { freeifaddrs(ifaddr) }

        let skipPrefixes = ["utun", "tun", "tap", "lo", "awdl", "llw", "anpi", "gif", "stf", "bridge", "vmnet", "feth", "ipsec"]
        var candidates: [(prio: Int, name: String, index: UInt32, ip: String)] = []

        var ptr: UnsafeMutablePointer<ifaddrs>? = firstAddr
        while let cur = ptr {
            defer { ptr = cur.pointee.ifa_next }
            let flags = UInt32(cur.pointee.ifa_flags)
            guard (flags & UInt32(IFF_UP)) != 0,
                  (flags & UInt32(IFF_RUNNING)) != 0,
                  (flags & UInt32(IFF_LOOPBACK)) == 0,
                  let sa = cur.pointee.ifa_addr,
                  sa.pointee.sa_family == UInt8(AF_INET) else { continue }

            let name = String(cString: cur.pointee.ifa_name)
            let lower = name.lowercased()
            if skipPrefixes.contains(where: { lower.hasPrefix($0) }) { continue }

            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            let ip = String(cString: host)
            if ip.hasPrefix("198.18.") || ip.hasPrefix("169.254.") || ip.hasPrefix("127.") ||
               ip.hasPrefix("0.") || ip.hasPrefix("10.211.55.") || ip.hasPrefix("10.37.129.") {
                continue
            }
            let idx = if_nametoindex(name)
            guard idx != 0 else { continue }
            let prio = lower == "en0" ? 0 : (lower.hasPrefix("en") ? 1 : 2)
            candidates.append((prio, name, idx, ip))
        }
        candidates.sort { $0.prio < $1.prio }
        guard let best = candidates.first else { return nil }
        return (best.name, best.index, best.ip)
    }

    private static func makeUDPSocket(bindIP: UInt32, bindPort: UInt16, ifIndex: UInt32?) -> (fd: Int32, port: UInt16)? {
        let fd = socket(AF_INET, SOCK_DGRAM, 0)
        guard fd >= 0 else { return nil }
        let flags = fcntl(fd, F_GETFL, 0)
        if flags >= 0 { _ = fcntl(fd, F_SETFL, flags | O_NONBLOCK) }
        var bufSize: Int32 = 524288
        _ = setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &bufSize, socklen_t(MemoryLayout<Int32>.size))
        _ = setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &bufSize, socklen_t(MemoryLayout<Int32>.size))
        if let idx = ifIndex {
            var ifIdx = idx
            if setsockopt(fd, IPPROTO_IP, IP_BOUND_IF, &ifIdx, socklen_t(MemoryLayout<UInt32>.size)) != 0 {
                fputs("PhysicalNetBridge: IP_BOUND_IF(\(idx)) errno=\(errno)\n", stderr)
                Darwin.close(fd)
                return nil
            }
        }
        var addr = makeSockAddr(ip: bindIP, port: bindPort)
        let bindRes = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                bind(fd, sa, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bindRes == 0 else {
            Darwin.close(fd)
            return nil
        }
        var bound = sockaddr_in()
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let got = withUnsafeMutablePointer(to: &bound) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                getsockname(fd, sa, &len)
            }
        }
        guard got == 0 else {
            Darwin.close(fd)
            return nil
        }
        return (fd, UInt16(bigEndian: bound.sin_port))
    }

    init?() {
        guard let destIP = Self.parseIPv4(Self.relayHost) else { return nil }
        self.relayDestIP = destIP
        self.username = "df" + Self.randomHex(bytes: 4)
        self.password = Self.randomHex(bytes: 12)
        self.nonce = Self.randomHex(bytes: 12)
        let credData = Data("\(self.username):\(self.realm):\(self.password)".utf8)
        self.md5Key = SymmetricKey(data: Data(Insecure.MD5.hash(data: credData)))

        let loopback = Self.parseIPv4("127.0.0.1")!
        guard let directSock = Self.makeUDPSocket(bindIP: loopback, bindPort: 0, ifIndex: nil),
              let relaySock = Self.makeUDPSocket(bindIP: loopback, bindPort: 0, ifIndex: nil) else {
            return nil
        }
        self.directFd = directSock.fd
        self.directTurnPort = directSock.port
        self.relayFd = relaySock.fd
        self.relayTurnPort = relaySock.port
        let physInfo = Self.findPhysicalInterface()
        self.physIfName = physInfo?.name ?? ""
        self.physIp = physInfo?.ip ?? ""

        let dSrc = DispatchSource.makeReadSource(fileDescriptor: directSock.fd, queue: queue)
        dSrc.setEventHandler { [weak self] in self?.drainDirectListener() }
        dSrc.setCancelHandler { Darwin.close(directSock.fd) }
        self.directSource = dSrc
        dSrc.resume()

        let rSrc = DispatchSource.makeReadSource(fileDescriptor: relaySock.fd, queue: queue)
        rSrc.setEventHandler { [weak self] in self?.drainRelayListener() }
        rSrc.setCancelHandler { Darwin.close(relaySock.fd) }
        self.relaySource = rSrc
        rSrc.resume()

        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + .seconds(30), repeating: .seconds(30))
        timer.setEventHandler { [weak self] in self?.cleanupExpired() }
        self.cleanupTimer = timer
        timer.resume()
    }

    func refreshPhysicalInterfaceInfo() -> (name: String, ip: String) {
        let info = Self.findPhysicalInterface()
        physIfName = info?.name ?? ""
        physIp = info?.ip ?? ""
        return (physIfName, physIp)
    }

    func refreshPhysicalInterfaceName() -> String {
        return refreshPhysicalInterfaceInfo().name
    }

    func stop() {
        queue.sync {
            guard !stopped else { return }
            stopped = true
            cleanupTimer?.cancel()
            cleanupTimer = nil
            for (_, s) in relaySessions { s.close() }
            relaySessions.removeAll()
            for (_, a) in allocations { a.close() }
            allocations.removeAll()
            directSource?.cancel()
            directSource = nil
            relaySource?.cancel()
            relaySource = nil
            directFd = -1
            relayFd = -1
        }
    }

    private func cleanupExpired() {
        let now = CACurrentMediaTime()
        for (port, sess) in relaySessions where now - sess.lastActive > 90 {
            sess.close()
            relaySessions.removeValue(forKey: port)
        }
        for (port, alloc) in allocations where now > alloc.expiresAt {
            alloc.close()
            allocations.removeValue(forKey: port)
        }
    }

    // MARK: - Component A: RelayForwarder (8.148.74.240:3478 via en0)
    private func drainRelayListener() {
        var buf = [UInt8](repeating: 0, count: 2048)
        let now = CACurrentMediaTime()
        while true {
            var srcAddr = sockaddr_in()
            var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = buf.withUnsafeMutableBytes { raw in
                withUnsafeMutablePointer(to: &srcAddr) { ptr in
                    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                        recvfrom(relayFd, raw.baseAddress, raw.count, 0, sa, &addrLen)
                    }
                }
            }
            if n <= 0 { break }
            let srcIP = UInt32(bigEndian: srcAddr.sin_addr.s_addr)
            let clientPort = UInt16(bigEndian: srcAddr.sin_port)
            guard srcIP == 0x7F000001 else { continue }

            let sess: RelaySession
            if let existing = relaySessions[clientPort], !existing.closed {
                sess = existing
            } else {
                guard let phys = Self.findPhysicalInterface(),
                      let up = Self.makeUDPSocket(bindIP: 0, bindPort: 0, ifIndex: phys.index) else {
                    continue
                }
                physIfName = phys.name
                let upFd = up.fd
                let upSrc = DispatchSource.makeReadSource(fileDescriptor: upFd, queue: queue)
                let newSess = RelaySession(clientPort: clientPort, upstreamFd: upFd, readSource: upSrc, now: now)
                upSrc.setEventHandler { [weak self, weak newSess] in
                    guard let self = self, let s = newSess, !s.closed else { return }
                    self.drainRelayUpstream(s)
                }
                upSrc.setCancelHandler { Darwin.close(upFd) }
                relaySessions[clientPort] = newSess
                upSrc.resume()
                sess = newSess
            }
            sess.lastActive = now
            buf.withUnsafeBytes { raw in
                guard let base = raw.baseAddress else { return }
                Self.sendUDP(fd: sess.upstreamFd, bytes: base, count: n, toIP: relayDestIP, port: Self.relayPort)
            }
        }
    }

    private func drainRelayUpstream(_ sess: RelaySession) {
        var buf = [UInt8](repeating: 0, count: 2048)
        let now = CACurrentMediaTime()
        while true {
            var srcAddr = sockaddr_in()
            var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = buf.withUnsafeMutableBytes { raw in
                withUnsafeMutablePointer(to: &srcAddr) { ptr in
                    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                        recvfrom(sess.upstreamFd, raw.baseAddress, raw.count, 0, sa, &addrLen)
                    }
                }
            }
            if n <= 0 { break }
            sess.lastActive = now
            guard relayFd >= 0 else { continue }
            buf.withUnsafeBytes { raw in
                guard let base = raw.baseAddress else { return }
                Self.sendUDP(fd: relayFd, bytes: base, count: n, toIP: 0x7F000001, port: sess.clientPort)
            }
        }
    }

    // MARK: - STUN/TURN 编解码工具 (RFC 5389 / 5766)
    private static func appendAttr(_ out: inout [UInt8], type: UInt16, value: [UInt8]) {
        out.append(UInt8((type >> 8) & 0xFF))
        out.append(UInt8(type & 0xFF))
        let len = UInt16(value.count)
        out.append(UInt8((len >> 8) & 0xFF))
        out.append(UInt8(len & 0xFF))
        out.append(contentsOf: value)
        let pad = (4 - (value.count & 3)) & 3
        if pad > 0 { out.append(contentsOf: repeatElement(0, count: pad)) }
    }

    private static func xorAddrValue(ip: UInt32, port: UInt16) -> [UInt8] {
        let xp = port ^ UInt16(stunMagic >> 16)
        let xi = ip ^ stunMagic
        return [
            0x00, 0x01,
            UInt8((xp >> 8) & 0xFF), UInt8(xp & 0xFF),
            UInt8((xi >> 24) & 0xFF), UInt8((xi >> 16) & 0xFF),
            UInt8((xi >> 8) & 0xFF), UInt8(xi & 0xFF),
        ]
    }

    private static func parseXorAddr(_ bytes: ArraySlice<UInt8>) -> PeerKey? {
        guard bytes.count >= 8 else { return nil }
        let base = bytes.startIndex
        guard bytes[base + 1] == 0x01 else { return nil }
        let xp = (UInt16(bytes[base + 2]) << 8) | UInt16(bytes[base + 3])
        let xi = (UInt32(bytes[base + 4]) << 24) | (UInt32(bytes[base + 5]) << 16) |
                 (UInt32(bytes[base + 6]) << 8) | UInt32(bytes[base + 7])
        return PeerKey(ip: xi ^ stunMagic, port: xp ^ UInt16(stunMagic >> 16))
    }

    private static func parsePlainAddr(_ bytes: ArraySlice<UInt8>) -> PeerKey? {
        guard bytes.count >= 8 else { return nil }
        let base = bytes.startIndex
        guard bytes[base + 1] == 0x01 else { return nil }
        let p = (UInt16(bytes[base + 2]) << 8) | UInt16(bytes[base + 3])
        let ip = (UInt32(bytes[base + 4]) << 24) | (UInt32(bytes[base + 5]) << 16) |
                 (UInt32(bytes[base + 6]) << 8) | UInt32(bytes[base + 7])
        return PeerKey(ip: ip, port: p)
    }

    private static func errorCodeValue(_ code: Int, reason: String) -> [UInt8] {
        var v: [UInt8] = [0, 0, UInt8(code / 100), UInt8(code % 100)]
        v.append(contentsOf: reason.utf8)
        return v
    }

    private func buildStunMessage(type: UInt16, txnId: [UInt8], attrs: [UInt8], withIntegrity: Bool, withFingerprint: Bool) -> [UInt8] {
        var pkt = [UInt8]()
        pkt.reserveCapacity(20 + attrs.count + (withIntegrity ? 24 : 0) + (withFingerprint ? 8 : 0))
        pkt.append(UInt8((type >> 8) & 0xFF))
        pkt.append(UInt8(type & 0xFF))
        pkt.append(0); pkt.append(0)
        pkt.append(contentsOf: Self.stunMagicBytes)
        pkt.append(contentsOf: txnId)
        pkt.append(contentsOf: attrs)

        if withIntegrity {
            // RFC 5389 §15.4: length covers attrs + MESSAGE-INTEGRITY (24B), excluding FINGERPRINT
            let miLen = UInt16(attrs.count + 24)
            pkt[2] = UInt8((miLen >> 8) & 0xFF)
            pkt[3] = UInt8(miLen & 0xFF)
            let mac = HMAC<Insecure.SHA1>.authenticationCode(for: pkt, using: md5Key)
            Self.appendAttr(&pkt, type: 0x0008, value: Array(mac))
        } else {
            let len = UInt16(attrs.count)
            pkt[2] = UInt8((len >> 8) & 0xFF)
            pkt[3] = UInt8(len & 0xFF)
        }

        if withFingerprint {
            let bodyLen = pkt.count - 20 + 8
            pkt[2] = UInt8((bodyLen >> 8) & 0xFF)
            pkt[3] = UInt8(bodyLen & 0xFF)
            let fp = Self.crc32(pkt, count: pkt.count) ^ Self.fpXor
            Self.appendAttr(&pkt, type: 0x8028, value: [
                UInt8((fp >> 24) & 0xFF), UInt8((fp >> 16) & 0xFF),
                UInt8((fp >> 8) & 0xFF), UInt8(fp & 0xFF),
            ])
        }
        return pkt
    }

    private func sendToDirectClient(_ data: [UInt8], port: UInt16) {
        guard directFd >= 0 else { return }
        Self.sendUDPData(fd: directFd, data: data, toIP: 0x7F000001, port: port)
    }

    private func sendError(type: UInt16, txnId: [UInt8], clientPort: UInt16, code: Int, reason: String, includeChallenge: Bool) {
        var attrs = [UInt8]()
        Self.appendAttr(&attrs, type: 0x0009, value: Self.errorCodeValue(code, reason: reason))
        if includeChallenge {
            Self.appendAttr(&attrs, type: 0x0014, value: Array(realm.utf8))
            Self.appendAttr(&attrs, type: 0x0015, value: Array(nonce.utf8))
        }
        let resp = buildStunMessage(type: type, txnId: txnId, attrs: attrs, withIntegrity: false, withFingerprint: true)
        sendToDirectClient(resp, port: clientPort)
    }

    private struct ParsedStun {
        let type: UInt16
        let msgLen: Int
        let txnId: [UInt8]
        var username: String?
        var realm: String?
        var nonce: String?
        var hasIntegrity = false
        var integrityOffset = 0
        var integrityValue: [UInt8]?
        var lifetime: UInt32?
        var requestedTransport: UInt8?
        var channelNumber: UInt16?
        var xorPeerAddrs: [PeerKey] = []
        var xorMappedAddr: PeerKey?
        var mappedAddr: PeerKey?
        var dataPayload: [UInt8]?
    }

    private static func parseStun(_ pkt: [UInt8], count: Int) -> ParsedStun? {
        guard count >= 20 else { return nil }
        guard (pkt[0] & 0xC0) == 0 else { return nil }
        let magic = (UInt32(pkt[4]) << 24) | (UInt32(pkt[5]) << 16) | (UInt32(pkt[6]) << 8) | UInt32(pkt[7])
        guard magic == stunMagic else { return nil }
        let type = (UInt16(pkt[0]) << 8) | UInt16(pkt[1])
        let msgLen = Int((UInt16(pkt[2]) << 8) | UInt16(pkt[3]))
        guard 20 + msgLen <= count else { return nil }
        let txnId = Array(pkt[8..<20])
        var parsed = ParsedStun(type: type, msgLen: msgLen, txnId: txnId)

        var off = 20
        let end = 20 + msgLen
        while off + 4 <= end {
            let aType = (UInt16(pkt[off]) << 8) | UInt16(pkt[off + 1])
            let aLen = Int((UInt16(pkt[off + 2]) << 8) | UInt16(pkt[off + 3]))
            let valStart = off + 4
            let valEnd = valStart + aLen
            guard valEnd <= end else { break }
            let slice = pkt[valStart..<valEnd]
            switch aType {
            case 0x0006:
                parsed.username = String(bytes: slice, encoding: .utf8)
            case 0x0014:
                parsed.realm = String(bytes: slice, encoding: .utf8)
            case 0x0015:
                parsed.nonce = String(bytes: slice, encoding: .utf8)
            case 0x0008:
                if aLen == 20 {
                    parsed.hasIntegrity = true
                    parsed.integrityOffset = off
                    parsed.integrityValue = Array(slice)
                }
            case 0x000D:
                if aLen >= 4 {
                    parsed.lifetime = (UInt32(slice[valStart]) << 24) | (UInt32(slice[valStart + 1]) << 16) |
                                      (UInt32(slice[valStart + 2]) << 8) | UInt32(slice[valStart + 3])
                }
            case 0x0019:
                if aLen >= 1 { parsed.requestedTransport = slice[valStart] }
            case 0x000C:
                if aLen >= 2 {
                    parsed.channelNumber = (UInt16(slice[valStart]) << 8) | UInt16(slice[valStart + 1])
                }
            case 0x0012:
                if let p = parseXorAddr(slice) { parsed.xorPeerAddrs.append(p) }
            case 0x0020:
                parsed.xorMappedAddr = parseXorAddr(slice)
            case 0x0001:
                parsed.mappedAddr = parsePlainAddr(slice)
            case 0x0013:
                parsed.dataPayload = Array(slice)
            default:
                break
            }
            off = valStart + ((aLen + 3) & ~3)
        }
        return parsed
    }

    private func verifyAuth(_ msg: ParsedStun, rawPkt: [UInt8]) -> Bool {
        guard msg.hasIntegrity,
              let miVal = msg.integrityValue,
              msg.username == username,
              msg.realm == realm,
              msg.nonce == nonce,
              msg.integrityOffset >= 20 else {
            return false
        }
        var copy = Array(rawPkt[0..<msg.integrityOffset])
        let lenForHmac = UInt16(msg.integrityOffset - 20 + 24)
        copy[2] = UInt8((lenForHmac >> 8) & 0xFF)
        copy[3] = UInt8(lenForHmac & 0xFF)
        let mac = Array(HMAC<Insecure.SHA1>.authenticationCode(for: copy, using: md5Key))
        return mac == miVal
    }

    // MARK: - Component B: DirectEn0TurnServer (RFC 5766 over en0 + Smart NAT3<->NAT4 Pinhole Opener)
    private func drainDirectListener() {
        var buf = [UInt8](repeating: 0, count: 2048)
        while true {
            var srcAddr = sockaddr_in()
            var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = buf.withUnsafeMutableBytes { raw in
                withUnsafeMutablePointer(to: &srcAddr) { ptr in
                    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                        recvfrom(directFd, raw.baseAddress, raw.count, 0, sa, &addrLen)
                    }
                }
            }
            if n <= 0 { break }
            let srcIP = UInt32(bigEndian: srcAddr.sin_addr.s_addr)
            let clientPort = UInt16(bigEndian: srcAddr.sin_port)
            guard srcIP == 0x7F000001 else { continue }

            // ChannelData hot path: 0x4000 ~ 0x7FFF
            if (buf[0] & 0xC0) == 0x40, n >= 4 {
                let chanNum = (UInt16(buf[0]) << 8) | UInt16(buf[1])
                let dataLen = Int((UInt16(buf[2]) << 8) | UInt16(buf[3]))
                guard 4 + dataLen <= n,
                      let alloc = allocations[clientPort], !alloc.closed,
                      let peer = alloc.chanToPeer[chanNum] else { continue }
                buf.withUnsafeBytes { raw in
                    guard let base = raw.baseAddress else { return }
                    Self.sendUDP(fd: alloc.extFd, bytes: base.advanced(by: 4), count: dataLen, toIP: peer.ip, port: peer.port)
                }
                continue
            }

            guard let msg = Self.parseStun(buf, count: n) else { continue }
            switch msg.type {
            case 0x0001: // STUN Binding Request
                var attrs = [UInt8]()
                Self.appendAttr(&attrs, type: 0x0020, value: Self.xorAddrValue(ip: 0x7F000001, port: clientPort))
                let resp = buildStunMessage(type: 0x0101, txnId: msg.txnId, attrs: attrs, withIntegrity: false, withFingerprint: true)
                sendToDirectClient(resp, port: clientPort)

            case 0x0003: // Allocate Request
                handleAllocate(msg, rawPkt: buf, clientPort: clientPort)

            case 0x0004: // Refresh Request
                handleRefresh(msg, rawPkt: buf, clientPort: clientPort)

            case 0x0008: // CreatePermission Request
                handleCreatePermission(msg, rawPkt: buf, clientPort: clientPort)

            case 0x0009: // ChannelBind Request
                handleChannelBind(msg, rawPkt: buf, clientPort: clientPort)

            case 0x0016: // Send Indication
                handleSendIndication(msg, clientPort: clientPort)

            default:
                break
            }
        }
    }

    private func sendAllocateSuccess(_ alloc: Allocation, txnId: [UInt8]) {
        guard let pubIP = alloc.publicIP, let pubPort = alloc.publicPort else { return }
        var attrs = [UInt8]()
        Self.appendAttr(&attrs, type: 0x0016, value: Self.xorAddrValue(ip: pubIP, port: pubPort))
        Self.appendAttr(&attrs, type: 0x0020, value: Self.xorAddrValue(ip: 0x7F000001, port: alloc.clientPort))
        Self.appendAttr(&attrs, type: 0x000D, value: [0x00, 0x00, 0x02, 0x58]) // LIFETIME = 600s
        let resp = buildStunMessage(type: 0x0103, txnId: txnId, attrs: attrs, withIntegrity: true, withFingerprint: true)
        sendToDirectClient(resp, port: alloc.clientPort)
    }

    private func handleAllocate(_ msg: ParsedStun, rawPkt: [UInt8], clientPort: UInt16) {
        if !verifyAuth(msg, rawPkt: rawPkt) {
            sendError(type: 0x0113, txnId: msg.txnId, clientPort: clientPort, code: 401, reason: "Unauthorized", includeChallenge: true)
            return
        }
        if let tr = msg.requestedTransport, tr != 17 {
            sendError(type: 0x0113, txnId: msg.txnId, clientPort: clientPort, code: 442, reason: "Unsupported Transport Protocol", includeChallenge: false)
            return
        }
        if let existing = allocations[clientPort], !existing.closed {
            existing.expiresAt = CACurrentMediaTime() + 600
            if existing.publicIP != nil {
                sendAllocateSuccess(existing, txnId: msg.txnId)
            } else {
                existing.pendingAllocTxnId = msg.txnId
            }
            return
        }
        guard let phys = Self.findPhysicalInterface(),
              let ext = Self.makeUDPSocket(bindIP: 0, bindPort: 0, ifIndex: phys.index) else {
            sendError(type: 0x0113, txnId: msg.txnId, clientPort: clientPort, code: 500, reason: "No Physical Interface", includeChallenge: false)
            return
        }
        physIfName = phys.name
        physIp = phys.ip

        let extFd = ext.fd
        let extSrc = DispatchSource.makeReadSource(fileDescriptor: extFd, queue: queue)
        let stunTxn = Self.randomBytes(12)
        let alloc = Allocation(
            clientPort: clientPort,
            extFd: extFd,
            localPort: ext.port,
            readSource: extSrc,
            stunTxnId: stunTxn,
            allocTxnId: msg.txnId,
            expiresAt: CACurrentMediaTime() + 600
        )
        extSrc.setEventHandler { [weak self, weak alloc] in
            guard let self = self, let a = alloc, !a.closed else { return }
            self.drainAllocationExternal(a)
        }
        extSrc.setCancelHandler { Darwin.close(extFd) }
        allocations[clientPort] = alloc
        extSrc.resume()

        // 并行向国内原始 IPv4 STUN 发包（零 Fake-IP DNS 污染！）
        let probePkt = buildStunMessage(type: 0x0001, txnId: stunTxn, attrs: [], withIntegrity: false, withFingerprint: false)
        for (ipStr, port) in Self.stunSeeds {
            if let ip = Self.parseIPv4(ipStr) {
                Self.sendUDPData(fd: extFd, data: probePkt, toIP: ip, port: port)
            }
        }

        let dt = DispatchSource.makeTimerSource(queue: queue)
        dt.schedule(deadline: .now() + .milliseconds(1500))
        dt.setEventHandler { [weak self, weak alloc] in
            guard let self = self, let a = alloc, !a.closed, a.discovering else { return }
            a.discovering = false
            self.sendError(type: 0x0113, txnId: a.pendingAllocTxnId, clientPort: a.clientPort, code: 500, reason: "STUN Timeout", includeChallenge: false)
            if self.allocations[a.clientPort] === a {
                self.allocations.removeValue(forKey: a.clientPort)
            }
            a.close()
        }
        alloc.discoveryTimer = dt
        dt.resume()
    }

    private func handleRefresh(_ msg: ParsedStun, rawPkt: [UInt8], clientPort: UInt16) {
        if !verifyAuth(msg, rawPkt: rawPkt) {
            sendError(type: 0x0114, txnId: msg.txnId, clientPort: clientPort, code: 401, reason: "Unauthorized", includeChallenge: true)
            return
        }
        let life = min(UInt32(600), msg.lifetime ?? 600)
        if let alloc = allocations[clientPort], !alloc.closed {
            if life == 0 {
                allocations.removeValue(forKey: clientPort)
                alloc.close()
            } else {
                alloc.expiresAt = CACurrentMediaTime() + Double(life)
            }
        }
        var attrs = [UInt8]()
        Self.appendAttr(&attrs, type: 0x000D, value: [
            UInt8((life >> 24) & 0xFF), UInt8((life >> 16) & 0xFF),
            UInt8((life >> 8) & 0xFF), UInt8(life & 0xFF),
        ])
        let resp = buildStunMessage(type: 0x0104, txnId: msg.txnId, attrs: attrs, withIntegrity: true, withFingerprint: true)
        sendToDirectClient(resp, port: clientPort)
    }

    private func handleCreatePermission(_ msg: ParsedStun, rawPkt: [UInt8], clientPort: UInt16) {
        if !verifyAuth(msg, rawPkt: rawPkt) {
            sendError(type: 0x0118, txnId: msg.txnId, clientPort: clientPort, code: 401, reason: "Unauthorized", includeChallenge: true)
            return
        }
        guard let alloc = allocations[clientPort], !alloc.closed else {
            sendError(type: 0x0118, txnId: msg.txnId, clientPort: clientPort, code: 437, reason: "Allocation Mismatch", includeChallenge: false)
            return
        }
        alloc.expiresAt = CACurrentMediaTime() + 600
        for p in msg.xorPeerAddrs {
            alloc.permissions.insert(p.ip)
        }
        let resp = buildStunMessage(type: 0x0108, txnId: msg.txnId, attrs: [], withIntegrity: true, withFingerprint: true)
        sendToDirectClient(resp, port: clientPort)
    }

    private func handleChannelBind(_ msg: ParsedStun, rawPkt: [UInt8], clientPort: UInt16) {
        if !verifyAuth(msg, rawPkt: rawPkt) {
            sendError(type: 0x0119, txnId: msg.txnId, clientPort: clientPort, code: 401, reason: "Unauthorized", includeChallenge: true)
            return
        }
        guard let alloc = allocations[clientPort], !alloc.closed,
              let ch = msg.channelNumber, (0x4000...0x7FFF).contains(ch),
              let peer = msg.xorPeerAddrs.first else {
            sendError(type: 0x0119, txnId: msg.txnId, clientPort: clientPort, code: 400, reason: "Bad Request", includeChallenge: false)
            return
        }
        alloc.expiresAt = CACurrentMediaTime() + 600
        alloc.permissions.insert(peer.ip)
        if let oldPeer = alloc.chanToPeer[ch], oldPeer != peer {
            alloc.peerToChan.removeValue(forKey: oldPeer)
        }
        if let oldCh = alloc.peerToChan[peer], oldCh != ch {
            alloc.chanToPeer.removeValue(forKey: oldCh)
        }
        alloc.chanToPeer[ch] = peer
        alloc.peerToChan[peer] = ch
        let resp = buildStunMessage(type: 0x0109, txnId: msg.txnId, attrs: [], withIntegrity: true, withFingerprint: true)
        sendToDirectClient(resp, port: clientPort)
    }

    private func handleSendIndication(_ msg: ParsedStun, clientPort: UInt16) {
        guard let alloc = allocations[clientPort], !alloc.closed,
              let peer = msg.xorPeerAddrs.first,
              let payload = msg.dataPayload,
              alloc.permissions.contains(peer.ip) else {
            return
        }
        Self.sendUDPData(fd: alloc.extFd, data: payload, toIP: peer.ip, port: peer.port)
        alloc.outboundPorts[peer.ip, default: []].insert(peer.port)

        if Self.isPublicIPv4(peer.ip),
           peer.ip != relayDestIP,
           !alloc.receivedFromPeers.contains(peer.ip),
           !alloc.pinholeScheduledPeers.contains(peer.ip) {
            alloc.pinholeScheduledPeers.insert(peer.ip)
            queue.asyncAfter(deadline: .now() + .milliseconds(100)) { [weak self, weak alloc] in
                guard let self = self, let a = alloc, !a.closed else { return }
                self.startNat3PinholeOpener(a, peerIP: peer.ip)
            }
        }
    }

    // 针对 NAT3 <-> 移动 NAT4 / CGNAT PBA 512 端口块，在 180ms 未收到直连回包后错峰打开本地 NAT3 洞口
    private func startNat3PinholeOpener(_ alloc: Allocation, peerIP: UInt32) {
        guard !alloc.closed, !alloc.receivedFromPeers.contains(peerIP) else { return }
        let observed = alloc.outboundPorts[peerIP] ?? []
        guard !observed.isEmpty else { return }
        let minP = Int(observed.min()!)
        let maxP = Int(observed.max()!)

        var seen = Set<UInt16>(observed)
        var probes: [UInt16] = []
        probes.reserveCapacity(640)

        // 1) 紧邻窗口：覆盖顺序递增型 NAT4
        let lo = max(1024, minP - 32)
        let hi = min(65534, maxP + 192)
        for p in lo...hi {
            let port = UInt16(p)
            if seen.insert(port).inserted {
                probes.append(port)
                if probes.count >= 640 { break }
            }
        }
        // 2) 512 端口 PBA 对齐块：覆盖中国移动 CGNAT 端口块分配
        if probes.count < 640 {
            for op in observed.sorted() {
                let blockStart = max(1024, Int(op & ~UInt16(511)))
                let blockEnd = min(65534, Int(op | UInt16(511)))
                for p in blockStart...blockEnd {
                    let port = UInt16(p)
                    if seen.insert(port).inserted {
                        probes.append(port)
                        if probes.count >= 640 { break }
                    }
                }
                if probes.count >= 640 { break }
            }
        }
        guard !probes.isEmpty else { return }

        var idx = 0
        let dummy: [UInt8] = [0x00, 0x00] // RFC 7983 demux 安全忽略，仅用于打通本机 NAT3 出站映射
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now(), repeating: .milliseconds(8))
        timer.setEventHandler { [weak alloc] in
            guard let a = alloc, !a.closed, !a.receivedFromPeers.contains(peerIP) else {
                timer.cancel()
                return
            }
            let end = min(probes.count, idx + 24)
            while idx < end {
                Self.sendUDPData(fd: a.extFd, data: dummy, toIP: peerIP, port: probes[idx])
                idx += 1
            }
            if idx >= probes.count {
                a.pinholeTimers.removeValue(forKey: peerIP)
                timer.cancel()
            }
        }
        alloc.pinholeTimers[peerIP] = timer
        timer.resume()
    }

    private func drainAllocationExternal(_ alloc: Allocation) {
        var buf = [UInt8](repeating: 0, count: 2048)
        while true {
            var srcAddr = sockaddr_in()
            var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = buf.withUnsafeMutableBytes { raw in
                withUnsafeMutablePointer(to: &srcAddr) { ptr in
                    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                        recvfrom(alloc.extFd, raw.baseAddress, raw.count, 0, sa, &addrLen)
                    }
                }
            }
            if n <= 0 { break }
            let srcIP = UInt32(bigEndian: srcAddr.sin_addr.s_addr)
            let srcPort = UInt16(bigEndian: srcAddr.sin_port)

            if alloc.discovering,
               let msg = Self.parseStun(buf, count: n),
               msg.type == 0x0101,
               msg.txnId == alloc.stunTxnId,
               let mapped = msg.xorMappedAddr ?? msg.mappedAddr {
                alloc.discovering = false
                alloc.discoveryTimer?.cancel()
                alloc.discoveryTimer = nil
                alloc.publicIP = mapped.ip
                alloc.publicPort = mapped.port
                onAllocMapped?(mapped.port, alloc.localPort)
                sendAllocateSuccess(alloc, txnId: alloc.pendingAllocTxnId)
                continue
            }

            if !alloc.permissions.contains(srcIP) {
                if Self.isPrivateLanIPv4(srcIP) {
                    alloc.permissions.insert(srcIP)
                } else {
                    continue
                }
            }
            if !alloc.receivedFromPeers.contains(srcIP) {
                alloc.receivedFromPeers.insert(srcIP)
                alloc.cancelPinhole(for: srcIP)
            }

            let peer = PeerKey(ip: srcIP, port: srcPort)
            if let ch = alloc.peerToChan[peer] {
                var cd = [UInt8]()
                cd.reserveCapacity(4 + n)
                cd.append(UInt8((ch >> 8) & 0xFF))
                cd.append(UInt8(ch & 0xFF))
                cd.append(UInt8((n >> 8) & 0xFF))
                cd.append(UInt8(n & 0xFF))
                cd.append(contentsOf: buf[0..<n])
                sendToDirectClient(cd, port: alloc.clientPort)
            } else {
                var attrs = [UInt8]()
                Self.appendAttr(&attrs, type: 0x0012, value: Self.xorAddrValue(ip: srcIP, port: srcPort))
                Self.appendAttr(&attrs, type: 0x0013, value: Array(buf[0..<n]))
                let ind = buildStunMessage(type: 0x0017, txnId: Self.randomBytes(12), attrs: attrs, withIntegrity: false, withFingerprint: false)
                sendToDirectClient(ind, port: alloc.clientPort)
            }
        }
    }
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
    private var presentHzTimer: DispatchSourceTimer?
    private var lastPresentCount: Int = -1
    private var lastPresentAt: TimeInterval = 0
    private var livePresentHz: Double = 0
    private var lastPushedPresentHz: Double = -1
    private var windowPausedForPresent = false
    private let isSelfTest = CommandLine.arguments.contains("--self-test")
    private let isNetSelfTest = CommandLine.arguments.contains("--self-test-net")
    private let updateTestDir = AppDelegate.argValue("--self-test-update-dir")
    private var isUpdateSelfTest: Bool { updateTestDir != nil }
    private var netBridge: PhysicalNetBridge?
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
    private var requestedTargetFps: Int = 120

    private let botBrainQueue = DispatchQueue(label: "com.defusal.botbrain", qos: .utility)
    private lazy var botBrainURL: URL = {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support", isDirectory: true)
        return appSupport
            .appendingPathComponent("com.defusal.tactical", isDirectory: true)
            .appendingPathComponent("bot-brain.json")
    }()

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
        if !isSelfTest && !isUpdateSelfTest && !isNetSelfTest {
            setupMainMenu()
            startEmbeddedLanServer()
        }
        if !isUpdateSelfTest {
            netBridge = PhysicalNetBridge()
            netBridge?.onAllocMapped = { [weak self] pubPort, localPort in
                DispatchQueue.main.async {
                    guard let wv = self?.webView else { return }
                    wv.evaluateJavaScript("if(window.__nativeHost?.netBridge?.allocPorts){window.__nativeHost.netBridge.allocPorts[\(pubPort)]=\(localPort);}", completionHandler: nil)
                }
            }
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

        let headlessTest = isSelfTest || isUpdateSelfTest || isNetSelfTest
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
        window.isOpaque = !isSelfTest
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
        webView.wantsLayer = true
        if !isSelfTest {
            webView.layer?.isOpaque = true
        }

        window.contentView?.addSubview(webView)
        setupMouseDisplayLink()
        installMouseDeltaMonitor()

        if isNetSelfTest {
            installBridgeScript()
            webView.loadHTMLString("<!doctype html><html><body>net-test</body></html>", baseURL: URL(string: "https://defusal.local/"))
            window.setFrame(NSRect(x: 24, y: 24, width: 480, height: 320), display: false)
            window.alphaValue = 0.0
            window.orderBack(nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 20.0) {
                fputs("NET_TEST_TIMEOUT\n", stderr)
                exit(1)
            }
        } else {
            loadActiveGame(recordInitial: true)
        }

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
        } else if !isNetSelfTest {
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

    private func readSavedBotBrainJSLiteral() -> String {
        guard let data = try? Data(contentsOf: botBrainURL),
              data.count > 0 && data.count <= 2_000_000,
              let text = String(data: data, encoding: .utf8),
              (try? JSONSerialization.jsonObject(with: data)) != nil else {
            return "null"
        }
        return jsStringLiteral(text)
    }

    private func makeBridgeJS() -> String {
        let safeVer = Self.isValidHex(activeVersion, len: 12) ? activeVersion : "dev"
        let pendingLit: String = {
            if let pv = pendingUpdateVersion, Self.isValidHex(pv, len: 12) {
                return "{ version: '\(pv)' }"
            }
            return "null"
        }()
        let netBridgeLit: String = {
            guard let nb = netBridge else { return "null" }
            let info = nb.refreshPhysicalInterfaceInfo()
            let phys = jsStringLiteral(info.name)
            let physIp = jsStringLiteral(info.ip)
            let user = jsStringLiteral(nb.username)
            let pass = jsStringLiteral(nb.password)
            return "{ directTurnPort: \(nb.directTurnPort), relayTurnPort: \(nb.relayTurnPort), user: \(user), pass: \(pass), physIf: \(phys), physIp: \(physIp), allocPorts: {} }"
        }()
        let mutePrefix = (isSelfTest || isNetSelfTest || isUpdateSelfTest) ? "window.__SELF_TEST_MUTE__ = true;\n" : ""
        return """
        \(mutePrefix)window.__nativeHost = {
          isNative: true,
          platform: 'macos-arm64',
          highRefreshUnlocked: \(highRefreshUnlocked ? "true" : "false"),
          displayMaxHz: \(cachedBridgeMaxHz),
          nativeBuild: 3,
          presentHz: \(String(format: "%.1f", livePresentHz)),
          localIps: \(cachedBridgeLocalIpsJS),
          netBridge: \(netBridgeLit),
          appVersion: '\(safeVer)',
          updateSource: '\(activeSource)',
          pendingUpdate: \(pendingLit),
          savedBotBrain: \(readSavedBotBrainJSLiteral()),
          syncBotBrain(jsonStr) {
            window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'syncBotBrain', data: String(jsonStr || '') });
          },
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

    // 使用与屏幕硬件 ProMotion VSync 同步的 CADisplayLink 锁定 120Hz 刷新率档位（防止低电量电池模式下被系统降频至 80/96Hz），
    // 并同步批量投递 1000Hz HID 鼠标增量（将跨进程 IPC 调用从 1000 次/秒降至 120 次/秒并消除帧间相位抖动）
    private func setupMouseDisplayLink() {
        if #available(macOS 14.0, *) {
            let dl = window.displayLink(target: self, selector: #selector(onMouseDisplayLink(_:)))
            dl.isPaused = true
            dl.add(to: .main, forMode: .common)
            displayLinkObj = dl
        }
        updateDisplayLinkRate()
    }

    private func updateDisplayLinkRate() {
        let wantHigh = (requestedTargetFps == 0 || requestedTargetFps >= 90)
        let active = !isSelfTest && !isUpdateSelfTest && !isNetSelfTest
            && !windowPausedForPresent
            && !(window?.isMiniaturized ?? false)
            && !NSApp.isHidden
            && (mouseCaptured || (NSApp.isActive && wantHigh))
        if #available(macOS 14.0, *), let dl = displayLinkObj as? CADisplayLink {
            let screenMax = Float(max(120, window?.screen?.maximumFramesPerSecond ?? 120))
            let pref = wantHigh ? screenMax : min(screenMax, Float(max(60, requestedTargetFps)))
            let minHz: Float = wantHigh ? screenMax : 60
            dl.preferredFrameRateRange = CAFrameRateRange(minimum: minHz, maximum: screenMax, preferred: pref)
            dl.isPaused = !active
            return
        }
        fallbackMouseTimer?.cancel()
        fallbackMouseTimer = nil
        if mouseCaptured && active {
            let t = DispatchSource.makeTimerSource(flags: .strict, queue: .main)
            t.schedule(deadline: .now(), repeating: .microseconds(8333), leeway: .nanoseconds(0))
            t.setEventHandler { [weak self] in self?.flushPendingMouseDelta() }
            t.resume()
            fallbackMouseTimer = t
        }
    }

    private func setMouseSyncActive(_ active: Bool) {
        updateDisplayLinkRate()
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
            NSEvent.isMouseCoalescingEnabled = false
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
            NSEvent.isMouseCoalescingEnabled = true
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
            let req = (dict["value"] as? NSNumber)?.intValue ?? 120
            requestedTargetFps = req
            updateDisplayLinkRate()
        case "applyUpdate":
            applyPendingUpdate()
        case "checkUpdate":
            checkForUpdates(manual: false)
        case "onlineHost":
            isOnlineHost = (dict["value"] as? Bool) ?? false
            syncNativeBgHostTimer()
        case "netTestDone":
            let ok = (dict["ok"] as? Bool) ?? false
            let json = (dict["result"] as? String) ?? "{}"
            if ok {
                print("NET_TEST_OK: \(json)")
                exit(0)
            } else {
                fputs("NET_TEST_ERROR: \(json)\n", stderr)
                exit(1)
            }
        case "syncBotBrain":
            if isSelfTest || isNetSelfTest || isUpdateSelfTest { break }
            if let raw = dict["data"] as? String, raw.utf8.count > 0, raw.utf8.count <= 2_000_000 {
                let dst = botBrainURL
                botBrainQueue.async {
                    guard let data = raw.data(using: .utf8),
                          (try? JSONSerialization.jsonObject(with: data)) != nil else { return }
                    let dir = dst.deletingLastPathComponent()
                    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                    try? data.write(to: dst, options: .atomic)
                }
            }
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
        startPresentHzMonitor()
        if isNetSelfTest {
            runNetSelfTestJS()
            return
        }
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

    private func runNetSelfTestJS() {
        let js = """
        (async () => {
          const post = (ok, obj) => window.webkit.messageHandlers.nativeHost.postMessage({ cmd: 'netTestDone', ok, result: JSON.stringify(obj) });
          try {
            const nb = window.__nativeHost?.netBridge;
            if (!nb || !nb.directTurnPort || !nb.relayTurnPort) {
              post(false, { error: 'missing netBridge', nb });
              return;
            }
            const readStats = async (pc) => {
              const st = await pc.getStats();
              let pair = null;
              st.forEach((r) => {
                if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded')) {
                  if (!pair || r.nominated) pair = r;
                }
              });
              const loc = pair ? st.get(pair.localCandidateId) : null;
              const rem = pair ? st.get(pair.remoteCandidateId) : null;
              return { loc: loc ? { type: loc.candidateType, addr: loc.address || loc.ip, port: loc.port, rel: loc.relatedAddress, url: loc.url } : null, rem: rem ? { type: rem.candidateType, addr: rem.address || rem.ip, port: rem.port } : null };
            };
            const measurePing = (dcA, dcB) => new Promise((resolve) => {
              const t = setTimeout(() => resolve({ gotPong: false, pingMs: -1 }), 4000);
              dcB.onmessage = (e) => { if (e.data === 'PING') dcB.send('PONG'); };
              let samples = [], idx = 0, t0 = 0;
              dcA.onmessage = (e) => {
                if (e.data !== 'PONG') return;
                samples.push(performance.now() - t0);
                idx++;
                if (idx >= 3) {
                  clearTimeout(t);
                  const minMs = Math.min(...samples);
                  resolve({ gotPong: true, pingMs: +minMs.toFixed(1) });
                } else {
                  t0 = performance.now();
                  dcA.send('PING');
                }
              };
              t0 = performance.now();
              dcA.send('PING');
            });

            // 1) Direct physical en0 LAN/direct test (both sides on directTurnPort with physIp:localPort rewrite)
            const pcDirectA = new RTCPeerConnection({
              iceServers: [{ urls: `turn:127.0.0.1:${nb.directTurnPort}?transport=udp`, username: nb.user, credential: nb.pass }],
              iceTransportPolicy: 'relay',
              bundlePolicy: 'max-bundle',
            });
            const pcDirectB = new RTCPeerConnection({
              iceServers: [{ urls: `turn:127.0.0.1:${nb.directTurnPort}?transport=udp`, username: nb.user, credential: nb.pass }],
              iceTransportPolicy: 'relay',
              bundlePolicy: 'max-bundle',
            });
            const dcDA = pcDirectA.createDataChannel('udp', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
            const dcDB = pcDirectB.createDataChannel('udp', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
            const injectLan = (srcCand, dstPc) => {
              dstPc.addIceCandidate(srcCand).catch(() => {});
              const m = /^candidate:(\\S+)\\s+1\\s+udp\\s+\\d+\\s+(\\d{1,3}(?:\\.\\d{1,3}){3})\\s+(\\d+)\\s+typ\\s+relay\\b/i.exec(srcCand.candidate || '');
              if (m && nb.physIp && m[2] !== nb.physIp && m[2] !== '8.148.74.240') {
                const pubPort = +m[3];
                const lanPort = nb.allocPorts?.[pubPort] || pubPort;
                const hostCand = `candidate:${m[1]}H 1 udp 2122260223 ${nb.physIp} ${lanPort} typ host generation 0`;
                dstPc.addIceCandidate({ candidate: hostCand, sdpMid: srcCand.sdpMid, sdpMLineIndex: srcCand.sdpMLineIndex }).catch(() => {});
              }
            };
            pcDirectA.onicecandidate = (e) => { if (e.candidate) injectLan(e.candidate, pcDirectB); };
            pcDirectB.onicecandidate = (e) => { if (e.candidate) injectLan(e.candidate, pcDirectA); };
            const directOpen = Promise.all([
              new Promise((res, rej) => { dcDA.onopen = res; setTimeout(() => rej(new Error('dcDA open timeout')), 8000); }),
              new Promise((res, rej) => { dcDB.onopen = res; setTimeout(() => rej(new Error('dcDB open timeout')), 8000); }),
            ]);
            const offerD = await pcDirectA.createOffer();
            await pcDirectA.setLocalDescription(offerD);
            await pcDirectB.setRemoteDescription(offerD);
            const answerD = await pcDirectB.createAnswer();
            await pcDirectB.setLocalDescription(answerD);
            await pcDirectA.setRemoteDescription(answerD);
            await directOpen;
            const directPing = await measurePing(dcDA, dcDB);
            const sDA = await readStats(pcDirectA);
            pcDirectA.close(); pcDirectB.close();

            // 2) Relay fallback path (directTurnPort <-> relayTurnPort via 8.148.74.240)
            const pc1 = new RTCPeerConnection({
              iceServers: [{ urls: `turn:127.0.0.1:${nb.directTurnPort}?transport=udp`, username: nb.user, credential: nb.pass }],
              iceTransportPolicy: 'relay',
              bundlePolicy: 'max-bundle',
            });
            const pc2 = new RTCPeerConnection({
              iceServers: [{ urls: `turn:127.0.0.1:${nb.relayTurnPort}?transport=udp`, username: 'dfturn', credential: 'CP8STJYSEz6wCvDc' }],
              iceTransportPolicy: 'relay',
              bundlePolicy: 'max-bundle',
            });
            const dc1 = pc1.createDataChannel('udp', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
            const dc2 = pc2.createDataChannel('udp', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
            const c1 = [], c2 = [];
            pc1.onicecandidate = (e) => { if (e.candidate) { c1.push(e.candidate.candidate); pc2.addIceCandidate(e.candidate).catch(() => {}); } };
            pc2.onicecandidate = (e) => { if (e.candidate) { c2.push(e.candidate.candidate); pc1.addIceCandidate(e.candidate).catch(() => {}); } };

            const dcOpen = Promise.all([
              new Promise((res, rej) => { dc1.onopen = res; setTimeout(() => rej(new Error('dc1 open timeout')), 12000); }),
              new Promise((res, rej) => { dc2.onopen = res; setTimeout(() => rej(new Error('dc2 open timeout')), 12000); }),
            ]);

            const offer = await pc1.createOffer();
            await pc1.setLocalDescription(offer);
            await pc2.setRemoteDescription(offer);
            const answer = await pc2.createAnswer();
            await pc2.setLocalDescription(answer);
            await pc1.setRemoteDescription(answer);

            await dcOpen;
            const relayPing = await measurePing(dc1, dc2);

            const s1 = await readStats(pc1);
            const s2 = await readStats(pc2);
            const directPubIp = s1.loc?.addr || '';
            const relayAddr = s2.loc?.addr || '';
            const ok = directPing.gotPong && directPing.pingMs < 20 && relayPing.gotPong && !!directPubIp && directPubIp !== '127.0.0.1' && !directPubIp.startsWith('198.18.') && directPubIp !== '8.148.74.240' && relayAddr === '8.148.74.240';
            pc1.close(); pc2.close();
            post(ok, { physIf: nb.physIf, physIp: nb.physIp, directTurnPort: nb.directTurnPort, relayTurnPort: nb.relayTurnPort, directPingMs: directPing.pingMs, directGotPong: directPing.gotPong, directPair: sDA, directPubIp, directPort: s1.loc?.port, relayAddr, relayPort: s2.loc?.port, pingMs: relayPing.pingMs, gotPong: relayPing.gotPong, s1, s2, c1Count: c1.length, c2Count: c2.length });
          } catch (err) {
            post(false, { error: String(err?.message || err) });
          }
        })();
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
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

    private func startPresentHzMonitor() {
        presentHzTimer?.cancel()
        presentHzTimer = nil
        lastPresentCount = -1
        lastPresentAt = 0
        lastPushedPresentHz = -1
        guard let wv = webView else { return }
        let t = DispatchSource.makeTimerSource(queue: .main)
        t.schedule(deadline: .now() + .seconds(1), repeating: .seconds(1))
        t.setEventHandler { [weak self, weak wv] in
            guard let self = self, let wv = wv else { return }
            if self.windowPausedForPresent || (self.window?.isMiniaturized ?? false) || NSApp.isHidden {
                self.lastPresentCount = -1
                self.lastPresentAt = 0
                return
            }
            guard let cur = wv.value(forKey: "_countOfUpdatesWithLayerChanges") as? Int else { return }
            let now = CACurrentMediaTime()
            if self.lastPresentCount >= 0 && self.lastPresentAt > 0 && cur >= self.lastPresentCount {
                let dt = now - self.lastPresentAt
                if dt >= 0.4 {
                    let hz = Double(cur - self.lastPresentCount) / dt
                    if hz >= 0 && hz <= 500 {
                        self.livePresentHz = hz
                        if self.lastPushedPresentHz < 0 || abs(hz - self.lastPushedPresentHz) >= 1.5 {
                            self.lastPushedPresentHz = hz
                            let jsVal = String(format: "%.1f", hz)
                            wv.evaluateJavaScript("if(window.__nativeHost){window.__nativeHost.presentHz=\(jsVal);}", completionHandler: nil)
                        }
                    }
                }
            }
            self.lastPresentCount = cur
            self.lastPresentAt = now
        }
        t.resume()
        presentHzTimer = t
    }

    // MARK: - Window & App Lifecycle Safety（切后台/失焦/退出必释放鼠标锁定；联机房主自动切入原生后台时钟）
    func windowDidChangeScreen(_ notification: Notification) {
        updateDisplayLinkRate()
    }
    func windowDidChangeOcclusionState(_ notification: Notification) {
        if isSelfTest { return }
        let isOccluded = !(window?.occlusionState.contains(.visible) ?? true)
        let paused = isOccluded || (window?.isMiniaturized ?? false) || NSApp.isHidden
        windowPausedForPresent = paused
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(\(paused ? "true" : "false"));", completionHandler: nil)
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func windowDidBecomeKey(_ notification: Notification) {
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func windowDidResignKey(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func windowWillMiniaturize(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        windowPausedForPresent = true
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(true);", completionHandler: nil)
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func windowDidDeminiaturize(_ notification: Notification) {
        windowPausedForPresent = false
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(false);", completionHandler: nil)
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func applicationDidHide(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        windowPausedForPresent = true
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(true);", completionHandler: nil)
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func applicationDidUnhide(_ notification: Notification) {
        windowPausedForPresent = false
        webView?.evaluateJavaScript("window.__onNativePauseRender&&window.__onNativePauseRender(false);", completionHandler: nil)
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func applicationDidBecomeActive(_ notification: Notification) {
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func applicationDidResignActive(_ notification: Notification) {
        if mouseCaptured { setMouseCaptured(false) }
        updateDisplayLinkRate()
        syncNativeBgHostTimer()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }
    func applicationWillTerminate(_ notification: Notification) {
        presentHzTimer?.cancel()
        presentHzTimer = nil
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
            NSEvent.isMouseCoalescingEnabled = true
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
        netBridge?.stop()
        netBridge = nil
    }
}

let app = NSApplication.shared
app.setActivationPolicy((CommandLine.arguments.contains("--self-test") || CommandLine.arguments.contains("--self-test-net") || CommandLine.arguments.contains("--self-test-update-dir")) ? .accessory : .regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
