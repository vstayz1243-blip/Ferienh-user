# Raspberry Pi 3 B+ Deployment

Dieses Deployment betreibt die Website und die Node.js-Verfügbarkeits-API direkt auf dem Raspberry Pi. Docker und das separate FastAPI-Backend werden im Produktivbetrieb nicht benötigt.

## Zielsystem

- Raspberry Pi 3 B+
- Raspberry Pi OS Lite **64-Bit** (ARM64 / aarch64)
- mindestens 8 GB microSD, empfohlen 16–32 GB
- Netzwerkverbindung per LAN oder WLAN
- Node.js 22 LTS
- Nginx als Reverse Proxy
- UFW-Firewall: HTTP und SSH ausschließlich aus dem erkannten lokalen IPv4-Netz
- systemd für automatischen Start und Neustart

Der Pi 3 B+ besitzt 1 GB RAM. Deshalb ist der Dienst auf maximal 256 MB begrenzt und Node.js auf 192 MB Heap konfiguriert. Für diese Website mit statischen Dateien und zwei iCal-Feeds ist das ausreichend dimensioniert. Browser-Tests und Python-Abhängigkeiten werden nicht auf dem Pi installiert.

## 1. Raspberry Pi vorbereiten

1. Raspberry Pi OS Lite (64-Bit) mit Raspberry Pi Imager auf die microSD schreiben.
2. Im Imager einen Hostnamen setzen, SSH aktivieren und einen Benutzer anlegen.
3. Pi starten und per SSH verbinden:

   ```bash
   ssh <benutzer>@<raspberry-pi-hostname>
   ```

4. Architektur kontrollieren:

   ```bash
   uname -m
   dpkg --print-architecture
   ```

   Erwartet werden `aarch64` und `arm64`.

## 2. Repository installieren

```bash
sudo apt update
sudo apt install -y git
sudo git clone https://github.com/vstayz1243-blip/Ferienh-user.git /opt/ferienhaus
sudo chown -R "$USER":"$USER" /opt/ferienhaus
cd /opt/ferienhaus
sudo bash deploy/install-raspberry-pi.sh
```

Das Installationsskript installiert Node.js 22, Nginx, UFW und die Produktionsabhängigkeiten, richtet den eingeschränkten Systembenutzer `ferienhaus` sowie den systemd-Dienst ein und aktiviert die Firewall. Das lokale IPv4-Netz wird über das aktive Standard-Netzwerkinterface erkannt. Eingehende Verbindungen werden standardmäßig blockiert; SSH (Port 22) und die Website (Port 80) werden nur aus diesem lokalen Netz zugelassen.

## 3. Private H&P-iCal-URLs hinterlegen

Die Installation legt `/opt/ferienhaus/.env` aus der Vorlage an. Trage dort die echten, von H&P bereitgestellten Feed-URLs ein:

```bash
sudo nano /opt/ferienhaus/.env
```

Inhalt:

```dotenv
HP_ICAL_141_URL=https://...
HP_ICAL_136_URL=https://...
PORT=3000
```

Dateirechte kontrollieren:

```bash
sudo chown root:ferienhaus /opt/ferienhaus/.env
sudo chmod 640 /opt/ferienhaus/.env
sudo systemctl restart ferienhaus
```

Die URLs bleiben auf dem Server. Sie dürfen weder in HTML/JavaScript noch in Git, Screenshots oder öffentliche Logs gelangen.

## 4. Website testen

IP-Adresse des Pi anzeigen:

```bash
hostname -I
```

Im Browser eines Geräts im selben Netzwerk öffnen:

`http://<PI-IP>/`

API prüfen:

```bash
curl http://127.0.0.1/api/health
curl "http://127.0.0.1/api/availability?house=141"
curl "http://127.0.0.1/api/availability?house=136"
```

Die Health-Route ist über Nginx erreichbar. Eine nicht konfigurierte iCal-URL führt bei der Verfügbarkeitsroute erwartungsgemäß zu HTTP 503.

## 5. Dienst verwalten

```bash
sudo systemctl status ferienhaus
sudo systemctl status nginx
sudo journalctl -u ferienhaus -f
sudo systemctl restart ferienhaus
sudo nginx -t
```

Der Node-Prozess lauscht ausschließlich auf `127.0.0.1:3000`. Von außen ist nur Nginx auf Port 80 erreichbar.

## 6. Website aktualisieren

```bash
cd /opt/ferienhaus
sudo bash deploy/update-raspberry-pi.sh
```

Das Update holt `main`, installiert Produktionsabhängigkeiten neu, spielt die Nginx-Konfiguration neu ein, prüft die Node-Syntax, startet den Dienst neu und führt einen Healthcheck aus. Die lokale `.env` wird nicht überschrieben. Lokale Änderungen an versionierten Dateien können ein Fast-Forward-Update verhindern; solche Änderungen zuerst sichern oder verwerfen.

## 7. Netzwerk: Heimnetz plus optional Tailscale Funnel

Die Grundinstallation ist nur im Heimnetz erreichbar:

- UFW blockiert standardmäßig alle eingehenden Verbindungen.
- TCP-Port 80 (Website) und TCP-Port 22 (SSH) sind ausschließlich aus dem beim Setup erkannten lokalen IPv4-Subnetz erreichbar.
- Der Node.js-Prozess lauscht nur auf `127.0.0.1:3000`; Nginx ist der einzige Netzwerkzugang zur Website.
- Im Router **keine Portfreigaben** für den Raspberry Pi einrichten. UPnP-Portfreigaben für den Pi ebenfalls vermeiden bzw. deaktivieren.
- Öffentlich wird die Seite nur über Tailscale Funnel erreichbar (siehe Abschnitt 8). Dafür ist keine Portfreigabe und keine UFW-Regel nötig, weil Funnel die Anfragen lokal an Nginx übergibt.

Nach einem Wechsel des Routers oder des lokalen IP-Subnetzes müssen die UFW-Regeln angepasst werden. Aktuelle Regeln anzeigen:

```bash
sudo ufw status numbered
ip -4 route
```

Wenn sich das LAN-Subnetz ändert, die alten LAN-Regeln entfernen und die Website-/SSH-Regeln für das neue Subnetz neu setzen. Beispiel für `192.168.178.0/24`:

```bash
sudo ufw allow from 192.168.178.0/24 to any port 22 proto tcp
sudo ufw allow from 192.168.178.0/24 to any port 80 proto tcp
```

## 8. Öffentlich erreichbar machen (Tailscale Funnel)

Tailscale Funnel macht die Website unter `https://<rechnername>.<tailnet>.ts.net` öffentlich erreichbar. Das HTTPS-Zertifikat kommt automatisch von Tailscale. Die TLS-Verbindung endet auf dem Pi, die Relay-Server von Tailscale sehen nur verschlüsselten Verkehr. Freigegeben wird nur Nginx auf Port 80. Andere Dienste auf dem Pi, zum Beispiel Paperless, bleiben privat.

Einmalig in der Tailscale-Adminkonsole:

1. **DNS** → *HTTPS Certificates* aktivieren.
2. **Access controls** → Funnel für den Pi erlauben (die Konsole bietet beim ersten `tailscale funnel` einen Link dafür an), z. B.:
   ```json
   "nodeAttrs": [{ "target": ["autogroup:member"], "attr": ["funnel"] }]
   ```

Auf dem Pi:

```bash
sudo tailscale funnel --bg 80
tailscale funnel status
```

Danach in `/opt/ferienhaus/.env` die öffentliche Adresse eintragen und den Dienst neu starten:

```bash
PUBLIC_SITE_URL=https://raspitest.<tailnet>.ts.net
sudo systemctl restart ferienhaus
```

Funnel wieder abschalten: `sudo tailscale funnel --https=443 off`.

Eine eigene Domain lässt sich mit Funnel nicht direkt einrichten. Sie kann beim Domain-Anbieter per Weiterleitung (HTTP-Redirect) auf die `ts.net`-Adresse zeigen.

Nginx vertraut `X-Forwarded-For` nur von `127.0.0.1`/`::1`, also von Funnel. So gelten Rate-Limits und das Anfrage-Limit pro echtem Besucher.

## 9. Betriebshinweise

- Die Node-API cached die H&P-Daten eine Minute im Arbeitsspeicher.
- Bei einem Neustart wird der Cache neu aufgebaut.
- systemd startet den Dienst nach einem Fehler automatisch neu und beim Booten.
- Nginx begrenzt API-Anfragen. Die Security-Header (Content-Security-Policy, HSTS mit `max-age=31536000`, `nosniff`, Referrer-Policy, X-Frame-Options, Permissions-Policy) setzt `server.mjs` für jede Antwort, Nginx fügt sie nicht noch einmal hinzu. HSTS wirkt nur über HTTPS (Funnel); im LAN per HTTP bleibt alles erreichbar. UFW blockiert Zugriffe von außerhalb des lokalen IPv4-Subnetzes.
- Der Pi sollte per LAN angebunden sein und ein zuverlässiges Netzteil sowie eine hochwertige microSD verwenden.
- Raspberry Pi 3 B+ ist für eine kleine Ferienhaus-Website geeignet, aber kein Ersatz für hochverfügbares Hosting. Strom-, SD-Karten- oder Internet-Ausfälle machen die Seite vorübergehend nicht erreichbar.
- Impressum, Datenschutzerklärung, echte Hausfotos, Bildrechte und Domain/HTTPS müssen vor dem öffentlichen Livegang abschließend geprüft werden.

## 10. Backup auf die externe Platte

`deploy/backup-raspberry-pi.sh` sichert täglich die Konfiguration des Pi und optional einen Paperless-Export auf die externe Backup-Platte. Bevor es etwas schreibt, prüft es zwei Dinge und bricht sonst ab:

- **Stromversorgung:** `vcgencmd get_throttled` darf keine aktuelle Unterspannung melden, und im Kernel-Log darf in den letzten 60 Minuten (`UNDERVOLTAGE_WINDOW_MIN`) kein `Undervoltage detected` stehen. Unter instabiler Spannung kann das NTFS-Dateisystem der Platte beschädigt werden. Ein kurzer Einbruch beim Start, wenn die Platte anläuft, blockiert das nächtliche Backup nicht; er steht dann als Hinweis im Log.
- **Richtige Platte:** Der Zielordner muss auf der Platte mit der UUID aus `BACKUP_DISK_UUID` liegen. Ist die Platte nicht eingehängt, schreibt das Skript nichts, auch nicht auf die SD-Karte.

Gesichert werden:

- `config/config-DATUM.tar.gz`: `.env` der Website (enthält Zugangsdaten), Nginx- und systemd-Konfiguration, `/etc/ferienhaus`, `/etc/fstab` sowie `cmdline.txt` und `config.txt`. Archive älter als `KEEP_DAYS` Tage werden gelöscht.
- Optional der Paperless-Export (`document_exporter`) in den Export-Ordner von Paperless, der dafür auf der Backup-Platte liegen muss.
- `LAST_SUCCESS`: Zeitpunkt des letzten erfolgreichen Laufs.

### Paperless auf die Platte umziehen (einmalig)

Solange die Platte nicht eingehängt ist, liegen die Paperless-Ordner unter `/mnt/external/paperless` auf der SD-Karte. Einfach einhängen würde sie verdecken. `deploy/migrate-paperless-to-disk.sh` erledigt den Umzug:

```bash
cd /opt/ferienhaus
sudo bash deploy/migrate-paperless-to-disk.sh
```

Das Skript prüft Stromversorgung und Platte, hält Paperless an, legt die SD-Ordner nach `/var/lib/paperless-sd-before-disk`, hängt die Platte ein, kopiert die Ordner und vergleicht jede Datei. Danach wird die Platte beim Start vor Docker eingehängt (`noauto` entfernt, alte Datei als `/etc/fstab.vor-umzug`), der leere Einhängeordner auf der SD-Karte wird mit `chattr +i` gesperrt, damit dort nie wieder Daten landen, und Paperless startet neu. Bei einem Fehler stellt es den vorherigen Zustand wieder her; gelöscht wird nichts. Die alten SD-Ordner erst entfernen, wenn Paperless ein paar Tage gut läuft.

### Einrichten

Die Platte muss eingehängt sein, und `vcgencmd get_throttled` darf keine aktuelle Unterspannung zeigen (Bit 0, also z. B. nicht `0x50005`).

```bash
cd /opt/ferienhaus
sudo install -d -m 700 /etc/ferienhaus
sudo install -m 600 deploy/backup.conf.example /etc/ferienhaus/backup.conf
sudo nano /etc/ferienhaus/backup.conf
```

In der Konfiguration `BACKUP_DIR` auf einen Ordner der eingehängten Platte setzen und, falls gewünscht, die Paperless-Werte eintragen. Den Zielordner einmalig anlegen und einen Probelauf machen:

```bash
sudo mkdir -p /mnt/external/pi-backup
sudo bash deploy/backup-raspberry-pi.sh
```

Danach den täglichen Timer (03:30 Uhr, vor dem automatischen Neustart um 04:30 Uhr) aktivieren:

```bash
sudo install -m 644 deploy/ferienhaus-backup.service deploy/ferienhaus-backup-notify.service deploy/ferienhaus-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now ferienhaus-backup.timer
systemctl list-timers ferienhaus-backup.timer
```

Schlägt ein Lauf fehl, zum Beispiel wegen Unterspannung oder weil die Platte nicht eingehängt ist, startet systemd `ferienhaus-backup-notify.service`. Es schickt eine E-Mail mit den letzten Log-Zeilen an `INQUIRY_TO` und nutzt dafür die SMTP-Einstellungen aus `/opt/ferienhaus/.env`, wie das Kontaktformular. Ein anderer Empfänger lässt sich dort mit `ALERT_TO=` setzen. Testmail ohne echten Fehler:

```bash
sudo systemctl start ferienhaus-backup-notify.service
```

Letzten Lauf prüfen:

```bash
sudo journalctl -u ferienhaus-backup -n 30 --no-pager
cat /mnt/external/pi-backup/LAST_SUCCESS
```

### Wiederherstellen

Konfiguration: das gewünschte Archiv ansehen und einzelne Dateien zurückspielen, zum Beispiel die `.env`:

```bash
tar -tzf /mnt/external/pi-backup/config/config-DATUM.tar.gz
sudo tar -xzf /mnt/external/pi-backup/config/config-DATUM.tar.gz -C / opt/ferienhaus/.env
```

Paperless: mit `document_importer ../export` in einer frischen Paperless-Installation.

Eine Platte direkt neben dem Pi schützt vor einer defekten SD-Karte, aber nicht vor Diebstahl, Brand oder Überspannung. Für wichtige Paperless-Dokumente zusätzlich eine Kopie an einem anderen Ort aufbewahren.
