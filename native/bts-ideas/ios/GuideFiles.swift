import Foundation

enum GuideFiles {
    static let home = URL(string: "btsideas://guide/index.html?native=1")!
    static let types = [
        "html": "text/html", "js": "application/javascript", "css": "text/css",
        "json": "application/json", "webmanifest": "application/manifest+json",
        "png": "image/png", "webp": "image/webp", "svg": "image/svg+xml",
        "woff": "font/woff", "woff2": "font/woff2"
    ]

    static func name(_ url: URL) -> String? {
        guard url.scheme == home.scheme, url.host == home.host, url.port == nil,
              url.user == nil, url.password == nil,
              let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath,
              path.range(of: #"\A/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+\z"#, options: .regularExpression) != nil,
              types[url.pathExtension] != nil else { return nil }
        return String(path.dropFirst())
    }

    static func file(_ url: URL, in root: URL) -> URL? {
        guard let leaf = name(url) else { return nil }
        return root.appendingPathComponent("web", isDirectory: true).appendingPathComponent(leaf, isDirectory: false)
    }

    static func external(_ url: URL) -> Bool {
        url.scheme == "https" && url.host?.isEmpty == false && url.port == nil && url.user == nil && url.password == nil
    }
}
