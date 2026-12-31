import AppKit
for (name,size) in ["60@2x":120, "60@3x":180, "76":76, "76@2x":152, "83@2x":167] {
    let image = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:size, pixelsHigh:size, bitsPerSample:8, samplesPerPixel:3, hasAlpha:false, isPlanar:false, colorSpaceName:.deviceRGB, bytesPerRow:0, bitsPerPixel:0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:image)
    let scale = CGFloat(size)/108
    func block(_ x:CGFloat, _ y:CGFloat, _ w:CGFloat, _ h:CGFloat, _ rgb:Int, _ radius:CGFloat = 0) {
        NSColor(srgbRed:CGFloat(rgb >> 16)/255, green:CGFloat((rgb >> 8)&255)/255, blue:CGFloat(rgb & 255)/255, alpha:1).setFill()
        NSBezierPath(roundedRect:NSRect(x:x*scale,y:(108-y-h)*scale,width:w*scale,height:h*scale),xRadius:radius*scale,yRadius:radius*scale).fill()
    }
    block(0,0,108,108,0x1A2929)
    block(17,31,74,54,0xAAD58A,10)
    block(52,17,4,16,0xAAD58A)
    block(48,12,12,10,0xFF9D70,3)
    block(24,39,60,33,0x263535,6)
    for x:CGFloat in [36,64] { block(x,49,8,13,0xFFE6B4,2) }
    block(44,76,20,4,0xFF9D70)
    NSGraphicsContext.restoreGraphicsState()
    try image.representation(using:.png, properties:[:])!.write(to:URL(fileURLWithPath:CommandLine.arguments[1]+"/Icon"+name+".png"))
}
