import AVFoundation
import NaturalLanguage
import SwiftUI

@MainActor final class ReadAloud: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    @Published private(set) var voices: [AVSpeechSynthesisVoice] = []
    @Published private(set) var warning = ""
    @Published private var current: AVSpeechSynthesizer?
    private var detector: AVAudioEngine?
    private var restoreSession: (() -> Void)?
    var speaking: Bool { current != nil }

    func prepare(_ response: String) {
        stop()
        warning = ""
        guard !response.isEmpty else { voices = []; return }
        let system = AVSpeechSynthesisVoice.currentLanguageCode()
        var language = system
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(String(response.prefix(1000)))
        if let guess = recognizer.dominantLanguage,
           recognizer.languageHypotheses(withMaximum: 1)[guess, default: 0] >= 0.75,
           guess.rawValue.split(separator: "-").first != system.split(separator: "-").first {
            language = guess.rawValue
        }
        let preferred = AVSpeechSynthesisVoice(language: language)
        let locale = preferred?.language ?? language
        let base = locale.split(separator: "-").first
        voices = AVSpeechSynthesisVoice.speechVoices().filter { voice in
            if #available(iOS 17, *), voice.voiceTraits.contains(.isNoveltyVoice) { return false }
            return voice.language.split(separator: "-").first == base
        }.sorted { left, right in
            if left.quality != right.quality { return left.quality.rawValue > right.quality.rawValue }
            if left.language != right.language { return left.language == locale }
            return left.identifier == preferred?.identifier && right.identifier != preferred?.identifier
        }
        if voices.isEmpty, let preferred = preferred { voices = [preferred] }
    }

    func read(_ response: String, voiceID: String, interruptible: Bool) {
        guard !speaking, !response.isEmpty else { return }
        // Speak link labels and formatted words without reading out Markdown.
        let plain = try? AttributedString(markdown: response, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))
        let text = (plain.map { String($0.characters) } ?? response)
            .replacingOccurrences(of: #"(?m)^\h*(?:#{1,6}|[-*•])\h+"#, with: "", options: .regularExpression)
        let utterance = AVSpeechUtterance(string: text.isEmpty ? response : text)
        utterance.voice = voices.first { $0.identifier == voiceID } ?? voices.first
        utterance.prefersAssistiveTechnologySettings = true
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.96

        let synth = AVSpeechSynthesizer()
        synth.usesApplicationAudioSession = true
        synth.delegate = self
        current = synth
        warning = ""
        if #available(iOS 17, *), interruptible {
            do { try monitor(synth) }
            catch {
                releaseMonitor()
                warning = "Can’t detect speech right now. Tap Stop to interrupt."
            }
        }
        guard current === synth else { return }
        synth.speak(utterance)
        // A voice or audio route can disappear before the first delegate callback.
        Task { @MainActor [weak self, weak synth] in
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            guard let synth = synth, self?.current === synth, !synth.isSpeaking else { return }
            self?.stop()
        }
    }

    // Use Apple's echo-cancelled, muted speech events only. No audio tap or transcript.
    @available(iOS 17, *)
    private func monitor(_ synth: AVSpeechSynthesizer) throws {
        let session = AVAudioSession.sharedInstance()
        guard AVAudioApplication.shared.recordPermission == .granted else { throw Detection.unavailable }
        let category = session.category, mode = session.mode, options = session.categoryOptions
        restoreSession = {
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
            try? session.setCategory(category, mode: mode, options: options)
        }
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetooth])
        try session.setActive(true)
        guard session.isInputAvailable else { throw Detection.unavailable }
        let engine = AVAudioEngine()
        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        input.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else { throw Detection.unavailable }
        guard input.setMutedSpeechActivityEventListener({ @Sendable [weak self, weak synth] event in
            guard event == .started, let synth = synth else { return }
            Task { @MainActor [weak self] in
                guard self?.current === synth else { return }
                self?.stop()
            }
        }) else { throw Detection.unavailable }
        input.isVoiceProcessingInputMuted = true
        detector = engine
        engine.mainMixerNode.outputVolume = 0
        engine.connect(input, to: engine.mainMixerNode, format: nil)
        try engine.start()
    }
    private enum Detection: Error { case unavailable }

    private func releaseMonitor() {
        if #available(iOS 17, *), let engine = detector {
            _ = engine.inputNode.setMutedSpeechActivityEventListener(nil)
            engine.stop()
            detector = nil
        }
        restoreSession?()
        restoreSession = nil
    }

    func stop() {
        guard let synth = current else { return }
        current = nil
        synth.delegate = nil
        synth.stopSpeaking(at: .immediate)
        releaseMonitor()
    }

    private nonisolated func finished(_ synth: AVSpeechSynthesizer) {
        Task { @MainActor [weak self] in
            guard self?.current === synth else { return }
            self?.current = nil
            self?.releaseMonitor()
        }
    }
    nonisolated func speechSynthesizer(_ synth: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        finished(synth)
    }
    nonisolated func speechSynthesizer(_ synth: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        finished(synth)
    }
}
