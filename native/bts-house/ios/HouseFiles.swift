import Foundation

enum HouseFiles {
    static let home = URL(string: "btshouse://game/bts-house/index.html")!

    // Validate the URL *before* constructing a file path. Comparing a standardized
    // file with an unmodified bundle prefix can reject /private/var on iPhone.
    static func relativePath(_ url: URL) -> String? {
        guard url.scheme == home.scheme, url.host == home.host,
              url.user == nil, url.password == nil, url.port == nil,
              let path = URLComponents(url: url, resolvingAgainstBaseURL: true)?.percentEncodedPath,
              path.range(of: #"\A/(?:bts-house/(?:index\.html|icon(?:-\d+\.png|\.svg)|manifest\.webmanifest)|abc-house/(?:catalog\.js|start\.js|shell\.css)|yhwh/ios/ancestral/(?:[\w-]+\.(?:js|css)|art/[\w-]+\.webp|fonts/[\w-]+\.(?:woff|ttf)))\z"#,
                         options: .regularExpression) != nil else { return nil }
        return String(path.dropFirst())
    }

    static func file(_ url: URL, in resources: URL) -> URL? {
        guard let path = relativePath(url) else { return nil }
        return resources.appendingPathComponent("web", isDirectory: true)
            .appendingPathComponent(path, isDirectory: false)
    }
}
