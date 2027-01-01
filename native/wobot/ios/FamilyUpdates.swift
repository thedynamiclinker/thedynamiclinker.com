import Foundation
import SwiftUI
import UIKit

/// The only entry point that can install is a foreground tap in Wobot.
/// No pairing request, background trigger, web link or agent starts a run.
@MainActor final class FamilyUpdates: ObservableObject {
    static private(set) var active = false
    static var presented = false
    private let defaults = UserDefaults.standard
    private let receiptKey = "family.verified"
    private let quickKey = "family.quick"
    private let pendingKey = "family.pendingSelf"
    private let own = "org.ld0.wobot"

    @Published private(set) var connected: [FamilyAccess] = []
    @Published private(set) var quick = false
    @Published private(set) var running = false
    @Published private(set) var stopping = false
    @Published private(set) var status = ""
    @Published private(set) var finished = [String]()
    @Published private(set) var issues = [String]()
    @Published private(set) var step = 0
    @Published private(set) var total = 0
    private var work: Task<Void, Never>?
    private var connector: FlightConnector?
    private var receipts: [String: String] {
        get { defaults.dictionary(forKey: receiptKey) as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: receiptKey) }
    }

    init() {
        refresh()
        // iOS may close Wobot before the installation service replies.
        if let pending = defaults.dictionary(forKey: pendingKey) as? [String: String] {
            if let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String,
               pending["to"] == build, pending["from"] != build, let receipt = pending["receipt"] {
                receipts[own] = receipt
                status = "Wobot updated to build \(build)."
            } else {
                status = "Wobot’s update wasn’t confirmed. Check again on Wi-Fi."
            }
            finished = defaults.stringArray(forKey: "family.completed") ?? []
            issues = defaults.stringArray(forKey: "family.issues") ?? []
            clearPending()
        }
    }

    private func clearPending() {
        for key in [pendingKey, "family.completed", "family.issues"] { defaults.removeObject(forKey: key) }
    }

    private func refresh() {
        connected = FamilyAccess.allCases.filter { $0.read() != nil }
        quick = connected.contains(.family) && defaults.bool(forKey: quickKey)
    }

    func paste(_ text: String) {
        guard !running else { return }
        guard let (source, token) = FamilyAccess.parse(text) else {
            status = "Copy a private family or journal invite from the iOS apps page, then paste it here."
            return
        }
        guard source.save(token) else { status = "Unlock this iPhone and try pasting again."; return }
        status = "\(source.title) linked on this iPhone."
        refresh()
    }

    func remove(_ source: FamilyAccess) {
        guard !running else { return }
        guard source.remove() else { status = "Couldn’t remove the invite."; return }
        if source == .family { defaults.removeObject(forKey: quickKey) }
        status = "Invite removed. Your apps are still installed."
        refresh()
    }

    func start() {
        guard !Self.active, !running, ControlHost.live.phase == .idle,
              !ControlHost.setup.pairing, !ControlHost.setup.busy, PairStore.present,
              UIApplication.shared.isProtectedDataAvailable,
              UIApplication.shared.applicationState == .active else {
            status = "End any active session, unlock this iPhone and check pairing."
            return
        }
        guard let family = FamilyAccess.family.read() else { refresh(); return }
        let journal = FamilyAccess.journal.read()
        defaults.set(true, forKey: quickKey)
        quick = true
        Self.active = true
        running = true
        stopping = false
        finished = []
        issues = []
        step = 0
        total = 0
        status = "Connecting to this iPhone…"
        work = Task { [self] in
            await run(FamilyCatalog(family: family, journal: journal))
            connector = nil
            running = false
            stopping = false
            Self.active = false
            work = nil
        }
    }

    func stop() {
        guard running else { return }
        stopping = true
        work?.cancel()
        connector?.driver.stop()
    }

    private func ready() throws {
        try Task.checkCancellation()
        guard UIApplication.shared.applicationState == .active,
              UIApplication.shared.isProtectedDataAvailable, ControlHost.live.phase == .idle
        else { throw CancellationError() }
    }

    private func waitActive(_ limit: Double) async throws {
        let end = ProcessInfo.processInfo.systemUptime + limit
        while UIApplication.shared.applicationState != .active && ProcessInfo.processInfo.systemUptime < end {
            try await Task.sleep(for: .milliseconds(100))
        }
        try ready()
    }

    private func run(_ catalog: FamilyCatalog) async {
        let app = UIApplication.shared
        let wasDisabled = app.isIdleTimerDisabled
        app.isIdleTimerDisabled = true
        defer { app.isIdleTimerDisabled = wasDisabled }
        let path = FlightPath()
        let link = FlightConnector(route: RecoveryTunnel(), driver: FlightDriver(), path: path, host: .init(
            check: { try Task.checkCancellation() },
            waitActive: { [self] in try await waitActive($0) },
            say: { [self] in status = $0 }))
        connector = link
        do {
            guard await FlightPath.onWiFi() else { throw FlightFault.pairWiFi }
            try ready()
            let pairing = try PairStore.read()
            try await link.route.start(service: FlightPort.remembered() ?? FlightPort.usual)
            try await waitActive(8)
            try await link.open(pairing)
            try ready()
            status = "Checking installed family apps…"
            guard let installed = await link.driver.installedFamilyApps() else {
                throw UpdateError.inventory
            }
            let plan = await catalog.plan(installed: installed, receipts: receipts)
            try ready()
            issues = plan.failures
            total = plan.updates.count
            for (index, update) in plan.updates.enumerated() {
                try ready()
                guard link.route.connected else { throw FlightFault.vpnLost }
                _ = await link.route.progress()
                guard let current = installed[update.bundleID] else { continue }
                step = index + 1
                status = "Downloading \(update.name)…"
                do {
                    let file = try await catalog.download(update)
                    defer { try? FileManager.default.removeItem(at: file) }
                    try ready()
                    if update.bundleID == own {
                        defaults.set(finished, forKey: "family.completed")
                        defaults.set(issues, forKey: "family.issues")
                        defaults.set(["from": current, "to": update.code, "receipt": update.receipt], forKey: pendingKey)
                        status = "Updating Wobot last. It may close now."
                    } else {
                        status = "Updating \(update.name)…"
                    }
                    let result = await link.driver.upgradeFamilyApp(file: file, id: update.bundleID,
                        from: current, to: update.code, digest: update.sha256)
                    if update.bundleID == own { clearPending() }
                    if result == 0 {
                        receipts[update.bundleID] = update.receipt
                        finished.append(update.name)
                    } else {
                        issues.append(update.name + " · " + reason(result))
                    }
                } catch is CancellationError {
                    throw CancellationError()
                } catch {
                    issues.append(update.name + " · Couldn’t download and verify this package.")
                }
            }
            try Task.checkCancellation()
            status = finished.isEmpty && issues.isEmpty
                ? "All \(plan.current) installed apps are current."
                : "\(finished.count) updated · \(plan.current) current · \(issues.count) need attention"
        } catch is CancellationError {
            status = "Stopped. Tap Update All to recheck what’s left."
        } catch let fault as FlightFault {
            status = fault.message
        } catch {
            status = "Couldn’t read installed apps. Check Wi-Fi and pairing, then try again."
        }
        await link.driver.close()
        let closed = await Task { @MainActor in await link.route.close() }.value
        if !closed { issues.append("Check Wobot Local in VPN settings. It didn’t disconnect.") }
        path.close()
    }

    private enum UpdateError: Error { case inventory }

    private func reason(_ code: Int32) -> String {
        switch code {
        case 1, 2: return "The signed package didn’t match this release."
        case 3: return "App changed or a newer version is installed."
        case 4: return "Local connection failed. Try again on Wi-Fi."
        case 5: return "iOS declined the update. Check signing and storage."
        case 7: return "Stopped before installation."
        default: return "iOS didn’t confirm the update. Check again."
        }
    }
}

struct FamilyUpdateView: View {
    @ObservedObject var updater: FamilyUpdates
    @ObservedObject var setup: FlightModel
    let close: () -> Void
    @Environment(\.scenePhase) private var scene
    @State private var linking = false

    private var hasFamily: Bool { updater.connected.contains(.family) }
    private var locked: Bool { updater.running || setup.pairing }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("Only apps already on this iPhone will update. Save your work first. Keep Wobot open on trusted Wi-Fi.")
                        .foregroundStyle(FlightPalette.detail)
                    if updater.running {
                        if updater.total > 0 && updater.step > 0 {
                            ProgressView(value: Double(updater.step - 1), total: Double(updater.total))
                                .tint(FlightPalette.good)
                            Text("App \(updater.step) of \(updater.total)").font(.subheadline.monospacedDigit())
                        } else { ProgressView() }
                    }
                    if !updater.status.isEmpty {
                        Text(updater.status).font(.headline).accessibilityAddTraits(.updatesFrequently)
                    }
                    if updater.running {
                        Button(updater.stopping ? "Finishing current step…" : "Stop", action: updater.stop)
                            .buttonStyle(FlightButton(.quiet)).disabled(updater.stopping)
                    } else if setup.pairing || !setup.paired {
                        pairing
                    } else if hasFamily {
                        Button("Update All", action: updater.start)
                            .buttonStyle(FlightButton()).accessibilityIdentifier("wobot.updateAll")
                    }
                    if !updater.finished.isEmpty || !updater.issues.isEmpty {
                        VStack(alignment: .leading, spacing: 12) {
                            ForEach(updater.finished, id: \.self) { item in
                                Label(item, systemImage: "checkmark.circle.fill").foregroundStyle(FlightPalette.good)
                            }
                            ForEach(updater.issues, id: \.self) { issue in
                                Label(issue, systemImage: "exclamationmark.circle").foregroundStyle(FlightPalette.stop)
                            }
                        }.padding(16).frame(maxWidth: .infinity, alignment: .leading).flightCard()
                    }
                    if !locked {
                        if hasFamily {
                            DisclosureGroup("Private invites", isExpanded: $linking) { invitations.padding(.top, 12) }
                        } else { invitations }
                        Text("Wobot uses a local VPN that can interrupt another VPN. The first run may refresh matching builds once. Later runs skip verified packages. Voice, screen sharing and the AI download aren’t needed.")
                            .font(.footnote).foregroundStyle(FlightPalette.detail)
                        if setup.paired {
                            Button("Pair this iPhone again", action: setup.pair).font(.subheadline)
                        }
                    }
                }.frame(maxWidth: 510, alignment: .leading).padding(22)
            }.background(FlightPalette.ground.ignoresSafeArea())
                .navigationTitle("App updates")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done", action: close).disabled(locked)
                    }
                }
        }.interactiveDismissDisabled(locked).preferredColorScheme(.dark).tint(FlightPalette.good)
            .onChange(of: scene) { _, phase in
                if phase == .background { updater.stop() }
            }
            .onAppear { FamilyUpdates.presented = true }
            .onDisappear { FamilyUpdates.presented = false; updater.stop() }
    }

    private var pairing: some View {
        VStack(alignment: .leading, spacing: 12) {
            if setup.pairing {
                Text(setup.listed ? "In Settings → Privacy & Security → Developer Mode, choose Wobot and approve. Then return here." : setup.info)
                Button("Cancel pairing", action: setup.stop).buttonStyle(FlightButton(.quiet))
            } else {
                Text(setup.fault?.message ?? "Pair once in Developer Mode. This lets Wobot access developer services on this iPhone. The pairing stays on this device.")
                Button("Pair this iPhone", action: setup.pair).buttonStyle(FlightButton())
            }
        }
    }

    private var invitations: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(hasFamily ? "Linked on this iPhone" : "Connect once").font(.headline)
            ForEach(updater.connected, id: \.self) { source in
                HStack {
                    Label(source.title, systemImage: "lock.fill")
                    Spacer()
                    Button("Remove") { updater.remove(source) }.font(.subheadline)
                }
            }
            Text("Copy your family invite from the iOS apps page and paste it here. Repeat for the separate Health journal if you use it. Invites stay in this iPhone’s Keychain.")
                .font(.subheadline).foregroundStyle(FlightPalette.detail)
            HStack {
                PasteButton(payloadType: String.self) { texts in
                    if let first = texts.first { updater.paste(first) }
                }
                Spacer()
                Link("iOS apps page", destination: URL(string: "https://ld0.org/yhwh/ios/#setup-updates")!)
            }
        }.padding(16).frame(maxWidth: .infinity, alignment: .leading).flightCard()
    }
}
