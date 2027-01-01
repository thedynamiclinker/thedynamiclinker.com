import Foundation
import CoreFoundation

struct GuideVideo: Identifiable {
    let id: String
    let start: Int

    init?(_ payload: [String: Any]) {
        guard let id = payload["id"] as? String,
              id.range(of: #"\A[A-Za-z0-9_-]{11}\z"#, options: .regularExpression) != nil,
              let number = payload["start"] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              let start = Int(exactly: number.doubleValue), (0...86400).contains(start) else { return nil }
        self.id = id
        self.start = start
    }

    var embed: URL {
        let end = id == "OxmiSRD0ZqU" && start == 1047 ? "&end=1270" : ""
        return URL(string: "https://www.youtube-nocookie.com/embed/\(id)?start=\(start)\(end)&playsinline=1&autoplay=1")!
    }
    var watch: URL { URL(string: "https://www.youtube.com/watch?v=\(id)&t=\(start)s")! }
}

enum LocalFiles {
    static let home = URL(string: "gostrokeyourself://app/index.html?native=ios")!
    static let types = [
        "html": "text/html", "js": "application/javascript", "css": "text/css",
        "json": "application/json", "webmanifest": "application/manifest+json",
        "png": "image/png", "webp": "image/webp", "svg": "image/svg+xml",
        "jpg": "image/jpeg", "jpeg": "image/jpeg", "txt": "text/plain", "mp3": "audio/mpeg",
        "woff": "font/woff", "woff2": "font/woff2", "ttf": "font/ttf", "otf": "font/otf"
    ]

    static func name(_ url: URL) -> String? {
        guard url.scheme == home.scheme, url.host == home.host, url.port == nil,
              url.user == nil, url.password == nil,
              let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath,
              path.range(of: #"\A/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+\z"#, options: .regularExpression) != nil,
              types[url.pathExtension] != nil else { return nil }
        if url.pathExtension == "txt" && !["/anton.txt", "/atkinson.txt"].contains(path) { return nil }
        return String(path.dropFirst())
    }

    static func file(_ url: URL, in root: URL) -> URL? {
        guard let leaf = name(url) else { return nil }
        return root.appendingPathComponent("web", isDirectory: true).appendingPathComponent(leaf, isDirectory: false)
    }

    // Pass only the number to Phone and Messages. Recognize the two exact
    // attributed hotline links without loosening the normal dial checks.
    static func handoff(_ url: URL) -> URL {
        for scheme in ["tel", "sms"] {
            let recipient = scheme + ":988"
            if url.absoluteString == recipient + "?oai_link_source=model_response_hotline" {
                return URL(string: recipient)!
            }
        }
        return url
    }

    // Only explicit taps may hand off to another app. Private installation
    // URLs are generated natively, never accepted from web content.
    static func external(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.user == nil, parts.password == nil, parts.port == nil else { return false }
        if parts.scheme == "https" { return parts.host?.isEmpty == false }
        guard parts.host == nil, parts.fragment == nil else { return false }
        switch parts.scheme {
        case "mailto":
            return !parts.path.contains(where: { $0.isNewline }) &&
                (parts.queryItems ?? []).allSatisfy { ["subject", "body"].contains($0.name.lowercased()) }
        case "tel":
            return parts.query == nil && parts.path.range(
                of: #"\A\+?[0-9][0-9()\s.-]*\z"#, options: .regularExpression) != nil
        case "sms":
            // iOS and other phones use different forms of the draft body parameter.
            let number = String(parts.path.prefix(while: { $0 != "&" }))
            return number.isEmpty || number.range(of: #"\A\+?[0-9][0-9()\s.-]*\z"#, options: .regularExpression) != nil
        default:
            return false
        }
    }
}
