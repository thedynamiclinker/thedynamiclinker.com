import Foundation

@main struct CheckFiles {
    static func main() throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        precondition(GuideFiles.name(GuideFiles.home) == "index.html")
        for name in ["index.html", "app.css", "app.js", "icon-512.png"] {
            let url = URL(string: "btsideas://guide/" + name)!
            let bytes = try Data(contentsOf: GuideFiles.file(url, in: root)!)
            precondition(!bytes.isEmpty)
        }
        for raw in ["btsideas://other/index.html", "btsideas://guide/%2e%2e/app.js",
                    "btsideas://guide/../BTSIdeasUpdates.txt", "file:///app.js",
                    "btsideas://guide:567/index.html", "btsideas://guide/%2Fapp.js"] {
            precondition(GuideFiles.name(URL(string: raw)!) == nil)
        }
        precondition(GuideFiles.external(URL(string: "https://ld0.org/yhwh/ios/#bts-ideas")!))
        for raw in ["http://ld0.org", "javascript:void(0)", "https://wrong@ld0.org", "itms-services://install"] {
            precondition(!GuideFiles.external(URL(string: raw)!))
        }
        print("Verified guide, styles, scripts and source-link handling.")
    }
}
