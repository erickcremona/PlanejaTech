#!/usr/bin/env bash
set -euo pipefail
p=.github/relay/ec04-witness
out=$1; fixtures=$2
build="$RUNNER_TEMP/witness-build";mkdir -p "$build/classes" "$build/dex"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"; bt="$ANDROID_HOME/build-tools/35.0.0"
javac -source 8 -target 8 -classpath "$sdk" -d "$build/classes" "$p/Probe.java"
"$bt/d8" --lib "$sdk" --min-api 26 --output "$build/dex" $(find "$build/classes" -name '*.class')
"$bt/aapt2" compile --dir "$p/res" -o "$build/resources.zip"
"$bt/aapt2" link -I "$sdk" --manifest "$p/AndroidManifest.xml" -A "$fixtures" -o "$build/base.apk" "$build/resources.zip"
(cd "$build/dex"; zip -q "$build/base.apk" classes.dex)
"$bt/zipalign" -f 4 "$build/base.apk" "$build/aligned.apk"
keytool -genkeypair -keystore "$build/ephemeral.jks" -storepass diagnostic-only -keypass diagnostic-only -alias diagnostic -keyalg RSA -keysize 2048 -validity 1 -dname 'CN=EC04 diagnostic only'
"$bt/apksigner" sign --ks "$build/ephemeral.jks" --ks-pass pass:diagnostic-only --key-pass pass:diagnostic-only --out "$build/diagnostic.apk" "$build/aligned.apk"
"$bt/apksigner" verify "$build/diagnostic.apk"
adb shell dumpsys webviewupdate > "$out/android-webview-version.txt"
adb install "$build/diagnostic.apk"
adb shell am start -W -n br.com.planeja.ec04witness/.Probe
# Use accessibility bounds for every click, not fixed coordinates or synthetic JS events.
for label in "Play complete control" "Play truncated control"; do
  found=0
  for sample in $(seq 1 15); do
    adb shell uiautomator dump /sdcard/ec04-window.xml >/dev/null
    adb pull /sdcard/ec04-window.xml "$out/android-window-$sample.xml" >/dev/null
    if point=$(python3 - "$out/android-window-$sample.xml" "$label" <<'PY'
import sys,re,xml.etree.ElementTree as E
n=[n for n in E.parse(sys.argv[1]).iter('node') if n.get('text')==sys.argv[2] and n.get('enabled')=='true']
assert len(n)==1
a,b,c,d=map(int,re.findall(r'\d+',n[0].get('bounds')))
assert c>a and d>b
print((a+c)//2,(b+d)//2)
PY
); then found=1; break; fi
    sleep 1
  done
  test "$found" = 1
  adb shell screencap -p /sdcard/ec04-control.png
  adb pull /sdcard/ec04-control.png "$out/android-before-${label// /-}.png"
  adb shell input tap $point
done
for i in $(seq 1 25); do
 adb logcat -d -s EC04Witness:I '*:S' > "$out/android-witness.log"
 if [[ $(grep -c 'EC04_RESULT ' "$out/android-witness.log" || true) = 2 ]]; then exit 0; fi
 sleep 1
done
exit 1
