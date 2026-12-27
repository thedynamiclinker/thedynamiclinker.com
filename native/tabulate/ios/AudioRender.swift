// Rendering uses the user's separate API credential. The model writes audio
// in a fresh remote container. Only the completed WAV returns to the app.
import Foundation

struct RenderFailure: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

enum SmartEffort {
    static func read(_ value: Any?) throws -> String? {
        guard let raw = value else { return nil }
        guard let choice = raw as? String, ["low", "medium", "high", "xhigh", "max"].contains(choice)
        else { throw RenderFailure("Choose a reasoning level in Smart fix settings.") }
        return choice
    }
    static func add(_ choice: String?, to request: inout [String: Any]) {
        if let choice = choice { request["reasoning"] = ["effort": choice] }
    }
}

struct AudioRender: Sendable {
    let key: String
    let exchange: @Sendable (URLRequest, Int) async throws -> Data
    private static let root = "https://api.openai.com/v1"
    private static let prefix = "data:audio/wav;base64,"
    private static let wavLimit = 8 * 1024 * 1024

    // The session's PlanSession delegate rejects all redirects. Bound both
    // Content-Length and the actual bytes even on compressed responses.
    static func receive(_ request: URLRequest, limit: Int, using session: URLSession) async throws -> Data {
        let (bytes, response) = try await session.bytes(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        switch code {
        case 200...299: break
        case 401: throw RenderFailure("Check your OpenAI API key in Smart fix settings.")
        case 403, 404: throw RenderFailure("Check API access to GPT-6.3 Astra, containers and Code Interpreter.")
        case 429: throw RenderFailure("Check the API project's usage or billing limits, or try later.")
        default: throw RenderFailure("The remote audio editor could not complete this step (HTTP \(code)).")
        }
        let tooLarge = RenderFailure("The remote result is too large. Try a shorter edit.")
        guard response.expectedContentLength <= Int64(limit) else { throw tooLarge }
        var result = Data()
        if response.expectedContentLength > 0 { result.reserveCapacity(Int(response.expectedContentLength)) }
        for try await byte in bytes {
            guard result.count < limit else { throw tooLarge }
            result.append(byte)
        }
        return result
    }

    private func send(_ method: String, _ path: String, body: Data? = nil,
                      type: String = "application/json", limit: Int = 1_048_576,
                      timeout: TimeInterval = 30) async throws -> Data {
        try Task.checkCancellation()
        guard let url = URL(string: Self.root + path), url.host == "api.openai.com",
              url.scheme == "https", url.path.hasPrefix("/v1/") else {
            throw RenderFailure("Invalid remote edit address.")
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        request.httpMethod = method
        request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        request.setValue(path.hasSuffix("/content") ? "application/octet-stream" : "application/json",
                         forHTTPHeaderField: "Accept")
        if let body = body {
            request.httpBody = body
            request.setValue(type, forHTTPHeaderField: "Content-Type")
        }
        do {
            let data = try await exchange(request, limit)
            guard data.count <= limit else { throw RenderFailure("The remote result is too large. Try a shorter edit.") }
            return data
        } catch let error as URLError where error.code == .timedOut {
            throw RenderFailure("The remote edit timed out. Try a shorter clip.")
        }
    }

    private func json(_ data: Data) throws -> [String: Any] {
        guard let result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            throw RenderFailure("The remote editor returned an unreadable response.")
        }
        return result
    }

    private func id(_ raw: Any?, prefixes: [String]) throws -> String {
        guard let value = raw as? String, value.utf8.count <= 192,
              prefixes.contains(where: { value.hasPrefix($0) && value.utf8.count > $0.utf8.count }),
              value.utf8.allSatisfy({ c in
                  (48...57).contains(c) || (65...90).contains(c) || (97...122).contains(c) || c == 95 || c == 45
              }) else { throw RenderFailure("The remote editor returned an invalid file or project identifier.") }
        return value
    }

    private static func isWave(_ data: Data) -> Bool {
        data.count > 44 && data.prefix(4).elementsEqual("RIFF".utf8) && data[8..<12].elementsEqual("WAVE".utf8)
    }

    private func create() async throws -> String {
        let fields: [String: Any] = ["name": "Tabulate", "memory_limit": "1g",
                                     "expires_after": ["anchor": "last_active_at", "minutes": 20],
                                     "network_policy": ["type": "disabled"]]
        let body = try JSONSerialization.data(withJSONObject: fields)
        let response = try await send("POST", "/containers", body: body, timeout: 20)
        return try id(json(response)["id"], prefixes: ["cntr_", "container_"])
    }

    private func upload(_ encoded: Substring, container: String) async throws -> String {
        let boundary = "Tabulate-" + UUID().uuidString
        var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"recording.txt\"\r\nContent-Type: text/plain\r\n\r\n".utf8)
        body.append(contentsOf: encoded.utf8)
        body.append(contentsOf: "\r\n--\(boundary)--\r\n".utf8)
        let uploaded = try await send("POST", "/containers/\(container)/files", body: body,
                                      type: "multipart/form-data; boundary=" + boundary, timeout: 90)
        let file = try json(uploaded)
        guard file["container_id"] as? String == container, let path = file["path"] as? String,
              path.utf8.count <= 320, path.hasPrefix("/mnt/data/"), path.hasSuffix("recording.txt"),
              path.range(of: #"^/mnt/data/[a-zA-Z0-9_-]*recording\.txt\z"#, options: .regularExpression) != nil
        else { throw RenderFailure("The remote editor could not locate your uploaded recording.") }
        return path
    }

    private func process(_ container: String, path: String, input: String,
                         instructions: String, effort: String?) async throws {
        let tool = ["type": "code_interpreter", "container": container]
        var request: [String: Any] = [
            "model": "gpt-6.3-astra", "store": false, "tools": [tool], "tool_choice": "required",
            "instructions": instructions + "\nThe uploaded base64 WAV is at \(path). Write the final WAV to /mnt/data/edited.wav.",
            "input": input
        ]
        SmartEffort.add(effort, to: &request)
        let body = try JSONSerialization.data(withJSONObject: request)
        let result = try await send("POST", "/responses", body: body, limit: 4_194_304, timeout: 600)
        guard try json(result)["status"] as? String == "completed" else {
            throw RenderFailure("The remote editor could not finish. Try a simpler edit or a shorter clip.")
        }
    }

    private func download(_ container: String) async throws -> String {
        let endpoint = "/containers/\(container)/files"
        let list = try await send("GET", endpoint + "?limit=100")
        let files = try json(list)["data"] as? [[String: Any]] ?? []
        guard let file = files.first(where: { item in
            guard item["container_id"] as? String == container,
                  item["source"] as? String == "assistant",
                  let path = item["path"] as? String else { return false }
            return path.components(separatedBy: "/").last == "edited.wav"
        }) else { throw RenderFailure("The remote editor returned no edited WAV. Your original is safe.") }
        let fileID = try id(file["id"], prefixes: ["cfile_", "file_"])
        if let size = file["bytes"] as? Int, size > Self.wavLimit {
            throw RenderFailure("The edited WAV exceeded 8 MiB. Try a shorter edit.")
        }
        let wav = try await send("GET", endpoint + "/" + fileID + "/content", limit: Self.wavLimit, timeout: 90)
        guard Self.isWave(wav) else { throw RenderFailure("The returned file is not a readable WAV.") }
        return Self.prefix + wav.base64EncodedString()
    }

    func render(_ audio: String, instructions: String, input: String, effort: String?) async throws -> String {
        guard audio.utf8.count <= 12 * 1024 * 1024, audio.hasPrefix(Self.prefix) else {
            throw RenderFailure("Choose a shorter WAV for remote editing.")
        }
        let encoded = audio.dropFirst(Self.prefix.count)
        guard let wave = Data(base64Encoded: String(encoded)), Self.isWave(wave) else {
            throw RenderFailure("Could not prepare a WAV for remote editing.")
        }
        try Task.checkCancellation()
        // Finish receiving the ID if canceled during creation, so even an
        // empty container can be removed. No user content is sent in create.
        let container = try await Task.detached { try await self.create() }.value
        let outcome: Result<String, Error>
        do {
            try Task.checkCancellation()
            let path = try await upload(encoded, container: container)
            try await process(container, path: path, input: input, instructions: instructions, effort: effort)
            let edited = try await download(container)
            outcome = .success(edited)
        } catch {
            outcome = .failure(error)
        }
        // Cleanup runs independently of the canceled network operation.
        // A short inactivity expiry covers app termination or lost connectivity.
        await Task.detached(priority: .utility) {
            _ = try? await self.send("DELETE", "/containers/" + container, timeout: 8)
        }.value
        try Task.checkCancellation()
        return try outcome.get()
    }
}
