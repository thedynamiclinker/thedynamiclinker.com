import Foundation

@main struct CheckFiles {
    static func main() throws {
        let base = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let site = base.appendingPathComponent("web", isDirectory: true)
        let privateBase = URL(fileURLWithPath: "/private/var/containers/Bundle/Application/Test/BTSHouse.app")
        precondition(HouseFiles.file(HouseFiles.home, in: privateBase)?.path ==
            "/private/var/containers/Bundle/Application/Test/BTSHouse.app/web/bts-house/index.html")
        for path in ["btshouse://game/yhwh/ios/ancestral/bts-score/6.mp3",
                     "btshouse://game/yhwh/ios/ancestral/bts-score/1.js",
                     "bad://game/bts-house/index.html", "btshouse://outside/bts-house/index.html",
                     "btshouse://game/bts-house/../BTSHouseUpdates.txt", "btshouse://game/%2e%2e/Info.plist",
                     "btshouse://game/abc-house/%2fstart.js", "btshouse://game:81/bts-house/index.html"] {
            precondition(HouseFiles.relativePath(URL(string: path)!) == nil)
        }
        let manager = FileManager.default
        var count = 0
        for case let path as String in manager.enumerator(atPath: site.path)! {
            guard path.contains("."), !path.hasSuffix(".txt") else { continue }
            let address = URL(string: "btshouse://game/" + path)!
            guard let file = HouseFiles.file(address, in: base),
                  manager.isReadableFile(atPath: file.path) else { fatalError("Unreachable game file: " + path) }
            count += 1
        }
        for n in 0..<6 {
            let url = URL(string: "btshouse://game/yhwh/ios/ancestral/bts-score/\(n).mp3")!
            let file = HouseFiles.file(url, in: base)!
            precondition(!manager.fileExists(atPath:file.path), "Recordings must load on demand.")
        }
        precondition(count > 40)
        print("Verified all \(count) packaged web resources and iPhone bundle paths.")
    }
}
