import AVFoundation
import Foundation

@main
struct CheckMP3 {
    static func main() async throws {
        let dir = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: dir) }
        let input = dir.deletingLastPathComponent().appendingPathComponent("silent.m4a")
        let output = dir.appendingPathComponent("encoded.mp3")
        var callbacks = 0
        do {
            try await MP3.encode(from: input, to: output) { _ in
                callbacks += 1
                return callbacks < 2
            }
            fatalError("Cancelled conversion reported success")
        } catch is CancellationError {
            precondition(!FileManager.default.fileExists(atPath: output.path))
        }
        var last = 0.0
        try await MP3.encode(from: input, to: output) { progress in
            precondition(progress >= last && progress <= 1)
            last = progress
            return true
        }
        let file = try AVAudioFile(forReading: output)
        precondition(last == 1 && file.fileFormat.streamDescription.pointee.mFormatID == kAudioFormatMPEGLayer3)
        let pcm = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 60000)!
        try file.read(into: pcm)
        precondition(abs(Double(pcm.frameLength) / file.processingFormat.sampleRate - 1) < 0.2)
        print("MP3 conversion, decode and cancellation verified.")
    }
}
