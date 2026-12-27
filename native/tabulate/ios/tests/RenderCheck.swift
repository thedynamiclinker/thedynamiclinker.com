// Offline transport contract. No API account, live network, or device required.
import Foundation

private let wav = Data(base64Encoded: "UklGRiwAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQgAAAAAAQIDBAUGBw==")!
private let edited = Data(base64Encoded: "UklGRiwAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQgAAAAHBgUEAwIBAA==")!
private let endpoint = "https://api.openai.com/v1"
private let account = "local-fixture"
private let instructions = "Use the uploaded recording and create edited.wav."
private let input = "  Stretch to 20s. Make it sound like a tuba on the moon.\nKeep my timing — 谢谢!  "

@MainActor
private final class Progress {
    var stages: [String] = []
}

private actor Fixture {
    let scenario: String
    let audio: String
    let effort: String
    var actions: [String] = []
    init(_ scenario: String, audio: String, effort: String) {
        self.scenario = scenario
        self.audio = audio
        self.effort = effort
    }
    func verified() -> Bool {
        guard actions.first == "POST /containers", actions.last == "DELETE /containers/cntr_check" else { return false }
        switch scenario {
        case "invalidUpload": return actions.count == 3
        case "cancel", "incomplete": return actions.count == 4
        case "traversal", "oversize", "missing": return actions.count == 5
        default: return actions.count == 6
        }
    }

    func send(_ request: URLRequest, limit: Int) throws -> Data {
        guard let url = request.url, let method = request.httpMethod else { fatalError("Missing endpoint") }
        precondition(url.absoluteString.hasPrefix(endpoint + "/"))
        precondition(request.value(forHTTPHeaderField: "Authorization") == "Bearer " + account)
        let action = method + " " + String(url.path.dropFirst(3))
        actions.append(action)
        let body = request.httpBody ?? Data()
        precondition(body.range(of: Data(account.utf8)) == nil)
        func object() throws -> [String: Any] {
            return try JSONSerialization.jsonObject(with: body) as! [String: Any]
        }
        switch action {
        case "POST /containers":
            let params = try object()
            precondition(params["memory_limit"] as? String == "1g")
            precondition((params["expires_after"] as? [String: Any])?["minutes"] as? Int == 20)
            precondition((params["network_policy"] as? [String: String])?["type"] == "disabled")
            return Data(#"{"id":"cntr_check"}"#.utf8)
        case "POST /containers/cntr_check/files":
            precondition(request.timeoutInterval >= 180)
            if scenario == "large" {
                precondition(body.count > 40 * 1024 * 1024)
                return Data(#"{"container_id":"cntr_check","id":"cfile_source"}"#.utf8)
            }
            let multipart = String(decoding: body, as: UTF8.self)
            precondition(multipart.contains("filename=\"recording.txt\""))
            precondition(multipart.contains("text/plain\r\n\r\n" + String(audio.split(separator: ",")[1]) + "\r\n"))
            precondition(!multipart.contains("data:audio/"))
            if scenario == "invalidUpload" { return Data(#"{"container_id":"cntr_wrong","id":"cfile_source"}"#.utf8) }
            return Data(#"{"container_id":"cntr_check","id":"cfile_source","path":"/mnt/data/abc-recording.txt"}"#.utf8)
        case "POST /responses":
            let params = try object()
            precondition(params["store"] as? Bool == false)
            precondition(params["model"] as? String == "gpt-6.3-astra")
            let messages = params["input"] as! [[String: Any]]
            precondition(messages.count == 1 && messages[0]["role"] as? String == "user")
            let content = messages[0]["content"] as! [[String: String]]
            precondition(content == [["type": "input_audio", "audio_url": audio], ["type": "input_text", "text": input]])
            precondition(params["instructions"] as? String == instructions)
            precondition((params["reasoning"] as? [String: String])?["effort"] == effort)
            precondition(params["tool_choice"] as? String == "required")
            precondition((params["tools"] as? [[String: String]]) == [["type":"code_interpreter","container":"cntr_check"]])
            if scenario == "cancel" {
                withUnsafeCurrentTask { task in task?.cancel() }
                try Task.checkCancellation()
            }
            if scenario == "incomplete" { return Data(#"{"status":"incomplete"}"#.utf8) }
            return Data(#"{"status":"completed"}"#.utf8)
        case "GET /containers/cntr_check/files":
            let id = scenario == "traversal" ? "cfile_../x" : "cfile_result"
            let size = scenario == "oversize" ? 25_165_825 : (scenario == "large" ? 25_165_824 : edited.count)
            var files: [[String: Any]] = [
                ["container_id":"cntr_check","path":"edited.wav","source":"user","id":"cfile_untrusted"],
                ["container_id":"cntr_wrong","path":"edited.wav","source":"assistant","id":"cfile_untrusted"],
                ["container_id":"cntr_check","path":"edited.wav","source":"assistant","id":"cfile_source"],
                ["container_id":"cntr_check","path":"edited.txt","source":"assistant","id":"cfile_untrusted"]
            ]
            if scenario != "missing" {
                if scenario != "alternate" {
                    files.append(["container_id":"cntr_check","path":"preview.wav","source":"assistant","id":"cfile_untrusted"])
                }
                let name = scenario == "alternate" ? "My mix.WAV" : "edited.wav"
                files.append(["container_id":"cntr_check","path":"/mnt/data/" + name,"source":"assistant","id":id,"bytes":size])
            }
            return try JSONSerialization.data(withJSONObject: ["data": files])
        case "GET /containers/cntr_check/files/cfile_result/content":
            precondition(limit == 25_165_824 && request.timeoutInterval >= 180)
            if scenario == "large" {
                var full = edited
                full.append(Data(count: limit - full.count))
                for offset in [4, 40] {
                    var length = UInt32(limit - offset - 4).littleEndian
                    withUnsafeBytes(of: &length) { bytes in
                        full.replaceSubrange(offset..<(offset + 4), with: bytes)
                    }
                }
                return full
            }
            if scenario == "largeBody" { return Data(count: limit + 1) }
            if scenario == "broken" { return Data("not audio".utf8) }
            if scenario == "truncated" { return Data(edited.dropLast(2)) }
            return edited
        case "DELETE /containers/cntr_check":
            precondition(!Task.isCancelled)
            precondition(request.timeoutInterval <= 8)
            return Data()
        default: fatalError("Unexpected endpoint")
        }
    }
}

@main
struct RenderCheck {
    @MainActor static func main() async throws {
        let defaultEffort = try SmartEffort.read(nil)
        precondition(defaultEffort == "max")
        for choice in ["low", "medium", "high", "xhigh", "max"] {
            let requested = try SmartEffort.read(choice)
            precondition(requested == choice)
        }
        do {
            _ = try SmartEffort.read("unknown")
            fatalError("Unexpected reasoning effort")
        } catch is RenderFailure {}
        let offline = AudioRender(key: account) { _, _ in fatalError("Uploaded invalid recording") }
        for invalid in ["", "data:audio/wav;base64,AAAA", "data:audio/ogg;base64,@@@@",
                        "data:audio/ogg;base64,A=AA", "data:audio/mpeg;base64,A===",
                        "data:audio/ogg;base64,A", "https://example.com/audio.wav",
                        "data:audio/webm;base64," + String(repeating: "A", count: 40 * 1024 * 1024)] {
            do {
                _ = try await offline.render(invalid, instructions: instructions, input: input, effort: defaultEffort) { _, _ in
                    fatalError("Unexpected progress")
                }
                fatalError("Accepted invalid recording")
            } catch is RenderFailure {}
        }
        let failure = ["invalidUpload", "broken", "truncated", "traversal", "oversize", "largeBody", "cancel", "incomplete", "missing"]
        for scenario in ["ok", "alternate", "mpeg", "mp4", "ogg", "webm", "large"] + failure {
            // Arbitrary binary bytes stand in for compressed recordings. No
            // transcoding is allowed to change their MIME type or contents.
            let compressed = ["mpeg", "mp4", "ogg", "webm"].contains(scenario)
            let mime = compressed ? scenario : "wav"
            let audio = scenario == "large"
                ? "data:audio/webm;base64," + String(repeating: "A", count: 40 * 1024 * 1024 - 24)
                : "data:audio/" + mime + ";base64," + (compressed ? "AaFh9vc=" : wav.base64EncodedString())
            let effort = compressed ? "high" : defaultEffort
            let fixture = Fixture(scenario, audio: audio, effort: effort)
            let renderer = AudioRender(key: account) { req, limit in
                try await fixture.send(req, limit: limit)
            }
            let progress = Progress()
            let test = Task {
                try await renderer.render(audio, instructions: instructions, input: input, effort: effort) { stage, _ in
                    progress.stages.append(stage)
                }
            }
            do {
                let result = try await test.value
                precondition(!failure.contains(scenario))
                if scenario == "large" {
                    precondition(result.utf8.count == "data:audio/wav;base64,".utf8.count + 32 * 1024 * 1024)
                } else {
                    precondition(result == "data:audio/wav;base64," + edited.base64EncodedString())
                }
                precondition(progress.stages == ["Workspace", "Upload", "Render", "Download"])
            } catch is CancellationError {
                precondition(scenario == "cancel")
            } catch is RenderFailure {
                precondition(failure.contains(scenario) && scenario != "cancel")
            }
            let valid = await fixture.verified()
            precondition(valid)
        }
        print("iOS full audio, verbatim instructions, returned WAV, limits, cancellation and cleanup passed.")
    }
}
