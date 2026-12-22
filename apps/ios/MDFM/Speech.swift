// The station's voices: Apple's speech voices rendered to audio (never played directly).
// Why: when iOS speaks out loud itself, it interrupts the page's music. Here each line becomes a WAV that the engine mixes in
// like any other sound, as `say` does in the Mac app (apps/radio/src/main/tts.js). Nothing leaves the phone.
import AVFoundation

@MainActor
final class Speech: NSObject, AVSpeechSynthesizerDelegate {
    typealias Done = (Data?) -> Void
    private struct Job { let key: String; let text: String; let voice: String; let rate: Double; let pitch: Double; let done: Done }
    private var jobs: [Job] = []                 // waiting lines, one spoken at a time
    private var synth: AVSpeechSynthesizer?      // the one at work (kept alive until it finishes)
    private var turn = 0                         // which line is being made; late callbacks from an older one are ignored
    private var cache: [(key: String, wav: Data)] = []   // the last 40 lines (station IDs repeat), newest last
    private var spoken: (() -> Void)?            // finishes the line being made (the delegate's way in)
    private let limit = 24                       // more waiting lines than this are refused; the page then carries on without

    /// Renders text; done gets 16-bit mono WAV data, or nil if it couldn't. rate and pitch: 1 = normal.
    func render(text raw: String, voice: String, rate: Double, pitch: Double, done: @escaping Done) {
        let text = String(raw.replacingOccurrences(of: "[[", with: " ").replacingOccurrences(of: "]]", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines).prefix(1500))
        let key = "\(voice)|\(rate)|\(pitch)|\(text)"
        if let hit = cache.first(where: { $0.key == key }) { done(hit.wav); return }
        guard !text.isEmpty, jobs.count < limit else { done(nil); return }
        jobs.append(Job(key: key, text: text, voice: voice, rate: rate, pitch: pitch, done: done))
        if synth == nil { next() }
    }

    private func next() {
        guard !jobs.isEmpty else { return }
        let job = jobs.removeFirst(), s = AVSpeechSynthesizer(), sink = WavSink()
        synth = s; turn += 1
        let mine = turn
        let finish: @MainActor (Data?) -> Void = { [weak self] wav in
            guard let self, self.turn == mine, self.synth != nil else { return }
            self.synth = nil; self.spoken = nil
            if let wav { self.cache.append((job.key, wav)); if self.cache.count > 40 { self.cache.removeFirst() } }
            job.done(wav); self.next()
        }
        // Two signs that a line is done, whichever comes first: an empty piece of audio, or the synthesizer saying so.
        spoken = { finish(sink.wav()) }
        s.delegate = self
        let line = AVSpeechUtterance(string: job.text)
        line.voice = Self.pick(job.voice)
        // Apple's scale is uneven: 0.5 is normal and 1.0 is about four times as fast, so only half of a change is applied.
        line.rate = min(0.62, max(0.35, AVSpeechUtteranceDefaultSpeechRate * Float(1 + (job.rate - 1) * 0.5)))
        line.pitchMultiplier = Float(min(2, max(0.5, job.pitch)))
        s.write(line) { @Sendable buffer in                                 // called off the main thread, a piece at a time; an empty piece ends it
            guard let pcm = buffer as? AVAudioPCMBuffer else { return }
            if pcm.frameLength > 0 { sink.add(pcm) } else { let wav = sink.wav(); Task { @MainActor in finish(wav) } }
        }
        Task { @MainActor in                                      // iOS can stall a line (a locked phone): give up, so the rest still get made
            try? await Task.sleep(nanoseconds: 12_000_000_000)
            #if DEBUG
            if RadioHost.selfTest, self.turn == mine, self.synth != nil { RadioHost.log.notice("SELFTEST voice stalled: \(sink.state, privacy: .public) voice \(line.voice?.identifier ?? "none", privacy: .public) of \(AVSpeechSynthesisVoice.speechVoices().count)") }
            #endif
            finish(nil)
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let who = ObjectIdentifier(synthesizer)
        Task { @MainActor in if let s = self.synth, ObjectIdentifier(s) == who { self.spoken?() } }
    }

    /// The best installed English voice with this name (premium, then enhanced, then the small built-in one), else a default.
    private static func pick(_ name: String) -> AVSpeechSynthesisVoice? {
        let short = (name.components(separatedBy: " (").first ?? name).lowercased()
        let voices = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") }
        let best = { (list: [AVSpeechSynthesisVoice]) in list.max { $0.quality.rawValue < $1.quality.rawValue } }
        return best(voices.filter { !short.isEmpty && $0.name.lowercased().hasPrefix(short) }) ?? AVSpeechSynthesisVoice(language: "en-US")
    }
}

/// Collects a spoken line's pieces as 16-bit mono samples and wraps them as a WAV file. Safe to fill from any thread.
private final class WavSink: @unchecked Sendable {
    private let lock = NSLock()
    private var samples = Data()
    private var rate = 22050, pieces = 0
    var state: String { lock.lock(); defer { lock.unlock() }; return "\(pieces) pieces, \(samples.count) bytes" }   // for the self-test

    func add(_ b: AVAudioPCMBuffer) {
        lock.lock(); defer { lock.unlock() }
        rate = Int(b.format.sampleRate); pieces += 1
        let n = Int(b.frameLength), step = b.stride
        var out = [Int16](repeating: 0, count: n)
        if let f = b.floatChannelData { for i in 0..<n { out[i] = Int16(max(-1, min(1, f[0][i * step])) * 32767) } }
        else if let s = b.int16ChannelData { for i in 0..<n { out[i] = s[0][i * step] } }
        else { return }
        out.withUnsafeBytes { samples.append(contentsOf: $0) }
    }

    func wav() -> Data? {
        lock.lock(); defer { lock.unlock() }
        return samples.isEmpty ? nil : wavHeader(bytes: samples.count, rate: rate, channels: 1) + samples
    }
}

/// The 44-byte header of a 16-bit WAV file holding `bytes` bytes of sound.
func wavHeader(bytes: Int, rate: Int, channels: Int) -> Data {
    var d = Data()
    func u32(_ v: Int) { withUnsafeBytes(of: UInt32(v).littleEndian) { d.append(contentsOf: $0) } }
    func u16(_ v: Int) { withUnsafeBytes(of: UInt16(v).littleEndian) { d.append(contentsOf: $0) } }
    d.append(contentsOf: Array("RIFF".utf8)); u32(36 + bytes); d.append(contentsOf: Array("WAVEfmt ".utf8)); u32(16); u16(1); u16(channels)
    u32(rate); u32(rate * channels * 2); u16(channels * 2); u16(16); d.append(contentsOf: Array("data".utf8)); u32(bytes)
    return d
}
