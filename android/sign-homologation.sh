#!/usr/bin/env bash
# Only the official main publication may access the permanent signing secret.
# The repository secret is a JSON object, never printed, with base64 PKCS12 and password.
set -euo pipefail
umask 077
out="$RUNNER_TEMP/planeja-android-evidence"
mkdir -p "$out"
private="$(mktemp -d "$RUNNER_TEMP/planeja-sign.XXXXXX")"
trap 'rm -rf -- "$private"; unset PT_KEY_PASSWORD' EXIT
if [[ "${SIGNING_MODE:-}" == permanent ]]; then
  [[ "$GITHUB_REPOSITORY" = erickcremona/PlanejaTech && "$GITHUB_REF" = refs/heads/main ]]
  [[ "$GITHUB_EVENT_NAME" = push || "$GITHUB_EVENT_NAME" = workflow_dispatch ]]
  [[ -n "${SIGNING_BUNDLE:-}" ]] || { echo 'Chave permanente ausente: publicação bloqueada.'; exit 1; }
  PRIVATE="$private" node --input-type=module - <<'JS'
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
try {
  const secret=JSON.parse(process.env.SIGNING_BUNDLE);
  if(typeof secret.pkcs12!=='string'||typeof secret.password!=='string'||! /^[a-f0-9]{64}$/.test(secret.password))throw Error();
  const b=Buffer.from(secret.pkcs12,'base64');
  if(b.length<1000||b.length>16000||b.toString('base64')!==secret.pkcs12)throw Error();
  writeFileSync(join(process.env.PRIVATE,'key.p12'),b,{mode:0o600,flag:'wx'});
  writeFileSync(join(process.env.PRIVATE,'password'),secret.password,{mode:0o600,flag:'wx'});
} catch { console.error('Segredo de assinatura inválido; publicação bloqueada.');process.exit(1); }
JS
  export PT_KEY_PASSWORD="$(cat "$private/password")"
else
  [[ "${SIGNING_MODE:-}" = fixture && -z "${SIGNING_BUNDLE:-}" ]]
  export PT_KEY_PASSWORD="$(openssl rand -hex 32)"
  keytool -genkeypair -alias planejatech-homologacao -keyalg RSA -keysize 2048 -validity 30 -dname 'CN=PlanejaTech QA temporario' -storetype PKCS12 -keystore "$private/key.p12" -storepass:env PT_KEY_PASSWORD -keypass:env PT_KEY_PASSWORD >/dev/null 2>&1
fi
unset SIGNING_BUNDLE
tool="$ANDROID_HOME/build-tools/35.0.0/apksigner"
aapt="$ANDROID_HOME/build-tools/35.0.0/aapt"
if [[ "$SIGNING_MODE" = permanent ]]; then
  keytool -exportcert -alias planejatech-homologacao -keystore "$private/key.p12" -storepass:env PT_KEY_PASSWORD -file "$private/cert.der" >/dev/null 2>&1
  expected=$(node -p "require('./android/release-identity.json').certificateSha256")
  printf '%s  %s\n' "$expected" "$private/cert.der" | sha256sum -c >/dev/null
fi
sign() {
  "$tool" sign --ks "$private/key.p12" --ks-type PKCS12 --ks-key-alias planejatech-homologacao --ks-pass env:PT_KEY_PASSWORD --key-pass env:PT_KEY_PASSWORD --v2-signing-enabled true --out "$2" "$1"
  "$tool" verify --verbose --print-certs "$2" > "$3"
  "$aapt" dump badging "$2" > "$4"
}
apk="$out/PlanejaTech-Android-v6.5-Homologacao.apk"
sign "$RUNNER_TEMP/planeja-current-unsigned.apk" "$apk" "$out/apk-signature.txt" "$out/release-badging.txt"
sign "$RUNNER_TEMP/planeja-baseline-unsigned.apk" "$RUNNER_TEMP/planeja-baseline.apk" "$RUNNER_TEMP/baseline-signature.txt" "$RUNNER_TEMP/baseline-badging.txt"
SOURCE="$GITHUB_SHA" APK="$apk" SIGNATURE="$out/apk-signature.txt" BADGING="$out/release-badging.txt" node --input-type=module - <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseApkIdentity,validateIdentity} from './android/release-identity.mjs';
const b=readFileSync(process.env.APK),androidIdentity=parseApkIdentity(readFileSync(process.env.BADGING,'utf8'),readFileSync(process.env.SIGNATURE,'utf8'));
validateIdentity(androidIdentity,{permanent:process.env.SIGNING_MODE==='permanent'});
writeFileSync(process.env.APK+'.manifest.json',JSON.stringify({source:process.env.SOURCE,sha256:createHash('sha256').update(b).digest('hex'),bytes:b.length,release:'homologation-only',version:'6.5.'+androidIdentity.versionCode,signingMode:process.env.SIGNING_MODE,androidIdentity,arch:['arm64-v8a','x86_64'],physicalDevice:'not_run'},null,2));
JS
