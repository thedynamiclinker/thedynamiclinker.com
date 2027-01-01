import CryptoKit
import Foundation

/// Reads the two private COO publishers. The phone's inventory and receipts
/// stay local. The only remote requests are for existing catalog resources.
final class FamilyCatalog: Sendable {
    fileprivate struct App: Sendable {
        let slug: String
        let id: String
        let name: String
        var journal: Bool { slug == "yhwh-journal" }

        init(_ slug: String, _ id: String, _ name: String) {
            self.slug = slug
            self.id = id
            self.name = name
        }
    }

    // Keep in sync with tools/ios-family-manifest.py. Never take bundle IDs,
    // download origins, user-visible titles or additional apps from a feed.
    private static let apps = [
        App("yhwh-mobile", "org.rootenterprise.yhwhmobile", "YHWH Mobile"),
        App("yhwh-health", "org.ld0.yhwh-health", "YHWH Health · Original"),
        App("yhwh-helth", "org.ld0.yhwh.helth", "YHWH Helth"),
        App("yhwh-journal", "dev.rskottap.yhwhhealth", "YHWH Health"),
        App("yhwh-weather", "org.ld0.yhwh-weather", "YHWH Weather"),
        App("yhwh-cloud", "com.thedynamiclinker.yhwh.cloud", "YHWH Cloud"),
        App("we-board", "org.weboard.ime", "We Board"),
        App("nostalgia", "org.rootenterprise.nostalgia", "Nostalgia"),
        App("optimal", "com.thedynamiclinker.optimal", "Optimal"),
        App("ytdl", "org.rootenterprise.ytdl", "YTDL"),
        App("tabulate", "org.ld0.tabulate", "Tabulate"),
        App("touchris-2", "org.ld0.lanternduel", "TouchRis 2"),
        App("ancestral", "org.rootenterprise.ancestral", "Ancestral"),
        App("bts-house", "org.rootenterprise.btshouse", "BTS House"),
        App("bts-ideas", "org.rootenterprise.btsideas", "BTS Ideas"),
        App("dos-loom", "org.ld0.dos", "DOS/Loom"),
        App("wobot", "org.ld0.wobot", "Wobot")
    ]
    static let bundleIDs = apps.map { $0.id }

    struct Update: Sendable {
        fileprivate let app: App
        fileprivate let build: String
        fileprivate let expires: Date
        let code: String
        let sha256: String

        var slug: String { app.slug }
        var name: String { app.name }
        var bundleID: String { app.id }
        // No URL, token, device identity or other credential in a receipt.
        var receipt: String { "\(build):\(code):\(sha256)" }
    }

    struct Plan: Sendable {
        var updates = [Update]()
        var failures = [String]()
        var current = 0
    }

    private enum Problem: Error {
        case invalid, unavailable, expired, rollback, missingDigest, integrity
    }

    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest,
                        completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    typealias Fetch = @Sendable (URL) async throws -> URL
    private let family: URL?
    private let journal: URL?
    private let fetch: Fetch
    private let session: URLSession

    init(family: String?, journal: String?, fetch: Fetch? = nil) {
        func base(_ origin: String, _ token: String?) -> URL? {
            guard let token, Self.hex(token, length: 32) else { return nil }
            return URL(string: origin + token + "/")
        }
        self.family = base("https://ld0.org/yhwh/ios/family/", family)
        self.journal = base("https://yhwh-health-ios.rskottap.workers.dev/", journal)
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 25
        config.timeoutIntervalForResource = 180
        let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
        self.session = session
        self.fetch = fetch ?? { url in
            let (file, response) = try await session.download(from: url)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                  http.url == url else {
                try? FileManager.default.removeItem(at: file)
                throw Problem.unavailable
            }
            return file
        }
    }

    deinit { session.invalidateAndCancel() }

    private static func hex(_ text: String, length: Int) -> Bool {
        text.utf8.count == length && text.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }

    private func receive(_ url: URL, limit: Int) async throws -> URL {
        try Task.checkCancellation()
        let file = try await fetch(url)
        guard !Task.isCancelled, let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
              size > 0, size <= limit else {
            try? FileManager.default.removeItem(at: file)
            throw Problem.invalid
        }
        return file
    }

    private func metadata(_ url: URL) async throws -> Data {
        let file = try await receive(url, limit: 256 * 1024)
        defer { try? FileManager.default.removeItem(at: file) }
        return try Data(contentsOf: file)
    }

    private static func revision(_ text: String) throws -> [UInt64] {
        let pieces = text.components(separatedBy: "-r")
        guard pieces.count == 2, let run = UInt64(pieces[0]), let attempt = UInt64(pieces[1]),
              run > 0, attempt > 0, text == "\(run)-r\(attempt)" else { throw Problem.invalid }
        return [run, attempt]
    }

    private static func version(_ text: String) throws -> [UInt64] {
        let parts = text.components(separatedBy: ".")
        guard (1...3).contains(parts.count) else { throw Problem.invalid }
        var result = [UInt64](repeating: 0, count: 3)
        for (i, part) in parts.enumerated() {
            guard part.utf8.allSatisfy({ (48...57).contains($0) }),
                  let value = UInt64(part) else { throw Problem.invalid }
            result[i] = value
        }
        return result
    }

    private func needsInstall(_ update: Update, installed: String, receipt: String?) throws -> Bool {
        let target = try Self.version(update.code)
        let local = try Self.version(installed)
        guard !target.lexicographicallyPrecedes(local) else { throw Problem.rollback }
        if let receipt {
            let fields = receipt.components(separatedBy: ":")
            guard fields.count == 3, Self.hex(fields[2], length: 64) else { throw Problem.invalid }
            let priorRun = try Self.revision(fields[0])
            let nextRun = try Self.revision(update.build)
            let priorCode = try Self.version(fields[1])
            guard !nextRun.lexicographicallyPrecedes(priorRun),
                  !target.lexicographicallyPrecedes(priorCode),
                  nextRun != priorRun || receipt == update.receipt else { throw Problem.rollback }
            return local != target || fields[2] != update.sha256
        }
        // Several families of archives reuse CFBundleVersion. Refresh once
        // on enrollment to establish the actual signed artifact on this phone.
        // Do not kill the updater itself on every initial check.
        return local != target || update.slug != "wobot"
    }

    private func release(_ app: App, base: URL, entry: [String: Any]) async throws -> Update {
        guard let build = entry["build"] as? String, let timestamp = entry["expires"] as? String
        else { throw Problem.invalid }
        _ = try Self.revision(build)
        let iso = ISO8601DateFormatter()
        guard let expires = iso.date(from: timestamp), iso.string(from: expires) == timestamp
        else { throw Problem.invalid }
        guard expires > Date() else { throw Problem.expired }
        guard let hash = entry["sha256"] as? String, Self.hex(hash, length: 64)
        else { throw Problem.missingDigest }

        let directory = base.appendingPathComponent(app.slug).appendingPathComponent(build)
        let data = try await metadata(directory.appendingPathComponent("manifest.plist"))
        guard let plist = try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              let items = plist["items"] as? [[String: Any]], items.count == 1,
              let fields = items[0]["metadata"] as? [String: String],
              fields["kind"] == "software", fields["bundle-identifier"] == app.id,
              let code = fields["bundle-version"],
              let assets = items[0]["assets"] as? [[String: String]],
              assets == [["kind": "software-package", "url": directory.appendingPathComponent("app.ipa").absoluteString]]
        else { throw Problem.invalid }
        return Update(app: app, build: build, expires: expires, code: code, sha256: hash)
    }

    func plan(installed: [String: String], receipts: [String: String]) async -> Plan {
        var result = Plan()
        for personal in [false, true] {
            let selected = Self.apps.filter { $0.journal == personal && installed[$0.id] != nil }
            if selected.isEmpty { continue }
            let label = personal ? "YHWH Health" : "Family apps"
            guard let base = personal ? journal : family else {
                result.failures.append("\(label) · Connect the private invite.")
                continue
            }
            let entries: [String: Any]
            do {
                let json = try await metadata(base.appendingPathComponent("releases.json"))
                guard let feed = try JSONSerialization.jsonObject(with: json) as? [String: Any],
                      let rows = feed["apps"] as? [String: Any] else { throw Problem.invalid }
                entries = rows
            } catch {
                result.failures.append("\(label) · Couldn’t load releases. Check Wi-Fi and the invite.")
                continue
            }
            for app in selected {
                guard !Task.isCancelled else { return Plan() }
                guard let entry = entries[app.slug] as? [String: Any], let local = installed[app.id] else {
                    result.failures.append("\(app.name) · No signed release available.")
                    continue
                }
                do {
                    let update = try await release(app, base: base, entry: entry)
                    if try needsInstall(update, installed: local, receipt: receipts[app.id]) {
                        result.updates.append(update)
                    } else { result.current += 1 }
                } catch Problem.expired {
                    result.failures.append("\(app.name) · Signing expired.")
                } catch Problem.rollback {
                    result.failures.append("\(app.name) · Kept the newer build on this phone.")
                } catch Problem.missingDigest {
                    result.failures.append("\(app.name) · Publisher verification unavailable.")
                } catch {
                    result.failures.append("\(app.name) · Couldn’t verify this release.")
                }
            }
        }
        // If iOS terminates Wobot during its own upgrade, every other app
        // must already have had its turn, including the separate journal.
        if let index = result.updates.firstIndex(where: { $0.slug == "wobot" }) {
            let last = result.updates.remove(at: index)
            result.updates.append(last)
        }
        return result
    }

    /// Ownership of the file passes to the caller only after verification.
    /// No URLSession error or remote string may reach UI or logs.
    func download(_ update: Update) async throws -> URL {
        do {
            guard let base = update.app.journal ? journal : family, update.expires > Date()
            else { throw Problem.expired }
            let url = base.appendingPathComponent(update.slug).appendingPathComponent(update.build)
                .appendingPathComponent("app.ipa")
            let file = try await receive(url, limit: 128 * 1024 * 1024)
            do {
                let stream = try FileHandle(forReadingFrom: file)
                defer { try? stream.close() }
                var hash = SHA256()
                while let chunk = try stream.read(upToCount: 1024 * 1024), !chunk.isEmpty {
                    try Task.checkCancellation()
                    hash.update(data: chunk)
                }
                let actual = hash.finalize().map { String(format: "%02x", $0) }.joined()
                guard actual == update.sha256, update.expires > Date() else { throw Problem.integrity }
                return file
            } catch {
                try? FileManager.default.removeItem(at: file)
                throw error
            }
        } catch {
            try Task.checkCancellation()
            throw Problem.unavailable
        }
    }
}
