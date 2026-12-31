import AppKit

// Draw the store SVG at each native size. iOS supplies the corner mask.
let store = URL(fileURLWithPath: "../../site/wobot/icon.svg")
let logo = NSImage(contentsOf: store)!
let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
for (name, size) in ["60@2x": 120, "60@3x": 180, "76": 76, "76@2x": 152, "83@2x": 167] {
    let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
        bitsPerSample: 8, samplesPerPixel: 3, hasAlpha: false, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let bounds = NSRect(x: 0, y: 0, width: CGFloat(size), height: CGFloat(size))
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: image)
    NSColor(srgbRed: 32/255, green: 40/255, blue: 42/255, alpha: 1).setFill()
    NSBezierPath(rect: bounds).fill()
    logo.draw(in: bounds, from: .zero, operation: .sourceOver, fraction: 1)
    NSGraphicsContext.restoreGraphicsState()
    try image.representation(using: .png, properties: [:])!.write(
        to: output.appendingPathComponent("Icon\(name).png"))
}
