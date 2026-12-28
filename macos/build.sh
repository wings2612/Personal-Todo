#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="${1:-dist}/Ws To-Do.app"
test ! -e "$app" || { echo "目标已存在，请更换输出目录"; exit 1; }
mkdir -p "$app/Contents/"{MacOS,Resources}
python3 ws/package.py macos "$app/Contents/Resources/web"
python3 - "$app/Contents/Info.plist" <<'PY'
from pathlib import Path
import plistlib,sys
version=Path("ws/VERSION").read_text().strip()
a,b,c=map(int,version.split("."))
with open(sys.argv[1],"wb") as out:
    plistlib.dump(dict(CFBundleIdentifier="io.github.wings2612.wstodo",CFBundleName="Ws To-Do",
        CFBundleDisplayName="Ws To-Do",CFBundleExecutable="WsTodo",CFBundlePackageType="APPL",
        CFBundleVersion=str(a*1000000+b*1000+c),CFBundleShortVersionString=version,
        CFBundleIconFile="AppIcon.icns",LSMinimumSystemVersion="13.0",NSHighResolutionCapable=True),out)
PY
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/AppIcon.iconset"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" frontend/assets/mascot.png --out "$work/AppIcon.iconset/icon_${size}x${size}.png" >/dev/null
    sips -z "$((size*2))" "$((size*2))" frontend/assets/mascot.png --out "$work/AppIcon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$work/AppIcon.iconset" -o "$app/Contents/Resources/AppIcon.icns"
binary="$app/Contents/MacOS/WsTodo"
xcrun swiftc -swift-version 5 -target arm64-apple-macosx13.0 -O macos/main.swift -o "$work/arm64"
if [[ $(uname -m) == x86_64 ]]; then
    xcrun swiftc -swift-version 5 -target x86_64-apple-macosx13.0 -O macos/main.swift -o "$work/x86_64"
    xcrun lipo -create "$work/arm64" "$work/x86_64" -output "$binary"
else
    mv "$work/arm64" "$binary"
fi
xcrun lipo "$binary" -verify_arch arm64
# Keep sandbox checks mandatory for tags. Never fall back after a failed release.
mode=${2:-trial}
if [[ ${GITHUB_REF_TYPE:-} == tag ]]; then mode=sandbox; fi
case "$mode" in
    trial)
        echo 'Mac 试用版使用临时签名，未启用 App Sandbox。'
        codesign --force --sign - "$app"
        ;;
    sandbox)
        codesign --force --sign - --entitlements macos/entitlements.plist "$app"
        ;;
    *) echo '签名模式须为 trial 或 sandbox' >&2; exit 1 ;;
esac
codesign --verify --deep --strict "$app"
