import Foundation

enum Mode: String, CaseIterable {
    case video, mp3, best
}

struct Options {
    let url: URL
    let mode: Mode
    let prefix: String
    let title: String
    let clean: Bool

    init(url: URL, mode: Mode, prefix: String = "", title: String = "", clean: Bool = true) {
        self.url = url
        self.mode = mode
        self.prefix = prefix.trimmingCharacters(in: .whitespacesAndNewlines)
        self.title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        self.clean = clean
    }

    private static let link = try! NSRegularExpression(pattern: #"(?i)\bhttps://[^\s<>"\p{Cc}]+"#)

    // Share sheets often send a title and a link together.
    static func firstLink(_ text: String) -> URL? {
        let input = String(text.prefix(8192))
        let range = NSRange(input.startIndex..., in: input)
        for match in link.matches(in: input, range: range) {
            guard let span = Range(match.range, in: input) else { continue }
            var candidate = String(input[span])
            while let end = candidate.last, ".,!;’”".contains(end) {
                candidate.removeLast()
            }
            if candidate.hasSuffix(")") && !candidate.contains("(") { candidate.removeLast() }
            guard !candidate.contains("\\"),
                  let parts = URLComponents(string: candidate),
                  parts.scheme?.lowercased() == "https",
                  let host = parts.host, !host.isEmpty,
                  parts.user == nil, parts.password == nil,
                  !host.contains("@"), !host.contains("/"),
                  let url = parts.url else { continue }
            return url
        }
        return nil
    }

    // A link can populate the form. Only a tap in the app starts a transfer.
    static func sharedLink(_ incoming: URL) -> URL? {
        guard let parts = URLComponents(url: incoming, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "ytdl", parts.host?.lowercased() == "download",
              parts.user == nil, parts.password == nil,
              let text = parts.queryItems?.first(where: { $0.name == "url" })?.value
        else { return nil }
        return firstLink(text)
    }

    func fileName(_ sourceTitle: String, ext: String) -> String {
        Self.fileName(sourceTitle, ext: ext, prefix: prefix, title: title, clean: clean)
    }

    // Preserve the phone and desktop naming convention, including ASCII-only folding.
    static func fileName(_ sourceTitle: String, ext: String, prefix: String, title: String, clean: Bool) -> String {
        let suffix = ext.range(of: #"^[a-zA-Z0-9]{1,16}\z"#, options: .regularExpression) == nil
            ? "" : "." + ext.lowercased()
        var stem = title.isEmpty ? sourceTitle : title
        if !suffix.isEmpty && stem.lowercased().hasSuffix(suffix) { stem.removeLast(suffix.count) }
        if !prefix.isEmpty { stem = prefix + "-" + stem }
        if clean {
            let folded = stem.utf8.map { (65...90).contains($0) ? $0 + 32 : $0 }
            stem = String(decoding: folded, as: UTF8.self)
                .replacingOccurrences(of: #"[_\s()⧸+]"#, with: "-", options: .regularExpression)
                .replacingOccurrences(of: #"[!,;‘’'“”#"：:｜|?＂？\[\]]"#, with: "", options: .regularExpression)
                .replacingOccurrences(of: #"\.txt$"#, with: "", options: .regularExpression)
                .replacingOccurrences(of: "&", with: "-and-")
                .replacingOccurrences(of: #"-+\."#, with: ".", options: .regularExpression)
                .replacingOccurrences(of: #"\.-+"#, with: "-", options: .regularExpression)
                .replacingOccurrences(of: #"\.+"#, with: ".", options: .regularExpression)
        }
        stem = stem.replacingOccurrences(
            of: #"[\p{Cc}/\\:*?"<>|\x{202A}-\x{202E}\x{2066}-\x{2069}]"#,
            with: "-", options: .regularExpression)
        if clean {
            stem = stem.replacingOccurrences(of: "-+", with: "-", options: .regularExpression)
        }
        var safe = ""
        for character in stem {
            guard safe.utf8.count + String(character).utf8.count <= 180 else { break }
            safe.append(character)
        }
        safe = safe.trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: ".-")))
        return (safe.isEmpty ? "download" : safe) + suffix
    }
}
