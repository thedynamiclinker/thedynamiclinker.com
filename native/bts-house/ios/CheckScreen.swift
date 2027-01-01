import AppKit

// Check the simulator's actual screen as well as the game's DOM. Ignore the
// system bars and reject a blank web view even if the document loaded.
let image = NSBitmapImageRep(data: try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))!
var colors = Set<Int>()
var colored = 0
for y in 10..<90 {
    for x in 5..<95 {
        guard let pixel = image.colorAt(x: x * image.pixelsWide / 100, y: y * image.pixelsHigh / 100)?
                .usingColorSpace(.deviceRGB) else { continue }
        let red = Int(pixel.redComponent * 15)
        let green = Int(pixel.greenComponent * 15)
        let blue = Int(pixel.blueComponent * 15)
        if max(red,green,blue) - min(red,green,blue) >= 2 { colored += 1 }
        colors.insert(red * 256 + green * 16 + blue)
    }
}
print("Screen check:", colors.count, "colors,", colored, "colored samples")
precondition(colors.count > 30 && colored > 300, "The game did not paint its menu.")
