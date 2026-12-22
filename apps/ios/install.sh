#!/bin/zsh
# Builds MDFM for iPhone/iPad and installs it on every connected device. Run again whenever a free signature runs out (7 days).
# First time only: sign in to your Apple account in Xcode (Settings > Accounts), plug the phone in, tap Trust, turn on
# Developer Mode (Settings > Privacy & Security), and after the first install trust the developer in
# Settings > General > VPN & Device Management.
# Usage: zsh install.sh [TEAMID]      BUILD_ONLY=1 zsh install.sh  compiles for the simulator without signing
set -euo pipefail
cd "$(dirname "$0")"
[[ -f ../../dist/radio.html ]] || { echo "dist/radio.html is missing: run npm run build in the mdfm folder first"; exit 1; }
if [[ -n "${BUILD_ONLY:-}" ]]; then
  xcodebuild -project MDFM.xcodeproj -target MDFM -configuration Release -sdk iphonesimulator SYMROOT="$PWD/build" CODE_SIGNING_ALLOWED=NO -quiet build
  echo "BUILD_OK"; exit 0
fi
team="${1:-}"
if [[ -z "$team" && ! -f Signing.local.xcconfig ]]; then   # the team id is the OU of the Apple Development certificate
  team=$(security find-certificate -c "Apple Development" -p 2>/dev/null | openssl x509 -noout -subject -nameopt multiline 2>/dev/null | awk -F' = ' '/organizationalUnitName/{print $2; exit}' || true)
  [[ -n "$team" ]] || { echo "No signing team found. In Xcode: Settings > Accounts, add your Apple account, then Manage Certificates > + > Apple Development."; exit 1; }
fi
[[ -n "$team" ]] && echo "DEVELOPMENT_TEAM = $team" > Signing.local.xcconfig
xcodebuild -project MDFM.xcodeproj -target MDFM -configuration Release -sdk iphoneos SYMROOT="$PWD/build" -allowProvisioningUpdates -quiet build
list=$(mktemp); trap 'rm -f "$list"' EXIT
xcrun devicectl list devices --json-output "$list" >/dev/null
ids=(${(f)"$(python3 -c '
import json,sys
for d in json.load(open(sys.argv[1]))["result"]["devices"]:
    if d.get("hardwareProperties",{}).get("platform") in ("iOS","iPadOS") and d.get("connectionProperties",{}).get("pairingState")=="paired": print(d["identifier"])' "$list")"})
[[ ${#ids} -gt 0 && -n "${ids[1]}" ]] || { echo "Built, but no paired iPhone or iPad was found. Plug it in, unlock it and tap Trust."; exit 1; }
ok=0
for id in $ids; do xcrun devicectl device install app --device "$id" build/Release-iphoneos/MDFM.app && ok=1 || echo "Couldn't install on $id (is it unlocked and connected?)"; done
[[ $ok == 1 ]] && echo "INSTALL_OK" || exit 1
