import Foundation
import CryptoKit

enum HouseFiles {
    static let home = URL(string: "btshouse://game/bts-house/index.html")!

    // Validate the URL *before* constructing a file path. Comparing a standardized
    // file with an unmodified bundle prefix can reject /private/var on iPhone.
    static func relativePath(_ url: URL) -> String? {
        guard url.scheme == home.scheme, url.host == home.host,
              url.user == nil, url.password == nil, url.port == nil,
              let path = URLComponents(url: url, resolvingAgainstBaseURL: true)?.percentEncodedPath,
              path.range(of: #"\A/(?:bts-house/(?:index\.html|icon(?:-\d+\.png|\.svg)|manifest\.webmanifest)|abc-house/(?:catalog\.js|start\.js|shell\.css)|yhwh/ios/ancestral/(?:[\w-]+\.(?:js|css)|art/[\w-]+\.webp|fonts/[\w-]+\.(?:woff|ttf)|bts-score/[0-5]\.mp3))\z"#,
                         options: .regularExpression) != nil else { return nil }
        return String(path.dropFirst())
    }

    static func file(_ url: URL, in resources: URL) -> URL? {
        guard let path = relativePath(url) else { return nil }
        return resources.appendingPathComponent("web", isDirectory: true)
            .appendingPathComponent(path, isDirectory: false)
    }
}

// The signed app pins the six allowed recordings. Fetch them on demand, never
// adding MP3s to the device archive, the web snapshot or saved game data.
actor HouseSoundtrack {
    private static let tracks: [String:(size: Int, digest: String)] = [
        "0.mp3": (5462756, "dfc96118d95d50986ec39c85cc9ea5528c39d18ccf059832dbe1c0cd01f7725d"),
        "1.mp3": (7320284, "303064de457b38c62e1bb009db6943d7e94b48788a6a372f4b68614fba544dc2"),
        "2.mp3": (7390460, "daf87f5e14bd390dcac0c57ba1fd28201a43d7a0f102405a2b52a8f3af6ec907"),
        "3.mp3": (7887884, "0020db7cc170178f287c9755068893ea2fefd4a730029bf75afd9983109d1f8f"),
        "4.mp3": (10948172, "e1043144f64f422ddee28c6c2dd4226e55e1b2a7f391a9b105b4e9ece5320e83"),
        "5.mp3": (9338588, "ada57edba04f6bee18617d3bcc5c6a71d5ec7a4aa4b7a7be84092944038dca66"),
    ]
    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }
    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForResource = 90
        return URLSession(configuration:config, delegate:NoRedirect(), delegateQueue:nil)
    }()
    private var transfers: [String:Task<Data,Error>] = [:]

    // WebKit can issue multiple probes while a file is arriving.
    func track(_ name: String) async throws -> Data {
        guard let spec = Self.tracks[name] else { throw URLError(.badURL) }
        if let transfer = transfers[name] { return try await transfer.value }
        let transfer = Task { try await Self.load(name, size:spec.size, digest:spec.digest) }
        transfers[name] = transfer
        defer { transfers.removeValue(forKey:name) }
        return try await transfer.value
    }

    private static func load(_ name: String, size: Int, digest: String) async throws -> Data {
        func verified(_ file: URL) -> Data? {
            guard let length = try? file.resourceValues(forKeys:[.fileSizeKey]).fileSize, length == size,
                  let data = try? Data(contentsOf:file,options:.mappedIfSafe), data.count == size,
                  SHA256.hash(data:data).map({String(format:"%02x",$0)}).joined() == digest else { return nil }
            return data
        }
        let base = FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first
        let folder = base?.appendingPathComponent("BTSHouse-v1",isDirectory:true)
        let cached = folder?.appendingPathComponent(name)
        if let cached, let bytes = verified(cached) { return bytes }
        for root in ["https://ld0.org/bts-house/score/v1/", "https://thedynamiclinker.com/bts-house/score/v1/"] {
            guard let url = URL(string:root + name) else { throw URLError(.badURL) }
            let request = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:20)
            guard let (temp,response) = try? await session.download(for:request) else { continue }
            defer { try? FileManager.default.removeItem(at:temp) }
            guard (response as? HTTPURLResponse)?.statusCode == 200, response.url == url,
                  let bytes = verified(temp) else { continue }
            if let folder, let cached {
                try? FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
                try? bytes.write(to:cached,options:.atomic)
            }
            return bytes
        }
        throw URLError(.badServerResponse)
    }
}
