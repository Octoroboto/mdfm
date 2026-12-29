// The phone's own music player: plays the songs CAR has finished, back to back, with the screen on or locked.
// Songs arrive from the page in pieces and are kept as WAV files in Caches (not in memory). They play through
//   player -> warm EQ -> volume -> speakers
// so nothing on the page has to happen on time. If iOS stops the page for a while and the queue runs dry, recent songs
// play again until new ones arrive: the music never just ends.
import AVFoundation
import MediaPlayer
import UIKit

@MainActor
final class RadioPlayer {
    struct Song { let id: Int; let title: String; let artist: String; let style: String; let station: String; let url: URL; let bytes: Int; let rate: Double; var seconds: Double { Double(bytes / 4) / rate } }

    var onReport: (([String: Any]) -> Void)?     // to the page: {playing, waiting} on a change, {spec, levels} for the meters
    var onRemote: ((String) -> Void)?            // to the page: a lock-screen command it should act on
    var metersOn = true { didSet { meter.on = metersOn } }
    var isPlaying: Bool { current != nil && !paused }

    private let engine = AVAudioEngine(), node = AVAudioPlayerNode(), warm = AVAudioUnitEQ(numberOfBands: 3)
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 2)!
    private let meter = Meter()
    private var volume: Float = 1

    private var incoming: (song: Song, file: FileHandle, got: Int)?   // the song being received
    private var waiting: [Song] = []             // finished, not started
    private var current: Song?                   // on air
    private var lined: (song: Song, fresh: Bool)?   // already handed to the player, starts when current ends. fresh: not a repeat
    private var recent: [Song] = []              // the last few played, newest last: kept for repeats
    private var turn = 0                         // goes up whenever the player is cleared, so old "finished" calls are ignored
    private var paused = false
    private let keep = 6                         // songs kept for repeats (about 35 MB each on disk)

    private let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("songs", isDirectory: true)

    init() {
        try? FileManager.default.removeItem(at: folder)           // songs from the last launch
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        engine.attach(node); engine.attach(warm)
        engine.connect(node, to: warm, format: format)
        engine.connect(warm, to: engine.mainMixerNode, format: format)
        // Warm sound (Settings › MDFM): a small dip where the ear finds synths harsh, a softer top, a touch more body.
        for (band, set) in zip(warm.bands, [(AVAudioUnitEQFilterType.lowShelf, 140, 1.0, 1.0), (.parametric, 3400, 1.1, -1.8), (.highShelf, 8500, 1.0, -2.0)] as [(AVAudioUnitEQFilterType, Float, Float, Float)]) {
            band.filterType = set.0; band.frequency = set.1; band.bandwidth = set.2; band.gain = set.3; band.bypass = false
        }
        warm.globalGain = -1                                      // room for the low lift
        readSettings()
        meter.on = true
        meter.send = { [weak self] spec, levels in self?.onReport?(["spec": spec, "levels": levels]) }
        listen(); remotes()
        // Once a second: remember the place in the song (a call can stop the player without warning) and, near the end of
        // the last song in the queue, line up a repeat.
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in Task { @MainActor in self?.tick() } }
    }

    private func tick() {
        guard let song = current, !paused, node.isPlaying else { return }
        place = elapsed
        if lined == nil, song.seconds - place < 15 { lineUp(repeats: true) }
    }

    // MARK: receiving songs

    func begin(id: Int, title: String, artist: String, style: String, station: String, sampleRate: Double, frames: Int) -> Bool {
        dropIncoming()
        guard sampleRate == format.sampleRate, frames > 0, frames < Int(44100 * 1000) else { return false }
        let url = folder.appendingPathComponent("\(UUID().uuidString).wav"), bytes = frames * 4
        guard FileManager.default.createFile(atPath: url.path, contents: wavHeader(bytes: bytes, rate: Int(sampleRate), channels: 2),
                                             attributes: [.protectionKey: FileProtectionType.none]),   // readable with the phone locked
              let file = try? FileHandle(forWritingTo: url), (try? file.seekToEnd()) != nil else { return false }
        incoming = (Song(id: id, title: title, artist: artist, style: style, station: station, url: url, bytes: bytes, rate: sampleRate), file, 0)
        return true
    }

    func append(id: Int, _ data: Data) -> Bool {
        guard let now = incoming, now.song.id == id, now.got + data.count <= now.song.bytes, (try? now.file.write(contentsOf: data)) != nil else { return false }
        incoming?.got += data.count
        return true
    }

    func end(id: Int) -> Bool {
        guard let done = incoming, done.song.id == id, done.got == done.song.bytes else { dropIncoming(); return false }
        try? done.file.close(); incoming = nil
        waiting.append(done.song)
        if current == nil { return startNext() }
        if lined == nil { lineUp() }                              // (a repeat already lined up stays: it is seconds away)
        reportQueue()
        return true
    }

    private func dropIncoming() {
        guard let old = incoming else { return }
        try? old.file.close(); try? FileManager.default.removeItem(at: old.song.url); incoming = nil
    }

    // MARK: playing

    /// Starts the audio session and engine. False if the phone won't allow it now (a call, say).
    private func wake(meters: Bool = true) -> Bool {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default)
            try session.setActive(true)
            if !engine.isRunning { engine.prepare(); try engine.start() }
            if meters { meter.attach(to: engine.mainMixerNode) }
            return true
        } catch { return false }
    }

    /// The next song: a new one if there is one, else the oldest of the recent ones (never the one just heard, if there's a choice).
    private func takeNext() -> (Song, Bool)? {
        if !waiting.isEmpty { return (waiting.removeFirst(), true) }
        if let i = recent.firstIndex(where: { $0.id != current?.id }) { let s = recent.remove(at: i); return (s, false) }
        return current.map { ($0, false) }
    }

    private func startNext() -> Bool {
        guard wake(), let (song, _) = takeNext() else { return false }
        turn += 1; node.stop(); lined = nil; paused = false
        guard schedule(song) else { return false }
        setCurrent(song); node.volume = 1; engine.mainMixerNode.outputVolume = volume; node.play()
        lineUp(); reportQueue()
        return true
    }

    /// Hands a song to the player; when it has been heard, the lined-up one becomes current.
    private func schedule(_ song: Song) -> Bool {
        guard let file = try? AVAudioFile(forReading: song.url) else { return false }
        let mine = turn
        node.scheduleFile(file, at: nil, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            Task { @MainActor in self?.finished(mine) }
        }
        return true
    }

    private func finished(_ which: Int) {
        guard which == turn else { return }
        if let next = lined { lined = nil; setCurrent(next.song); lineUp(); reportQueue() }
        else if !startNext() { current = nil }
    }

    /// Puts the following song right behind the current one, so there is no gap.
    /// repeats: a recent song will do if no new one is ready.
    private func lineUp(repeats: Bool = false) {
        guard lined == nil, repeats || !waiting.isEmpty, let (song, fresh) = takeNext(), schedule(song) else { return }
        lined = (song, fresh)
    }

    /// Starts the current song again from its remembered place, with the lined-up one behind it. For when the engine was
    /// stopped under us (a call, new speakers): what the player had been handed may be gone by then.
    private func carryOn() -> Bool {
        guard let song = current, wake(), let file = try? AVAudioFile(forReading: song.url) else { return false }
        let at = min(max(0, AVAudioFramePosition(place * song.rate)), max(0, file.length - 4410))
        turn += 1
        let mine = turn
        node.stop(); node.volume = 1
        node.scheduleSegment(file, startingFrame: at, frameCount: AVAudioFrameCount(file.length - at), at: nil, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            Task { @MainActor in self?.finished(mine) }
        }
        if let next = lined, !schedule(next.song) { lined = nil }
        startedAt = 0; offset = Double(at) / song.rate; paused = false
        engine.mainMixerNode.outputVolume = volume; node.play()
        return true
    }

    private var place: Double = 0                // the last known elapsed time (tick)
    private var startedAt: Double = 0            // the player's clock (seconds) when the current song began
    private var offset: Double = 0               // seconds into the song at that moment
    private var clock: Double { guard let t = node.lastRenderTime, let p = node.playerTime(forNodeTime: t) else { return startedAt }; return Double(p.sampleTime) / p.sampleRate }
    private var elapsed: Double { offset + clock - startedAt }

    private func setCurrent(_ song: Song) {
        if let old = current, old.id != song.id { recent.append(old) }
        while recent.count > keep { try? FileManager.default.removeItem(at: recent.removeFirst().url) }
        let following = current != nil && node.isPlaying
        current = song; startedAt = following ? clock : 0; offset = 0; place = 0
        nowPlaying()
    }

    /// Forgets the songs that haven't started (the mix changed, so they're out of date). One already lined up stays.
    func clearWaiting() {
        for song in waiting { try? FileManager.default.removeItem(at: song.url) }
        waiting = []; reportQueue()
    }

    func skip() {
        guard current != nil else { return }
        let mine = turn
        ramp(to: 0, seconds: 0.3) { [weak self] in
            guard let self, self.turn == mine else { return }
            if let l = self.lined { self.lined = nil; if l.fresh { self.waiting.insert(l.song, at: 0) } else if l.song.id != self.current?.id { self.recent.insert(l.song, at: 0) } }
            _ = self.startNext()
        }
    }

    /// Fades out and forgets every song (SOUND off, CAR off, another station).
    func stop(fade: Double) {
        dropIncoming()
        guard current != nil || !waiting.isEmpty else { return }
        let old = waiting + recent + [current, lined?.song].compactMap { $0 }
        waiting = []; recent = []; lined = nil; current = nil; paused = false; turn += 1
        let mine = turn
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        ramp(to: 0, seconds: fade) { [weak self] in
            for song in old { try? FileManager.default.removeItem(at: song.url) }
            guard let self, self.turn == mine else { return }     // a new song has already started
            self.node.stop(); self.node.volume = 1; self.meter.detach(); self.engine.stop()
        }
    }

    func setVolume(_ v: Float) { volume = v; engine.mainMixerNode.outputVolume = v }

    /// Moves the player's level in small steps, then calls done.
    private func ramp(to target: Float, seconds: Double, done: @escaping @MainActor () -> Void) {
        let from = node.volume, mine = turn, steps = max(1, Int(seconds * 60))
        Task { @MainActor in
            for i in 1...steps where self.turn == mine { self.node.volume = from + (target - from) * Float(i) / Float(steps); try? await Task.sleep(nanoseconds: 16_000_000) }
            done()
        }
    }

    func reportQueue() { if let song = current { onReport?(["playing": song.id, "waiting": waiting.count + (lined?.fresh == true ? 1 : 0)]) } }

    // MARK: lock screen, headphones, calls

    private func nowPlaying() {
        guard let song = current else { return }
        let name = ["ptrn": "PTRN 101.1", "wstt": "WSTT 104.1", "cluk": "CLUK 92.3"][song.station] ?? "MDFM 99.9 HD"
        var info: [String: Any] = [MPMediaItemPropertyTitle: song.title, MPMediaItemPropertyArtist: song.artist.isEmpty ? name : song.artist,
                                   MPMediaItemPropertyAlbumTitle: "\(name) · \(song.style)", MPMediaItemPropertyPlaybackDuration: song.seconds,
                                   MPNowPlayingInfoPropertyElapsedPlaybackTime: max(0, elapsed), MPNowPlayingInfoPropertyPlaybackRate: paused ? 0.0 : 1.0]
        if let art = UIImage(named: "Cover") { info[MPMediaItemPropertyArtwork] = Self.artwork(art) }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    /// Outside the main actor on purpose: iOS asks for the picture on a thread of its own.
    private nonisolated static func artwork(_ image: UIImage) -> MPMediaItemArtwork { MPMediaItemArtwork(boundsSize: image.size) { _ in image } }

    // MARK: the live station (the page plays it; the phone only keeps the app awake and fills in the lock screen)

    private var live: (title: String, artist: String, station: String)?

    /// The page's live station started, stopped or changed song. On screen that's only noted and shown on the lock screen: the
    /// page plays by itself, with nothing of ours running beside it.
    func setLive(_ on: Bool, title: String, artist: String, station: String) {
        guard current == nil else { live = nil; return }
        if on {
            live = (title, artist, station)
            if away { hold() }
            showLive()
        } else if live != nil {
            live = nil                                            // the lock screen keeps the song, so Play can start it again
            MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPNowPlayingInfoPropertyPlaybackRate] = 0.0
        }
    }

    private var away = false                                      // the app is in the background

    /// Going to the background with the live station on: our engine runs, silent, so iOS counts the app as playing audio and
    /// leaves the page running with the screen locked. Back on screen it stops again.
    func keepAwake(_ v: Bool) {
        away = v
        if v { if live != nil { hold(); showLive() } } else if current == nil, waiting.isEmpty { meter.detach(); engine.stop() }
    }

    private func hold() { _ = wake(meters: false) }

    private func showLive() {
        guard let l = live else { return }
        var info: [String: Any] = [MPMediaItemPropertyTitle: l.title.isEmpty ? l.station : l.title, MPMediaItemPropertyArtist: l.artist.isEmpty ? l.station : "\(l.artist) · \(l.station)",
                                   MPNowPlayingInfoPropertyIsLiveStream: true, MPNowPlayingInfoPropertyPlaybackRate: 1.0]
        if let art = UIImage(named: "Cover") { info[MPMediaItemPropertyArtwork] = Self.artwork(art) }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func pause() {
        if current == nil { if live != nil { onRemote?("stop") }; return }
        pauseSong()
    }

    private func pauseSong() { guard current != nil, !paused else { return }; if engine.isRunning, node.isPlaying { place = elapsed }; node.pause(); paused = true; nowPlaying() }
    private func play() {
        guard current != nil else { onRemote?("play"); return }   // nothing here: the page's SOUND button does it
        if engine.isRunning { guard wake() else { return }; node.play(); paused = false } else if !carryOn() { return }
        nowPlaying()
    }

    private func remotes() {
        let c = MPRemoteCommandCenter.shared()
        func on(_ command: MPRemoteCommand, _ act: @escaping @MainActor (RadioPlayer) -> Void) {
            command.addTarget { @Sendable [weak self] _ in Task { @MainActor in if let self { act(self) } }; return .success }
        }
        on(c.playCommand) { $0.play() }
        on(c.pauseCommand) { $0.pause() }
        on(c.togglePlayPauseCommand) { $0.paused || ($0.current == nil && $0.live == nil) ? $0.play() : $0.pause() }
        on(c.nextTrackCommand) { if $0.current != nil { $0.skip() } else { $0.onRemote?("skip") } }
        c.previousTrackCommand.isEnabled = false; c.changePlaybackPositionCommand.isEnabled = false
    }

    private func listen() {
        let nc = NotificationCenter.default
        // A call or an alarm: iOS stops us; carry on afterwards if it says we should.
        nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in
            let kind = (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
            let resume = (n.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map { AVAudioSession.InterruptionOptions(rawValue: $0).contains(.shouldResume) } ?? false
            Task { @MainActor in if kind == .began { self?.pauseSong() } else if resume, self?.current != nil { self?.play() } }
        }
        // Headphones pulled out or the car switched off: pause, as every music app does.
        nc.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] n in
            let why = (n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt).flatMap(AVAudioSession.RouteChangeReason.init)
            if why == .oldDeviceUnavailable { Task { @MainActor in self?.pause() } }
        }
        // New speakers with a different sample rate stop the engine: start it again where the song was.
        nc.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            Task { @MainActor in guard let self, self.current != nil, !self.paused else { return }; if self.carryOn() { self.nowPlaying() } }
        }
        nc.addObserver(forName: UserDefaults.didChangeNotification, object: nil, queue: .main) { [weak self] _ in Task { @MainActor in self?.readSettings() } }
    }

    private func readSettings() { let off = !UserDefaults.standard.bool(forKey: "warmSound"); if warm.bypass != off { warm.bypass = off } }
}
