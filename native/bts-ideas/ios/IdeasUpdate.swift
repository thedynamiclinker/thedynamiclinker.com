import Foundation
import CryptoKit

// This code runs outside the guide's web view. No app URL comes from the feed.
struct IdeasUpdate {
    let install: URL
    let build: String
    let version: String
    let renewal: Bool
    let expiry: Date

    private struct Catalog: Decodable {
        struct Entry: Decodable {
            let version, code, build, expires, profiles: String
        }
        let apps: [String: Entry]
    }

    private static func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) == (value.startIndex..<value.endIndex)
    }

    static func location(_ token: String) -> URL? {
        guard matches(token, "[0-9a-f]{32}") else { return nil }
        return URL(string: "https://ld0.org/yhwh/ios/family/\(token)/")
    }

    static func parse(_ data: Data, token: String, installed: Int, profile: String?, now: Date) -> Self? {
        guard let root = location(token), data.count <= 65536,
              let catalog = try? JSONDecoder().decode(Catalog.self, from: data),
              catalog.apps.count == 1, let app = catalog.apps["bts-ideas"],
              matches(app.build, "[1-9][0-9]*-r[1-9][0-9]*"),
              matches(app.version, #"[0-9]+(?:\.[0-9]+){1,2}"#),
              matches(app.profiles, "[a-f0-9]{64}"),
              let code = Int(app.code), String(code) == app.code, code >= installed,
              let expiry = ISO8601DateFormatter().date(from: app.expires), expiry > now
        else { return nil }
        // A re-sign for a renewed provisioning profile keeps the same build number.
        if code == installed && (profile == nil || app.profiles == profile) { return nil }
        let manifest = root.appendingPathComponent("bts-ideas/\(app.build)/manifest.plist")
        guard let escaped = manifest.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics),
              let link = URL(string: "itms-services://?action=download-manifest&url=\(escaped)") else { return nil }
        return Self(install: link, build: app.build, version: app.version,
                    renewal: code == installed, expiry: expiry)
    }

    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    static func check() async -> Self? {
        let bundle = Bundle.main
        guard let file = bundle.url(forResource: "BTSIdeasUpdates", withExtension: "txt"),
              let token = try? String(contentsOf: file, encoding: .ascii), let base = location(token),
              let number = bundle.infoDictionary?["CFBundleVersion"] as? String,
              let installed = Int(number), installed > 0 else { return nil }
        let url = base.appendingPathComponent("releases.json")
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.timeoutIntervalForResource = 12
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        guard let (data, response) = try? await session.data(for: URLRequest(url: url), delegate: NoRedirect()),
              response.url == url, (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        let profile = bundle.url(forResource: "embedded", withExtension: "mobileprovision")
            .flatMap { try? Data(contentsOf: $0) }
            .map { SHA256.hash(data: $0).map { String(format: "%02x", $0) }.joined() }
        return parse(data, token: token, installed: installed, profile: profile, now: Date())
    }
}
