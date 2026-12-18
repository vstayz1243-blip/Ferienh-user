#!/usr/bin/env bash
# One-time move of the Paperless folders (export, media, consume) from the SD
# card onto the external disk, then mount the disk at every boot.
#
# Today /mnt/external/paperless/* lies on the SD card because the disk is not
# mounted. Mounting the disk on top would hide that data, and a running
# container would keep writing to the SD card. So this script:
#   1. checks power (no undervoltage) and that the disk is present,
#   2. stops Paperless,
#   3. moves the SD folders aside (a rename on the SD card, nothing is deleted),
#   4. mounts the disk, copies the folders onto it and compares every file,
#   5. lets the disk mount at boot (before Docker) and locks the empty mount
#      point so nothing can be written to the SD card while the disk is missing,
#   6. starts Paperless again.
# The SD copy is kept; delete it by hand once Paperless works (see the output).
set -Eeuo pipefail

DISK_UUID="${DISK_UUID:-CC287C11287BF932}"
MOUNT_POINT="${MOUNT_POINT:-/mnt/external}"
PAPERLESS_COMPOSE_DIR="${PAPERLESS_COMPOSE_DIR:-/home/daniel/paperless}"
FSTAB="${FSTAB:-/etc/fstab}"
SD_KEEP_DIR="${SD_KEEP_DIR:-/var/lib/paperless-sd-before-disk}"
BACKUP_DIR_NAME="pi-backup"

log() { echo "[umzug] $*"; }
fail() { echo "[umzug] FEHLER: $*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || fail "Bitte mit sudo ausführen: sudo bash deploy/migrate-paperless-to-disk.sh"

disk_uuid_at() {
    findmnt -rn -o UUID --target "$1" 2>/dev/null | head -n 1 || true
}
upper() { tr '[:lower:]' '[:upper:]' <<<"$1"; }
disk_mounted() {
    [[ "$(upper "$(disk_uuid_at "$MOUNT_POINT")")" == "$(upper "$DISK_UUID")" ]]
}

# --- Checks ---------------------------------------------------------------
throttled="$(vcgencmd get_throttled)"
throttled="${throttled#*=}"
[[ "$throttled" =~ ^0x[0-9a-fA-F]+$ ]] || fail "Unerwartete Ausgabe von vcgencmd: $throttled"
if (( throttled & 0x10001 )); then
    fail "Unterspannung erkannt (get_throttled=$throttled). Erst Netzteil prüfen, dann neu starten und erneut versuchen."
fi
log "Stromversorgung ok (get_throttled=$throttled)"

if disk_mounted && [[ -d "$MOUNT_POINT/paperless" ]] && [[ ! -d "$SD_KEEP_DIR" ]]; then
    fail "Die Platte ist schon eingehängt und enthält paperless/. Der Umzug ist offenbar schon gelaufen oder anders erledigt worden. Nichts geändert."
fi
[[ -n "$(blkid -U "$DISK_UUID" 2>/dev/null || true)" ]] || fail "Platte mit UUID $DISK_UUID nicht gefunden. Ist sie am USB-Hub angesteckt?"
grep -qi "UUID=$DISK_UUID" "$FSTAB" || fail "Kein Eintrag für die Platte in $FSTAB."
[[ -f "$PAPERLESS_COMPOSE_DIR/compose.yaml" || -f "$PAPERLESS_COMPOSE_DIR/docker-compose.yml" ]] \
    || fail "Keine Compose-Datei in $PAPERLESS_COMPOSE_DIR."
[[ -e "$SD_KEEP_DIR" ]] && fail "$SD_KEEP_DIR existiert schon. Bitte erst prüfen, was darin liegt."

if ! disk_mounted; then
    # Everything in the mount point except paperless/ would be hidden by the mount.
    others="$(find "$MOUNT_POINT" -mindepth 1 -maxdepth 1 ! -name paperless ! -name lost+found | head -n 5)"
    [[ -z "$others" ]] || fail "In $MOUNT_POINT liegt außer paperless/ noch etwas auf der SD-Karte: $others"
fi

compose() { (cd "$PAPERLESS_COMPOSE_DIR" && docker compose "$@"); }

# --- Stop Paperless -------------------------------------------------------
log "Halte Paperless an"
compose down

fstab_changed=0
# On any failure after this point: put everything back the way it was
# (disk unmounted, SD folders in place, old fstab) and start Paperless again.
restore() {
    echo "[umzug] Abbruch. Stelle den vorherigen Zustand wieder her." >&2
    set +e
    if disk_mounted && ! umount "$MOUNT_POINT"; then
        echo "[umzug] Die Platte ließ sich nicht aushängen. Paperless bleibt aus, bitte melden." >&2
        return
    fi
    chattr -i "$MOUNT_POINT" 2>/dev/null
    if (( fstab_changed )); then
        cat "$FSTAB.vor-umzug" > "$FSTAB"
        systemctl daemon-reload
    fi
    if [[ -d "$SD_KEEP_DIR/paperless" && ! -e "$MOUNT_POINT/paperless" ]]; then
        mv "$SD_KEEP_DIR/paperless" "$MOUNT_POINT/paperless"
    fi
    rmdir "$SD_KEEP_DIR" 2>/dev/null
    compose up -d
    echo "[umzug] Paperless läuft wieder mit den Daten auf der SD-Karte. Es wurde nichts gelöscht." >&2
}
trap 'status=$?; if (( status != 0 )); then restore; fi' EXIT

# --- Move SD data aside, mount the disk -----------------------------------
mkdir -p "$SD_KEEP_DIR"
if [[ -d "$MOUNT_POINT/paperless" ]] && ! disk_mounted; then
    log "Verschiebe die Paperless-Ordner der SD-Karte nach $SD_KEEP_DIR"
    mv "$MOUNT_POINT/paperless" "$SD_KEEP_DIR/paperless"
fi

if ! disk_mounted; then
    log "Hänge die Platte unter $MOUNT_POINT ein"
    mount "$MOUNT_POINT"
fi
disk_mounted || fail "$MOUNT_POINT ist nach dem Einhängen nicht die Platte $DISK_UUID."

# --- Copy and verify ------------------------------------------------------
if [[ -d "$SD_KEEP_DIR/paperless" ]]; then
    # Empty folders left over from earlier attempts are fine; files are not.
    if [[ -e "$MOUNT_POINT/paperless" ]] && [[ -n "$(find "$MOUNT_POINT/paperless" -type f | head -n 1)" ]]; then
        fail "Auf der Platte gibt es schon Dateien in paperless/. Bitte erst prüfen."
    fi
    log "Kopiere die Ordner auf die Platte"
    mkdir -p "$MOUNT_POINT/paperless"
    tar -C "$SD_KEEP_DIR/paperless" -cf - . | tar -C "$MOUNT_POINT/paperless" -xf - --no-same-owner --no-same-permissions
    log "Vergleiche jede Datei mit dem Original"
    # Every file of the original must exist on the disk with the same content.
    # (Extra empty folders on the disk, e.g. from earlier attempts, are fine.)
    copied=0
    while IFS= read -r -d '' file; do
        cmp -s "$SD_KEEP_DIR/paperless/$file" "$MOUNT_POINT/paperless/$file" \
            || fail "Die Kopie von $file weicht vom Original ab. Die Originale liegen unverändert in $SD_KEEP_DIR/paperless."
        copied=$((copied + 1))
    done < <(cd "$SD_KEEP_DIR/paperless" && find . -type f -print0)
    log "$copied Dateien geprüft"
    log "Kopie vollständig und identisch"
fi
for sub in export media consume; do
    mkdir -p "$MOUNT_POINT/paperless/$sub"
done
mkdir -p "$MOUNT_POINT/$BACKUP_DIR_NAME"

# --- Mount at boot, guard the SD mount point ------------------------------
if grep -i "UUID=$DISK_UUID" "$FSTAB" | grep -q 'noauto'; then
    log "Platte wird ab jetzt beim Start eingehängt (vor Docker)"
    cp "$FSTAB" "$FSTAB.vor-umzug"
    fstab_changed=1
    tmp="$(mktemp)"
    awk -v uuid="UUID=$DISK_UUID" 'toupper($1) == toupper(uuid) {
            gsub(/,noauto/, "", $4); gsub(/noauto,/, "", $4)
            if ($4 !~ /x-systemd\.before=docker\.service/) $4 = $4 ",x-systemd.before=docker.service"
        } { print }' OFS='\t' "$FSTAB" > "$tmp"
    cat "$tmp" > "$FSTAB"
    rm -f "$tmp"
    systemctl daemon-reload
fi
# Lock the (SD card) mount point directory underneath the disk. While the disk
# is mounted this is invisible; if it is ever missing, Docker cannot create
# paperless/ on the SD card and Paperless fails to start instead.
umount "$MOUNT_POINT"
chattr +i "$MOUNT_POINT"
mount "$MOUNT_POINT"
disk_mounted || fail "Die Platte ließ sich nicht erneut einhängen."

# --- Start Paperless ------------------------------------------------------
log "Starte Paperless"
compose up -d
sleep "${START_WAIT:-15}"
running="$(compose ps --status running -q | wc -l | tr -d ' ')"
[[ "$running" -ge 1 ]] || fail "Paperless läuft nach dem Start nicht. Logs: cd $PAPERLESS_COMPOSE_DIR && sudo docker compose logs --tail 50"

trap - EXIT
log "Fertig. Paperless nutzt jetzt die Platte."
log "Die alten Ordner der SD-Karte liegen noch in $SD_KEEP_DIR."
log "Wenn Paperless ein paar Tage gut läuft, Platz freigeben mit: sudo rm -r $SD_KEEP_DIR"
