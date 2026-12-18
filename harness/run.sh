#!/usr/bin/env bash
# =============================================================================
#  🧪 Kanboard-Proxmox – Mock-Harness
#  Testet install/kanboard.sh End-to-End gegen gemockte Proxmox-Umgebung:
#   - `unshare -rm` mappt den Harness-User auf root (EUID-Prüfung des Scripts)
#   - pct/pveam/pvesm/pvesh/qm/curl/apt/systemctl/nginx/php/runuser/... als Mocks
#   - Inner-Script läuft ECHT im Mock-Root: Tarball-Extraktion, Symlink data/,
#     config.php, nginx-Konfig, PHP-INI, systemd-Units, Healthcheck
#  Usage: bash harness/run.sh            (Exit 0 = alle Cases grün)
#         HARNESS_KEEP=1 bash harness/run.sh   (Mock-Tree behalten)
# =============================================================================
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRIPT="$ROOT/install/kanboard.sh"
[[ -f "$SCRIPT" ]] || { echo "✘ Installer nicht gefunden: $SCRIPT"; exit 1; }

MK=$(mktemp -d /tmp/kanboard-harness.XXXXXX)
KEEP="${HARNESS_KEEP:-0}"
trap 'if [[ "$KEEP" == "1" ]]; then echo "(Behalten: $MK)"; else rm -rf "$MK"; fi' EXIT
HS="$MK/state"
HOSTBIN="$MK/bin-host"
INNERBIN="$MK/bin-inner"
CASES="$MK/cases"
mkdir -p "$HS" "$HOSTBIN" "$INNERBIN" "$CASES" "$MK/etc" "$MK/var/log" "$MK/root" "$MK/tmp" \
         "$MK/usr/local/bin" "$MK/var/lib" "$MK/opt" "$MK/run" "$MK/src"

CT_IP="10.120.5.42"
MOCK_VERSION="v1.2.59"

# Deterministischer Mock-Kanboard-Tarball (Struktur wie das echte Release)
KB_SRC="$MK/src/kanboard-1.2.59"
mkdir -p "$KB_SRC/app" "$KB_SRC/vendor" "$KB_SRC/plugins" "$KB_SRC/data"
cat > "$KB_SRC/app/common.php" <<'PHP'
<?php // mock kanboard common
PHP
cat > "$KB_SRC/cli" <<'PHP'
#!/usr/bin/env php
<?php // mock kanboard cli
PHP
cat > "$KB_SRC/healthcheck.php" <<'PHP'
<?php // mock kanboard healthcheck
PHP
cat > "$KB_SRC/vendor/autoload.php" <<'PHP'
<?php // mock autoload
PHP
cat > "$KB_SRC/config.default.php" <<'PHP'
<?php // mock config defaults
PHP
cat > "$KB_SRC/data/web.config" <<'XML'
<?xml version="1.0"?>
XML
touch "$KB_SRC/plugins/.gitkeep"
tar -czf "$MK/kanboard-mock.tar.gz" -C "$MK/src" kanboard-1.2.59

# Deterministischer Mock-ModernUI-Repo-Tarball (Struktur wie KanBoardServer/main)
MODERN_SRC="$MK/src/KanBoardServer-main/plugin/ModernUI"
mkdir -p "$MODERN_SRC/Controller" "$MODERN_SRC/Assets/assets"
echo '<?php // mock ModernUI plugin' > "$MODERN_SRC/Plugin.php"
echo '<?php // mock ModernUI controller' > "$MODERN_SRC/Controller/ModernController.php"
echo '<?php // mock ModernUI api controller' > "$MODERN_SRC/Controller/ModernApiController.php"
echo '// mock ModernUI app.js' > "$MODERN_SRC/Assets/app.js"
echo '/* mock ModernUI app.css */' > "$MODERN_SRC/Assets/app.css"
echo 'mockfont' > "$MODERN_SRC/Assets/assets/font.woff2"
tar -czf "$MK/modernui-mock.tar.gz" -C "$MK/src" KanBoardServer-main

# Unvollständiger ModernUI-Tarball (fehlende Assets) für Fallback-Tests
MODERN_BAD="$MK/src/KanBoardServer-bad/plugin/ModernUI"
mkdir -p "$MODERN_BAD/Controller"
echo '<?php // incomplete' > "$MODERN_BAD/Plugin.php"
tar -czf "$MK/modernui-bad.tar.gz" -C "$MK/src" KanBoardServer-bad

PASSED=0; FAILED=0; CUR_NAME=""; CUR_DIR=""
pass() { PASSED=$((PASSED + 1)); echo "  ✔ $CUR_NAME – $1"; }
fail() { FAILED=$((FAILED + 1)); echo "  ✘ $CUR_NAME – $1"; [[ -n "${2:-}" ]] && echo "      ↳ $2"; }
t() { CUR_NAME="$1"; CUR_DIR=$(mktemp -d "$CASES/case.XXXXXX"); }

assert_exit() { local want="$1" got="$2"; if [[ "$got" == "$want" ]]; then pass "exit=$got (erwartet $want)"; else fail "exit=$got, erwartet $want"; fi; }
assert_out() { if /bin/grep -qF -- "$1" "$CUR_DIR/out.log" 2>/dev/null; then pass "Ausgabe enthält: $1"; else fail "Ausgabe enthält NICHT: $1"; fi; }
assert_oregex() { if /bin/grep -qE -- "$1" "$CUR_DIR/out.log" 2>/dev/null; then pass "Ausgabe matcht: $1"; else fail "Ausgabe matcht NICHT: $1"; fi; }
assert_no_out() { if /bin/grep -qF -- "$1" "$CUR_DIR/out.log" 2>/dev/null; then fail "Ausgabe enthält (sollte nicht): $1"; else pass "Ausgabe enthält nicht: $1"; fi; }
assert_file() { if [[ -f "$1" ]]; then pass "Datei: ${1#"$MK"}"; else fail "Datei fehlt: ${1#"$MK"}"; fi; }
assert_no_file() { if [[ -e "$1" || -L "$1" ]]; then fail "Datei existiert (sollte nicht): ${1#"$MK"}"; else pass "Datei existiert nicht: ${1#"$MK"}"; fi; }
assert_fcontains() { if [[ -f "$1" ]] && /bin/grep -qF -- "$2" "$1"; then pass "$(basename "$1") enthält: $2"; else fail "$(basename "$1") enthält NICHT: $2"; fi; }
assert_fregex() { if [[ -f "$1" ]] && /bin/grep -qE -- "$2" "$1"; then pass "$(basename "$1") matcht: $2"; else fail "$(basename "$1") matcht NICHT: $2"; fi; }
assert_no_fcontains() { if [[ -f "$1" ]] && /bin/grep -qF -- "$2" "$1"; then fail "$(basename "$1") enthält (sollte nicht): $2"; else pass "$(basename "$1") enthält nicht: $2"; fi; }
assert_calls() { # COUNT needle
    local want="$1" needle="$2" got
    got=$(/bin/grep -cF -- "$needle" "$HS/calls.log" 2>/dev/null || true)
    if [[ "$got" -ge "$want" ]]; then pass "Calls ≥$want: $needle (ist $got)"; else fail "Calls <$want: $needle (ist $got)"; fi
}
assert_no_calls() {
    local needle="$1" got
    got=$(/bin/grep -cF -- "$needle" "$HS/calls.log" 2>/dev/null || true)
    if [[ "$got" -eq 0 ]]; then pass "Keine Calls: $needle"; else fail "Calls vorhanden (sollte 0): $needle (ist $got)"; fi
}

# ── Echte Binaries in die Fakebins verlinken ────────────────────────────────
realbin() { env -i /bin/sh -c "command -v $1" || { echo "✘ real binary fehlt: $1"; exit 1; }; }
link_real() {
    local dest="$1"; shift
    local b
    for b in "$@"; do ln -sf "$(realbin "$b")" "$dest/$b"; done
}
REAL_LIST=(bash sh env awk sed grep cut head tail tr od mktemp tee openssl seq cat mv cp rm
    mkdir chmod dirname basename sort uniq readlink date printf ls touch stat id hostname
    sha256sum install wc ln base64 tar gzip)
link_real "$HOSTBIN" "${REAL_LIST[@]}"
link_real "$INNERBIN" "${REAL_LIST[@]}"

# Host-Mocks
for m in pct pveam pvesm pvesh qm curl wget uname sleep; do
    ln -sf "$MK/mock-$m" "$HOSTBIN/$m"
done
# Inner-Mocks
for m in systemctl journalctl nginx curl php runuser chown timedatectl ip getent uname sleep; do
    ln -sf "$MK/mock-$m" "$INNERBIN/$m"
done
ln -sf "$MK/mock-aptget" "$INNERBIN/apt-get"

# ══════════════════════════ Mock-Binaries ══════════════════════════════════
cat > "$MK/mock-sleep" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF

cat > "$MK/mock-uname" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
arch=$(/bin/cat "$HS/host_arch" 2>/dev/null || echo "x86_64")
if [[ "${1:-}" == "-m" ]]; then echo "$arch"; else echo "Linux"; fi
exit 0
EOF

cat > "$MK/mock-pct" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?HARNESS_STATE fehlt}"
MK="$(dirname "$HS")"
echo "pct $*" >> "$HS/calls.log"
cmd="${1:-}"; id="${2:-}"
if [[ $# -gt 0 ]]; then shift; fi
if [[ $# -gt 0 ]]; then shift; fi

rewrite_path() {
    local a="$1"
    a="${a//\/tmp\//$MK/tmp/}"
    a="${a//\/var\/www\/kanboard/$MK/var/www/kanboard}"
    a="${a//\/var\/lib\/kanboard/$MK/var/lib/kanboard}"
    a="${a//\/etc\//$MK/etc/}"
    a="${a//\/run\/php/$MK/run/php}"
    a="${a//\/var\/log/$MK/var/log}"
    a="${a//\/root\//$MK/root/}"
    printf '%s' "$a"
}

case "$cmd" in
    list)
        printf 'VMID       Status     Lock Name\n'
        [[ -s "$HS/ct_list" ]] && /bin/cat "$HS/ct_list"
        exit 0 ;;
    status)
        f="$HS/ct_${id}.status"
        [[ -f "$f" ]] || exit 2
        echo "status: $(/bin/cat "$f")"; exit 0 ;;
    create)
        if [[ -f "$HS/create_fail" ]]; then echo "mock: create fehlgeschlagen" >&2; exit 255; fi
        tmpl="$1"; shift
        tmpl_base="${tmpl##*/}"
        if [[ ! -f "$HS/templates/$tmpl_base" ]]; then
            echo "mock: Template $tmpl nicht vorhanden" >&2; exit 2
        fi
        { echo "TEMPLATE=$tmpl"; echo "ARGS=$*"; } > "$HS/ct_${id}.create"
        hostname="ct-$id"
        prev=""
        for a in "$@"; do
            if [[ "$prev" == "--hostname" ]]; then hostname="$a"; fi
            prev="$a"
        done
        echo "$id running $hostname" >> "$HS/ct_list"
        echo "running" > "$HS/ct_${id}.status"
        echo "$hostname" > "$HS/ct_${id}.hostname"
        exit 0 ;;
    start)
        [[ -f "$HS/ct_${id}.status" ]] || { echo "mock: CT $id unbekannt" >&2; exit 2; }
        echo "running" > "$HS/ct_${id}.status"
        /bin/sed -i "s|^$id .*|$id running $(/bin/cat "$HS/ct_${id}.hostname" 2>/dev/null || echo ct-$id)|" "$HS/ct_list"
        exit 0 ;;
    stop)
        [[ -f "$HS/ct_${id}.status" ]] || { echo "mock: CT $id unbekannt" >&2; exit 2; }
        echo "stopped" > "$HS/ct_${id}.status"
        /bin/sed -i "s|^$id .*|$id stopped $(/bin/cat "$HS/ct_${id}.hostname" 2>/dev/null || echo ct-$id)|" "$HS/ct_list"
        exit 0 ;;
    destroy)
        /bin/sed -i "/^$id /d" "$HS/ct_list"
        rm -f "$HS/ct_${id}".status "$HS/ct_${id}".create "$HS/ct_${id}".hostname
        exit 0 ;;
    config)
        [[ -f "$HS/ct_${id}.create" ]] || exit 2
        args=$(/bin/sed -n 's/^ARGS=//p' "$HS/ct_${id}.create")
        hn=$(/bin/cat "$HS/ct_${id}.hostname" 2>/dev/null || echo ct-$id)
        get_opt() {
            local key=$1 prev=""
            for a in $args; do
                if [[ "$prev" == "$key" ]]; then printf '%s' "$a"; return; fi
                prev="$a"
            done
        }
        cores=$(get_opt --cores); mem=$(get_opt --memory); swap=$(get_opt --swap)
        rootfs_arg=$(get_opt --rootfs); onboot=$(get_opt --onboot)
        echo "hostname: $hn"
        echo "cores: ${cores:-1}"
        echo "memory: ${mem:-1024}"
        echo "swap: ${swap:-0}"
        echo "rootfs: ${rootfs_arg%%:*}:vm-${id}-disk-0,size=${rootfs_arg##*:}G"
        echo "onboot: ${onboot:-0}"
        exit 0 ;;
    push)
        src="$1"; dst="$2"
        dst2=$(rewrite_path "$dst")
        mkdir -p "$(dirname "$dst2")"
        /bin/sed -e "s|/tmp/|$MK/tmp/|g" \
                 -e "s|/var/www/kanboard|$MK/var/www/kanboard|g" \
                 -e "s|/var/lib/kanboard|$MK/var/lib/kanboard|g" \
                 -e "s|/etc/|$MK/etc/|g" \
                 -e "s|/run/php|$MK/run/php|g" \
                 -e "s|/var/log|$MK/var/log|g" \
                 -e "s|/root/|$MK/root/|g" "$src" > "$dst2" || exit 1
        exit 0 ;;
    exec)
        [[ "${1:-}" == "--" ]] && shift
        envs=()
        if [[ "${1:-}" == "env" ]]; then
            shift
            while [[ "${1:-}" == *=* && "${1:-}" != -* ]]; do envs+=("$1"); shift; done
        fi
        if [[ "$(/bin/cat "$HS/ct_${id}.status" 2>/dev/null)" != "running" ]]; then
            echo "mock: CT $id läuft nicht" >&2
            echo "pct exec $id (ABGELEHNT – CT gestoppt)" >> "$HS/calls.log"
            exit 255
        fi
        if [[ -f "$HS/exec_fail" ]]; then
            echo "mock: exec erzwingt Fehler" >&2
            exit 255
        fi
        INNERBIN="$MK/bin-inner"
        newargs=()
        for a in "$@"; do newargs+=("$(rewrite_path "$a")"); done
        newenvs=()
        for a in ${envs[@]+"${envs[@]}"}; do newenvs+=("$a"); done
        exec env -i PATH="$INNERBIN" HARNESS_STATE="$HS" MKROOT="$MK" \
            HOME="$MK/root" TERM=dumb LANG=C.UTF-8 \
            ${newenvs[@]+"${newenvs[@]}"} "${newargs[@]}"
        ;;
    *) exit 0 ;;
esac
EOF

cat > "$MK/mock-pveam" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
echo "pveam $*" >> "$HS/calls.log"
sub="${1:-}"; shift || true
case "$sub" in
    available)
        echo "system          debian-13-standard_13.2-1_amd64.tar.zst  123456789"
        echo "system          debian-13-standard_13.6-1_arm64.tar.zst  123456789"
        echo "system          debian-12-standard_12.7-1_amd64.tar.zst  123456789"
        exit 0 ;;
    download)
        tpl="${2:-}"
        mkdir -p "$HS/templates"
        touch "$HS/templates/$(basename "$tpl")"
        exit 0 ;;
    list)
        for f in "$HS"/templates/*; do
            [[ -e "$f" ]] && echo "local:vztmpl/$(basename "$f") 100.00MB"
        done
        exit 0 ;;
    update) exit 0 ;;
esac
exit 0
EOF

cat > "$MK/mock-pvesm" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
echo "pvesm $*" >> "$HS/calls.log"
if [[ "$*" == *"rootdir"* ]]; then
    printf 'Name Type Status Total Used Available %%\n'
    if [[ -f "$HS/no_thin" ]]; then
        echo "local dir active 71126168 49016056 22000000 69.00%"
    elif [[ -f "$HS/thin_full" ]]; then
        echo "local-lvm lvmthin active 165195776 161891860 3303915 98.00%"
        echo "local dir active 71126168 49016056 18451360 68.91%"
    else
        echo "local-lvm lvmthin active 500000000 100000000 400000000 20.00%"
        echo "local dir active 100000000 20000000 80000000 20.00%"
    fi
fi
exit 0
EOF

cat > "$MK/mock-pvesh" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
echo "pvesh $*" >> "$HS/calls.log"
if [[ "$*" == *"/cluster/nextid"* ]]; then
    /bin/cat "$HS/nextid" 2>/dev/null || echo "200"
    exit 0
fi
exit 0
EOF

cat > "$MK/mock-qm" <<'EOF'
#!/usr/bin/env bash
exit 2
EOF

cat > "$MK/mock-wget" <<'EOF'
#!/usr/bin/env bash
set -u
echo "wget $*" >> "${HARNESS_STATE:?}/calls.log" 2>/dev/null || true
exit 0
EOF

cat > "$MK/mock-curl" <<'EOF'
#!/usr/bin/env bash
# curl-Mock: Host (API + Healthchecks) und Inner-CT (Tarball-Download + Healthcheck)
set -u
HS="${HARNESS_STATE:?}"
MK="$(dirname "$HS")"
url=""; outfile=""; prev=""
for a in "$@"; do
    if [[ "$prev" == "-o" ]]; then outfile="$a"; fi
    case "$a" in http://*|https://*) url="$a" ;; esac
    prev="$a"
done
echo "curl $*" >> "$HS/calls.log" 2>/dev/null || true

case "$url" in
    */archive/refs/tags/*.tar.gz)
        if [[ -f "$HS/download_fail" ]]; then exit 22; fi
        if [[ -n "$outfile" ]]; then cp "$MK/kanboard-mock.tar.gz" "$outfile"; else cat "$MK/kanboard-mock.tar.gz"; fi
        exit 0 ;;
    */HatchetMan111/KanBoardServer/archive/refs/heads/main.tar.gz)
        if [[ -f "$HS/modern_fail" ]]; then exit 22; fi
        if [[ -f "$HS/modern_incomplete" ]]; then
            if [[ -n "$outfile" ]]; then cp "$MK/modernui-bad.tar.gz" "$outfile"; else cat "$MK/modernui-bad.tar.gz"; fi
            exit 0
        fi
        if [[ -n "$outfile" ]]; then cp "$MK/modernui-mock.tar.gz" "$outfile"; else cat "$MK/modernui-mock.tar.gz"; fi
        exit 0 ;;
    *healthcheck.php*)
        if [[ -f "$HS/fail_health" ]]; then exit 7; fi
        printf '{"status":200,"message":"Database connection is OK"}\n'
        exit 0 ;;
    */modern|*/modern/)
        if [[ -f "$HS/modern_http_fail" ]]; then exit 7; fi
        printf '<!DOCTYPE html><title>Kanboard</title><div id="root"></div>\n'
        exit 0 ;;
    https://api.github.com/repos/kanboard/kanboard/releases/latest)
        [[ -f "$HS/version_api_fail" ]] && exit 22
        printf '{"tag_name":"%s"}\n' "$(cat "$HS/mock_version" 2>/dev/null || echo v1.2.59)"
        exit 0 ;;
    https://github.com/kanboard/kanboard/releases/latest)
        [[ -f "$HS/version_redirect_fail" ]] && exit 22
        printf 'HTTP/2 302\r\nlocation: https://github.com/kanboard/kanboard/releases/tag/%s\r\n\r\n' \
            "$(cat "$HS/mock_version" 2>/dev/null || echo v1.2.59)"
        exit 0 ;;
    *)
        if [[ -n "$outfile" ]]; then echo "mock" > "$outfile"; else echo "mock"; fi
        exit 0 ;;
esac
EOF

cat > "$MK/mock-aptget" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
echo "apt-get $*" >> "$HS/calls.log"
exit 0
EOF

cat > "$MK/mock-systemctl" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
MK="$(dirname "$HS")"
echo "systemctl $*" >> "$HS/calls.log"
sub="${1:-}"; shift || true
args=("$@")
svc=""
for a in "${args[@]}"; do
    case "$a" in
        -*) ;;
        *) [[ -z "$svc" ]] && svc="$a" ;;
    esac
done
mkdir -p "$HS/svc"
case "$sub" in
    daemon-reload|enable|disable|reset-failed) exit 0 ;;
    start|restart|reload)
        if [[ "$svc" == "nginx" && -f "$HS/fail_nginx" ]]; then exit 1; fi
        if [[ "$svc" == php*-fpm && -f "$HS/fail_service" ]]; then exit 1; fi
        touch "$HS/svc/$svc"
        if [[ "$svc" == php*-fpm ]]; then
            mkdir -p "$MK/run/php"
            touch "$MK/run/php/${svc}.sock"
        fi
        exit 0 ;;
    stop) rm -f "$HS/svc/$svc"; exit 0 ;;
    is-active)
        quiet=0
        for a in "${args[@]}"; do [[ "$a" == "--quiet" || "$a" == "-q" ]] && quiet=1; done
        if [[ -f "$HS/svc/$svc" ]]; then
            [[ $quiet -eq 0 ]] && echo "active"
            exit 0
        fi
        [[ $quiet -eq 0 ]] && echo "inactive"
        exit 3 ;;
    status) echo "● ${svc}.service – mock"; exit 0 ;;
    *) exit 0 ;;
esac
EOF

cat > "$MK/mock-journalctl" <<'EOF'
#!/usr/bin/env bash
set -u
echo "journalctl $*" >> "${HARNESS_STATE:?}/calls.log"
echo "-- mock journal: keine Fehler --"
exit 0
EOF

cat > "$MK/mock-nginx" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
echo "nginx $*" >> "$HS/calls.log"
if [[ "${1:-}" == "-t" && -f "$HS/fail_nginx_test" ]]; then
    echo "nginx: configuration file test failed" >&2
    exit 1
fi
if [[ "${1:-}" == "-t" ]]; then
    echo "nginx: configuration file /etc/nginx/nginx.conf test is successful"
fi
exit 0
EOF

cat > "$MK/mock-php" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
MK="$(dirname "$HS")"
case "$*" in
    *PHP_MAJOR_VERSION*) printf '8.2'; exit 0 ;;
    *version_compare*) exit 0 ;;
    *getIdByUsername*)
        echo "php admin-password-set" >> "$HS/calls.log"
        if [[ -z "${KB_ADMIN_PASSWORD:-}" ]]; then
            echo "mock-php: KB_ADMIN_PASSWORD leer" >&2; exit 1
        fi
        echo "admin password updated"
        exit 0 ;;
    *"-m"*)
        printf '%s\n' gd mbstring openssl json hash ctype session filter xml SimpleXML dom pdo_sqlite pdo curl zip opcache
        exit 0 ;;
    *"-v"*)
        echo "PHP 8.2.10 (cli) (mock)"
        exit 0 ;;
    *db:migrate*)
        echo "php cli db:migrate" >> "$HS/calls.log"
        mkdir -p "$MK/var/lib/kanboard/data"
        touch "$MK/var/lib/kanboard/data/db.sqlite"
        echo "db migrated"
        exit 0 ;;
esac
echo "php $*" >> "$HS/calls.log"
exit 0
EOF

cat > "$MK/mock-runuser" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
log_args="$(printf '%s ' "$@" | sed -E 's/KB_ADMIN_PASSWORD=[^ ]*/KB_ADMIN_PASSWORD=***/g')"
echo "runuser ${log_args% }" >> "$HS/calls.log"
while (($#)); do
    case "$1" in
        -u) shift 2 ;;
        --) shift; break ;;
        *) break ;;
    esac
done
exec "$@"
EOF

cat > "$MK/mock-chown" <<'EOF'
#!/usr/bin/env bash
set -u
echo "chown $*" >> "${HARNESS_STATE:?}/calls.log"
exit 0
EOF

cat > "$MK/mock-timedatectl" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF

cat > "$MK/mock-ip" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
if [[ -f "$HS/no_ip" ]]; then exit 0; fi
IP=$(/bin/cat "$HS/ct_ip" 2>/dev/null || echo "10.120.5.42")
if [[ "$*" == *"-o"* ]]; then
    printf '2: eth0    inet %s/24 scope global eth0\n' "$IP"
else
    printf '2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq state UP group default qlen 1000\n'
    printf '    inet %s/24 scope global eth0\n' "$IP"
fi
exit 0
EOF

cat > "$MK/mock-getent" <<'EOF'
#!/usr/bin/env bash
set -u
HS="${HARNESS_STATE:?}"
[[ -f "$HS/dns_fail" ]] && exit 2
exit 0
EOF

chmod +x "$MK"/mock-* 2>/dev/null

# ── Zustands-Helfer ─────────────────────────────────────────────────────────
reset_state() {
    rm -rf "$HS" "${MK:?}/etc" "${MK:?}/var" "${MK:?}/usr" "${MK:?}/root" "${MK:?}/tmp" "${MK:?}/opt" "${MK:?}/run"
    mkdir -p "$HS" "$HS/templates" "$HS/svc" "$MK/etc/systemd/system" "$MK/var/log" \
             "$MK/root" "$MK/tmp" "$MK/usr/local/bin" "$MK/var/lib" "$MK/opt" "$MK/run"
    echo "$CT_IP" > "$HS/ct_ip"
    : > "$HS/ct_list"
    echo "x86_64" > "$HS/host_arch"
    echo "$MOCK_VERSION" > "$HS/mock_version"
    echo "200" > "$HS/nextid"
}

NGINX_SITE="$MK/etc/nginx/sites-available/kanboard.conf"
NGINX_LINK="$MK/etc/nginx/sites-enabled/kanboard.conf"
META_FILE="$MK/etc/kanboard/kanboard.env"
APP_DIR="$MK/var/www/kanboard"
DATA_DIR="$MK/var/lib/kanboard/data"
PHP_INI_FPM="$MK/etc/php/8.2/fpm/conf.d/99-kanboard.ini"
PHP_INI_CLI="$MK/etc/php/8.2/cli/conf.d/99-kanboard.ini"
CRON_SVC="$MK/etc/systemd/system/kanboard-cron.service"
CRON_TIMER="$MK/etc/systemd/system/kanboard-cron.timer"

seed_ct() { # laufender CT mit minimaler Kanboard-Seed-Installation
    reset_state
    echo "200 running kanboard" > "$HS/ct_list"
    echo "running" > "$HS/ct_200.status"
    echo "kanboard" > "$HS/ct_200.hostname"
    cat > "$HS/ct_200.create" <<'EOF'
TEMPLATE=local:vztmpl/debian-13-standard_13.2-1_amd64.tar.zst
ARGS=--hostname kanboard --cores 1 --memory 1024 --swap 512 --rootfs local-lvm:4 --net0 name=eth0,bridge=vmbr0,ip=dhcp --unprivileged 1 --features nesting=1,keyctl=1 --onboot 1 --start 1 --description Kanboard
EOF
    mkdir -p "$MK/etc/kanboard" "$MK/etc/systemd/system" "$MK/var/lib/kanboard/data" "$MK/var/www/kanboard" "$MK/root" "$MK/tmp"
    cat > "$META_FILE" <<EOF
KANBOARD_VERSION=v1.2.59
KANBOARD_PORT=8080
KANBOARD_PHP_SERVICE=php8.2-fpm
KANBOARD_ADMIN_USER=admin
KANBOARD_DATA_DIR=$DATA_DIR
KANBOARD_HOSTNAME=kanboard
KANBOARD_MODERN_UI=1
EOF
    touch "$HS/svc/nginx" "$HS/svc/php8.2-fpm"
}

# ── Runner ──────────────────────────────────────────────────────────────────
run_installer() {
    ( unshare -rm env -i PATH="$HOSTBIN:/usr/sbin:/usr/bin:/sbin:/bin" \
        HARNESS_STATE="$HS" HOME=/root TERM=dumb LANG=C.UTF-8 \
        bash "$SCRIPT" "$@" > "$CUR_DIR/out.log" 2>&1 )
    echo $?
}
run_installer_stdin() {
    local input="$1"; shift
    ( printf '%b' "$input" | unshare -rm env -i PATH="$HOSTBIN:/usr/sbin:/usr/bin:/sbin:/bin" \
        HARNESS_STATE="$HS" HOME=/root TERM=dumb LANG=C.UTF-8 \
        bash "$SCRIPT" "$@" > "$CUR_DIR/out.log" 2>&1 )
    echo $?
}
run_installer_bash_c() { # ECHTES bash -c-Muster: erste Option wird als $0 geliefert
    ( unshare -rm env -i PATH="$HOSTBIN:/usr/sbin:/usr/bin:/sbin:/bin" \
        HARNESS_STATE="$HS" HOME=/root TERM=dumb LANG=C.UTF-8 \
        bash -c "$(cat "$SCRIPT")" "$@" > "$CUR_DIR/out.log" 2>&1 )
    echo $?
}
dump_fail() {
    if [[ "${HARNESS_VERBOSE:-0}" == "1" && -s "$CUR_DIR/out.log" ]]; then
        echo "      ── out.log ──"
        sed 's/^/      | /' "$CUR_DIR/out.log" | tail -n 40
    fi
}

echo "════════════════════════════════════════════════════════════"
echo " 🧪 Kanboard-Proxmox Harness – $(date +%H:%M:%S)"
echo "════════════════════════════════════════════════════════════"

# ════════════════ A. Argumente & Validierung ════════════════
t "--help"
reset_state
ec=$(run_installer --help); assert_exit 0 "$ec"
assert_out "Kanboard-Installer für Proxmox VE"
assert_out "--update"
assert_out "--uninstall"
assert_out "--status"
assert_out "--admin-password"
assert_out "--non-interactive"

t "Unbekannte Option"
reset_state
ec=$(run_installer --schnulli); assert_exit 1 "$ec"
assert_out "Unbekannte Option: --schnulli"

t "Option ohne Wert"
reset_state
ec=$(run_installer --id); assert_exit 1 "$ec"
assert_out "Option --id braucht einen Wert"

t "Ungültiger Port"
reset_state
ec=$(run_installer --non-interactive --port abc); assert_exit 1 "$ec"
assert_out "--port muss zwischen 1 und 65535"
ec=$(run_installer --non-interactive --port 70000); assert_exit 1 "$ec"

t "Ungültige CPU/RAM/Disk-Werte"
reset_state
ec=$(run_installer --non-interactive --cores 0); assert_exit 1 "$ec"
assert_out "--cores muss eine Zahl zwischen 1 und 64"
ec=$(run_installer --non-interactive --memory 64); assert_exit 1 "$ec"
assert_out "--memory muss zwischen 256 und 65536 MB"
ec=$(run_installer --non-interactive --disk 0); assert_exit 1 "$ec"
assert_out "--disk muss zwischen 1 und 1024 GB"

t "Admin-Passwort zu kurz / Zeilenumbruch"
reset_state
ec=$(run_installer --non-interactive --admin-password kurz); assert_exit 1 "$ec"
assert_out "--admin-password muss mindestens 8 Zeichen"

t "Ungültige CIDR / IP ohne Gateway / Gateway ohne IP"
reset_state
ec=$(run_installer --non-interactive --ip 192.168.1.50/24); assert_exit 1 "$ec"
assert_out "--ip erfordert auch --gateway"
ec=$(run_installer --non-interactive --gateway 192.168.1.1); assert_exit 1 "$ec"
assert_out "--gateway wurde ohne --ip angegeben"
ec=$(run_installer --non-interactive --ip 999.1.1.1/24 --gateway 192.168.1.1); assert_exit 1 "$ec"
assert_out "keine gültige IPv4-CIDR"

t "Ungültige Version"
reset_state
ec=$(run_installer --non-interactive --version foo); assert_exit 1 "$ec"
assert_out "--version 'foo' ungültig"

t "Mehrere Aktionen"
reset_state
ec=$(run_installer --update --uninstall); assert_exit 1 "$ec"
assert_out "nur eine Aktion"

t "CTID nicht numerisch"
reset_state
ec=$(run_installer --non-interactive --id abc); assert_exit 1 "$ec"
assert_out "CTID muss numerisch sein"

t "Belegte CTID"
reset_state
seed_ct
ec=$(run_installer --non-interactive --id 200); assert_exit 1 "$ec"
assert_out "existiert bereits"
assert_no_calls "pct create"

# ════════════════ B. Installation (Defaults, HTTP) ════════════════
t "Installation Defaults"
reset_state
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "Kanboard – Proxmox-Installer"
assert_out "Storage automatisch gewählt: local-lvm (Thin-Pool)"
assert_out "Template: local:vztmpl/debian-13-standard_13.2-1_amd64.tar.zst"
assert_out "Aktuelle Upstream-Version: v1.2.59"
assert_out "Release v1.2.59 geladen und geprüft"
assert_out "Kanboard läuft (Healthcheck /healthcheck.php)"
assert_out "Service nginx ist aktiv"
assert_out "Service php8.2-fpm ist aktiv"
assert_out "Web-UI antwortet (http://10.120.5.42:8080/healthcheck.php)"
assert_out "Kanboard v1.2.59 ist bereit!"
assert_out "http://10.120.5.42:8080/"
assert_out "ModernUI-Plugin installiert (/modern)"
assert_out "ModernUI antwortet unter /modern"
assert_out "Moderne UI     : http://10.120.5.42:8080/modern"
assert_out "Klassische UI  : http://10.120.5.42:8080/dashboard"
assert_out "Admin-Login    : admin"
assert_oregex "Admin-Passwort : .{12,}"
assert_out "Root-PW        : "
assert_fcontains "$HS/ct_200.create" "hostname kanboard"
assert_fcontains "$HS/ct_200.create" "--cores 1"
assert_fcontains "$HS/ct_200.create" "--memory 1024"
assert_fcontains "$HS/ct_200.create" "--swap 512"
assert_fcontains "$HS/ct_200.create" "--rootfs local-lvm:4"
assert_fcontains "$HS/ct_200.create" "--net0 name=eth0,bridge=vmbr0,ip=dhcp"
assert_fcontains "$HS/ct_200.create" "--unprivileged 1"
assert_fcontains "$HS/ct_200.create" "--features nesting=1,keyctl=1"
assert_fcontains "$HS/ct_200.create" "--onboot 1"
assert_fcontains "$HS/ct_200.create" "--start 1"
assert_fcontains "$HS/ct_200.create" "--description Kanboard"
assert_fcontains "$HS/ct_200.create" "--password"
assert_calls 1 "pveam download local debian-13-standard_13.2-1_amd64.tar.zst"
assert_calls 1 "archive/refs/tags/v1.2.59.tar.gz"
assert_calls 1 "archive/refs/heads/main.tar.gz"
assert_calls 1 "http://10.120.5.42:8080/healthcheck.php"
assert_calls 1 "http://127.0.0.1:8080/modern"
assert_calls 1 "systemctl enable php8.2-fpm"
assert_calls 1 "systemctl restart php8.2-fpm"
assert_calls 1 "systemctl enable nginx"
assert_calls 1 "systemctl restart nginx"
assert_calls 1 "systemctl enable kanboard-cron.timer"
assert_calls 1 "php cli db:migrate"
assert_calls 1 "php admin-password-set"
assert_calls 1 "KB_ADMIN_PASSWORD=***"
assert_file "$APP_DIR/app/common.php"
assert_file "$APP_DIR/vendor/autoload.php"
assert_file "$APP_DIR/cli"
assert_file "$APP_DIR/healthcheck.php"
assert_file "$APP_DIR/plugins/ModernUI/Plugin.php"
assert_fcontains "$APP_DIR/plugins/ModernUI/Plugin.php" "mock ModernUI plugin"
assert_file "$APP_DIR/plugins/ModernUI/Controller/ModernController.php"
assert_file "$APP_DIR/plugins/ModernUI/Controller/ModernApiController.php"
assert_file "$APP_DIR/plugins/ModernUI/Assets/app.js"
assert_fcontains "$APP_DIR/plugins/ModernUI/Assets/app.js" "mock ModernUI app.js"
assert_file "$APP_DIR/plugins/ModernUI/Assets/app.css"
assert_file "$APP_DIR/plugins/ModernUI/Assets/assets/font.woff2"
if [[ -L "$APP_DIR/data" && "$(readlink "$APP_DIR/data")" == "$DATA_DIR" ]]; then
    pass "data/ ist Symlink auf persistentes Verzeichnis"
else
    fail "data/ ist kein korrekter Symlink auf $DATA_DIR"
fi
assert_file "$DATA_DIR/config.php"
assert_fcontains "$DATA_DIR/config.php" "ENABLE_URL_REWRITE"
assert_fcontains "$DATA_DIR/config.php" "true"
assert_file "$DATA_DIR/db.sqlite"
assert_file "$NGINX_SITE"
assert_file "$NGINX_LINK"
assert_no_file "$MK/etc/nginx/sites-enabled/default"
assert_fcontains "$NGINX_SITE" "listen 8080 default_server;"
assert_fcontains "$NGINX_SITE" "root $APP_DIR;"
assert_fcontains "$NGINX_SITE" "fastcgi_pass unix:$MK/run/php/php8.2-fpm.sock;"
assert_fcontains "$NGINX_SITE" "location ~ ^/(index|jsonrpc|healthcheck)\.php(/|$)"
assert_fcontains "$NGINX_SITE" "location ~ ^/(app|libs|vendor|data)/ { return 404; }"
assert_fcontains "$NGINX_SITE" "client_max_body_size 32M;"
assert_fcontains "$NGINX_SITE" "location ~ /\. { return 404; }"
assert_fcontains "$NGINX_SITE" "location = / {"
assert_fcontains "$NGINX_SITE" "return 302 /modern;"
assert_fcontains "$NGINX_SITE" "location = /modern/ {"
assert_file "$PHP_INI_FPM"
assert_fcontains "$PHP_INI_FPM" "date.timezone = Europe/Berlin"
assert_fcontains "$PHP_INI_FPM" "upload_max_filesize = 32M"
assert_fcontains "$PHP_INI_FPM" "expose_php = Off"
assert_file "$PHP_INI_CLI"
assert_file "$CRON_SVC"
assert_fcontains "$CRON_SVC" "ExecStart=/usr/bin/php $APP_DIR/cli cronjob"
assert_fcontains "$CRON_SVC" "User=www-data"
assert_file "$CRON_TIMER"
assert_fcontains "$CRON_TIMER" "OnCalendar=*-*-* 03:15:00"
assert_fcontains "$CRON_TIMER" "Unit=kanboard-cron.service"
assert_file "$META_FILE"
assert_fcontains "$META_FILE" "KANBOARD_VERSION=v1.2.59"
assert_fcontains "$META_FILE" "KANBOARD_PORT=8080"
assert_fcontains "$META_FILE" "KANBOARD_PHP_SERVICE=php8.2-fpm"
assert_fcontains "$META_FILE" "KANBOARD_DATA_DIR=$DATA_DIR"
assert_fcontains "$META_FILE" "KANBOARD_MODERN_UI=1"
[[ -f "$CRON_SVC" && -f "$CRON_TIMER" ]] && pass "systemd-Timer-Dateien vorhanden" || fail "systemd-Timer-Dateien fehlen"
dump_fail

# ════════════════ C. Installation mit expliziten Flags ════════════════
t "Installation mit Flags (ID, Hostname, Port, statische IP, Passwörter, Version)"
reset_state
ec=$(run_installer --non-interactive --id 205 --hostname myboard --cores 2 --memory 2048 \
    --swap 1024 --disk 8 --port 9090 --storage local --ip 10.0.0.5/24 --gateway 10.0.0.1 \
    --password secretpw --admin-password MyBoardPass123 --version v1.2.50); assert_exit 0 "$ec"
assert_out "Version (gepinnt): v1.2.50"
assert_no_out "Aktuelle Upstream-Version"
assert_calls 1 "archive/refs/tags/v1.2.50.tar.gz"
assert_fcontains "$HS/ct_205.create" "hostname myboard"
assert_fcontains "$HS/ct_205.create" "--cores 2"
assert_fcontains "$HS/ct_205.create" "--memory 2048"
assert_fcontains "$HS/ct_205.create" "--swap 1024"
assert_fcontains "$HS/ct_205.create" "--rootfs local:8"
assert_fcontains "$HS/ct_205.create" "ip=10.0.0.5/24,gw=10.0.0.1"
assert_fcontains "$HS/ct_205.create" "--nameserver"
assert_fcontains "$HS/ct_205.create" "--password secretpw"
assert_fcontains "$NGINX_SITE" "listen 9090 default_server;"
assert_fcontains "$META_FILE" "KANBOARD_PORT=9090"
assert_fcontains "$META_FILE" "KANBOARD_VERSION=v1.2.50"
assert_out "http://10.120.5.42:9090/"
assert_out "Admin-Passwort : MyBoardPass123"
assert_out "Root-PW        : secretpw"
assert_out "2 vCPU, 2048 MB RAM, 8 GB Disk (local)"

t "Installation mit --opt=value-Syntax"
reset_state
ec=$(run_installer --non-interactive --ctid=206 --port=9100 --memory=512); assert_exit 0 "$ec"
assert_fcontains "$HS/ct_206.create" "--memory 512"
assert_fcontains "$NGINX_SITE" "listen 9100 default_server;"

t "API-Fehler → Redirect-Fallback liefert Version"
reset_state
touch "$HS/version_api_fail"
echo "v1.2.60" > "$HS/mock_version"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "Aktuelle Upstream-Version: v1.2.60"
assert_calls 1 "archive/refs/tags/v1.2.60.tar.gz"
assert_out "Kanboard v1.2.60 ist bereit!"

t "API- und Redirect-Fehler → feste Fallback-Version"
reset_state
touch "$HS/version_api_fail" "$HS/version_redirect_fail"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "nutze Fallback v1.2.59"
assert_calls 1 "archive/refs/tags/v1.2.59.tar.gz"

t "ARM64-Architektur"
reset_state
echo "aarch64" > "$HS/host_arch"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "Template: local:vztmpl/debian-13-standard_13.6-1_arm64.tar.zst"
assert_calls 1 "pveam download local debian-13-standard_13.6-1_arm64.tar.zst"

t "Storage explizit / kein Thin-Pool / Thin-Pool zu voll / unbekannter Storage"
reset_state
ec=$(run_installer --non-interactive --storage local); assert_exit 0 "$ec"
assert_fcontains "$HS/ct_200.create" "--rootfs local:4"
reset_state
touch "$HS/no_thin"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "Kein Thin-Pool verfügbar"
assert_fcontains "$HS/ct_200.create" "--rootfs local:4"
reset_state
touch "$HS/thin_full"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "Thin-Pool 'local-lvm' hat zu wenig freien Platz"
assert_fcontains "$HS/ct_200.create" "--rootfs local:4"
reset_state
ec=$(run_installer --non-interactive --storage gibtsnicht); assert_exit 1 "$ec"
assert_out "existiert nicht oder unterstützt kein rootdir"

# ════════════════ D. Fehler im Container ════════════════
t "Download-Fehler bricht ab"
reset_state
touch "$HS/download_fail"
ec=$(run_installer --non-interactive); assert_exit 1 "$ec"
assert_out "Download fehlgeschlagen"
assert_out "Setup-Fehler"
assert_out "FEHLER"
assert_out "Phase     : Setup im Container"
assert_no_calls "systemctl restart nginx"

t "nginx-Konfigtest schlägt fehl"
reset_state
touch "$HS/fail_nginx_test"
ec=$(run_installer --non-interactive); assert_exit 1 "$ec"
assert_out "nginx-Konfiguration ungültig"
assert_no_calls "systemctl restart nginx"

t "Healthcheck schlägt fehl"
reset_state
touch "$HS/fail_health"
ec=$(run_installer --non-interactive); assert_exit 1 "$ec"
assert_out "Kanboard antwortet nicht"
assert_out "FEHLER"

t "Kein DNS im Container"
reset_state
touch "$HS/dns_fail"
ec=$(run_installer --non-interactive); assert_exit 1 "$ec"
assert_out "Kein DNS im Container"
assert_no_calls "setup-inner.sh"

t "Keine IPv4-Adresse"
reset_state
touch "$HS/no_ip"
ec=$(run_installer --non-interactive); assert_exit 1 "$ec"
assert_out "keine IPv4-Adresse erhalten"

# ════════════════ E. Update ════════════════
t "Update (Auto-Erkennung per Hostname, Port/Plugins/config/Daten bleiben)"
reset_state
ec=$(run_installer --non-interactive --id 215 --port 8099 --admin-password InitialPass123); assert_exit 0 "$ec"
assert_fcontains "$META_FILE" "KANBOARD_PORT=8099"
mkdir -p "$APP_DIR/plugins/myplugin"
echo "<?php // custom" > "$APP_DIR/plugins/myplugin/plugin.php"
echo "// stale" > "$APP_DIR/plugins/ModernUI/stale.txt"
echo "// old modern" > "$APP_DIR/plugins/ModernUI/Assets/app.js"
echo "// marker-config" >> "$DATA_DIR/config.php"
echo "db-marker" > "$DATA_DIR/db.sqlite"
: > "$HS/calls.log"
ec=$(run_installer --update); assert_exit 0 "$ec"
assert_out "Update abgeschlossen"
assert_out "Kanboard v1.2.59 ist bereit!"
assert_out "http://10.120.5.42:8099/"
assert_out "ModernUI-Plugin installiert (/modern)"
assert_out "Admin-Passwort : unverändert"
assert_no_out "Admin-Passwort : InitialPass123"
assert_no_calls "pct create"
assert_calls 1 "archive/refs/tags/v1.2.59.tar.gz"
assert_calls 1 "archive/refs/heads/main.tar.gz"
assert_calls 1 "php cli db:migrate"
assert_no_calls "php admin-password-set"
assert_file "$APP_DIR/plugins/myplugin/plugin.php"
assert_fcontains "$APP_DIR/plugins/myplugin/plugin.php" "custom"
assert_file "$APP_DIR/plugins/ModernUI/Plugin.php"
assert_no_file "$APP_DIR/plugins/ModernUI/stale.txt"
assert_fcontains "$APP_DIR/plugins/ModernUI/Assets/app.js" "mock ModernUI app.js"
assert_fcontains "$NGINX_SITE" "return 302 /modern;"
assert_fcontains "$DATA_DIR/config.php" "// marker-config"
assert_fcontains "$DATA_DIR/db.sqlite" "db-marker"
assert_fcontains "$NGINX_SITE" "listen 8099 default_server;"
assert_fcontains "$META_FILE" "KANBOARD_PORT=8099"
assert_fcontains "$META_FILE" "KANBOARD_MODERN_UI=1"

t "Update mit Admin-Passwort-Reset"
reset_state
ec=$(run_installer --non-interactive --id 216 --admin-password InitialPass123); assert_exit 0 "$ec"
: > "$HS/calls.log"
ec=$(run_installer --update --id 216 --admin-password ResetPass999); assert_exit 0 "$ec"
assert_out "Admin-Passwort : ResetPass999"
assert_calls 1 "php admin-password-set"
assert_calls 1 "KB_ADMIN_PASSWORD=***"

t "Update startet gestoppten Container"
reset_state
ec=$(run_installer --non-interactive --id 217 --admin-password InitialPass123); assert_exit 0 "$ec"
echo "stopped" > "$HS/ct_217.status"
sed -i "s|^217 .*|217 stopped kanboard|" "$HS/ct_list"
: > "$HS/calls.log"
ec=$(run_installer --update --id 217); assert_exit 0 "$ec"
assert_calls 1 "pct start 217"
assert_calls 1 "systemctl restart nginx"

t "Update ohne vorhandenen Container"
reset_state
ec=$(run_installer --update --non-interactive); assert_exit 1 "$ec"
assert_out "Kein Container mit Hostname 'kanboard' gefunden"
ec=$(run_installer --update --id 299); assert_exit 1 "$ec"
assert_out "Container 299 existiert nicht"

t "ModernUI-Download scheitert → klassische Oberfläche ohne Redirect"
reset_state
touch "$HS/modern_fail"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "ModernUI-Plugin konnte nicht geladen werden"
assert_no_out "ModernUI-Plugin installiert"
assert_out "Kanboard v1.2.59 ist bereit!"
assert_out "Klassische UI  : http://10.120.5.42:8080/dashboard"
assert_no_out "Moderne UI     :"
assert_no_file "$APP_DIR/plugins/ModernUI/Plugin.php"
assert_no_fcontains "$NGINX_SITE" "return 302 /modern;"
assert_no_fcontains "$NGINX_SITE" "location = /modern/ {"
assert_no_fcontains "$NGINX_SITE" "MODERN_START"
assert_fcontains "$META_FILE" "KANBOARD_MODERN_UI=0"
assert_out "Service nginx ist aktiv"

t "ModernUI-Tarball unvollständig → Warnung & klassische Oberfläche"
reset_state
touch "$HS/modern_incomplete"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "ModernUI-Plugin-Tarball unvollständig"
assert_no_out "ModernUI-Plugin installiert"
assert_no_file "$APP_DIR/plugins/ModernUI/Plugin.php"
assert_no_fcontains "$NGINX_SITE" "return 302 /modern;"
assert_fcontains "$META_FILE" "KANBOARD_MODERN_UI=0"

t "ModernUI antwortet nicht (/modern) → Redirect wird deaktiviert"
reset_state
touch "$HS/modern_http_fail"
ec=$(run_installer --non-interactive); assert_exit 0 "$ec"
assert_out "ModernUI-Plugin installiert (/modern)"
assert_out "ModernUI antwortet nicht – Root-Redirect wird deaktiviert"
assert_file "$APP_DIR/plugins/ModernUI/Plugin.php"
assert_no_fcontains "$NGINX_SITE" "return 302 /modern;"
assert_no_fcontains "$NGINX_SITE" "MODERN_START"
assert_fcontains "$META_FILE" "KANBOARD_MODERN_UI=0"
assert_out "Kanboard v1.2.59 ist bereit!"
assert_no_out "Moderne UI     :"
assert_calls 1 "systemctl reload nginx"

t "Update mit ModernUI-Download-Fehler → vorhandene Plugin-Version bleibt aktiv"
reset_state
ec=$(run_installer --non-interactive --id 218 --admin-password InitialPass123); assert_exit 0 "$ec"
echo "// keep-me" > "$APP_DIR/plugins/ModernUI/Assets/app.js"
touch "$HS/modern_fail"
: > "$HS/calls.log"
ec=$(run_installer --update --id 218); assert_exit 0 "$ec"
assert_out "ModernUI: vorhandene Plugin-Version wird weiterverwendet"
assert_file "$APP_DIR/plugins/ModernUI/Plugin.php"
assert_fcontains "$APP_DIR/plugins/ModernUI/Assets/app.js" "keep-me"
assert_fcontains "$NGINX_SITE" "return 302 /modern;"
assert_fcontains "$META_FILE" "KANBOARD_MODERN_UI=1"
assert_out "Moderne UI     : http://10.120.5.42:8080/modern"

# ════════════════ F. Status ════════════════
t "Status (laufend)"
reset_state
seed_ct
ec=$(run_installer --status --id 200); assert_exit 0 "$ec"
assert_out "Kanboard – Status (CT 200)"
assert_out "Zustand   : running"
assert_out "Version   : v1.2.59"
assert_out "URL       : http://10.120.5.42:8080/"
assert_out "ModernUI  : aktiv (http://10.120.5.42:8080/modern)"
assert_out "nginx     : active"
assert_out "PHP-FPM   : active (php8.2-fpm)"

t "Status (gestoppt)"
reset_state
seed_ct
echo "stopped" > "$HS/ct_200.status"
ec=$(run_installer --status --id 200); assert_exit 0 "$ec"
assert_out "Zustand   : stopped"
assert_out "Container ist gestoppt"

t "Status ohne Container"
reset_state
ec=$(run_installer --status --id 200); assert_exit 1 "$ec"
assert_out "existiert nicht"

# ════════════════ G. Uninstall ════════════════
t "Uninstall verlangt Bestätigung in --non-interactive"
reset_state
seed_ct
ec=$(run_installer --uninstall --id 200 --non-interactive); assert_exit 1 "$ec"
assert_out "benötigt in --non-interactive eine Bestätigung via --yes"
assert_no_calls "pct destroy"

t "Uninstall mit --yes"
reset_state
seed_ct
ec=$(run_installer --uninstall --id 200 --non-interactive --yes); assert_exit 0 "$ec"
assert_out "Container 200 wurde gelöscht"
assert_calls 1 "pct stop 200"
assert_calls 1 "pct destroy 200 --purge"
[[ ! -s "$HS/ct_list" ]] && pass "CT aus Liste entfernt" || fail "CT noch in Liste"

# ════════════════ H. Interaktive Installation ════════════════
t "Interaktive Installation (stdin-Antworten)"
reset_state
ec=$(run_installer_stdin '207\n\n2\n1024\n6\n9091\nj\n\n\n\n'); assert_exit 0 "$ec"
assert_out "Kanboard v1.2.59 ist bereit!"
assert_fcontains "$HS/ct_207.create" "--cores 2"
assert_fcontains "$HS/ct_207.create" "--memory 1024"
assert_fcontains "$HS/ct_207.create" "--rootfs local-lvm:6"
assert_fcontains "$HS/ct_207.create" "hostname kanboard"
assert_fcontains "$NGINX_SITE" "listen 9091 default_server;"
dump_fail

# ════════════════ I. bash -c-Muster (One-Liner mit angehängten Optionen) ════════════════
t "bash -c-Muster: --status landet als \$0"
reset_state
seed_ct
ec=$(run_installer_bash_c --status --id 200); assert_exit 0 "$ec"
assert_out "Kanboard – Status (CT 200)"
assert_out "Zustand   : running"

t "bash -c-Muster: Installation mit angehängten Optionen"
reset_state
ec=$(run_installer_bash_c --non-interactive --id 230 --port 9092); assert_exit 0 "$ec"
assert_out "Kanboard v1.2.59 ist bereit!"
assert_fcontains "$HS/ct_230.create" "hostname kanboard"
assert_fcontains "$NGINX_SITE" "listen 9092 default_server;"
assert_out "http://10.120.5.42:9092/"
: > "$HS/calls.log"
ec=$(run_installer_bash_c --update --id 230); assert_exit 0 "$ec"
assert_out "Update abgeschlossen"
assert_no_calls "pct create"
dump_fail

echo
echo "════════════════════════════════════════════════════════════"
echo " Ergebnis: $PASSED bestanden, $FAILED fehlgeschlagen"
echo "════════════════════════════════════════════════════════════"
((FAILED == 0))
