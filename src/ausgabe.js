// KI-Box: was der Mensch sieht und was am Ende abgelegt wird
// ------------------------------------------------------------
// - Freigabe-Seite (HTML-Tabelle im n8n-Formular)
// - Vorerfassung als CSV (öffnet sich in Excel, Trennzeichen Semikolon)
// - Zahlungsfrist als Kalendereintrag (.ics, für Outlook, Google, Apple)
// Läuft wie pruefung.js in den Tests und im n8n-Workflow.

function html(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function euro(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '–';
  n = Number(n);
  const ganz = Math.round(Math.abs(n) * 100);
  const euroTeil = String(Math.floor(ganz / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-' : '') + euroTeil + ',' + String(ganz % 100).padStart(2, '0') + ' €';
}

function datumAT(iso) {
  if (!iso) return '–';
  const [j, m, t] = String(iso).split('-');
  return `${t}.${m}.${j}`;
}

const AMPEL = {
  gruen: '🟢 Grün: alles geprüft, kann freigegeben werden',
  gelb: '🟡 Gelb: bitte die Hinweise ansehen',
  rot: '🔴 Rot: so nicht freigeben',
};
const SYMBOL = { fehler: '🔴', warnung: '🟡', info: 'ℹ️' };

// Die Freigabe-Seite. Alle Werte aus der KI werden maskiert,
// damit eine präparierte Rechnung kein HTML einschleusen kann.
function baueFreigabeHtml(rechnung, ergebnis, meta = {}) {
  const r = rechnung || {};
  const w = ergebnis.werte || {};
  const zeilen = [
    ['Lieferant', `${r.lieferant_name ?? '–'}<br>${r.lieferant_adresse ?? ''}`, true],
    ['UID Lieferant', r.lieferant_uid],
    ['Rechnungsnummer', r.rechnungsnummer],
    ['Rechnungsdatum', w.rechnungsdatum ? datumAT(w.rechnungsdatum) : r.rechnungsdatum],
    ['Leistung', r.leistungsdatum],
    ['Netto', euro(w.netto)],
    ['USt', Array.isArray(r.ust_aufteilung) && r.ust_aufteilung.length > 1
      ? r.ust_aufteilung.map((t) => `${t.satz} % = ${euro(t.ust)}`).join(' + ') + ` = ${euro(w.ust)}`
      : w.satz !== null && w.satz !== undefined ? `${w.satz} % = ${euro(w.ust)}` : '–'],
    ['Brutto', euro(w.brutto)],
    ['Fällig am', w.bezahlt ? 'schon bezahlt' : w.faellig_am ? datumAT(w.faellig_am) + (w.faellig_geschaetzt ? ' (geschätzt, 14 Tage)' : '') : '–'],
    ['IBAN', r.iban],
  ];
  const tabelle = zeilen
    .map(([k, v, roh]) => {
      const wert = roh
        ? String(v).split('<br>').map(html).join('<br>')
        : html(v ?? '–');
      return `<tr><th>${html(k)}</th><td>${wert}</td></tr>`;
    })
    .join('');

  const positionen = (Array.isArray(r.positionen) ? r.positionen : [])
    .map((p) => `<li>${html(p.menge ?? 1)} × ${html(p.bezeichnung)}${p.gesamt_netto != null ? ' = ' + html(euro(p.gesamt_netto)) : ''}</li>`)
    .join('');

  const befunde = (ergebnis.befunde || [])
    .map((b) => `<li>${SYMBOL[b.stufe] || ''} ${html(b.text)}</li>`)
    .join('');

  return [
    `<h3>${html(AMPEL[ergebnis.ampel] || ergebnis.ampel)}</h3>`,
    meta.dateiname ? `<p>Datei: <code>${html(meta.dateiname)}</code>${meta.dauer ? ` · von der KI gelesen in ${html(meta.dauer)} s (${html(meta.modell || '')}, lokal)` : ''}</p>` : '',
    `<table><tbody>${tabelle}</tbody></table>`,
    positionen ? `<p><strong>Positionen</strong></p><ul>${positionen}</ul>` : '',
    `<p><strong>Prüfung</strong></p><ul>${befunde || '<li>Keine Auffälligkeiten.</li>'}</ul>`,
    '<p><em>Die KI hat nur gelesen. Gerechnet und geprüft hat fester Code. Entscheiden tun Sie.</em></p>',
  ].join('');
}

// CSV für Excel (österreichisch: Semikolon, Dezimalkomma, BOM für Umlaute)
const CSV_SPALTEN = [
  ['erfasst_am', 'Erfasst am'],
  ['entscheidung', 'Entscheidung'],
  ['ampel', 'Ampel'],
  ['lieferant_name', 'Lieferant'],
  ['lieferant_uid', 'UID'],
  ['rechnungsnummer', 'Rechnungsnummer'],
  ['rechnungsdatum', 'Rechnungsdatum'],
  ['netto', 'Netto'],
  ['ust_satz', 'USt-Satz'],
  ['ust', 'USt'],
  ['brutto', 'Brutto'],
  ['faellig_am', 'Fällig am'],
  ['iban', 'IBAN'],
  ['befunde', 'Befunde'],
  ['kommentar', 'Kommentar'],
  ['dateiname', 'Datei'],
];

function csvFeld(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? v.toFixed(2).replace('.', ',') : String(v);
  // Formel-Einschleusung in Excel verhindern (=, +, -, @ am Anfang)
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  if (/[;"\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function baueCsv(eintraege) {
  const kopf = CSV_SPALTEN.map(([, titel]) => titel).join(';');
  const zeilen = eintraege.map((e) => CSV_SPALTEN.map(([feld]) => {
    const v = e[feld];
    if (feld === 'ust_satz' && typeof v === 'number') return String(v).replace('.', ',');
    return csvFeld(v);
  }).join(';'));
  return '\uFEFF' + [kopf, ...zeilen].join('\r\n') + '\r\n';
}

// Kalendereintrag (RFC 5545), ganztägig am Fälligkeitstag,
// mit Erinnerung zwei Tage vorher.
function icsText(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// Zeilen über 75 Byte müssen umbrochen werden (RFC 5545, Abschnitt 3.1)
function falte(zeile) {
  const teile = [];
  let aktuell = '';
  let bytes = 0;
  for (const z of zeile) {
    const b = encodeURIComponent(z).replace(/%[0-9A-F]{2}/g, 'x').length;
    if (bytes + b > (teile.length ? 74 : 75)) {
      teile.push(aktuell);
      aktuell = '';
      bytes = 0;
    }
    aktuell += z;
    bytes += b;
  }
  teile.push(aktuell);
  return teile.join('\r\n ');
}

function baueIcs({ uid, faellig_am, lieferant, rechnungsnummer, brutto, iban, jetzt }) {
  const tag = String(faellig_am).replace(/-/g, '');
  const folgetag = new Date(Date.parse(faellig_am) + 86400000).toISOString().slice(0, 10).replace(/-/g, '');
  const stempel = (jetzt || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+/, '').slice(0, 15) + 'Z';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KI-Box//Rechnungen//DE',
    'BEGIN:VEVENT',
    `UID:${icsText(uid)}@ki-box.local`,
    `DTSTAMP:${stempel}`,
    `DTSTART;VALUE=DATE:${tag}`,
    `DTEND;VALUE=DATE:${folgetag}`,
    `SUMMARY:${icsText(`Zahlung fällig: ${lieferant} (${euro(brutto)})`)}`,
    `DESCRIPTION:${icsText(`Rechnung ${rechnungsnummer}\nBetrag ${euro(brutto)}\nIBAN ${iban || '–'}\nFreigegeben über die KI-Box.`)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Rechnung bezahlen',
    'TRIGGER:-P2D',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(falte).join('\r\n') + '\r\n';
}

// --- export (wird für n8n entfernt) ---
module.exports = { baueFreigabeHtml, baueCsv, baueIcs, html, euro, datumAT };
