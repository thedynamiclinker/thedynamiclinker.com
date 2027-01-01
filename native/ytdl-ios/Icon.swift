// Rasterize the existing Android vector mark for the iPhone and iPad icon sizes.
import AppKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let sizes = ["60@2x":120, "60@3x":180, "76":76, "76@2x":152, "83@2x":167]
for (name, size) in sizes {
    guard let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
        bytesPerRow: 4 * size, space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { fatalError("No icon context") }
    let unit = CGFloat(size) / 108
    ctx.translateBy(x: 0, y: CGFloat(size))
    ctx.scaleBy(x: unit, y: -unit)
    ctx.setFillColor(CGColor(red: 168/255, green: 233/255, blue: 198/255, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: 108, height: 108))
    ctx.setFillColor(CGColor(red: 16/255, green: 29/255, blue: 32/255, alpha: 1))
    for dy in [0, 18] {
        ctx.move(to: CGPoint(x: 34, y: 35+dy))
        for (x,y) in [(54,56),(74,35),(68,29),(54,44),(40,29)] {
            ctx.addLine(to: CGPoint(x: x, y: y+dy))
        }
        ctx.closePath()
        ctx.fillPath()
    }
    ctx.setFillColor(CGColor(red: 39/255, green: 105/255, blue: 87/255, alpha: 1))
    ctx.fill(CGRect(x: 36, y: 77, width: 36, height: 5))
    guard let pixels = ctx.makeImage() else { fatalError("No icon pixels") }
    try NSBitmapImageRep(cgImage: pixels).representation(using: .png, properties: [:])!.write(
        to: folder.appendingPathComponent("Icon" + name + ".png"))
}
