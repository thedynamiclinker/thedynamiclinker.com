import Foundation
import CryptoKit

// The family signer adds an app-only token to its copy. Neither that token
// nor the private catalog or install URL is exposed to JavaScript.
struct AppUpdate {
    let install: URL
    let build: String
    let version: String
    let renewal: Bool
    let expiry: Date

    enum Problem: Error { case personalSigning, unavailable }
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

    static func parse(_ data: Data, token: String, installed: Int, profile: String?, now: Date) throws -> Self? {
        guard let root = location(token), data.count <= 65536,
              let catalog = try? JSONDecoder().decode(Catalog.self, from: data),
              catalog.apps.count == 1, let app = catalog.apps["go-stroke-yourself"],
              matches(app.build, "[1-9][0-9]*-r[1-9][0-9]*"),
              matches(app.version, #"[0-9]+(?:\.[0-9]+){2}"#),
              matches(app.profiles, "[a-f0-9]{64}"),
              let code = Int(app.code), String(code) == app.code, code >= installed,
              let expiry = ISO8601DateFormatter().date(from: app.expires), expiry > now
        else { throw Problem.unavailable }
        // Renewed profiles can re-sign the same build.
        if code == installed && (profile == nil || app.profiles == profile) { return nil }
        let manifest = root.appendingPathComponent("go-stroke-yourself/\(app.build)/manifest.plist")
        guard let escaped = manifest.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics),
              let link = URL(string: "itms-services://?action=download-manifest&url=\(escaped)") else {
            throw Problem.unavailable
        }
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

    static func check() async throws -> Self? {
        let bundle = Bundle.main
        guard let file = bundle.url(forResource: "GoStrokeYourselfUpdates", withExtension: "txt")
        else { throw Problem.personalSigning }
        guard let token = try? String(contentsOf: file, encoding: .ascii), let base = location(token),
              let number = bundle.infoDictionary?["CFBundleVersion"] as? String,
              let installed = Int(number), installed > 0 else { throw Problem.unavailable }
        let url = base.appendingPathComponent("releases.json")
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.timeoutIntervalForResource = 12
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        let (data, response) = try await session.data(for: URLRequest(url: url), delegate: NoRedirect())
        guard response.url == url, (response as? HTTPURLResponse)?.statusCode == 200 else { throw Problem.unavailable }
        let profile = bundle.url(forResource: "embedded", withExtension: "mobileprovision")
            .flatMap { try? Data(contentsOf: $0) }
            .map { SHA256.hash(data: $0).map { String(format: "%02x", $0) }.joined() }
        return try parse(data, token: token, installed: installed, profile: profile, now: Date())
    }
}
