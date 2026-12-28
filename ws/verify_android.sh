#!/usr/bin/env bash
# Disposable CI emulator only. No production storage is read or exported.
set -euo pipefail
sdk="$ANDROID_HOME"
export PATH="$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH"
image='system-images;android-35;google_apis;x86_64'
sdkmanager 'emulator' 'platform-tools' "$image"
echo no | avdmanager create avd -n ws_ci -k "$image" -d pixel_6
if [[ ! -w /dev/kvm ]]; then
  sudo setfacl -m "u:$(id -un):rw" /dev/kvm
fi
emulator -avd ws_ci -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader_indirect >"$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
timeout 150 adb wait-for-device
for i in {1..100}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
  sleep 2
done
adb shell input keyevent 82
adb install -r "$1"
adb shell am start -W -n io.github.wings2612.wstodo.trial/io.github.wings2612.wstodo.MainActivity
for i in {1..10}; do
  sleep 2
  adb shell uiautomator dump /sdcard/ws.xml || continue
  if adb exec-out cat /sdcard/ws.xml | grep '正在进行' >/dev/null; then
    echo 'Offline timeline rendered in installed APK'
    exit 0
  fi
done
echo "::error::The Android emulator could not find the current activity indicator."
exit 1
