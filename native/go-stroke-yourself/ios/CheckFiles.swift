import Foundation

@main struct CheckFiles {
    static func main() throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        precondition(LocalFiles.name(LocalFiles.home) == "index.html")
        for name in ["index.html", "style.css", "app.js", "data.js", "icon-1024.png", "carlin.jpg"] {
            let url = URL(string: "gostrokeyourself://app/" + name)!
            let bytes = try Data(contentsOf: LocalFiles.file(url, in: root)!)
            precondition(!bytes.isEmpty)
        }
        for raw in ["gostrokeyourself://other/index.html", "gostrokeyourself://app/%2e%2e/app.js",
                    "gostrokeyourself://app/../GoStrokeYourselfUpdates.txt", "file:///app.js",
                    "gostrokeyourself://app:567/index.html", "gostrokeyourself://app/%2Fapp.js",
                    "gostrokeyourself://app/GoStrokeYourselfUpdates.txt"] {
            precondition(LocalFiles.name(URL(string: raw)!) == nil)
        }
        for raw in ["https://ld0.org/yhwh/ios/#go-stroke-yourself", "tel:+19105550100",
                    "mailto:a@example.org?subject=Contact&body=Hello%0D%0A", "sms:?body=Hi", "sms:&body=Hi"] {
            precondition(LocalFiles.external(URL(string: raw)!))
        }
        for scheme in ["tel", "sms"] {
            let recipient = scheme + ":988"
            let tagged = recipient + "?oai_link_source=model_response_hotline"
            let target = LocalFiles.handoff(URL(string: tagged)!)
            precondition(target.absoluteString == recipient && LocalFiles.external(target))
            let extra = URL(string: tagged + "&extra=1")!
            precondition(LocalFiles.handoff(extra) == extra)
        }
        for raw in ["http://ld0.org", "javascript:void(0)", "https://wrong@ld0.org", "itms-services://install",
                    "mailto:a@example.org?bcc=b@example.org", "tel:555%23", "sms://fake"] {
            precondition(!LocalFiles.external(URL(string: raw)!))
        }
        print("Verified offline content, source links and draft handoffs.")
    }
}
