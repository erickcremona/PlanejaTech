#!/bin/sh
# Native entry point: no Node/npm required to inspect. No network unless --install ID --approve.
set -eu
umask 077
fail(){ printf '%s\n' "$*" >&2; exit 2; }
script_dir=$(CDPATH= cd -P -- "${0%/*}" && pwd)
root=$(CDPATH= cd -P -- "$script_dir/../../.." && pwd)
version=24.24.0
source_url=https://nodejs.org/dist/v$version
# SHA-256 pins published by Node.js at https://nodejs.org/en/blog/release/v24.24.0
asset(){
  os=$(uname -s 2>/dev/null) || return 1
  cpu=$(uname -m 2>/dev/null) || return 1
  case "$os:$cpu" in
    Linux:x86_64) target=linux-x64; expected=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937;;
    Linux:aarch64|Linux:arm64) target=linux-arm64; expected=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8;;
    Darwin:x86_64) target=darwin-x64; expected=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272;;
    Darwin:arm64) target=darwin-arm64; expected=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14;;
    *) return 1;;
  esac
  archive=node-v$version-$target.tar.gz
  cache="${HOME:?HOME ausente}/.cache/ai-toolkit-runtime"
  cached="$cache/$archive"
}
valid_node(){
  v=$("$1" --version 2>/dev/null) || return 2
  case "$v" in v[0-9]*.[0-9]*.[0-9]*) ;; *) return 1;; esac
  v=${v#v}; major=${v%%.*}; v=${v#*.}; minor=${v%%.*}
  case "$major:$minor" in *[!0-9:]*) return 1;; esac
  [ "$major" -gt 24 ] || { [ "$major" -eq 24 ] && [ "$minor" -ge 14 ]; }
}
hash_file(){
  if command -v sha256sum >/dev/null 2>&1; then result=$(sha256sum "$1") || return 1
  elif command -v shasum >/dev/null 2>&1; then result=$(shasum -a 256 "$1") || return 1
  else return 1; fi
  [ "${result%% *}" = "$expected" ]
}
safe_cache(){
  case "$HOME" in /*) ;; *) return 1;; esac
  [ ! -L "$HOME/.cache" ] && [ ! -L "$cache" ] && [ ! -L "$cached" ] || return 1
  case "$cache/" in "$root/"*) return 1;; esac
}
cache_ready(){ asset && safe_cache && [ -f "$cached" ] && hash_file "$cached"; }
node_probe(){
  node_path=$(command -v node 2>/dev/null || :)
  status=missing
  if [ -n "$node_path" ]; then
    case "$node_path" in "$root/"*) status=unverified;;
      /*) if valid_node "$node_path"; then printf 'available'; return; else rc=$?; if [ "$rc" -eq 2 ]; then status=unverified; else status=incompatible; fi; fi;;
      *) status=unverified;;
    esac
  fi
  if cache_ready; then printf 'cached_verified_archive'; else printf '%s' "$status"; fi
}
probe(){ if command -v "$1" >/dev/null 2>&1; then if "$1" --version >/dev/null 2>&1; then printf 'available'; else printf 'unverified'; fi; else printf 'missing'; fi; }
check(){
  n=$(node_probe); c=$(probe curl); g=$(probe git); p=$(probe npm)
  required_git=no; [ ! -e "$root/.git" ] || required_git=yes
  printf 'node=%s\ncurl=%s\ngit=%s\ngit_required=%s\nnpm=%s (optional)\n' "$n" "$c" "$g" "$required_git" "$p"
  if [ "$n" = available ] && [ "$c" = available ] && { [ "$required_git" = no ] || [ "$g" = available ]; }; then printf 'status=ready_for_toolkit_probe\n'; return 0; fi
  if [ "$n" = cached_verified_archive ] && [ "$c" = available ] && { [ "$required_git" = no ] || [ "$g" = available ]; }; then printf 'status=ready_for_toolkit_probe\n'; return 0; fi
  if [ "$n" = unverified ] || [ "$c" = unverified ] || { [ "$required_git" = yes ] && [ "$g" = unverified ]; }; then printf 'status=verification_required\n'; return 2; fi
  printf 'status=installation_required\nFonte Node: %s\nInstalação exige aprovação de cada ferramenta; depois repita a checagem.\n' "$source_url"
  return 2
}
temp=''
cleanup(){ [ -z "$temp" ] || rm -rf -- "$temp"; }
trap cleanup EXIT
trap 'exit 2' HUP INT TERM
new_temp(){ temp=$(mktemp -d "${TMPDIR:-/tmp}/ai-toolkit-bootstrap.XXXXXXXX") || fail 'Sem pasta temporária gravável.'; }
install_node(){
  case "$(node_probe)" in available|cached_verified_archive) printf 'node=already_available\n'; return;; unverified) fail 'Node presente, mas a execução não foi verificada; resolva a permissão antes de reinstalar.';; esac
  asset || fail 'Plataforma sem pacote Node fixado; use instalação oficial autorizada.'
  safe_cache || fail 'Cache inseguro; preserve-o e escolha uma pasta de usuário segura.'
  new_temp
  file="$temp/$archive"
  if command -v curl >/dev/null 2>&1; then
    curl -q --globoff --proto '=https' --fail --silent --show-error --connect-timeout 20 --max-time 180 --max-filesize 104857600 --output "$file" "$source_url/$archive" || fail 'Download HTTPS do Node falhou.'
  elif command -v wget >/dev/null 2>&1; then
    (ulimit -f 204800; wget --no-config --https-only --max-redirect=0 --timeout=30 --tries=1 -O "$file" "$source_url/$archive") || fail 'Download HTTPS do Node falhou.'
  else fail 'Sem cliente HTTPS. Instale curl por gerenciador oficial autorizado primeiro.'; fi
  hash_file "$file" || fail 'Hash SHA-256 do Node divergente ou verificador indisponível; nada será executado.'
  mkdir -p "$cache"; safe_cache || fail 'Cache inseguro.'
  if [ -e "$cached" ]; then
    if ! hash_file "$cached"; then
      quarantine=$(mktemp -d "$cache/quarantine.XXXXXXXX") || fail 'Não foi possível preservar cache divergente.'
      mv -- "$cached" "$quarantine/$archive" || fail 'Não foi possível preservar cache divergente.'
      printf 'Cache divergente preservado em quarentena; novo download conferido.\n'
      (set -C; cat "$file" > "$cached") || fail 'Não foi possível gravar cache exclusivo.'
    fi
  else
    # noclobber: nunca substitui arquivo pré-existente.
    (set -C; cat "$file" > "$cached") || fail 'Não foi possível gravar cache exclusivo.'
  fi
  hash_file "$cached" || fail 'Cache incompleto; não execute.'
  printf 'node=cached_verified_archive\nAgora execute --run dependencies e --verify.\n'
}
install_package(){
  id=$1
  case "$(probe "$id")" in available) printf '%s=already_available\n' "$id"; return;; unverified) fail 'Ferramenta presente mas não verificável; não reinstale sem diagnosticar.';; esac
  # Only package names fixed by this script. Never elevate automatically.
  if command -v brew >/dev/null 2>&1; then brew install "$id" || fail 'Instalação falhou; confira permissões/gerenciador.'
  elif [ "$(id -u)" = 0 ] && command -v apt-get >/dev/null 2>&1; then apt-get install -y -- "$id" || fail 'Instalação falhou; confira a origem dos pacotes.'
  elif [ "$(id -u)" = 0 ] && command -v dnf >/dev/null 2>&1; then dnf install -y -- "$id" || fail 'Instalação falhou; confira a origem dos pacotes.'
  else fail 'Não há gerenciador compatível com permissão atual. Peça autorização administrativa específica ou use o instalador oficial; não eleve automaticamente.'; fi
  [ "$(probe "$id")" = available ] || fail 'Instalação não confirmada. Reabra o terminal e repita a checagem.'
}
run_node(){
  node_path=$(command -v node 2>/dev/null || :)
  if [ "$(node_probe)" != available ]; then
    cache_ready || fail 'Node indisponível; execute etapa zero e obtenha autorização.'
    new_temp
    # Extract only the known executable from the hash-verified official archive.
    tar -xOzf "$cached" "node-v$version-$target/bin/node" > "$temp/node" || fail 'Não foi possível extrair o executável Node.'
    chmod 700 "$temp/node"; node_path="$temp/node"
    valid_node "$node_path" || fail 'O runtime não inicia neste ambiente.'
    PATH="$temp:$PATH"; export PATH
  fi
  cd "$root"
  "$node_path" "$@"
}
case "${1:---check}" in
  --check) [ "$#" -le 1 ] || fail 'Uso: --check'; check;;
  --install) [ "$#" -eq 3 ] && [ "$3" = --approve ] || fail 'Instalação requer autorização explícita: --install node|curl|git --approve.'
    case "$2" in node) install_node;; curl|git) install_package "$2";; *) fail 'Ferramenta não pertence à etapa zero.';; esac;;
  --run) shift; [ "$#" -gt 0 ] || fail 'Informe comando da CLI.'; run_node "$script_dir/toolkit.mjs" "$@";;
  --verify) [ "$#" -eq 1 ] || fail 'Uso: --verify'; run_node "$script_dir/verify-model.mjs";;
  --repair) shift; run_node "$script_dir/repair-core.mjs" "$@";;
  *) fail 'Use --check, --install ID --approve, --run COMANDO, --verify ou --repair.';;
esac
