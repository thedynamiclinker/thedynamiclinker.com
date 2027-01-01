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
        HouseView()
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

private struct HouseView: UIViewRepresentable {
    func makeCoordinator() -> LocalAssets { LocalAssets() }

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
        web.load(URLRequest(url: LocalAssets.home))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}
}

// A stable origin retains scores and player photos when the app bundle moves.
@MainActor private final class LocalAssets: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    static let home = URL(string: "btshouse://game/bts-house/index.html")!
    private let root = Bundle.main.bundleURL.appendingPathComponent("web", isDirectory: true)
    private let types = [
        "html": "text/html", "js": "application/javascript", "css": "text/css",
        "png": "image/png", "webp": "image/webp", "svg": "image/svg+xml",
        "ttf": "font/ttf", "woff": "font/woff", "webmanifest": "application/manifest+json"
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == Self.home.host,
              let mime = types[url.pathExtension] else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let file = root.appendingPathComponent(String(url.path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let bytes = try? Data(contentsOf: file, options: .mappedIfSafe) else {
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
        decisionHandler(action.request.url == Self.home ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.load(URLRequest(url: Self.home))
    }
}
