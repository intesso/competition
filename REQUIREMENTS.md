# Requirements

> NOTE: currently in german


## Stakeholders

- Sportverband
- Vereine
- Wertungsrichter
- Skippers
- Speaker
- Zuschauer
- Veranstalter: wem ein Wettkampf, sein Regelwerk und seine Rekorde gehören (Verband, Cup-Organisation; z. B. Rope Skipping Swiss, Jump Rope Cup)
- Host: wer einen Wettkampf vor Ort ausrichtet, typischerweise ein Verein


## Probleme

- zu viele Fehler / Fehlerquellen
- Ineffizienz bei der Auswertung
- grosse Verantwortung / Belastung für die Wertungsrichter
- hoher zeitlicher Druck für die Wertungsrichter
- hohe Anforderungen an das Wertungsbüro
- steigende Komplexität der Wettkampfformen
- Aufwändig, bei Fehlern Resultate zu überprüfen
- zu viel Zeit zwischen den Darbietungen / Für Publikum “viel” Wartezeit zwischen Freestyles bzw. bis zur Rangverkündigung


## Ziele

- Fehler vermeiden
- Fehlerquellen reduzieren
- Vereinfachungen für Wertungsrichter (nutzerfreudlicher)
- Vereinfachungen für das Wertungsbüro
- Übersichtliche Informationen für den Speaker
- Höhere Zufriedenheit der Vereine / Verantwortliche
- Weniger Zeit beim Wechsel
- Professionalität erhöhen
- Höhere Wertschätzung der Leistungen der Skipper
- Besseres Erlebnis für Zuschauer
- Mehr Transparenz
- Live Resultate für Zuschauer
- Attraktivität für Helfer/Verantwortliche steigern
- Anmeldeprozess vereinfachen
- Vereinfachte Erstellung der Startlisten für Ropeskipping Swiss
- Allgemein verwendbar: beliebige Wettkämpfe wertungstechnisch durchführen, fehlerfrei in der Übertragung und in der Ermittlung der Resultate und Rangfolgen
- Andere Veranstalter (z. B. Cups, die heute mit Excel arbeiten) können das System für ihre Wettkämpfe verwenden
- Das Modell ist allgemein und passt auch für andere Sportarten (z. B. Leichtathletik, Kunstturnen), nicht nur für Rope Skipping


## Strategie

-> **möglichst viel digitalisieren & schulen**


## Nicht funktionale Anforderungen

- Das System muss robust laufen, auch ohne Internet
- Das System muss einfach aufbaubar sein
- die Wertungsrichter Apps sollen intuitiv bedienbar sein
- Der “Rechenkern” soll eine gute Testabdeckung mit lesbaren Tests haben
- Die Geräte (Tablets) sollen die Daten auch nach übermittlung gespeichert halten, so dass bei übertragungsfehler die Daten erneut übermittelt werden können
- Erneute Berechnungsläufe müssen zum korrekten Ergebnis führen
- Es muss möglich sein, laufend Resultat Berechnungen durchzuführen
- Die Wertung am Wettkampf muss offline auf einem Rechner vor Ort laufen können; alternativ soll das System in der Cloud betrieben werden können (Azure, im bestehenden Account von Rope Skipping Swiss)
- Das System soll auf einem beliebigen Notebook oder Computer laufen (Linux, Mac, Windows)
- Fällt der Wettkampf-Rechner aus, muss der Wettkampf auf einem Ersatzgerät weitergeführt werden können
- Das System bleibt allgemein: Der Kern (dieses Repository) enthält keine Daten eines bestimmten Veranstalters oder Wettkampfs
- Die Daten eines Wettkampfs (Regelwerk, Turnierplan, Rekorde, Tests, Ton, Resultate) sind pro Meisterschaft oder Cup zusammengefasst und vom Kern getrennt
- Für die Kategorien und Disziplinen eines Wettkampfs können Tests aufgesetzt und vor dem Wettkampf durchgeführt werden
- Ein früherer Wettkampf muss mit dem Regelwerk neu gerechnet werden können, das damals galt (umgesetzt: Regelwerk mit Versionen)
- Änderungen an Regelwerk und Turnierplan müssen einfach und sicher sein: Updates über Excel/CSV waren schmerzhaft und wurden möglichst vermieden
- Personendaten (Athleten, Vereinsverantwortliche, Wertungsrichter) stehen nicht im öffentlichen Repository; online sind sie nur für Berechtigte sichtbar


## Rahmenbedingungen (Constraints)

An den Meisterschaften von Rope Skipping Swiss (jährlich eine Einzel- und eine Team-Meisterschaft):

- Am Wettkampf werden keine persönlichen Geräte für die Wertung verwendet, um einen stabilen Betrieb zu gewährleisten
- Sämtliche involvierten Komponenten sollen aus einer Hand vorkonfiguriert bereitgestellt werden
- Die Lösung muss auf dem 5 GHz Band laufen, um Störungen im 2.4 GHz Netz vorzubeugen

An anderen Wettkämpfen (z. B. Cups ohne eigenes Tablet-Set):

- Die Wertungsrichter können eigene Handys verwenden
- Das System läuft auf einem Rechner des Veranstalters oder in der Cloud


## Komponenten

**Turner (Skipper) / Verein Verwaltung**

- CSV Import
- Online-Portal pro Meisterschaft oder Cup (noch nicht umgesetzt):
  - Die teilnehmenden Vereine registrieren sich und verwalten ihre Teilnahmen selbst
  - Pro Verein gibt es einen Verantwortlichen und einen Stellvertreter mit E-Mail-Adresse, damit man sie anschreiben und an fehlende Angaben erinnern kann
  - Einzel: die Athleten; Team: die Teams mit ihren Athleten
  - Angaben zu den Athleten wie Alter und Nationalität
  - Kategorie jeder Aufführung
  - Shows: Musik gleich mit hochladen
  - Aus den Anmeldungen entstehen Startliste und Turnierplan für das Wertungssystem

**Daten eines Wettkampfs**

- Regelwerk (Wertungsregeln, Kriterien, Kategorien, Kombinationen), Turnierplan, Rekorde, Tests und Ton gehören dem Veranstalter und sind pro Meisterschaft oder Cup zusammengefasst
- Stand November 2026: Turnierpläne und Rekordliste von Rope Skipping Swiss liegen beim Veranstalter und nicht mehr in diesem Repository; das Regelwerk liegt noch hier
- Ein Wettkampf hat einen Veranstalter und einen Host
- Einlesen vor dem Wettkampf, Sichern der Rohpunkte und Resultate danach

**Verwaltung (statt Excel/CSV-Import)** (umgesetzt für Turnierplan und Regelwerk mit csv-Dateien und für die Ranglisten-Definition als JSON-Datei; einzelne Definitionen in einem Formular bearbeiten und Excel-Dateien direkt noch nicht)

- Was heute aus Excel/CSV eingelesen wird (Regelwerk, Turnierplan, Ranglisten-Definition), wird im System verwaltet
- Einlesen aus Excel/CSV direkt in der Verwaltung, mit Vorschau: was ist neu, was ändert sich, was fällt weg; übernommen wird alles oder nichts
- Einzelne Einträge direkt bearbeiten (Start verschieben, Athletin ersetzen, Wertungsrichter-Zuteilung ändern, Kategorie oder Kriterium anpassen)
- Änderungen an Starts, die schon gewertet sind, werden angezeigt und brauchen eine Bestätigung
- Export zurück nach Excel/CSV
- Ohne Neustart und ohne Build

**Rekorde**

- Rekorde werden pro Veranstalter separat geführt (z. B. Schweizer Rekorde, Rekorde des Jump Rope Cup); die Bezeichnung ist nicht fest im System, sie gehört zur Rekordliste (umgesetzt)

**Programm Ablauf (Disziplin / Gruppe / Personen)**

- Queuing System
- mit Steuerung des aktuellen Programms

**Wertung**

- Eingabe via App an Tablet
- Rechnen / Zusammenführen der Ergebnisse auf dem Wettkampfbüro Rechner
- Betrieb vor Ort ohne Internet, alternativ in der Cloud

**Anzeigen / Auswertungen**

- Ranglisten
- Live Anzeige der Punkte
- Erstellung der Diplome


## Out of Scope

- Live Benachrichtigungen für Zuschauer auf persönlichen Handys


## Ausbaupotentiale

- Mit dem gleichen Programm Startlisten, Wertungsrichterblätter, Ranglisten, Diplome… erstellen
- aktive Springerinnen erfassen → automatische Einteilung in richtige Alterskategorien
- Vereinfachungen für Organisatoren (Werbeanzeigen etc.)
- Möglichkeit von “Zwischen” Siegerehrungen ohne Mehraufwand
- Live Resultate (personalisiert)
- Unmittelbare Anzeige neuer Rekorde nach Durchlauf (umgesetzt: Queue-Dashboard und öffentliche Anzeigen)
- Erinnerungshilfen für Wertungsrichter z.B. Frühstart
