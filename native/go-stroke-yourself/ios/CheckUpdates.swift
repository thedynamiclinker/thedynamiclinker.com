import Foundation

@main struct CheckUpdates {
    static func main() throws {
        let token = String(repeating: "b", count: 32)
        let profile = String(repeating: "a", count: 64)
        var entry = ["version": "1.0.1", "code": "5", "build": "154-r2",
                     "expires": "2099-01-01T00:00:00Z", "profiles": profile]
        func parse(_ local: Int, _ hash: String? = nil, slug: String = "go-stroke-yourself") throws -> AppUpdate? {
            let data = try JSONSerialization.data(withJSONObject: ["apps": [slug: entry]])
            return try AppUpdate.parse(data, token: token, installed: local, profile: hash, now: Date())
        }
        precondition(AppUpdate.location(token + "/") == nil)
        precondition(AppUpdate.location(token + "\n") == nil)
        let same = try parse(5, profile)
        let renewed = try parse(5, String(repeating: "c", count: 64))
        precondition(same == nil && renewed?.renewal == true)
        precondition((try? parse(6)) == nil)
        precondition((try? parse(4, slug: "ancestral")) == nil)
        let update = try parse(4)!
        precondition(!update.renewal)
        let parts = URLComponents(url: update.install, resolvingAgainstBaseURL: false)!
        precondition(parts.scheme == "itms-services" && parts.queryItems?.first?.value == "download-manifest")
        precondition(parts.queryItems?.last?.value ==
            "https://ld0.org/yhwh/ios/family/\(token)/go-stroke-yourself/154-r2/manifest.plist")
        entry["build"] = "../ancestral/32-r1"
        precondition((try? parse(4)) == nil)
        entry["build"] = "155-r1"
        entry["expires"] = "2001-01-01T00:00:00Z"
        precondition((try? parse(4)) == nil)
        print("Go Stroke Yourself private updates, renewals, expiry and installer handoff verified.")
    }
}
