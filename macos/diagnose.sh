#!/bin/bash
# Local only. Never package or install the control copy.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -s) == Darwin ]] || { echo '请在 Mac 上运行。'; exit 1; }
work=$(mktemp -d "${TMPDIR:-/tmp}/ws-check.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
app="$work/Ws To-Do.app"
bash macos/build.sh "$work" sandbox
run_check() {
    local label="$1"
    if bash macos/verify.sh "$app" >"$work/$label.log" 2>&1; then
        echo "$label PASS"
        return 0
    fi
    echo "$label FAIL"
    grep -E '^::(notice|error)::' "$work/$label.log" | head -8 || true
    return 1
}
echo 'A  测试原有应用沙盒配置'
if run_check A; then
    echo '诊断结果 A PASS，首页和内存数据库正常，无需对照。'
    exit 0
fi
echo 'B  仅对临时测试副本使用旧版签名方式，不启用 App Sandbox'
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
codesign -d --entitlements - "$app" >"$work/permissions" 2>/dev/null
if grep -aq 'com.apple.security.app-sandbox' "$work/permissions"; then
    echo '临时签名仍有沙盒权限，无法对照。'
    exit 2
fi
if run_check B; then
    echo '诊断结果 A FAIL / B PASS，旧版签名方式可启动，再次确认 A。'
    codesign --force --sign - --entitlements macos/entitlements.plist "$app"
    if run_check A2; then
        echo '诊断结果 A FAIL / B PASS / A2 PASS，可能为间歇性故障。'
    else
        echo '诊断结果 A FAIL / B PASS / A2 FAIL，优先排查沙盒签名配置。'
    fi
else
    echo '诊断结果 A FAIL / B FAIL，请对照两次最后一条 error。'
fi
exit 1
