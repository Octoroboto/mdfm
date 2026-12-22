// The web view that shows the radio page, and the bridge between the page and the phone.
// RadioHost owns the one web view, answers the page's messages (see bridge.js for the list) and sends reports back.
import SwiftUI
import WebKit
import os

struct RadioView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView { RadioHost.shared.web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

/// Serves the page as mdfm://radio/ from the app itself. A real address (unlike a file) keeps the page's saved settings.
final class PageFiles: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.path == "/" || url.path == "/index.html",
              let file = Bundle.main.url(forResource: "radio", withExtension: "html"),
              let data = try? Data(contentsOf: file, options: .mappedIfSafe),
              let reply = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                          headerFields: ["Content-Type": "text/html; charset=utf-8", "Content-Length": String(data.count)])
        else { task.didFailWithError(URLError(.fileDoesNotExist)); return }
        task.didReceive(reply); task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}   // start() finishes at once, so there is nothing to stop
}

@MainActor
final class RadioHost: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    static let shared = RadioHost()
    static let home = URL(string: "mdfm://radio/")!

    let web: WKWebView
    private let player = RadioPlayer()
    private let speech = Speech()
    private var active = true          // the app is on screen
    private var needsReload = false    // iOS closed the page while we were in the background
    private var resume = false         // press SOUND again once the page is back

    override init() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(PageFiles(), forURLScheme: "mdfm")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []      // lock-screen play works without a tap on the page
        if let js = Bundle.main.url(forResource: "bridge", withExtension: "js"), let code = try? String(contentsOf: js, encoding: .utf8) {
            config.userContentController.addUserScript(WKUserScript(source: code, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        web = WKWebView(frame: .zero, configuration: config)
        super.init()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "mdfm")
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.scrollView.delaysContentTouches = false               // knobs and pads react at once
        #if DEBUG
        web.isInspectable = true                                  // Safari › Develop on the Mac can look inside a test build
        #endif
        player.onReport = { [weak self] report in
            #if DEBUG
            if Self.selfTest, let id = report["playing"] { Self.log.notice("SELFTEST playing \(String(describing: id)) waiting \(String(describing: report["waiting"] ?? 0))") }
            if Self.selfTest, let levels = report["levels"] as? [Double], levels[0] > -75, !Self.heard { Self.heard = true; Self.log.notice("SELFTEST sound heard at \(Int(levels[0])) dB") }
            #endif
            self?.call("__mdfmCar", report)
        }
        player.onRemote = { [weak self] command in self?.call("__mdfmRemote", command) }
        NotificationCenter.default.addObserver(forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main) { [weak self] _ in Task { @MainActor in self?.tellHeat() } }
        web.load(URLRequest(url: Self.home))
    }

    /// Tells the page how hot the phone is, so the engine can ease off before the music stutters.
    private func tellHeat() { call("__mdfmHeat", ProcessInfo.processInfo.thermalState.rawValue) }

    /// Calls window.<function>(value) in the page. The value travels as JSON, so nothing in a title can break out.
    private func call(_ function: String, _ value: Any) {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
              let json = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.\(function)&&window.\(function)(\(json));0", completionHandler: nil)
    }

    func phaseChanged(active now: Bool) {
        active = now
        web.scrollView.panGestureRecognizer.isEnabled = true
        player.keepAwake(!now)
        player.metersOn = now                                     // no meters to draw while nobody is looking
        guard now else { return }
        if needsReload { needsReload = false; resume = player.isPlaying; web.load(URLRequest(url: Self.home)) }
        else { player.reportQueue() }                             // the page may have slept through song changes
    }

    // MARK: messages from the page

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "mdfm",
              let m = message.body as? [String: Any], let op = m["op"] as? String else { replyHandler(nil, "not allowed"); return }
        let number = { (key: String) -> Double in (m[key] as? NSNumber)?.doubleValue ?? 0 }
        let text = { (key: String) -> String in m[key] as? String ?? "" }
        switch op {
        case "tts":
            speech.render(text: text("text"), voice: text("voice"), rate: number("rate"), pitch: number("pitch")) { wav in
                #if DEBUG
                if Self.selfTest { Self.log.notice("SELFTEST voice \(wav?.count ?? 0) bytes") }
                #endif
                if let wav { replyHandler(wav.base64EncodedString(), nil) } else { replyHandler(nil, "no voice") }
            }
        case "songBegin":
            let ok = player.begin(id: Int(number("id")), title: text("title"), artist: text("artist"), style: text("style"),
                                  station: text("station"), sampleRate: number("sampleRate"), frames: Int(number("frames")))
            replyHandler(ok, ok ? nil : "couldn't store the song")
        case "songChunk":
            let ok = Data(base64Encoded: text("data")).map { player.append(id: Int(number("id")), $0) } ?? false
            replyHandler(ok, ok ? nil : "couldn't store the song")
        case "songEnd":
            let ok = player.end(id: Int(number("id")))
            replyHandler(ok, ok ? nil : "couldn't play the song")
        case "live":
            #if DEBUG
            if Self.noHold { replyHandler(true, nil); return }
            #endif
            player.setLive(m["on"] as? Bool ?? false, title: text("title"), artist: text("artist"), station: text("station")); replyHandler(true, nil)
        case "grip": web.scrollView.panGestureRecognizer.isEnabled = !(m["on"] as? Bool ?? false); replyHandler(true, nil)
        case "clear": player.clearWaiting(); replyHandler(true, nil)
        case "skip": player.skip(); replyHandler(true, nil)
        case "stop": player.stop(fade: number("fade")); replyHandler(true, nil)
        case "volume": player.setVolume(Float(number("value"))); replyHandler(true, nil)
        case "save": replyHandler(share(name: text("name"), data: Data(base64Encoded: text("data"))), nil)
        default: replyHandler(nil, "unknown")
        }
    }

    /// The share sheet for a saved song or MIX file (Files, AirDrop, Messages...). False if it couldn't open.
    private func share(name: String, data: Data?) -> Bool {
        guard let data, let root = web.window?.rootViewController else { return false }
        let safe = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(safe.isEmpty ? "MDFM.mp3" : safe)
        guard (try? data.write(to: file, options: .atomic)) != nil else { return false }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: file) }
        sheet.popoverPresentationController?.sourceView = web      // the iPad shows it as a bubble and needs an anchor
        sheet.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1)
        root.present(sheet, animated: true)
        return true
    }

    // MARK: the page's own life

    #if DEBUG
    // Test builds only: launched with -mdfmSelfTest, the app presses SOUND itself and logs what the player does.
    static let selfTest = ProcessInfo.processInfo.arguments.contains("-mdfmSelfTest"), log = Logger(subsystem: "com.octoroboto.mdfm.phone", category: "selftest")
    static var heard = false
    static let noHold = ProcessInfo.processInfo.arguments.contains("-mdfmNoHold")     // leave the phone's own engine off, to compare
    /// Every 10 s: is the live station's clock still running, and what is it playing?
    private func watchLive() {
        Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { _ in Task { @MainActor in
            let js = "(()=>{const r=__radio,c=r.audioContext,n=r.nowPlaying()||{};return [c?c.state:'none',c?c.currentTime.toFixed(1):0,r.isCar(),Math.max(...(r.getLevels()||[-99])).toFixed(0)+'dB',n.title].join(' ')})()"
            let v = try? await self.web.evaluateJavaScript(js)
            Self.log.notice("SELFTEST live \(String(describing: v ?? "no answer"), privacy: .public)")
        } }
    }
    #endif

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        #if DEBUG
        if Self.selfTest { Self.log.notice("SELFTEST page loaded"); watchLive(); DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            self.web.evaluateJavaScript("__radio.setVolume(.03);0", completionHandler: nil)   // nearly silent: this runs on someone's Mac
            self.call("__mdfmRemote", "play")
            // -mdfmMix: open MIX with the row above the tabs in view, and keep moving controls for a minute (looks, memory)
            if ProcessInfo.processInfo.arguments.contains("-mdfmMix") { self.web.evaluateJavaScript("""
                document.querySelector("#tuneOn").click(); setTimeout(()=>{ scrollTo(0,document.querySelector(".mx-head").getBoundingClientRect().top+scrollY-70); let i=0; const r=__radio, k=r.styleMixKeys(), t=setInterval(()=>{ const v=Math.abs(Math.sin(i/12));
                if(++i>1500){ clearInterval(t); r.resetSound(); r.resetEq(); r.resetFx(); r.resetStyleMix(); return; } r.setSound({warmth:v,realism:v}); r.setEq({ls:{gain:v*6},p2:{gain:v*4}}); r.setFx({echo:v,phaser:v}); r.setStyleMix({[k[0][0]]:v}); },40); },1500);0
                """, completionHandler: nil) }
        } }
        #endif
        tellHeat()
        guard resume else { return }
        resume = false; player.stop(fade: 1); call("__mdfmRemote", "play")
    }

    /// iOS closed the page to free memory. On screen: load it again now. In the background: leave the phone's player going
    /// (it repeats recent songs when it runs out) and load the page when the app is next opened.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if active { resume = player.isPlaying; webView.load(URLRequest(url: Self.home)) } else { needsReload = true }
    }

    /// Only the radio page loads here; web links open in Safari.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.scheme == "mdfm" || url.scheme == "about" || url.scheme == "blob" { decisionHandler(.allow); return }
        if action.navigationType == .linkActivated, url.scheme == "https" { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }
}
