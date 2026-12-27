import Foundation
import UIKit
import WebKit

// A local, bundled framework. Loading it only on iOS 15+ keeps Swift concurrency
// and CryptoKit off the app's launch path on older iPads.
@MainActor @objc(TabulateAccount) final class TabulateAccount: NSObject, WKScriptMessageHandler {
    private let plan: PlanBridge
    private let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")

    @objc(initWithPresenter:) init(presenter: UIViewController) {
        plan = PlanBridge(presenter: presenter)
        super.init()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let file = message.frameInfo.request.url,
              file.isFileURL, file.path == index?.path, let web = message.webView,
              let packet = message.body as? [String: Any],
              let op = packet["op"] as? String,
              let data = packet["data"] as? [String: Any] else { return }
        let requestID = data["requestId"] as? String ?? ""
        Task { @MainActor [weak web] in
            let status = await plan.perform(op, data) { [weak web] stage, message in
                self.send(["type": "progress", "stage": stage, "message": message,
                           "requestId": requestID], to: web)
            }
            self.send(status, to: web)
        }
    }

    private func send(_ status: [String: Any], to web: WKWebView?) {
        guard let view = web, view.url?.isFileURL == true, view.url?.path == index?.path else { return }
        view.callAsyncJavaScript(
            "window.dispatchEvent(new CustomEvent('plan-result', {detail:packet}));",
            arguments: ["packet": status], in: nil, in: .page, completionHandler: nil)
    }
}
