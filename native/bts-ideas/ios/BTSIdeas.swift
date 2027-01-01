import SwiftUI
import WebKit

@main
struct BTSIdeas: App {
    var body: some Scene {
        WindowGroup { GuideScreen() }
    }
}

private struct GuideScreen: View {
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var update: IdeasUpdate?
    @State private var lastCheck = Date.distantPast
    @State private var dismissed: String?
    @State private var failed = false

    var body: some View {
        LaunchScreen()
            .task(id: phase) {
                guard phase == .active, Date().timeIntervalSince(lastCheck) > 300 else { return }
                if let current = update, current.expiry <= Date() { update = nil }
                let available = await IdeasUpdate.check()
                guard !Task.isCancelled else { return }
                lastCheck = Date()
                if let available, available.build != dismissed { update = available }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if let offer = update {
                    HStack {
                        Text(offer.renewal ? "Renew BTS Ideas" : "BTS Ideas \(offer.version)")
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
                Button("Open Downloads") { openURL(URL(string: "https://ld0.org/yhwh/ios/#bts-ideas")!) }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Open your private family link in Safari and choose BTS Ideas. Keep the current app installed to preserve your saved ideas.")
            }
    }
}

private enum LaunchState { case opening, ready, failed }

private struct LaunchScreen: View {
    @State private var state: LaunchState = .opening
    @State private var attempt = 0

    var body: some View {
        ZStack {
            GuideView { [attempt] result in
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
                    Text("BTS Ideas").font(.largeTitle.bold())
                    if state == .opening {
                        ProgressView("Opening your guide…")
                    } else {
                        Text("BTS Ideas couldn’t open the guide.")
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

private struct GuideView: UIViewRepresentable {
    let onState: (LaunchState) -> Void
    func makeCoordinator() -> LocalAssets { LocalAssets(onState: onState) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.setURLSchemeHandler(context.coordinator, forURLScheme: "btsideas")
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
        coordinator.web = nil
        web.navigationDelegate = nil
        web.stopLoading()
    }
}

// All guide assets ship inside the app. Only a person tapping an HTTPS reference
// can leave it. External sites open outside the guide and cannot use its origin.
@MainActor private final class LocalAssets: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    weak var web: WKWebView?
    private let onState: (LaunchState) -> Void
    private var started = false
    init(onState: @escaping (LaunchState) -> Void) { self.onState = onState }

    @objc func back(_ pan: UIScreenEdgePanGestureRecognizer) {
        guard let web, pan.state == .ended, pan.translation(in: web).x > 55 else { return }
        web.evaluateJavaScript("window.btsIdeasBack?.()", completionHandler: nil)
    }

    func startIfNeeded(_ view: WKWebView) {
        guard !started else { return }
        started = true
        view.load(URLRequest(url: GuideFiles.home))
    }

    func webView(_ view: WKWebView, start task: WKURLSchemeTask) {
        guard task.request.httpMethod == "GET",
              let url = task.request.url,
              let root = Bundle.main.resourceURL,
              let file = GuideFiles.file(url, in: root),
              let mime = GuideFiles.types[file.pathExtension],
              let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let charset = ["html", "js", "css", "json", "webmanifest", "svg"].contains(file.pathExtension) ? "utf-8" : nil
        task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: charset))
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ view: WKWebView, stop task: WKURLSchemeTask) {}

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == true && GuideFiles.name(url) == "index.html" {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
           GuideFiles.external(url) {
            UIApplication.shared.open(url)
        }
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        let ready = """
          document.body.innerText.length > 100 &&
          typeof window.btsIdeasBack === 'function' &&
          [...document.querySelectorAll('a,button,summary')].some(el => el.getBoundingClientRect().width > 0)
        """
        view.evaluateJavaScript(ready) { [weak self] result, _ in
            guard let self, self.web != nil else { return }
            let success = (result as? Bool) == true
            self.onState(success ? .ready : .failed)
            #if targetEnvironment(simulator)
            if success, ProcessInfo.processInfo.arguments.contains("--check-launch") {
                let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                try? "ready".write(to: folder.appendingPathComponent("launch.txt"), atomically: true, encoding: .utf8)
            }
            #endif
        }
    }

    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { onState(.failed) }
    }
    func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { onState(.failed) }
    }
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { onState(.failed) }
}
