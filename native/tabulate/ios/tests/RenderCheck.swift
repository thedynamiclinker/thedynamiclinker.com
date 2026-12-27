// Offline transport contract. No API account, live network, or device required.
import Foundation

private let wav = Data("RIFF0000WAVEfmt audio fixture with more than 44 bytes".utf8)
private let audio = "data:audio/wav;base64," + wav.base64EncodedString()
private let endpoint = "https://api.openai.com/v1"
private let account = "local-fixture"
private let input = "Make this melody sound like it is being played by a flute."

private actor Fixture {
    let scenario: String
    var actions: [String] = []
    init(_ scenario: String) { self.scenario = scenario }
    func verified() -> Bool {
        guard actions.first == "POST /containers", actions.last == "DELETE /containers/cntr_check" else { return false }
        return actions.count == (scenario == "ok" || scenario == "broken" ? 6 : scenario == "cancel" ? 4 : 5)
    }

    func send(_ request: URLRequest, limit: Int) throws -> Data {
        guard let url = request.url, let method = request.httpMethod else { fatalError("Missing endpoint") }
        precondition(url.absoluteString.hasPrefix(endpoint + "/"))
        precondition(request.value(forHTTPHeaderField: "Authorization") == "Bearer " + account)
        let action = method + " " + String(url.path.dropFirst(3))
        actions.append(action)
        let body = request.httpBody ?? Data()
        precondition(!String(decoding: body, as: UTF8.self).contains(account))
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
            let multipart = String(decoding: body, as: UTF8.self)
            precondition(multipart.contains("filename=\"recording.txt\""))
            precondition(multipart.contains("text/plain\r\n\r\n" + wav.base64EncodedString() + "\r\n"))
            precondition(!multipart.contains("data:audio/"))
            return Data(#"{"container_id":"cntr_check","path":"/mnt/data/abc-recording.txt"}"#.utf8)
        case "POST /responses":
            let params = try object()
            precondition(params["store"] as? Bool == false)
            precondition(params["model"] as? String == "gpt-6.3-astra")
            precondition(params["input"] as? String == input)
            precondition((params["instructions"] as? String)?.contains("/mnt/data/abc-recording.txt") == true)
            precondition((params["reasoning"] as? [String: String])?["effort"] == "max")
            precondition(params["tool_choice"] as? String == "required")
            precondition((params["tools"] as? [[String: String]]) == [["type":"code_interpreter","container":"cntr_check"]])
            if scenario == "cancel" {
                withUnsafeCurrentTask { task in task?.cancel() }
                try Task.checkCancellation()
            }
            return Data(#"{"status":"completed"}"#.utf8)
        case "GET /containers/cntr_check/files":
            let id = scenario == "traversal" ? "cfile_../x" : "cfile_result"
            let size = scenario == "oversize" ? 8_388_609 : wav.count
            let files: [[String: Any]] = [
                ["container_id":"cntr_check","path":"edited.wav","source":"user","id":"cfile_untrusted"],
                ["container_id":"cntr_wrong","path":"edited.wav","source":"assistant","id":"cfile_untrusted"],
                ["container_id":"cntr_check","path":"not-edited.wav","source":"assistant","id":"cfile_untrusted"],
                ["container_id":"cntr_check","path":"/mnt/data/edited.wav","source":"assistant","id":id,"bytes":size]
            ]
            return try JSONSerialization.data(withJSONObject: ["data": files])
        case "GET /containers/cntr_check/files/cfile_result/content":
            precondition(limit == 8_388_608)
            return scenario == "broken" ? Data("not audio".utf8) : wav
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
    static func main() async throws {
        var arguments: [String: Any] = [:]
        SmartEffort.add(try SmartEffort.read(nil), to: &arguments)
        precondition(arguments["reasoning"] == nil)
        for choice in ["low", "medium", "high", "xhigh", "max"] {
            let requested = try SmartEffort.read(choice)
            precondition(requested == choice)
        }
        do {
            _ = try SmartEffort.read("unknown")
            fatalError("Unexpected reasoning effort")
        } catch is RenderFailure {}
        for scenario in ["ok", "broken", "traversal", "oversize", "cancel"] {
            let fixture = Fixture(scenario)
            let renderer = AudioRender(key: account) { req, limit in
                try await fixture.send(req, limit: limit)
            }
            let test = Task {
                try await renderer.render(audio, instructions: "Process the recording.", input: input, effort: "max")
            }
            do {
                let result = try await test.value
                precondition(scenario == "ok" && result == audio)
            } catch is CancellationError {
                precondition(scenario == "cancel")
            } catch is RenderFailure {
                precondition(["oversize", "broken", "traversal"].contains(scenario))
            }
            let valid = await fixture.verified()
            precondition(valid)
        }
        print("iOS remote rendering contract, audio limits, reasoning levels and cleanup passed.")
    }
}
