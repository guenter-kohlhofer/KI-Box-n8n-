// n8n-Knoten "Protokollieren"
// Darüber steht der Inhalt von src/ausgabe.js.
// Hält jede Entscheidung fest (auch Ablehnungen), schreibt die Vorerfassung
// als CSV neu und baut bei Freigabe den Kalendereintrag für die Zahlungsfrist.
const p = $('Prüfen').item.json;
const r = p.rechnung;
const w = p.ergebnis.werte;
const entscheidung = $json.Entscheidung === 'Freigeben' ? 'Freigeben' : 'Ablehnen';
const jetzt = new Date();

const eintrag = {
  erfasst_am: jetzt.toLocaleString('de-AT', { timeZone: 'Europe/Vienna' }),
  entscheidung,
  ampel: p.ergebnis.ampel,
  lieferant_name: r.lieferant_name ?? null,
  lieferant_uid: r.lieferant_uid ?? null,
  rechnungsnummer: r.rechnungsnummer ?? null,
  rechnungsdatum: w.rechnungsdatum ? datumAT(w.rechnungsdatum) : (r.rechnungsdatum ?? null),
  netto: w.netto,
  ust_satz: w.satz,
  ust: w.ust,
  brutto: w.brutto,
  faellig_am: w.faellig_am ? datumAT(w.faellig_am) : null,
  iban: r.iban ?? null,
  befunde: p.ergebnis.befunde.filter((b) => b.stufe !== 'info').map((b) => b.code).join(', '),
  kommentar: $json.Kommentar || '',
  dateiname: p.dateiname,
};

const speicher = $getWorkflowStaticData('global');
speicher.rechnungen = [...(speicher.rechnungen || []), eintrag];

const binaer = (text, dateiname, mime) => ({
  data: Buffer.from(text, 'utf8').toString('base64'),
  mimeType: mime,
  fileName: dateiname,
});

const binary = {
  csv: binaer(baueCsv(speicher.rechnungen), 'vorerfassung.csv', 'text/csv'),
};

const sicher = (s) => String(s || 'ohne-nummer').replace(/[^A-Za-z0-9_-]+/g, '-');
let icsDatei = null;
if (entscheidung === 'Freigeben' && w.faellig_am) {
  icsDatei = `${w.faellig_am}_${sicher(r.rechnungsnummer)}.ics`;
  binary.ics = binaer(baueIcs({
    uid: `${sicher(r.lieferant_uid || r.lieferant_name)}-${sicher(r.rechnungsnummer)}`,
    faellig_am: w.faellig_am,
    lieferant: r.lieferant_name,
    rechnungsnummer: r.rechnungsnummer,
    brutto: w.brutto,
    iban: r.iban,
    jetzt: jetzt.toISOString(),
  }), icsDatei, 'text/calendar');
}

const meldung = entscheidung === 'Freigeben'
  ? `Rechnung ${r.rechnungsnummer ?? ''} von ${r.lieferant_name ?? '?'} über ${euro(w.brutto)} ist in der Vorerfassung.` +
    (icsDatei ? ` Die Zahlungsfrist (${datumAT(w.faellig_am)}) liegt als Kalendereintrag bereit.` : '')
  : `Rechnung ${r.rechnungsnummer ?? ''} wurde abgelehnt und nicht übernommen. Die Entscheidung ist protokolliert.`;

return {
  json: { ...eintrag, ics_datei: icsDatei, meldung, anzahl_im_protokoll: speicher.rechnungen.length },
  binary,
};
