# MDFM for iPhone and iPad (0.6.0)

PTRN and WSTT, live, in the VOID look: the same engine as everywhere else in a slimmer page (`dist/phone.html`, copied in at build time), inside a small Swift app that adds:

- **Voices as audio** (`Speech.swift`): Apple's voices are rendered and mixed into the music, so a line no longer interrupts it.
- **The lock screen** (`RadioPlayer.swift`): keeps the app awake in the background while the live station plays, and plays CAR's finished songs itself, with lock-screen, headphone and CarPlay buttons. If iOS pauses the page while the phone is locked, recent songs repeat until new ones arrive.
- **Warm sound** (Settings › MDFM): a gentle EQ on CAR's songs, off at first.

Needs Xcode 16 or later and iOS 17 or later.

## Install
1. Once: sign in under Xcode › Settings › Accounts, plug in the phone, tap Trust, and turn on Developer Mode (Settings › Privacy & Security).
2. `npm run build` in the mdfm folder, then `zsh apps/ios/install.sh`.
3. First time only: Settings › General › VPN & Device Management › trust your account.

It installs on your iPhone only. For another device: `zsh apps/ios/install.sh "Its name"`.

A free Apple account's signature lasts 7 days; run `install.sh` again to renew it.

## Checks
- `node apps/ios/test/bridge.mjs`: the page and `bridge.js` against a stand-in phone (needs Playwright).
- `BUILD_ONLY=1 zsh apps/ios/install.sh`: compiles for the simulator, no signing.

## Status
Not in it: live weather, sports, news and headlines, and live content updates (each build carries its own copy of the page).
