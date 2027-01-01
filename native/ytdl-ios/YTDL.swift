import SwiftUI
import UIKit
import UniformTypeIdentifiers
import QuickLook

@main
@MainActor
struct YTDLApp: App {
    @StateObject private var downloader = Downloader()

    var body: some Scene {
        WindowGroup {
            DownloadView(downloader: downloader)
                .preferredColorScheme(.dark)
                .tint(Palette.mint)
                #if targetEnvironment(simulator)
                .task { await LaunchTest.run() }
                #endif
        }
    }
}

private enum Palette {
    static let ink = Color(red: 16/255, green: 29/255, blue: 32/255)
    static let panel = Color(red: 34/255, green: 53/255, blue: 56/255)
    static let light = Color(red: 241/255, green: 246/255, blue: 236/255)
    static let muted = Color(red: 186/255, green: 203/255, blue: 199/255)
    static let mint = Color(red: 168/255, green: 233/255, blue: 198/255)
    static let border = Color(red: 67/255, green: 89/255, blue: 90/255)
}

private extension Mode {
    var label: String {
        switch self {
        case .video: return "Video"
        case .mp3: return "MP3"
        case .best: return "Best video"
        }
    }

    var detail: String {
        switch self {
        case .video: return "Video with sound, automatic quality"
        case .mp3: return "Audio only, converted to MP3"
        case .best: return "Best video and audio, merged when needed"
        }
    }
}

@MainActor
private struct DownloadView: View {
    @ObservedObject var downloader: Downloader
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var textSize
    @AppStorage("mode") private var mode: Mode = .video
    @AppStorage("clean") private var clean = true
    @State private var link = ""
    @State private var title = ""
    @State private var prefix = ""
    @State private var warning: String?
    @State private var preview: URL?
    @State private var showingFiles = false
    @State private var queuedLink: URL?
    @FocusState private var focused: Field?

    private enum Field: Hashable { case link, title, prefix }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                header
                Group {
                    source
                    formats
                    naming
                }
                .disabled(downloader.busy)
                if let file = downloader.latest, FileManager.default.fileExists(atPath: file.path) {
                    recent(file)
                }
                Label(filesLocation, systemImage: "folder")
                    .font(.footnote)
                    .foregroundStyle(Palette.muted)
                    .frame(maxWidth: .infinity)
            }
            .frame(maxWidth: 580)
            .padding(20)
        }
        .frame(maxWidth: .infinity)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { actionBar }
        .background(Palette.ink.ignoresSafeArea())
        .foregroundStyle(Palette.light)
        .quickLookPreview($preview)
        .sheet(isPresented: $showingFiles) { SavedFiles() }
        .onOpenURL { receive(Options.sharedLink($0)) }
        .onAppear { checkInbox() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { checkInbox() }
        }
        .onChange(of: downloader.busy) { _, busy in
            if !busy { checkInbox() }
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Image(systemName: "chevron.down.2")
                .font(.title3.bold())
                .foregroundStyle(Palette.ink)
                .frame(width: 42, height: 42)
                .background(Palette.mint, in: RoundedRectangle(cornerRadius: 12))
                .accessibilityHidden(true)
            Text("YTDL").font(.title.bold()).accessibilityAddTraits(.isHeader)
            Spacer()
            Button {
                focused = nil
                showingFiles = true
            } label: {
                Label("Saved", systemImage: "folder")
                    .font(.subheadline.weight(.semibold))
                    .frame(minHeight: 44)
                    .foregroundStyle(Palette.mint)
            }
        }
    }

    private var source: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Share a video to YTDL or paste its link.")
                .foregroundStyle(Palette.muted)
            HStack(spacing: 10) {
                HStack(spacing: 6) {
                    TextField("Video link", text: $link)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focused, equals: .link)
                        .onChange(of: link) { _, _ in warning = nil }
                        .onSubmit { focused = nil }
                    if !link.isEmpty {
                        Button {
                            link = ""
                            title = ""
                            focused = .link
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(Palette.muted)
                                .frame(width: 32, height: 44)
                        }
                        .accessibilityLabel("Clear link")
                    }
                }
                .entryStyle(active: focused == .link)
                PasteButton(supportedContentTypes: [.url, .plainText]) { items in
                    guard let item = items.first else { return }
                    if item.canLoadObject(ofClass: NSURL.self) {
                        item.loadObject(ofClass: NSURL.self) { result, _ in
                            let text = (result as? URL)?.absoluteString ?? ""
                            DispatchQueue.main.async { receive(Options.firstLink(text)) }
                        }
                    } else {
                        item.loadObject(ofClass: NSString.self) { result, _ in
                            let text = result as? String ?? ""
                            DispatchQueue.main.async { receive(Options.firstLink(text)) }
                        }
                    }
                }
                .labelStyle(.titleOnly)
                .controlSize(.large)
                .fixedSize()
            }
        }
    }

    private var formats: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text("Save as").font(.headline)
            let layout = textSize.isAccessibilitySize ?
                AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))
            layout {
                ForEach(Mode.allCases, id: \.self) { choice in
                    Button {
                        mode = choice
                        focused = nil
                    } label: {
                        Text(choice.label)
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .foregroundStyle(mode == choice ? Palette.ink : Palette.light)
                            .background(mode == choice ? Palette.mint : Palette.panel,
                                        in: RoundedRectangle(cornerRadius: 13))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(mode == choice ? .isSelected : [])
                }
            }
            Text(mode.detail).font(.subheadline).foregroundStyle(Palette.muted)
        }
    }

    private var naming: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("File name").font(.headline)
            TextField("Use the video title", text: $title)
                .focused($focused, equals: .title)
                .entryStyle(active: focused == .title)
                .submitLabel(.next)
                .onSubmit { focused = .prefix }
            TextField("Optional prefix", text: $prefix)
                .focused($focused, equals: .prefix)
                .entryStyle(active: focused == .prefix)
                .onSubmit { focused = nil }
            Toggle("Lowercase with hyphens", isOn: $clean)
                .tint(Color(red: 0.15, green: 0.54, blue: 0.41))
                .frame(minHeight: 44)
            Label(exampleName, systemImage: mode == .mp3 ? "waveform" : "film")
                .font(.footnote)
                .lineLimit(2)
                .truncationMode(.middle)
                .foregroundStyle(Palette.mint)
        }
    }

    private var exampleName: String {
        let name = Options.fileName("Video Title", ext: mode == .mp3 ? "mp3" : "",
            prefix: prefix.trimmingCharacters(in: .whitespacesAndNewlines),
            title: title.trimmingCharacters(in: .whitespacesAndNewlines), clean: clean)
        return mode == .mp3 ? name : name + "  ·  original extension"
    }

    private func recent(_ file: URL) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Recently saved", systemImage: "checkmark.circle.fill")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Palette.mint)
            Text(file.lastPathComponent)
                .lineLimit(2)
                .truncationMode(.middle)
            HStack(spacing: 24) {
                Button { preview = file } label: { Label("Open", systemImage: "eye") }
                ShareLink(item: file)
            }
            .font(.subheadline.weight(.semibold))
            .frame(minHeight: 44)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 16))
    }

    private var actionBar: some View {
        VStack(alignment: .leading, spacing: 10) {
            if downloader.busy {
                if let fraction = downloader.progress {
                    ProgressView(value: fraction)
                        .accessibilityLabel("Download progress")
                    Text(fraction, format: .percent.precision(.fractionLength(0)))
                        .font(.caption.monospacedDigit())
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            if let warning {
                Text(warning).font(.footnote).foregroundStyle(.orange)
            } else if !downloader.status.isEmpty {
                Text(downloader.status).font(.footnote).lineLimit(4)
            }
            Button(action: submit) {
                Label(downloader.busy ? "Cancel download" : mode == .mp3 ? "Download MP3" : "Download video",
                      systemImage: downloader.busy ? "xmark" : "arrow.down.to.line")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .foregroundStyle(downloader.busy ? Palette.light : Palette.ink)
                    .background(downloader.busy ? Palette.panel : Palette.mint,
                                in: RoundedRectangle(cornerRadius: 15))
            }
            .buttonStyle(.plain)
        }
        .frame(maxWidth: 580)
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(Palette.ink)
    }

    private func submit() {
        if downloader.busy {
            downloader.cancel()
            return
        }
        guard let url = Options.firstLink(link) else {
            warning = "Enter an HTTPS video link."
            focused = .link
            return
        }
        focused = nil
        warning = nil
        link = url.absoluteString
        downloader.start(Options(url: url, mode: mode, prefix: prefix, title: title, clean: clean))
    }

    private func checkInbox() {
        guard !downloader.busy else { return }
        if let url = Inbox.take() ?? queuedLink {
            queuedLink = nil
            receive(url)
        }
    }

    private func receive(_ url: URL?) {
        guard let url, let safe = Options.firstLink(url.absoluteString) else {
            warning = "Share or paste an HTTPS video link."
            return
        }
        if downloader.busy {
            queuedLink = safe
            return
        }
        focused = nil
        showingFiles = false
        preview = nil
        warning = nil
        if link != safe.absoluteString { title = "" }
        link = safe.absoluteString
    }
}

@MainActor private var filesLocation: String {
    UIDevice.current.userInterfaceIdiom == .pad ? "Files › On My iPad › YTDL" : "Files › On My iPhone › YTDL"
}

private extension View {
    func entryStyle(active: Bool) -> some View {
        self.padding(.horizontal, 13)
            .frame(minHeight: 50)
            .overlay(RoundedRectangle(cornerRadius: 13).stroke(active ? Palette.mint : Palette.border))
    }
}

@MainActor
private struct SavedFiles: View {
    @Environment(\.dismiss) private var dismiss
    @State private var preview: URL?
    @State private var files: [URL] = []

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(files, id: \.self) { file in
                        HStack {
                            Button { preview = file } label: {
                                Text(file.lastPathComponent)
                                    .foregroundStyle(Palette.light)
                                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                    .contentShape(Rectangle())
                            }
                            ShareLink(item: file)
                                .labelStyle(.iconOnly)
                                .accessibilityLabel("Share \(file.lastPathComponent)")
                        }
                        .buttonStyle(.borderless)
                    }
                    .listRowBackground(Palette.panel)
                } footer: {
                    Text(filesLocation)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Palette.ink)
            .overlay {
                if files.isEmpty {
                    ContentUnavailableView("No saved files", systemImage: "tray",
                                           description: Text("Completed downloads appear here."))
                }
            }
            .navigationTitle("Saved")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .onAppear {
                let keys: Set<URLResourceKey> = [.isRegularFileKey, .contentModificationDateKey]
                let directory = URL.documentsDirectory
                let urls = (try? FileManager.default.contentsOfDirectory(at: directory,
                    includingPropertiesForKeys: Array(keys), options: [.skipsHiddenFiles])) ?? []
                let dated = urls.compactMap { url -> (URL, Date)? in
                    guard let info = try? url.resourceValues(forKeys: keys), info.isRegularFile == true else { return nil }
                    return (url, info.contentModificationDate ?? .distantPast)
                }
                files = dated.sorted { $0.1 > $1.1 }.map { $0.0 }
            }
            .quickLookPreview($preview)
        }
    }
}
