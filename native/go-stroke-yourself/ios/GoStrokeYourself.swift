import Foundation
import SwiftUI
import WebKit
import AVFoundation

@main
struct GoStrokeYourself: App {
    var body: some Scene { WindowGroup { Home() } }
}

private struct Notice: Identifiable {
    let id = UUID()
    let title: String
    let message: String
    var downloads = false
    var draft: String?
}

private enum LaunchState { case opening, ready, failed }

private struct Home: View {
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var update: AppUpdate?
    @State private var lastCheck = Date.distantPast
    @State private var dismissed: String?
    @State private var notice: Notice?
    @State private var video: GuideVideo?
    @State private var state: LaunchState = .opening
    @State private var attempt = 0
    @State private var checking = false
    @State private var requested = false
    private let cream = Color(red: 1, green: 0.969, blue: 0.898)

    @MainActor private func check(_ manual: Bool) async {
        if manual { requested = true }
        guard !checking, manual || Date().timeIntervalSince(lastCheck) > 300 else { return }
        checking = true
        defer { checking = false; requested = false }
        if let current = update, current.expiry <= Date() { update = nil }
        do {
            let result = try await AppUpdate.check()
            guard !Task.isCancelled else { return }
            lastCheck = Date()
            if let offer = result {
                if requested || offer.build != dismissed {
                    update = offer
                    UIAccessibility.post(notification: .announcement, argument: "App update available")
                }
            } else {
                update = nil
                if requested { notice = Notice(title: "You’re up to date", message: "You have the latest app.") }
            }
        } catch AppUpdate.Problem.personalSigning {
            if requested {
                notice = Notice(title: "Personal signing", message: "Use the same signing app to install the latest download over this copy. Keep what you saved by leaving this app installed.", downloads: true)
            }
        } catch {
            if requested {
                notice = Notice(title: "Couldn’t check just now", message: "Try again when you’re online. Your saved items are still here.")
            }
        }
    }

    var body: some View {
        ZStack {
            cream.ignoresSafeArea()
            LocalView(onState: { [attempt] result in
                guard self.attempt == attempt else { return }
                if result == .failed && attempt == 0 {
                    self.attempt += 1
                    state = .opening
                } else {
                    state = result
                }
            }, onCheck: { Task { await check(true) } }, onNotice: { notice = $0 }, onVideo: { video = $0 })
            .id(attempt)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityHidden(state != .ready)
            if state != .ready {
                cream.ignoresSafeArea()
                VStack(spacing: 18) {
                    Text("Go Stroke Yourself").font(.largeTitle.bold())
                    if state == .opening {
                        ProgressView("Opening…")
                    } else {
                        Text("Something got stuck.")
                        Button("Try Again") {
                            state = .opening
                            attempt += 1
                        }.buttonStyle(.borderedProminent).controlSize(.large)
                    }
                }.foregroundStyle(.black).multilineTextAlignment(.center).padding()
            }
        }
        .preferredColorScheme(.light)
        .task(id: phase) {
            if phase == .active { await check(false) }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if let offer = update {
                VStack(spacing: 2) {
                    Text(offer.renewal ? "Renew this app" : "Update available · \(offer.version)")
                        .font(.headline)
                    HStack(spacing: 24) {
                        Button("Later") {
                            dismissed = offer.build
                            update = nil
                        }.frame(minHeight: 48)
                        Button("Install Update") {
                            guard offer.expiry > Date() else {
                                update = nil
                                Task { await check(true) }
                                return
                            }
                            openURL(offer.install) { success in
                                if !success {
                                    notice = Notice(title: "Couldn’t open the installer", message: "Use your private family link in Safari and choose Go Stroke Yourself. Keep the current app installed.", downloads: true)
                                }
                            }
                        }.buttonStyle(.borderedProminent).controlSize(.large)
                    }
                }.padding(.horizontal, 12).padding(.vertical, 6)
                 .frame(maxWidth: .infinity).background(.regularMaterial)
            } else if requested && checking {
                ProgressView("Checking for an update…").padding()
            }
        }
        .sheet(item: $video) { clip in
            VStack(spacing: 0) {
                HStack {
                    Button("Close") { video = nil }.frame(minHeight: 48)
                    Spacer()
                    Button("Open YouTube") {
                        video = nil
                        openURL(clip.watch)
                    }.frame(minHeight: 48)
                }.font(.headline).padding(.horizontal).background(cream)
                VideoView(clip: clip)
            }
        }
        .alert(item: $notice) { item in
            if let draft = item.draft {
                return Alert(title: Text(item.title), message: Text(item.message), primaryButton: .default(Text("Copy Draft")) {
                    UIPasteboard.general.string = draft
                }, secondaryButton: .cancel())
            }
            if item.downloads {
                return Alert(title: Text(item.title), message: Text(item.message), primaryButton: .default(Text("Open Downloads")) {
                    openURL(URL(string: "https://ld0.org/yhwh/ios/#go-stroke-yourself")!)
                }, secondaryButton: .cancel())
            }
            return Alert(title: Text(item.title), message: Text(item.message), dismissButton: .default(Text("OK")))
        }
    }
}

// A separate ephemeral WebView, without local files, scripts or any app bridges.
private struct VideoView: UIViewRepresentable {
    let clip: GuideVideo
    func makeCoordinator() -> PlayerNavigation { PlayerNavigation() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = false
        config.mediaTypesRequiringUserActionForPlayback = []
        let player = WKWebView(frame: .zero, configuration: config)
        player.navigationDelegate = context.coordinator
        var request = URLRequest(url: clip.embed)
        if let bundle = Bundle.main.bundleIdentifier {
            request.setValue("https://" + bundle.lowercased(), forHTTPHeaderField: "Referer")
        }
        player.load(request)
        return player
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
    static func dismantleUIView(_ view: WKWebView, coordinator: PlayerNavigation) {
        view.pauseAllMediaPlayback(completionHandler: nil)
        view.stopLoading()
        view.navigationDelegate = nil
    }

    final class PlayerNavigation: NSObject, WKNavigationDelegate {
        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, url.scheme == "https" else { decisionHandler(.cancel); return }
            if action.targetFrame?.isMainFrame == false ||
                (url.host == "www.youtube-nocookie.com" && url.path.hasPrefix("/embed/")) {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
            }
        }
    }
}

private struct LocalView: UIViewRepresentable {
    let onState: (LaunchState) -> Void
    let onCheck: () -> Void
    let onNotice: (Notice) -> Void
    let onVideo: (GuideVideo) -> Void
    func makeCoordinator() -> LocalAssets { LocalAssets(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.setURLSchemeHandler(context.coordinator, forURLScheme: LocalFiles.home.scheme!)
        for name in LocalAssets.handlers { config.userContentController.add(context.coordinator, name: name) }
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.scrollView.contentInsetAdjustmentBehavior = .never
        context.coordinator.web = web
        let back = UIScreenEdgePanGestureRecognizer(target: context.coordinator, action: #selector(LocalAssets.back(_:)))
        back.edges = .left
        web.addGestureRecognizer(back)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) { context.coordinator.startIfNeeded(web) }

    static func dismantleUIView(_ web: WKWebView, coordinator: LocalAssets) {
        coordinator.cancelAccountRequests()
        coordinator.web = nil
        coordinator.stopReading()
        for name in LocalAssets.handlers { web.configuration.userContentController.removeScriptMessageHandler(forName: name) }
        web.navigationDelegate = nil
        web.stopLoading()
    }
}

// Keep the server's Secure, HttpOnly __Host-gsy cookie in the native app's
// persistent cookie store. WebKit receives only the JSON response, never headers.
private final class AccountTransport: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private static let origin = "https://stroke.thedynamiclinker.com"
    private static let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.httpCookieStorage = .shared
        config.httpShouldSetCookies = true
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 25
        return URLSession(configuration: config, delegate: AccountTransport(), delegateQueue: nil)
    }()

    // Do not forward authentication or a request body to any redirect target.
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    static func makeRequest(_ input: [String: Any]) -> URLRequest? {
        guard let path = input["path"] as? String else { return nil }
        let post: Bool
        switch path {
        case "account/me", "billing/status":
            post = false
        case "account/register", "account/login", "account/password", "account/logout",
             "billing/checkout", "billing/portal":
            post = true
        default: return nil
        }
        guard let url = URL(string: origin + "/api/" + path) else { return nil }
        var request = URLRequest(url: url)
        request.setValue(origin, forHTTPHeaderField: "Origin")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if post {
            guard let body = input["body"] as? [String: Any],
                  let data = try? JSONSerialization.data(withJSONObject: body, options: .withoutEscapingSlashes),
                  data.count <= 16384 else { return nil }
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = data
        } else if input["body"] != nil {
            return nil
        }
        return request
    }

    static func send(_ request: URLRequest) async -> (Int, String) {
        let failure = (503, #"{"error":"unavailable"}"#)
        do {
            let (bytes, response) = try await session.bytes(for: request)
            defer { bytes.task.cancel() }
            guard let http = response as? HTTPURLResponse, http.url == request.url,
                  !(300...399).contains(http.statusCode),
                  http.mimeType == "application/json", http.expectedContentLength <= 65536 else { return failure }
            var data = Data()
            for try await byte in bytes {
                guard data.count < 65536, !Task.isCancelled else { return failure }
                data.append(byte)
            }
            guard try JSONSerialization.jsonObject(with: data) is [String: Any],
                  let json = String(data: data, encoding: .utf8) else { return failure }
            return (http.statusCode, json)
        } catch {
            return failure
        }
    }
}

@MainActor private final class LocalAssets: NSObject, WKURLSchemeHandler, WKNavigationDelegate, WKScriptMessageHandler, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    static let handlers = ["gsyUpdates", "gsySpeech", "gsyAccount", "gsyVideo"]
    private var accountRequests: [Int: Task<Void, Never>] = [:]
    weak var web: WKWebView?
    private let speaker = AVSpeechSynthesizer()
    private var clip: AVAudioPlayer?
    private var clipID = 0
    private var reading: AVSpeechUtterance?
    private var readingID: Int?
    private let callbacks: LocalView
    private var started = false
    init(_ view: LocalView) {
        callbacks = view
        super.init()
        speaker.delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(suspendSpeech),
            name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    func stopReading() {
        reading = nil
        readingID = nil
        speaker.stopSpeaking(at: .immediate)
        clip?.stop()
        clip = nil
    }

    @objc private func suspendSpeech() {
        guard reading != nil || clip != nil else { return }
        if reading != nil { readingEnded() }
        stopReading()
    }

    // AVAudioPlayer reads the app bundle directly. Media requests through a
    // custom WebKit scheme are unreliable on older phones.
    private func play(_ name: String, id: Int) {
        clipID = id
        guard name.range(of: #"\Ahim-[a-z0-9_-]{1,64}\.mp3\z"#, options: .regularExpression) != nil,
              let url = URL(string: name, relativeTo: LocalFiles.home)?.absoluteURL,
              let root = Bundle.main.resourceURL,
              let file = LocalFiles.file(url, in: root),
              let player = try? AVAudioPlayer(contentsOf: file) else {
            clipEnded(false)
            return
        }
        clip = player
        player.delegate = self
        if !player.play() { clipEnded(false) }
    }

    private func clipEnded(_ success: Bool) {
        clip = nil
        // Only an integer and a Boolean cross this boundary. The JS reader
        // ignores callbacks from a clip that is no longer active.
        web?.evaluateJavaScript("window.gsyClipEnd?.(\(clipID),\(success))", completionHandler: nil)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor [weak self] in
            guard let self, self.clip === player else { return }
            self.clipEnded(flag)
        }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        audioPlayerDidFinishPlaying(player, successfully: false)
    }

    private func narrate(_ text: String, id: Int? = nil) {
        guard !text.isEmpty else { return }
        let utterance = AVSpeechUtterance(string: String(text.prefix(16000)))
        // Prefer an installed female voice. Keep the device reader available
        // when the phone has no matching English voice.
        let voices = AVSpeechSynthesisVoice.speechVoices().filter { voice in
            guard voice.language.hasPrefix("en-"), voice.gender == .female else { return false }
            if #available(iOS 17.0, *) {
                return !voice.voiceTraits.contains(.isPersonalVoice) && !voice.voiceTraits.contains(.isNoveltyVoice)
            }
            return true
        }
        func score(_ voice: AVSpeechSynthesisVoice) -> Int {
            let quality = voice.quality == .premium ? 4 : voice.quality == .enhanced ? 2 : 0
            return quality + (voice.language == "en-US" ? 1 : 0)
        }
        utterance.voice = voices.max(by: { score($0) < score($1) }) ?? AVSpeechSynthesisVoice(language: "en-US")
        utterance.pitchMultiplier = 0.98
        utterance.rate = 0.44
        reading = utterance
        readingID = id
        speaker.speak(utterance)
    }

    private func readingEnded() {
        // A new reading may be active by the time WebKit runs this callback.
        // Keep the no-argument form for older requests.
        let id = readingID.map { String($0) } ?? ""
        reading = nil
        readingID = nil
        web?.evaluateJavaScript("window.gsySpeechEnd?.(\(id))", completionHandler: nil)
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor [weak self] in
            guard let self, self.reading === utterance else { return }
            self.readingEnded()
        }
    }

    @objc func back(_ pan: UIScreenEdgePanGestureRecognizer) {
        guard let web, pan.state == .ended, pan.translation(in: web).x > 55 else { return }
        web.evaluateJavaScript("if (typeof window.gsyBack === 'function') window.gsyBack(); else history.back()", completionHandler: nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let web, message.webView === web, message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url, LocalFiles.name(url) == "index.html" else { return }
        switch message.name {
        case "gsyVideo":
            guard let payload = message.body as? [String: Any], let video = GuideVideo(payload) else { return }
            stopReading()
            callbacks.onVideo(video)
        case "gsyAccount":
            guard let input = message.body as? String else { return }
            receiveAccountRequest(input, from: message.frameInfo)
        case "gsyUpdates" where (message.body as? String) == "check":
            callbacks.onCheck()
        case "gsySpeech":
            stopReading()
            if let value = message.body as? String {
                narrate(value)
            } else if let payload = message.body as? [String: Any] {
                if let name = payload["clip"] as? String, let id = payload["id"] as? Int,
                   (0...9007199254740991).contains(id) {
                    play(name, id: id)
                } else if let text = payload["text"] as? String {
                    narrate(text, id: payload["id"] as? Int)
                }
            }
        default: break
        }
    }

    func cancelAccountRequests() {
        for request in accountRequests.values { request.cancel() }
        accountRequests.removeAll()
    }

    func webView(_ view: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        cancelAccountRequests()
        stopReading()
    }

    private func receiveAccountRequest(_ value: String, from frame: WKFrameInfo) {
        guard let current = web?.url, LocalFiles.name(current) == "index.html",
              value.utf8.count <= 20480,
              let object = try? JSONSerialization.jsonObject(with: Data(value.utf8)),
              let input = object as? [String: Any], let number = input["id"] as? NSNumber,
              CFGetTypeID(number) != CFBooleanGetTypeID(),
              let id = Int(exactly: number.doubleValue), (1...9007199254740991).contains(id),
              accountRequests[id] == nil else { return }

        func reply(_ status: Int, _ json: String) {
            guard let web = self.web, let url = web.url, LocalFiles.name(url) == "index.html" else { return }
            web.callAsyncJavaScript("window.gsyAccountReply?.(requestID, httpStatus, jsonBody)",
                arguments: ["requestID": id, "httpStatus": status, "jsonBody": json],
                in: frame, in: .page, completionHandler: nil)
        }
        guard let request = AccountTransport.makeRequest(input) else {
            reply(400, #"{"error":"invalid_request"}"#)
            return
        }
        guard accountRequests.count < 6 else {
            reply(429, #"{"error":"rate_limited"}"#)
            return
        }
        accountRequests[id] = Task { @MainActor [weak self] in
            let (status, json) = await AccountTransport.send(request)
            guard !Task.isCancelled, let self else { return }
            self.accountRequests[id] = nil
            reply(status, json)
        }
    }

    func startIfNeeded(_ view: WKWebView) {
        guard !started else { return }
        started = true
        view.load(URLRequest(url: LocalFiles.home))
    }

    func webView(_ view: WKWebView, start task: WKURLSchemeTask) {
        guard task.request.httpMethod == "GET",
              let url = task.request.url,
              let root = Bundle.main.resourceURL,
              let file = LocalFiles.file(url, in: root),
              let mime = LocalFiles.types[file.pathExtension],
              let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let charset = ["html", "js", "css", "json", "webmanifest", "svg", "txt"].contains(file.pathExtension) ? "utf-8" : nil
        task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: charset))
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ view: WKWebView, stop task: WKURLSchemeTask) {}

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == true && LocalFiles.name(url) == "index.html" {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        let destination = LocalFiles.handoff(url)
        guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
              LocalFiles.external(destination) else { return }
        UIApplication.shared.open(destination, options: [:]) { [weak self] ok in
            guard !ok, let self else { return }
            if url.scheme == "mailto", let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) {
                let values = (parts.queryItems ?? []).compactMap { $0.value }
                let draft = ([parts.path] + values).joined(separator: "\n\n")
                self.callbacks.onNotice(Notice(title: "Couldn’t open email", message: "Copy the draft, then paste it into your email app. Nothing was sent.", draft: draft))
            } else {
                self.callbacks.onNotice(Notice(title: "Couldn’t open the link", message: "Check that this device has an app for that link."))
            }
        }
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        let ready = """
          document.body.innerText.length > 40 &&
          [...document.querySelectorAll('a,button,summary')].some(el => el.getBoundingClientRect().width > 0)
        """
        view.evaluateJavaScript(ready) { [weak self] result, _ in
            guard let self, self.web != nil else { return }
            let success = (result as? Bool) == true
            self.callbacks.onState(success ? .ready : .failed)
            #if targetEnvironment(simulator)
            if success, ProcessInfo.processInfo.arguments.contains("--check-launch") {
                let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                try? "ready".write(to: folder.appendingPathComponent("launch.txt"), atomically: true, encoding: .utf8)
            }
            #endif
        }
    }

    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { callbacks.onState(.failed) }
    }
    func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { callbacks.onState(.failed) }
    }
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { callbacks.onState(.failed) }
}
