#!/bin/bash
# Local smoke test only. No Git, network, or production database access.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(uname -s) != Darwin || $(sysctl -n hw.optional.arm64 2>/dev/null || true) != 1 ]]; then
  echo '需要 Apple Silicon Mac。' >&2
  exit 1
fi
if (( $(sw_vers -productVersion | cut -d. -f1) < 13 )); then
  echo '需要 macOS 13 或更新版本。' >&2
  exit 1
fi
xcrun --find swiftc >/dev/null || { echo '请先安装 Xcode 命令行工具。' >&2; exit 1; }
python3 -c 'import sys; sys.exit(sys.version_info < (3,9))' || { echo '构建需要 Python 3.9 或更新版本。' >&2; exit 1; }
mkdir -p dist
output=$(mktemp -d "$PWD/dist/trial.XXXXXXXX")
bash macos/build.sh "$output"
echo "本地试用包位于 $output/Ws To-Do.app"
bash macos/verify.sh "$output/Ws To-Do.app"
echo '首页及 SQLite 读写测试通过，测试数据已随进程退出而清除。'
if [[ ${1:-} == --open ]]; then
    open -R "$output/Ws To-Do.app"
    open -n "$output/Ws To-Do.app"
fi
