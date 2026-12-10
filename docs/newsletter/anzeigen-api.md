# Anzeigen-API für das Basel Briefing

Der Newsletter-Editor von We.Publish setzt die gebuchten Anzeigen **schon beim
Erstellen einer Ausgabe** als Blöcke ein, einen pro Anzeige, in der Reihenfolge
der Buchung. Die Autorin zieht danach die übrigen Elemente zwischen die
Anzeigen und kann im Text noch Tippfehler korrigieren. Ist die API nicht
erreichbar, füllt sie die Anzeigen von Hand aus.

Die Anzeigen-Verwaltung bleibt die Quelle: Sie bestimmt, was an welchem Tag
läuft, und zeigt den Werbekunden die Vorschau. Dieses Dokument beschreibt, was
die API dafür liefern muss.

Anders als bei Sokrates und beim Dienstplan fragt **der We.Publish-Server** die
API ab, nicht der Browser. Er übernimmt die Bilder in den Mailchimp-Dateimanager
und braucht dafür den Mailchimp-Schlüssel, der nur auf dem Server liegt. Deshalb
ist kein CORS nötig, und die API kann ein Token verlangen.

## Kurzfassung

|          |                                                                          |
| -------- | ------------------------------------------------------------------------ |
| Methode  | `GET`, sonst nichts                                                      |
| Adresse  | `https://<host>/api/newsletter/anzeigen/<JJJJ-MM-TT>`                    |
| Zugriff  | optional `Authorization: Bearer <token>`                                 |
| CORS     | nicht nötig                                                              |
| Antwort  | `application/json; charset=utf-8`                                        |
| Caching  | `Cache-Control: no-store`                                                |
| Timeout  | Der Server wartet 15 Sekunden, pro Bild 20 Sekunden.                     |

Auf dem We.Publish-Server wird eingetragen:

```
NEWSLETTER_ADS_URL=https://<host>/api/newsletter/anzeigen
NEWSLETTER_ADS_TOKEN=<token>        # optional; nötig für die Vorschau (Abschnitt 3)
```

Ohne `NEWSLETTER_ADS_URL` ist alles aus. Das ist der Fall bei allen Medien ausser
Bajour.

## 1. Die Anzeigen einer Ausgabe

```
GET /api/newsletter/anzeigen/2026-12-10
```

`<JJJJ-MM-TT>` ist das **Erscheinungsdatum des Newsletters** in Schweizer Zeit,
wie beim Dienstplan. Das Briefing geht werktags um 06:00 raus. Wer am Mittwoch
um 15 Uhr eine Ausgabe erstellt, bekommt die Anzeigen vom Donnerstag; wer am
Freitag nach 06:00 eine erstellt, die vom Montag.

### Antwort `200`

```json
{
  "datum": "2026-12-10",
  "anzeigen": [
    {
      "id": "adev-2026-12",
      "version": "3",
      "reihenfolge": 1,
      "kennzeichnung": "Anzeige",
      "praesentiert_von": "ADEV Energiegenossenschaft",
      "farbe": "#A9EEA7",
      "bild": {
        "url": "https://ads.example.ch/bilder/adev-oekowaerme.gif",
        "alt": "Wärmeverbund der ADEV",
        "credit": "Bild: zVg"
      },
      "link": "https://adev.ch",
      "titel": "Nicht nur über Klimaschutz reden.",
      "text": [
        "Mit einer Beteiligung an der [ADEV Ökowärme AG](https://adev.ch) investierst du in **konkrete Energieprojekte** und unterstützt den Ausbau einer **klimafreundlichen Wärmeversorgung**.",
        "Die ADEV plant, baut und betreibt Wärmeverbünde in unserer Region.",
        "Ab 700 Franken bist du dabei."
      ],
      "button": {
        "text": "Beteilige dich hier!",
        "link": "https://adev.ch/bajour"
      }
    },
    {
      "id": "baiushki-advent",
      "version": "1",
      "reihenfolge": 2,
      "kennzeichnung": "🎁 Adventsverlosung 🎁",
      "praesentiert_von": "BAIUSHKI",
      "bild": { "url": "https://ads.example.ch/bilder/baiushki.png", "alt": "Schmuck von BAIUSHKI", "credit": "Bild: zVg" },
      "link": "https://baiushki.com/",
      "titel": "Schmuck für immer",
      "text": ["Zu gewinnen gibt es **1 von 4 Geschenkkarten** im Wert von je CHF 80."],
      "button": { "text": "Mach hier mit!", "link": "https://tsueri.typeform.com/to/BjmBmfy6" }
    }
  ]
}
```

Nur **gebuchte und freigegebene** Anzeigen kommen in die Liste. Ein freier Platz
fehlt einfach. Gibt es an einem Tag keine Anzeige: `"anzeigen": []`.

| Feld                     | Pflicht | Bedeutung                                                                                                                       |
| ------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `datum`                  | nein    | Das abgefragte Datum, als Kontrolle. Weicht es ab, verwirft der Server die Antwort.                                             |
| `anzeigen[].id`          | ja      | Feste Kennung der Buchung. Bleibt gleich, wenn die Anzeige geändert wird.                                                       |
| `version`                | nein    | Ändert sich bei jeder inhaltlichen Änderung. Fehlt sie, gilt der Inhalt selbst als Version. Siehe «Neu laden».                  |
| `reihenfolge`            | nein    | Position im Newsletter, 1 zuerst. Fehlt sie, gilt die Reihenfolge der Liste. Es dürfen mehr als drei Anzeigen sein.             |
| `kennzeichnung`          | nein    | Fett im oberen Kasten. Leer = «Anzeige».                                                                                        |
| `praesentiert_von`       | nein    | Ergibt «- präsentiert von … -» unter der Kennzeichnung.                                                                         |
| `farbe`                  | nein    | Hintergrund der drei Kästen, genau `#rrggbb`. Leer oder ungültig = `#A9EEA7`.                                                   |
| `bild.url`               | nein    | Das Bild, siehe unten.                                                                                                          |
| `bild.alt`               | nein    | Alt-Text, für Screenreader und blockierte Bilder.                                                                               |
| `bild.credit`            | nein    | Steht kursiv in Klammern unter dem Bild: «(Bild: zVg)».                                                                         |
| `link`                   | nein    | Ziel des Bild-Links. `https://`.                                                                                                |
| `titel`                  | ja\*    | Fett über dem Text.                                                                                                             |
| `text`                   | ja\*    | Ein Absatz pro Eintrag. Ein einzelner String wird an Leerzeilen getrennt.                                                       |
| `button.text`, `.link`   | nein    | Die letzte Zeile, «👉 Beteilige dich hier!», als Link.                                                                          |

\* Mindestens eines von `titel`, `text` oder `bild`. Eine Anzeige ohne alles gilt
als freier Platz und wird nicht verschickt.

Der Kasten «Deine Anzeige bei uns im Basel Briefing? Mehr erfahren.» unter jeder
Anzeige kommt vom Newsletter, nicht von der API.

### Text

Kein HTML. Erlaubt sind dieselben Auszeichnungen wie im Editor:

- `**fett**`
- `[Linktext](https://…)`
- Zeilen mit `- ` am Anfang werden zu einer Aufzählung

Links nur mit `https://`, `http://` oder `mailto:`.

**Verboten sind Mailchimp-Platzhalter** wie `*|FNAME|*` oder `*|EMAIL|*`, in allen
Feldern. Mailchimp würde sie mit den Daten der Leser*innen füllen. Eine Anzeige
mit `*|` oder `|*` wird verworfen.

Klicks und Öffnungen zählt Mailchimp. Die API muss dafür nichts liefern, kein
Zählpixel und keine Weiterleitung. UTM-Parameter in den Links sind möglich.

### Bild

Der Server lädt das Bild herunter und speichert es im Mailchimp-Dateimanager im
Ordner «Newsletter-Anzeigen». Das Mail lädt nie etwas von der Anzeigen-API.

- Adresse mit `https://`, ohne Login abrufbar
- PNG, JPEG oder GIF. **Kein WebP**, das zeigt Outlook nicht.
- Höchstens 5 MB
- Mindestens 1152 px breit für scharfe Darstellung auf Retina; angezeigt wird es 576 px breit
- Bei einem animierten GIF muss das erste Bild allein verständlich sein, Outlook zeigt nur dieses
- Der Server erkennt ein Bild an seinem Inhalt: Dasselbe Bild liegt nur einmal in Mailchimp, ein neues Bild unter der alten Adresse wird neu übernommen.
- Nur öffentliche https-Adressen, auch nach Weiterleitungen (höchstens drei).

Lässt sich ein Bild nicht übernehmen, kommt die Anzeige ohne Bild in den
Newsletter, und der Editor zeigt den Grund. Beim nächsten «Anzeigen laden» wird
das Bild erneut versucht.

### Fehler

| Status       | Bedeutung                                                     |
| ------------ | ------------------------------------------------------------- |
| `200`        | Auch wenn die Liste leer ist.                                 |
| `401`, `403` | Token fehlt oder ist falsch.                                  |
| `5xx`        | Panne. Der Editor meldet sie, die Anzeigen kommen von Hand.   |

Eine einzelne ungültige Anzeige verwirft der Server. Ihr Platz bleibt leer, mit
dem Grund als Hinweis im Editor, damit sie von Hand ausgefüllt werden kann. Die
übrigen kommen trotzdem.

## 2. Was der Newsletter damit macht

**Neue Ausgabe:** Die Anzeigen kommen in der gelieferten Reihenfolge vor die
Fusszeile. Die Autorin zieht die übrigen Blöcke dazwischen.

**Ausgabe duplizieren:** Die Anzeigenblöcke der Vorlage bleiben, wo sie sind.
Die erste Anzeige des neuen Tages kommt an die Stelle des ersten Blocks, die
zweite an die des zweiten und so weiter. Zusätzliche Anzeigen kommen hinter die
letzte, überzählige Plätze fallen weg. Die Anzeigen des Vortags gehen nie mit.

**Neu laden** (Knopf «Anzeigen laden» im Anzeigenblock): Es gilt dieselbe Regel.
Ein Block mit derselben `id` und derselben `version` behält seinen Inhalt mitsamt
den Korrekturen der Autorin, auch wenn er wegen einer neuen oder weggefallenen
Buchung an einen anderen Platz rückt. Bei einer neuen `version` wird er ersetzt.
Würde das Laden eine von Hand ausgefüllte Anzeige ersetzen, fragt der Editor
zuerst.

**API nicht erreichbar:** Beim Duplizieren werden die Anzeigenblöcke geleert,
bei einer neuen Ausgabe kommt ein leerer Block vor die Fusszeile. Ein leerer
Block wird nicht verschickt. Im Editor steht dann «Freier Anzeigenplatz», und
die Autorin lädt die Anzeigen neu oder füllt sie von Hand aus. Für ein Bild von
Hand gibt es «Bild zu Mailchimp übernehmen». Ein Anzeigenbild, das nicht im
Mailchimp-Dateimanager liegt, sperrt das Veröffentlichen.

**Keine Werbe-API eingerichtet:** Beim Duplizieren werden die Anzeigenblöcke
der Vorlage geleert, eine neue Ausgabe bleibt ohne Anzeigenblock.

## 3. Vorschau für die Werbekundschaft

Die Anzeigen-Verwaltung zeigt den Werbekunden ihre Anzeige so, wie sie im
Newsletter erscheint. Damit das Aussehen nur an einem Ort gepflegt wird,
zeichnet **We.Publish** die Vorschau, mit demselben Code wie den Newsletter:

```
POST <API von We.Publish>/newsletter-ads/preview
Authorization: Bearer <NEWSLETTER_ADS_TOKEN>
Content-Type: application/json

{ "datum": "2026-12-10", "anzeige": { …ein Eintrag aus «anzeigen»… } }
```

Antwort `200`:

```json
{
  "html": "<!DOCTYPE html …>",
  "design": { "label": "Anzeige", "background": "#A9EEA7", "link": "#ff0d63", "…": "…" }
}
```

- `html` ist ein vollständiges Mail mit nur dieser Anzeige. Das Bild wird
  von der Adresse in `bild.url` geladen und nicht nach Mailchimp kopiert.
- `design` sind Farben, Schrift und feste Texte der Anzeige
  (`theme.ad`), für die Notfallseite der Anzeigen-Verwaltung.
- Die Anzeige wird gleich geprüft wie beim Laden in eine Ausgabe. Was dort
  verworfen würde, gibt hier `400` mit dem Grund in `message`.
- `401`: Token fehlt oder ist falsch. `404`: Auf dem Server ist kein
  `NEWSLETTER_ADS_TOKEN` gesetzt; dann gibt es den Endpunkt nicht.

Der Token ist derselbe, mit dem We.Publish die Anzeigen holt.

## 4. Zum Ausprobieren

```
curl -s https://<host>/api/newsletter/anzeigen/2026-12-10 \
  -H 'Authorization: Bearer <token>' | jq
```
