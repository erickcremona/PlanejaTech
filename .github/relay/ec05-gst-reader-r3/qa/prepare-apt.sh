#!/usr/bin/env bash
set -Eeuo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
/usr/bin/python3 "$root/qa/guard.py"
aptroot="$(mktemp -d "$RUNNER_TEMP/ec05-apt-XXXXXXXX")"; chmod 755 "$aptroot"; mkdir -m 755 "$aptroot/lists" "$aptroot/archives"
cat >"$aptroot/official.list" <<'SOURCES'
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble main universe
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble-updates main universe
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://security.ubuntu.com/ubuntu noble-security main universe
SOURCES
opts=(-o "Dir::Etc::sourcelist=$aptroot/official.list" -o 'Dir::Etc::sourceparts=-' -o "Dir::State::lists=$aptroot/lists" -o "Dir::Cache::archives=$aptroot/archives" -o 'Acquire::Retries=0' -o 'Acquire::https::Timeout=20' -o 'Acquire::AllowInsecureRepositories=false' -o 'Acquire::AllowDowngradeToInsecureRepositories=false' -o 'APT::Get::AllowUnauthenticated=false')
sudo timeout --kill-after=10 120 apt-get "${opts[@]}" update -qq
sudo env DEBIAN_FRONTEND=noninteractive timeout --kill-after=10 180 apt-get "${opts[@]}" install -qq -y --no-install-recommends libreoffice-impress xvfb xauth x11-utils openbox wmctrl pulseaudio pulseaudio-utils ffmpeg gstreamer1.0-tools gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav gstreamer1.0-pulseaudio gstreamer1.0-x python3-gi gir1.2-gstreamer-1.0 gir1.2-gst-plugins-base-1.0 python3-xlib
/usr/bin/python3 "$root/qa/guard.py"
