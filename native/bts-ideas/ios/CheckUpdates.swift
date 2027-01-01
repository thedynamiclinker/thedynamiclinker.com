import Foundation

@main struct CheckUpdates {
    static func main() throws {
        let token = String(repeating: "b", count: 32)
        let profile = String(repeating: "a", count: 64)
        var entry = ["version": "1.1", "code": "5", "build": "154-r2",
                     "expires": "2099-01-01T00:00:00Z", "profiles": profile]
        func parse(_ local: Int, _ hash: String? = nil, slug: String = "bts-ideas") -> IdeasUpdate? {
            let data = try! JSONSerialization.data(withJSONObject: ["apps": [slug: entry]])
            return IdeasUpdate.parse(data, token: token, installed: local, profile: hash, now: Date())
        }
        precondition(IdeasUpdate.location(token + "/") == nil)
        precondition(IdeasUpdate.location(token + "\n") == nil)
        precondition(parse(5) == nil && parse(5, profile) == nil && parse(6) == nil)
        precondition(parse(5, String(repeating: "c", count: 64))?.renewal == true)
        precondition(parse(4, slug: "ancestral") == nil)
        let update = parse(4)!
        let parts = URLComponents(url: update.install, resolvingAgainstBaseURL: false)!
        precondition(parts.scheme == "itms-services" && parts.queryItems?.first?.value == "download-manifest")
        precondition(parts.queryItems?.last?.value ==
            "https://ld0.org/yhwh/ios/family/\(token)/bts-ideas/154-r2/manifest.plist")
        entry["version"] = "1.1.1"
        precondition(parse(4)?.renewal == false)
        entry["build"] = "../ancestral/32-r1"
        precondition(parse(4) == nil)
        entry["build"] = "155-r1"
        entry["expires"] = "2001-01-01T00:00:00Z"
        precondition(parse(4) == nil)
        print("BTS Ideas private updates, renewals, expiry and installer handoff verified.")
    }
}
