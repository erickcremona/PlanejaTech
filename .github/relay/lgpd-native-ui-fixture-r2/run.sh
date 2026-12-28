#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_REPOSITORY:-}" == erickcremona/PlanejaTech && "${GITHUB_REF:-}" == refs/heads/dot/lgpd-native-ui-fixture-r2 && "${RUNNER_OS:-}" == Linux ]]
[[ "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ && "${GITHUB_RUN_ID:-}" =~ ^[0-9]{1,20}$ ]]
relay="$(cd "$(dirname "$0")" && pwd)"
out="$RUNNER_TEMP/lgpd-native-ui-fixture-r2-evidence"
scratch="$RUNNER_TEMP/lgpd-native-ui-fixture-r2-run"
[[ ! -e "$out" && ! -e "$scratch" ]]; mkdir -m700 "$out" "$scratch"
stage=setup; status=not_executed; image=not_checked; restart=not_observed; cleanup=confirmed; emulator_pid=; acl_changed=0
export JAVA_HOME="${JAVA_HOME_17_X64:-}"; export PATH="$JAVA_HOME/bin:$PATH"
finalize(){
 trap - EXIT; set +e
 if [[ -n "$emulator_pid" ]];then
   adb -s emulator-5554 emu kill >/dev/null 2>&1
   for _ in $(seq 1 20);do kill -0 "$emulator_pid" 2>/dev/null || break; sleep 1;done
   if kill -0 "$emulator_pid" 2>/dev/null;then kill "$emulator_pid" 2>/dev/null; sleep 2;fi
   if kill -0 "$emulator_pid" 2>/dev/null;then cleanup=inconclusive;fi
 fi
 if command -v adb >/dev/null 2>&1;then adb kill-server >/dev/null 2>&1;fi
 if [[ "$acl_changed" == 1 ]];then
   sudo setfacl --restore="$scratch/kvm.acl" >/dev/null 2>&1 || cleanup=inconclusive
   getfacl -p /dev/kvm 2>/dev/null > "$scratch/kvm.after" || cleanup=inconclusive
   cmp -s "$scratch/kvm.acl" "$scratch/kvm.after" || cleanup=inconclusive
 fi
 STAGE="$stage" STATUS="$status" IMAGE="$image" RESTART="$restart" CLEANUP="$cleanup" python3 - "$out" "$scratch" <<'PY'
import json,os,sys,pathlib
out,scratch=map(pathlib.Path,sys.argv[1:])
j={'schema':'lgpd-native-ui-fixture-v2','commit':os.environ['GITHUB_SHA'],'run_id':os.environ['GITHUB_RUN_ID'],'status':os.environ['STATUS'],'stage':os.environ['STAGE'],'scenarios':[],'callback_count':0,'process_restart':os.environ['RESTART'],'image':os.environ['IMAGE'],'cleanup':os.environ['CLEANUP'],'product':'not_tested','gate_effect':'none','baseline_callbacks':0,'baseline_finding':'not_observed','control_tap':False,'old_checkbox':None,'old_confirm':None,'new_checkbox':None,'new_confirm':None}
p=scratch/'instrument.json'
if p.exists():
 d=json.loads(p.read_text());
 for k in ('scenarios','callback_count','baseline_callbacks','baseline_finding','control_tap','old_checkbox','old_confirm','new_checkbox','new_confirm'):j[k]=d[k]
 if d['status']=='failed':j['status']='failed';j['stage']=d['stage']
if j['cleanup']!='confirmed' and j['status']=='passed':j['status']='failed'
(out/'result.json').write_text(json.dumps(j,separators=(',',':')),encoding='utf8')
PY
 (cd "$out" && sha256sum result.json > SHA256SUMS)
 exit 0
}
trap finalize EXIT
[[ -n "$JAVA_HOME" && -x "$JAVA_HOME/bin/javac" && -x "$JAVA_HOME/bin/keytool" && -c /dev/kvm ]]
java_version=$("$JAVA_HOME/bin/java" -version 2>&1); [[ "$java_version" == *'version "17.'* ]]
if [[ ! -r /dev/kvm || ! -w /dev/kvm ]];then
 command -v getfacl >/dev/null && command -v setfacl >/dev/null
 getfacl -p /dev/kvm > "$scratch/kvm.acl"; acl_changed=1
 sudo setfacl -m "u:$(id -un):rw" /dev/kvm >/dev/null
fi
[[ -r /dev/kvm && -w /dev/kvm ]]
stage=sdk
sdk="$scratch/sdk"; mkdir -p "$sdk/cmdline-tools"
curl -fsSL --max-time 240 https://dl.google.com/android/repository/commandlinetools-linux-15859902_latest.zip -o "$scratch/tools.zip"
printf '%s  %s\n' 4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583 "$scratch/tools.zip" | sha256sum -c
unzip -q "$scratch/tools.zip" -d "$sdk/cmdline-tools"; mv "$sdk/cmdline-tools/cmdline-tools" "$sdk/cmdline-tools/latest"
export ANDROID_HOME="$sdk" ANDROID_SDK_ROOT="$sdk" PATH="$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH"
set +o pipefail; yes | sdkmanager --sdk_root="$sdk" --licenses > "$scratch/licenses.log"; set -o pipefail
sdkmanager --sdk_root="$sdk" --install 'platforms;android-35' 'build-tools;35.0.0' 'emulator' 'system-images;android-35;google_apis_playstore;x86_64' 'platform-tools' > "$scratch/sdk.log"
stage=build
bt="$sdk/build-tools/35.0.0"; jar="$sdk/platforms/android-35/android.jar"
mkdir "$scratch/classes" "$scratch/dex"
javac -source 17 -target 17 -cp "$jar" -d "$scratch/classes" "$relay/ProbeActivity.java" "$relay/ProbeInstrumentation.java"
"$JAVA_HOME/bin/jar" cf "$scratch/classes.jar" -C "$scratch/classes" .
"$bt/d8" --min-api 26 --lib "$jar" --output "$scratch/dex" "$scratch/classes.jar"
"$bt/aapt" package -f -M "$relay/AndroidManifest.xml" -I "$jar" -F "$scratch/unsigned.apk"
(cd "$scratch/dex" && "$bt/aapt" add "$scratch/unsigned.apk" classes.dex)
"$bt/zipalign" -f 4 "$scratch/unsigned.apk" "$scratch/aligned.apk"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$scratch/fixture.jks" -storepass fixture-only -keypass fixture-only -alias fixture -keyalg RSA -keysize 2048 -validity 365 -dname 'CN=Disposable QA' >/dev/null 2>&1
"$bt/apksigner" sign --ks "$scratch/fixture.jks" --ks-key-alias fixture --ks-pass pass:fixture-only --key-pass pass:fixture-only --out "$scratch/fixture.apk" "$scratch/aligned.apk"
"$bt/apksigner" verify "$scratch/fixture.apk"
"$bt/aapt" dump badging "$scratch/fixture.apk" > "$scratch/badging.txt"
grep -q "package: name='br.com.planejatech.qatermosr2'" "$scratch/badging.txt"
! grep -q "uses-permission.*android.permission.INTERNET" "$scratch/badging.txt"
stage=emulator
export ANDROID_AVD_HOME="$scratch/avds" ANDROID_USER_HOME="$scratch/android-user" ANDROID_EMULATOR_HOME="$scratch/android-user"
mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_USER_HOME"; umask 077
adb keygen "$ANDROID_EMULATOR_HOME/adbkey"; export ADB_VENDOR_KEYS="$ANDROID_EMULATOR_HOME/adbkey"
adb kill-server; adb start-server
printf 'no\n' | avdmanager create avd --force -n termosQA -k 'system-images;android-35;google_apis_playstore;x86_64' -p "$ANDROID_AVD_HOME/termosQA.avd" >"$scratch/avd.log"
emulator -avd termosQA -port 5554 -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -no-snapshot -wipe-data >"$scratch/emulator.log" 2>&1 &
emulator_pid=$!
for _ in $(seq 1 100);do kill -0 "$emulator_pid"; if [[ "$(adb -s emulator-5554 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]];then break;fi;sleep 3;done
[[ "$(adb -s emulator-5554 shell getprop sys.boot_completed | tr -d '\r')" == 1 && "$(adb -s emulator-5554 shell getprop ro.build.type | tr -d '\r')" == user && "$(adb -s emulator-5554 shell getprop ro.debuggable | tr -d '\r')" == 0 && "$(adb -s emulator-5554 shell getprop ro.build.version.sdk | tr -d '\r')" == 35 && "$(adb -s emulator-5554 shell getprop ro.product.cpu.abi | tr -d '\r')" == x86_64 ]]
[[ "$(adb devices | awk 'NR>1 && NF{print $1,$2}')" == 'emulator-5554 device' ]]
image=user_api35_x86_64
adb -s emulator-5554 shell input keyevent 82 >/dev/null
adb -s emulator-5554 install "$scratch/fixture.apk" >/dev/null
stage=instrumentation; status=failed
timeout 240 adb -s emulator-5554 shell am instrument -w br.com.planejatech.qatermosr2/.ProbeInstrumentation > "$scratch/instrument.log" 2>&1 || true
python3 - "$scratch" <<'PY'
import json,sys,re,pathlib
p=pathlib.Path(sys.argv[1]);s=(p/'instrument.log').read_text(errors='replace');m=re.findall(r'QA_RESULT=(\{[^\r\n]+\})',s)
if len(m)!=1:raise SystemExit(2)
d=json.loads(m[0]);assert d.get('status') in ['passed','failed'] and isinstance(d.get('scenarios'),list) and type(d.get('callback_count')) is int
(p/'instrument.json').write_text(json.dumps(d))
assert d['status']=='passed' and 'INSTRUMENTATION_CODE: -1' in s
PY
stage=restart
adb -s emulator-5554 shell am force-stop br.com.planejatech.qatermosr2
adb -s emulator-5554 shell am start -n br.com.planejatech.qatermosr2/.ProbeActivity >/dev/null
for _ in $(seq 1 5);do
 sleep 2
 if adb -s emulator-5554 shell uiautomator dump /sdcard/lgpd-native-fixture-ui.xml >/dev/null && adb -s emulator-5554 exec-out cat /sdcard/lgpd-native-fixture-ui.xml > "$scratch/restart.xml";then
   if python3 - "$scratch/restart.xml" <<'PY'
import xml.etree.ElementTree as E,sys
r=E.parse(sys.argv[1]);ns=list(r.iter('node'))
c=[n for n in ns if n.attrib.get('text','').casefold()=='li e aceito os termos fictícios'.casefold() and n.attrib.get('package')=='br.com.planejatech.qatermosr2']
b=[n for n in ns if n.attrib.get('text','').casefold()=='confirmar' and n.attrib.get('package')=='br.com.planejatech.qatermosr2']
assert len(c)==len(b)==1 and c[0].attrib.get('checkable')=='true' and c[0].attrib.get('checked')=='false' and b[0].attrib.get('enabled')=='false'
PY
 then restart=passed;break;fi
 fi
done
adb -s emulator-5554 shell rm -f /sdcard/lgpd-native-fixture-ui.xml >/dev/null || true
[[ "$restart" == passed ]] || { restart=failed;exit 1; }
stage=complete;status=passed
