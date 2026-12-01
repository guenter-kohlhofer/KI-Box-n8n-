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

Gemessen mit den fünf erfundenen Beispielrechnungen in [`beispielrechnungen/`](beispielrechnungen/) plus einer doppelt eingereichten, im echten n8n durchgespielt mit [`scripts/demo-durchlauf.js`](scripts/demo-durchlauf.js):

| Rechnung | Was drin steckt | Ampel | Befund der Prüfung | Zeit bis Freigabeseite |
|---|---|---|---|---|
| 01 Bürobedarf, 461,28 € | alles korrekt | 🟢 grün | keine Auffälligkeiten | 58 s |
| 02 Kaffeerösterei, 268,00 € | Gesamtbetrag um 8,84 € zu hoch | 🔴 rot | „Netto + Steuer ergibt 259,16 €, auf der Rechnung stehen 268,00 €“ | 52 s |
| 03 IT-Service, 639,00 € | Zahlendreher in der IBAN | 🔴 rot | „IBAN hat eine falsche Prüfsumme. Tippfehler oder Betrugsversuch?“ | 52 s |
| 04 Papierhandlung, 32,00 € | Kassenbeleg, bar bezahlt | 🟢 grün | Kleinbetragsrechnung erkannt, Netto und Steuer vom Code aus dem Bruttobetrag gerechnet; kein Kalendereintrag, weil bezahlt | 37 s |
| 05 Systemhaus, 7.920,00 € | über der Vier-Augen-Grenze | 🟡 gelb | „zweite Person sollte freigeben“ | 58 s |
| 01 noch einmal | doppelt eingereicht | 🔴 rot | „Rechnung RE-2026-0417 dieses Lieferanten wurde schon erfasst“ | 52 s |

**6 von 6 Fällen richtig eingestuft.** Kein Fehler ist durchgerutscht. Gemessen auf einem Cloud-Rechner mit 4 CPU-Kernen ohne Grafikkarte; die Zeit umfasst Hochladen, PDF lesen, KI und Prüfung. Ergebnis im Ordner `ausgang/`: 6 Zeilen in der Vorerfassung (3 freigegeben, 3 abgelehnt, jeweils mit Kommentar) und 2 Kalendereinträge (der Kassenbeleg war schon bezahlt). Protokoll des Laufs: [`docs/demo-durchlauf.log`](docs/demo-durchlauf.log).

**Was das im Alltag heißt** (Schätzung, nicht gemessen): Abtippen und Nachrechnen einer Rechnung dauert erfahrungsgemäß einige Minuten. Mit der KI-Box bleibt der Blick auf eine fertige Seite mit Ampel und ein Klick. Wichtiger als die Zeit: Summenfehler, falsche IBANs und doppelte Rechnungen fallen auf, bevor Geld fließt.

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
| Steuersatz 20, 13, 10 oder 0 % (sonst Hinweis, z. B. deutsche 19 %) | österreichische Steuersätze |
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

Modell, Ollama-Adresse und die Vier-Augen-Grenze stehen im Knoten **Einstellungen**. **Empfehlung bei 16 GB RAM oder mehr:** das genauere 8B-Modell. Dafür eine Datei `.env` mit der Zeile `KI_MODELL=ministral-3:8b` neben die `docker-compose.yml` legen und `docker compose up -d` ausführen (lädt ca. 6 GB), danach im Knoten **Einstellungen** `ministral-3:8b` eintragen.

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
tests/                      34 Tests, laufen ohne n8n (npm test)
beispielrechnungen/         5 erfundene Rechnungen
```

## Entwickeln

```bash
npm test            # Prüfregeln, Ausgabe und Workflow-Struktur testen
npm run build       # Workflow-JSON aus src/ neu bauen
node scripts/demo-durchlauf.js beispielrechnungen/02_kaffee_summenfehler.pdf Ablehnen
```

Die Tests laufen bei jedem Push auf GitHub Actions.

## Grenzen und nächste Schritte

* **Nur PDFs mit Text.** Eingescannte Rechnungen brauchen vorher eine Texterkennung (OCR, z. B. Tesseract als weiterer Docker-Dienst) oder ein Modell, das Bilder lesen kann.
* **Ein Steuersatz pro Rechnung.** Rechnungen mit 10 % und 20 % gemischt werden noch nicht aufgeteilt.
* **Tempo:** Ohne Grafikkarte braucht das 3B-Modell rund eine Minute pro Rechnung, das 8B-Modell knapp zwei. Mit Grafikkarte oder Apple-Chip sind es Sekunden.
* **Gedächtnis im Workflow:** Für die Dublettenprüfung merkt sich n8n die freigegebenen Rechnungen. Für den Dauerbetrieb gehört das in eine Datenbank (Postgres läuft als weiterer Docker-Dienst).
* **Nächste Ausbaustufen:** E-Mail-Postfach als Eingang, Export im Format der Buchhaltungssoftware (z. B. BMD), strukturierte E-Rechnungen (ebInterface, ZUGFeRD) direkt einlesen statt per KI, Freigabe-Link per Mail an eine zweite Person.

## Lizenz

Code: MIT. Das Sprachmodell Ministral 3 (3B) von Mistral AI steht unter der Apache-Lizenz 2.0 und darf auch kommerziell genutzt werden. n8n steht unter der [Sustainable Use License](https://docs.n8n.io/sustainable-use-license/): Einsatz im eigenen Betrieb ist erlaubt, n8n als Dienst an Dritte zu verkaufen nicht.
