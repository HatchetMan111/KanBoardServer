# 🗂️ KanBoardServer

One-Click-Installer für [Kanboard](https://github.com/kanboard/kanboard) (`kanboard/kanboard`, MIT-Lizenz): ein schlankes, selbstgehostetes Kanban-Board mit PHP, nginx und SQLite – als unprivilegierter LXC-Container auf Proxmox VE. **Inklusive ModernUI:** einer modernen React-Oberfläche unter `/modern`, die die klassische Kanboard-UI ergänzt.

Repo: `HatchetMan111/KanBoardServer` · Installer v1.1.0 · Kanboard `v1.2.59` · ModernUI `1.0.0`

Kein Docker, kein Composer-Build, kein Node auf dem Server: Der Installer lädt das offizielle Kanboard-Release-Tarball, entpackt es nach `/var/www/kanboard` und richtet nginx + PHP-FPM ein. Das ModernUI-Plugin kommt vorkompiliert aus diesem Repo dazu. SQLite-Datenbank, Uploads und `config.php` liegen persistent unter `/var/lib/kanboard/data` und überleben Updates.

## Installation

Auf dem Proxmox-Host als root:

```bash
bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/KanBoardServer/main/install/kanboard.sh)"
```

Mit Optionen (direkt hinter dem schließenden Anführungszeichen):

```bash
bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/KanBoardServer/main/install/kanboard.sh)" --id 215 --port 8080 --memory 1024
```

Der Installer fragt interaktiv nach ID, Hostname, CPU, RAM, Disk, Port, Unprivileged, optionaler statischer IP, Root-Passwort und Admin-Passwort (Defaults in eckigen Klammern). Komplett ohne Rückfragen:

```bash
CTID=215 CPU=1 RAM=1024 DISK=4 bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/KanBoardServer/main/install/kanboard.sh)" --non-interactive
```

Nach der Installation ist die moderne Oberfläche die Startseite:

- `http://<CT-IP>:<Port>/` → leitet auf `/modern` um
- `http://<CT-IP>:<Port>/modern` → ModernUI (Login mit dem Kanboard-Konto)
- `http://<CT-IP>:<Port>/dashboard` → klassische Kanboard-Oberfläche (jederzeit erreichbar, u. a. für Admin-Einstellungen oder Plugins)

## ✨ ModernUI – die moderne Oberfläche

ModernUI ist ein Kanboard-Plugin (`plugin/ModernUI`) mit einer React/Vite-Single-Page-App. Es nutzt die Kanboard-Session, die Kanboard-Benutzer und -Rollen (Admin, Projektmanager, Mitglied) sowie serverseitige CSRF-Tokens – es gibt keine separate Anmeldung und keine zweite Datenbank.

**Was die UI kann:**

- **Login:** Eigenständige, zweigeteilte Login-Seite mit Show-Passwort, Fehlermeldungen und Theme-Umschalter; Anmeldung über das bestehende Kanboard-Konto.
- **Dashboard:** Begrüßung, Kennzahlen (offene Aufgaben, Projekte, überfällig, meine Aufgaben), Projektkarten mit Fortschrittsbalken und „Meine Aufgaben“-Liste; Suche über Projekte und eigene Aufgaben.
- **Board:** Drag & Drop zwischen Spalten und Swimlanes (mit Einfüge-Indikator und optimistischem Update), Schnell-Anlegen direkt in der Spalte (`Enter`), Spalten-Menü (umbenennen, WIP-Limit, löschen, hinzufügen), Filter (Alle / Meine / Überfällig), Suche, Umschalter Board/Liste, Karten mit Kategorie, Tags, Fälligkeit, Kommentar-/Teilaufgaben-Zählern, Farbe und Avatar.
- **Aufgaben-Drawer:** Auto-Speichern für Titel und Beschreibung (Markdown mit Vorschau), Zuständig, Fälligkeit, Spalte/Swimlane verschieben, Kategorie, Status „Als erledigt markieren“ / „Wieder öffnen“, Farbe, Tags, Teilaufgaben mit Fortschritt, Kommentare (Markdown) sowie Löschen mit Bestätigung.
- **Projekte anlegen:** Modal mit Name, Kürzel-Vorschlag, Beschreibung, optional privatem Projekt und automatisch auf Deutsch angelegten Standardspalten (Backlog, Bereit, In Arbeit, Erledigt).
- **Design & Bedienung:** Warmes Amber/Ink-Design mit Inter Variable, Heller & Dunkler Modus (System-/LocalStorage), responsives Layout (Off-Canvas-Sidebar und horizontales Board auf Mobilgeräten), Tastenkürzel `/` für Suche und `Esc` zum Schließen von Drawer/Dialogen.

**Sicherheit:** Die SPA läuft in derselben Kanboard-Session. Schreibende API-Aufrufe benötigen den reusable CSRF-Token (`X-CSRF-Token`); jede Aktion prüft serverseitig Projektzugriff und Projektrolle (z. B. Spalten nur für Manager, Löschen nur mit Berechtigung). Die HTML-Shell setzt eine CSP mit Nonce, `nosniff` und `Referrer-Policy`.

**Architektur:**

```
plugin/ModernUI/
├── Plugin.php                       # Routen /modern, /modern/login, /modern/logout, /modern/api + ACL
├── Controller/ModernController.php  # HTML-Shell, Login/Logout (Kanboard-Authentifizierung)
├── Controller/ModernApiController.php # JSON-API (bootstrap, project, task, column, subtask, comment, …)
└── Assets/                          # vorkompiliertes React/Vite-Bundle (app.js, app.css, Inter-Fonts)
ui/                                  # React-Quellcode (Vite) – Node wird nur zum Bauen gebraucht
```

## Was das Script tut

1. Prüft `pveam`-Templates (Debian 13, Fallback Debian 12) **passend zur Host-Architektur** (`amd64`/`arm64`) und lädt es in `local`.
2. Wählt den Storage automatisch: Thin-Pool (`lvmthin`/`zfs`/`btrfs`) bevorzugt, aber nur wenn dort mindestens `Disk + 1 GB` Puffer frei sind; sonst `dir`/`lvm`-Storage (z. B. `local`). Alternativ `--storage`.
3. Ermittelt das aktuelle Upstream-Release über die GitHub-API (`kanboard/kanboard`, Fallback `v1.2.59`) – oder nutzt `--version`.
4. Erstellt unprivilegierten LXC (`--unprivileged 1`, `nesting=1,keyctl=1`, `onboot=1`, `start=1`).
5. Installiert im CT `nginx`, `php-fpm`/`php-cli` und die Kanboard-Extensions (`sqlite3`, `mbstring`, `xml`, `gd`, `opcache`, `curl`, `zip`) – ohne Composer, ohne Node.
6. Legt `/var/lib/kanboard/data` (persistent, `www-data`, 0750) und `config.php` (`ENABLE_URL_REWRITE=true`) an; `data/` im App-Verzeichnis wird Symlink dorthin.
7. Lädt das offizielle Release-Tarball `https://github.com/kanboard/kanboard/archive/refs/tags/<version>.tar.gz`, prüft den Inhalt (`app/common.php`, `cli`, `healthcheck.php`, `vendor/autoload.php`) und tauscht `/var/www/kanboard` atomar aus. Bei Updates bleiben `plugins/`, `config.php` und die Datenbank erhalten.
8. Lädt das ModernUI-Tarball aus diesem Repo (`https://github.com/HatchetMan111/KanBoardServer/archive/refs/heads/main.tar.gz`), prüft `Plugin.php`, Controller und gebaute Assets und kopiert das Plugin nach `/var/www/kanboard/plugins/ModernUI` (bei Updates wird ModernUI gezielt ersetzt, andere Plugins bleiben unberührt). Scheitert der Download oder ist das Tarball unvollständig, läuft die Installation mit der klassischen UI weiter; eine bereits vorhandene ModernUI-Version bleibt bei Updates erhalten.
9. Führt `php cli db:migrate` als `www-data` aus und setzt das Passwort des Kanboard-Benutzers `admin` (generiert und einmal angezeigt, oder per `--admin-password`).
10. Schreibt PHP-INI (`date.timezone=Europe/Berlin`, 32-MB-Uploads, OPcache) und nginx-Site auf Port `--port` (Default 8080): nur `index.php`, `jsonrpc.php` und `healthcheck.php` dürfen PHP ausführen; `app/`, `libs/`, `vendor/`, `data/`, `cli` und `.log`/`.sqlite` werden mit 404 blockiert. Wenn ModernUI aktiv ist, leiten `location = /` und `location = /modern/` per 302 auf `/modern` um.
11. Legt einen täglichen systemd-Timer (`kanboard-cron.timer`, 03:15) für `php cli cronjob` an (überfällige Aufgaben/Benachrichtigungen).
12. Startet PHP-FPM und nginx, prüft `systemctl is-active`, `/healthcheck.php` und (wenn ModernUI installiert ist) `/modern`. Antwortet `/modern` nicht, wird der Root-Redirect automatisch wieder deaktiviert, sodass `/` klassisch funktioniert. Danach prüft der Host `/healthcheck.php` von außen und zeigt URL, moderne/klassische UI, Admin-Login/Passwort, Root-Passwort und Update-Kommando an.

## Ressourcen

| Lastprofil | vCPU | RAM | Disk |
|---|---|---|---|
| Standard (empfohlen, kleines Team) | 1 | 1024 MB | 4 GB |
| Minimal (1–3 Nutzer, wenig Anhänge) | 1 | 512 MB | 4 GB |
| Größeres Team / viele Uploads | 2 | 2048 MB | 8–16 GB |

Defaults des Installers: **1 vCPU, 1024 MB RAM, 512 MB Swap, 4 GB Disk**. PHP-FPM + nginx + SQLite brauchen im Leerlauf ca. 150–250 MB RAM; die 1024 MB sind bewusst großzügig für Updates und Uploads.

**SQLite vs. PostgreSQL:** Kanboard empfiehlt SQLite nur für Einzelpersonen oder kleine Teams und nicht auf NFS/Docker. Im LXC auf lokalem Storage ist SQLite für ein kleines Team problemlos (Backup = `data/` kopieren). Für größere Last oder mehrere parallele Schreiber lieber PostgreSQL im CT nachrüsten und in `data/config.php` (`DB_DRIVER`, `DB_HOSTNAME`, …) umstellen.

## Optionen

```
Aktionen:
  (ohne)             Container anlegen und Kanboard installieren
  --update           Vorhandene Installation auf das aktuelle Release aktualisieren
  --status           Status der Installation anzeigen
  --uninstall        Container samt Kanboard-Daten löschen (pct destroy --purge)

Container:
  --id ID            CT-ID (Default: pvesh nextid / nächste freie)
  --hostname NAME    Hostname (Default: kanboard)
  --storage NAME     Storage für rootfs (Default: automatisch, Thin-Pool bevorzugt wenn genug frei)
  --disk GB          Disk-Größe (Default: 4)
  --cores N          vCPUs (Default: 1)
  --memory MB        RAM in MB (Default: 1024)
  --swap MB          Swap in MB (Default: 512)
  --bridge NAME      Netzwerk-Bridge (Default: vmbr0)
  --ip CIDR          Statische IPv4, z. B. 192.168.1.50/24 (Default: DHCP)
  --gateway IP       Gateway (erforderlich mit --ip)
  --password PW      Root-Passwort des Containers (Default: generieren)
  --unprivileged 0|1 Default: 1

App:
  --port N           HTTP-Port der Web-UI (Default: 8080)
  --admin-password PW  Passwort für Kanboard-Benutzer 'admin' (min. 8 Zeichen)
                     Default: generieren und einmal anzeigen; bei --update nur zum Zurücksetzen
  --version VERSION  Kanboard-Version pinnen, z. B. v1.2.59 (Default: aktuelles GitHub-Release)

Steuerung:
  --non-interactive  Keine Rückfragen; Defaults/Umgebungsvariablen nutzen
  --yes              Bestätigt --uninstall auch in --non-interactive
  --debug            Bash-Trace (set -x)
  -h, --help         Hilfe
```

`--opt=value` (z. B. `--port=9090`) funktioniert ebenfalls. Umgebungsvariablen: `CTID`, `CT_HOSTNAME`, `CPU`, `RAM`, `DISK`, `SWAP`, `BRIDGE`, `STATIC_IP`, `GATEWAY`, `STORAGE`, `CT_PASSWORD`, `ADMIN_PASSWORD`, `PORT`, `VERSION`, `UNPRIV`.

## Nach dem Paste

1. Rückfragen (oder direkt `--non-interactive`) → Storage-/Template-Wahl → Release-Ermittlung.
2. Container wird erstellt, gestartet, IP und DNS geprüft.
3. Im CT: Pakete installieren, Kanboard-Release laden/entpacken, ModernUI-Plugin laden/kopieren, DB migrieren, Admin-Passwort setzen, nginx/PHP-FPM/Timer einrichten (inkl. Root-Redirect auf `/modern`, wenn ModernUI aktiv ist).
4. Verifikation: `nginx` + `php8.x-fpm` aktiv, `/healthcheck.php` antwortet (HTTP 200, „Database connection is OK“), `/modern` antwortet und wird vom Host geprüft.
5. Ausgabe: URL, Moderne UI (`/modern`, Startseite), Klassische UI (`/dashboard`), Admin-Login (`admin`) + Passwort (nur bei Installation/Reset), Root-PW, Update-/Status-Kommandos.

## Update

```bash
bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/KanBoardServer/main/install/kanboard.sh)" --update
```

- Erkennt den Container über Hostname `kanboard` (oder `--id`), startet ihn bei Bedarf, lädt das aktuelle Release und tauscht nur den Code unter `/var/www/kanboard` aus.
- **Bleiben erhalten:** SQLite-DB (`data/db.sqlite`), Uploads (`data/files/`), `data/config.php`, eigene Plugins (`plugins/`), der konfigurierte Port (aus `/etc/kanboard/kanboard.env`) und das Admin-Passwort.
- **ModernUI** wird dabei aus dem Repo-Tarball aktualisiert (alte ModernUI-Dateien werden ersetzt, andere Plugins bleiben). Scheitert der Download, bleibt eine vorhandene ModernUI-Installation aktiv; ohne vorhandene ModernUI bleibt die klassische UI Standard.
- Danach läuft `php cli db:migrate` (Schema-Upgrade) und die Verifikation wie bei der Installation.
- Admin-Passwort zurücksetzen: `... --update --admin-password 'NeuesPasswort123'` (min. 8 Zeichen).

## Status & Deinstallieren

```bash
# Status (Zustand, Version, URL, nginx/PHP-FPM)
... --status

# Deinstallieren (fragt interaktiv nach; mit --yes auch non-interaktiv)
... --uninstall
```

`--uninstall` stoppt und zerstört den Container inklusive Daten (`pct stop` + `pct destroy --purge`). Vorher ggf. Backup ziehen!

## Backup & Restore

Alles Wichtige liegt in **einem** Verzeichnis:

```bash
# Backup vom Proxmox-Host
pct exec <CTID> -- tar czf - -C /var/lib/kanboard data > kanboard-backup-$(date +%F).tar.gz

# Restore in einen frisch installierten Kanboard-CT
pct exec <CTID> -- tar xzf - -C /var/lib/kanboard --strip-components=1 < kanboard-backup-2026-12-18.tar.gz
pct exec <CTID> -- bash -c 'chown -R www-data:www-data /var/lib/kanboard/data && systemctl restart php*-fpm'
```

Enthalten: `db.sqlite` (SQLite-Datenbank), `files/` (Uploads), `config.php`, ggf. Logs. Der Code unter `/var/www/kanboard` muss nicht gesichert werden (per Update reproduzierbar), eigene Plugins liegen aber in `/var/www/kanboard/plugins/` und werden bei Updates mitgenommen – für ein Vollbackup zusätzlich `/var/www/kanboard/plugins` sichern.

## Sicherheit

- **Admin-Passwort:** Der Installer ersetzt das Kanboard-Standardpasswort `admin`/`admin` sofort durch ein zufälliges oder per `--admin-password` vorgegebenes Passwort. Das Passwort wird nur einmal in der Zusammenfassung angezeigt – sicher speichern. Das Root-Passwort des Containers wird ebenfalls generiert und angezeigt.
- **Kein TLS im Container:** Kanboard lauscht im LAN auf HTTP (`:8080`). Für Zugriff von außen einen Reverse Proxy mit HTTPS davor setzen (Caddy/nginx/Traefik) oder per VPN/Tailscale ins LAN. Port nicht pauschal ins Internet freigeben.
- **nginx-Härtung:** Nur die Front-Controller `index.php`, `jsonrpc.php`, `healthcheck.php` führen PHP aus; `app/`, `libs/`, `vendor/`, `data/`, `cli`, `.log`/`.sqlite` und Dotfiles liefern 404.
- **ModernUI:** Nutzt ausschließlich die Kanboard-Session und prüft Berechtigungen serverseitig über die Kanboard-Modelle/Projektrollen. Schreibende API-Aufrufe verlangen den reusable CSRF-Token; die HTML-Shell liefert eine CSP mit Nonce. Die statischen Assets liegen unter `/plugins/ModernUI/Assets/` und enthalten kein PHP.
- **Dateirechte:** Code root-owned, `data/` und `plugins/` gehören `www-data`; `config.php` liegt in `data/` (0640).
- **Backups:** Vor Updates/Änderungen Backup ziehen (siehe oben). Ein Snapshot des CTs vor dem ersten Update ist ebenfalls sinnvoll.
- **Update-Kanal:** Der Installer lädt Code direkt vom offiziellen GitHub-Release-Tag (HTTPS); Version pinnen mit `--version`, wenn Reproduzierbarkeit gewünscht ist.

## Bekannte Stolpersteine

- **SQLite:** Laut Kanboard-Doku für Einzelpersonen/kleine Teams gedacht und nicht für NFS oder Docker. Im LXC auf lokalem Storage (kein NFS) unkritisch; bei mehreren Nutzern mit vielen parallelen Änderungen ggf. auf PostgreSQL wechseln.
- **PHP-Version:** Debian 13 liefert PHP 8.4, Debian 12 PHP 8.2. Kanboard braucht PHP ≥ 8.1; der Installer erkennt Version, Service (`php8.x-fpm`) und Socket automatisch.
- **Mail:** Kanboard hat standardmäßig Mail-Benachrichtigungen aktiv, aber keinen SMTP-Server konfiguriert. SMTP in `/var/lib/kanboard/data/config.php` ergänzen (siehe Kanboard-Doku „Email Configuration“); der tägliche Cronjob (`kanboard-cron.timer`) nutzt dieselbe Konfiguration.
- **Zeitzone:** Der Installer setzt Europe/Berlin (Container + PHP-INI); Datumsangaben in Kanboard entsprechen der lokalen Zeit.
- **Idempotenz:** Ein normaler Installationslauf auf eine belegte CT-ID bricht mit Hinweis auf `--update` ab (interaktiv wird das Update angeboten). `--update` erkennt den Container am Hostnamen `kanboard`; bei abweichendem Hostnamen `--id` mitgeben.
- **Kein `--https`:** Anders als bei manchen anderen Installern gibt es bewusst kein selbstsigniertes TLS im CT – Kanboard läuft hinter Reverse Proxy/VPN.
- **Release-Tarball:** Die GitHub-Releases von Kanboard haben keine angehängten Assets; der Installer nutzt daher das Tag-Archiv `archive/refs/tags/<tag>.tar.gz`, das `vendor/` enthält (per `.gitattributes` geprüft).
- **ModernUI-Plugin:** Wird aus `HatchetMan111/KanBoardServer` (Branch `main`) geladen. Ohne GitHub-Zugriff läuft die Installation mit der klassischen UI weiter (kein Root-Redirect); eine bereits installierte ModernUI-Version bleibt bei Updates erhalten. Auf dem Server wird kein Node benötigt, da die Assets vorkompiliert im Repo liegen.
- **ModernUI selbst bauen:** Nur für Änderungen an der UI nötig – `cd ui && npm install && npm run build` schreibt `app.js`, `app.css` und die Fonts nach `plugin/ModernUI/Assets/`.

## Projektstruktur & Tests

```
Kanboard-Proxmox/
├── install/kanboard.sh      # Host-Installer (One-Liner-Ziel)
├── harness/run.sh           # Mock-Harness (End-to-End gegen gemockte Proxmox-Umgebung)
├── plugin/ModernUI/         # Kanboard-Plugin: Routen, JSON-API, vorkompilierte SPA-Assets
├── ui/                      # React/Vite-Quellcode der ModernUI (npm install && npm run build)
├── README.md
└── LICENSE
```

Tests:

```bash
bash -n install/kanboard.sh
shellcheck -S warning install/kanboard.sh harness/run.sh
bash harness/run.sh        # Mock-Harness, 301 Assertions, Exit 0 = alle Cases grün
```

Der Harness mappt den Test-User per `unshare -rm` auf root und mockt `pct`, `pveam`, `pvesm`, `pvesh`, `qm`, `curl`, `systemctl`, `nginx`, `php`, `runuser`, `apt-get`, `ip`, `getent` u. a. Das echte Release-Tarball wird simuliert, aber Entpacken, Symlink `data/`, `config.php`, nginx-Konfig, PHP-INI und systemd-Units werden real im Mock-Root geprüft. Abgedeckt sind: Argument-/Wertevalidierung, Default-Installation, explizite Flags, `--opt=value`, `bash -c`-Muster (One-Liner mit angehängten Optionen, Option als `$0`), Fallback-Version, ARM64-Template, Storage-Auswahl inkl. zu vollem Thin-Pool, Fehlerfälle (Download, nginx-Test, Healthcheck, DNS, IP), ModernUI-Deployment (Plugin-Dateien, Root-Redirect in nginx, Meta-Flag, Update ersetzt ModernUI und erhält fremde Plugins, Download-Fehler/unvollständiges Tarball/`/modern`-Fehler mit Fallback auf die klassische UI), Update (Auto-Erkennung, Plugin-/config-/DB-Erhalt, Port-Erhalt, Passwort-Reset, gestoppter CT), Status, Uninstall und interaktive stdin-Installation (301 Cases/Assertions).

**Live-Test:** siehe Abschnitt „Live-Verifikation“ unten.

## Live-Verifikation

Getestet am **18.12.2026** auf **ProxSmartHome** (Proxmox VE 9.1.1) mit dem **veröffentlichten One-Liner** aus diesem Repo (Raw-URL): Erstinstallation mit Installer v1.0.1, ModernUI-Update mit Installer v1.1.0 (Commit `9f36d65`).

| Punkt | Ergebnis |
|---|---|
| Installation | Interaktiver One-Liner (Antworten per stdin): CT 124, Hostname `kanboard`, Defaults 1 vCPU / 1024 MB / 4 GB / Port 8080 / unprivileged / DHCP, Passwörter generieren → Debian 13 (Trixie), PHP 8.4, Kanboard v1.2.59 |
| Storage-Auto | `local-lvm` war zu 98 % voll (3 GB frei): `Thin-Pool 'local-lvm' hat zu wenig freien Platz (3 GB < 5 GB) – nutze 'local'` → CT automatisch auf `local` |
| LXC | CT 124 `kanboard`, `10.120.1.221:8080`, unprivileged 1, nesting=1, keyctl=1, onboot=1, rootfs `local` 4 GB |
| Dienste | `nginx` active, `php8.4-fpm` active, `kanboard-cron.timer` active (nächster Lauf 03:15 CET), Zeitzone `Europe/Berlin` |
| Healthcheck | `GET /healthcheck.php` → `{"status":200,"message":"Database connection is OK"}` |
| Login klassisch | `admin` + generiertes Passwort → 302 auf `/dashboard` („My projects“, „Logout“); falsches Passwort → „Bad username or password“ |
| Absicherung | `/data/config.php`, `/data/db.sqlite`, `/app/common.php`, `/vendor/autoload.php`, `/cli` → HTTP 404 |
| ModernUI-Update | One-Liner `... --update --id 124` (Installer v1.1.0): Kanboard-Release neu geladen/geprüft, `ModernUI-Plugin installiert (/modern)`, DB-Migration ok, `ModernUI antwortet unter /modern`, Admin-Passwort/Port/Daten unverändert |
| Root-Redirect | `/` → 302 `/modern`; `/modern/` → 302 `/modern`; `/dashboard` → 302 `/login` (klassisch); `/modern` → 200 mit CSP-Nonce; `/plugins/ModernUI/Assets/app.js` + `app.css` → 200, SHA-256 identisch mit dem Repo-Stand |
| ModernUI in der Praxis | Playwright/Chromium: Login über `/` → `/modern`; Dashboard (2 Projekte, 10 offene / 2 erledigte Aufgaben, 2 überfällig, 9 eigene); Board mit 4 Spalten (3/4/3/0 Karten); Drag & Drop zwischen Spalten (nach Reload persistiert); Aufgaben-Drawer (Titel-/Beschreibungs-Autosave, Markdown-Vorschau, Tags, Fälligkeit, Zuständig, Farbe, Teilaufgaben, Kommentare, „Als erledigt markieren“/„Wieder öffnen“); Spalte anlegen/umbenennen/WIP-Limit/löschen; Projekt anlegen mit deutschen Standardspalten (Backlog, Bereit, In Arbeit, Erledigt); Filter (Meine/Überfällig), Suche, Board-/Listenansicht, Dark/Light-Theme; keine Konsolenfehler |
| Update (v1.0.1) | One-Liner `... --update` (Raw-URL): Container per Hostname erkannt, v1.2.59 neu geladen/geprüft, Admin-Passwort unverändert, Port 8080 erhalten, `php cli db:migrate` ok, `data -> /var/lib/kanboard/data` intakt |
| Status | One-Liner `... --status --id 124` (v1.1.0): `running`, Version v1.2.59, URL, `ModernUI : aktiv (http://10.120.1.221:8080/modern)`, `nginx active`, `PHP-FPM active (php8.4-fpm)` |
| Reboot | `pct reboot 124`: danach wieder `10.120.1.221`, Healthcheck 200, `/` → 302 `/modern`, nginx/php8.4-fpm/Timer active, Zeitzone `Europe/Berlin`, `onboot: 1` |

Hinweise zum Lauf: Der Test-Host war während der Installation stark ausgelastet (Load Average ~20–30); `apt-get install` im CT brauchte dadurch mehrere Minuten. Die GitHub-API-Abfrage lief einmal in den 20-s-Timeout; seitdem greift zusätzlich ein Redirect-Fallback (`github.com/.../releases/latest` → `/releases/tag/...`, ohne API-Rate-Limit) und zuletzt die feste Fallback-Version `v1.2.59`. `raw.githubusercontent.com` cached bis zu 300 s (`cache-control: max-age=300`) – nach einem Push kann es daher einige Minuten dauern, bis der One-Liner die neue Version zieht (jsDelivr ist sofort aktuell). Zugangsdaten des Test-Containers werden hier nicht veröffentlicht; das Admin-Passwort wird beim Installieren generiert und einmal in der Zusammenfassung angezeigt. Für den ModernUI-Praxistest wurden auf CT 124 zwei Demo-Projekte („Produktlaunch Q1“, „Website Relaunch“) angelegt.

## Lizenz

MIT – siehe [LICENSE](LICENSE). Kanboard selbst steht unter der [MIT-Lizenz](https://github.com/kanboard/kanboard/blob/main/LICENSE).
