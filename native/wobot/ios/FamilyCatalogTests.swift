// Compiled with FamilyCatalog.swift on the hosted Mac. All data is synthetic.
import Foundation
import CryptoKit

@main enum FamilyCatalogTests {
    static let family = String(repeating: "a", count: 32)
    static let journal = String(repeating: "b", count: 32)
    static let shared = "https://ld0.org/yhwh/ios/family/" + family + "/"
    static let personal = "https://yhwh-health-ios.rskottap.workers.dev/" + journal + "/"
    static let tab = "org.ld0.tabulate"
    static let wobot = "org.ld0.wobot"
    static let health = "dev.rskottap.yhwhhealth"
    static let payload = Data("signed fixture".utf8)
    static let hash = SHA256.hash(data: payload).map { String(format: "%02x", $0) }.joined()

    static func row(_ run: String = "10-r2") -> [String: String] {
        ["build": run, "expires": "2099-01-01T00:00:00Z", "sha256": hash]
    }

    static func feed(_ rows: [String: [String: String]]) throws -> Data {
        try JSONSerialization.data(withJSONObject: ["apps": rows])
    }

    static func plist(_ id: String, _ code: String, _ directory: String, count: Int = 1) throws -> Data {
        let item: [String: Any] = [
            "metadata": ["bundle-identifier": id, "bundle-version": code, "kind": "software"],
            "assets": [["kind": "software-package", "url": directory + "app.ipa"]]
        ]
        return try PropertyListSerialization.data(fromPropertyList: ["items": Array(repeating: item, count: count)],
                                                  format: .xml, options: 0)
    }

    static func fixture(_ files: [String: Data], familyKey: String? = family,
                        journalKey: String? = journal) -> FamilyCatalog {
        FamilyCatalog(family: familyKey, journal: journalKey) { url in
            guard let data = files[url.absoluteString] else {
                preconditionFailure("Unexpected catalog request")
            }
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try data.write(to: file)
            return file
        }
    }

    static func main() async throws {
        // Exercise invite parsing only. Never touch the runner's Keychain.
        let page = "https://ld0.org/yhwh/ios/"
        let familyInvite = page + "#family=" + family
        let journalInvite = page + "#journal=" + journal
        let first = FamilyAccess.parse(" " + familyInvite + "\n")
        let second = FamilyAccess.parse(journalInvite)
        precondition(first?.0 == .family && first?.1 == family)
        precondition(second?.0 == .journal && second?.1 == journal)
        for invalid in [family, "", "wobot://open#family=" + family,
                        "https://ld0.org.example/yhwh/ios/#family=" + family,
                        "http://ld0.org/yhwh/ios/#family=" + family,
                        page + "?family=" + family, page + "#family=" + family.uppercased(),
                        page + "#journal=" + String(journal.dropLast()), journalInvite + "0",
                        familyInvite + "&journal=" + journal, familyInvite + "/",
                        String(repeating: " ", count: 260) + familyInvite] {
            precondition(FamilyAccess.parse(invalid) == nil)
        }
        precondition(Set(FamilyCatalog.bundleIDs).count == 17)
        precondition(FamilyCatalog.bundleIDs.contains("org.rootenterprise.btsideas"))
        precondition(FamilyCatalog.bundleIDs.contains("org.rootenterprise.ytdl"))
        precondition(!FamilyCatalog.bundleIDs.contains("org.rootenterprise.ytdl.share"))
        let irrelevant = await fixture([:]).plan(installed: ["other.unrelated": "1"], receipts: [:])
        precondition(irrelevant.updates.isEmpty && irrelevant.failures.isEmpty)
        let invalid = await fixture([:], familyKey: "bad/../invite", journalKey: nil)
            .plan(installed: [tab: "1", health: "1"], receipts: [:])
        precondition(invalid.updates.isEmpty && invalid.failures.count == 2)

        let tabDir = shared + "tabulate/10-r2/"
        let selfDir = shared + "wobot/10-r2/"
        let journalDir = personal + "yhwh-journal/10-r2/"
        var files = [
            shared + "releases.json": try feed(["tabulate": row(), "wobot": row(),
                                                 "yhwh-journal": row("20-r1"), "optimal": row()]),
            personal + "releases.json": try feed(["yhwh-journal": row()]),
            tabDir + "manifest.plist": try plist(tab, "1.10", tabDir),
            selfDir + "manifest.plist": try plist(wobot, "46", selfDir),
            journalDir + "manifest.plist": try plist(health, "10", journalDir),
            tabDir + "app.ipa": payload
        ]
        let catalog = fixture(files)
        let initial = await catalog.plan(installed: [tab: "1.9", wobot: "45", health: "9"], receipts: [:])
        precondition(initial.failures.isEmpty && initial.current == 0)
        precondition(initial.updates.map { $0.bundleID } == [tab, health, wobot])
        let update = initial.updates[0]
        precondition(update.sha256 == hash && update.code == "1.10" && !update.receipt.contains(family))
        let file = try await catalog.download(update)
        let data = try Data(contentsOf: file)
        precondition(data == payload)
        try FileManager.default.removeItem(at: file)
        files[tabDir + "app.ipa"] = Data("changed".utf8)
        do {
            _ = try await fixture(files).download(update)
            preconditionFailure("Unverified archive")
        } catch { precondition(!String(describing: error).contains(family)) }

        let enrolled = await catalog.plan(installed: [tab: "1.10.0", wobot: "46"], receipts: [:])
        precondition(enrolled.current == 1 && enrolled.updates.map { $0.bundleID } == [tab])
        let current = await catalog.plan(installed: [tab: "1.10"], receipts: [tab: update.receipt])
        precondition(current.current == 1 && current.updates.isEmpty && current.failures.isEmpty)
        let oldDigest = String(repeating: "0", count: 64)
        let refreshed = await catalog.plan(installed: [tab: "1.10"], receipts: [tab: "9-r11:1.10:" + oldDigest])
        precondition(refreshed.updates.count == 1 && refreshed.failures.isEmpty)
        for receipt in ["11-r1:1.9:", "10-r3:1.10:", "10-r2:1.10:", "9-r1:1.11:"] {
            let result = await catalog.plan(installed: [tab: "1.9"], receipts: [tab: receipt + oldDigest])
            precondition(result.updates.isEmpty && result.failures.count == 1)
        }
        let newer = await catalog.plan(installed: [tab: "1.11"], receipts: [:])
        precondition(newer.updates.isEmpty && newer.failures.count == 1)
        let familyOnly = await fixture(files, journalKey: nil).plan(installed: [health: "1"], receipts: [:])
        precondition(familyOnly.updates.isEmpty && familyOnly.failures.count == 1)

        for bad in [try plist(wobot, "1.11", tabDir), try plist(tab, "1.11", journalDir),
                    try plist(tab, "1.11", tabDir, count: 2), try plist(tab, "-2", tabDir)] {
            files[tabDir + "manifest.plist"] = bad
            let result = await fixture(files).plan(installed: [tab: "1", health: "9"], receipts: [:])
            precondition(result.updates.map { $0.bundleID } == [health] && result.failures.count == 1)
            precondition(!result.failures.joined().contains(family))
        }
        files.removeValue(forKey: tabDir + "manifest.plist")
        for (field, bad) in [("build", "1-r1/../../"), ("expires", "2000-01-01T00:00:00Z"),
                             ("expires", "2099-02-29T00:00:00Z"), ("sha256", "no digest")] {
            var release = row()
            release[field] = bad
            files[shared + "releases.json"] = try feed(["tabulate": release])
            let result = await fixture(files).plan(installed: [tab: "1"], receipts: [:])
            precondition(result.updates.isEmpty && result.failures.count == 1)
        }
        print("Verified installed-only planning, publisher isolation, receipt ordering, manifest and IPA integrity.")
    }
}
