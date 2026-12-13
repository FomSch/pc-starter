# PC Starter

PC-Steuerung auf einem Raspberry Pi: GPIO-Impuls senden, Erreichbarkeit per Ping prüfen und den Verlauf im Browser ansehen. Die neue Oberfläche liegt unter `/` und `/dashboard`, die bisherige unter `/legacy`.

## Auf dem Pi starten

Voraussetzungen sind Node.js und npm, `ping`, `bash`, `gpioset` und die passenden Zugriffsrechte für den GPIO. Die vorhandene Pi-Installation verwendet Node 16.3 und npm 7.

1. Im Projektverzeichnis `npm ci --omit=dev` ausführen.
2. Die bestehende `config.json` beibehalten. Bei einer Neuinstallation `config.example.json` nach `config.json` kopieren und `serverip` auf die lokale Adresse des PCs setzen. Die Datei enthält gerätespezifische Daten und wird nicht eingecheckt.
3. Optional `remoteAccessPort` als Portnummer des gewünschten TCP-Fernzugriffsdienstes setzen; `null` deaktiviert die Prüfung. Ein erreichbarer Port bestätigt keine erfolgreiche Anmeldung.
4. Mit `npm start` starten. Die Seite ist auf Port 3001 erreichbar. Der vorhandene systemd-Dienst kann weiterhin `server.js` im Projektverzeichnis starten.

Die neue Steuerung prüft vor einem Impuls den Ping-Status und verfolgt die Erreichbarkeit anschließend bis zu 90 Sekunden. Start und Herunterfahren verwenden die bestehenden Skripte und lösen auf der bisherigen Hardware denselben Taster aus. **Keine Ping-Antwort beweist nicht, dass der PC ausgeschaltet ist.** Wenn ein laufender PC Ping blockiert, kann ein Startimpuls ihn ausschalten; die Oberfläche verlangt deshalb eine Bestätigung.

Die Ereignisse werden lokal in `pc-activity.jsonl` gespeichert; diese Datei und `config.json` bleiben außerhalb von Git. Die Anwendung bietet selbst keine Anmeldung und ist für ein vertrauenswürdiges privates Netz beziehungsweise Zugriff über Tailscale vorgesehen.

## Entwicklung und Prüfung

`npm test` prüft die Steuerlogik mit simulierten Geräten. Vor dem Einsatz auf dem Pi müssen Konfiguration, GPIO-Skripte, tatsächlicher Ping und Fernzugriff mit der Hardware geprüft werden. Der bisherige Dienst und dessen Konfiguration werden durch lokale Änderungen nicht automatisch ersetzt.

Die neue API bietet `GET /api/control/status`, `GET /api/control/activity` sowie `POST /api/control/start` und `POST /api/control/shutdown`. Die bisherigen Endpunkte bleiben für die alte Oberfläche verfügbar.
