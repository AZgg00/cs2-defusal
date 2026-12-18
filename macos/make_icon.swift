import Cocoa
import CoreGraphics

// 生成 1024x1024 macOS 原生圆角矩形 CS2 风格战术应用图标
let size = 1024
let colorSpace = CGColorSpaceCreateDeviceRGB()
guard let ctx = CGContext(
    data: nil,
    width: size,
    height: size,
    bitsPerComponent: 8,
    bytesPerRow: size * 4,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else {
    fputs("Failed to create CGContext\n", stderr)
    exit(1)
}

let S = CGFloat(size)
ctx.setAllowsAntialiasing(true)
ctx.setShouldAntialias(true)

// 1) macOS 标准圆角矩形底座（留出苹果规范外边距）
let pad: CGFloat = 88
let box = CGRect(x: pad, y: pad, width: S - pad * 2, height: S - pad * 2)
let radius: CGFloat = 192
let bgPath = CGPath(roundedRect: box, cornerWidth: radius, cornerHeight: radius, transform: nil)

ctx.saveGState()
ctx.addPath(bgPath)
ctx.clip()

// 深曜石暗红炭黑渐变底
let bgColors = [
    CGColor(red: 0.14, green: 0.11, blue: 0.12, alpha: 1.0),
    CGColor(red: 0.06, green: 0.07, blue: 0.09, alpha: 1.0),
] as CFArray
let bgGrad = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: [0.0, 1.0])!
ctx.drawLinearGradient(bgGrad, start: CGPoint(x: S * 0.25, y: S - pad), end: CGPoint(x: S * 0.75, y: pad), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])

// CS2 标志性斜切橙金-猩红战术色带
ctx.saveGState()
let stripe = CGMutablePath()
stripe.move(to: CGPoint(x: pad - 40, y: pad + 120))
stripe.addLine(to: CGPoint(x: S - pad + 40, y: S - pad - 180))
stripe.addLine(to: CGPoint(x: S - pad + 40, y: S - pad - 360))
stripe.addLine(to: CGPoint(x: pad - 40, y: pad - 60))
stripe.closeSubpath()
ctx.addPath(stripe)
ctx.clip()
let stColors = [
    CGColor(red: 0.92, green: 0.22, blue: 0.20, alpha: 0.88),
    CGColor(red: 0.96, green: 0.68, blue: 0.18, alpha: 0.92),
] as CFArray
let stGrad = CGGradient(colorsSpace: colorSpace, colors: stColors, locations: [0.0, 1.0])!
ctx.drawLinearGradient(stGrad, start: CGPoint(x: pad, y: pad), end: CGPoint(x: S - pad, y: S - pad), options: [])
ctx.restoreGState()

// 中央五边形 CS2 击杀勋章盾牌
let cx = S * 0.5, cy = S * 0.52
let shield = CGMutablePath()
shield.move(to: CGPoint(x: cx, y: cy + 255))
shield.addLine(to: CGPoint(x: cx + 215, y: cy + 145))
shield.addLine(to: CGPoint(x: cx + 185, y: cy - 210))
shield.addLine(to: CGPoint(x: cx - 185, y: cy - 210))
shield.addLine(to: CGPoint(x: cx - 215, y: cy + 145))
shield.closeSubpath()

ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -14), blur: 36, color: CGColor(red: 0, green: 0, blue: 0, alpha: 0.78))
ctx.addPath(shield)
ctx.setFillColor(CGColor(red: 0.09, green: 0.10, blue: 0.13, alpha: 0.96))
ctx.fillPath()
ctx.restoreGState()

ctx.addPath(shield)
ctx.setLineWidth(18)
ctx.setStrokeColor(CGColor(red: 0.96, green: 0.74, blue: 0.28, alpha: 1.0))
ctx.strokePath()

// 战术十字准星环 + 中心红点（与底部 DEFUSAL 字标留出充足间距）
let ringR: CGFloat = 98
let cyCross = cy + 44
ctx.setStrokeColor(CGColor(red: 0.96, green: 0.76, blue: 0.32, alpha: 0.96))
ctx.setLineWidth(16)
ctx.strokeEllipse(in: CGRect(x: cx - ringR, y: cyCross - ringR, width: ringR * 2, height: ringR * 2))

// 四向战术准星刻度线
ctx.setLineWidth(18)
ctx.setLineCap(.round)
for (dx, dy) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)] {
    let outer: CGFloat = dy < 0 ? 128 : 138
    ctx.move(to: CGPoint(x: cx + CGFloat(dx) * 54, y: cyCross + CGFloat(dy) * 54))
    ctx.addLine(to: CGPoint(x: cx + CGFloat(dx) * outer, y: cyCross + CGFloat(dy) * outer))
}
ctx.strokePath()

// 准星中心猩红爆头点
ctx.setFillColor(CGColor(red: 1.0, green: 0.24, blue: 0.20, alpha: 1.0))
ctx.fillEllipse(in: CGRect(x: cx - 20, y: cyCross - 20, width: 40, height: 40))

// 底部金色字标 "CS2" / "DEFUSAL"
let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: false)
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = nsCtx
let pStyle = NSMutableParagraphStyle()
pStyle.alignment = .center
let attrs: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 64, weight: .black),
    .foregroundColor: NSColor(calibratedRed: 0.98, green: 0.84, blue: 0.46, alpha: 1.0),
    .paragraphStyle: pStyle,
    .kern: 8.0
]
NSString(string: "DEFUSAL").draw(in: NSRect(x: cx - 200, y: cy - 188, width: 400, height: 76), withAttributes: attrs)
NSGraphicsContext.restoreGraphicsState()

ctx.restoreGState()

// 外框高光金属描边
ctx.addPath(bgPath)
ctx.setLineWidth(12)
ctx.setStrokeColor(CGColor(red: 0.95, green: 0.72, blue: 0.28, alpha: 0.65))
ctx.strokePath()

guard let cgImg = ctx.makeImage() else { exit(1) }
let outPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon_1024.png"
let rep = NSBitmapImageRep(cgImage: cgImg)
guard let png = rep.representation(using: .png, properties: [:]) else { exit(1) }
try png.write(to: URL(fileURLWithPath: outPath))
