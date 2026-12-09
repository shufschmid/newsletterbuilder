# Dienstplan-API für das Basel Briefing

Der Newsletter-Editor von We.Publish setzt im Basel Briefing oben die Begrüssung:
«Guten Morgen _|FNAME|_», daneben das Foto der Autorin oder des Autors der Ausgabe,
verlinkt auf die Autorenseite. **Wer die Ausgabe schreibt, soll künftig aus dem
Dienstplan kommen.** Dieses Dokument beschreibt, was die API dafür liefern muss.

Das Setup ist wie bei der Sokrates-Rückführung: öffentlich, nur lesend, ohne Login.
Der Editor fragt die API direkt aus dem Browser ab.

## Kurzfassung

|            |                                                                         |
| ---------- | ----------------------------------------------------------------------- |
| Methode    | `GET`, sonst nichts                                                     |
| Adresse    | `https://<host>/api/newsletter/dienst/<JJJJ-MM-TT>`                     |
| Zugriff    | öffentlich, ohne Token, ohne Cookies                                    |
| CORS       | `Access-Control-Allow-Origin: *`                                        |
| Antwort    | `application/json; charset=utf-8`                                       |
| Caching    | `Cache-Control: no-store` (oder höchstens `max-age=60`)                 |
| Cloudflare | Ausnahme in Cloudflare Access für `/api/newsletter/*`, wie bei Sokrates |

## 1. Wer schreibt die Ausgabe?

```
GET /api/newsletter/dienst/2026-12-10
```

`<JJJJ-MM-TT>` ist das **Erscheinungsdatum des Newsletters** in Schweizer Zeit,
nicht das Datum, an dem geschrieben wird. Das Briefing geht werktags um 06:00 raus.
Die Ausgabe vom Montag wird am Freitag oder am Wochenende vorbereitet, der Editor
fragt dann trotzdem nach dem Montag.

### Antwort `200`

```json
{
  "datum_newsletter": "2026-12-10",
  "autorin": {
    "name": "Lea Meister",
    "slug": "lea-meister",
    "profil_url": "https://bajour.ch/author/lea-meister",
    "bild_url": "https://mcusercontent.com/c30add995be4a0a845d9e933a/images/2926f975-412e-aeb0-8163-1345cf88b422.jpeg",
    "bild_breite": 862,
    "bild_hoehe": 1200
  },
  "aktualisiert": "2026-12-09T14:32:00+01:00"
}
```

| Feld                                        | Pflicht | Bedeutung                                                                             |
| ------------------------------------------- | ------- | ------------------------------------------------------------------------------------- |
| `datum_newsletter`                          | ja      | Das abgefragte Datum, als Kontrolle.                                                  |
| `autorin.name`                              | ja      | Vor- und Nachname, so wie er im Newsletter stehen soll. Wird auch Alt-Text des Fotos. |
| `autorin.slug`                              | ja      | Der Slug der Autorenseite auf bajour.ch (`/author/<slug>`).                           |
| `autorin.profil_url`                        | nein    | Ziel des Foto-Links. Fehlt er, nimmt der Editor `https://bajour.ch/author/<slug>`.    |
| `autorin.bild_url`                          | ja      | Das Porträt, siehe unten.                                                             |
| `autorin.bild_breite`, `autorin.bild_hoehe` | nein    | Pixelmasse des Originals, nur zur Kontrolle.                                          |
| `aktualisiert`                              | nein    | Letzte Änderung des Eintrags, ISO 8601 mit Zeitzone.                                  |

Der Feldname heisst `autorin`, auch wenn ein Autor Dienst hat. So bleibt das Format
für alle gleich.

### Keine Einteilung: `404`

Hat für das Datum niemand Dienst oder ist der Plan noch nicht erstellt, kommt `404`
mit dem Fehlerformat unten. Der Editor zeigt dann «Im Dienstplan steht für Do 10.12.2026
niemand» und lässt die Person von Hand auswählen.

## 2. Alle Autor*innen (für die Auswahlliste)

```
GET /api/newsletter/autorinnen
```

Diese Liste ersetzt die Auswahl, die der Editor heute fest eingebaut hat. Aktive
Personen zuerst. Wer nicht mehr schreibt, kann wegfallen.

```json
{
  "autorinnen": [
    {
      "name": "Lea Meister",
      "slug": "lea-meister",
      "profil_url": "https://bajour.ch/author/lea-meister",
      "bild_url": "https://mcusercontent.com/c30add995be4a0a845d9e933a/images/2926f975-412e-aeb0-8163-1345cf88b422.jpeg"
    }
  ]
}
```

Dieser Endpunkt ist optional. Ohne ihn bleibt die eingebaute Liste.

## Das Porträt

- **Öffentlich per `https://` erreichbar**, ohne Login und ohne ablaufende Signatur.
  Die URL geht so in den Mailchimp-Versand und muss auch Monate später noch laden.
  Die Bilder im Mailchimp File Manager (`mcusercontent.com/...`) erfüllen das bereits.
- **Hochformat 120 : 167.** Der Newsletter zeigt das Bild mit fixen 120 × 167 Pixeln,
  rechts neben «Guten Morgen». Andere Seitenverhältnisse werden verzerrt.
- **Mindestens 240 × 334 Pixel** für Retina-Displays. Die heutigen Porträts haben
  862 × 1200.
- JPEG oder PNG, kein WebP: Outlook zeigt WebP nicht an.

## Fehler

Alle Fehler kommen als JSON mit passendem HTTP-Status:

```json
{
  "fehler": {
    "code": "keine_einteilung",
    "meldung": "Für den 10.12.2026 ist niemand eingeteilt."
  }
}
```

| Status        | `code`              | Wann                                                   |
| ------------- | ------------------- | ------------------------------------------------------ |
| `400`         | `ungueltiges_datum` | Das Datum ist nicht `JJJJ-MM-TT` oder existiert nicht. |
| `404`         | `keine_einteilung`  | Niemand hat für das Datum Dienst.                      |
| `500` / `503` | `interner_fehler`   | Alles andere. Der Editor zeigt den Status an.          |

## Zugriff, CORS und Cloudflare

- Der Editor ruft die API **direkt aus dem Browser** auf, mit `fetch` und
  `Accept: application/json`, ohne Cookies und ohne Authorization-Header.
- Deshalb braucht jede Antwort, auch Fehler, `Access-Control-Allow-Origin: *`.
  Ein Preflight (`OPTIONS`) kommt nicht, solange der Editor nur `Accept` schickt.
  Falls doch, soll er mit `204` beantwortet werden.
- **Cloudflare Access darf diese Pfade nicht schützen.** Leitet Access auf die
  Login-Seite um, sieht der Browser nur einen fehlgeschlagenen Request. So war es bei
  Sokrates am 08.12.2026. Wie dort braucht es eine Bypass-Regel für
  `/api/newsletter/*`.
- Die API gibt nur heraus, was ohnehin im Newsletter steht: Name, Autorenseite und
  Foto. Keine Schichtzeiten, keine Kontaktdaten, keine weiteren Personen.

## Zeitpunkt und Aktualität

- Der Editor fragt beim Einfügen des Begrüssungs-Blocks, in der Regel am Vortag ab
  dem Nachmittag. Er fragt erneut, wenn jemand «Aus dem Dienstplan laden» klickt.
- Änderungen im Dienstplan sollen sofort sichtbar sein. Deshalb `no-store` oder
  höchstens 60 Sekunden Cache.
- Das Datum bezieht sich immer auf die Zeitzone `Europe/Zurich`.

## Was der Editor damit macht

| API                  | Newsletter                                              |
| -------------------- | ------------------------------------------------------- |
| `autorin.name`       | Alt-Text des Fotos, Auswahl im Editor                   |
| `autorin.bild_url`   | Foto rechts neben «Guten Morgen _\|FNAME\|_», 120 × 167 |
| `autorin.profil_url` | Link des Fotos                                          |

Der Text neben dem Foto («Montagmorgen – ☕ in der Hand …») kommt **nicht** aus der
API. Er wird im Editor geschrieben.

Sobald die API läuft, wird ihre Adresse im Editor eingetragen
(`DIENSTPLAN_URL` in `libs/newsletter/editor/src/lib/dienstplan.ts`). Bis dahin ist
der Knopf «Aus dem Dienstplan laden» ausgegraut.
