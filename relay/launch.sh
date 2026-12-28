#!/usr/bin/env bash
# Prospective disposable hosted runner only. No package operation or network.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C PYTHONDONTWRITEBYTECODE=1
[[ "$#" == 2 && "$(id -u)" != 0 ]]
digest="$1"; out="$2"
[[ "$digest" =~ ^[0-9a-f]{64}$ && "$out" == "$RUNNER_TEMP/ec05-apt-config-refined-categories.json" && ! -e "$out" ]]
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_ENVIRONMENT" == github-hosted && "$RUNNER_OS" == Linux && "$RUNNER_ARCH" == X64 && "$ImageOS" == ubuntu24 && "$ImageVersion" == 20261129.29.1 && "$GITHUB_REPOSITORY" == erickcremona/PlanejaTech && "$GITHUB_REF" == refs/heads/dot/ec05-apt-config-refined-once && "$GITHUB_EVENT_NAME" == push && "$GITHUB_JOB" == ec05_apt_config_refined && "$GITHUB_RUN_ATTEMPT" == 1 ]]
[[ "$(sha256sum RELAY-SHA256SUMS | cut -d' ' -f1)" == "$digest" ]]
sha256sum -c RELAY-SHA256SUMS >/dev/null
# No proxy/config policy is stripped before checking. If present, stop.
if ! /usr/bin/python3 -B -c 'import os,guard;raise SystemExit(2 if any(guard.policy(os.environ).values()) else 0)' >/dev/null 2>&1; then
 printf '{"status":"inconclusive","reason":"inherited_policy_unqualified","raw_output_exported":false,"authority":"none","gate_effect":"none","retry_allowed":false}\n' > "$out"
 exit 2
fi
if ! sudo -n /usr/bin/python3 -I -B -c 'import os;raise SystemExit(2 if any(k.lower().endswith("_proxy") and v for k,v in os.environ.items()) or any(os.environ.get(k) for k in ("APT_CONFIG","SSL_CERT_FILE","SSL_CERT_DIR","CURL_CA_BUNDLE","REQUESTS_CA_BUNDLE","LD_PRELOAD")) else 0)' >/dev/null 2>&1; then
 printf '{"status":"inconclusive","reason":"root_policy_or_privilege_unqualified","raw_output_exported":false,"authority":"none","gate_effect":"none","retry_allowed":false}\n' > "$out"
 exit 2
fi
# Fresh root-owned stage contains only the exact diagnostic source. No
# package cache, APT config edits, source updates, archive or reader.
stage="$(sudo -n mktemp -d /var/tmp/ec05-apt-refined-read-XXXXXXXX 2>/dev/null)"
[[ "$stage" == /var/tmp/ec05-apt-refined-read-* ]]
cleanup() {
 rc=$?;trap - EXIT
 if sudo -n test -f "$stage/categories.json" 2>/dev/null;then
   # Root script is pinned and result strictly category-only. Copy only
   # bounded regular output; no arbitrary stdout/stderr or temp files.
   if sudo -n /bin/bash -c 'set -eu; [[ -f "$1/categories.json" && ! -L "$1/categories.json" && "$(stat -c %s "$1/categories.json")" -le 65536 ]]; chmod 444 "$1/categories.json";chmod 711 "$1"' bash "$stage" >/dev/null 2>&1; then
    cp "$stage/categories.json" "$out" || rc=2
   else rc=2;fi
 fi
 sudo -n rm -rf --one-file-system -- "$stage" >/dev/null 2>&1 || rc=2
 [[ ! -e "$stage" ]] || rc=2
 if [[ ! -f "$out" ]]; then printf '{"status":"inconclusive","reason":"diagnostic_not_completed","raw_output_exported":false,"authority":"none","gate_effect":"none","retry_allowed":false}\n' > "$out";rc=2;fi
 printf '{"exit_code":%d,"owned_stage_absent":%s,"authority":"none","gate_effect":"none","retry_allowed":false}\n' "$rc" "$(if [[ ! -e "$stage" ]];then echo true;else echo false;fi)" > "$RUNNER_TEMP/ec05-apt-config-refined-cleanup.json"
 exit "$rc"
}
trap cleanup EXIT
sudo -n install -m 0444 -o 0 -g 0 apt_config_diagnostic.py "$stage/apt_config_diagnostic.py" >/dev/null 2>&1
sudo -n install -m 0444 -o 0 -g 0 RELAY-SHA256SUMS "$stage/RELAY-SHA256SUMS" >/dev/null 2>&1
# Verify frozen copied code before root interpretation. Then exactly one
# unshared direct-IP namespace (no routes), no proxy detection/program,
# one apt-config dump command; no actual proxy/HTTPS connection.
sudo -n /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C /bin/bash -c 'set -Eeuo pipefail;umask 077;[[ "$(stat -c %u:%a "$1")" == 0:700 && "$(sha256sum "$1/RELAY-SHA256SUMS"|cut -d" " -f1)" == "$2" ]];expected="$(grep -E "^[0-9a-f]{64}  apt_config_diagnostic[.]py$" "$1/RELAY-SHA256SUMS"|cut -d" " -f1)";[[ "$expected" =~ ^[0-9a-f]{64}$ && "$(sha256sum "$1/apt_config_diagnostic.py"|cut -d" " -f1)" == "$expected" ]];host="$(readlink /proc/self/ns/net)";exec timeout --signal=TERM --kill-after=5s 30s unshare --net --pid --fork --kill-child=KILL --mount-proc /usr/bin/python3 -I -B "$1/apt_config_diagnostic.py" "$1/categories.json" "$host"' bash "$stage" "$digest" >/dev/null 2>&1
