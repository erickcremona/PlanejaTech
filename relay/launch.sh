#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C PYTHONDONTWRITEBYTECODE=1
[[ "$#" == 2 && "$(id -u)" != 0 ]]
relay_sha="$1"; output="$2"
[[ "$relay_sha" =~ ^[0-9a-f]{64}$ && "$output" == "$RUNNER_TEMP/ec05-public-evidence" && ! -e "$output" ]]
# Check inherited policy before dropping any env entries or contacting network.
 /usr/bin/python3 -B -c 'import os,guard;guard.no_proxy(os.environ)'
# Provisioner 20261111.635 is expected, not observed by this job.
# One diagnostic is authorized for post-run official same-job verification
# only. No qualification or promotion before independent log review.
printf '%s\n' 'Provisioner expected-only: 20261111.635; official same-job post-run verification required.' >&2
sudo -n /usr/bin/python3 -I -B -c 'import os;assert not any(k.lower().endswith("_proxy") and v for k,v in os.environ.items());assert not any(os.environ.get(k) for k in ("APT_CONFIG","SSL_CERT_FILE","SSL_CERT_DIR","CURL_CA_BUNDLE","REQUESTS_CA_BUNDLE","LD_PRELOAD"))'
[[ "$(sha256sum RELAY-SHA256SUMS | cut -d' ' -f1)" == "$relay_sha" ]]
sha256sum -c RELAY-SHA256SUMS >/dev/null
stage="$(sudo -n mktemp -d /var/tmp/ec05-stage-XXXXXXXX)"
[[ "$stage" == /var/tmp/ec05-stage-* ]]
cleanup() {
 rc=$?;trap - EXIT
 # Stage is freshly made by root and verified as root-owned. Only own path.
 if sudo -n test -d "$stage/audit"; then
   if mkdir -m 700 "$output"; then
     if ! cp -r "$stage/audit/." "$output/"; then rc=1;fi
   else rc=1;fi
 fi
 sudo -n rm -rf --one-file-system -- "$stage" || rc=1
 [[ ! -e "$stage" ]] || rc=1
 exit "$rc"
}
trap cleanup EXIT
sudo -n install -d -m 755 "$stage/relay"
sudo -n install -m 444 RELAY-SHA256SUMS "$stage/relay/RELAY-SHA256SUMS"
while read -r hash path; do
 [[ "$hash" =~ ^[0-9a-f]{64}$ && "$path" =~ ^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$ && "/$path/" != *"/../"* && "/$path/" != *"/./"* && -f "$path" && ! -L "$path" ]]
 sudo -n install -d -m 755 "$stage/relay/$(dirname "$path")"
 sudo -n install -m 444 "$path" "$stage/relay/$path"
done < RELAY-SHA256SUMS
# Verify root-owned staged bytes before interpreting any Python or shell.
sudo -n /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C /bin/bash -c 'set -eu;cd "$1/relay";[[ "$(sha256sum RELAY-SHA256SUMS | cut -d" " -f1)" == "$2" ]];sha256sum -c RELAY-SHA256SUMS >/dev/null' bash "$stage" "$relay_sha"
sudo -n /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C HOME=/root GITHUB_ACTIONS="$GITHUB_ACTIONS" RUNNER_ENVIRONMENT="$RUNNER_ENVIRONMENT" RUNNER_OS="$RUNNER_OS" RUNNER_ARCH="$RUNNER_ARCH" ImageOS="$ImageOS" ImageVersion="$ImageVersion" GITHUB_REPOSITORY="$GITHUB_REPOSITORY" GITHUB_REF="$GITHUB_REF" GITHUB_EVENT_NAME="$GITHUB_EVENT_NAME" GITHUB_JOB="$GITHUB_JOB" GITHUB_RUN_ATTEMPT="$GITHUB_RUN_ATTEMPT" GITHUB_RUN_ID="$GITHUB_RUN_ID" GITHUB_SHA="$GITHUB_SHA" /bin/bash "$stage/relay/root-launcher.sh" "$stage" "$GITHUB_WORKSPACE" "$(id -u)" "$(id -g)" "$relay_sha"
