#!/usr/bin/env python3
"""Apply after local.py, before prepare-local.py. Keep the iOS sharing picker
and screen freshness checks in both modes. Only Start can send a first draft."""
from pathlib import Path
import sys

app = Path(sys.argv[1]) / "iOS" / "App"


class Edit:
    def __init__(self, name):
        self.path = app / (name + ".swift")
        self.s = self.path.read_text()

    def sub(self, before, after, count=1):
        if self.s.count(before) != count:
            raise ValueError(f"{self.path}: unexpected matches for {before!r}")
        self.s = self.s.replace(before, after)

    def save(self):
        self.path.write_text(self.s)


f = Edit("SettingsPage")
f.sub("enum SpeechChoice {", '''enum SpeechChoice {
    static let inputKey = "wobot.useMicrophone"
    static var useMic: Bool { UserDefaults.standard.object(forKey: inputKey) as? Bool ?? true }''')
f.sub("    @State private var microphone =", """    @AppStorage(SpeechChoice.inputKey) private var useMic = true
    @State private var microphone =""")
f.sub("var muted: Bool { microphone == .denied }", "var muted: Bool { useMic && microphone == .denied }")
f.sub("                KeyboardChoice()", '''                KeyboardChoice()
                Switch(title: "Use microphone", icon: "mic", on: $useMic)''')
f.sub("if speaks { Switch(", "if speaks && useMic { Switch(")
f.save()

f = Edit("PhoneMind")
# A phone set to typing can finish setup even without speech assets. PhoneEars
# also installs missing language files on a later explicit voice start.
f.sub(r'''                MindLog.add("speech files for \(await PhoneEars.locale().identifier)")
                try await PhoneEars.install()''',
      "                if SpeechChoice.useMic { try await PhoneEars.install() }")
f.save()

f = Edit("Capture")
# Snapshot the choice at construction. A setting change cannot add audio to
# an existing share, even if an iOS permission was granted previously.
f.sub("    private let audio = CaptureAudio()", """    private let wantsMic: Bool
    private let audio = CaptureAudio()""")
f.sub("init(pose: ScreenPose?, pcm:", "init(pose: ScreenPose?, wantsMic: Bool, pcm:")
f.sub("        shown = pose\n        sink = pcm", """        shown = pose
        self.wantsMic = wantsMic
        sink = pcm""")
f.sub("current != nil && audioAt > 0", "current != nil && (!wantsMic || audioAt > 0)", 2)
f.sub("if audioAt > 0 { firstTracks", "if !wantsMic || audioAt > 0 { firstTracks")
f.sub("case .microphone:\n            guard sample.dataReadiness", "case .microphone:\n            guard wantsMic, sample.dataReadiness")
f.sub("    var onPicker: (() -> Void)?", "    let wantsMic: Bool\n    var onPicker: (() -> Void)?", 2)
f.sub("init(pose: ScreenPose? = nil, pcm:", "init(pose: ScreenPose? = nil, wantsMic: Bool, pcm:", 2)
f.sub("        self.pcm = pcm", "        self.wantsMic = wantsMic\n        self.pcm = pcm")
f.sub("-> Void) { super.init() }", "-> Void) { self.wantsMic = wantsMic; super.init() }")
f.sub("        let fromControl = onApproval != nil", "        let fromControl = onApproval != nil\n        let needsAudio = wantsMic")
f.sub("            if fromControl {\n                // Never prompt", """            if !needsAudio {
                granted = true // Screen-only. No recording permission is requested or used.
            } else if fromControl {
                // Never prompt""")
f.sub("settings.showsMicrophoneControl = true", "settings.showsMicrophoneControl = wantsMic")
f.sub("guard filter.isMicrophoneEnabled else", "guard !wantsMic || filter.isMicrophoneEnabled else")
f.sub(", filter.isMicrophoneEnabled else", ", !wantsMic || filter.isMicrophoneEnabled else", 2)
f.sub("            try configureAudio(&step)", """            if wantsMic { try configureAudio(&step) }
            else { systemSpeech = true } // Optional spoken replies use system playback.""")
# On iOS, the system picker controls microphone capture. Omit its control
# and do not attach an audio output or speech recognizer for screen-only use.
f.sub("PhoneMedia(pose: pose, pcm:", "PhoneMedia(pose: pose, wantsMic: wantsMic, pcm:")
f.sub("""            step = .microphone
            try stream.addStreamOutput(output, type: .microphone, sampleHandlerQueue: output.audioQueue)""",
      """            if wantsMic {
                step = .microphone
                try stream.addStreamOutput(output, type: .microphone, sampleHandlerQueue: output.audioQueue)
            }""")
f.sub("                    if stage == .live {\n                        switch microphone.step",
      """                    // Screen loss and lock detection above apply in both modes.
                    guard wantsMic else { continue }
                    if stage == .live {
                        switch microphone.step""")
f.sub("guard latestFrame != nil, lastAudioAt > 0", "guard latestFrame != nil, !wantsMic || lastAudioAt > 0")
f.save()

f = Edit("RouterCall")
# Retain the same frame observer and the same verified handoff to the driver.
# Type only never creates a speech recognizer or turns on the PCM input.
pump = '''                    active = true
                    pump = Task { [weak self] in
                        while !Task.isCancelled {
                            try? await Task.sleep(for: .milliseconds(20))
                            await self?.follow()
                        }
                    }
                    try await onConnected?()'''
f.sub(pump, "                    try await connectScreen()")
f.sub("    func connect(capture: PhoneCapture,", "    private func connectScreen() async throws {\n" +
      "\n".join(line[12:] for line in pump.splitlines()) + "\n    }\n    func connect(capture: PhoneCapture,")
f.sub("        var greeted = false, failures = 0", """        guard capture.wantsMic else {
            guard !closed else { return }
            try await connectScreen()
            return
        }
        var greeted = false, failures = 0""")
f.sub("        microphone.enabled = true", "        microphone.enabled = capture?.wantsMic == true")
f.sub("else { show(.listening) }", 'else if capture?.wantsMic == false { show(.wait, "Open Wobot to type") } else { show(.listening) }')
f.save()

f = Edit("FlightLive")
f.sub("    func start(){", """    func start(typed: String? = nil){
        // A shortcut must never submit the contents of a text field.
        guard SpeechChoice.useMic == (typed == nil) else {return}
        if let typed, typed.isEmpty || typed.utf8.count > 4000 {return}""")
f.sub("guard AVAudioApplication.shared.recordPermission != .denied", "guard typed != nil || AVAudioApplication.shared.recordPermission != .denied")
f.sub("        begin(test:false)\n", "        begin(test:false,typed:typed)\n")
f.sub("path initialPath:FlightPath?=nil){", "path initialPath:FlightPath?=nil,typed:String?=nil){")
f.sub("                    present(id)\n", "                    present(id,typed:typed)\n")
f.sub("resume = !test;", "resume = !test && typed == nil;")
f.sub("if problem.passes,tries<3", "if typed == nil,problem.passes,tries<3")
f.sub("private func present(_ id:UUID,fromControl:Bool=false){", '''private func present(_ id:UUID,fromControl:Bool=false,typed:String?=nil){
        guard SpeechChoice.useMic == (typed == nil) else {finish(nil,code:"input-changed");return}''')
f.sub("PhoneCapture(pose:driver?.pose.flatMap{$0.folds ? $0:nil})",
      "PhoneCapture(pose:driver?.pose.flatMap{$0.folds ? $0:nil},wantsMic:typed == nil)")
f.sub("self.todo=SharePanel.steps;self.todoNow=2", "self.todo=SharePanel.steps;self.todoNow=self.todo.count-1")
f.sub("        service.onConnected={ [weak self] in", """        var firstRequest = typed
        service.onConnected={ [weak self] in""")
f.sub("            try await self.home(id)\n", """            try await self.home(id)
            // The picker, Home transition, foreground app and first live frame
            // have all been verified. Consume once, never on reconnect.
            if let words = firstRequest {
                firstRequest = nil
                guard self.ready(id), self.session?.say(words) == true else {
                    throw FlightFault.noMedia
                }
            }
""")
for limit, count in (("3", 1), ("2", 3), ("1.6", 2)):
    f.sub("now-capture.lastAudioAt<" + limit, "(!capture.wantsMic || now-capture.lastAudioAt<" + limit + ")", count)
f.sub("capture.latestFrame != nil,capture.lastAudioAt>0,", "capture.latestFrame != nil,(!capture.wantsMic || capture.lastAudioAt>0),")
f.sub("if let capture,now-capture.lastAudioAt>", "if let capture,capture.wantsMic,now-capture.lastAudioAt>")
f.sub("if session?.voice.deliveredFrames==0", "if capture?.wantsMic == true, session?.voice.deliveredFrames==0")
f.sub("(frames==0 || session?.voice.deliveredFrames==0)", "(frames==0 || (capture?.wantsMic == true && session?.voice.deliveredFrames==0))")
# A type-only external launch cannot ask for the first command. Bring the
# shortcut into the app and leave the text field for the owner. End still works.
f.sub("        if let fault=missing {", """        guard SpeechChoice.useMic else {
            live.tell("Open Wobot to type a request and tap Start.")
            return
        }
        if let fault=missing {""")
f.sub("guard live.phase == .idle,!setup.busy,!setup.pairing,missing == nil,",
      "guard SpeechChoice.useMic,live.phase == .idle,!setup.busy,!setup.pairing,missing == nil,")
# The original in-call composer starts an action before returning to the app
# where it belongs. Wait for that exact app and a fresh frame before dispatch.
f.sub("    @discardableResult func reply(", "    private var switchingForReply = false\n    @discardableResult func reply(")
f.sub("        guard phase == .live,session?.say(words)==true else {return false}", """        if phase == .live, capture?.wantsMic == false, app.applicationState == .active {
            guard !switchingForReply, ask == nil, !words.isEmpty, words.utf8.count <= 4000,
                  let driver, let capture, outside > 0 else {return false}
            switchingForReply = true
            askedAt=now
            voice.stop()
            let id=ticket, target=outside, appID=lastApp, sent=now
            Task { [weak self] in
                guard let self, self.ticket == id, self.phase == .live else {return}
                defer { if self.ticket == id { self.switchingForReply = false } }
                if let appID { _=await driver.issue(.open("App"),app:appID,before:self.now+3) }
                else { await driver.bringBack(target) }
                while self.ticket == id, self.phase == .live, self.now-sent < 6 {
                    if self.ready(id), self.now-sent > 0.55, capture.lastFrameAt > sent,
                       let front=await driver.current(), front.valid, front.pid == target,
                       self.ready(id), self.ask == nil, self.session?.say(words) == true {return}
                    try? await Task.sleep(for:.milliseconds(80))
                }
                if self.ticket == id {self.finish(.session("Couldn’t return to the previous app. Start again."),code:"app-changed")}
            }
            return true
        }
        guard phase == .live,session?.say(words)==true else {return false}""")
f.sub("        ticket=id;tunnel=route;", "        switchingForReply=false\n        ticket=id;tunnel=route;")
f.save()

f = Edit("LiveView")
f.sub("    @State private var micDenied = AVAudioApplication.shared.recordPermission == .denied",
      '''    @AppStorage(SpeechChoice.inputKey) private var useMic = true
    @State private var permissionDenied = AVAudioApplication.shared.recordPermission == .denied
    private var micDenied: Bool { useMic && permissionDenied }
    @State private var firstDraft = ""
    @State private var incomingDraft = ""
    @State private var reviewDraft = false
    @FocusState private var composing: Bool
    private var firstWords: String { firstDraft.trimmingCharacters(in: .whitespacesAndNewlines) }''')
f.sub("if phase == .active { micDenied =", "if phase == .active { permissionDenied =")
f.sub("            .onChange(of: PhoneMind.shared.state)", """            .onChange(of: model.phase) { _, next in
                if next == .live { firstDraft = "" }
                if next == .stopping { draft = ""; writing = false }
            }
            .onChange(of: useMic) { _, mic in
                if mic { firstDraft = "" }
                composing = false
            }
            .onOpenURL { url in
                guard idle, sheet == nil, !showTest, !reviewDraft,
                      url.scheme == "wobot", url.host == "open",
                      url.path.isEmpty || url.path == "/", url.absoluteString.utf8.count <= 12500,
                      let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
                      query.count == 1, query[0].name == "prompt",
                      let value = query[0].value?.trimmingCharacters(in: .whitespacesAndNewlines),
                      !value.isEmpty, value.utf8.count <= 4000 else { return }
                incomingDraft = value
                reviewDraft = true
            }
            .alert(firstWords.isEmpty ? "Use these words?" : "Replace your draft?", isPresented: $reviewDraft) {
                Button("Cancel", role: .cancel) { incomingDraft = "" }
                Button("Review in Type only") {
                    guard idle else { incomingDraft = ""; return }
                    useMic = false
                    firstDraft = incomingDraft
                    incomingDraft = ""
                }
            } message: {
                Text(verbatim: incomingDraft)
            }
            .onChange(of: PhoneMind.shared.state)""")
f.sub("return FlightCloud(level: level,", 'return FlightCloud(symbol: useMic ? nil : "keyboard", level: level,')
f.sub('case .live: return model.ask == nil ? "Listening" : "Allow this step?"',
      'case .live: return model.ask == nil ? (useMic ? "Listening" : "Type only") : "Allow this step?"')
f.sub('case .live: return "Say what to do next. Tap End to stop sharing."',
      'case .live: return useMic ? "Say what to do next. Tap End to stop sharing." : "Type a request below. End stops sharing."')
f.sub('''                        Label(grug ? "Mic on when start" : "Enable Microphone in the sharing panel", systemImage: "mic")
                            .font(.subheadline)
''', "")
f.sub("    @ViewBuilder private var action: some View {", '''    private var startControls: some View {
        VStack(spacing: 10) {
            Toggle(isOn: $useMic) {
                Label(useMic ? (grug ? "Mic on when start" : "Use microphone") : "Type only",
                      systemImage: useMic ? "mic" : "mic.slash")
            }
            .tint(FlightPalette.good).accessibilityIdentifier("wobot.mic")
            if micDenied {
                primary("Open Settings", id: "microphone", perform: AppSettings.open)
            } else {
                if !useMic {
                    TextField("Type a request", text: $firstDraft, axis: .vertical)
                        .lineLimit(1...3).focused($composing).privacySensitive()
                        .padding(16).flightCard().accessibilityIdentifier("wobot.request")
                    if firstWords.utf8.count > 4000 {
                        Text("Shorten your request to start.").font(.footnote).foregroundStyle(FlightPalette.stop)
                    }
                }
                HStack(spacing: 10) {
                    primary(interrupted ? "Try again" : "Start", id: "start") {
                        composing = false
                        model.start(typed: useMic ? nil : firstWords)
                    }
                    .disabled(!useMic && (firstWords.isEmpty || firstWords.utf8.count > 4000))
                    if !interrupted { SpeakButton() }
                }
            }
        }
    }

    @ViewBuilder private var action: some View {''')
f.sub("""        } else if micDenied {
            primary("Open Settings", id: "microphone", perform: AppSettings.open)
        } else {
            HStack(spacing: 10) {
                primary(interrupted ? "Try again" : "Start", id: "start", perform: model.start)
                if !interrupted { SpeakButton() }
            }
        }""",
      """        } else {
            startControls
        }""")
f.sub('        "Speech and vision run on this iPhone. Wobot can tap and type. End stops sharing."',
      '''        useMic ? "Speech and vision run on this iPhone. Wobot can tap and type. End stops sharing."
            : "Start shares your screen with Wobot on this iPhone. The microphone stays off. End stops sharing."''')
f.sub("        model.start()\n", "        if useMic { model.start() } else { composing = true }\n")
f.sub('    static let steps = ["Turn on **Microphone**.", "Choose **Share Entire Screen**.", "Tap outside the panel to close it."]',
      '''    static var steps: [String] {
        (SpeechChoice.useMic ? ["Turn on **Microphone**."] : []) +
            ["Choose **Share Entire Screen**.", "Tap outside the panel to close it."]
    }''')
f.save()

f = Edit("FlightGuide")
f.sub('Tap Start, turn on Microphone and choose Share Entire Screen. Try “Open Calculator.”',
      'Tap Start and choose Share Entire Screen. Try “Open Calculator.” For typing, switch off the mic before Start.')
f.sub("iOS asks for your screen and microphone every time.", "iOS asks to share your screen each time. For voice, turn on Microphone in the sharing panel.")
f.save()

f = Edit("HelpPage")
f.sub("Tap Start, turn on Microphone and choose Share Entire Screen.",
      "For voice, turn on Microphone when sharing. For Type only, switch off the mic and type a request first. Tap Start and choose Share Entire Screen.")
f.sub("**Talk.** Say what you need. Wobot taps and types while you watch.",
      "**Ask.** Say what you need or return to Wobot to type another request.")
f.sub("notifications and microphone", "notifications and optional microphone")
f.sub('("mic", "Say it", "Wobot is still listening.")', '("mic", "Say it", "In voice mode, Wobot is still listening.")')
f.save()

for item, required in {
    "Capture": ["if !needsAudio", "guard wantsMic, sample.dataReadiness",
                "settings.showsMicrophoneControl = wantsMic", "guard filter.style == .display",
                "try stream.addStreamOutput(output, type: .screen", "latestFrame != nil, !wantsMic || lastAudioAt > 0"],
    "FlightLive": ["guard self.ready(id)", "guard tunnel?.connected==true",
                   "capture.latestFrame != nil,(!capture.wantsMic ||", "app.isProtectedDataAvailable"],
    "RouterCall": ["guard capture.wantsMic else", "let ears: any CallEars = PhoneEars()", "try await connectScreen()"],
    "LiveView": ["wobot.mic", "wobot.request", "flight.reply", "model.allow(true)", "model.allow(false)"]
}.items():
    source = Edit(item).s
    for text in required:
        if text not in source:
            raise ValueError(f"Missing {item} check: {text}")
