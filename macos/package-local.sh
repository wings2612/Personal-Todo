#!/bin/bash
# Produce a release archive without reading the user's SQLite store.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(uname -s) != Darwin || $(uname -m) != arm64 ]]; then
    echo '请在 Apple Silicon Mac 的终端中运行。' >&2
    exit 1
fi
version=$(cat ws/VERSION)
mkdir -p dist
output=$(mktemp -d "$PWD/dist/mac-release.XXXXXXXX")
app="$output/Ws To-Do.app"
archive="Ws-To-Do-v$version-macOS-arm64.zip"
# Keep V1.2's ad-hoc signing and Application Support location.
bash macos/build.sh "$output" trial
bash macos/verify.sh "$app"
if find "$app" -type f \( -iname '*.sqlite*' -o -iname '*.db' -o -iname '*.p12' -o -iname '*.jks' \) | grep .; then
    echo '发现数据库或密钥，停止打包。' >&2
    exit 1
fi
cd "$output"
ditto -c -k --keepParent "$app" "$archive"
unzip -tq "$archive"
shasum -a 256 "$archive" > SHA256SUMS.txt
echo "已验证安装包及校验文件，位置为 $output"
