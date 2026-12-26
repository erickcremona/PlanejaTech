#!/usr/bin/env bash
# Cold restart one disposable CI emulator without clearing its data. The same
# installed QA APK and teacher records must survive the actual emulator restart.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" = true && -n "${RUNNER_TEMP:-}" ]]
[[ "${ANDROID_AVD_HOME:-}" = "$RUNNER_TEMP/planeja-avds" ]]
out="$RUNNER_TEMP/planeja-android-evidence"
mkdir -p "$out"
pkg=$(node -p "require('./android/release-identity.json').packageName+'.qa'")
[[ "$(adb devices | awk 'NR>1 && NF{print $1,$2}')" = "emulator-5554 device" ]]
[[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 ]]
[[ "$(adb emu avd name | head -1 | tr -d '\r')" = planejaQA ]]
record() {
  printf '%s\n' "$(date -u +%FT%TZ)"
  free -m
  cat /sys/fs/cgroup/memory.events 2>/dev/null || true
  ps -eo pid,comm,rss,vsz | grep -E 'qemu|emulator|node|java' || true
}
record > "$out/media-host-before.txt"
state() { adb shell dumpsys package "$pkg" | grep -E 'versionCode=|firstInstallTime=' | tr -d '\r' | sed 's/^[[:space:]]*//'; }
state > "$out/media-package-before.txt"
grep -q firstInstallTime "$out/media-package-before.txt"
old_pid=$(cat "$RUNNER_TEMP/planeja-emulator.pid")
[[ "$old_pid" =~ ^[0-9]+$ ]]
is_running() {
  local status
  status=$(ps -p "$old_pid" -o stat= 2>/dev/null || true)
  [[ -n "$status" && "$status" != Z* ]]
}
is_running
adb emu kill
for i in $(seq 1 60); do
  if ! is_running && ! adb devices | grep -q '^emulator-5554'; then break; fi
  sleep 1
done
! is_running
! adb devices | grep -q '^emulator-5554'
# Flush the host emulator process and GPU resources before reopening the SAME
# storage image. Do not reset the AVD or recreate teacher records.
# Runner device permissions can reset when the previous emulator shuts down.
# Repeat the same per-runner per-user ACL preflight as the initial boot.
if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then sudo setfacl -m "u:$(id -un):rw" /dev/kvm; fi
[[ -r /dev/kvm && -w /dev/kvm ]]
# Preserve the explicitly preflighted runner backend across the same-image restart.
# Existing callers without that configured preflight retain the previously tested swangle route.
gpu=${PLANEJA_QA_GPU:-swangle}
[[ "$gpu" = lavapipe || "$gpu" = swangle ]]
if [[ "$gpu" = lavapipe ]]; then
  test -s "$out/media-emulator-gpu-modes.txt"
  grep -qi 'lavapipe' "$out/media-emulator-gpu-modes.txt"
  test -s "$out/media-emulator-ldd.txt"
  grep -Eq 'libpulse\.so\.0 => /' "$out/media-emulator-ldd.txt"
  test -s "$out/media-emulator-version.txt"
fi
if [[ "$gpu" = lavapipe ]]; then
  emulator -avd planejaQA -no-window -no-audio -no-boot-anim -gpu lavapipe -no-snapshot > "$out/media-emulator.log" 2>&1 </dev/null &
else
  emulator -avd planejaQA -no-window -no-audio -no-boot-anim -gpu swangle -no-snapshot > "$out/media-emulator.log" 2>&1 </dev/null &
fi
pid=$!
printf '%s\n' "$pid" > "$RUNNER_TEMP/planeja-emulator.pid"
for i in $(seq 1 120); do
  kill -0 "$pid" || { echo 'Emulator exited before boot'; exit 1; }
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then break; fi
  sleep 3
done
test "$(adb get-state)" = device
test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1
test "$(adb shell getprop ro.build.type | tr -d '\r')" = user
test "$(adb shell getprop ro.debuggable | tr -d '\r')" = 0
adb shell input keyevent 82
adb shell svc wifi disable
adb shell svc data disable
state > "$out/media-package-after.txt"
cmp "$out/media-package-before.txt" "$out/media-package-after.txt"
record > "$out/media-host-after.txt"
