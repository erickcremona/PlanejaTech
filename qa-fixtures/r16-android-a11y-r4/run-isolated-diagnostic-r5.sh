#!/usr/bin/env bash
set -euo pipefail
verify_namespace(){
 test "$(id -u)" != 0
 grep -Eq '^NoNewPrivs:[[:space:]]+1$' /proc/self/status
 grep -Eq '^CapEff:[[:space:]]+0+$' /proc/self/status
 grep -Eq '^CapPrm:[[:space:]]+0+$' /proc/self/status
 test "$(readlink /proc/self/ns/net)" = "$EXPECTED_NETNS"
 test "$EXPECTED_NETNS" != "$HOST_NETNS"
 ip -j link show | python3 -c 'import json,sys; sys.exit(0 if [x["ifname"] for x in json.load(sys.stdin)] == ["lo"] else 1)'
 ip -j route show default | python3 -c 'import json,sys; sys.exit(0 if not json.load(sys.stdin) else 1)'
 ip -6 -j route show default | python3 -c 'import json,sys; sys.exit(0 if not json.load(sys.stdin) else 1)'
}
verify_namespace
echo isolated_nonroot_loopback_only_no_default_routes=yes
set -euo pipefail
export ANDROID_AVD_HOME="$RUNNER_TEMP/planeja-avds"
export ANDROID_USER_HOME="$RUNNER_TEMP/planeja-android-user"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_USER_HOME"
# Generate the ephemeral runner key before AVD startup so the official
# user image can authorize its own host without disabling authentication.
umask 077
adb keygen "$ANDROID_EMULATOR_HOME/adbkey"
test -s "$ANDROID_EMULATOR_HOME/adbkey.pub"
export ADB_VENDOR_KEYS="$ANDROID_EMULATOR_HOME/adbkey"
adb kill-server
adb start-server
# Use the virtual image default hardware profile; the Pixel profile
# lookup failed on the installed image despite avdmanager exit 0.
printf 'no\n' | avdmanager create avd --force -n planejaQA -k 'system-images;android-35;google_apis_playstore;x86_64' -p "$ANDROID_AVD_HOME/planejaQA.avd" 2>&1 | tee "$RUNNER_TEMP/avd-create.log"
avdmanager list avd
emulator -list-avds | tee -a "$RUNNER_TEMP/avd-create.log" | grep -Fx planejaQA
test -f "$ANDROID_AVD_HOME/planejaQA.ini"
test -f "$ANDROID_AVD_HOME/planejaQA.avd/config.ini"
emulator -avd planejaQA -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -no-snapshot -wipe-data > "$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
printf "%s\n" "$pid" > "$RUNNER_TEMP/planeja-emulator.pid"
trap 'kill "$pid" 2>/dev/null || true; adb kill-server || true' EXIT
for i in $(seq 1 120); do
  kill -0 "$pid" || { cat "$RUNNER_TEMP/emulator.log"; exit 1; }
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then break; fi
  sleep 3
done
test "$(readlink /proc/"$pid"/ns/net)" = "$EXPECTED_NETNS"
adb devices -l
test "$(adb get-state)" = device
test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1
# Use a release-signed user image: userdebug Android automatically enables WebView DevTools.
build_type=$(adb shell getprop ro.build.type | tr -d '\r')
debuggable=$(adb shell getprop ro.debuggable | tr -d '\r')
out="$RUNNER_TEMP/planeja-android-evidence"; mkdir -p "$out"
printf 'build_type=%s\nro.debuggable=%s\n' "$build_type" "$debuggable" | tee "$out/android-image-security.txt"
[[ "$build_type" = user && "$debuggable" = 0 ]]
serial=$(adb devices | awk '/^emulator-[0-9]+[[:space:]]+device$/ {print $1}')
[[ "$serial" =~ ^emulator-[0-9]+$ ]]
[[ "$(adb devices | awk 'NR>1 && NF {print $1 " " $2}')" = "$serial device" ]]
[[ "$(adb -s "$serial" shell getprop ro.kernel.qemu | tr -d '\r')" = 1 ]]
[[ "$(adb -s "$serial" shell getprop ro.build.version.sdk | tr -d '\r')" = 35 ]]
export ANDROID_SERIAL="$serial"
[[ "$(adb shell getprop ro.build.fingerprint | tr -d '\r')" = 'google/sdk_gphone64_x86_64/emu64xa:15/AE3A.240806.036/12592187:user/release-keys' ]]
adb shell dumpsys webviewupdate | grep -F 'Current WebView package (name, version): (com.google.android.webview, 124.0.6367.219)'
adb shell input keyevent 82
adb shell settings put system system_locales en-US
adb shell wm size 900x2400
adb shell wm density 320

adb shell svc wifi disable
adb shell svc data disable

# Guest preferences are observations only: R2 saw mobile_data remain 1.
# External isolation is enforced as a stronger property by the host namespace.
sanitize_setting(){ case "$1" in 0|1|null) printf '%s' "$1";; *) printf other;; esac; }
export GUEST_WIFI_SETTING="$(sanitize_setting "$(adb shell settings get global wifi_on | tr -d '\r')")"
export GUEST_MOBILE_SETTING="$(sanitize_setting "$(adb shell settings get global mobile_data | tr -d '\r')")"
printf 'guest wifi_on=%s mobile_data=%s (settings only)\n' "$GUEST_WIFI_SETTING" "$GUEST_MOBILE_SETTING"
verify_namespace
set -euo pipefail
cd qa-fixtures/r16-android-a11y-r4
serial=$(adb devices | awk '/^emulator-[0-9]+[[:space:]]+device$/ {print $1}')
[[ "$serial" =~ ^emulator-[0-9]+$ ]]
export ANDROID_SERIAL="$serial"
if adb shell pm path org.example.planeja.a11yfixture | grep -q '^package:'; then exit 1; fi
adb install "$FIXTURE_APK" | grep -F Success
mkdir -p "$RUNNER_TEMP/a11y-report"
report="$RUNNER_TEMP/a11y-report"
shell_exit=0; python3 run-diagnostic-observer.py "$report/shell.json" || shell_exit=$?
adb shell am force-stop org.example.planeja.a11yfixture
native_exit=0; adb shell am instrument -w org.example.planeja.a11yfixture/.DiagnosticInstrumentation > "$RUNNER_TEMP/a11y-native.txt" || native_exit=$?
verify_namespace
test "$(readlink /proc/"$pid"/ns/net)" = "$EXPECTED_NETNS"
python3 - "$report" "$RUNNER_TEMP/a11y-native.txt" "$shell_exit" "$native_exit" <<'PY2'
import json,pathlib,sys,os,hashlib
report=pathlib.Path(sys.argv[1]);shell=json.loads((report/'shell.json').read_text());text=pathlib.Path(sys.argv[2]).read_text()
rows=[line.removeprefix('INSTRUMENTATION_RESULT: fixtureJson=') for line in text.splitlines() if line.startswith('INSTRUMENTATION_RESULT: fixtureJson=')]
native=json.loads(rows[0]) if len(rows)==1 else {'status':'HARNESS_ERROR','productGate':'NOT_RUN','scope':'fixture-only'}
# All stored observations derive only from unique, known fixture labels. No raw XML, APK, key, or instrumentation output.
for result in (shell,native):
 assert result.get('scope')=='fixture-only' and result.get('productGate')=='NOT_RUN'
summary={'scope':'independent diagnostic variant R5 only','diagnosticOnly':True,'referenceProfileMatched':native.get('webViewPackage')=='com.google.android.webview' and native.get('webViewVersion')=='124.0.6367.219' and native.get('imageFingerprint')=='google/sdk_gphone64_x86_64/emu64xa:15/AE3A.240806.036/12592187:user/release-keys','productGate':'NOT_RUN','source':os.environ['GITHUB_SHA'],'isolation':{'nonroot':True,'noNewPrivileges':True,'noEffectiveOrPermittedCapabilities':True,'distinctNamespace':True,'onlyLoopback':True,'noIPv4orIPv6DefaultRoute':True,'emulatorInSameNamespace':True,'guestWifiSetting':os.environ['GUEST_WIFI_SETTING'],'guestMobileSetting':os.environ['GUEST_MOBILE_SETTING'],'guestSettingsNotUsedAsNetworkProof':True},'shellExit':int(sys.argv[3]),'nativeExit':int(sys.argv[4]),'shell':shell,'native':native,'imageRevision':[line for line in (pathlib.Path(os.environ['ANDROID_HOME'])/'system-images/android-35/google_apis_playstore/x86_64/source.properties').read_text().splitlines() if line.startswith(('Pkg.Revision=','AndroidVersion.ApiLevel='))]}
out=pathlib.Path(os.environ['GITHUB_WORKSPACE'])/'a11y-summary';out.mkdir();(out/'result.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps({'scope':summary['scope'],'source':summary['source'],'referenceProfileMatched':summary['referenceProfileMatched'],'productGate':'NOT_RUN','shellStatus':shell.get('status'),'nativeStatus':native.get('status'),'shellStages':[{'stage':s['stage'],'targetStatus':s.get('inventory',{}).get('targetStatus')} for s in shell.get('snapshots',[])],'nativeStages':[{'stage':s['stage'],'targetStatus':s.get('targetStatus')} for s in native.get('snapshots',[])]}))
if not summary['referenceProfileMatched'] or shell.get('status')!='OBSERVED' or native.get('status')!='OBSERVED' or int(sys.argv[3]) or int(sys.argv[4]):sys.exit(2)
PY2
