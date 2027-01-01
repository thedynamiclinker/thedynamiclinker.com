import Foundation

@main
struct OptionsTests {
    static func main() {
        let address = "https://youtu.be/abc?t=1&list=PL"
        let link = URL(string: address)!
        precondition(Options.firstLink("Watch ▶ (\(address)).") == link)
        precondition(Options.firstLink("https://a:b@example.com\n\(address)") == link)
        for invalid in ["http://example.com", "file:///tmp/test", "https://user:x@www.example.com", "https:///abc"] {
            precondition(Options.firstLink(invalid) == nil)
        }
        let shared = URL(string: "ytdl://download?url=https%3A%2F%2Fyoutu.be%2Fabc%3Ft%3D1%26list%3DPL")!
        precondition(Options.sharedLink(shared) == link)
        precondition(Options.sharedLink(URL(string: "ytdl://download?url=file:///tmp/test")!) == nil)
        precondition(Options.sharedLink(URL(string: "ytdl://other?url=https://example.com")!) == nil)
        let video = Options(url: link, mode: .video, prefix: " Road_Trip ")
        precondition(video.fileName("Tom & Jerry (Live!) + [Mix] #2?", ext: "mp4") == "road-trip-tom-and-jerry-live-mix-2.mp4")
        precondition(video.fileName("It’s “夏天”", ext: "mkv") == "road-trip-its-夏天.mkv")
        let audio = Options(url: link, mode: .mp3, title: " My Title.mp3 ", clean: false)
        precondition(audio.fileName("Other Title", ext: "MP3") == "My Title.mp3")
        let best = Options(url: link, mode: .best, title: "../--exec=oops", clean: false)
        precondition(!best.fileName("", ext: "mp4").contains("/"))
        let original = Options(url: link, mode: .video, clean: false)
        precondition(original.fileName("...", ext: "mp4") == "download.mp4")
        precondition(original.fileName(String(repeating: "玉", count: 80), ext: "mp4").utf8.count == 184)
        precondition(original.fileName("bad\u{202E}name", ext: "../../path") == "bad-name")
        precondition(original.fileName("📹 My Clip", ext: "mov") == "📹 My Clip.mov")
        print("YTDL iOS link, handoff, and file name checks passed")
    }
}
