// MDFM for iPhone and iPad (0.1.0, 2026-12-22): the app's entry point.
// The radio itself is dist/radio.html, the same page as everywhere else, in a web view (RadioView.swift). The phone adds
// its own voices (Speech.swift) and its own music player, which carries on with the screen locked (RadioPlayer.swift).
import SwiftUI

@main
struct MDFMApp: App {
    @Environment(\.scenePhase) private var phase

    init() {
        // Warm sound (the iPhone's Settings › MDFM) is off until someone turns it on: the app sounds like the artifact.
        UserDefaults.standard.register(defaults: ["warmSound": false])
    }

    var body: some Scene {
        WindowGroup {
            RadioView()
                .ignoresSafeArea()                    // the page leaves room for the notch itself (safe-area insets)
                .background(Color("Launch").ignoresSafeArea())
                .preferredColorScheme(.dark)
                .persistentSystemOverlays(.hidden)
        }
        .onChange(of: phase) { _, now in RadioHost.shared.phaseChanged(active: now == .active) }
    }
}
