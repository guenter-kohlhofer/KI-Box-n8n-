"""Erzeugt erfundene Beispielrechnungen als PDF.

Alle Firmen, Adressen, UID-Nummern und IBANs sind ausgedacht.
UID und IBAN haben trotzdem gültige Prüfziffern, damit die Prüfung
realistisch arbeitet (Ausnahme: Rechnung 3, dort ist der Fehler Absicht).
Die IBANs nutzen die Bankleitzahlen 99991 bis 99994, damit sie sicher
keinem echten Konto gehören.

Aufruf:  python3 scripts/beispielrechnungen.py
Braucht: pip install reportlab
"""
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

ZIEL = Path(__file__).resolve().parent.parent / "beispielrechnungen"

EMPFAENGER = ("Kanzlei Beispiel & Partner", "Musterplatz 1", "8010 Graz")
EMPFAENGER_UID = "ATU98765434"


def eur(x: float) -> str:
    s = f"{x:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return s + " €"


RECHNUNGEN = [
    {
        "datei": "01_buerobedarf_korrekt.pdf",
        "lieferant": ("Muster Bürobedarf GmbH", "Annenstraße 99", "8020 Graz"),
        "uid": "ATU12345675",
        "iban": "AT989999100000012026",
        "nummer": "RE-2026-0417",
        "datum": "19.11.2026",
        "leistung": "19.11.2026",
        "faellig": "03.12.2026",
        "satz": 20,
        "positionen": [
            ("Kopierpapier A4, 80 g, Karton à 5 Pkg.", 6, 24.90),
            ("Toner schwarz, Typ Beispiel 410", 2, 89.00),
            ("Ordner breit, blau", 20, 2.85),
        ],
    },
    {
        "datei": "02_kaffee_summenfehler.pdf",
        "lieferant": ("Steirische Kaffeerösterei Beispiel KG", "Am Röstplatz 7", "8054 Seiersberg-Pirka"),
        "uid": "ATU24681351",
        "iban": "AT949999200000047110",
        "nummer": "2026/1188",
        "datum": "16.11.2026",
        "leistung": "16.11.2026",
        "faellig": "30.11.2026",
        "satz": 10,
        "positionen": [
            ("Kaffeebohnen Hausmischung, 1 kg", 8, 18.50),
            ("Espresso Crema, 1 kg", 4, 21.90),
        ],
        "brutto_falsch": 268.00,  # richtig wären 259,16 €
    },
    {
        "datei": "03_it_service_iban_falsch.pdf",
        "lieferant": ("Beispiel IT-Service e.U.", "Lendplatz 12", "8020 Graz"),
        "uid": "ATU13579135",
        "iban": "AT369999300000001341",  # Zahlendreher (richtig: ...3141), Prüfsumme stimmt nicht
        "nummer": "IT-26-093",
        "datum": "14.11.2026",
        "leistung": "Oktober 2026",
        "faellig": "28.11.2026",
        "satz": 20,
        "positionen": [
            ("Wartungspauschale Netzwerk, Oktober 2026", 1, 390.00),
            ("Einsatz vor Ort, Druckerproblem", 1.5, 95.00),
        ],
    },
    {
        "datei": "04_papierhandlung_kleinbetrag.pdf",
        "lieferant": ("Papierhandlung Beispiel", "Sackstraße 3", "8010 Graz"),
        "uid": None,
        "iban": None,
        "nummer": "K-55821",
        "datum": "20.11.2026",
        "leistung": "20.11.2026",
        "faellig": None,
        "satz": 20,
        "kleinbetrag": True,
        "positionen": [
            ("Kugelschreiber, 10 Stk.", 1, 12.00),
            ("Haftnotizen gelb, 12 Blöcke", 1, 20.00),
        ],
    },
    {
        "datei": "05_server_vier_augen.pdf",
        "lieferant": ("Muster Systemhaus GmbH", "Waagner-Biro-Straße 100", "8020 Graz"),
        "uid": "ATU55667781",
        "iban": "AT879999400000020260",
        "nummer": "SH-2026-0071",
        "datum": "24.11.2026",
        "leistung": "24.11.2026",
        "faellig": "08.12.2026",
        "satz": 20,
        "positionen": [
            ("Server Beispiel X200, 2 HE, 64 GB RAM", 1, 5200.00),
            ("USV 1500 VA", 1, 640.00),
            ("Einrichtung und Datenübernahme, Stunden", 8, 95.00),
        ],
    },
]


def zeichne(r: dict) -> None:
    pfad = ZIEL / r["datei"]
    c = canvas.Canvas(str(pfad), pagesize=A4)
    c.setTitle(f"Rechnung {r['nummer']}")
    c.setAuthor(r["lieferant"][0])
    w, h = A4
    links = 20 * mm

    # Kopf
    c.setFillColor(colors.HexColor("#13212e"))
    c.setFont("Helvetica-Bold", 15)
    c.drawString(links, h - 25 * mm, r["lieferant"][0])
    c.setFont("Helvetica", 9)
    c.setFillColor(colors.HexColor("#4a5a68"))
    c.drawString(links, h - 31 * mm, " · ".join(r["lieferant"][1:]))
    if r["uid"]:
        c.drawString(links, h - 36 * mm, f"UID: {r['uid']}")

    klein = r.get("kleinbetrag", False)
    c.setFillColor(colors.black)
    if not klein:
        c.setFont("Helvetica", 10)
        y = h - 55 * mm
        for zeile in EMPFAENGER:
            c.drawString(links, y, zeile)
            y -= 5 * mm
        c.setFont("Helvetica", 9)
        c.drawString(links, y, f"UID: {EMPFAENGER_UID}")

    # Rechnungsdaten rechts
    rx = w - 80 * mm
    c.setFont("Helvetica", 10)
    daten = [
        ("Rechnungsnummer", r["nummer"]),
        ("Rechnungsdatum", r["datum"]),
        ("Leistungsdatum", r["leistung"]),
    ]
    if r["faellig"]:
        daten.append(("Zahlbar bis", r["faellig"]))
    y = h - 55 * mm
    for k, v in daten:
        c.drawString(rx, y, k)
        c.drawRightString(w - 20 * mm, y, v)
        y -= 5 * mm

    c.setFont("Helvetica-Bold", 16)
    c.drawString(links, h - 95 * mm, "Kassenbeleg" if klein else "Rechnung")

    # Positionen
    y = h - 108 * mm
    c.setFont("Helvetica-Bold", 9)
    c.drawString(links, y, "Bezeichnung")
    c.drawRightString(w - 75 * mm, y, "Menge")
    c.drawRightString(w - 48 * mm, y, "Einzelpreis")
    c.drawRightString(w - 20 * mm, y, "Gesamt")
    c.line(links, y - 2 * mm, w - 20 * mm, y - 2 * mm)
    c.setFont("Helvetica", 9)
    y -= 8 * mm
    netto = 0.0
    for bez, menge, preis in r["positionen"]:
        preis_anzeige = preis  # beim Kleinbetrag sind das Bruttopreise
        gesamt = round(menge * preis_anzeige, 2)
        netto += gesamt
        c.drawString(links, y, bez)
        c.drawRightString(w - 75 * mm, y, f"{menge:g}".replace(".", ","))
        c.drawRightString(w - 48 * mm, y, eur(preis_anzeige))
        c.drawRightString(w - 20 * mm, y, eur(gesamt))
        y -= 6 * mm
    c.line(links, y + 2 * mm, w - 20 * mm, y + 2 * mm)

    y -= 4 * mm
    satz = r["satz"]
    c.setFont("Helvetica", 10)
    if klein:
        brutto = round(netto, 2)
        c.setFont("Helvetica-Bold", 11)
        c.drawString(w - 90 * mm, y, "Gesamtbetrag")
        c.drawRightString(w - 20 * mm, y, eur(brutto))
        y -= 6 * mm
        c.setFont("Helvetica", 9)
        c.drawString(w - 90 * mm, y, f"enthält {satz} % USt")
        c.drawString(links, y - 12 * mm, "Bar bezahlt. Danke für Ihren Einkauf!")
    else:
        netto = round(netto, 2)
        ust = round(netto * satz / 100, 2)
        brutto = r.get("brutto_falsch", round(netto + ust, 2))
        for k, v in [("Summe netto", netto), (f"zzgl. {satz} % USt", ust)]:
            c.drawString(w - 90 * mm, y, k)
            c.drawRightString(w - 20 * mm, y, eur(v))
            y -= 6 * mm
        c.setFont("Helvetica-Bold", 11)
        c.drawString(w - 90 * mm, y, "Gesamtbetrag")
        c.drawRightString(w - 20 * mm, y, eur(brutto))
        y -= 16 * mm
        c.setFont("Helvetica", 9)
        if r["faellig"]:
            c.drawString(links, y, f"Bitte überweisen Sie den Betrag bis {r['faellig']} ohne Abzug.")

    # Fuß
    c.setFont("Helvetica", 8)
    c.setFillColor(colors.HexColor("#4a5a68"))
    fuss = r["lieferant"][0]
    if r["iban"]:
        fuss += f" · IBAN {' '.join(r['iban'][i:i+4] for i in range(0, len(r['iban']), 4))}"
    if r["uid"]:
        fuss += f" · UID {r['uid']}"
    c.drawString(links, 20 * mm, fuss)
    c.setFillColor(colors.HexColor("#b03a2e"))
    c.drawString(links, 14 * mm, "MUSTERRECHNUNG: Firma, Daten und Beträge sind erfunden (Testdaten für die KI-Box).")
    c.showPage()
    c.save()
    print("geschrieben:", pfad.name)


if __name__ == "__main__":
    ZIEL.mkdir(exist_ok=True)
    for r in RECHNUNGEN:
        zeichne(r)
