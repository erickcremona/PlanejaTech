#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
sdk="${ANDROID_HOME:?Existing SDK required (no downloads)}"
bt="$sdk/build-tools/35.0.0"; platform="$sdk/platforms/android-35/android.jar"
for x in aapt2 d8 zipalign apksigner; do test -x "$bt/$x"; done
test -f "$platform"
for x in javac jar keytool zip python3; do command -v "$x" >/dev/null; done
out="$(mktemp -d "${TMPDIR:-/tmp}/planeja-a11y-fixture.XXXXXXXX")"
mkdir "$out/classes" "$out/dex"
"$bt/aapt2" link -I "$platform" --manifest AndroidManifest-r5.xml -A assets -o "$out/unsigned.apk"
javac -source 8 -target 8 -classpath "$platform" -d "$out/classes" src/org/example/planeja/a11yfixture/*.java
jar cf "$out/classes.jar" -C "$out/classes" .
"$bt/d8" --lib "$platform" --min-api 30 --output "$out/dex" "$out/classes.jar"
(cd "$out/dex" && zip -q "$out/unsigned.apk" classes.dex)
"$bt/zipalign" -f 4 "$out/unsigned.apk" "$out/aligned.apk"
password="$(python3 -c 'import secrets;print(secrets.token_hex(24))')"
export FIXTURE_SIGN_PASSWORD="$password"
keytool -genkeypair -keystore "$out/fixture-signing.p12" -storetype PKCS12 -alias qa-a11y -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=Disposable QA Fixture' -storepass:env FIXTURE_SIGN_PASSWORD -keypass:env FIXTURE_SIGN_PASSWORD >/dev/null 2>&1
"$bt/apksigner" sign --ks "$out/fixture-signing.p12" --ks-key-alias qa-a11y --ks-pass env:FIXTURE_SIGN_PASSWORD --key-pass env:FIXTURE_SIGN_PASSWORD --out "$out/fixture.apk" "$out/aligned.apk"
unset FIXTURE_SIGN_PASSWORD password
rm -- "$out/fixture-signing.p12" "$out/unsigned.apk" "$out/aligned.apk"
"$bt/apksigner" verify --print-certs "$out/fixture.apk"
"$bt/aapt2" dump permissions "$out/fixture.apk"
printf 'APK=%s\n' "$out/fixture.apk"
