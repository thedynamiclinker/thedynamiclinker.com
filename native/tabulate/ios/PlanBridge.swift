// Adapted from new-human-shell/ancestral b01b9f9, native ChatGPT plan sign-in.
import Foundation
import UIKit
import Security

private final class PlanSession: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

@MainActor final class PlanBridge {
    private struct Profile: Codable {
        let client: String
        var subject: String?, email: String?, idToken: String?, access: String?, refresh: String?, scope: String?, expiry: Double?
        var connected: Bool { access != nil && (scope ?? "").split(separator: " ").contains("chatgpt.tokens.use.direct") }
    }
    private struct Accounts: Codable {
        var host = "urn:uuid:" + UUID().uuidString.lowercased()
        var profiles: [Profile] = []
        var selected = -1
        // Independent of all ChatGPT profiles. Optional for existing Keychains.
        var audioApiKey: String?
    }
    private static let issuer = "https://auth.openai.com"
    private static let api = "https://api.openai.com/v1"
    private let appName = "Tabulate"
    private weak var presenter: UIViewController?
    private var db: Accounts?
    private let service = (Bundle.main.bundleIdentifier ?? "local.app") + ".chatgpt.registration"
    private let session = URLSession(configuration: .ephemeral, delegate: PlanSession(), delegateQueue: nil)
    private var work: Task<String?, Error>?, attempt: LoopbackSignIn?, ticket = UUID()
    private var textModels: [[String: String]] = []

    init(presenter: UIViewController) { self.presenter = presenter }

    private var query: [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: "accounts"] }
    private func load() throws {
        guard db == nil else { return }
        var q = query
        q[kSecReturnData] = true
        var value: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &value)
        if status == errSecItemNotFound { try store(Accounts()); return }
        guard status == errSecSuccess, let data = value as? Data else { throw PlanFailure("Unlock this device to read saved accounts.") }
        db = try JSONDecoder().decode(Accounts.self, from: data)
    }
    private func store(_ next: Accounts) throws {
        let data = try JSONEncoder().encode(next)
        let changes: [CFString: Any] = [kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(query as CFDictionary, changes as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(query.merging(changes) { _, v in v } as CFDictionary, nil) }
        guard status == errSecSuccess else { throw PlanFailure("Could not save this account in the device Keychain.") }
        db = next
    }
    private func packet(_ op: String, _ data: [String: Any], message: String? = nil, result: String? = nil) -> [String: Any] {
        let profiles = db?.profiles ?? [], selected = db?.selected ?? -1
        var detail: [String: Any] = ["type": op, "selected": selected, "textModels": textModels,
            "apiConnected": db?.audioApiKey != nil,
            "accounts": profiles.enumerated().map { i, p -> [String: Any] in
                ["email": p.email ?? "Account \(i+1)", "pending": p.subject == nil, "signedIn": p.idToken != nil, "connected": p.connected]
            }]
        if let message = message { detail["message"] = message; detail["stage"] = op; detail["reason"] = "Action required" }
        detail["result"] = result
        detail["label"] = "ChatGPT plan"; detail["manual"] = false
        detail["requestId"] = data["requestId"]
        return detail
    }
    func cancel() {
        ticket = UUID()
        work?.cancel(); work = nil
        attempt?.cancel(); attempt = nil
    }

    func perform(_ op: String, _ data: [String: Any]) async -> [String: Any] {
        if op == "cancel" { cancel(); return packet(op, data) }
        do { try load() } catch { return packet(op, data, message: "Unlock this device to read saved ChatGPT accounts.") }
        if op == "status" || op == "apiStatus" { return packet(op, data) }
        if op == "signOut" || op == "apiDisconnect" { cancel() }
        guard work == nil else { return packet(op, data, message: "Finish or cancel the current request first.") }
        let id = UUID()
        ticket = id
        let request = Task { try await self.run(op, data) }
        work = request
        defer { if ticket == id { work = nil } }
        do {
            let result = try await request.value
            guard ticket == id else { throw CancellationError() }
            return packet(op, data, result: result)
        } catch {
            let safe = (error as? PlanFailure)?.errorDescription ?? (error as? RenderFailure)?.message ??
                (error is CancellationError ? "Canceled." : "The connection was interrupted. Try again.")
            return packet(op, data, message: safe)
        }
    }

    private static func form(_ values: [String: String]) -> Data {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return Data(values.map { ($0.key.addingPercentEncoding(withAllowedCharacters: allowed) ?? "") + "=" +
            ($0.value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "") }.joined(separator: "&").utf8)
    }
    private func call(_ endpoint: String, access: String? = nil, form: [String: String]? = nil, json: [String: Any]? = nil, audio: Bool = false) async throws -> (Data, HTTPURLResponse) {
        var r = URLRequest(url: URL(string: endpoint)!)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = json == nil ? 30 : (json?["reasoning"] == nil ? 120 : 600)
        r.setValue(json == nil ? "application/json" : "text/event-stream", forHTTPHeaderField: "Accept")
        if let access = access { r.setValue("Bearer " + access, forHTTPHeaderField: "Authorization") }
        if let form = form {
            r.httpMethod = "POST"; r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type"); r.httpBody = Self.form(form)
        }
        if let json = json {
            r.httpMethod = "POST"; r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try JSONSerialization.data(withJSONObject: json, options: .withoutEscapingSlashes)
        }
        try Task.checkCancellation()
        let (bytes, response) = try await session.bytes(for: r)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if audio {
                switch status {
                case 401: throw PlanFailure("OpenAI declined this API key. Check the key in Smart fix settings.")
                case 403, 404: throw PlanFailure("Check this API project's access to GPT-6.3 Astra.")
                case 429: throw PlanFailure("Check the API project's usage or billing limits, or try later.")
                default: throw PlanFailure("OpenAI could not finish this audio request (HTTP \(status)).")
                }
            }
            throw PlanFailure("OpenAI returned HTTP \(status). Check this account’s plan access and usage.")
        }
        var result = Data()
        for try await byte in bytes {
            guard result.count < 4_194_304 else { throw PlanFailure("The response was too large.") }
            result.append(byte)
        }
        try Task.checkCancellation()
        return (result, http)
    }
    private func object(_ bytes: Data) throws -> [String: Any] {
        guard let object = try JSONSerialization.jsonObject(with: bytes) as? [String: Any] else { throw PlanFailure("Unrecognized response.") }
        return object
    }
    private func exchange(_ fields: [String: String], profile: Profile, nonce: String?) async throws -> Profile {
        let (raw, _) = try await call(Self.issuer + "/api/accounts/oauth/token", form: fields)
        let r = try object(raw)
        let scope = r["scope"] as? String ?? (nonce == nil ? profile.scope : nil)
        guard let scope = scope else { throw PlanFailure("OpenAI did not return account permissions.") }
        var next = profile
        if let jwt = r["id_token"] as? String {
            let (rawKeys, _) = try await call(Self.issuer + "/.well-known/jwks.json")
            let keys = try object(rawKeys)["keys"] as? [[String: Any]] ?? []
            let claims = try PlanIdentity.validate(token: jwt, keys: keys, client: profile.client, nonce: nonce, subject: profile.subject)
            if let e = profile.email, let incoming = claims["email"] as? String, incoming.caseInsensitiveCompare(e) != .orderedSame {
                throw PlanFailure("The selected account changed. Choose the original account.")
            }
            next.subject = claims["sub"] as? String; next.email = claims["email"] as? String ?? next.email; next.idToken = jwt
        } else if nonce != nil { throw PlanFailure("No verified identity was returned.") }
        next.scope = scope
        next.access = r["access_token"] as? String
        if next.access != nil || scope.contains("chatgpt.tokens.use.direct") || nonce == nil {
            guard let access = next.access, !access.isEmpty, (r["token_type"] as? String)?.lowercased() == "bearer",
                  let expires = r["expires_in"] as? Double, expires > 0 else { throw PlanFailure("Missing access credentials. Reconnect this account.") }
            next.expiry = Date().timeIntervalSince1970 + expires
        }
        next.refresh = r["refresh_token"] as? String ?? (nonce == nil ? profile.refresh : nil)
        if scope.split(separator: " ").contains("offline_access"), next.refresh?.isEmpty != false {
            throw PlanFailure("Missing renewal credentials. Reconnect this account.")
        }
        return next
    }

    private func login(index: Int, consent: Bool) async throws {
        guard var accounts = db, let presenter = presenter, index == -1 || accounts.profiles.indices.contains(index) else {
            throw PlanFailure("Select an available account.")
        }
        var profile = index < 0 ? nil : accounts.profiles[index]
        let flow = LoopbackSignIn()
        attempt = flow
        defer { if attempt === flow { attempt = nil } }
        var fields = ["response_type": "code", "resource": Self.api,
                      "scope": "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
                      "ext_agent_host_id": accounts.host, "client_id": profile?.client ?? "dynamic_agent_client"]
        fields["agent_name_hint"] = profile == nil ? appName : nil
        fields["login_hint"] = profile?.email; fields["id_token_hint"] = profile?.idToken
        if consent, profile != nil { fields["prompt"] = "consent" }
        let result = try await flow.authorize(presenter: presenter, query: fields)
        try Task.checkCancellation()
        guard result["error"] == nil, let code = result["code"], !code.isEmpty else { throw PlanFailure("ChatGPT sign-in was canceled or declined.") }
        let client = result["client_id"] ?? profile?.client
        guard let client = client, !client.isEmpty, client.count < 513, client != "dynamic_agent_client",
              profile == nil || profile?.client == client else { throw PlanFailure("Unrecognized app registration.") }
        var slot = index
        if profile == nil {
            slot = accounts.profiles.firstIndex { $0.client == client } ?? accounts.profiles.count
            if accounts.profiles.indices.contains(slot) {
                guard accounts.profiles[slot].subject == nil else { throw PlanFailure("Select the existing account to reconnect.") }
                profile = accounts.profiles[slot]
            } else { profile = Profile(client: client); accounts.profiles.append(profile!) }
            if accounts.selected < 0 { accounts.selected = slot }
            try store(accounts)
        }
        let updated = try await exchange(["grant_type": "authorization_code", "client_id": client, "code": code,
                                          "code_verifier": flow.verifier, "redirect_uri": flow.redirect, "resource": Self.api],
                                         profile: profile!, nonce: flow.nonce)
        try Task.checkCancellation()
        accounts.profiles[slot] = updated
        if accounts.selected < 0 || accounts.profiles[accounts.selected].subject == nil { accounts.selected = slot }
        try store(accounts)
        textModels = []
    }
    private func access() async throws -> String {
        guard var accounts = db, accounts.profiles.indices.contains(accounts.selected) else { throw PlanFailure("Connect a ChatGPT account first.") }
        var p = accounts.profiles[accounts.selected]
        guard p.connected else { throw PlanFailure("Enable ChatGPT plan access for this account.") }
        if p.expiry ?? 0 < Date().timeIntervalSince1970 + 60 {
            guard let refresh = p.refresh else { throw PlanFailure("Reconnect this account.") }
            p = try await exchange(["grant_type": "refresh_token", "client_id": p.client, "refresh_token": refresh, "resource": Self.api], profile: p, nonce: nil)
            try Task.checkCancellation()
            accounts.profiles[accounts.selected] = p; try store(accounts)
        }
        guard p.connected, let token = p.access else { throw PlanFailure("Reconnect this account.") }
        return token
    }
    private func discover(image: Bool) async throws -> [[String: String]] {
        let (bytes, _) = try await call(Self.api + "/models", access: try await access())
        let json = try object(bytes)
        let entries = (json["models"] ?? json["data"]) as? [[String: Any]] ?? []
        let found: [[String: String]] = entries.compactMap { m in
            guard (m["visibility"] as? String ?? "list") == "list", let slug = (m["slug"] ?? m["id"]) as? String, !slug.isEmpty else { return nil }
            if let modes = m["input_modalities"] as? [String], !modes.isEmpty {
                guard modes.contains(image ? "image" : "text") else { return nil }
            } else if json["data"] != nil {
                guard slug.hasPrefix("gpt-"), !["audio","transcrib","image","realtime","tts","search","instruct"].contains(where: slug.contains) else { return nil }
            }
            return ["slug": slug, "display": m["display_name"] as? String ?? slug]
        }
        if found.isEmpty { throw PlanFailure("No compatible models were available.") }
        return found
    }

    private func response(model: String, instructions: String, content: Any, audioKey: String? = nil, effort: String? = nil) async throws -> (String, [String: Any]) {
        var request: [String: Any] = ["model": model, "instructions": instructions, "store": false, "stream": true,
                                      "input": [["role": "user", "content": content]]]
        SmartEffort.add(effort, to: &request)
        let token: String
        if let audioKey = audioKey { token = audioKey }
        else { token = try await access() }
        let (raw, http) = try await call(Self.api + "/responses", access: token, json: request, audio: audioKey != nil)
        var deltas = ""
        let chunks = String(decoding: raw, as: UTF8.self).replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n\n")
        for chunk in chunks {
            let value = chunk.components(separatedBy: "\n").filter { $0.hasPrefix("data:") }.map { $0.dropFirst(5).trimmingCharacters(in: .whitespaces) }.joined(separator: "\n")
            if value.isEmpty || value == "[DONE]" { continue }
            let event = try object(Data(value.utf8))
            switch event["type"] as? String {
            case "response.output_text.delta": deltas += event["delta"] as? String ?? ""
            case "response.failed", "response.incomplete", "error": throw PlanFailure("ChatGPT did not complete the request.")
            case "response.completed":
                guard let result = event["response"] as? [String: Any], result["status"] as? String == "completed" else {
                    throw PlanFailure("The model did not complete the request.")
                }
                let text = (result["output"] as? [[String: Any]])?.filter { $0["type"] as? String == "message" && $0["role"] as? String == "assistant" }
                    .flatMap { $0["content"] as? [[String: Any]] ?? [] }.filter { $0["type"] as? String == "output_text" }
                    .compactMap { $0["text"] as? String }.joined() ?? deltas
                guard !text.isEmpty, text.utf8.count <= 264000 else { throw PlanFailure("No usable reply was returned.") }
                var receipt: [String: Any] = ["model": model, "completedAt": Int(Date().timeIntervalSince1970 * 1000)]
                let usage = result["usage"] as? [String: Any]
                for key in ["input_tokens", "output_tokens", "total_tokens"] { receipt[key] = usage?[key] as? Int }
                receipt["requestId"] = http.value(forHTTPHeaderField: "x-request-id")
                return (text, receipt)
            default: break
            }
        }
        throw PlanFailure("The request was interrupted.")
    }
    private static func inlineAudio(_ value: String) -> Bool {
        guard value.utf8.count <= 12 * 1024 * 1024,
              let mime = ["wav", "mpeg", "mp4", "ogg", "webm"].first(where: { value.hasPrefix("data:audio/\($0);base64,") })
        else { return false }
        let base64 = value.dropFirst("data:audio/\(mime);base64,".utf8.count)
        return !base64.isEmpty && base64.utf8.count % 4 == 0 && Data(base64Encoded: String(base64)) != nil
    }
    private func run(_ op: String, _ data: [String: Any]) async throws -> String? {
        guard var accounts = db else { throw PlanFailure("Saved accounts are unavailable.") }
        switch op {
        case "apiConnect":
            guard let key = (data["key"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
                  key.utf8.count <= 512, key.range(of: "^sk-[A-Za-z0-9_-]{16,509}$", options: .regularExpression) != nil
            else { throw PlanFailure("Enter your OpenAI API key. It starts with sk-.") }
            accounts.audioApiKey = key
            try store(accounts)
        case "apiDisconnect":
            accounts.audioApiKey = nil
            try store(accounts)
        case "apiReview", "apiRender":
            // Audio inputs require the user's separate, billable API account.
            // Never fall back to a selected OAuth profile for this request.
            guard let key = accounts.audioApiKey else { throw PlanFailure("Connect your OpenAI API key first.") }
            guard let instructions = data["instructions"] as? String, let input = data["input"] as? String,
                  !instructions.isEmpty, !input.isEmpty, instructions.utf16.count <= 49000,
                  input.utf16.count <= 74000 else { throw PlanFailure("Try a shorter request.") }
            guard let url = data["audioUrl"] as? String else { throw PlanFailure("Missing audio recording.") }
            let effort = try SmartEffort.read(data["effort"])
            if op == "apiRender" {
                let transport = session
                let editor = AudioRender(key: key) { request, limit in
                    try await AudioRender.receive(request, limit: limit, using: transport)
                }
                return try await editor.render(url, instructions: instructions, input: input, effort: effort)
            }
            guard Self.inlineAudio(url) else { throw PlanFailure("Choose a shorter recording in WAV, MP3, M4A, Ogg or WebM format.") }
            let content = [["type": "input_audio", "audio_url": url], ["type": "input_text", "text": input]]
            return try await response(model: "gpt-6.3-astra", instructions: instructions, content: content, audioKey: key, effort: effort).0
        case "login": try await login(index: data["index"] as? Int ?? -1, consent: data["consent"] as? Bool ?? false)
        case "usage":
            if let presenter = presenter {
                let label = accounts.profiles.indices.contains(accounts.selected) ? accounts.profiles[accounts.selected].email : nil
                let dialog = UIAlertController(title: "ChatGPT usage", message: "Check the account in ChatGPT before changing credits.\n" + (label ?? ""), preferredStyle: .alert)
                dialog.addAction(UIAlertAction(title: "Close", style: .cancel))
                dialog.addAction(UIAlertAction(title: "Open usage", style: .default) { _ in UIApplication.shared.open(URL(string: "https://chatgpt.com/settings/usage")!) })
                presenter.present(dialog, animated: true)
            }
        case "select":
            guard let index = data["index"] as? Int, accounts.profiles.indices.contains(index) else { throw PlanFailure("Select an available account.") }
            accounts.selected = index; try store(accounts); textModels = []
        case "signOut":
            guard accounts.profiles.indices.contains(accounts.selected) else { return nil }
            let p = accounts.profiles[accounts.selected]
            var cleared = Profile(client: p.client); cleared.email = p.email; cleared.subject = p.subject
            accounts.profiles[accounts.selected] = cleared; try store(accounts); textModels = []
            if let refresh = p.refresh {
                do { _ = try await call(Self.issuer + "/api/accounts/oauth/revoke", form: ["token": refresh, "token_type_hint": "refresh_token", "client_id": p.client]) }
                catch { throw PlanFailure("Signed out on this device. Check revocation in ChatGPT.") }
            }
        case "textModels": textModels = try await discover(image: false)
        case "review", "checkPlan":
            let requested = data["model"] as? String ?? ""
            if op == "review" {
                guard data["audioUrl"] == nil else { throw PlanFailure("For full recordings, connect an API key in Smart fix settings.") }
                let selected = accounts.selected
                guard accounts.profiles.indices.contains(selected), data["account"] as? Int == selected,
                      let email = data["email"] as? String,
                      (accounts.profiles[selected].email ?? "Account \(selected+1)") == email else {
                    throw PlanFailure("The active account changed. Reopen ChatGPT before sending.")
                }
            }
            if op == "checkPlan" { textModels = try await discover(image: false) }
            guard let model = textModels.first(where: { $0["slug"] == requested })?["slug"] else { throw PlanFailure("Reload models and choose one.") }
            if op == "checkPlan" {
                let challenge = "CHECK-" + UUID().uuidString.prefix(8)
                var (reply, receipt) = try await response(model: model, instructions: "Echo the user’s code exactly.", content: challenge)
                guard reply.trimmingCharacters(in: .whitespacesAndNewlines) == challenge else { throw PlanFailure("The response did not match the test code.") }
                receipt["matched"] = true
                return String(decoding: try JSONSerialization.data(withJSONObject: receipt), as: UTF8.self)
            }
            guard let instructions = data["instructions"] as? String, let input = data["input"] as? String,
                  !instructions.isEmpty, !input.isEmpty, instructions.count <= 49000,
                  input.count <= 74000 else { throw PlanFailure("Try a shorter request.") }
            let effort = try SmartEffort.read(data["effort"])
            return try await response(model: model, instructions: instructions, content: input, effort: effort).0
        default: throw PlanFailure("Unsupported agent operation.")
        }
        return nil
    }
}
