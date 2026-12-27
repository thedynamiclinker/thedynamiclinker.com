// Rendering uses the user's separate API credential. The model writes audio
// in a fresh remote container. Only the completed WAV returns to the app.
import Foundation

struct RenderFailure: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

typealias RenderProgress = @MainActor @Sendable (String, String) -> Void

enum SmartEffort {
    static func read(_ value: Any?) throws -> String {
        guard let raw = value else { return "max" }
        guard let choice = raw as? String, ["low", "medium", "high", "xhigh", "max"].contains(choice)
        else { throw RenderFailure("Choose a reasoning level in Smart fix settings.") }
        return choice
    }
}

struct AudioRender: Sendable {
    let key: String
    let exchange: @Sendable (URLRequest, Int) async throws -> Data
    private static let root = "https://api.openai.com/v1"
    private static let prefix = "data:audio/wav;base64,"
    private static let sourceTypes = ["wav", "mpeg", "mp4", "ogg", "webm"]
    private static let inputLimit = 40 * 1024 * 1024
    private static let wavLimit = 24 * 1024 * 1024
    private static let transferTimeout: TimeInterval = 180

    // The session's PlanSession delegate rejects all redirects. Bound both
    // Content-Length and the actual bytes even on compressed responses.
    static func receive(_ request: URLRequest, limit: Int, using session: URLSession) async throws -> Data {
        let (bytes, response) = try await session.bytes(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        switch code {
        case 200...299: break
        case 413: throw RenderFailure("OpenAI could not accept a recording this large. Choose a shorter clip.")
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

    // Preserve the original bytes and MIME type for both model input and
    // the code interpreter. The latter accepts a base64 text attachment.
    private static func source(_ audio: String) throws -> Substring {
        guard audio.utf8.count <= inputLimit else {
            throw RenderFailure("The full recording is too large to send. Choose a shorter clip.")
        }
        guard let type = sourceTypes.first(where: { audio.hasPrefix("data:audio/\($0);base64,") }) else {
            throw RenderFailure("Choose a WAV, MP3, M4A, Ogg or WebM recording.")
        }
        let encoded = audio.dropFirst("data:audio/\(type);base64,".count)
        // Do not allocate another full base64 string and up to 30 MiB of
        // decoded audio just to validate the attachment. Check the ASCII
        // envelope and bounded header before creating a billable workspace.
        let bytes = encoded.utf8
        let padding = encoded.hasSuffix("==") ? 2 : (encoded.hasSuffix("=") ? 1 : 0)
        let invalid = RenderFailure("The recording could not be read. Try importing it again.")
        guard !bytes.isEmpty, bytes.count % 4 == 0,
              bytes.dropLast(padding).allSatisfy({ c in
                  (65...90).contains(c) || (97...122).contains(c) || (48...57).contains(c) || c == 43 || c == 47
              }) else { throw invalid }
        if type == "wav" {
            guard let header = Data(base64Encoded: String(encoded.prefix(64))), waveHeader(header) else { throw invalid }
        }
        return encoded
    }

    private static func waveHeader(_ data: Data) -> Bool {
        data.count > 44 && data.prefix(4).elementsEqual("RIFF".utf8) && data[8..<12].elementsEqual("WAVE".utf8)
    }

    // A header alone is insufficient. Require an actual format and a complete,
    // nonempty audio chunk. The WebView decodes this file before saving it.
    private static func isWave(_ data: Data) -> Bool {
        guard waveHeader(data) else { return false }
        func length(_ offset: Int) -> Int {
            var n = 0
            for i in 0..<4 { n |= Int(data[offset + i]) << (8 * i) }
            return n
        }
        let end = length(4) + 8
        guard end <= data.count else { return false }
        var i = 12
        var format = false
        while i + 8 <= end {
            let tag = data[i..<(i + 4)]
            let count = length(i + 4)
            i += 8
            guard count <= end - i else { return false }
            if tag.elementsEqual("fmt ".utf8) { format = count >= 16 }
            if tag.elementsEqual("data".utf8) { return format && count > 0 }
            i += count + count % 2
        }
        return false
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
        let tail = "\r\n--\(boundary)--\r\n"
        body.reserveCapacity(body.count + encoded.utf8.count + tail.utf8.count)
        body.append(contentsOf: encoded.utf8)
        body.append(contentsOf: tail.utf8)
        let uploaded = try await send("POST", "/containers/\(container)/files", body: body,
                                      type: "multipart/form-data; boundary=" + boundary, timeout: Self.transferTimeout)
        let file = try json(uploaded)
        guard file["container_id"] as? String == container else {
            throw RenderFailure("Could not verify the recording upload.")
        }
        return try id(file["id"], prefixes: ["cfile_"])
    }

    private func process(_ container: String, audio: String, input: String,
                         instructions: String, effort: String) async throws {
        let content = [["type": "input_audio", "audio_url": audio], ["type": "input_text", "text": input]]
        let tool = ["type": "code_interpreter", "container": container]
        let request: [String: Any] = [
            "model": "gpt-6.3-astra", "store": false, "tools": [tool], "tool_choice": "required",
            "instructions": instructions, "reasoning": ["effort": effort],
            "input": [["role": "user", "content": content]]
        ]
        let body = try JSONSerialization.data(withJSONObject: request, options: .withoutEscapingSlashes)
        let result = try await send("POST", "/responses", body: body, limit: 4_194_304, timeout: 600)
        guard try json(result)["status"] as? String == "completed" else {
            throw RenderFailure("The remote editor could not finish. Try a simpler edit or a shorter clip.")
        }
    }

    private func download(_ container: String, excluding uploadID: String) async throws -> String {
        let endpoint = "/containers/\(container)/files"
        let list = try await send("GET", endpoint + "?limit=100")
        let files = try json(list)["data"] as? [[String: Any]] ?? []
        let candidates = files.filter { item in
            guard item["container_id"] as? String == container,
                  item["source"] as? String == "assistant",
                  let identifier = item["id"] as? String, identifier != uploadID,
                  let path = item["path"] as? String else { return false }
            return path.lowercased().hasSuffix(".wav")
        }
        let preferred = candidates.first { item in
            (item["path"] as? String)?.lowercased().split(separator: "/").last == "edited.wav"
        }
        guard let file = preferred ?? candidates.first else {
            throw RenderFailure("OpenAI returned no edited WAV. Your original is safe.")
        }
        let fileID = try id(file["id"], prefixes: ["cfile_"])
        if let size = file["bytes"] as? Int, size > Self.wavLimit {
            throw RenderFailure("The edited WAV exceeded 24 MiB. Try a shorter edit.")
        }
        let wav = try await send("GET", endpoint + "/" + fileID + "/content", limit: Self.wavLimit, timeout: Self.transferTimeout)
        guard Self.isWave(wav) else { throw RenderFailure("The returned file is not a readable WAV.") }
        // A full-size result expands to 32 MiB. Build the data URL once and
        // keep any temporary base64 strings small (blocks are multiples of 3).
        var output = Self.prefix
        output.reserveCapacity(Self.prefix.utf8.count + (wav.count + 2) / 3 * 4)
        let block = 3 * 32_768
        for offset in stride(from: 0, to: wav.count, by: block) {
            try Task.checkCancellation()
            output.append(wav[offset..<min(offset + block, wav.count)].base64EncodedString())
        }
        return output
    }

    func render(_ audio: String, instructions: String, input: String, effort: String,
                progress: RenderProgress) async throws -> String {
        let encoded = try Self.source(audio)
        try Task.checkCancellation()
        await progress("Workspace", "Preparing a temporary audio workspace…")
        // Finish receiving the ID if canceled during creation, so even an
        // empty container can be removed. No user content is sent in create.
        let container = try await Task.detached { try await self.create() }.value
        let outcome: Result<String, Error>
        do {
            try Task.checkCancellation()
            await progress("Upload", "Sending your recording to OpenAI…")
            let sourceID = try await upload(encoded, container: container)
            try Task.checkCancellation()
            await progress("Render", "Recording uploaded. Making your edit…")
            try await process(container, audio: audio, input: input, instructions: instructions, effort: effort)
            try Task.checkCancellation()
            await progress("Download", "Getting the finished audio…")
            let edited = try await download(container, excluding: sourceID)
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
