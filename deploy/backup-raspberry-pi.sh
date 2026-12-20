#!/usr/bin/env bash
# Daily backup of the Pi's configuration and (optionally) a Paperless export
# onto the external backup disk.
#
# Safety rules, checked before anything is written:
#   1. Refuse to run while the Pi reports undervoltage now, or if the kernel
#      logged undervoltage within the last UNDERVOLTAGE_WINDOW_MIN minutes,
#      because writing to the NTFS disk under unstable power risks corruption.
#      A short dip hours earlier (the disk spinning up at boot) does not block.
#   2. Refuse to write anywhere that is not on the backup disk (checked by
#      UUID), so a missing mount can never fill the SD card.
set -Eeuo pipefail

CONFIG_FILE="${BACKUP_CONFIG:-/etc/ferienhaus/backup.conf}"

log() { echo "[backup] $*"; }
fail() { echo "[backup] FEHLER: $*" >&2; exit 1; }

if [[ "$(id -u)" -ne 0 ]]; then
    fail "Bitte als root ausführen: sudo bash deploy/backup-raspberry-pi.sh"
fi

[[ -r "$CONFIG_FILE" ]] || fail "Konfiguration $CONFIG_FILE fehlt (Vorlage: deploy/backup.conf.example)."

# Defaults; the config file overrides them.
BACKUP_DISK_UUID=""
BACKUP_DIR=""
KEEP_DAYS=14
CONFIG_PATHS=()
PAPERLESS_COMPOSE_DIR=""
PAPERLESS_SERVICE="webserver"
PAPERLESS_EXPORT_DIR=""
UNDERVOLTAGE_WINDOW_MIN=60
# shellcheck source=/dev/null
source "$CONFIG_FILE"

[[ -n "$BACKUP_DISK_UUID" ]] || fail "BACKUP_DISK_UUID ist nicht gesetzt."
[[ -n "$BACKUP_DIR" ]] || fail "BACKUP_DIR ist nicht gesetzt."
[[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] || fail "KEEP_DAYS muss eine Zahl sein."
[[ "$UNDERVOLTAGE_WINDOW_MIN" =~ ^[1-9][0-9]*$ ]] || fail "UNDERVOLTAGE_WINDOW_MIN muss eine Zahl größer 0 sein."

# --- 1. Power check -------------------------------------------------------
command -v vcgencmd >/dev/null || fail "vcgencmd nicht gefunden; Stromversorgung kann nicht geprüft werden."
throttled="$(vcgencmd get_throttled)"
throttled="${throttled#*=}"
[[ "$throttled" =~ ^0x[0-9a-fA-F]+$ ]] || fail "Unerwartete Ausgabe von vcgencmd: $throttled"
# Bit 0: undervoltage now.
if (( throttled & 0x1 )); then
    fail "Unterspannung erkannt (get_throttled=$throttled). Kein Backup, um die Platte zu schützen."
fi
# Bit 16: undervoltage at some point since boot. The disk spinning up at boot
# causes a dip of a few seconds, hours before the nightly run, so only refuse
# if the kernel logged undervoltage recently.
if (( throttled & 0x10000 )); then
    recent_kernel_log="$(journalctl -k -b --since "-${UNDERVOLTAGE_WINDOW_MIN}min" -o cat --no-pager 2>/dev/null)" \
        || fail "Unterspannung seit dem Start (get_throttled=$throttled), und das Kernel-Log ist nicht lesbar. Kein Backup."
    if grep -qi "undervoltage detected" <<<"$recent_kernel_log"; then
        fail "Unterspannung in den letzten $UNDERVOLTAGE_WINDOW_MIN Minuten (get_throttled=$throttled). Kein Backup, um die Platte zu schützen."
    fi
    log "Hinweis: Unterspannung seit dem Start, aber nicht in den letzten $UNDERVOLTAGE_WINDOW_MIN Minuten (get_throttled=$throttled)."
fi
log "Stromversorgung ok (get_throttled=$throttled)"

# --- 2. Disk check --------------------------------------------------------
on_backup_disk() {
    local uuid
    uuid="$(findmnt -rn -o UUID --target "$1" 2>/dev/null | head -n 1 || true)"
    [[ -n "$uuid" ]] || return 1
    [[ "$(tr '[:lower:]' '[:upper:]' <<<"$uuid")" == "$(tr '[:lower:]' '[:upper:]' <<<"$BACKUP_DISK_UUID")" ]]
}

[[ -d "$BACKUP_DIR" ]] || fail "$BACKUP_DIR existiert nicht. Ist die Backup-Platte eingehängt?"
on_backup_disk "$BACKUP_DIR" || fail "$BACKUP_DIR liegt nicht auf der Backup-Platte (UUID $BACKUP_DISK_UUID). Ist sie eingehängt?"
log "Backup-Ziel $BACKUP_DIR liegt auf der Backup-Platte"

# --- 3. Configuration archive ---------------------------------------------
config_dir="$BACKUP_DIR/config"
mkdir -p "$config_dir"

existing=()
for path in ${CONFIG_PATHS[@]+"${CONFIG_PATHS[@]}"}; do
    if [[ -e "$path" ]]; then
        existing+=("${path#/}")
    else
        log "Hinweis: $path fehlt, wird übersprungen"
    fi
done

if (( ${#existing[@]} > 0 )); then
    archive="$config_dir/config-$(date +%Y-%m-%d_%H%M).tar.gz"
    tmp="$archive.partial"
    trap 'rm -f "$tmp"' EXIT
    tar -czf "$tmp" -C / "${existing[@]}"
    chmod 600 "$tmp"
    mv "$tmp" "$archive"
    trap - EXIT
    log "Konfiguration gesichert: $archive"
else
    log "Keine Konfigurationsdateien gefunden"
fi

while IFS= read -r old; do
    rm -f -- "$old"
    log "Altes Archiv gelöscht: $old"
done < <(find "$config_dir" -maxdepth 1 -name 'config-*.tar.gz' -mtime "+$KEEP_DAYS")

# --- 4. Paperless export (optional) ---------------------------------------
if [[ -n "$PAPERLESS_COMPOSE_DIR" ]]; then
    [[ -n "$PAPERLESS_EXPORT_DIR" ]] || fail "PAPERLESS_EXPORT_DIR ist nicht gesetzt."
    [[ -d "$PAPERLESS_EXPORT_DIR" ]] || fail "$PAPERLESS_EXPORT_DIR existiert nicht."
    on_backup_disk "$PAPERLESS_EXPORT_DIR" \
        || fail "$PAPERLESS_EXPORT_DIR liegt nicht auf der Backup-Platte. Export abgebrochen, damit die SD-Karte nicht volläuft."
    log "Starte Paperless-Export nach $PAPERLESS_EXPORT_DIR"
    (cd "$PAPERLESS_COMPOSE_DIR" && docker compose exec -T "$PAPERLESS_SERVICE" \
        document_exporter ../export --no-progress-bar)
    log "Paperless-Export fertig"
else
    log "Paperless-Export nicht konfiguriert, übersprungen"
fi

date "+%Y-%m-%dT%H:%M:%S%z" > "$BACKUP_DIR/LAST_SUCCESS"
log "Backup erfolgreich"
