#!/usr/bin/env bash
set -euo pipefail
p=.github/relay/ec04-legacy-native;out=$1
mkdir -p "$out"
build="$RUNNER_TEMP/legacy-native-build";mkdir -p "$build/classes" "$build/dex"
sdk="$ANDROID_HOME/platforms/android-35/android.jar";bt="$ANDROID_HOME/build-tools/35.0.0"
javac -source 8 -target 8 -classpath "$sdk" -d "$build/classes" "$p/Probe.java"
"$bt/d8" --lib "$sdk" --min-api 26 --output "$build/dex" $(find "$build/classes" -name '*.class')
"$bt/aapt2" link -I "$sdk" --manifest "$p/AndroidManifest.xml" -o "$build/base.apk"
(cd "$build/dex";zip -q "$build/base.apk" classes.dex)
"$bt/zipalign" -f 4 "$build/base.apk" "$build/aligned.apk"
keytool -genkeypair -keystore "$build/ephemeral.jks" -storepass diagnostic-only -keypass diagnostic-only -alias diagnostic -keyalg RSA -keysize 2048 -validity 1 -dname 'CN=EC04 synthetic diagnostic'
"$bt/apksigner" sign --ks "$build/ephemeral.jks" --ks-pass pass:diagnostic-only --key-pass pass:diagnostic-only --out "$build/diagnostic.apk" "$build/aligned.apk"
"$bt/apksigner" verify "$build/diagnostic.apk"
# Dedicated ephemeral diagnostic package only; no product APK or secrets.
pkg=br.com.planeja.legacyvideolab
adb install "$build/diagnostic.apk"
adb shell getprop ro.build.type > "$out/build-type.txt"
adb shell getprop ro.debuggable > "$out/debuggable.txt"
adb shell cat /proc/sys/kernel/random/boot_id > "$out/initial-boot.txt"
adb shell dumpsys media.codec > "$out/codec-capabilities.txt"
boot=$(tr -d '\r\n' < "$out/initial-boot.txt")
for seconds in 1 2 4 60; do
  test "$(adb get-state)" = device
  test "$(adb shell cat /proc/sys/kernel/random/boot_id | tr -d '\r\n')" = "$boot"
  adb shell am force-stop "$pkg"
  adb shell am start -W -n "$pkg/.Probe" --ei seconds "$seconds" | tee "$out/launch-$seconds.txt"
  # One attempt per duration. No transport recovery/replay or retries.
  cutoff=$((SECONDS+seconds*6+100));success=0
  while (( SECONDS < cutoff )); do
    adb logcat -d -s EC04LegacyNative:I '*:S' > "$out/native-$seconds.log"
    if grep -q "EC04_FAIL $seconds " "$out/native-$seconds.log"; then cat "$out/native-$seconds.log";exit 1;fi
    if grep -q "EC04_RESULT {\"seconds\":$seconds," "$out/native-$seconds.log"; then success=1;break;fi
    test "$(adb get-state)" = device
    test "$(adb shell cat /proc/sys/kernel/random/boot_id | tr -d '\r\n')" = "$boot"
    adb shell pidof "$pkg" > "$out/pid-$seconds.txt"
    sleep 2
  done
  test "$success" = 1
  python3 - "$out/native-$seconds.log" "$seconds" "$out/receipt-$seconds.json" <<'PY'
import json,sys
rows=[json.loads(line.split('EC04_RESULT ',1)[1]) for line in open(sys.argv[1]) if 'EC04_RESULT ' in line]
matched=[x for x in rows if x['seconds']==int(sys.argv[2])]
assert len(matched)==1
open(sys.argv[3],'w').write(json.dumps(matched[0],indent=2))
PY
  adb exec-out run-as "$pkg" cat "files/probe-$seconds.mp4" > "$out/probe-$seconds.mp4"
  python3 "$p/verify.py" "$out/probe-$seconds.mp4" "$seconds" "$out/receipt-$seconds.json" | tee "$out/independent-$seconds.json"
done
