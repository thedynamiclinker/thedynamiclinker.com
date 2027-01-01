import Foundation
import Security

// Only the signed app and its share extension can see the pending link.
// Never sync it to iCloud. Read only the one YTDL service and account.
enum Inbox {
    private static let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "org.rootenterprise.ytdl.share",
        kSecAttrAccount as String: "pendingURL"
    ]

    static func put(_ url: URL) -> Bool {
        let value = Data(url.absoluteString.utf8)
        let fields: [String: Any] = [
            kSecValueData as String: value,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        let result = SecItemAdd(item.merging(fields) { _, new in new } as CFDictionary, nil)
        if result == errSecDuplicateItem {
            return SecItemUpdate(item as CFDictionary, fields as CFDictionary) == errSecSuccess
        }
        return result == errSecSuccess
    }

    static func take() -> URL? {
        var query = item
        query[kSecReturnData as String] = true
        query[kSecReturnPersistentRef as String] = true
        var response: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &response) == errSecSuccess,
              let match = response as? [String: Any],
              let data = match[kSecValueData as String] as? Data,
              let reference = match[kSecValuePersistentRef as String] as? Data else { return nil }
        SecItemDelete([kSecValuePersistentRef as String: reference] as CFDictionary)
        return Options.firstLink(String(decoding: data, as: UTF8.self))
    }
}
