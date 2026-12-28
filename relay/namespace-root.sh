#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
[[ $(id -u) == 0 && $$ == 1 && "$#" == 4 ]]
stage="$1"; checkout="$2"; runner_uid="$3"; runner_gid="$4"; uid=59001; gid=59001
[[ "$stage" == /var/tmp/ec05-stage-* && "$checkout" == /home/runner/work/* && "$runner_uid" =~ ^[1-9][0-9]*$ && "$runner_gid" =~ ^[1-9][0-9]*$ && "$runner_uid" != "$uid" && "$runner_gid" != "$gid" ]]
[[ "$(readlink /proc/self/ns/net)" != "$EC05_HOST_NETNS" && "$(readlink /proc/self/ns/mnt)" != "$EC05_HOST_MNTNS" && "$(readlink /proc/self/ns/pid)" != "$EC05_HOST_PIDNS" ]]
[[ "$(awk -F: 'NR>2{gsub(/ /,"",$1);print $1}' /proc/self/net/dev)" == lo ]]
ip link set lo up
/usr/bin/python3 -I -B - <<'PYNS'
from pathlib import Path
assert all(not l.strip() or l.split()[0]=="lo" for l in Path("/proc/self/net/route").read_text().splitlines()[1:])
assert all(not l.strip() or l.split()[-1]=="lo" for l in Path("/proc/self/net/ipv6_route").read_text().splitlines())
PYNS
mount --make-rprivate /
# Private /tmp prevents access to host X11/Pulse socket paths. Separate
# evidence filesystem enforces aggregate 64MiB; process limits below.
mount -t tmpfs -o size=256m,nr_inodes=32768,mode=1777,nodev,nosuid tmpfs /tmp
mount -t tmpfs -o size=64m,nr_inodes=4096,mode=1777,nodev,nosuid tmpfs /dev/shm
# Xvfb and ICE expect root-owned sticky socket directories in the private tmpfs.
mkdir -m 1777 /tmp/.X11-unix /tmp/.ICE-unix
root=/tmp/ec05-lab
mkdir -m 755 "$root" "/tmp/ec05-payload" "$root/evidence"
mount -t tmpfs -o size=64m,nr_inodes=4096,mode=0700,nodev,nosuid,noexec tmpfs "$root/evidence"
chown "$uid:$gid" "$root" "$root/evidence"
cp -a "$stage/relay/wrapper" "/tmp/ec05-payload/"
for n in pulse_contract.py guard.py lab_identity.py export_evidence.py lab-user.sh; do install -m 0444 -o 0 -g 0 "$stage/relay/$n" "/tmp/ec05-payload/$n"; done
chmod -R a-w "/tmp/ec05-payload"; chmod 755 "/tmp/ec05-payload"
(cd "/tmp/ec05-payload/wrapper" && sha256sum -c WRAPPER-SHA256SUMS >/dev/null)
# Namespace-local passwd/group/NSS. The actual underlying host databases
# are not modified. No useradd/groupadd, no existing runner account/home.
 /usr/bin/python3 -B /tmp/ec05-payload/lab_identity.py create "$runner_uid" "$runner_gid" /tmp/ec05-identity
for f in passwd group nsswitch.conf; do
 [[ -f "/etc/$f" && ! -L "/etc/$f" ]]
 mount --bind "/tmp/ec05-identity/$f" "/etc/$f"
 mount -o remount,bind,ro,nosuid,nodev,noexec "/etc/$f"
done
[[ "$(getent passwd "$uid")" == 'ec05-lab:x:59001:59001:Dedicated fictional reader QA:/tmp/ec05-lab/home:/usr/sbin/nologin' ]]
[[ "$(getent group "$gid")" == 'ec05-lab:x:59001:' ]]
# Preserve root-only audit destination via a dedicated bind; then mask
# original runner home/checkout, host /var/tmp and runtime user sockets.
# cwd is moved to immutable root payload before masking.
mkdir -m 700 /tmp/ec05-audit-export
[[ "$(stat -c '%u:%a' "$stage/audit")" == 0:700 ]]
mount --bind "$stage/audit" /tmp/ec05-audit-export
cd /tmp/ec05-payload
[[ -d "$checkout" && ! -L "$checkout" && -d /home && ! -L /home && -d /var/tmp && ! -L /var/tmp ]]
mount -t tmpfs -o size=4k,nr_inodes=16,mode=000,nodev,nosuid,noexec tmpfs /home
mount -t tmpfs -o size=4k,nr_inodes=16,mode=000,nodev,nosuid,noexec tmpfs /var/tmp
if [[ -e /run/user ]]; then
 [[ -d /run/user && ! -L /run/user ]]
 mount -t tmpfs -o size=4k,nr_inodes=16,mode=000,nodev,nosuid,noexec tmpfs /run/user
fi
[[ ! -e "$checkout" && ! -e "$stage" && ! -e "$root/home" ]]
# The bind is root-only and not visible to the dedicated account. Existing
# home/stage are masked, no file ownership or general IPC secrecy claim for
# world-readable OS paths. All app data created within private tmpfs.
set +e
timeout --signal=TERM --kill-after=15s 10m setpriv --reuid "$uid" --regid "$gid" --clear-groups --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C HOME="$root/home" RUNNER_TEMP="$root" DISPLAY=:95 GITHUB_RUN_ID="$GITHUB_RUN_ID" GITHUB_RUN_ATTEMPT=1 GITHUB_SHA="$GITHUB_SHA" ImageVersion=20261129.29.1 /usr/bin/prlimit --fsize=67108864 -- /bin/bash "/tmp/ec05-payload/lab-user.sh" < /dev/null
rc=$?
set -e
# No more real execution, even if one test failed. Export allowlisted
# evidence only. Remaining namespace PIDs are terminated by namespace exit.
 if ((rc==0)); then
   [[ ! -e "$root/work/fixtures/source.wav" && ! -e "$root/work/fixtures/restart.wav" ]]
 fi
 /usr/bin/python3 -B "/tmp/ec05-payload/export_evidence.py" "$root/evidence" "/tmp/ec05-audit-export/lab" "$rc"
 printf '{"network_namespace_distinct":true,"loopback_only_observed":true,"mount_namespace_distinct":true,"pid_namespace_distinct":true,"checkout_masked":true,"runner_home_masked":true,"host_var_tmp_masked":true,"dedicated_lab_uid":59001,"dedicated_lab_gid":59001,"absolute_filesystem_inaccessibility_claim":false,"source_paths_absent_on_success":%s,"absolute_ipc_isolation_claim":false,"authority":"none"}\n' "$(if ((rc==0));then echo true;else echo false;fi)" > "/tmp/ec05-audit-export/lab/namespace-observation.json"
exit "$rc"
