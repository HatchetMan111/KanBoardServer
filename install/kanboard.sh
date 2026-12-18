#!/usr/bin/env bash
# =============================================================================
#  Kanboard – One-Click-Installer (Proxmox VE)
#  https://github.com/HatchetMan111/KanBoardServer
#
#  Erstellt einen unprivilegierten LXC-Container (Debian 13/12) und installiert
#  darin Kanboard (https://github.com/kanboard/kanboard, MIT-Lizenz): ein
#  schlankes, selbstgehostetes Kanban-Board mit PHP, nginx und SQLite.
#  Kein Docker, kein Composer-Build: Kanboard wird als offizielles Release-
#  Tarball von GitHub geladen (enthält vendor/) und nach /var/www/kanboard
#  entpackt. Persistente Daten (SQLite-DB, Anhänge, config.php) liegen unter
#  /var/lib/kanboard/data und überleben Updates.
#  Zusätzlich wird das ModernUI-Plugin aus diesem Repo installiert: eine
#  moderne React-Oberfläche unter /modern (Startseite / leitet dorthin um,
#  die klassische Oberfläche bleibt unter /dashboard erreichbar).
#
#  Installation (auf dem Proxmox-Host als root):
#    bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/KanBoardServer/main/install/kanboard.sh)"
#
#  Mit Optionen (direkt hinter dem schließenden Anführungszeichen):
#    ... " --id 215 --port 8080 --memory 1024
#
#  Update / Deinstall / Status / Debug:
#    ... " --update        |  ... " --uninstall  |  ... " --status  |  ... " --debug
# =============================================================================

# shellcheck disable=SC1111  # deutsche Anführungszeichen („…“) sind Absicht
set -Eeuo pipefail

# ── Defaults ────────────────────────────────────────────────────────────────
INSTALLER_VERSION="1.1.0"   # wird in --status/-Logs ausgegeben – hilft bei Fehlersuche
APP_NAME="Kanboard"
UPSTREAM_OWNER="kanboard"
UPSTREAM_REPO="kanboard"
REPO_URL="https://github.com/${UPSTREAM_OWNER}/${UPSTREAM_REPO}"
VERSION_FALLBACK="v1.2.59"   # Fallback, wenn die GitHub-Release-Abfrage scheitert

ONE_LINER='bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/KanBoardServer/main/install/kanboard.sh)"'
# ModernUI-Plugin (moderne Oberfläche, /modern) – wird aus diesem Repo geladen
MODERN_PLUGIN_URL="${MODERN_PLUGIN_URL:-https://github.com/HatchetMan111/KanBoardServer/archive/refs/heads/main.tar.gz}"

# Container
CT_ID="${CTID:-}"             # leer = automatisch (nächste freie ID)
CT_HOSTNAME="${CT_HOSTNAME:-kanboard}"
CT_STORAGE="${STORAGE:-}"     # leer = automatisch (Thin-Pool bevorzugt)
CT_ROOTFS="${DISK:-4}"        # GB – Debian + nginx/PHP + Kanboard (~30 MB Code) + Daten
CT_CORES="${CPU:-1}"          # vCPU – PHP/nginx brauchen wenig; 1 reicht für kleine Teams
CT_MEMORY="${RAM:-1024}"      # MB  – PHP-FPM + nginx + SQLite; 1024 MB ist großzügig
CT_SWAP="${SWAP:-512}"        # MB
CT_BRIDGE="${BRIDGE:-vmbr0}"
CT_IP="${STATIC_IP:-}"        # z. B. 192.168.1.50/24, leer = DHCP
CT_GATEWAY="${GATEWAY:-}"     # z. B. 192.168.1.1 (nur bei statischer IP)
CT_PASSWORD="${CT_PASSWORD:-}" # Root-Passwort des Containers (leer = generieren)
UNPRIV="${UNPRIV:-1}"         # 1 = unprivileged (empfohlen)

# App
APP_PORT="${PORT:-8080}"      # HTTP-Port im Container (nginx)
PORT_SET=false
APP_VERSION="${VERSION:-}"    # optionaler Pin, z. B. v1.2.59
ADMIN_PASSWORD="${ADMIN_PASSWORD:-}" # Kanboard-Admin (User: admin); leer = generieren
ADMIN_PASSWORD_EXPLICIT=false

# Aktionen
UPDATE=false
UNINSTALL=false
STATUS_CHECK=false
NON_INTERACTIVE=0
ASSUME_YES=false
ACTION="install"

# Laufzeit-Zustand
TMP_DIR=""
CT_IP_ADDR=""
TEMPLATE_VOLID=""
RESOLVED_VERSION=""
EFFECTIVE_PORT=""
FPM_SERVICE=""
ADMIN_PASSWORD_SHOW=""
SUMMARY_MODE=""
ERROR_REPORTED=0
CURRENT_STAGE="Initialisierung"

# ── Farben & Logging ────────────────────────────────────────────────────────
if [[ -t 1 ]]; then
  GN=$'\033[1;32m'; YW=$'\033[1;33m'; RD=$'\033[1;31m'
  BL=$'\033[1;34m'; CY=$'\033[1;36m'; CL=$'\033[0m'
else
  GN=""; YW=""; RD=""; BL=""; CY=""; CL=""
fi
info()  { printf '%s[INFO]%s %s\n' "$BL" "$CL" "$*"; }
ok()    { printf '%s[ OK ]%s %s\n' "$GN" "$CL" "$*"; }
warn()  { printf '%s[WARN]%s %s\n' "$YW" "$CL" "$*" >&2; }
err()   { printf '%s[FAIL]%s %s\n' "$RD" "$CL" "$*" >&2; }
die() {
  local line="${BASH_LINENO[0]:-$LINENO}"
  err "$*"
  if [[ "${ERROR_REPORTED:-0}" != "1" ]]; then
    on_error 1 "$line" "die: $*"
  fi
  exit 1
}
header(){ printf '\n%s━━━ %s ━━━%s\n' "$CY" "$*" "$CL"; }

# ── Aufräumen & vollständige Fehlerkette ────────────────────────────────────
cleanup() {
  if [[ -n "${TMP_DIR:-}" && -d "${TMP_DIR:-}" ]]; then
    rm -rf "$TMP_DIR"
  fi
}

on_error() {
  local exit_code=$1 line=$2 cmd=$3
  ERROR_REPORTED=1
  {
    printf '\n==================== FEHLER ====================\n'
    printf 'Exit-Code : %s\n' "$exit_code"
    printf 'Zeile     : %s\n' "$line"
    printf 'Befehl    : %s\n' "$cmd"
    printf 'Phase     : %s\n' "$CURRENT_STAGE"
    printf 'CTID      : %s\n' "${CT_ID:-<noch nicht gesetzt>}"
    printf '================================================\n'
    printf 'Für den vollen Trace erneut mit --debug starten.\n'
  } >&2
}
trap 'on_error "$?" "$LINENO" "$BASH_COMMAND"' ERR
trap cleanup EXIT

usage() {
  cat <<EOF
${APP_NAME}-Installer für Proxmox VE (v${INSTALLER_VERSION})

  bash $0 [Optionen]
  One-Liner: ${ONE_LINER}

Aktionen:
  (ohne)             Container anlegen und Kanboard installieren
  --update           Vorhandene Installation auf das aktuelle Release aktualisieren
                     (Daten, config.php und Plugins bleiben erhalten)
  --status           Status der Installation anzeigen
  --uninstall        Container samt Kanboard-Daten löschen (pct destroy --purge)

Container-Optionen:
  --id ID            CT-ID (Default: nächste freie ID)
  --hostname NAME    Hostname (Default: ${CT_HOSTNAME})
  --storage NAME     Storage für rootfs (Default: automatisch, Thin-Pool bevorzugt)
  --disk GB          Disk-Größe in GB (Default: ${CT_ROOTFS})
  --cores N          vCPUs (Default: ${CT_CORES})
  --memory MB        RAM in MB (Default: ${CT_MEMORY})
  --swap MB          Swap in MB (Default: ${CT_SWAP})
  --bridge NAME      Netzwerk-Bridge (Default: ${CT_BRIDGE})
  --ip CIDR          Statische IPv4 im CIDR-Format, z. B. 192.168.1.50/24 (Default: DHCP)
  --gateway IP       Gateway (erforderlich mit --ip)
  --password PW      Root-Passwort des Containers (Default: generieren)
  --unprivileged 0|1 Default: 1

App-Optionen:
  --port N           HTTP-Port für die Web-UI (Default: ${APP_PORT})
  --admin-password PW  Passwort für den Kanboard-Benutzer 'admin'
                     (Default: generieren und einmal anzeigen; bei --update nur zum Zurücksetzen)
  --version VERSION  Kanboard-Version pinnen, z. B. v1.2.59 (Default: aktuelles GitHub-Release)

Steuerung:
  --non-interactive  Keine Rückfragen; Defaults/Umgebungsvariablen nutzen
  --yes              Bestätigt --uninstall auch in --non-interactive
  --debug            Bash-Trace (set -x) für vollständige Fehlersuche
  -h, --help         Diese Hilfe

Umgebungsvariablen: CTID CT_HOSTNAME CPU RAM DISK SWAP BRIDGE STATIC_IP GATEWAY
                    STORAGE CT_PASSWORD ADMIN_PASSWORD PORT VERSION UNPRIV

Beispiel nicht-interaktiv:
  CTID=215 CPU=1 RAM=1024 DISK=4 bash $0 --non-interactive --port 8080
EOF
}

# ── Argumente ───────────────────────────────────────────────────────────────
need_val() { # <option> <$#>
  (($2 >= 2)) || { err "Option $1 braucht einen Wert"; exit 1; }
}

parse_args() {
  # ECHTES bash -c-Muster: Optionen hinter dem schließenden Anführungszeichen
  # landen als $0 beim Script (bash -c "$(wget ...)" --id 215 ...) – einsortieren.
  if [[ "${0:-}" == --* || "${0:-}" == -* ]]; then
    set -- "$0" "$@"
  fi

  # --opt=value in --opt value umwandeln
  local -a expanded=()
  local a
  for a in "$@"; do
    case "$a" in
      --*=*) expanded+=("${a%%=*}" "${a#*=}") ;;
      *)     expanded+=("$a") ;;
    esac
  done
  set -- "${expanded[@]}"

  while (($#)); do
    case "$1" in
      --id|--ctid)       need_val "$1" $#; CT_ID="$2"; shift 2 ;;
      --hostname)        need_val "$1" $#; CT_HOSTNAME="$2"; shift 2 ;;
      --storage)         need_val "$1" $#; CT_STORAGE="$2"; shift 2 ;;
      --disk|--rootfs)   need_val "$1" $#; CT_ROOTFS="$2"; shift 2 ;;
      --cores)           need_val "$1" $#; CT_CORES="$2"; shift 2 ;;
      --memory)          need_val "$1" $#; CT_MEMORY="$2"; shift 2 ;;
      --swap)            need_val "$1" $#; CT_SWAP="$2"; shift 2 ;;
      --bridge)          need_val "$1" $#; CT_BRIDGE="$2"; shift 2 ;;
      --ip)              need_val "$1" $#; CT_IP="$2"; shift 2 ;;
      --gateway)         need_val "$1" $#; CT_GATEWAY="$2"; shift 2 ;;
      --password)        need_val "$1" $#; CT_PASSWORD="$2"; shift 2 ;;
      --unprivileged)    need_val "$1" $#; UNPRIV="$2"; shift 2 ;;
      --port)            need_val "$1" $#; APP_PORT="$2"; PORT_SET=true; shift 2 ;;
      --admin-password)  need_val "$1" $#; ADMIN_PASSWORD="$2"; ADMIN_PASSWORD_EXPLICIT=true; shift 2 ;;
      --version)         need_val "$1" $#; APP_VERSION="$2"; shift 2 ;;
      --update)          UPDATE=true; shift ;;
      --status)          STATUS_CHECK=true; shift ;;
      --uninstall)       UNINSTALL=true; shift ;;
      --yes|-y)          ASSUME_YES=true; shift ;;
      --debug|-x)        set -x; shift ;;
      --non-interactive) NON_INTERACTIVE=1; shift ;;
      -h|--help)         usage; exit 0 ;;
      *)                 err "Unbekannte Option: $1"; usage >&2; exit 1 ;;
    esac
  done

  [[ -n "$ADMIN_PASSWORD" ]] && ADMIN_PASSWORD_EXPLICIT=true

  local actions=0
  [[ "$UPDATE" == true ]] && actions=$((actions + 1))
  [[ "$UNINSTALL" == true ]] && actions=$((actions + 1))
  [[ "$STATUS_CHECK" == true ]] && actions=$((actions + 1))
  ((actions <= 1)) || { err "Bitte nur eine Aktion angeben (--update, --uninstall ODER --status)."; exit 1; }
  if [[ "$UPDATE" == true ]]; then ACTION="update"
  elif [[ "$UNINSTALL" == true ]]; then ACTION="uninstall"
  elif [[ "$STATUS_CHECK" == true ]]; then ACTION="status"
  else ACTION="install"; fi
}

# ── Root & Hilfsfunktionen ──────────────────────────────────────────────────
require_root() {
  [[ ${EUID:-$(id -u)} -eq 0 ]] || {
    err "Bitte als root ausführen (Proxmox-Shell oder sudo -i)."
    exit 1
  }
  command -v pct >/dev/null 2>&1 || {
    err "pct nicht gefunden – läuft das auf einem Proxmox-VE-Host?"
    exit 1
  }
}

ask() { # <prompt> <default> <zielvariable>
  local prompt=$1 default=$2 __var=$3 answer=""
  if ((NON_INTERACTIVE)); then
    printf -v "$__var" '%s' "$default"
    return
  fi
  if [[ -n "$default" ]]; then
    read -erp "${prompt} [${default}]: " answer
  else
    read -erp "${prompt}: " answer
  fi
  printf -v "$__var" '%s' "${answer:-$default}"
}

ask_yes_no() { # <prompt> <default: y|n>
  local prompt=$1 default=${2:-n} answer=""
  if ((NON_INTERACTIVE)); then
    [[ "$default" == "y" ]]
    return
  fi
  if [[ "$default" == "y" ]]; then
    read -r -p "${prompt} [J/n]: " answer
    answer=${answer:-y}
  else
    read -r -p "${prompt} [j/N]: " answer
    answer=${answer:-n}
  fi
  [[ "$answer" =~ ^[jJyY]$ ]]
}

is_uint() { [[ "$1" =~ ^[0-9]+$ ]]; }

validate_ipv4() {
  local ip=$1 o
  [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  for o in "${BASH_REMATCH[@]:1}"; do
    ((10#$o <= 255)) || return 1
  done
  return 0
}

validate_cidr() {
  local cidr=$1
  [[ "$cidr" == */* ]] || return 1
  local ip=${cidr%/*} prefix=${cidr#*/}
  validate_ipv4 "$ip" || return 1
  [[ "$prefix" =~ ^[0-9]{1,2}$ ]] || return 1
  ((10#$prefix <= 32)) || return 1
  return 0
}

validate_flag_values() {
  [[ "$CT_HOSTNAME" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] \
    || die "--hostname '${CT_HOSTNAME}': nur Kleinbuchstaben, Ziffern und Bindestriche erlaubt."

  is_uint "$CT_CORES" && ((CT_CORES >= 1 && CT_CORES <= 64)) \
    || die "--cores muss eine Zahl zwischen 1 und 64 sein (ist '${CT_CORES}')."
  is_uint "$CT_MEMORY" && ((CT_MEMORY >= 256 && CT_MEMORY <= 65536)) \
    || die "--memory muss zwischen 256 und 65536 MB liegen (ist '${CT_MEMORY}')."
  is_uint "$CT_SWAP" && ((CT_SWAP <= 65536)) \
    || die "--swap muss zwischen 0 und 65536 MB liegen (ist '${CT_SWAP}')."
  is_uint "$CT_ROOTFS" && ((CT_ROOTFS >= 1 && CT_ROOTFS <= 1024)) \
    || die "--disk muss zwischen 1 und 1024 GB liegen (ist '${CT_ROOTFS}')."
  is_uint "$APP_PORT" && ((APP_PORT >= 1 && APP_PORT <= 65535)) \
    || die "--port muss zwischen 1 und 65535 liegen (ist '${APP_PORT}')."
  [[ "$UNPRIV" == "1" || "$UNPRIV" == "0" ]] || die "--unprivileged muss 0 oder 1 sein (ist '${UNPRIV}')."

  if [[ -n "$CT_IP" ]]; then
    validate_cidr "$CT_IP" || die "--ip '${CT_IP}' ist keine gültige IPv4-CIDR (z. B. 192.168.1.50/24)."
    [[ -n "$CT_GATEWAY" ]] || die "--ip erfordert auch --gateway (z. B. 192.168.1.1)."
    validate_ipv4 "$CT_GATEWAY" || die "--gateway '${CT_GATEWAY}' ist keine gültige IPv4-Adresse."
  elif [[ -n "$CT_GATEWAY" ]]; then
    die "--gateway wurde ohne --ip angegeben."
  fi

  if [[ -n "$CT_PASSWORD" && "$CT_PASSWORD" == *$'\n'* ]]; then
    die "--password darf keinen Zeilenumbruch enthalten."
  fi
  if [[ "$ADMIN_PASSWORD_EXPLICIT" == true ]]; then
    ((${#ADMIN_PASSWORD} >= 8)) || die "--admin-password muss mindestens 8 Zeichen lang sein."
    [[ "$ADMIN_PASSWORD" == *$'\n'* ]] && die "--admin-password darf keinen Zeilenumbruch enthalten."
  fi

  if [[ -n "$APP_VERSION" ]]; then
    if [[ ! "$APP_VERSION" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+([-.+][A-Za-z0-9.-]+)?$ ]]; then
      die "--version '${APP_VERSION}' ungültig (Beispiel: v1.2.59)."
    fi
    [[ "$APP_VERSION" == v* ]] || APP_VERSION="v${APP_VERSION}"
  fi

  if [[ -n "$CT_STORAGE" && ! "$CT_STORAGE" =~ ^[A-Za-z0-9._-]+$ ]]; then
    die "--storage '${CT_STORAGE}' enthält ungültige Zeichen."
  fi
  if [[ ! "$CT_BRIDGE" =~ ^[A-Za-z0-9._-]+$ ]]; then
    die "--bridge '${CT_BRIDGE}' enthält ungültige Zeichen."
  fi
  return 0
}

# ── IDs & Container-Auflösung ───────────────────────────────────────────────
next_free_id() {
  local id
  id=$(pvesh get /cluster/nextid --output-format json 2>/dev/null | tr -d '"' || true)
  [[ "$id" =~ ^[0-9]+$ ]] || id=100
  while pct status "$id" &>/dev/null || qm status "$id" &>/dev/null; do
    id=$((id + 1))
  done
  printf '%s\n' "$id"
}

validate_ctid() {
  local id=$1
  [[ "$id" =~ ^[0-9]+$ ]] || { err "CTID muss numerisch sein."; return 1; }
  ((id >= 100 && id <= 999999999)) || { err "CTID muss zwischen 100 und 999999999 liegen."; return 1; }
  if pct status "$id" &>/dev/null || qm status "$id" &>/dev/null; then
    err "ID ${id} ist bereits belegt (CT oder VM)."
    return 1
  fi
  return 0
}

find_ct_by_hostname() {
  pct list 2>/dev/null | awk -v h="$1" 'NR>1 && $NF == h {print $1}'
}

resolve_existing_ct() {
  if [[ -z "$CT_ID" ]]; then
    local found
    found=$(find_ct_by_hostname "$CT_HOSTNAME")
    if [[ -z "$found" ]]; then
      die "Kein Container mit Hostname '${CT_HOSTNAME}' gefunden – bitte --id angeben."
    fi
    if [[ "$found" == *$'\n'* ]]; then
      die "Mehrere Container mit Hostname '${CT_HOSTNAME}' gefunden – bitte --id angeben."
    fi
    CT_ID="$found"
  fi
  pct status "$CT_ID" &>/dev/null || die "Container ${CT_ID} existiert nicht."
}

host_arch() {
  local m
  m=$(uname -m 2>/dev/null || echo x86_64)
  case "$m" in
    x86_64|amd64)   printf 'amd64\n' ;;
    aarch64|arm64)  printf 'arm64\n' ;;
    *) die "Nicht unterstützte Architektur: ${m} (Debian-Templates gibt es für amd64/arm64)." ;;
  esac
}

# ── Storage & Template ──────────────────────────────────────────────────────
select_storage() {
  CURRENT_STAGE="Storage-Auswahl"
  local need_gb=$((CT_ROOTFS + 1))
  local need_kb=$((need_gb * 1024 * 1024))   # Disk + 1 GB Puffer

  if [[ -n "$CT_STORAGE" ]]; then
    local line avail
    line=$(pvesm status --content rootdir 2>/dev/null \
      | awk -v s="$CT_STORAGE" 'NR>1 && $1 == s {print $1, $2, $3, $6}')
    [[ -n "$line" ]] || die "Storage '${CT_STORAGE}' existiert nicht oder unterstützt kein rootdir."
    avail=$(printf '%s\n' "$line" | awk '{print $4}')
    if [[ "$avail" =~ ^[0-9]+$ ]] && ((avail < need_kb)); then
      warn "Storage '${CT_STORAGE}' hat nur $((avail / 1024 / 1024)) GB frei (empfohlen: ${need_gb} GB für ${CT_ROOTFS} GB Disk + Puffer)."
    fi
    return 0
  fi

  local -a thin=() thin_small=() other=() other_small=()
  local name type status avail
  while read -r name type status _ _ avail; do
    [[ -n "$name" && "$status" == "active" ]] || continue
    [[ "$avail" =~ ^[0-9]+$ ]] || avail=0
    case "$type" in
      lvmthin|zfspool|btrfs)
        if ((avail >= need_kb)); then thin+=("$name"); else thin_small+=("${name}:${avail}"); fi ;;
      dir|lvm)
        if ((avail >= need_kb)); then other+=("$name"); else other_small+=("${name}:${avail}"); fi ;;
    esac
  done < <(pvesm status --content rootdir 2>/dev/null | awk 'NR>1 {print $1, $2, $3, $4, $5, $6}')

  if ((${#thin[@]})); then
    CT_STORAGE="${thin[0]}"
    info "Storage automatisch gewählt: ${CT_STORAGE} (Thin-Pool)"
  elif ((${#other[@]})); then
    CT_STORAGE="${other[0]}"
    if ((${#thin_small[@]})); then
      local ts="${thin_small[0]%%:*}" tavail="${thin_small[0]##*:}"
      warn "Thin-Pool '${ts}' hat zu wenig freien Platz ($((tavail / 1024 / 1024)) GB < ${need_gb} GB) – nutze '${CT_STORAGE}'."
    else
      warn "Kein Thin-Pool verfügbar – nutze '${CT_STORAGE}'. Prüfe den freien Platz!"
    fi
  elif ((${#thin_small[@]})) || ((${#other_small[@]})); then
    local first="${thin_small[0]:-${other_small[0]}}"
    die "Kein Storage mit genug freiem Platz für ${CT_ROOTFS} GB Disk + 1 GB Puffer (Kandidat ${first%%:*} hat $(( ${first##*:} / 1024 / 1024 )) GB frei)."
  else
    die "Kein Storage mit rootdir-Unterstützung gefunden."
  fi
}

select_template() {
  CURRENT_STAGE="Template"
  info "Aktualisiere Template-Liste (pveam update)"
  pveam update >/dev/null 2>&1 || warn "pveam update fehlgeschlagen – nutze vorhandene Liste."

  local arch tpl="" ver
  arch=$(host_arch)
  for ver in 13 12; do
    tpl=$(pveam available --section system 2>/dev/null \
      | awk -v re="^debian-${ver}-standard_.*_${arch}[.]tar[.]" '$2 ~ re {print $2}' \
      | sort -V | tail -n1)
    [[ -n "$tpl" ]] && break
  done
  [[ -n "$tpl" ]] || die "Kein Debian-Template (13/12) für Architektur ${arch} verfügbar (pveam available)."

  info "Lade Template ${tpl}"
  pveam download local "$tpl" >/dev/null 2>&1 || true

  TEMPLATE_VOLID=$(pveam list local 2>/dev/null | awk '{print $1}' | grep -F "$tpl" | head -n1 || true)
  [[ -n "$TEMPLATE_VOLID" ]] || die "Template ${tpl} wurde nicht in 'local' gefunden (pveam download fehlgeschlagen?)."
  ok "Template: ${TEMPLATE_VOLID}"
}

resolve_version() {
  CURRENT_STAGE="Versions-Ermittlung"
  if [[ -n "$APP_VERSION" ]]; then
    RESOLVED_VERSION="$APP_VERSION"
    info "Version (gepinnt): ${RESOLVED_VERSION}"
    return 0
  fi

  local api="https://api.github.com/repos/${UPSTREAM_OWNER}/${UPSTREAM_REPO}/releases/latest"
  local json="" tag="" location=""
  if command -v curl >/dev/null 2>&1; then
    json=$(curl -fsSL --max-time 20 "$api" 2>/dev/null || true)
  elif command -v wget >/dev/null 2>&1; then
    json=$(wget -qO- --timeout=20 "$api" 2>/dev/null || true)
  fi
  tag=$(printf '%s' "$json" \
    | grep -oE '"tag_name"[[:space:]]*:[[:space:]]*"[^"]+"' \
    | head -n1 \
    | sed -E 's/.*"([^"]+)"$/\1/' || true)

  # Fallback ohne API-Rate-Limit: Redirect von /releases/latest -> /releases/tag/<tag>
  if [[ ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+ ]]; then
    if command -v curl >/dev/null 2>&1; then
      location=$(curl -sSI --max-time 20 "https://github.com/${UPSTREAM_OWNER}/${UPSTREAM_REPO}/releases/latest" 2>/dev/null \
        | awk -F': ' 'tolower($1) == "location" {print $2}' | tr -d '\r' | tail -n1 || true)
    elif command -v wget >/dev/null 2>&1; then
      location=$(wget --max-redirect=0 --server-response -qO /dev/null --timeout=20 \
        "https://github.com/${UPSTREAM_OWNER}/${UPSTREAM_REPO}/releases/latest" 2>&1 \
        | awk -F': ' 'tolower($1) ~ /location/ {print $2}' | tr -d '\r' | tail -n1 || true)
    fi
    if [[ "$location" =~ /releases/tag/([^/[:space:]]+) ]]; then
      tag="${BASH_REMATCH[1]}"
    else
      tag=""
    fi
  fi

  if [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+ ]]; then
    RESOLVED_VERSION="$tag"
    info "Aktuelle Upstream-Version: ${RESOLVED_VERSION}"
  else
    RESOLVED_VERSION="$VERSION_FALLBACK"
    warn "GitHub-Release-Abfrage fehlgeschlagen – nutze Fallback ${VERSION_FALLBACK}"
  fi
}

gen_password() {
  local pw=""
  pw=$(openssl rand -base64 12 2>/dev/null | tr -d '/+=' | cut -c1-16 || true)
  ((${#pw} >= 12)) || pw=$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
  printf '%s' "$pw"
}

# ── Container erstellen & starten ───────────────────────────────────────────
create_container() {
  CURRENT_STAGE="Container-Erstellung"
  local net="name=eth0,bridge=${CT_BRIDGE}"
  if [[ -n "$CT_IP" ]]; then
    net+=",ip=${CT_IP},gw=${CT_GATEWAY}"
  else
    net+=",ip=dhcp"
  fi

  local -a args=(
    "$CT_ID" "$TEMPLATE_VOLID"
    --hostname "$CT_HOSTNAME"
    --cores "$CT_CORES"
    --memory "$CT_MEMORY"
    --swap "$CT_SWAP"
    --rootfs "${CT_STORAGE}:${CT_ROOTFS}"
    --net0 "$net"
    --unprivileged "$UNPRIV"
    --features "nesting=1,keyctl=1"
    --onboot 1
    --start 1
    --description "${APP_NAME} – ${REPO_URL}"
  )

  if [[ -n "$CT_IP" ]]; then
    local dns
    dns=$(awk '/^nameserver/ {print $2}' /etc/resolv.conf 2>/dev/null \
      | grep -vE '^(127\.|::1$)' | head -n1 || true)
    args+=(--nameserver "${dns:-1.1.1.1}")
  fi
  [[ -n "$CT_PASSWORD" ]] && args+=(--password "$CT_PASSWORD")

  info "Erstelle Container ${CT_ID}: ${CT_CORES} vCPU, ${CT_MEMORY} MB RAM, ${CT_ROOTFS} GB Disk (${CT_STORAGE})"
  pct create "${args[@]}"
  ok "Container ${CT_ID} erstellt und gestartet"
}

wait_for_container() {
  CURRENT_STAGE="Container-Start"
  local i
  for ((i = 1; i <= 60; i++)); do
    pct status "$CT_ID" 2>/dev/null | grep -q running && break
    sleep 1
  done
  pct status "$CT_ID" 2>/dev/null | grep -q running || die "Container ${CT_ID} läuft nach 60 s nicht."

  CT_IP_ADDR=""
  for ((i = 1; i <= 90; i++)); do
    CT_IP_ADDR=$(pct exec "$CT_ID" -- ip -4 -o addr show dev eth0 2>/dev/null \
      | awk '{print $4}' | cut -d/ -f1 | head -n1 || true)
    [[ -n "$CT_IP_ADDR" ]] && break
    sleep 1
  done
  if [[ -z "$CT_IP_ADDR" ]]; then
    pct exec "$CT_ID" -- ip addr 2>&1 || true
    die "Container ${CT_ID} hat keine IPv4-Adresse erhalten (DHCP/Netz prüfen)."
  fi
  ok "Container-IP: ${CT_IP_ADDR}"

  local dns_ok=0
  for ((i = 1; i <= 30; i++)); do
    if pct exec "$CT_ID" -- getent hosts github.com >/dev/null 2>&1; then
      dns_ok=1
      break
    fi
    sleep 1
  done
  if ((dns_ok == 0)); then
    pct exec "$CT_ID" -- cat /etc/resolv.conf >&2 || true
    die "Kein DNS im Container (getent hosts github.com schlug fehl) – /etc/resolv.conf prüfen."
  fi
  ok "DNS im Container funktioniert"
}

# ── In-Container-Setup-Script (idempotent) ──────────────────────────────────
# ACHTUNG: QUOTIERTER Heredoc ('INNEREOF') – nichts wird vom Host expandiert.
# Alle Werte kommen als Umgebungsvariablen via `pct exec -- env …` in den CT.
write_inner_script() {
  cat > "${TMP_DIR}/setup-inner.sh" <<'INNEREOF'
#!/usr/bin/env bash
# =============================================================================
# Kanboard In-Container-Setup (idempotent – sicher für Update & Re-Run)
# Variablen via env: KB_MODE=install|update, KB_VERSION, KB_PORT, KB_HOSTNAME,
#                    KB_CT_IP, KB_ADMIN_PASSWORD (leer = nicht ändern),
#                    KB_MODERN_URL (Repo-Tarball für das ModernUI-Plugin)
# =============================================================================
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive
export LC_ALL=C

trap 'echo "✘ Setup-Fehler: exit $? in Zeile $LINENO: $BASH_COMMAND" >&2' ERR

err()  { echo "✘ $1" >&2; }
ok()   { echo "✔ $1"; }
warn() { echo "⚠ $1" >&2; }
die()  { echo "✘ Setup-Fehler: $1" >&2; exit 1; }

: "${KB_MODE:?KB_MODE fehlt (env)}"
: "${KB_VERSION:?KB_VERSION fehlt (env)}"
: "${KB_PORT:?KB_PORT fehlt (env)}"
KB_HOSTNAME="${KB_HOSTNAME:-kanboard}"
KB_CT_IP="${KB_CT_IP:-}"
KB_ADMIN_PASSWORD="${KB_ADMIN_PASSWORD:-}"

APP_DIR="/var/www/kanboard"
DATA_DIR="/var/lib/kanboard/data"
CONF_DIR="/etc/kanboard"
META_FILE="/etc/kanboard/kanboard.env"
ADMIN_USER="admin"

# ── Pakete ──────────────────────────────────────────────────────────────────
echo ">>> Pakete installieren/prüfen ..."
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  ca-certificates curl tar gzip nginx \
  php-fpm php-cli php-sqlite3 php-mbstring php-xml php-gd php-opcache php-curl php-zip

for cmd in php nginx curl runuser systemctl; do
  command -v "$cmd" >/dev/null 2>&1 || die "Befehl '${cmd}' fehlt nach Paketinstallation."
done

timedatectl set-timezone Europe/Berlin >/dev/null 2>&1 || true

# ── PHP prüfen ──────────────────────────────────────────────────────────────
PHPVER="$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;' 2>/dev/null || true)"
[[ "$PHPVER" =~ ^[0-9]+\.[0-9]+$ ]] || die "PHP-Version konnte nicht ermittelt werden."
php -r 'exit(version_compare(PHP_VERSION, "8.1.0", ">=") ? 0 : 1);' \
  || die "Kanboard braucht PHP >= 8.1 (gefunden: ${PHPVER})."

MODS="$(php -m 2>/dev/null | tr '[:upper:]' '[:lower:]' || true)"
for ext in gd mbstring openssl json hash ctype session filter xml simplexml dom pdo_sqlite; do
  case $'\n'"$MODS"$'\n' in
    *$'\n'"$ext"$'\n'*) ;;
    *) die "PHP-Extension fehlt: ${ext} (php-${ext} installieren)" ;;
  esac
done
ok "PHP ${PHPVER} mit allen benötigten Extensions"

FPM_SVC="php${PHPVER}-fpm"
PHP_SOCK="/run/php/php${PHPVER}-fpm.sock"

# ── Verzeichnisse & persistente Daten ───────────────────────────────────────
mkdir -p "$DATA_DIR" "$CONF_DIR" "$(dirname "$APP_DIR")"
chown -R www-data:www-data "$DATA_DIR"
chmod 750 "$DATA_DIR"

# config.php liegt im persistenten data-Verzeichnis und überlebt Updates.
if [[ ! -f "$DATA_DIR/config.php" ]]; then
  cat > "$DATA_DIR/config.php" <<'PHPEOF'
<?php

// Kanboard – von Kanboard-Proxmox erzeugt. Bleibt bei Updates erhalten.
defined('ENABLE_URL_REWRITE') or define('ENABLE_URL_REWRITE', true);
PHPEOF
  chown www-data:www-data "$DATA_DIR/config.php"
  chmod 640 "$DATA_DIR/config.php"
fi

# ── Release laden, prüfen, entpacken ────────────────────────────────────────
TMPDIR="$(mktemp -d /tmp/kanboard-install.XXXXXX)"
cleanup_inner() { rm -rf "$TMPDIR"; }
trap cleanup_inner EXIT

TARBALL="$TMPDIR/kanboard.tar.gz"
URL="https://github.com/kanboard/kanboard/archive/refs/tags/${KB_VERSION}.tar.gz"
echo ">>> Lade Kanboard ${KB_VERSION} ..."
curl -fsSL --retry 3 --retry-delay 3 --connect-timeout 20 --max-time 300 -o "$TARBALL" "$URL" \
  || die "Download fehlgeschlagen: ${URL}"

mkdir -p "$TMPDIR/stage"
tar -xzf "$TARBALL" --strip-components=1 --no-same-owner -C "$TMPDIR/stage" \
  || die "Tarball konnte nicht entpackt werden."

for f in app/common.php cli healthcheck.php vendor/autoload.php config.default.php; do
  [[ -e "$TMPDIR/stage/$f" ]] || die "Release-Tarball unvollständig: ${f} fehlt."
done
ok "Release ${KB_VERSION} geladen und geprüft"

# Plugins aus einer bestehenden Installation übernehmen (Update).
if [[ "$KB_MODE" == "update" && -d "$APP_DIR/plugins" && ! -L "$APP_DIR/plugins" ]]; then
  cp -a "$APP_DIR/plugins/." "$TMPDIR/stage/plugins/" 2>/dev/null || true
fi
mkdir -p "$TMPDIR/stage/plugins"

# App-Verzeichnis atomar tauschen; data/ wird Symlink auf persistente Daten.
if [[ -d "$APP_DIR" ]]; then
  rm -rf "${APP_DIR}.old"
  mv "$APP_DIR" "${APP_DIR}.old"
fi
mv "$TMPDIR/stage" "$APP_DIR"
rm -rf "${APP_DIR}.old"
rm -rf "$APP_DIR/data"
ln -sfn "$DATA_DIR" "$APP_DIR/data"
chown -R root:root "$APP_DIR"
chown -R www-data:www-data "$APP_DIR/plugins"
chmod 755 "$APP_DIR" "$APP_DIR/plugins"
ok "Kanboard-Code unter ${APP_DIR} installiert (data -> ${DATA_DIR})"

# ── ModernUI-Plugin (moderne Oberfläche unter /modern) ──────────────────────
MODERN_URL="${KB_MODERN_URL:-https://github.com/HatchetMan111/KanBoardServer/archive/refs/heads/main.tar.gz}"
MODERN_TARBALL="$TMPDIR/modernui.tar.gz"
MODERN_STAGE="$TMPDIR/modernui"
MODERN_OK=0
echo ">>> Lade ModernUI-Plugin ..."
if curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 20 --max-time 120 -o "$MODERN_TARBALL" "$MODERN_URL" 2>/dev/null; then
  mkdir -p "$MODERN_STAGE"
  if tar -xzf "$MODERN_TARBALL" --strip-components=1 --no-same-owner -C "$MODERN_STAGE" 2>/dev/null \
     && [[ -f "$MODERN_STAGE/plugin/ModernUI/Plugin.php" ]] \
     && [[ -f "$MODERN_STAGE/plugin/ModernUI/Controller/ModernController.php" ]] \
     && [[ -f "$MODERN_STAGE/plugin/ModernUI/Controller/ModernApiController.php" ]] \
     && [[ -f "$MODERN_STAGE/plugin/ModernUI/Assets/app.js" ]] \
     && [[ -f "$MODERN_STAGE/plugin/ModernUI/Assets/app.css" ]]; then
    mkdir -p "$APP_DIR/plugins"
    rm -rf "$APP_DIR/plugins/ModernUI"
    cp -a "$MODERN_STAGE/plugin/ModernUI" "$APP_DIR/plugins/ModernUI"
    chown -R www-data:www-data "$APP_DIR/plugins/ModernUI"
    chmod -R u=rwX,g=rX,o=rX "$APP_DIR/plugins/ModernUI"
    MODERN_OK=1
    ok "ModernUI-Plugin installiert (/modern)"
  else
    warn "ModernUI-Plugin-Tarball unvollständig – klassische Oberfläche bleibt Standard."
  fi
else
  warn "ModernUI-Plugin konnte nicht geladen werden – klassische Oberfläche bleibt Standard."
fi
# Bei Update: falls Download scheitert, vorhandene ModernUI-Installation weiter nutzen.
if [[ "$MODERN_OK" != "1" && -f "$APP_DIR/plugins/ModernUI/Plugin.php" && -f "$APP_DIR/plugins/ModernUI/Assets/app.js" ]]; then
  MODERN_OK=1
  warn "ModernUI: vorhandene Plugin-Version wird weiterverwendet."
fi

# ── Datenbank migrieren & Admin-Passwort setzen ─────────────────────────────
DB_FILE="$DATA_DIR/db.sqlite"
FRESH=0
[[ -f "$DB_FILE" ]] || FRESH=1

( cd "$APP_DIR" && runuser -u www-data -- php cli db:migrate ) \
  || die "Datenbank-Migration (php cli db:migrate) fehlgeschlagen."
[[ -f "$DB_FILE" ]] || die "Datenbank wurde nicht angelegt: ${DB_FILE}"
ok "Datenbank aktuell (${DB_FILE})"

if [[ -n "$KB_ADMIN_PASSWORD" ]]; then
  ( cd "$APP_DIR" && runuser -u www-data -- env KB_ADMIN_PASSWORD="$KB_ADMIN_PASSWORD" php -r '
require "app/common.php";
$userId = $container["userModel"]->getIdByUsername("admin");
if (! $userId) { fwrite(STDERR, "admin user not found\n"); exit(1); }
if (! $container["userModel"]->update(["id" => $userId, "password" => getenv("KB_ADMIN_PASSWORD")])) {
    fwrite(STDERR, "password update failed\n"); exit(1);
}
echo "admin password updated\n";
' ) || die "Admin-Passwort konnte nicht gesetzt werden."
  ok "Admin-Passwort für '${ADMIN_USER}' gesetzt"
elif [[ "$FRESH" == "1" ]]; then
  die "Frische Installation ohne Admin-Passwort – bitte KB_ADMIN_PASSWORD setzen."
fi

# ── PHP-Konfiguration (FPM + CLI) ───────────────────────────────────────────
for sapi in fpm cli; do
  mkdir -p "/etc/php/${PHPVER}/${sapi}/conf.d"
  cat > "/etc/php/${PHPVER}/${sapi}/conf.d/99-kanboard.ini" <<'INIEOF'
date.timezone = Europe/Berlin
expose_php = Off
display_errors = Off
log_errors = On
memory_limit = 256M
post_max_size = 32M
upload_max_filesize = 32M
max_execution_time = 60
opcache.enable = 1
INIEOF
done

# ── nginx-Site ──────────────────────────────────────────────────────────────
mkdir -p /etc/nginx/sites-available /etc/nginx/sites-enabled
cat > "$TMPDIR/kanboard-nginx.conf" <<'NGINXEOF'
server {
    listen __PORT__ default_server;
    server_name _;

    root __APP_DIR__;
    index index.php;

    client_max_body_size 32M;
    server_tokens off;

    # MODERN_START – Startseite auf die moderne Oberfläche umleiten (nur wenn ModernUI aktiv)
    location = / {
        return 302 /modern;
    }
    location = /modern/ {
        return 302 /modern;
    }
    # MODERN_END

    location / {
        try_files $uri $uri/ /index.php$is_args$args;
    }

    # Nur die Front-Controller dürfen PHP ausführen.
    location ~ ^/(index|jsonrpc|healthcheck)\.php(/|$) {
        try_files $uri =404;
        fastcgi_split_path_info ^(.+\.php)(/.+)$;
        fastcgi_pass unix:__PHP_SOCK__;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_index index.php;
        include fastcgi_params;
        fastcgi_param SERVER_NAME $host;
        fastcgi_param HTTP_X_REAL_IP $remote_addr;
        fastcgi_param HTTP_X_FORWARDED_FOR $proxy_add_x_forwarded_for;
        fastcgi_read_timeout 60;
    }

    # Quellcode und private Daten werden nie ausgeliefert.
    location ~ ^/(app|libs|vendor|data)/ { return 404; }
    location ~ ^/cli$ { return 404; }
    location ~ \.php$ { return 404; }
    location ~* \.(log|sqlite)$ { return 404; }
    location ~ /\. { return 404; }

    location ~* ^.+\.(ico|jpg|gif|png|css|js|svg|eot|ttf|woff|woff2|otf)$ {
        log_not_found off;
        expires 7d;
        etag on;
    }

    gzip on;
    gzip_comp_level 3;
    gzip_vary on;
    gzip_types text/javascript application/javascript application/json text/xml application/xml text/css text/plain;
}
NGINXEOF

render_nginx_conf() {
  sed -e "s|__PORT__|${KB_PORT}|g" \
      -e "s|__APP_DIR__|${APP_DIR}|g" \
      -e "s|__PHP_SOCK__|${PHP_SOCK}|g" \
      "$TMPDIR/kanboard-nginx.conf" > /etc/nginx/sites-available/kanboard.conf
  if [[ "${MODERN_OK:-0}" != "1" ]]; then
    sed -i '/# MODERN_START/,/# MODERN_END/d' /etc/nginx/sites-available/kanboard.conf
  fi
}
render_nginx_conf
rm -f /etc/nginx/sites-enabled/default
ln -sfn /etc/nginx/sites-available/kanboard.conf /etc/nginx/sites-enabled/kanboard.conf
nginx -t || die "nginx-Konfiguration ungültig."

# ── Täglicher Cronjob (überfällige Aufgaben/Benachrichtigungen) ─────────────
cat > /etc/systemd/system/kanboard-cron.service <<CRONEOF
[Unit]
Description=Kanboard daily cronjob
After=network-online.target

[Service]
Type=oneshot
User=www-data
Group=www-data
WorkingDirectory=__APP_DIR__
ExecStart=/usr/bin/php __APP_DIR__/cli cronjob
CRONEOF

cat > /etc/systemd/system/kanboard-cron.timer <<'TIMEREOF'
[Unit]
Description=Daily Kanboard cronjob

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
Unit=kanboard-cron.service

[Install]
WantedBy=timers.target
TIMEREOF

sed -i "s|__APP_DIR__|${APP_DIR}|g" /etc/systemd/system/kanboard-cron.service

# ── Dienste aktivieren und starten ──────────────────────────────────────────
systemctl daemon-reload >/dev/null 2>&1 || true
systemctl enable "$FPM_SVC" >/dev/null || die "php-fpm (${FPM_SVC}) konnte nicht aktiviert werden."
systemctl restart "$FPM_SVC" || die "php-fpm (${FPM_SVC}) konnte nicht gestartet werden."
systemctl enable nginx >/dev/null || die "nginx konnte nicht aktiviert werden."
systemctl restart nginx || die "nginx konnte nicht gestartet werden."
systemctl enable kanboard-cron.timer >/dev/null 2>&1 || true
systemctl start kanboard-cron.timer >/dev/null 2>&1 || true

for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  systemctl is-active --quiet "$FPM_SVC" && break
  sleep 1
done
systemctl is-active --quiet "$FPM_SVC" || die "php-fpm (${FPM_SVC}) ist nicht aktiv."
systemctl is-active --quiet nginx || die "nginx ist nicht aktiv."
ok "php-fpm (${FPM_SVC}) und nginx laufen"

# ── Metadaten (keine Secrets) ───────────────────────────────────────────────
cat > "$META_FILE" <<METAEOF
KANBOARD_VERSION=${KB_VERSION}
KANBOARD_PORT=${KB_PORT}
KANBOARD_PHP_SERVICE=${FPM_SVC}
KANBOARD_ADMIN_USER=${ADMIN_USER}
KANBOARD_DATA_DIR=${DATA_DIR}
KANBOARD_HOSTNAME=${KB_HOSTNAME}
KANBOARD_MODERN_UI=${MODERN_OK:-0}
METAEOF
chmod 644 "$META_FILE"

# ── Healthcheck im Container ────────────────────────────────────────────────
HEALTH_OK=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  if curl -fsS --max-time 5 "http://127.0.0.1:${KB_PORT}/healthcheck.php" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done
if [[ "$HEALTH_OK" -ne 1 ]]; then
  systemctl status nginx --no-pager -l >&2 || true
  journalctl -u nginx -n 30 --no-pager >&2 || true
  systemctl status "$FPM_SVC" --no-pager -l >&2 || true
  journalctl -u "$FPM_SVC" -n 30 --no-pager >&2 || true
  die "Kanboard antwortet nicht auf http://127.0.0.1:${KB_PORT}/healthcheck.php"
fi
ok "Kanboard läuft (Healthcheck /healthcheck.php)"

# ── ModernUI prüfen (Route /modern); bei Fehler Root-Redirect deaktivieren ──
if [[ "${MODERN_OK:-0}" == "1" ]]; then
  MODERN_HTTP=0
  for _ in 1 2 3 4 5; do
    if curl -fsS --max-time 5 "http://127.0.0.1:${KB_PORT}/modern" >/dev/null 2>&1; then
      MODERN_HTTP=1
      break
    fi
    sleep 1
  done
  if [[ "$MODERN_HTTP" == "1" ]]; then
    ok "ModernUI antwortet unter /modern"
  else
    warn "ModernUI antwortet nicht – Root-Redirect wird deaktiviert, klassische Oberfläche bleibt Standard."
    MODERN_OK=0
    render_nginx_conf
    nginx -t >/dev/null 2>&1 || true
    systemctl reload nginx >/dev/null 2>&1 || systemctl restart nginx >/dev/null 2>&1 || true
    cat > "$META_FILE" <<METAEOF
KANBOARD_VERSION=${KB_VERSION}
KANBOARD_PORT=${KB_PORT}
KANBOARD_PHP_SERVICE=${FPM_SVC}
KANBOARD_ADMIN_USER=${ADMIN_USER}
KANBOARD_DATA_DIR=${DATA_DIR}
KANBOARD_HOSTNAME=${KB_HOSTNAME}
KANBOARD_MODERN_UI=0
METAEOF
    chmod 644 "$META_FILE"
  fi
fi
echo ">>> Setup abgeschlossen."
INNEREOF
}

run_inner() { # <mode> <admin_pw_for_this_run>
  local mode=$1 admin_pw=$2
  CURRENT_STAGE="Setup im Container"
  [[ -f "${TMP_DIR}/setup-inner.sh" ]] || write_inner_script
  pct push "$CT_ID" "${TMP_DIR}/setup-inner.sh" /root/setup-inner.sh
  pct exec "$CT_ID" -- env \
    KB_MODE="$mode" \
    KB_VERSION="$RESOLVED_VERSION" \
    KB_PORT="$APP_PORT" \
    KB_HOSTNAME="$CT_HOSTNAME" \
    KB_CT_IP="$CT_IP_ADDR" \
    KB_ADMIN_PASSWORD="$admin_pw" \
    KB_MODERN_URL="$MODERN_PLUGIN_URL" \
    bash /root/setup-inner.sh
  pct exec "$CT_ID" -- rm -f /root/setup-inner.sh >/dev/null 2>&1 || true
}

# ── Zustand aus dem Container lesen ─────────────────────────────────────────
env_file_value() { # <key>
  pct exec "$CT_ID" -- cat /etc/kanboard/kanboard.env 2>/dev/null \
    | awk -F= -v k="$1" '$1 == k {sub(/^[^=]*=/, ""); print; exit}' || true
}

detect_effective() {
  local stored_port
  stored_port=$(env_file_value KANBOARD_PORT)
  if [[ "$PORT_SET" != true && "$stored_port" =~ ^[0-9]+$ ]]; then
    APP_PORT="$stored_port"
  fi
  EFFECTIVE_PORT="$APP_PORT"
  FPM_SERVICE=$(env_file_value KANBOARD_PHP_SERVICE)
  [[ -n "$FPM_SERVICE" ]] || FPM_SERVICE="php-fpm"
}

# ── Verifikation ────────────────────────────────────────────────────────────
verify_install() {
  CURRENT_STAGE="Verifikation"
  detect_effective

  local svc_ok=0 http_ok=0 i url="" nginx_ok=0 php_ok=0
  for ((i = 1; i <= 15; i++)); do
    if pct exec "$CT_ID" -- systemctl is-active --quiet nginx; then nginx_ok=1; else nginx_ok=0; fi
    if pct exec "$CT_ID" -- systemctl is-active --quiet "$FPM_SERVICE"; then php_ok=1; else php_ok=0; fi
    if [[ "$nginx_ok" == "1" && "$php_ok" == "1" ]]; then
      svc_ok=1
      break
    fi
    sleep 1
  done
  if ((nginx_ok)); then
    ok "Service nginx ist aktiv"
  else
    err "Service nginx ist NICHT aktiv"
  fi
  if ((php_ok)); then
    ok "Service ${FPM_SERVICE} ist aktiv"
  else
    err "Service ${FPM_SERVICE} ist NICHT aktiv"
  fi

  url="http://${CT_IP_ADDR}:${EFFECTIVE_PORT}/healthcheck.php"
  for ((i = 1; i <= 15; i++)); do
    if curl -fsS --max-time 5 "$url" >/dev/null 2>&1; then
      http_ok=1
      break
    fi
    sleep 1
  done
  if ((http_ok)); then
    ok "Web-UI antwortet (${url})"
  else
    err "Web-UI antwortet nicht (${url})"
  fi

  if ((svc_ok && http_ok)); then
    return 0
  fi

  info "---- Diagnose ----"
  pct exec "$CT_ID" -- systemctl status nginx --no-pager -l 2>&1 || true
  pct exec "$CT_ID" -- journalctl -u nginx -n 50 --no-pager 2>&1 || true
  pct exec "$CT_ID" -- systemctl status "$FPM_SERVICE" --no-pager -l 2>&1 || true
  pct exec "$CT_ID" -- journalctl -u "$FPM_SERVICE" -n 50 --no-pager 2>&1 || true
  pct exec "$CT_ID" -- nginx -t 2>&1 || true
  die "Installation unvollständig – siehe Ausgabe oben."
}

# ── Zusammenfassung ─────────────────────────────────────────────────────────
summary() {
  detect_effective
  local url cfg hn cores mem disk rootfs version admin_user storage_info modern_ui
  url="http://${CT_IP_ADDR}:${EFFECTIVE_PORT}/"

  cfg=$(pct config "$CT_ID" 2>/dev/null || true)
  hn=$(printf '%s\n' "$cfg" | awk -F': ' '/^hostname:/ {print $2; exit}')
  [[ -n "$hn" ]] || hn="$CT_HOSTNAME"
  cores=$(printf '%s\n' "$cfg" | awk -F': ' '/^cores:/ {print $2; exit}')
  mem=$(printf '%s\n' "$cfg" | awk -F': ' '/^memory:/ {print $2; exit}')
  rootfs=$(printf '%s\n' "$cfg" | awk -F': ' '/^rootfs:/ {print $2; exit}')
  disk=$(printf '%s' "$rootfs" | sed -nE 's/.*size=([0-9.]+)G.*/\1/p')
  storage_info="${CT_STORAGE:-}"
  if [[ -z "$storage_info" && -n "$rootfs" ]]; then
    storage_info="${rootfs%%:*}"
  fi
  [[ -n "$cores" ]] || cores="$CT_CORES"
  [[ -n "$mem" ]] || mem="$CT_MEMORY"
  [[ -n "$disk" ]] || disk="$CT_ROOTFS"
  version=$(env_file_value KANBOARD_VERSION)
  [[ -n "$version" ]] || version="$RESOLVED_VERSION"
  admin_user=$(env_file_value KANBOARD_ADMIN_USER)
  [[ -n "$admin_user" ]] || admin_user="admin"
  modern_ui=$(env_file_value KANBOARD_MODERN_UI)

  printf '\n'
  ok "${APP_NAME} ${version} ist bereit!"
  printf '  URL            : %s%s%s\n' "$GN" "$url" "$CL"
  if [[ "$modern_ui" == "1" ]]; then
    printf '  Moderne UI     : %s%smodern%s (Startseite / leitet dorthin um)\n' "$GN" "$url" "$CL"
  fi
  printf '  Klassische UI  : %s%sdashboard%s\n' "$GN" "$url" "$CL"
  printf '  Admin-Login    : %s\n' "$admin_user"
  if [[ -n "$ADMIN_PASSWORD_SHOW" ]]; then
    printf '  Admin-Passwort : %s%s%s  (wird nur einmal angezeigt – bitte sicher speichern)\n' \
      "$YW" "$ADMIN_PASSWORD_SHOW" "$CL"
  else
    printf '  Admin-Passwort : unverändert (ändern: --update --admin-password <PW>)\n'
  fi
  printf '  CTID           : %s (Hostname %s)\n' "$CT_ID" "$hn"
  printf '  Ressourcen     : %s vCPU, %s MB RAM, %s GB Disk (%s)\n' \
    "$cores" "$mem" "$disk" "${storage_info:-unbekannt}"
  if [[ -n "$CT_PASSWORD" && "$SUMMARY_MODE" == "install" ]]; then
    printf '  Root-PW        : %s (wird im Klartext angezeigt – danach ändern!)\n' "$CT_PASSWORD"
  fi
  printf '  Daten/Backup   : /var/lib/kanboard/data (SQLite: db.sqlite, Uploads: files/)\n'
  printf '  Update         : %s --update\n' "$ONE_LINER"
  printf '  Status         : %s --status\n' "$ONE_LINER"
  printf '  Konsole        : pct enter %s\n' "$CT_ID"
}

# ── Update ──────────────────────────────────────────────────────────────────
update_script() {
  CURRENT_STAGE="Update"
  resolve_existing_ct

  if ! pct status "$CT_ID" 2>/dev/null | grep -q running; then
    info "Starte gestoppten Container ${CT_ID} ..."
    pct start "$CT_ID"
  fi
  wait_for_container
  detect_effective

  resolve_version
  local admin_pw=""
  ADMIN_PASSWORD_SHOW=""
  if [[ "$ADMIN_PASSWORD_EXPLICIT" == true ]]; then
    admin_pw="$ADMIN_PASSWORD"
    ADMIN_PASSWORD_SHOW="$ADMIN_PASSWORD"
  fi

  run_inner update "$admin_pw"
  verify_install
  SUMMARY_MODE="update"
  summary
  ok "Update abgeschlossen."
}

# ── Status ──────────────────────────────────────────────────────────────────
show_status() {
  CURRENT_STAGE="Status"
  resolve_existing_ct
  local state version port php_svc nginx_state php_state hn ip modern_ui
  state=$(pct status "$CT_ID" | awk '{print $2}')

  printf '\n%s – Status (CT %s)\n' "$APP_NAME" "$CT_ID"
  printf '  Zustand   : %s\n' "$state"
  if [[ "$state" != "running" ]]; then
    printf '  Hinweis   : Container ist gestoppt – pct start %s\n' "$CT_ID"
    return 0
  fi

  ip=$(pct exec "$CT_ID" -- ip -4 -o addr show dev eth0 2>/dev/null \
    | awk '{print $4}' | cut -d/ -f1 | head -n1 || true)
  version=$(env_file_value KANBOARD_VERSION)
  port=$(env_file_value KANBOARD_PORT)
  php_svc=$(env_file_value KANBOARD_PHP_SERVICE)
  hn=$(pct config "$CT_ID" 2>/dev/null | awk -F': ' '/^hostname:/ {print $2; exit}')
  nginx_state=$(pct exec "$CT_ID" -- systemctl is-active nginx 2>/dev/null | head -n1 || true)
  php_state=$(pct exec "$CT_ID" -- systemctl is-active "$php_svc" 2>/dev/null | head -n1 || true)
  modern_ui=$(env_file_value KANBOARD_MODERN_UI)

  printf '  Hostname  : %s\n' "${hn:-$CT_HOSTNAME}"
  printf '  Version   : %s\n' "${version:-unbekannt}"
  printf '  URL       : http://%s:%s/\n' "${ip:-<keine IP>}" "${port:-8080}"
  if [[ "$modern_ui" == "1" ]]; then
    printf '  ModernUI  : aktiv (http://%s:%s/modern)\n' "${ip:-<keine IP>}" "${port:-8080}"
  else
    printf '  ModernUI  : nicht installiert (klassische Oberfläche)\n'
  fi
  printf '  nginx     : %s\n' "${nginx_state:-unbekannt}"
  printf '  PHP-FPM   : %s (%s)\n' "${php_state:-unbekannt}" "${php_svc:-unbekannt}"
  printf '  Daten     : /var/lib/kanboard/data\n'
}

# ── Deinstallieren ──────────────────────────────────────────────────────────
uninstall_script() {
  CURRENT_STAGE="Deinstallation"
  resolve_existing_ct
  if [[ "$NON_INTERACTIVE" == "1" && "$ASSUME_YES" != true ]]; then
    die "--uninstall benötigt in --non-interactive eine Bestätigung via --yes."
  fi
  if [[ "$ASSUME_YES" != true ]] && ! ask_yes_no "Container ${CT_ID} (${CT_HOSTNAME}) inkl. Kanboard-Daten wirklich löschen?" n; then
    info "Abgebrochen – nichts gelöscht."
    return 0
  fi
  pct status "$CT_ID" 2>/dev/null | grep -q running && pct stop "$CT_ID" || true
  pct destroy "$CT_ID" --purge
  ok "Container ${CT_ID} wurde gelöscht."
}

# ── Hauptablauf ─────────────────────────────────────────────────────────────
main() {
  parse_args "$@"
  require_root
  TMP_DIR=$(mktemp -d /tmp/kanboard-installer.XXXXXX)
  header "${APP_NAME} – Proxmox-Installer (v${INSTALLER_VERSION})"

  if [[ "$ACTION" == "update" ]]; then
    validate_flag_values
    update_script
    exit 0
  fi
  if [[ "$ACTION" == "status" ]]; then
    show_status
    exit 0
  fi
  if [[ "$ACTION" == "uninstall" ]]; then
    uninstall_script
    exit 0
  fi

  # ── Installation ──────────────────────────────────────────────────────────
  validate_flag_values

  if [[ -z "$CT_ID" ]]; then
    CT_ID=$(next_free_id)
  fi

  # Idempotenz: existierender Container → Update anbieten statt neu anlegen.
  if pct status "$CT_ID" &>/dev/null; then
    warn "Container ${CT_ID} existiert bereits."
    if ((NON_INTERACTIVE)); then
      die "Container ${CT_ID} existiert bereits – bitte --update verwenden."
    fi
    if ask_yes_no "Vorhandene Installation in ${CT_ID} aktualisieren (Update)?" y; then
      update_script
      exit 0
    fi
    info "Kein Update gewünscht – beende."
    exit 0
  fi

  # Interaktive Abfragen (Defaults in Klammern).
  if ((!NON_INTERACTIVE)); then
    local input
    ask "Container-ID" "$CT_ID" input
    while ! validate_ctid "$input"; do
      ask "Container-ID" "$CT_ID" input
    done
    CT_ID="$input"

    ask "Hostname" "$CT_HOSTNAME" CT_HOSTNAME
    ask "CPU-Kerne" "$CT_CORES" CT_CORES
    ask "RAM in MB" "$CT_MEMORY" CT_MEMORY
    ask "Disk in GB" "$CT_ROOTFS" CT_ROOTFS
    ask "HTTP-Port" "$APP_PORT" APP_PORT

    if ask_yes_no "Unprivileged Container (empfohlen)?" y; then
      UNPRIV=1
    else
      UNPRIV=0
      warn "Privileged Container: mehr Rechte im Host-Kernel. Nur wenn die App es zwingend braucht."
    fi

    ask "Statische IP (CIDR, leer = DHCP)" "$CT_IP" CT_IP
    if [[ -n "$CT_IP" ]]; then
      ask "Gateway" "$CT_GATEWAY" CT_GATEWAY
    fi
    ask "Root-Passwort für den Container (leer = generieren)" "$CT_PASSWORD" CT_PASSWORD
    ask "Kanboard-Admin-Passwort (leer = generieren)" "$ADMIN_PASSWORD" input
    if [[ -n "$input" ]]; then
      ADMIN_PASSWORD="$input"
      ADMIN_PASSWORD_EXPLICIT=true
    fi
    validate_flag_values
  fi

  validate_ctid "$CT_ID" || exit 1

  if [[ -z "$CT_PASSWORD" ]]; then
    CT_PASSWORD=$(gen_password)
  fi
  if [[ "$ADMIN_PASSWORD_EXPLICIT" != true ]]; then
    ADMIN_PASSWORD=$(gen_password)
  fi
  ADMIN_PASSWORD_SHOW="$ADMIN_PASSWORD"

  select_storage
  select_template
  resolve_version
  create_container
  wait_for_container
  run_inner install "$ADMIN_PASSWORD"
  verify_install
  SUMMARY_MODE="install"
  summary
}

main "$@"
