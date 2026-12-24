#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
archive="${1:-${RUNNER_TEMP:-/tmp}/planeja-node-mobile-24.24.0.zip}"
sha=8d563b4b51c3308a5ae97553294c890725b0bd71d7a2d24a2ba77d74115dbbc7
if [[ ! -f "$archive" ]]; then curl -fL --retry 2 --max-time 300 -o "$archive" https://github.com/digidem/nodejs-mobile/releases/download/v24.24.0-0/nodejs-mobile-android-24.24.0-0.zip; fi
printf '%s  %s\n' "$sha" "$archive" | sha256sum -c
mkdir -p android/app/node-runtime android/app/src/main/assets/generated
unzip -oq "$archive" 'include/*' 'bin/arm64-v8a/libnode.so' 'bin/x86_64/libnode.so' -d android/app/node-runtime
python3 - <<'PY'
import pathlib,zipfile
paths=[pathlib.Path('android/runtime.mjs'),pathlib.Path('src'),pathlib.Path('frontend/dist'),pathlib.Path('LICENSE'),pathlib.Path('THIRD-PARTY-NOTICES.md')]
with zipfile.ZipFile('android/app/src/main/assets/generated/product.zip','w',zipfile.ZIP_DEFLATED) as z:
 for p in paths:
  for f in ([p] if p.is_file() else sorted(p.rglob('*'))):
   if f.is_file() and not f.is_symlink(): z.write(f,f.as_posix())
PY
