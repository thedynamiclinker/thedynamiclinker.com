import SwiftUI
import WebKit

@main
struct BTSHouse: App {
    var body: some Scene {
        WindowGroup { GameScreen() }
    }
}

private struct GameScreen: View {
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var update: HouseUpdate?
    @State private var lastCheck = Date.distantPast
    @State private var dismissed: String?
    @State private var failed = false

    var body: some View {
        LaunchScreen()
            .task(id: phase) {
                guard phase == .active, Date().timeIntervalSince(lastCheck) > 300 else { return }
                if let current = update, current.expiry <= Date() { update = nil }
                let available = await HouseUpdate.check()
                guard !Task.isCancelled else { return }
                lastCheck = Date()
                if let available, available.build != dismissed { update = available }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if let offer = update {
                    HStack {
                        Text(offer.renewal ? "Renew BTS House" : "BTS House \(offer.version)")
                            .font(.subheadline.bold())
                        Spacer()
                        Button("Later") {
                            dismissed = offer.build
                            update = nil
                        }.frame(minHeight: 44)
                        Button("Install Update") {
                            guard offer.expiry > Date() else { update = nil; failed = true; return }
                            openURL(offer.install) { accepted in failed = !accepted }
                        }.buttonStyle(.borderedProminent).controlSize(.large)
                    }
                    .padding(.horizontal, 12).padding(.vertical, 4)
                    .background(.regularMaterial)
                }
            }
            .alert("Couldn’t open the installer", isPresented: $failed) {
                Button("Open Downloads") { openURL(URL(string: "https://ld0.org/yhwh/ios/#bts-house")!) }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Open your private family link in Safari and choose BTS House. Keep the current app installed to preserve your progress.")
            }
    }
}

private enum LaunchState { case opening, ready, failed }

private struct LaunchScreen: View {
    @State private var state: LaunchState = .opening
    @State private var attempt = 0

    var body: some View {
        ZStack {
            HouseView { [attempt] result in
                guard self.attempt == attempt else { return }
                if result == .failed && attempt == 0 {
                    self.attempt += 1
                    state = .opening
                } else {
                    state = result
                }
            }
            .id(attempt)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityHidden(state != .ready)
            if state != .ready {
                Color(red: 0.92, green: 0.87, blue: 1).ignoresSafeArea()
                VStack(spacing: 18) {
                    Text("BTS House").font(.largeTitle.bold())
                    if state == .opening {
                        ProgressView("Opening your games…")
                    } else {
                        Text("BTS House couldn’t open its games.")
                        Button("Try Again") {
                            state = .opening
                            attempt += 1
                        }.buttonStyle(.borderedProminent)
                    }
                }.foregroundStyle(Color(red: 0.25, green: 0.12, blue: 0.44))
                 .multilineTextAlignment(.center).padding()
            }
        }
    }
}

private struct HouseView: UIViewRepresentable {
    let onState: (LaunchState) -> Void
    func makeCoordinator() -> LocalAssets { LocalAssets(onState: onState) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(context.coordinator, forURLScheme: "btshouse")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) { context.coordinator.startIfNeeded(web) }

    static func dismantleUIView(_ web: WKWebView, coordinator: LocalAssets) {
        coordinator.cancel()
        web.navigationDelegate = nil
        web.stopLoading()
    }
}

// Keep the original game origin so an update can read existing progress and photos.
@MainActor private final class LocalAssets: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    private let onState: (LaunchState) -> Void
    private var opening: Task<Void, Never>?
    private var started = false
    private var retries = 0
    private let types = [
        "html": "text/html", "js": "application/javascript", "css": "text/css",
        "png": "image/png", "webp": "image/webp", "svg": "image/svg+xml",
        "ttf": "font/ttf", "woff": "font/woff", "webmanifest": "application/manifest+json"
    ]

    init(onState: @escaping (LaunchState) -> Void) { self.onState = onState }

    func cancel() {
        opening?.cancel()
        opening = nil
    }

    private func complete(_ state: LaunchState, _ reason: String) {
        cancel()
        onState(state)
        #if targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("--check-launch") {
            let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            try? reason.write(to: folder.appendingPathComponent("launch.txt"), atomically: true, encoding: .utf8)
        }
        #endif
    }

    func startIfNeeded(_ web: WKWebView) {
        guard !started else { return }
        started = true
        opening = Task { @MainActor [weak self, weak web] in
            // Let SwiftUI attach and size the view before the first navigation.
            for _ in 0..<300 {
                if web?.window != nil && web?.bounds.isEmpty == false { break }
                guard !Task.isCancelled, web != nil else { return }
                try? await Task.sleep(nanoseconds: 50_000_000)
            }
            guard !Task.isCancelled, let web else { return }
            web.load(URLRequest(url: HouseFiles.home))
            // didFinish only describes the initial HTML. The house loads JS and CSS
            // asynchronously and is usable once its dialog and controls are visible.
            let check = """
            (() => {
              const house = document.querySelector('#abc-house[open][data-edition="btsHouse"]');
              if (house && house.getBoundingClientRect().width > 0 &&
                  house.querySelector('#abc-hello') && house.querySelector('#abc-yard [data-visit]') &&
                  [...house.querySelectorAll('button')].some(b => b.getBoundingClientRect().width > 0))
                return 'ready';
              if (document.querySelector('#retry:not([hidden])')) return 'error';
              return document.getElementById('entry') ? 'waiting' : 'document';
            })()
            """
            var last = "document"
            for _ in 0..<100 {
                try? await Task.sleep(nanoseconds: 200_000_000)
                guard !Task.isCancelled else { return }
                let value = try? await web.evaluateJavaScript(check)
                guard !Task.isCancelled else { return }
                last = value as? String ?? "script"
                if last == "ready" { self?.complete(.ready, "ready"); return }
                if last == "error" { break }
            }
            self?.complete(.failed, last)
        }
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let root = Bundle.main.resourceURL,
              let file = HouseFiles.file(url, in: root), let mime = types[file.pathExtension] else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        guard let bytes = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: bytes.count,
                                    textEncodingName: ["html", "js", "css"].contains(url.pathExtension) ? "utf-8" : nil))
        task.didReceive(bytes)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = action.request.url.flatMap(HouseFiles.relativePath) == "bts-house/index.html"
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        complete(.failed, "navigation \((error as NSError).code)")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        complete(.failed, "load \((error as NSError).code)")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        cancel()
        guard retries < 1 else { complete(.failed, "web process"); return }
        retries += 1
        onState(.opening)
        started = false
        startIfNeeded(webView)
    }
}
