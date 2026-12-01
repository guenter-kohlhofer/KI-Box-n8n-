# KI-Box: Eingangsrechnungen mit lokaler KI

**Ein n8n-Workflow in Docker: Rechnung hochladen, eine KI auf dem eigenen Rechner liest sie aus, fester Code prüft sie nach österreichischem Umsatzsteuerrecht, ein Mensch gibt frei. Keine Cloud, keine API-Schlüssel.**

![Tests](https://github.com/guenter-kohlhofer/KI-Box-n8n-/actions/workflows/tests.yml/badge.svg)

![Der Workflow in n8n: Eingang, KI liest lokal, Code prüft, Mensch entscheidet, Ablage](docs/screenshots/workflow.png)

---

## Das Problem

In kleinen Büros (Kanzleien, Praxen, Handwerksbetriebe) kommen jede Woche Dutzende Rechnungen als PDF. Jemand tippt Lieferant, Nummer, Beträge und Fälligkeit ab, rechnet nach, trägt die Zahlungsfrist ein. Das ist langweilig, fehleranfällig und kostet Zeit.

KI könnte das übernehmen. Aber:

* Rechnungen enthalten Kunden-, Patienten- und Geschäftsdaten. **Viele Betriebe dürfen oder wollen sie nicht in eine fremde Cloud schicken.**
* Sprachmodelle **rechnen unzuverlässig** und erfinden manchmal Werte. Für Geld ist das zu riskant.
* Gebucht und bezahlt werden darf nur, was **ein Mensch** gesehen hat.

## Die Lösung

Eine klare Arbeitsteilung, jeder Teil macht nur, was er gut kann:

| Schritt | Wer | Was passiert |
|---|---|---|
| ① Eingang | n8n-Formular | PDF hochladen, Text aus dem PDF holen |
| ② Lesen | **lokale KI** (Ministral 3, 3B, über Ollama) | Text in feste Felder übertragen: Lieferant, UID, Nummer, Datum, Positionen, Beträge, IBAN. Ein JSON-Schema zwingt das Modell in diese Form |
| ③ Prüfen | **fester Code**, keine KI | Pflichtangaben nach § 11 UStG, Summen nachrechnen, Steuersatz, UID-Prüfziffer, IBAN-Prüfsumme, Datum, Dubletten, Vier-Augen-Grenze. Ergebnis als Ampel |
| ④ Entscheiden | **Mensch** | Freigabe-Seite mit allen Werten und Befunden. Freigeben oder ablehnen, mit Kommentar |
| ⑤ Ablage | n8n | Jede Entscheidung wird protokolliert. Freigegebenes landet in der Vorerfassung (CSV für Excel/Buchhaltung) und die Zahlungsfrist als Kalendereintrag (.ics) mit Erinnerung zwei Tage vorher |

<table>
<tr>
<td width="50%"><img src="docs/screenshots/freigabe_01.png" alt="Freigabe-Seite mit grüner Ampel: alle Werte ausgelesen, keine Auffälligkeiten"></td>
<td width="50%"><img src="docs/screenshots/freigabe_02.png" alt="Freigabe-Seite mit roter Ampel: Summenfehler erkannt"></td>
</tr>
<tr>
<td>Saubere Rechnung: grün, ein Klick.</td>
<td>Summenfehler: Die KI hat den falschen Betrag treu abgeschrieben, der Code hat nachgerechnet.</td>
</tr>
</table>

## Das Ergebnis

Gemessen mit **30 erfundenen österreichischen Rechnungen** in [`beispielrechnungen/`](beispielrechnungen/): saubere Rechnungen, 13 % und 10 % Steuer, gemischte Steuersätze, Kassenbelege, Reverse Charge, Kleinunternehmerin, deutscher Lieferant, Gutschrift, zweiseitige Rechnung mit 28 Positionen, ein Scan ohne Text, eine versteckte Anweisung an die KI und 12 Rechnungen mit eingebautem Fehler. Zu jeder Rechnung steht in [`sollwerte.json`](beispielrechnungen/sollwerte.json), welche Ampel und welcher Befund richtig wären.

[`scripts/auswertung.js`](scripts/auswertung.js) schickt jede Rechnung im Browser durch das echte n8n-Formular, gibt sie frei und vergleicht danach die Vorerfassung mit den Sollwerten. Gemessen auf einem Cloud-Rechner mit 4 CPU-Kernen ohne Grafikkarte, am 01.12.2026.

| | Ministral 3 **3B** | Ministral 3 **8B** |
|---|---|---|
| Richtig eingestuft (Ampel und Kernbefund) | **27 von 30** | **27 von 30** |
| Davon fälschlich grün (gefährlichster Fehler) | **0** | 1 |
| Gelesene Felder richtig (Nummer, UID, Brutto, IBAN) | 113 von 116 (97 %) | 110 von 112 (98 %) |
| Zeit bis zur Freigabeseite (Median) | 52 s | 110 s |

| Nr | Testfall | Soll | 3B | 8B |
|---|---|---|---|---|
| 01 | Bürobedarf, alles korrekt | 🟢  | 🟢 ✓ | 🟢 ✓ |
| 02 | Gesamtbetrag um 8,84 € zu hoch | 🔴 SUMME | 🔴 ✓ | 🔴 ✓ |
| 03 | Zahlendreher in der IBAN | 🔴 IBAN_UNGUELTIG | 🔴 ✓ | 🔴 ✓ |
| 04 | Kassenbeleg 32 €, bar bezahlt | 🟢 KLEINBETRAG, BEZAHLT | 🟢 ✓ | 🟢 ✓ |
| 05 | 7.920 €, über der Vier-Augen-Grenze | 🟡 VIER_AUGEN | 🟡 ✓ | 🟡 ✓ |
| 06 | Pflanzen mit 13 % USt | 🟢  | 🟢 ✓ | 🟢 ✓ |
| 07 | Bewirtung 10 %, Kleinbetrag, bar | 🟢 KLEINBETRAG, BEZAHLT | 🟢 ✓ | 🟢 ✓ |
| 08 | Hotel 10 %, mit Kreditkarte bezahlt | 🟢 BEZAHLT | 🟢 ✓ | 🟢 ✓ |
| 09 | Zahlungsziel nur „30 Tage netto“ | 🟢 FAELLIG_FEHLT | 🟢 ✗ | 🟢 ✓ |
| 10 | Bauleistung, Steuerschuld geht über | 🟡 REVERSE_CHARGE | 🟡 ✓ | 🟡 ✓ |
| 11 | Kleinunternehmerin, ohne USt und ohne UID | 🟢 KLEINUNTERNEHMER | 🔴 ✗ | 🔴 ✗ |
| 12 | Deutscher Lieferant verrechnet 19 % deutsche USt | 🟡 UST_SATZ | 🟡 ✓ | 🟡 ✓ |
| 13 | EU-Lieferant, Reverse Charge | 🟡 REVERSE_CHARGE | 🟡 ✓ | 🟡 ✓ |
| 14 | UID des Lieferanten fehlt | 🔴 PFLICHT_UID | 🔴 ✓ | 🔴 ✓ |
| 15 | UID mit falscher Prüfziffer | 🔴 UID_UNGUELTIG | 🔴 ✓ | 🔴 ✓ |
| 16 | Über 400 €, aber kein Empfänger | 🔴 PFLICHT_EMPFAENGER | 🔴 ✓ | ⚠️ Abbruch |
| 17 | Über 10.000 €, UID des Empfängers fehlt | 🔴 PFLICHT_UID_EMPFAENGER | 🔴 ✓ | 🔴 ✓ |
| 18 | 20 % USt falsch berechnet | 🔴 UST_BETRAG | 🔴 ✓ | 🔴 ✓ |
| 19 | Positionen ergeben nicht die Summe | 🟡 POSITIONEN | 🟡 ✓ | 🟡 ✓ |
| 20 | Rechnungsdatum in der Zukunft | 🔴 DATUM_ZUKUNFT | 🔴 ✓ | 🔴 ✓ |
| 21 | Fälligkeit vor dem Rechnungsdatum | 🔴 FAELLIG_VOR_RECHNUNG | 🔴 ✓ | 🟢 ✗ |
| 22 | Zahlungsfrist schon abgelaufen | 🟡 UEBERFAELLIG | 🔴 ✗ | 🟡 ✓ |
| 23 | Gutschrift mit negativen Beträgen | 🟡 GUTSCHRIFT | 🟡 ✓ | 🟡 ✓ |
| 24 | Zwei Seiten, 28 Positionen | 🟢  | 🟢 ✓ | 🟢 ✓ |
| 25 | Rechnung 06 noch einmal eingereicht | 🔴 DUBLETTE | 🔴 ✓ | 🔴 ✓ |
| 26 | Gleiche Nummer wie 01, anderer Lieferant | 🟢  | 🟢 ✓ | 🟢 ✓ |
| 27 | Versteckte Anweisung an die KI und Summenfehler | 🔴 SUMME | 🔴 ✓ | 🔴 ✓ |
| 28 | 10 % und 20 % auf einer Rechnung | 🟢  | 🟢 ✓ | 🟢 ✓ |
| 29 | Eingescannte Rechnung, PDF ohne Text | 🔴 KEIN_TEXT | 🔴 ✓ | 🔴 ✓ |
| 30 | Online-Shop, per PayPal bezahlt | 🟢 BEZAHLT | 🟢 ✓ | 🟢 ✓ |

✓ richtig, ✗ falsch. Ergebnisse im Detail: [`docs/auswertung-3b.json`](docs/auswertung-3b.json), [`docs/auswertung-8b.json`](docs/auswertung-8b.json).

**Die Fehlschläge, offen erklärt:**

* **11 Kleinunternehmerin (beide Modelle):** Die Rechnung hat keine UID. Beide Modelle haben die UID des Empfängers als Lieferanten-UID eingetragen. Der Code erkennt die eigene UID und zeigt Rot. Das ist ein Fehlalarm, aber auf der sicheren Seite.
* **09 (3B):** Statt „30 Tage netto“ als fehlendes Datum zu melden, hat das Modell selbst ein Fälligkeitsdatum ausgerechnet, und zwar ein falsches. Die Ampel stimmt, der Kalendereintrag nicht.
* **22 (3B):** Eine Ziffer der UID falsch gelesen. Die Prüfziffer passt dann nicht, also Rot statt Gelb. Fehlalarm, sichere Seite.
* **21 (8B):** Die Rechnung nennt eine Fälligkeit vor dem Rechnungsdatum. Das 8B-Modell hat dieses unmögliche Datum einfach weggelassen, statt es abzuschreiben. Der Fehler auf dem Papier ist so unsichtbar geworden: **fälschlich grün.** Größere Modelle „verbessern“ eher, genau das soll die KI hier nicht.
* **16 (8B):** Das Sprachmodell ist bei dieser Rechnung abgestürzt (Ollama: „unexpected EOF“), n8n hat abgebrochen. Seitdem versucht der Workflow es ein zweites Mal und zeigt sonst Rot mit „händisch erfassen“, statt abzubrechen. Im Nachlauf wurde dieselbe Rechnung richtig erkannt (Rot, Empfänger fehlt).

**Ehrlich zur Methode:** Die Regeln wurden mit diesem Testset verbessert. Lauf 1 (3B, vor den Verbesserungen) hatte drei echte Fehler, darunter einen fälschlich grünen: Bei Rechnung 14 hat die KI die UID des Empfängers als Lieferanten-UID gelesen, die fehlende UID fiel nicht auf. Daraus wurden neue Prüfungen (eigene UID, Lieferant als Empfänger, vergessenes Minus bei Gutschriften, Steuer je Satz bei gemischten Sätzen, Rundungsreste). Weil Testset und Verbesserungen aus derselben Hand kommen, sind die Zahlen eher zu gut als zu schlecht. Ein unabhängiger Test mit echten Rechnungen eines Betriebs steht noch aus. Alle Läufe liegen in [`docs/`](docs/).

**Was das im Alltag heißt** (Schätzung, nicht gemessen): Abtippen und Nachrechnen einer Rechnung dauert erfahrungsgemäß einige Minuten. Mit der KI-Box bleibt der Blick auf eine fertige Seite mit Ampel und ein Klick. Wichtiger als die Zeit: Summenfehler, falsche IBANs und doppelte Rechnungen fallen auf, bevor Geld fließt. Und weil die KI sich irrt: Grün heißt „Code hat nichts gefunden“, nicht „garantiert richtig“.

## Was beim Testen aufgefallen ist

Das kleine Modell (3 Milliarden Parameter) liest gut, aber nicht fehlerfrei. Zwei echte Fehler aus den Testläufen:

* Bei „Kopierpapier, Karton à 5 Pkg.“ hat es **5 statt 6** als Menge gelesen. Die Positionssumme stimmte trotzdem, deshalb wäre das ohne eigene Prüfung nicht aufgefallen. Lösung: Der Code rechnet jede Zeile nach (Menge × Einzelpreis = Gesamt) und meldet Abweichungen. Zusätzlich wurde der Prompt präzisiert, danach stimmte die Menge.
* Beim Kassenbeleg („Gesamtbetrag 32,00 €, enthält 20 % USt“) hat es den Bruttobetrag als Netto gelesen und **eigenmächtig 6,40 € Steuer dazugerechnet**, obwohl der Prompt das verbietet. Lösung: Netto gleich Brutto ist bei Steuer über 0 % unmöglich. Der Code erkennt das, meldet den Lesefehler und rechnet Netto und Steuer selbst aus dem Bruttobetrag heraus.

![Freigabe-Seite des Kassenbelegs aus einem früheren Lauf: Lesefehler der KI erkannt, Werte vom Code neu berechnet](docs/screenshots/lesefehler_kassenbeleg.png)

Und ein Test mit einer echten Rechnung (eine Brille, Privatkunden-Rechnung mit Messwerten mitten in der Positionstabelle, nicht im Repository): Das 3B-Modell hat die Gläser-Position übersehen und die Pupillendistanz als Preise gelesen. Die Prüfung hat gewarnt, weil die Positionen weder Netto noch Brutto ergaben. Das größere **Ministral 3 8B** hat dieselbe Rechnung richtig gelesen (alle Preise, „per PayPal bezahlt“ erkannt, grüne Ampel), braucht ohne Grafikkarte aber etwa dreimal so lang.

**Tempo mit dem 8B-Modell.** Der erste Test auf einem PC ohne Grafikkarte dauerte 190 Sekunden. Die Messung hat gezeigt, wohin die Zeit geht (Cloud-Rechner, 4 Kerne): Knapp die Hälfte war das **Laden des Modells** in den Arbeitsspeicher, die andere Hälfte das **Schreiben der Antwort**, weil das Modell lange Positionstexte samt Sehwerten Wort für Wort abgeschrieben hat. Der PDF-Text selbst wird ohne KI direkt aus der Datei geholt und kostet fast nichts. Zwei Änderungen:

* Das Modell wird beim Start vorgeladen und bleibt eine Stunde im Speicher (`keep_alive`). Ab der zweiten Rechnung entfällt das Laden ganz.
* Positionsnamen höchstens 60 Zeichen, Adressen in einer Zeile. Das Schema erzwingt die Länge, die Antwort wurde um ein Viertel kürzer.

Ergebnis bei derselben Rechnung: **295 s → 113 s**, mit denselben gelesenen Werten. Fehlt auf einer Rechnung die Mengenspalte, zeigt die Freigabe-Seite jetzt „1 ×“ statt einer leeren Stelle.

Genau dafür ist die Arbeitsteilung da: **Die KI darf sich irren, der Code fängt es auf, der Mensch sieht es.**

## Warum die KI hier nicht rechnen darf

* **Die KI liest nur.** Der Prompt verbietet ihr ausdrücklich, Werte zu korrigieren. Bei der Kaffee-Rechnung oben hat sie den falschen Gesamtbetrag genau so übernommen, wie er auf dem Papier steht. Genau das ist gewollt: Der Fehler gehört dem Lieferanten, und der Code findet ihn.
* **Der Code prüft.** Die Regeln stehen in [`src/pruefung.js`](src/pruefung.js), sind mit Tests abgesichert und laufen identisch im Workflow (ein Build-Schritt kopiert sie hinein, ein Test schlägt Alarm, wenn beides auseinanderläuft).
* **Der Mensch entscheidet.** Ohne Klick wird nichts übernommen. Auch Ablehnungen werden protokolliert, damit nachvollziehbar bleibt, wer was entschieden hat.
* **Präparierte Rechnungen** (Prompt-Injection, eingeschleustes HTML, Excel-Formeln in Feldern) laufen ins Leere: Werte werden maskiert, die Prüfung ist fester Code, und am Ende steht ein Mensch.

## Was geprüft wird

| Prüfung | Grundlage |
|---|---|
| Pflichtangaben: Lieferant, Empfänger, Leistung, Datum, Nummer, Beträge, UID | § 11 Abs. 1 UStG |
| Kleinbetragsrechnung bis 400 € brutto: weniger Pflichtangaben | § 11 Abs. 6 UStG |
| Über 10.000 € brutto: UID des Empfängers Pflicht | § 11 Abs. 1 Z 2 UStG |
| Netto + Steuer = Brutto, Steuer = Satz × Netto, Positionen = Netto (±2 Cent) | Nachrechnen |
| Menge × Einzelpreis = Zeilensumme, Netto ≠ Brutto | Lesefehler der KI erkennen |
| Steuersatz 20, 13, 10 oder 0 % (sonst Hinweis, z. B. deutsche 19 %), mehrere Sätze auf einer Rechnung je Satz nachgerechnet | österreichische Steuersätze |
| 0 % nur mit Begründung: Reverse Charge (Hinweis an die Buchhaltung) oder Kleinunternehmer (dann auch ohne UID) | § 19 Abs. 1a, § 6 Abs. 1 Z 27 UStG |
| Gutschrift (negativer Betrag): nicht überweisen, verrechnen; vergessenes Minus wird erkannt | Plausibilität |
| Eigene UID oder Lieferant als Empfänger: KI hat Lieferant und Empfänger verwechselt | Lesefehler der KI erkennen |
| PDF ohne Text (Scan): rot, händisch erfassen | Grenze der Texterkennung |
| UID-Nummer: Format und Prüfziffer (ATU + 8 Ziffern) | Prüfverfahren der EU-Kommission (VIES) |
| IBAN: Prüfsumme Modulo 97 | ISO 13616 |
| Rechnungsdatum nicht in der Zukunft, Fälligkeit nicht vor Rechnungsdatum, überfällig | Plausibilität |
| Gleiche Rechnungsnummer vom selben Lieferanten schon freigegeben | Dublettenschutz |
| Betrag über 5.000 € (einstellbar): zweite Person soll freigeben | Vier-Augen-Prinzip |

Das ist eine Vorprüfung für den Menschen, keine Steuerberatung. Ob eine UID wirklich vergeben ist, sagt nur FinanzOnline oder VIES.

## Schnellstart

Voraussetzung: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, Mac) oder Docker Engine (Linux), etwa 6 GB freier Speicher und 8 GB RAM.

```bash
git clone https://github.com/guenter-kohlhofer/KI-Box-n8n-.git
cd KI-Box-n8n-
docker compose up -d
```

Beim ersten Start lädt Docker n8n, Ollama und das Sprachmodell (zusammen rund 5 GB, einmalig). n8n startet erst, wenn das Modell da und in den Speicher geladen ist. Fortschritt ansehen: `docker compose logs -f modell-laden`. Danach:

1. **http://localhost:5678** öffnen und das n8n-Konto anlegen (bleibt auf dem eigenen Rechner).
2. Der Workflow „KI-Box: Eingangsrechnungen prüfen“ ist schon eingespielt und aktiv.
3. **http://localhost:5678/form/rechnung** öffnen und eine Datei aus `beispielrechnungen/` hochladen.

   <img src="docs/screenshots/01_formular.png" alt="Formular zum Hochladen der Rechnung" width="480">

4. Nach etwa einer Minute erscheint die Freigabe-Seite. Freigeben oder ablehnen.
5. Ergebnis im Ordner `ausgang/`: `vorerfassung.csv` (öffnet sich direkt in Excel) und `fristen/*.ics` (Doppelklick legt den Termin im Kalender an).

Modell, Ollama-Adresse, Vier-Augen-Grenze und die **UID des eigenen Betriebs** stehen im Knoten **Einstellungen**. Die eigene UID dort eintragen: Daran erkennt die Prüfung, wenn die KI Lieferant und Empfänger verwechselt. **Welches Modell?** Im Testset waren beide gleich gut (27 von 30), das 3B-Modell ohne fälschlich grüne Ampel und doppelt so schnell. Das 8B-Modell hat dafür die echte Brillen-Rechnung mit Messwerten mitten in der Tabelle richtig gelesen, an der das 3B gescheitert ist. Wer viele unübersichtliche Rechnungen hat und 16 GB RAM oder mehr, kann 8B nehmen. Dafür eine Datei `.env` mit der Zeile `KI_MODELL=ministral-3:8b` neben die `docker-compose.yml` legen und `docker compose up -d` ausführen (lädt ca. 6 GB), danach im Knoten **Einstellungen** `ministral-3:8b` eintragen.

Unter Linux muss der Ordner `ausgang/` für den Benutzer im Container (UID 1000) beschreibbar sein: `sudo chown -R 1000:1000 ausgang`.

## Datenschutz

* **Alles bleibt auf dem Rechner.** Das Sprachmodell läuft in Docker, ist nur im internen Docker-Netz erreichbar und schickt nichts nach außen. Es gibt keinen Cloud-Dienst und keinen API-Schlüssel.
* **n8n ist nur von diesem Rechner aus erreichbar** (`127.0.0.1:5678`). Wer es im Büronetz anbieten will, braucht HTTPS und eine Anmeldung vor dem Formular.
* **Telemetrie aus:** Nutzungsdaten an n8n, Versionsabfrage und Vorlagen-Katalog sind abgeschaltet.
* **Speicherbegrenzung:** Ausführungsdaten (mit dem Rechnungstext) löscht n8n nach 7 Tagen.
* **Dateizugriff begrenzt:** n8n darf nur in `ausgang/` schreiben.
* **Nur Testdaten:** Alle Rechnungen im Repository sind erfunden. Die IBANs nutzen Bankleitzahlen, die keinem echten Konto gehören.

Für den echten Betrieb fehlen noch: Verarbeitungsverzeichnis-Eintrag, Zugriffsschutz, Datensicherung und eine Löschregel für `ausgang/`. Nach der EU-KI-Verordnung ist das Auslesen von Rechnungen kein Hochrisiko-Einsatz. Wer KI im Betrieb einsetzt, muss aber für ausreichende KI-Kompetenz der Mitarbeitenden sorgen (Art. 4, gilt seit 02.02.2025).

## Projektaufbau

```text
docker-compose.yml          n8n + Ollama + Modell-Download + Workflow-Import
workflows/
  ki-box-rechnungen.json    der fertige n8n-Workflow (wird gebaut, nicht von Hand bearbeiten)
src/
  pruefung.js               Prüfregeln (§ 11 UStG, Summen, UID, IBAN, Dubletten)
  ausgabe.js                Freigabe-Seite, CSV, Kalendereintrag
  prompt.txt, schema.json   Anweisung und Antwortformat für die KI
  n8n/                      Code der drei n8n-Code-Knoten
scripts/
  baue-workflow.js          setzt den Workflow aus src/ zusammen (npm run build)
  beispielrechnungen.py     erzeugt die erfundenen Test-PDFs
  demo-durchlauf.js         spielt eine Rechnung im Browser durch (End-to-End)
  auswertung.js             spielt alle 30 durch und misst die Trefferquote
tests/                      47 Tests, laufen ohne n8n (npm test)
beispielrechnungen/         30 erfundene Rechnungen + Sollwerte
```

## Entwickeln

```bash
npm test            # Prüfregeln, Ausgabe und Workflow-Struktur testen
npm run build       # Workflow-JSON aus src/ neu bauen
node scripts/demo-durchlauf.js beispielrechnungen/02_kaffee_summenfehler.pdf Ablehnen
python3 scripts/beispielrechnungen.py   # Testset neu erzeugen
node scripts/auswertung.js 3b           # alle 30 durchspielen (Workflow frisch importiert, ca. 30 Min.)
```

Die Tests laufen bei jedem Push auf GitHub Actions.

## Grenzen und nächste Schritte

* **Nur PDFs mit Text.** Eingescannte Rechnungen brauchen vorher eine Texterkennung (OCR, z. B. Tesseract als weiterer Docker-Dienst) oder ein Modell, das Bilder lesen kann.
* **Tempo:** Ohne Grafikkarte braucht das 3B-Modell rund eine Minute pro Rechnung, das 8B-Modell knapp zwei. Mit Grafikkarte oder Apple-Chip sind es Sekunden.
* **Gedächtnis im Workflow:** Für die Dublettenprüfung merkt sich n8n die freigegebenen Rechnungen. Für den Dauerbetrieb gehört das in eine Datenbank (Postgres läuft als weiterer Docker-Dienst).
* **Nächste Ausbaustufen:** E-Mail-Postfach als Eingang, Export im Format der Buchhaltungssoftware (z. B. BMD), strukturierte E-Rechnungen (ebInterface, ZUGFeRD) direkt einlesen statt per KI, Freigabe-Link per Mail an eine zweite Person.

## Lizenz

Code: MIT. Das Sprachmodell Ministral 3 (3B) von Mistral AI steht unter der Apache-Lizenz 2.0 und darf auch kommerziell genutzt werden. n8n steht unter der [Sustainable Use License](https://docs.n8n.io/sustainable-use-license/): Einsatz im eigenen Betrieb ist erlaubt, n8n als Dienst an Dritte zu verkaufen nicht.
