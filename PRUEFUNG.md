# Lesesteg 1.0.0 · Prüfprotokoll

Stand 21. Dezember 2026. Die SHA-256-Summen im Paket identifizieren die ausgelieferten Dateien. Die Browserläufe verwenden diese Anwendungsdateien.

| Datei | SHA-256 |
| --- | --- |
| index.html | `3025384398301d21a3505418e84ce5f49257fa9783b06924eee1baccc76d5b77` |
| sw.js | `85fe3c649e73916c87e4ad5bd82e36867022b6f86c49b1d08001c7a16e42c3a1` |

## Verfahren

Playwright 1.65.0 steuert Chromium 158.0.8127.18 und WebKit 27.2 auf macOS nacheinander. Jede Engine öffnet die lokale Datei und einen eigenen Ursprung auf 127.0.0.1. Die Beispiele stammen aus der Anwendung. Die übrigen Daten sind eigens erzeugte Testdateien ohne echte Kontakte. Der Testordner im Quellprojekt enthält die Eingaben als Generator in `tests/fixtures.mjs`, die Prüfungen in `tests/check.mjs` und die Paketprüfung in `tests/package.py`.

## Ziele und Belege

| Ziel | Geprüfte Wirkung |
| --- | --- |
| Einstieg | Leeres Profil ohne Titel, getrennte Beispielbibliothek, Zurücksetzen und Rückkehr zum unveränderten eigenen Bestand. |
| Lokaler Import | Echte Dateiauswahl für UTF-8-Text, Markdown, HTML mit Begleitbild, Multipart-EML mit Quoted Printable, dreiseitiges PDF und komprimiertes EPUB mit zwei Kapiteln in abweichender Reihenfolge. Die Leseansicht enthält jeweils den erwarteten Text. |
| Externe Inhalte | Eingebaute Skripte und Ereignisattribute bleiben wirkungslos. Testbilder von außen, eingebettete Fremdseite und Stylesheets erzeugen keine Zugriffe. Dokumentiert werden Browseranfragen und Zugriffe des lokalen Testservers. Eine übergroße ZIP-Komponente wird abgewiesen. |
| Quelladresse | URL ohne Abruf speichern, anschließend per ausdrücklicher Aktion einen lokalen Artikel mit CORS-Freigabe einlesen. Bei fehlender Freigabe am Dateiursprung oder HTTP-Fehler am Testursprung erscheint die Ausweichmöglichkeit. Ein als Schlüssel erkennbarer Parameter wird abgewiesen. |
| PDF | Gerenderte Pixel im Canvas, Seitenwechsel, echte Textschicht. In Chromium wird die zweite gleiche Passage auf Seite 2 mit der Maus aufgezogen. WebKit verwendet eine programmatische DOM-Textauswahl. Der Test vergleicht den tatsächlichen Text und Offset der markierten Stelle nach Wechsel zwischen PDF und Textmodus, Suche, Wiederöffnung und Sicherungsimport. |
| EPUB | Lesereihenfolge gemäß spine, Kapitelwahl und lokales Bild mit gelesener Pixelbreite. Am zweiten identischen Vorkommen im zweiten Kapitel wird eine Markierung angelegt und später über die Suche angesprungen. |
| Suche und Ordnung | Änderungen an Titel, Sammlung, Schlagworten und Ablage, Sortierung, Formatfilter, Volltext- und Notiztreffer mit Kontext sowie Sprung auf den richtigen Zeichenbereich. |
| Markierungen | Mint- und Lavendelmarkierungen samt Notizen an verschiedenen Stellen. Über die Textstellensuche wird eine weitere Markierung erstellt und über den Stift entfernt. |
| Lesestand | Schließen eines Tabs nach dem automatischen Speichern bei 54 Prozent, danach Wiederöffnung im selben Browserkontext und Vergleich des tatsächlichen Scrollverhältnisses mit weniger als einem Prozentpunkt Abweichung. |
| Browser beenden und neu starten | `tests/restart.mjs` öffnet die Datei in einem eigenen persistenten Profil im Offlinemodus, importiert einen langen Text und schließt den gesamten Browser. In beiden Engines wird nach einem erneuten Prozessstart im selben Profil die Scrollposition von 61 Prozent wiedergefunden. |
| Export | Echte Downloads für Markdown und JSON mit Quelle, Kapitel beziehungsweise Seite und Autor sowie eine separat gelesene Aufgabendatei mit Fälligkeit, Titel, Zitat und Kennung des Formats. |
| Sicherung | Titel löschen, vorherigen Stand über automatische Sicherung wiederherstellen, ungültiges JSON-Schema und manipuliertes Zitat zurückweisen, Sicherungsdownload mit acht Titeln in einen frischen Browserkontext einlesen und PDF-Ziel prüfen. |
| Gleichzeitige Tabs | Änderungen von A nach B bei offenem fremden Entwurf und zurück ohne Neuladen. Export in A nach Änderung aus B geprüft. Bei konkurrierenden Metadaten bleibt der verworfene Schreibversuch als Entwurf sichtbar. |
| Offline | Browser auf offline stellen, neu laden und zuvor gespeicherten Titel mit PDF-Markierung wieder öffnen. Am Loopback-Ursprung wird zuvor auf die Bereitschaft des Service Workers gewartet. |
| Lesen und Vorlesen | Leseschrift, Größe, Zeilenabstand, Breite, Dunkelmodus und zusätzlicher Kontrast bedient. Chromium meldete lokale Stimmen, Auswahl und Tempo sowie Start, Pause, Fortsetzen und Stopp wurden über die Oberfläche bedient. WebKit meldete im Testprofil keine Stimmen, der Start blieb gesperrt. |
| Layout | Desktop 1360 × 920, 320 × 688, 390 × 844 und Querformat 756 × 330. Breitenprüfung auf Dokumentebene sowie Sichtprüfung ausgewählter Aufnahmen von Bibliothek, Menü, PDF und Lesemodus. |
| Ergänzende Datei-Tests | Tastatursuche mit weiteren Treffern, Pfeiltasten, Quellenanzeige nach Bearbeitung, gespeicherten Link um Text ergänzen. Simulierte Ausfälle von IndexedDB und Web Storage sowie eine simulierte ältere WebMCP-Schnittstelle mit Ablehnung, Zustimmung und Abmeldung prüfen die bedingten Wege. |
| WebMCP im Browser | `tests/webmcp.mjs` prüft in eigenen Profilen Chromium 158 unverändert und mit `--enable-blink-features=WebMCP` lokal und am Loopback-Ursprung. Ohne Schnittstelle fehlt der Freigabeknopf. Mit aktivierter API ergibt `document.modelContext.getTools()` vor Freigabe eine leere Liste, danach ausschließlich `lesesteg_count`. Bei zwei fiktiven Titeln liefert `executeTool(tool, {})` nach Ablehnung `"Keine Freigabe"` und nach Bestätigung `"2"`. Abmeldung über AbortController ergibt wieder eine leere Liste. Alter Aufruf abgewiesen, Freigabe nach Neuladen erloschen. |
| Paket | Nur HTML, optionaler Service Worker, Hinweise, Prüfsummen und Lizenztexte. CRC-Prüfung aller Einträge und SHA-256-Vergleich nach dem Entpacken. |

## Grenzen

Die Prüfungen belegen diese Abläufe mit dem genannten Material. Sie ersetzen keine vollständige Prüfung aller Browser, Dateivarianten, Fehlerkombinationen oder Speichergrenzen. Es gab keinen Test mit fremden Live-Diensten, persönlichen Bibliotheken oder echten Agenten. Die lokale Vorlesesteuerung wurde funktional bedient, ohne akustische Abnahme oder Messung der Wiedergabequalität. Keine reale Geräte-, Safari-, Screenreader- oder Barrierefreiheitsabnahme. Bildschirmgrößen sind Browserfenster. Tab-Schließen nach der automatischen Speicherung und Offline-Neuladen sind kein Stromausfall oder Betriebssystemabsturz. Die Überprüfung der Netzwerkzugriffe betrifft die App und den lokalen Testserver. Keine Aussage zu Hintergrunddiensten des Betriebssystems.

Weitere Grenzen, Quellen und Lizenzen stehen in [README.md](README.md).
