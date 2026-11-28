# Speed live – Prototyp

Klickbarer Prototyp für die Live-Zählung beim Speed (Ersatz für Skiptraq). Ohne Abhängigkeiten.

```bash
node prototype/live-speed/server.mjs
```

Alle Geräte im selben WLAN öffnen `http://<IP-des-Laptops>:8090` (der Server gibt die Adresse aus).

| Seite | Gerät | Zweck |
| --- | --- | --- |
| `control.html` | Laptop Kampfrichter / Music Master | Slot, Plätze (1–8), Track wählen, Start-Ablauf, Status der Zähler |
| `counter.html` | Tablet oder eigenes Handy | Platz + Zähler-Nr. wählen, tippen (oder Leertaste / Clicker), Fehlstart, bestätigen |
| `display.html` | Beamer per HDMI, Vollbild | 1–8 Plätze live; `?stations=1,2,3,4` für einen zweiten Beamer |

- Die Tracks kommen aus `SOUNDS_DIR` (Standard `/Users/andineck/dev/tmp/01_Wettkampfsignale`); sie liegen nicht im Repo.
  Start- und End-Beep sind pro Track ausgemessen (`TRACKS` in `server.mjs`).
- Der Live-Score rechnet mit `public/engine.js`: eine wortgleiche Kopie der Node-RED-Funktionen
  (`calculate(Sub)CriteriaPoints`, `calculateAggregatedCriteriaPoints`).
- «Fehlende Zähler simulieren» füllt nicht verbundene Zähler mit Zufallswerten; «Ohne Ton» startet ohne Track (Start-Beep in 3 s).
- Zustand nur im Speicher, ohne Login. Der Prototyp ist nicht mit der Datenbank der Competition-App verbunden.
