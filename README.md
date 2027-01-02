# Regenradar

Minimale statische PWA fuer ein datensparsames Regenradar mit festem Heidelberg-Ausschnitt.

## Cloudflare-Test auf dem Branch `regenradar-cache`

Diese Version läuft separat unter einer öffentlichen `workers.dev`-Adresse. Die GitHub-Pages-App auf `main` bleibt unverändert.

### Vom Handy aus einrichten

1. Im eigenen Browser [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) öffnen, **Create application** wählen und einen **Worker** aus GitHub importieren.
2. Wenn GitHub nach der Freigabe fragt, **Only select repositories** wählen. Nur **ThisIsBert/Regenradar** auswählen und bestätigen.
3. Das Repository auswählen. Bei Bedarf die erweiterten Einstellungen öffnen und die folgenden Werte prüfen.

| Feld | Einstellung |
| --- | --- |
| Worker-Name | `regenradar` |
| Git branch / Production branch | `regenradar-cache` |
| Root directory | Repository-Wurzel, Standard beibehalten |
| Build command | leer lassen |
| Deploy command | `npx wrangler deploy` |
| Builds für weitere Branches | deaktivieren, falls angeboten |

4. **Deploy** wählen und die ausgegebene `workers.dev`-Adresse öffnen. Bei einem kostenpflichtigen Angebot abbrechen. Für diesen Test genügen Workers Free und Workers KV. Der Import benötigt weder eine eigene Domain noch R2 oder manuell eingetragene Schlüssel.

Cloudflare baut spätere Commits auf dem verbundenen Branch automatisch. Den Build stößt Wrangler über `worker/build.mjs` an. Die [KV-Bindung](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning) namens `RADAR` und der [Zeitplan](https://developers.cloudflare.com/workers/configuration/cron-triggers/) stehen in `wrangler.jsonc`.

Bei einem bereits verbundenen Worker unter **Einstellungen → Build → Branch control** den [Produktionsbranch](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/#change-production-branch) prüfen. Steht dort `main`, auf `regenradar-cache` wechseln und speichern. Der nächste Push auf diesen Branch startet den Build für die Testversion.

### Prüfen

- Die erste Zeile unter der Zeitleiste zeigt die Quelle des ausgewählten Bildes. Die zweite zählt die Cache-Treffer für die zwölf zurückliegenden Bilder und das Bild in der Mitte. Die zwölf Prognosen rechts kommen direkt vom DWD und zählen nicht mit. Beim Laden bleibt eine der fünf parallelen Anfragen für den Verlauf verfügbar, solange dort noch Bilder ausstehen.
- Die App wechselt alle fünf Minuten zum nächsten Bild. Zum Beispiel soll das Bild von 14:20 ab 14:25 sichtbar sein. Der Worker ruft es um 14:24 ab und prüft um 14:26, ob es im Speicher liegt. Nur bei einer Lücke fragt er den DWD erneut an. Vor 14:25 liefert der Worker dieses Bild auch dann nicht aus, wenn es bereits vorliegt.
- Der Worker speichert nur geprüfte PNGs mit einer DWD-Referenzzeit ab der Bildzeit. Bei einem fehlenden Bild oder nach 900 ms Wartezeit wechselt die App für diesen Zeitpunkt zu **DWD direkt**. Auch während der Verteilung eines neuen Bildes in Cloudflare KV ist das möglich.
- Cloudflare kann bis zu 15 Minuten brauchen, um die Zeitpläne zu aktivieren. Der Verlauf füllt sich über die erste Stunde. Bleibt der Zähler bei null, im Cloudflare-Dashboard die beiden Zeitpläne und die KV-Bindung prüfen.
- Pro Lauf wird höchstens ein PNG gespeichert. Bei regulärem Betrieb sind das 288 Schreibvorgänge und 288 Kontrollabrufe am Tag, zuzüglich der Bildabrufe der App. Die Bilder laufen nach 90 Minuten ab. [KV-Freigrenzen](https://developers.cloudflare.com/kv/platform/pricing/) gelten pro Konto. Andere Projekte zählen mit.
- Der Zeitplan läuft auch bei geschlossener App. Um den Test zu beenden, den Worker in Cloudflare löschen und bei Bedarf den zugehörigen KV-Namespace entfernen. Die GitHub-Verbindung allein zu trennen beendet den Zeitplan nicht.

### Lokal prüfen

Mit Node.js 24 im Projektordner `npm ci`, `npm test` und `npx wrangler deploy --dry-run` ausführen. `npx wrangler dev --local` startet die lokale Variante mit eigenem Speicher. Eine normale statische Auslieferung ohne den Worker-Build ruft weiter nur die DWD-Bilder ab.

## Enthalten

- Leaflet-Karte fuer Heidelberg mit begrenztem Pan/Zoom und entsaettigter OpenStreetMap-Standardkarte (ohne API-Schluessel)
- Radar als DWD-WMS-Overlay
- Beim Laden zuerst ein zeitlich explizites Radarbild, danach automatisches Laden der Filmframes (`-60/+60 min` in 5-Minuten-Schritten)
- Radar-Anfragen enden nach maximal 20 Sekunden; fehlt das aktuelle Bild, werden bis zu zwei aeltere 5-Minuten-Slots versucht und als verzoegert gekennzeichnet
- Die statische Version versucht die beiden vorherigen Zeitpunkte nach 1,5 und 3 Sekunden. Mit Cloudflare startet der erste dieser Abrufe sofort, der zweite nach 1,5 Sekunden, falls noch kein Bild sichtbar ist. Eine frueher verfuegbare Vorschau zeigt ihren Zeitstempel, bis das neueste verfuegbare Bild feststeht.
- Das Ladesymbol verschwindet mit dem ersten Bild; der Zeitverlauf wird schrittweise bedienbar. Fehler und unvollstaendige Filme werden angezeigt
- Fehlgeschlagene Anfragen werden nicht behalten; fruehere Prognoseframes werden bei Aktualisierungen auch im Browser neu geladen
- Kein Auto-Play: Navigation nur per Scrubbing ueber die Zeitleiste
- Zeitleiste signalisiert Verfuegbarkeit (grau ohne Verlauf, blau ab zwei geladenen Bildern)
- 14 explizite Stundenintervalle in Heidelberger Ortszeit; Temperatur/Bewoelkung am Intervallbeginn, Niederschlagsmenge und -wahrscheinlichkeit aus dem Datensatz am Intervallende (Bright Sky bilanziert die vorherige Stunde)
- SVG-Tropfen ausschliesslich nach Menge, Wahrscheinlichkeit separat in Prozent, fehlende Werte als Fragezeichen; Symbole fuer Gewitter, Schnee, Schneeregen, Hagel und Nebel
- Atmosphaerische Wolkenhintergruende mit kontrastreichen Beschriftungen; Tag/Nacht nach angenaehertem Sonnenstand fuer Heidelberg (NOAA: https://gml.noaa.gov/grad/solcalc/solareqns.PDF)
- Rohdaten-Cache fuer 15 Minuten; Stundenwechsel werden bei sichtbarer App alle 30 Sekunden und bei Rueckkehr geprueft. Fehlgeschlagene Aktualisierungen behalten noch passende Daten mit einem Hinweis
- Pull-to-refresh fuer manuelles Nachladen
- PWA-Basis mit `manifest.webmanifest` und `sw.js` (App-Shell-Caching)
- OSM-Tiles nutzen den Browser-HTTP-Cache gemaess den Server-Headern; Leaflet-CDN-Dateien werden lokal per Service Worker cache-first bedient

## Start lokal

- Dateien direkt mit einem statischen Webserver ausliefern (nicht ueber `file://`), z. B. VS Code Live Server.

## Deploy auf GitHub Pages

- Repo-Inhalt direkt auf Pages veroeffentlichen
- Alle Pfade sind relativ gehalten und damit mit Project-Pages kompatibel

## Tests

- `node --test tests/*.test.cjs` (Node.js, keine Zusatzpakete)
- Simuliert langsame/fehlgeschlagene Bildanfragen, Abbruch und Wiederholung, fehlende aktuelle Slots, progressive Zeitleiste und Cache-Aktualisierung
- Prueft Stundenintervall-Zuordnung, Datenluecken, Menge/Wahrscheinlichkeit, besondere Wetterlagen, Sonnenstand, Sommerzeit und Prognose-Cache mit Fehlerbehandlung
