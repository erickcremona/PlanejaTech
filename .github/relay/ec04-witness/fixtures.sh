#!/usr/bin/env bash
set -euo pipefail
out=$1
mkdir -p "$out"
cp .github/relay/ec04-witness/{index.html,run.mjs,observe-decoded-timeline.mjs} "$out/"
# Same public synthetic-only artifact, exact run association, exact ZIP and media file digest.
# Token has actions:read, not write; never print token, never use checkout credentials.
gh api repos/erickcremona/PlanejaTech/actions/artifacts/17909561933 > "$RUNNER_TEMP/ec04-archive-meta.json"
python3 - "$RUNNER_TEMP/ec04-archive-meta.json" <<'PY'
import json,sys
a=json.load(open(sys.argv[1]))
assert a['id']==17909561933 and a['workflow_run']['id']==51941165689 and a['workflow_run']['head_sha']=='4a29f19c199a7705493993f52d67d623beef646b'
assert a['digest']=='sha256:28d12e76223576e8da619e50d7b37cef486c77217f3374866edb8c581ea53c3d' and not a['expired'] and a['size_in_bytes']==286723
PY
gh api repos/erickcremona/PlanejaTech/actions/artifacts/17909561933/zip > "$RUNNER_TEMP/ec04-source.zip"
printf '%s  %s\n' 28d12e76223576e8da619e50d7b37cef486c77217f3374866edb8c581ea53c3d "$RUNNER_TEMP/ec04-source.zip" | sha256sum -c
unzip -p "$RUNNER_TEMP/ec04-source.zip" media-ec04-legacy-Filme-Android-QA.webm > "$out/truncated.webm"
printf '%s  %s\n' c3bea5eadbe0791906b2a02b95c13c5aa8773dfaee2b3fe9b0651ad626dd5ad7 "$out/truncated.webm" | sha256sum -c
ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=640x360:rate=24 -t 2 -an -c:v libvpx -pix_fmt yuv420p -threads 1 "$out/complete.webm"
sha256sum "$out/"*.webm > "$RUNNER_TEMP/ec04-fixture-hashes.txt"
python3 .github/relay/ec04-witness/validate.py "$out" > "$RUNNER_TEMP/ec04-independent-fixtures.json"
