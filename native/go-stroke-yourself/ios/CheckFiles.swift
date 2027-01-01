import Foundation

@main struct CheckFiles {
    static func main() throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        precondition(LocalFiles.name(LocalFiles.home) == "index.html")
        let entry = try String(contentsOf: LocalFiles.file(LocalFiles.home, in: root)!, encoding: .utf8)
        precondition(entry.contains("frame-src 'none'"))
        let parents = GuideVideo(["id": "OxmiSRD0ZqU", "start": 1047])!
        precondition(parents.embed.absoluteString.contains("/embed/OxmiSRD0ZqU?start=1047&end=1270&"))
        precondition(parents.watch.absoluteString == "https://www.youtube.com/watch?v=OxmiSRD0ZqU&t=1047s")
        for seconds in [0, 894, 86400] {
            let video = GuideVideo(["id": "OxmiSRD0ZqU", "start": seconds])!
            precondition(!video.embed.absoluteString.contains("&end="))
        }
        for value in [-1, 86401, 10.5, true, "0"] as [Any] {
            precondition(GuideVideo(["id": "OxmiSRD0ZqU", "start": value]) == nil)
        }
        for id in ["short", "OxmiSRD0ZqU/", "OxmiSRD0ZqU\n", "?v=01234567"] {
            precondition(GuideVideo(["id": id, "start": 0]) == nil)
        }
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
