#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C PYTHONDONTWRITEBYTECODE=1
[[ $(id -u) == 0 && "$#" == 5 ]]
stage="$1"; checkout="$2"; uid="$3"; gid="$4"; relay_sha="$5"
[[ "$stage" == /var/tmp/ec05-stage-* && "$checkout" == /home/runner/work/* && "$relay_sha" =~ ^[0-9a-f]{64}$ ]]
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_ENVIRONMENT" == github-hosted && "$RUNNER_OS" == Linux && "$RUNNER_ARCH" == X64 && "$ImageOS" == ubuntu24 && "$ImageVersion" == 20261129.29.1 ]]
[[ "$GITHUB_REPOSITORY" == erickcremona/PlanejaTech && "$GITHUB_REF" == refs/heads/dot/ec05-global12-proof-once && "$GITHUB_EVENT_NAME" == push && "$GITHUB_JOB" == ec05_global12 && "$GITHUB_RUN_ATTEMPT" == 1 ]]
# ImageOS/ImageVersion are observed above; provisioner is an expected
# declaration only. The post-run external official same-job log gate
# remains mandatory; this launcher cannot mark it qualified.
printf '%s\n' 'Provisioner expected-only: 20261111.635; official same-job post-run verification required.' >&2
[[ "$uid" =~ ^[1-9][0-9]*$ && "$gid" =~ ^[1-9][0-9]*$ && "$(stat -c '%u:%a' "$stage")" == 0:700 ]]
cd "$stage/relay"
[[ "$(sha256sum RELAY-SHA256SUMS | cut -d' ' -f1)" == "$relay_sha" ]]
sha256sum -c RELAY-SHA256SUMS >/dev/null
[[ "$(sha256sum runtime/RUNTIME-SHA256SUMS | cut -d' ' -f1)" == 6a089e046b2a8a1e4c00e641446663966926cf07b10af145bae033f470fc3ce7 ]]
(cd runtime && sha256sum -c RUNTIME-SHA256SUMS >/dev/null)
[[ "$(sha256sum wrapper/WRAPPER-SHA256SUMS | cut -d' ' -f1)" == 2bdaed41b1d380c3fe24921d7d37df97136c27074e4ed4844d316cbd66d9a502 ]]
(cd wrapper && sha256sum -c WRAPPER-SHA256SUMS >/dev/null)
# Explicit proxy policy verification was performed before sudo. Reconfirm
# actual sanitized root environment and no custom proxy/TLS settings.
 /usr/bin/python3 -B -c 'import os,guard;guard.no_proxy(os.environ)'
[[ "$(awk '/^MemAvailable:/{print $2}' /proc/meminfo)" -ge 3145728 ]]
[[ "$(df -Pk / | awk 'NR==2{print $4}')" -ge 2097152 ]]
mkdir -m 700 "$stage/audit"
runtime_mount="$(mktemp -d /tmp/ec05-runtime-XXXXXXXX)"
mounted=0
finalize() {
 rc=$?;trap - EXIT
 clean=true
 if ((mounted)); then if ! umount "$runtime_mount"; then clean=false;rc=1;fi;fi
 if [[ "$clean" == true ]]; then rmdir "$runtime_mount" || { clean=false;rc=1; };fi
 printf '{"exit":%d,"runtime_mount_cleanup_verified":%s,"authority":"none"}\n' "$rc" "$clean" > "$stage/audit/controller-cleanup.json"
 # Audit includes exclusively validated/allowlisted files, make available to
 # unprivileged uploader only after root execution stops.
 find "$stage/audit" -type f -exec chmod 444 {} +
 find "$stage/audit" -type d -exec chmod 555 {} +
 chmod 711 "$stage"
 exit "$rc"
}
trap finalize EXIT
mount -t tmpfs -o size=1536m,nr_inodes=65536,mode=0755,nodev,nosuid,noexec tmpfs "$runtime_mount"
mounted=1
[[ "$(findmnt -n -o FSTYPE --target "$runtime_mount")" == tmpfs && "$(df -Pk "$runtime_mount" | awk 'NR==2{print $2}')" -ge 1572864 ]]
 /usr/bin/python3 -B "$stage/relay/runtime_evidence.py" before "$stage/audit/before-inventory.tsv"
export EC05_RUNTIME_MANIFEST_SHA256=6a089e046b2a8a1e4c00e641446663966926cf07b10af145bae033f470fc3ce7
set +e
timeout --signal=TERM --kill-after=15s 17m /usr/bin/prlimit --fsize=536870912 -- /usr/bin/python3 -B "$stage/relay/runtime/controller_entry.py" "$stage/relay/runtime" "$runtime_mount" "$stage/audit/runtime-receipt.json"
pkg_rc=$?
set -e
if [[ "$pkg_rc" != 0 ]]; then
 [[ -f "$stage/audit/runtime-receipt.json" ]] || printf '{"status":"blocked_or_inconclusive","reason":"runtime_controller_not_completed","reader_executed":false,"authority":"none"}\n' > "$stage/audit/runtime-receipt.json"
 exit "$pkg_rc"
fi
 /usr/bin/python3 -B "$stage/relay/runtime_receipt.py" "$stage/audit/runtime-receipt.json" "$runtime_mount/verified-archives.json" "$GITHUB_RUN_ID" "$GITHUB_SHA"
cp "$runtime_mount/verified-archives.json" "$stage/audit/package-lock.json"
cp "$runtime_mount/post-inventory-sha256.txt" "$stage/audit/post-inventory-sha256.txt"
# Authenticated public metadata proof must export/validate before deleting the
# 1.5GiB package mount or entering the reader namespace. No package or index
# body is exported. InRelease/cleartext/public keyring + exact filtered plans.
if ! timeout --signal=TERM --kill-after=5s 3m /usr/bin/prlimit --fsize=25165824 -- /usr/bin/python3 -B "$stage/relay/runtime_evidence.py" collect "$runtime_mount" "$stage/audit/package-evidence" "$stage/audit/before-inventory.tsv" "$stage/audit/runtime-receipt.json" "$GITHUB_RUN_ID" "$GITHUB_SHA"; then
 printf '{"status":"blocked_or_inconclusive","reason":"package_evidence_missing_or_invalid","reader_executed":false,"authority":"none"}\n' > "$stage/audit/package-evidence-status.json"
 exit 2
fi
# Destroy temporary package/index/download store before reader namespace.
umount "$runtime_mount"; mounted=0
# Leave empty mountpoint for trap to rmdir.
# Verify candidate UID/GID is not present in local account database or
# current process real/effective/saved/fs IDs and supplementary groups.
# No useradd, groupadd or actual host account created.
 /usr/bin/python3 -B "$stage/relay/lab_identity.py" host-check "$uid" "$gid" "$stage/audit/lab-identity-preflight.json"
export EC05_HOST_NETNS="$(readlink /proc/self/ns/net)" EC05_HOST_MNTNS="$(readlink /proc/self/ns/mnt)" EC05_HOST_PIDNS="$(readlink /proc/self/ns/pid)"
timeout --signal=TERM --kill-after=15s 12m unshare --mount --net --ipc --pid --fork --kill-child=KILL --mount-proc /bin/bash "$stage/relay/namespace-root.sh" "$stage" "$checkout" "$uid" "$gid"
