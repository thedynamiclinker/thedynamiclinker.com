#!/usr/bin/env python3
"""Build Wobot's local-only iPhone edition from the pinned Mobile Dive checkout.

Run before XcodeGen. Edits are anchored to the reviewed files. Fail on drift
instead of silently falling back to the upstream provider or storage defaults.
"""
from pathlib import Path
import sys

app = Path(sys.argv[1]) / "iOS" / "App"
notice = "// Modified for Wobot on iPhone. Local speech, vision and control.\n"
updates = "https://ld0.org/yhwh/ios/#wobot"


class Swift:
    def __init__(self, name):
        self.path = app / (name + ".swift")
        self.source = self.path.read_text()

    def sub(self, old, new="", count=1):
        found = self.source.count(old)
        if found != count:
            raise ValueError(f"{self.path}: expected {count}, found {found} occurrences of {old!r}")
        self.source = self.source.replace(old, new)

    def span(self, first, after=None, new=""):
        start = self.source.index(first)
        stop = self.source.index(after, start + len(first)) if after else len(self.source)
        self.sub(self.source[start:stop], new)

    def save(self):
        self.path.write_text(notice + self.source)


# The shared protocol has no need for an account or an online call.
for file in ("PhoneSession", "BrowserLogin", "GlideAccount", "RouterAccount", "RouterModels",
             "YourAIPage", "AdvancedPage", "RouterPage", "MoreOptions"):
    (app / (file + ".swift")).unlink()

f = Swift("Consent")
f.span("import SafariServices", "enum SoloPhase")
f.save()

f = Swift("PhoneCall")
f.sub("extension SoloAudio: VoiceInput {}")
f.sub("account: GlideAccount, ")
f.span("extension PhoneSession:")
f.save()

f = Swift("Brain")
f.span("    /// Skydive is one", new="""    case phone
    static let chosen: Self = .phone
    var own: Bool { true }
    var name: String { "Wobot" }
    var missing: String { "Get the AI ready" }
}
""")
f.save()

f = Swift("FlightLive")
f.sub("    let account=GlideAccount()\n")
f.sub("    private var auth:Task<Void,Never>?\n")
f.span("    /// Who runs the phone.", "    private var knownPhase", """    let brain = Brain.chosen
    private var connected: Bool { PhoneMind.shared.state == .ready }
    func mindChanged() { if phase == .idle { signedIn = connected } }
    private func dial() -> any PhoneCall { RouterCall(here: .shared) }
""")
f.sub("account.restoreIfNeeded();", count=2)
f.span("    /// With \x60next\x60", "    private func explain")
f.span("        if let glide=e as? GlideError", "    private func check(_ id:", r'''        let code=e as NSError
        return .session("The AI on this iPhone stopped.").traced("\(code.domain) \(code.code)")
    }
''')
f.sub("            screen.onPicker={ [weak self,weak service] in", "            screen.onPicker={ [weak self] in")
f.span("                if let rtc=service as? PhoneSession", "            screen.onApproval=", "            }\n")
f.sub("        (session as? PhoneSession)?.gatherCandidates()\n")
f.sub("account:self.account,", count=2)
f.sub("Skydive skipped a step", "Wobot skipped a step")
f.sub("Skydive errors", "Wobot errors")
f.sub("    @Published private(set) var signingIn=false\n")
f.sub(",!live.signingIn", count=2)
f.sub(",!signingIn", count=f.source.count(",!signingIn"))
f.span("        // The words and steps of a call", "        if brain == .phone {report=")
f.span("    // Fixed milestones and counts only.", "    func start(){",
       "    private func audit(_ code: String) { knownPhase = code }\n")
f.save()

# Keep the upstream on-device control loop, including consent and stale-screen
# checks. Physically remove the network fallback, microphone socket and upload.
f = Swift("RouterCall")
f.span("/// A call without one live model.", "@MainActor final class RouterCall")
f.span("    let setup: RouterSetup", "    /// The model on this phone")
f.span("        setup = RouterSetup(", "        here.wake()")
f.sub("setup.eager, ", count=2)
f.sub("setup.instant, ")
f.sub("size: hands.pixels ? shown?.size ?? (1000, 1000) : (1000, 1000)", "size: (1000, 1000)")
f.sub("        let view = view, side = setup.tuning.side ?? 1024\n")
f.span("        guard let photo = await Task.detached", "    // MARK: Model", "        return nil\n    }\n\n")
f.sub('    private var key = ""\n')
f.span("    private let http: URLSession", "    /// The app or screen in front")
f.span("    private(set) var timings", "    private var quietAt", "    private func note(_ words: String) {}\n")
f.sub("account: GlideAccount, ")
f.span("        if here == nil {\n            guard let key", "        self.capture = capture")
f.sub("here == nil ? RouterEars(key: key, model: setup.ears) : PhoneEars()", "PhoneEars()")
f.sub("                    warm()\n")
f.sub(" || error is GlideError")
f.sub("failures > (here == nil ? 1 : 6)", "failures > 6")
f.span('                    throw (here == nil ?', '                        .traced(',
       '                    throw FlightFault.session("Speech recognition on this iPhone didn’t start.")\n')
f.span("        http.invalidateAndCancel()", "    func resume(after", "    }\n")
f.sub("guard let picture = await picture(after: actedAt) else", "guard await picture(after: actedAt) != nil else")
f.span("for try await piece in try (here", "                    if let words = piece.text",
       "for try await piece in askHere(watch: restarts == 0) {\n")
f.span("                let refusal = error as? Refusal", "                try? await Task.sleep(for: .milliseconds(300))",
       r'''                onTrouble?("hands \((error as NSError).code)")
''')
f.sub("            if timings.count > 200 { timings.removeFirst(100) }\n")
f.span("    /// With \x60watch\x60", "    /// What the model on this phone chose last.")
f.span("    /// Now and then a request sits", "/// Holds back the first step", "}\n\n")
f.span("/// Streaming speech recognition:", new="""enum RouterEars {
    struct Words: Sendable { let text: String; let final: Bool; let finished: Double }
}
""")
f.sub("Open Mobile Dive, Settings, Your AI.", "Open Wobot, then Tools and Local AI.")
f.save()

f = Swift("PhoneEars")
f.sub("extension RouterEars: CallEars {}\n")
f.save()

f = Swift("RouterSetup")
f.span("struct RouterModel:", "    static func middle(", "enum RouterTally {\n")
f.span("/// OpenRouter's public list")
f.save()

f = Swift("RouterProbe")
f.span("extension RouterSetup", "    private static let target", "enum RouterProbe {\n")
f.span("    static func run(_ setup:", "    /// Whether a step lands")
f.save()

# No transcripts, action history, or screen contents in reports or files.
# Only a version/device summary and fixed error code are available to copy.
f = Swift("MindLog")
f.span("import MetricKit", "    /// How the phone is doing", """import UIKit

enum MindLog {
    static func add(_ words: String) {}
    static func brief(_ answer: String) -> String { "" }
""")
f.span("/// Everything about one phone", new=r'''@MainActor enum MindReport {
    static func text(_ fault: FlightFault? = nil, connection: String = "") -> String {
        [FlightReport.heading(fault), FlightReport.device, MindLog.vitals()].joined(separator: "\n")
    }
}
''')
f.save()

f = Swift("App")
f.span("    init() {\n        CrashNotes", "    @ViewBuilder private var root")
f.save()

f = Swift("FlightPath")
f.sub("import OSLog\n")
f.span("    private static let log=Logger", "    // With a VPN on")
f.span("        Self.log.notice(", "    func fact(", "    }\n")
f.save()

f = Swift("OnPhonePage")
f.sub("        case .waiting, .missing:", """        case .missing:
            Text("Local AI needs a supported iPhone with at least 8 GB of memory.")
        case .waiting:""")
f.sub("For fixing a problem. What you said, each step and any errors, only on your clipboard.",
      "Copies app and device versions and memory use. No speech or screen history.")
f.sub("Quick when you name what’s on screen. Slower than Skydive on bigger tasks, with more mistakes.",
      "Name the button you want to tap. Give one step at a time if Wobot gets stuck.")
f.sub("Ready. Nothing leaves this iPhone.", "Ready on this iPhone.")
f.save()

f = Swift("FaultView")
f.span("                footer: Brain.chosen", "                ScrollView(.horizontal)",
       '                footer: "Review this device and setup report before sharing it.") {\n')
f.save()

# Keep Apple's system picker, microphone, Network Extension and pairing consent.
# The final stage prepares the local model without an account selector.
f = Swift("FlightGuide")
f.span("    /// Opens the page about OpenRouter", "    private let mind")
f.sub("    private var page: Page {", """    private var page: Page {
        if !mind.present {
            return Page(title: "Local AI unavailable", words: "Wobot needs a supported iPhone with at least 8 GB of memory. No pairing or download is needed on this device.")
        }""")
f.sub("    @ViewBuilder private var mainButton: some View {\\n        if busy {".replace("\\n", "\n"),
      """    @ViewBuilder private var mainButton: some View {
        if !mind.present {
            Link("Check for updates", destination: URL(string: "https://ld0.org/yhwh/ios/#wobot")!)
                .buttonStyle(FlightButton())
        } else if busy {""")
f.sub(" || model.signingIn", count=2)
f.span("        if model.signingIn { return Page", "        if model.supportStep.busy")
f.sub(" You stay signed in.", " Your local AI stays installed.")
f.sub("Say what you need. Skydive opens apps, taps and types for you.",
      "Wobot can see the screen, open apps, tap and type while you watch.")
f.sub("**Connect.** Sign in with ChatGPT.", r"**Download.** Get the local AI (\(PhoneMind.size) GB).")
f.sub("You need Wi-Fi. The pairing stays on this iPhone.",
      "Use trusted Wi-Fi. The pairing stays on this iPhone. Wobot’s local VPN may interrupt yours.")
f.sub("Start a call, share your screen and say what you need.",
      "Tap Start, turn on Microphone and choose Share Entire Screen. Try “Open Calculator.”")
f.span("        if verified {\n", '        return Page(title: "Check your iPhone"',
       "        if verified { return local }\n")
f.span("                    } else if model.signingIn {", "                    } else {\n                        model.stop()")
f.span("    /// Any of the three is enough.", "    @ViewBuilder private var account:")
f.span("        else if model.brain.routed", "    private func check()", """    }
    @ViewBuilder private var otherAccount: some View {
        if fetching, case .failed = mind.state { CopyButton() }
    }
""")
f.sub("Skydive", "Wobot", count=2)
f.save()

f = Swift("SettingsPage")
f.sub("case signIn, router, pair", "case signIn, pair")
f.sub("    let use: (Brain) -> Void\n")
f.sub("    let signOut: () -> Void\n")
f.sub("    @State private var leaving = false\n")
f.sub('FlightPage(title: "Settings",', 'FlightPage(title: "Tools",')
f.sub("YourAIPage(brain: brain, use: use)", 'ChoicePage(title: "Local AI") { MindSections() }')
f.sub('FlightRow(title: "Your AI", icon: "sparkles") { RowArrow(value: "\\(brain.title)") }',
      'FlightRow(title: "Local AI", icon: "iphone") { RowArrow() }')
f.span('            FlightSection(title: "About")', '            Text("Mobile Dive ', f'''            FlightSection(title: "Wobot") {{
                Outside(title: "Check for updates", icon: "arrow.down.circle", link: URL(string: "{updates}")!)
                Outside(title: "Mobile Dive source", icon: "chevron.left.forwardslash.chevron.right", link: URL(string: "https://github.com/PallavAg/mobile-dive")!)
            }}
''')
f.sub("Mobile Dive source", "Upstream source")
f.sub("An independent app", "On-device speech and vision")
f.sub("Skydive can’t control", "Wobot can’t control")
f.save()

f = Swift("HelpPage")
f.span("    static let all = [", ".map(Suggestion.init)",
       '    static let all = ["Open Calculator", "Go home", "Open WhatsApp", "Scroll down"]')
f.span('        Topic(question: "What does OpenAI see?', '    ]\n    static let setup', '''        Topic(question: "What does Wobot see?", title: "Privacy", id: "privacy",
            words: "Wobot processes your entire screen, notifications and microphone on this iPhone while sharing. Wobot does not save a transcript or an action log. Apps you use may send data over the internet.",
            note: "Watch each action. End sharing before entering passwords or payment information."),
''')
f.span('        Topic(question: "Which ChatGPT plan', '    ]\n}', r'''        Topic(question: "What gets downloaded?", title: "Downloads", id: "download",
            words: "The local model is 2.6 GB. Keep at least 9 GB of storage free for setup. Setup may also download speech files and Apple’s control files. Spoken replies can download another voice.",
            note: "Use trusted Wi-Fi. Wobot needs no AI account."),
''')
f.sub("Tap Start Skydive,", "Tap Start,")
f.sub("**Stop.** Tap the sharing indicator at the top of the screen, or come back here.",
      "**End.** Tap End in Wobot or stop sharing from the top of the screen.")
f.sub("Skydive", "Wobot", count=3)
f.save()

f = Swift("FlightFault")
f.sub("Skydive can’t hear you", "Wobot can’t hear you")
f.sub("Skydive isn’t getting your screen", "Wobot isn’t getting your screen")
f.sub("Look for a newer Mobile Dive in TestFlight.", "Open Tools and tap **Check for updates**.")
f.span('        message: "Your screen or microphone stopped reaching OpenAI.",', "    static let guide =",
       '''        message: "iOS stopped sharing with Wobot.",
        steps: ["Tap **Start** again and choose **Share Entire Screen**.",
                "For voice commands, turn on **Microphone** in the sharing panel."])

''')
f.span('        .session("Ended."), .microphone, .noMedia,', '\n}', '        .session("Ended."), .microphone, .noMedia]')
f.save()

f = Swift("PilotAction")
f.sub('case .note: return "Skydive"', 'case .note: return "Wobot"')
f.save()

# Android's Grug control changes language and how much detail is visible.
# The permission and confirmation text is identical in either mode.
f = Swift("LiveView")
f.sub("    @State private var page: AuthorizationPage?", '    @AppStorage("grug") private var grug = true')
f.sub("case settings, help, options, router, mind", "case settings, help, mind")
f.sub(" && !model.signingIn")
f.sub(" || page != nil")
f.sub("page == nil, ")
f.sub(", page == nil")
f.span("            .onChange(of: model.account.browserURL)", "    }\n\n    private var home:")
f.sub(", router: { sheet = .router }, more: { sheet = .options }")
f.sub("                    if idle, !interrupted { MakerPills().padding(.horizontal, 22).padding(.top, 8) }\n", "")
f.sub(".preferredColorScheme(.light)", ".preferredColorScheme(.dark)")
f.sub("brain: model.brain, use: model.use,", "brain: model.brain,")
f.sub("}, signOut: model.signOut, close:", "}, close:")
f.span("                case .options:", "    /// The pairing and the check", """                }
            }
        }
    }

""")
f.sub("                FlightPointer().fill(FlightPalette.ink).frame(width: 17, height: 17)",
      '                Image(systemName: "face.smiling").font(.title2.weight(.semibold))')
f.span("                ShareLink(item: Maker.site)", "                if canSkip {", """                if !guided {
                    Toggle("Grug", isOn: $grug).font(.subheadline.weight(.semibold))
                        .fixedSize().tint(FlightPalette.good).padding(.trailing, 6)
                        .accessibilityIdentifier("wobot.grug")
                }
                tool("Help", "questionmark", id: "flight.help") { sheet = .help }
                tool("Tools", "gearshape", id: "flight.settings") { sheet = .settings }
""")
f.sub('        if model.signingIn { return "Finish signing in" }\n')
f.sub('        if model.signingIn { return "Approve in the browser, then come back here." }\n')
f.sub('            return "Ready when you are"', '            return grug ? "What need doing?" : "What would you like me to do?"')
f.sub('            if model.checked { return "Connection works" }', '            if model.checked { return grug ? "Hands work here" : "Connection works" }')
f.sub('case .live: return "Use any app. Come back here to reply or stop."',
      'case .live: return "Say what to do next. Tap End to stop sharing."')
f.sub("                if settled && !model.checked { Prompts() }", """                if settled {
                    if !model.checked { Prompts() }
                    VStack(alignment: .leading, spacing: 8) {
                        Label(grug ? "Tools ready" : "Paired · Local AI ready", systemImage: "checkmark.circle.fill")
                            .foregroundStyle(FlightPalette.good).font(.headline)
                        Label(grug ? "Mic on when start" : "Enable Microphone in the sharing panel", systemImage: "mic")
                            .font(.subheadline)
                        HStack {
                            Button(grug ? "Test hands" : "Test one tap") { showTest = true }
                                .accessibilityIdentifier("wobot.test")
                            Spacer()
                            Button(grug ? "Tools" : "Connection & voice") { sheet = .settings }
                        }
                        .buttonStyle(FlightTextButton(color: FlightPalette.good))
                    }
                    .padding(16).flightCard()
                }""")
f.sub('"Stop \\(model.brain.name)"', '"End"', count=2)
f.span("                } else if model.signingIn {", "                } else {\n                    model.stop()")
f.sub("if model.brain == .phone { sheet = .mind } else { model.signIn() }", "sheet = .mind")
f.sub('model.brain.own ? "Start talking" : "Start Skydive"', '"Start"')
f.span("        switch model.brain {", "    /// Only while the voice", '''        "Speech and vision run on this iPhone. Wobot can tap and type. End stops sharing."
    }
''')
f.span("        case .signIn: if model.brain", "        case .pair: setup.pair()", "        case .signIn: if !model.readyForLogin { sheet = .mind }\n")
f.span("/// Whoever likes it finds its maker")
f.sub("interrupted ? 0 : 216", "interrupted ? 0 : 148")
f.save()

f = Swift("FlightStyle")
f.span("/// Paper and ink.", "    private static func shade", """enum FlightPalette {
    static let ground = shade(0x172725)
    static let surface = shade(0x283736)
    static let soft = shade(0x354D43)
    static let line = shade(0x425650)
    static let ink = shade(0xF6FAF8)
    static let detail = shade(0xB3C4C0)
    static let good = shade(0xADD990)
    static let stop = shade(0xFF998C)

""")
f.sub("tone == .stop ? .white : FlightPalette.ground", "FlightPalette.ground")
f.sub("FlightPalette.stop : FlightPalette.ink, in: Capsule()", "FlightPalette.stop : FlightPalette.good, in: Capsule()")
f.span("                    CloudShape().fill", "                .frame(width: side, height: side)", """                    Circle().fill(FlightPalette.good.opacity(0.12 + power * 0.18))
                    Circle().stroke(FlightPalette.good.opacity(0.42), lineWidth: 1)
                    Image(systemName: symbol ?? (live ? "waveform" : "face.smiling"))
                        .font(.system(size: side * 0.52, weight: .medium))
                        .foregroundStyle(FlightPalette.good)
                }
""")
f.save()

# Closed-world checks on the generated Swift. The model and Apple setup
# downloads remain, while account and inference endpoints must be absent.
sources = "\n".join(path.read_text() for path in app.glob("*.swift"))
for token in ("openrouter.ai/", "chatgpt.com/", "auth.openai.com/", "on-this-iphone.log",
              "PhoneSession(", "RouterVault.", "model.signIn(", "LoginSheet(", "model.signingIn"):
    if token in sources:
        raise ValueError("Unexpected upstream path in Wobot: " + token)
for token in ("RouterCall(here: .shared)", "let ears: any CallEars = PhoneEars()",
              "try await here.ask(", "model.allow(false)", "model.allow(true)",
              "perform: model.start", "perform: model.stop", updates):
    if token not in sources:
        raise ValueError("Missing Wobot local path: " + token)
