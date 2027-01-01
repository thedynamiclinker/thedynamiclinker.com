#if targetEnvironment(simulator)
import AVFoundation
import Foundation

enum LaunchTest {
    // No public media or network service is needed to check the packaged app.
    static func run() async {
        guard CommandLine.arguments.contains("--verify-runtime") else { return }
        let directory = URL.documentsDirectory
        let result = directory.appendingPathComponent("check.txt")
        func record(_ text: String) {
            try? text.write(to: result, atomically: true, encoding: .utf8)
        }
        do {
            for iteration in 1...2 {
                record("Checking yt-dlp launch \(iteration)")
                let response = YTDLFetch("ytdl-internal-selftest", directory.path, "video") { _, _ in true }
                guard response["title"] == "ready" else {
                    throw DownloadFailure(response["error"] ?? "Unexpected bridge response")
                }
            }
            record("Checking MP3 and file handling")
            let wav = directory.appendingPathComponent("silence.wav")
            let output = directory.appendingPathComponent("encoded.mp3")
            let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 2)!
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 44100)!
            buffer.frameLength = 44100
            for channel in 0..<2 {
                buffer.floatChannelData![channel].update(repeating: 0, count: 44100)
            }
            do {
                let file = try AVAudioFile(forWriting: wav, settings: format.settings)
                try file.write(from: buffer)
            }
            try await MP3.encode(from: wav, to: output) { _ in true }
            let tracks = try await AVURLAsset(url: output).loadTracks(withMediaType: .audio)
            guard tracks.count == 1 else { throw DownloadFailure("Unreadable MP3") }
            let first = try Media.publish(output, name: "test.mp3", to: directory)
            try FileManager.default.copyItem(at: first, to: output)
            let second = try Media.publish(output, name: "test.mp3", to: directory)
            guard second.lastPathComponent == "test (2).mp3" else {
                throw DownloadFailure("Unexpected duplicate name")
            }
            record("ready")
        } catch { record("Test failed. " + error.localizedDescription) }
    }
}
#endif
