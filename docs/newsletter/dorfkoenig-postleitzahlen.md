# Postleitzahlen in der Newsletter-API des Dorfkönigs

Vorschlag an das Dorfkönig-Team.

Der Newsletter-Editor von We.Publish übernimmt die Meldungen aus
`GET /api/v1/newsletter` in die Gemeindeboxen des Basel Briefings. Jede Box
geht über Mailchimps dynamischen Inhalt nur an Abonnent*innen, deren
**Merge-Feld `PLZ`** eine der Postleitzahlen der Box enthält. Ohne
Postleitzahl wird eine Box nicht verschickt.

Heute nennt die API eine Gemeinde nur mit Slug und Name. Kommt eine neue
Gemeinde dazu, muss die Redaktion ihre Postleitzahlen von Hand eintragen. Das
soll die API übernehmen.

## Kurzfassung

Jeder Eintrag in `gemeinden` bekommt das Feld `postleitzahlen`: eine Liste
vierstelliger Postleitzahlen als Strings.

```json
{
  "produktionstag": "2026-12-09",
  "erscheinungstag": "2026-12-10",
  "gemeinden": [
    {
      "gemeinde": "aesch",
      "name": "Aesch",
      "postleitzahlen": ["4147"],
      "meldungen": [ … ]
    },
    {
      "gemeinde": "binningen",
      "name": "Binningen",
      "postleitzahlen": ["4102"],
      "meldungen": []
    }
  ]
}
```

## Regeln

- **Alle Postleitzahlen einer Gemeinde.** Hat eine Gemeinde mehrere, stehen
  alle in der Liste, jede einmal.
- **Jede Gemeinde, die der Dorfkönig abdeckt**, trägt ihre Postleitzahlen,
  auch wenn `meldungen` leer ist.
- **Vierstellig, als String** (`"4147"`). Zahlen nimmt der Editor auch,
  alles andere übergeht er.
- Die Postleitzahlen werden mit dem Mailchimp-Merge-Feld `PLZ` verglichen. Sie
  müssen also so geschrieben sein, wie Abonnent*innen sie dort haben.

## Was der Editor damit macht

- Liefert die API Postleitzahlen für eine Gemeinde, **ersetzen** sie die der
  Box, bei bestehenden wie bei neuen Boxen.
- Liefert sie keine, behält eine bestehende Box ihre Postleitzahlen. Eine neue
  Box bleibt ohne und wird nicht verschickt, bis jemand sie einträgt.
- Ein Feld `plz` (String oder Liste) wird als Alias ebenfalls gelesen;
  `postleitzahlen` hat Vorrang.
