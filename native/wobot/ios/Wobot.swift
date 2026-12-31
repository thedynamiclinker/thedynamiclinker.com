import SwiftUI
import Combine
import PhotosUI
import AVFoundation
import CoreImage.CIFilterBuiltins

@main struct WobotApp: App {
    var body: some Scene { WindowGroup { Home() } }
}

@MainActor final class Assistant: ObservableObject {
    @Published var connected = false
    @Published var busy = false
    @Published var response = ""
    @Published var message = ""
    @Published var selected = -1
    private var bridge: PlanBridge?
    private var request = UUID()

    func run(_ op: String, _ data: [String: Any] = [:]) async {
        if bridge == nil {
            guard let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                .flatMap({ $0.windows }).first(where: { $0.isKeyWindow }), let root = window.rootViewController else {
                message = "Open Wobot again to finish connecting."
                return
            }
            bridge = PlanBridge(presenter: root)
        }
        guard let bridge = bridge, !busy || op == "cancel" else { return }
        let id = UUID()
        request = id
        busy = true
        message = ""
        if op == "ask" || op == "signOut" { response = "" }
        let packet = await bridge.perform(op, data) { _,_ in }
        guard request == id else { return }
        selected = packet["selected"] as? Int ?? -1
        let accounts = packet["accounts"] as? [[String:Any]] ?? []
        connected = accounts.indices.contains(selected) && accounts[selected]["connected"] as? Bool == true
        message = packet["message"] as? String ?? ""
        if let result = packet["result"] as? String { response = result }
        busy = false
    }
}

struct Home: View {
    @StateObject private var agent = Assistant()
    @StateObject private var reader = ReadAloud()
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("readVoice") private var voiceID = ""
    @AppStorage("stopWhenITalk") private var interruptible = false
    @State private var micDenied = false
    @AppStorage("grug") private var grug = true
    @State private var prompt = ""
    @State private var image: UIImage?
    @State private var picker: PhotosPickerItem?
    @State private var imageError = false
    @State private var showQR = false
    @State private var pending: String?
    @FocusState private var editing: Bool
    private let leaf = Color(red: 0.68, green: 0.86, blue: 0.56)
    private let dark = Color(red: 0.09, green: 0.15, blue: 0.15)
    private var clean: String { prompt.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment:.leading, spacing:20) {
                    HStack {
                        Label("Wobot", systemImage:"face.smiling.inverse").font(.largeTitle.bold())
                        Spacer()
                        Toggle("Grug",isOn:$grug).fixedSize()
                    }
                    Text(grug ? "What need doing?" : "What would you like help with?").font(.title2.bold())
                    TextField(grug ? "Type or use keyboard mic" : "Describe the task", text:$prompt, axis:.vertical)
                        .lineLimit(3...8).focused($editing)
                        .simultaneousGesture(TapGesture().onEnded { reader.stop() })
                        .padding().background(.white.opacity(0.08),in:RoundedRectangle(cornerRadius:16))
                    HStack {
                        PhotosPicker(selection:$picker,matching:.images) {
                            Label(grug ? "Show screen" : "Choose screenshot",systemImage:"photo")
                        }
                        if let image = image {
                            Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:80)
                            Button("Remove") { reader.stop(); self.image = nil; picker = nil }
                        }
                    }
                    if imageError { Text("Couldn’t open that image. Choose another.").foregroundStyle(.orange) }
                    Text(grug ? "You tap. Wobot tell where. Only words and picture you send go to ChatGPT." :
                        "iOS lets Wobot guide you with a chosen screenshot. Sending shares your message and any selected picture with OpenAI.").font(.footnote).foregroundStyle(.secondary)
                    if agent.busy {
                        HStack { ProgressView(); Button("Cancel") { Task { await agent.run("cancel") } } }
                    } else if !agent.connected {
                        Button("Connect ChatGPT") {
                            Task { await agent.run("login",["index":agent.selected,"consent":true]) }
                        }.buttonStyle(.borderedProminent)
                    } else {
                        Button { ask() } label: {
                            Text(grug ? "Ask Wobot" : "Send to ChatGPT").bold().frame(maxWidth:.infinity,minHeight:38)
                        }.buttonStyle(.borderedProminent).disabled(clean.isEmpty && image == nil)
                    }
                    if !agent.message.isEmpty { Text(agent.message).foregroundStyle(.orange) }
                    if !agent.response.isEmpty {
                        readControls
                        Text(agent.response).textSelection(.enabled)
                    }
                    Divider()
                    Button { reader.stop(); showQR = true } label: { Label("Send draft to Android",systemImage:"qrcode") }
                        .disabled(clean.isEmpty || clean.utf8.count > 700)
                    if clean.utf8.count > 700 { Text("Shorten the draft to fit a QR code.").font(.footnote) }
                    if agent.connected { Button("Sign out",role:.destructive) { reader.stop(); Task { await agent.run("signOut") } }.disabled(agent.busy) }
                }.frame(maxWidth:600).padding(22)
            }.scrollDismissesKeyboard(.interactively)
            .background(dark.ignoresSafeArea())
            .toolbar {
                ToolbarItemGroup(placement:.keyboard) { Spacer(); Button("Done") { editing = false } }
                ToolbarItem(placement: .navigationBarTrailing) {
                    if reader.speaking { Button("Stop") { reader.stop() }.bold() }
                }
            }
            .sheet(isPresented:$showQR) { qrSheet }
            .alert("Use this draft?", isPresented:Binding(get:{pending != nil}, set:{if !$0 { pending = nil }})) {
                Button("Use draft") { prompt = pending ?? ""; image = nil; picker = nil }
                Button("Cancel",role:.cancel) {}
            } message: { Text(pending ?? "") }
        }.tint(leaf).preferredColorScheme(.dark)
        .task { await agent.run("status") }
        .onChange(of: agent.response) { reader.prepare($0) }
        .onChange(of: prompt) { _ in reader.stop() }
        .onChange(of: editing) { if $0 { reader.stop() } }
        .onChange(of: scenePhase) { if $0 != .active { reader.stop() } }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification).receive(on: RunLoop.main)) { note in
            if note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue {
                reader.stop()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.mediaServicesWereResetNotification).receive(on: RunLoop.main)) { _ in reader.stop() }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.routeChangeNotification).receive(on: RunLoop.main)) { note in
            if note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
                reader.stop()
            }
        }
        .onDisappear { reader.stop() }
        .onOpenURL { url in
            guard url.scheme == "wobot", url.host == "open",
                  let text = URLComponents(url:url,resolvingAgainstBaseURL:false)?.queryItems?.first(where:{$0.name=="prompt"})?.value,
                  !text.isEmpty else { return }
            reader.stop()
            pending = String(text.prefix(2000))
        }
        .task(id:picker) {
            image = nil
            imageError = false
            guard let item = picker else { return }
            reader.stop()
            guard let data = try? await item.loadTransferable(type:Data.self), let source = UIImage(data:data) else {
                if !Task.isCancelled { imageError = true }
                return
            }
            guard !Task.isCancelled else { return }
            let ratio = min(1, 1600 / max(source.size.width, source.size.height))
            let size = CGSize(width:source.size.width*ratio, height:source.size.height*ratio)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            image = UIGraphicsImageRenderer(size:size,format:format).image { _ in source.draw(in:CGRect(origin:.zero,size:size)) }
        }
    }

    @ViewBuilder private var readControls: some View {
        HStack {
            Button {
                if reader.speaking { reader.stop() }
                else {
                    editing = false
                    reader.read(agent.response, voiceID: voiceID, interruptible: interruptible)
                }
            } label: {
                Label(reader.speaking ? "Stop" : "Read aloud", systemImage: reader.speaking ? "stop.fill" : "speaker.wave.2")
            }.buttonStyle(.bordered)
            if !reader.voices.isEmpty {
                Menu {
                    Button("Automatic · \(reader.voices.first?.name ?? "System")") { reader.stop(); voiceID = "" }
                    ForEach(reader.voices, id: \.identifier) { voice in
                        Button("\(voice.name) · \(voice.language)") { reader.stop(); voiceID = voice.identifier }
                    }
                } label: {
                    Label(reader.voices.first { $0.identifier == voiceID }?.name ?? "Voice", systemImage: "waveform")
                        .lineLimit(1)
                }
            }
            Spacer()
            ShareLink(item:agent.response)
        }
        if #available(iOS 17, *) {
            Toggle("Stop when I talk", isOn: Binding(get: { interruptible }, set: { enabled in
                reader.stop()
                micDenied = false
                guard enabled else { interruptible = false; return }
                AVAudioApplication.requestRecordPermission { granted in
                    DispatchQueue.main.async {
                        interruptible = granted
                        micDenied = !granted
                    }
                }
            }))
            if micDenied {
                Text("Allow microphone access in Settings to interrupt by voice.").font(.footnote).foregroundStyle(.orange)
            } else if interruptible {
                Text(reader.warning.isEmpty ? "The mic detects speech only during read-aloud. Audio stays on this device." : reader.warning)
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    private func ask() {
        reader.stop()
        editing = false
        var data: [String:Any] = ["input":clean.isEmpty ? "Explain this screenshot." : clean, "grug":grug]
        if let image = image { data["jpeg"] = image.jpegData(compressionQuality:0.82)?.base64EncodedString() }
        Task { await agent.run("ask",data) }
    }
    private var qrSheet: some View {
        VStack(spacing:16) {
            Text("Scan with the Android camera").font(.title2.bold())
            if let code = qr() {
                Image(uiImage:code).interpolation(.none).resizable().scaledToFit().padding().background(.white)
            } else { Text("Try a shorter prompt.") }
            Text("Only the draft text is in this code. Review it before sending.").font(.footnote)
            Button("Done") { showQR = false }
        }.padding()
    }
    private func qr() -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        guard let encoded = clean.addingPercentEncoding(withAllowedCharacters:.alphanumerics) else { return nil }
        filter.message = Data(("https://ld0.org/wobot/#prompt=" + encoded).utf8)
        filter.correctionLevel = "L"
        guard let output = filter.outputImage,
              let cg = CIContext().createCGImage(output, from:output.extent) else { return nil }
        return UIImage(cgImage:cg)
    }
}
