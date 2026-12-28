#!/usr/bin/env bash
# Disposable CI emulator only. No production storage is read or exported.
set -euo pipefail
sdk="$ANDROID_HOME"
export PATH="$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH"
image='system-images;android-35;google_apis;x86_64'
sudo apt-get update -qq
sudo apt-get install -y -qq libpulse0 libxkbfile1 libxcb-cursor0 libxcb-xinerama0 libnss3
sdkmanager 'emulator' 'platform-tools' "$image"
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
avdmanager create avd -f -n ws_ci -k "$image" -p "$ANDROID_AVD_HOME/ws_ci.avd" <<<no
if [[ ! -f "$ANDROID_AVD_HOME/ws_ci.ini" ]]; then
  test -f "$ANDROID_AVD_HOME/ws_ci.avd/config.ini"
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$ANDROID_AVD_HOME/ws_ci.avd" > "$ANDROID_AVD_HOME/ws_ci.ini"
fi
emulator -list-avds | grep -Fx ws_ci
if [[ ! -w /dev/kvm ]]; then
  sudo setfacl -m "u:$(id -un):rw" /dev/kvm
fi
adb start-server
export QT_QPA_PLATFORM=offscreen
emulator -avd ws_ci -port 5554 -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader -camera-back none -memory 2048 -no-metrics >"$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
diagnose() {
  tail -25 "$RUNNER_TEMP/emulator.log" | sed -E 's/[^[:print:]]//g' | while read -r line; do
    echo "::warning::emulator: ${line:0:320}"
  done
}
for i in {1..90}; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "::error::Android emulator exited before connecting to adb"
    diagnose
    exit 1
  fi
  if [[ "$(adb -s emulator-5554 get-state 2>/dev/null || true)" == device ]]; then break; fi
  sleep 2
done
if ! adb -s emulator-5554 get-state; then
  diagnose
  exit 1
fi
for i in {1..100}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
  sleep 2
done
adb shell input keyevent 82
echo "::notice::Android device online"
adb install -r "$1"
echo "::notice::Installed trial APK"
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
