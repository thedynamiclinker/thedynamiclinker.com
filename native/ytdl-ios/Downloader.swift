import SwiftUI
import AVFoundation
import UIKit

struct DownloadFailure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

@MainActor
final class Downloader: ObservableObject {
    @Published private(set) var busy = false
    @Published private(set) var status = ""
    @Published private(set) var progress: Double?
    @Published private(set) var latest: URL?
    private var task: Task<Void, Never>?
    private var active: UUID?
    private var background = UIBackgroundTaskIdentifier.invalid
    private let key = "lastCompletedFile"
    private static let temporary = FileManager.default.temporaryDirectory
        .appendingPathComponent("YTDL-staging", isDirectory: true)

    init() {
        // Only remove unfinished transfers from an interrupted session.
        try? FileManager.default.removeItem(at: Self.temporary)
        if let name = UserDefaults.standard.string(forKey: key),
           name == (name as NSString).lastPathComponent, !name.hasPrefix(".") {
            let url = URL.documentsDirectory.appendingPathComponent(name)
            if FileManager.default.fileExists(atPath: url.path) { latest = url }
        }
    }

    func start(_ options: Options) {
        guard !busy else { return }
        let id = UUID()
        active = id
        progress = nil
        status = "Finding media…"
        busy = true
        let idle = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true
        background = UIApplication.shared.beginBackgroundTask(withName: "Finish YTDL download") {
            [weak self] in
            Task { @MainActor in
                guard let self, self.active == id else { return }
                self.cancel()
                self.endBackground()
            }
        }
        let directory = Self.temporary.appendingPathComponent(id.uuidString, isDirectory: true)
        task = Task {
            defer {
                active = nil
                UIApplication.shared.isIdleTimerDisabled = idle
                endBackground()
                progress = nil
                busy = false
                task = nil
            }
            do {
                let file = try await Media.save(options, in: directory) { [weak self] fraction, message in
                    Task { @MainActor in
                        guard let self, self.active == id, self.task?.isCancelled == false else { return }
                        self.status = message
                        self.progress = fraction.isFinite && fraction >= 0 ? min(fraction, 1) : nil
                    }
                }
                latest = file
                UserDefaults.standard.set(file.lastPathComponent, forKey: key)
                status = "Saved to Files → YTDL"
            } catch {
                status = Task.isCancelled || error is CancellationError
                    ? "Download canceled" : error.localizedDescription
            }
        }
    }

    func cancel() {
        guard busy else { return }
        status = "Canceling…"
        task?.cancel()
    }

    private func endBackground() {
        if background != .invalid {
            UIApplication.shared.endBackgroundTask(background)
            background = .invalid
        }
    }
}

// Run the synchronous Python bridge off the UI thread. No network or
// conversion step runs inside the extension or on the signing server.
enum Media {
    static func save(_ options: Options, in directory: URL,
                     update: @escaping @Sendable (Double, String) -> Void) async throws -> URL {
        let files = FileManager.default
        try files.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? files.removeItem(at: directory) }
        try Task.checkCancellation()
        let result = YTDLFetch(options.url.absoluteString, directory.path, options.mode.rawValue) { value, message in
            guard !Task.isCancelled else { return false }
            update(value, message)
            return true
        }
        try Task.checkCancellation()
        if let error = result["error"] { throw DownloadFailure(error) }
        func validated(_ path: String?) throws -> URL {
            guard let path else { throw DownloadFailure("No playable file was returned.") }
            let url = URL(fileURLWithPath: path).resolvingSymlinksInPath()
            let attrs = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
            guard url.deletingLastPathComponent().path == directory.resolvingSymlinksInPath().path,
                  attrs.isRegularFile == true, (attrs.fileSize ?? 0) > 0 else {
                throw DownloadFailure("The download was incomplete.")
            }
            return url
        }
        var file = try validated(result["file"])
        if options.mode == .mp3 {
            let output = directory.appendingPathComponent("converted.mp3")
            update(0, "Converting to MP3…")
            try await MP3.encode(from: file, to: output) { fraction in
                guard !Task.isCancelled else { return false }
                update(fraction, "Converting to MP3…")
                return true
            }
            file = try validated(output.path)
        } else if let second = result["audio"] {
            update(-1, "Combining video and audio…")
            let output = directory.appendingPathComponent("combined.mp4")
            try await combine(video: file, audio: validated(second), to: output)
            file = try validated(output.path)
        }
        try Task.checkCancellation()
        guard ["mp4","m4v","mov","webm","mkv","mp3","m4a","aac","wav","opus","ogg","flac","ts"]
            .contains(file.pathExtension.lowercased()) else {
            throw DownloadFailure("This media format can’t be saved on this device.")
        }
        let name = options.fileName(result["title"] ?? "download", ext: file.pathExtension)
        return try publish(file, name: name, to: URL.documentsDirectory)
    }

    static func publish(_ source: URL, name: String, to folder: URL) throws -> URL {
        let base = folder.appendingPathComponent(name)
        for index in 1...10000 {
            try Task.checkCancellation()
            let target = index == 1 ? base : folder.appendingPathComponent(
                base.deletingPathExtension().lastPathComponent + " (\(index))." + base.pathExtension)
            // FileManager never overwrites an existing destination, including
            // a file added by Files between the name choice and the move.
            do {
                try FileManager.default.moveItem(at: source, to: target)
                return target
            } catch CocoaError.fileWriteFileExists { continue }
        }
        throw DownloadFailure("Choose a different file name and try again.")
    }

    static func combine(video: URL, audio: URL, to output: URL) async throws {
        let composition = AVMutableComposition()
        for (url, type) in [(video, AVMediaType.video), (audio, AVMediaType.audio)] {
            try Task.checkCancellation()
            let asset = AVURLAsset(url: url)
            guard let source = try await asset.loadTracks(withMediaType: type).first,
                  let destination = composition.addMutableTrack(withMediaType: type,
                      preferredTrackID: kCMPersistentTrackID_Invalid) else {
                throw DownloadFailure("This stream couldn’t be combined. Try Video instead.")
            }
            let range = try await source.load(.timeRange)
            try destination.insertTimeRange(range, of: source, at: .zero)
            if type == .video { destination.preferredTransform = try await source.load(.preferredTransform) }
        }
        guard let session = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetPassthrough),
              session.supportedFileTypes.contains(.mp4) else {
            throw DownloadFailure("These streams don’t support MP4. Try Video instead.")
        }
        session.shouldOptimizeForNetworkUse = true
        if #available(iOS 18, *) {
            try await session.export(to: output, as: .mp4)
        } else {
            session.outputFileType = .mp4
            session.outputURL = output
            await withTaskCancellationHandler {
                await session.export()
            } onCancel: { session.cancelExport() }
            guard session.status == .completed else {
                throw session.error ?? DownloadFailure("Couldn’t combine the audio and video.")
            }
        }
    }
}
