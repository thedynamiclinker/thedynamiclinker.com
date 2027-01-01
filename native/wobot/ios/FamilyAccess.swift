// Import only an invite the owner explicitly pasted. Never accept credentials
// through wobot:// or include an invite in the public or signed application.
import Foundation
import Security

enum FamilyAccess: String, CaseIterable {
    case family, journal

    var title: String { self == .family ? "Family apps" : "Health journal" }

    static func parse(_ input: String) -> (FamilyAccess, String)? {
        guard input.utf8.count <= 256 else { return nil }
        let value = input.trimmingCharacters(in: .whitespacesAndNewlines)
        for source in allCases {
            let prefix = "https://ld0.org/yhwh/ios/#" + source.rawValue + "="
            guard value.hasPrefix(prefix) else { continue }
            let token = String(value.dropFirst(prefix.count))
            guard token.utf8.count == 32,
                  token.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
            else { return nil }
            return (source, token)
        }
        return nil
    }

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "org.ld0.wobot.app-updates",
         kSecAttrAccount as String: rawValue,
         kSecAttrSynchronizable as String: false]
    }

    func read() -> String? {
        var request = query
        request[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func save(_ token: String) -> Bool {
        let changes: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        let status = SecItemUpdate(query as CFDictionary, changes as CFDictionary)
        if status == errSecItemNotFound {
            return SecItemAdd(query.merging(changes) { _, new in new } as CFDictionary, nil) == errSecSuccess
        }
        return status == errSecSuccess
    }

    func remove() -> Bool {
        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}
