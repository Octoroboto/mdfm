// The numbers behind the page's EQ lights and VU needles while the phone's player has the music: 19 band levels (0..1) and
// left/right loudness (dBFS), about 20 times a second, worked out the way getSpectrum() and getLevels() do in src/engine.js.
import AVFoundation
import Accelerate

final class Meter: @unchecked Sendable {
    var on = true                                // off while the app isn't on screen
    var send: (@MainActor ([Double], [Double]) -> Void)?
    private let size = 2048, bands = 19
    private lazy var setup = vDSP_create_fftsetup(11, FFTRadix(kFFTRadix2))!   // 2^11 = 2048
    private lazy var window: [Float] = { var w = [Float](repeating: 0, count: size); vDSP_blkman_window(&w, vDSP_Length(size), 0); return w }()
    private var smooth = [Float](repeating: 0, count: 1024), last = CFAbsoluteTime(0)
    private weak var node: AVAudioNode?

    func attach(to n: AVAudioNode) {
        detach(); node = n
        n.installTap(onBus: 0, bufferSize: AVAudioFrameCount(size), format: nil) { @Sendable [weak self] b, _ in self?.measure(b) }
    }
    func detach() { node?.removeTap(onBus: 0); node = nil }
    deinit { vDSP_destroy_fftsetup(setup) }

    /// On the tap's own thread.
    private func measure(_ b: AVAudioPCMBuffer) {
        let now = CFAbsoluteTimeGetCurrent()
        guard on, now - last > 0.045, let ch = b.floatChannelData, Int(b.frameLength) >= size else { return }
        last = now
        let two = b.format.channelCount > 1
        var levels = [Double](repeating: -90, count: 2), mono = [Float](repeating: 0, count: size)
        for c in 0..<2 {
            let p = ch[two ? c : 0]
            var rms: Float = 0; vDSP_rmsqv(p, 1, &rms, vDSP_Length(size)); levels[c] = 20 * log10(Double(rms) + 1e-9)
            for i in 0..<size { mono[i] += p[i] * 0.5 * window[i] }
        }
        // The spectrum, eased over time like the browser's analyser (smoothingTimeConstant .5)
        let half = size / 2
        var re = [Float](repeating: 0, count: half), im = [Float](repeating: 0, count: half)
        re.withUnsafeMutableBufferPointer { r in im.withUnsafeMutableBufferPointer { i in
            var split = DSPSplitComplex(realp: r.baseAddress!, imagp: i.baseAddress!)
            mono.withUnsafeBytes { vDSP_ctoz($0.bindMemory(to: DSPComplex.self).baseAddress!, 2, &split, 1, vDSP_Length(half)) }
            vDSP_fft_zrip(setup, &split, 1, 11, FFTDirection(FFT_FORWARD))
        } }
        for k in 0..<half { smooth[k] = smooth[k] * 0.5 + (re[k] * re[k] + im[k] * im[k]).squareRoot() / Float(2 * size) * 0.5 }
        let level = { (k: Int) -> Double in min(1, max(0, (20 * log10(Double(self.smooth[k]) + 1e-9) + 86) / 56)) }   // -86..-30 dB -> 0..1
        let hz = b.format.sampleRate / Double(size)
        let edge = { (i: Int) -> Double in 42 * pow(15000 / 42, Double(i) / Double(self.bands)) }
        let spec = (0..<bands).map { i -> Double in
            let a = min(half - 1, Int(edge(i) / hz)), z = min(half, max(a + 1, Int(edge(i + 1) / hz)))
            var sum = 0.0, top = 0.0
            for k in a..<z { let v = level(k); sum += v; top = max(top, v) }
            let v = (sum / Double(z - a) + top) * 0.5, x = Double(i) / Double(bands)
            return min(1, pow(v, 1.1) * 1.1 * (1 + x * 0.8 + pow(x, 3) * 6))
        }
        let out = send
        Task { @MainActor in out?(spec, levels) }
    }
}
