#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

python_bin="${PYINSTALLER_PYTHON:-python3}"
output_dir="${1:-dist}"
app="$output_dir/Personal Rhythm.app"
if [[ -e "$app" ]]; then
  printf '输出已存在：%s。请指定另一个输出目录。\n' "$app" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -r "$work"' EXIT
stage="$work/Personal Rhythm.app"
mkdir -p "$stage/Contents/MacOS" "$stage/Contents/Resources"

PYINSTALLER_CONFIG_DIR="$work/cache" "$python_bin" -m PyInstaller --noconfirm --onedir --name rhythm-backend \
  --distpath "$stage/Contents/Resources" --workpath "$work/pyinstaller" --specpath "$work" \
  --paths "$PWD" --add-data "$PWD/frontend:frontend" \
  --add-data "$PWD/backend/schema.sql:backend" "$PWD/backend/desktop.py"

MACOSX_DEPLOYMENT_TARGET=12.0 xcrun swiftc -module-cache-path "$work/swift-cache" \
  desktop/main.swift -o "$stage/Contents/MacOS/PersonalRhythm"
cp desktop/Info.plist "$stage/Contents/Info.plist"

for size in 16 32 64 128 256 512; do
  sips -z "$size" "$size" frontend/assets/mascot.png --out "$work/icon-$size.png" >/dev/null
done
"$python_bin" - "$work" "$stage/Contents/Resources/AppIcon.icns" <<'PY'
from pathlib import Path
from struct import pack
from sys import argv

# Modern ICNS entries store PNG images with a type and a big-endian size.
icon_types = {16: b"icp4", 32: b"icp5", 64: b"icp6", 128: b"ic07", 256: b"ic08", 512: b"ic09"}
entries = []
for size, icon_type in icon_types.items():
    png = (Path(argv[1]) / f"icon-{size}.png").read_bytes()
    entries.append(pack(">4sI", icon_type, len(png) + 8) + png)
data = b"".join(entries)
Path(argv[2]).write_bytes(pack(">4sI", b"icns", len(data) + 8) + data)
PY
codesign --force --sign - "$stage"
codesign --verify --deep --strict "$stage"

mkdir -p "$output_dir"
mv "$stage" "$app"
printf '%s\n' "$app"
