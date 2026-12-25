#!/usr/bin/env python3
"""Add a passive UI observation point to the unpacked CI simulator copy only."""
import sys
from pathlib import Path


def instrument(project):
    controller = project / "TouchRis2" / "GameViewController.swift"
    original = controller.read_text()
    anchor = "        ready = true\n        showPendingRoom()"
    if original.count(anchor) != 1:
        raise RuntimeError("Unknown native project layout")
    observer = '''
#if targetEnvironment(simulator)
        // The CI host reads only UI that is visible inside this WebKit instance.
        let query = """
        (() => {
          const visible = e => e && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
          const element = id => document.getElementById(id);
          const label = id => visible(element(id)) ? element(id).getAttribute('aria-label') || '' : '';
          const point = e => { const b = e.getBoundingClientRect(); return [b.x+b.width/2,b.y+b.height/2]; };
          const controls = {};
          for (const e of document.querySelectorAll('button[data-input]')) {
            if (visible(e) && !e.disabled) controls[e.dataset.input] = point(e);
          }
          const field = element('join-code');
          return {mine:label('my-board'), rival:label('their-board'), controls,
                  invite:visible(field) && field.closest('dialog[open]') ? field.value : ''};
        })()
        """
        let destination = FileManager.default.temporaryDirectory.appendingPathComponent("touchris-display.json")
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak webView] timer in
            guard let webView else { timer.invalidate(); return }
            Task { @MainActor in
                guard webView.window?.windowScene?.activationState == .foregroundActive else { return }
                webView.evaluateJavaScript(query) { value, _ in
                    guard var state = value as? [String: Any] else { return }
                    let origin = webView.convert(CGPoint.zero, to: nil)
                    state["origin"] = [origin.x, origin.y]
                    state["time"] = Date().timeIntervalSince1970
                    if let data = try? JSONSerialization.data(withJSONObject: state) {
                        try? data.write(to: destination, options: .atomic)
                    }
                }
            }
        }
#endif
'''
    controller.write_text(original.replace(anchor, anchor + "\n" + observer))


if __name__ == "__main__":
    instrument(Path(sys.argv[1]))
