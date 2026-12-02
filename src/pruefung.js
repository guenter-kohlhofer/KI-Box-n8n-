// KI-Box: Prüfregeln für eingehende Rechnungen
// ------------------------------------------------
// Die KI liest die Rechnung nur aus. Ob die Zahlen stimmen, entscheidet
// dieser Code: nachvollziehbar, testbar, ohne Zufall.
//
// Die Datei läuft zweimal:
//   1. in den Tests (node --test)
//   2. im n8n-Knoten "Prüfen" (scripts/baue-workflow.js kopiert sie hinein)
//
// Grundlage: Rechnungsmerkmale nach § 11 UStG (Österreich).
// Keine Steuerberatung, sondern eine Vorprüfung für den Menschen.

const KLEINBETRAG_GRENZE = 400; // € brutto, § 11 Abs. 6 UStG
const UID_EMPFAENGER_GRENZE = 10000; // € brutto, § 11 Abs. 1 Z 2 UStG
const UST_SAETZE_AT = [20, 13, 10, 0];
const TOLERANZ = 0.02; // € Rundungsdifferenz, die noch als richtig gilt

// "1.234,56 €" -> 1234.56 ; 1234.5 -> 1234.5 ; "" -> null
function betrag(wert) {
  if (wert === null || wert === undefined || wert === '') return null;
  if (typeof wert === 'number') return Number.isFinite(wert) ? wert : null;
  let s = String(wert).replace(/[€\s]|EUR/gi, '');
  if (s === '') return null;
  const komma = s.lastIndexOf(',');
  const punkt = s.lastIndexOf('.');
  if (komma > punkt) {
    s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56
  } else if (punkt > komma && komma !== -1) {
    s = s.replace(/,/g, ''); // 1,234.56
  } else if (komma === -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ''); // 1.234 ohne Nachkomma
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// "05.11.2026" oder "2026-11-05" -> "2026-11-05" ; sonst null
function datum(wert) {
  if (!wert) return null;
  const s = String(wert).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return gueltigesDatum(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/);
  if (m) return gueltigesDatum(+m[3], +m[2], +m[1]);
  return null;
}

function gueltigesDatum(j, m, t) {
  const d = new Date(Date.UTC(j, m - 1, t));
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== t) return null;
  return d.toISOString().slice(0, 10);
}

function tageZwischen(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

// 1234.5 -> "1.234,50 €"
function eur(n) {
  const ganz = Math.round(Math.abs(n) * 100);
  const euroTeil = String(Math.floor(ganz / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-' : '') + euroTeil + ',' + String(ganz % 100).padStart(2, '0') + ' €';
}

function runde(n) {
  return Math.round(n * 100) / 100;
}

function norm(wert) {
  return String(wert ?? '').replace(/\s/g, '').toUpperCase();
}

function leer(wert) {
  return wert === null || wert === undefined || String(wert).trim() === '';
}

// IBAN-Prüfsumme nach ISO 13616 (Modulo 97). Prüft nur die Schreibweise,
// nicht, ob das Konto existiert.
function ibanGueltig(iban) {
  if (!iban) return false;
  const s = String(iban).replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith('AT') && s.length !== 20) return false;
  const umgestellt = s.slice(4) + s.slice(0, 4);
  let rest = 0;
  for (const z of umgestellt) {
    const wert = /[A-Z]/.test(z) ? String(z.charCodeAt(0) - 55) : z;
    for (const ziffer of wert) rest = (rest * 10 + Number(ziffer)) % 97;
  }
  return rest === 1;
}

// Österreichische UID-Nummer: ATU + 8 Ziffern, die letzte ist eine Prüfziffer
// (Verfahren wie in den Prüfregeln der EU-Kommission für VIES).
// Prüft nur die Schreibweise. Ob die Nummer vergeben ist, sagt nur
// FinanzOnline oder VIES.
function uidGueltig(uid) {
  if (!uid) return false;
  const s = String(uid).replace(/\s/g, '').toUpperCase();
  if (s.startsWith('AT')) {
    const m = s.match(/^ATU(\d{8})$/);
    if (!m) return false;
    const c = m[1].split('').map(Number); // c[0]..c[7] = C2..C9
    const quer = (x) => Math.floor(x / 5) + ((x * 2) % 10);
    const r = quer(c[1]) + quer(c[3]) + quer(c[5]);
    const pruef = (10 - ((r + c[0] + c[2] + c[4] + c[6] + 4) % 10)) % 10;
    return pruef === c[7];
  }
  // andere EU-Länder: nur grobe Form (Länderkürzel + 8 bis 12 Zeichen)
  return /^(BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK)[0-9A-Z]{8,12}$/.test(s);
}

// Hauptfunktion
// rechnung: das JSON, das die KI geliefert hat (siehe src/schema.json)
// optionen.bekannte: Liste schon erfasster Rechnungen [{lieferant_uid, lieferant_name, rechnungsnummer}]
// optionen.heute: "JJJJ-MM-TT" (für Tests), sonst das heutige Datum
// optionen.freigabegrenze: ab diesem Bruttobetrag Vier-Augen-Hinweis
function pruefeRechnung(rechnung, optionen = {}) {
  const r = rechnung || {};
  const heute = optionen.heute || new Date().toISOString().slice(0, 10);
  const bekannte = optionen.bekannte || [];
  const freigabegrenze = optionen.freigabegrenze ?? 5000;
  const befunde = [];
  const fehler = (code, text) => befunde.push({ stufe: 'fehler', code, text });
  const warnung = (code, text) => befunde.push({ stufe: 'warnung', code, text });
  const info = (code, text) => befunde.push({ stufe: 'info', code, text });

  let netto = betrag(r.netto_summe);
  let ust = betrag(r.ust_betrag);
  let brutto = betrag(r.brutto_summe);
  // Gutschrift: Netto und Steuer negativ, Gesamtbetrag ohne Minus gelesen? Dann fehlt nur das Vorzeichen.
  if (netto !== null && ust !== null && brutto !== null && netto < 0 && ust <= 0 && brutto > 0
      && Math.abs(runde(netto + ust) + brutto) <= TOLERANZ) {
    warnung('VORZEICHEN', `Gesamtbetrag ohne Minus gelesen, Netto und Steuer sind negativ. Gerechnet wird mit ${eur(-brutto)}.`);
    brutto = -brutto;
  }
  let satz = betrag(r.ust_satz);
  if (satz !== null) satz = runde(satz); // 10.000000000000009 -> 10
  const positionen = Array.isArray(r.positionen) ? r.positionen : [];
  const kleinbetrag = brutto !== null && brutto >= 0 && brutto <= KLEINBETRAG_GRENZE;
  const gutschrift = brutto !== null && brutto < 0;
  const hinweis = String(r.steuerhinweis || '');
  const kleinunternehmer = /kleinunternehmer|§\s*6\s*Abs\.?\s*1\s*Z\.?\s*27/i.test(hinweis);
  const reverseCharge = /reverse.?charge|steuerschuld|§\s*19\s*Abs/i.test(hinweis);
  if (satz === null && (reverseCharge || kleinunternehmer)) satz = 0; // Steuerhinweis erklärt den fehlenden Satz

  // 0. Hatte das PDF überhaupt Text? (eingescannte Rechnungen haben keinen)
  if (optionen.textLaenge !== undefined && optionen.textLaenge < 50) {
    fehler('KEIN_TEXT', 'Das PDF enthält keinen lesbaren Text (vermutlich eingescannt). Die KI hatte nichts zu lesen: bitte händisch erfassen.');
  }

  // 1. Pflichtangaben nach § 11 UStG
  if (leer(r.lieferant_name)) fehler('PFLICHT_LIEFERANT', 'Name des Lieferanten fehlt.');
  if (leer(r.lieferant_adresse)) fehler('PFLICHT_LIEFERANT_ADRESSE', 'Anschrift des Lieferanten fehlt.');
  if (positionen.length === 0) fehler('PFLICHT_POSITIONEN', 'Keine Positionen (Menge und Bezeichnung der Leistung) erkannt.');
  if (leer(r.leistungsdatum)) {
    fehler('PFLICHT_LEISTUNGSDATUM', 'Tag oder Zeitraum der Leistung fehlt.');
  }
  if (brutto === null) fehler('PFLICHT_BRUTTO', 'Gesamtbetrag (brutto) fehlt oder ist nicht lesbar.');
  if (satz === null) fehler('PFLICHT_UST_SATZ', 'Steuersatz fehlt.');

  if (kleinbetrag) {
    info('KLEINBETRAG', `Kleinbetragsrechnung (bis ${KLEINBETRAG_GRENZE} € brutto): weniger Pflichtangaben nötig.`);
  } else {
    if (leer(r.rechnungsdatum)) fehler('PFLICHT_RECHNUNGSDATUM', 'Ausstellungsdatum fehlt.');
    if (leer(r.rechnungsnummer)) fehler('PFLICHT_NUMMER', 'Fortlaufende Rechnungsnummer fehlt.');
    if (leer(r.empfaenger_name)) fehler('PFLICHT_EMPFAENGER', 'Name des Empfängers fehlt.');
    else if (norm(r.empfaenger_name) === norm(r.lieferant_name)) fehler('PFLICHT_EMPFAENGER', 'Als Empfänger steht der Lieferant selbst da: Der Empfänger fehlt vermutlich auf der Rechnung.');
    if (leer(r.empfaenger_adresse)) fehler('PFLICHT_EMPFAENGER_ADRESSE', 'Anschrift des Empfängers fehlt.');
    if (netto === null) fehler('PFLICHT_NETTO', 'Nettobetrag fehlt.');
    if (ust === null) fehler('PFLICHT_UST_BETRAG', 'Steuerbetrag fehlt.');
    if (leer(r.lieferant_uid) && !kleinunternehmer) fehler('PFLICHT_UID', 'UID-Nummer des Lieferanten fehlt.');
  }
  if (brutto !== null && brutto > UID_EMPFAENGER_GRENZE && leer(r.empfaenger_uid)) {
    fehler('PFLICHT_UID_EMPFAENGER', `Über ${eur(UID_EMPFAENGER_GRENZE)} brutto muss auch die UID des Empfängers draufstehen.`);
  }

  // Kassenbeleg (Kleinbetrag): Oft steht nur der Bruttobetrag und "enthält 20 % USt".
  // Dann rechnet der Code Netto und Steuer selbst heraus. Hat die KI den
  // Bruttobetrag als Netto gelesen (Netto = Brutto bei Steuersatz > 0, das geht nicht),
  // wird das als Lesefehler gemeldet und ebenfalls neu gerechnet.
  if (kleinbetrag && satz !== null) {
    const nettoBer = runde((brutto * 100) / (100 + satz));
    const ustBer = runde(brutto - nettoBer);
    const nettoIstBrutto = netto !== null && satz > 0 && Math.abs(netto - brutto) <= TOLERANZ;
    if (nettoIstBrutto) {
      warnung('NETTO_GLEICH_BRUTTO', `Die KI hat den Bruttobetrag als Netto gelesen. Herausgerechnet aus ${eur(brutto)}: netto ${eur(nettoBer)}, USt ${eur(ustBer)}.`);
    }
    const nullUndNull = netto === 0 && ust === 0 && brutto > 0 && satz > 0; // "nicht angegeben" als 0 gelesen
    if (nettoIstBrutto || nullUndNull || (netto === null && ust === null)) {
      netto = nettoBer;
      ust = ustBer;
    }
  }

  // 2. Nachrechnen
  if (netto !== null && ust !== null && brutto !== null) {
    const diff = runde(netto + ust - brutto);
    if (Math.abs(diff) > TOLERANZ) {
      fehler('SUMME', `Netto + Steuer ergibt ${eur(runde(netto + ust))}, auf der Rechnung stehen ${eur(brutto)} (Differenz ${eur(diff)}).`);
    }
  }
  const aufteilung = (Array.isArray(r.ust_aufteilung) ? r.ust_aufteilung : [])
    .map((a) => ({ satz: betrag(a.satz) === null ? null : runde(betrag(a.satz)), netto: betrag(a.netto), ust: betrag(a.ust) }))
    .filter((a) => a.satz !== null);
  const gemischt = new Set(aufteilung.map((a) => a.satz)).size > 1;
  if (gemischt) {
    // Mehrere Steuersätze: jede Zeile einzeln nachrechnen, dann die Summen
    for (const a of aufteilung) {
      if (a.netto === null || a.ust === null) continue;
      const soll = runde((a.netto * a.satz) / 100);
      if (Math.abs(soll - a.ust) > TOLERANZ) {
        fehler('UST_BETRAG', `${a.satz} % von ${eur(a.netto)} sind ${eur(soll)}, ausgewiesen sind ${eur(a.ust)}.`);
      }
    }
    const summeUst = runde(aufteilung.reduce((s, a) => s + (a.ust ?? 0), 0));
    const summeNetto = runde(aufteilung.reduce((s, a) => s + (a.netto ?? 0), 0));
    if (ust !== null && Math.abs(summeUst - ust) > TOLERANZ) {
      fehler('UST_BETRAG', `Die Steuer je Satz ergibt zusammen ${eur(summeUst)}, als Summe stehen ${eur(ust)} da.`);
    }
    if (netto !== null && Math.abs(summeNetto - netto) > TOLERANZ) {
      warnung('UST_AUFTEILUNG', `Die Nettobeträge je Steuersatz ergeben ${eur(summeNetto)}, die Nettosumme ist ${eur(netto)}.`);
    }
  } else if (netto !== null && ust !== null && satz !== null) {
    const soll = runde((netto * satz) / 100);
    if (Math.abs(soll - ust) > TOLERANZ) {
      fehler('UST_BETRAG', `${satz} % von ${eur(netto)} sind ${eur(soll)}, ausgewiesen sind ${eur(ust)}.`);
    }
  }
  if (positionen.length > 0 && netto !== null && !kleinbetrag) { // Kassenbelege zeigen oft Bruttopreise
    const summe = runde(positionen.reduce((s, p) => s + (betrag(p.gesamt_netto) ?? (betrag(p.menge) ?? 1) * (betrag(p.einzelpreis_netto) ?? 0)), 0));
    // Rechnungen an Privatkunden zeigen oft Bruttopreise: dann muss die Summe zum Brutto passen
    const passtBrutto = brutto !== null && Math.abs(summe - brutto) <= TOLERANZ;
    if (Math.abs(summe - netto) > TOLERANZ && !passtBrutto) {
      warnung('POSITIONEN', `Die Positionen ergeben ${eur(summe)}, das passt weder zum Nettobetrag (${eur(netto)}) noch zum Bruttobetrag${brutto !== null ? ` (${eur(brutto)})` : ''}. Fehlt eine Position oder wurde eine falsch gelesen?`);
    }
  }

  // Hat die KI eine Positionszeile stimmig gelesen? (Menge × Einzelpreis = Gesamt)
  for (const p of positionen) {
    const m = betrag(p.menge);
    const ep = betrag(p.einzelpreis_netto);
    const g = betrag(p.gesamt_netto);
    if (m !== null && ep !== null && g !== null && Math.abs(runde(m * ep) - g) > TOLERANZ) {
      warnung('POSITION_GELESEN', `Position "${p.bezeichnung}": ${String(m).replace('.', ',')} × ${eur(ep)} ergibt nicht ${eur(g)}. Menge oder Preis vermutlich falsch gelesen, bitte auf dem PDF nachsehen.`);
    }
  }

  // 3. Steuersatz
  for (const a of gemischt ? aufteilung : []) {
    if (!UST_SAETZE_AT.includes(a.satz)) warnung('UST_SATZ', `Steuersatz ${a.satz} % gibt es in Österreich nicht.`);
  }
  if (!gemischt && satz !== null && !UST_SAETZE_AT.includes(satz)) {
    warnung('UST_SATZ', `Steuersatz ${satz} % gibt es in Österreich nicht (20, 13, 10 oder 0 %). Ausländische Rechnung?`);
  }
  if (satz === 0 && reverseCharge) {
    warnung('REVERSE_CHARGE', 'Übergang der Steuerschuld (Reverse Charge): Die Umsatzsteuer meldet Ihr Betrieb selbst. An die Buchhaltung weitergeben.');
  } else if (satz === 0 && kleinunternehmer) {
    info('KLEINUNTERNEHMER', 'Lieferant ist Kleinunternehmer: keine Umsatzsteuer, keine UID nötig.');
  } else if (satz === 0) {
    warnung('UST_NULL', 'Rechnung ohne Umsatzsteuer und ohne Begründung: Grund prüfen (Kleinunternehmer, Reverse Charge, steuerfrei).');
  }
  if (gutschrift) {
    warnung('GUTSCHRIFT', `Gutschrift über ${eur(brutto)}: nicht überweisen, mit offenen Rechnungen verrechnen.`);
  }

  // 4. UID und IBAN
  if (!leer(r.lieferant_uid) && !uidGueltig(r.lieferant_uid)) {
    fehler('UID_UNGUELTIG', `UID-Nummer ${r.lieferant_uid} ist nicht gültig geschrieben (Prüfziffer oder Format falsch).`);
  }
  if (!leer(r.lieferant_uid) && [r.empfaenger_uid, optionen.eigeneUid].some((u) => !leer(u) && norm(u) === norm(r.lieferant_uid))) {
    fehler('UID_VERWECHSELT', 'Als UID des Lieferanten steht Ihre eigene UID. Die KI hat Lieferant und Empfänger vermutlich verwechselt: bitte auf dem PDF nachsehen.');
  }
  if (!leer(r.empfaenger_uid) && !uidGueltig(r.empfaenger_uid)) {
    warnung('UID_EMPFAENGER_UNGUELTIG', `Empfänger-UID ${r.empfaenger_uid} ist nicht gültig geschrieben.`);
  }
  const bezahlt = r.bezahlt === true;
  if (bezahlt) {
    info('BEZAHLT', 'Laut Beleg schon bezahlt: keine Überweisung, keine Zahlungsfrist.');
  } else if (leer(r.iban) && !gutschrift) {
    warnung('IBAN_FEHLT', 'Keine IBAN gefunden, Zahlungsweg klären.');
  }
  if (leer(r.iban)) {
    // nichts weiter zu prüfen
  } else if (!ibanGueltig(r.iban)) {
    fehler('IBAN_UNGUELTIG', `IBAN ${r.iban} hat eine falsche Prüfsumme. Tippfehler oder Betrugsversuch?`);
  }

  // 5. Daten
  const rd = datum(r.rechnungsdatum);
  const fd = datum(r.faellig_am);
  if (!leer(r.rechnungsdatum) && !rd) warnung('DATUM_LESBAR', `Rechnungsdatum "${r.rechnungsdatum}" ist nicht lesbar.`);
  if (rd && tageZwischen(heute, rd) > 0) fehler('DATUM_ZUKUNFT', `Rechnungsdatum ${rd.split('-').reverse().join('.')} liegt in der Zukunft.`);
  if (rd && tageZwischen(rd, heute) > 365) warnung('DATUM_ALT', `Rechnung ist älter als ein Jahr (${rd.split('-').reverse().join('.')}).`);
  if (fd && rd && tageZwischen(rd, fd) < 0) fehler('FAELLIG_VOR_RECHNUNG', 'Fälligkeit liegt vor dem Rechnungsdatum.');
  if (fd && tageZwischen(heute, fd) < 0) warnung('UEBERFAELLIG', `Zahlung war schon am ${fd.split('-').reverse().join('.')} fällig.`);
  if (!fd && !bezahlt && !gutschrift) info('FAELLIG_FEHLT', 'Kein Fälligkeitsdatum erkannt, es gilt die Standardfrist (14 Tage).');

  // 6. Doppelt erfasst?
  if (!leer(r.rechnungsnummer)) {
    const nr = String(r.rechnungsnummer).trim().toLowerCase();
    const wer = String(r.lieferant_uid || r.lieferant_name || '').replace(/\s/g, '').toLowerCase();
    const doppelt = bekannte.some((b) =>
      String(b.rechnungsnummer || '').trim().toLowerCase() === nr &&
      String(b.lieferant_uid || b.lieferant_name || '').replace(/\s/g, '').toLowerCase() === wer);
    if (doppelt) fehler('DUBLETTE', `Rechnung ${r.rechnungsnummer} dieses Lieferanten wurde schon erfasst.`);
  }

  // 7. Vier-Augen-Prinzip bei hohen Beträgen
  if (brutto !== null && brutto > freigabegrenze) {
    warnung('VIER_AUGEN', `Betrag über ${eur(freigabegrenze)}: zweite Person sollte freigeben.`);
  }

  const anzahlFehler = befunde.filter((b) => b.stufe === 'fehler').length;
  const anzahlWarnungen = befunde.filter((b) => b.stufe === 'warnung').length;
  const ampel = anzahlFehler > 0 ? 'rot' : anzahlWarnungen > 0 ? 'gelb' : 'gruen';

  return {
    ampel,
    zusammenfassung:
      ampel === 'gruen' ? 'Alle Prüfungen bestanden.'
        : ampel === 'gelb' ? `${anzahlWarnungen} Hinweis(e), bitte ansehen.`
          : `${anzahlFehler} Fehler gefunden, so nicht freigeben.`,
    befunde,
    werte: {
      netto, ust, brutto, satz,
      rechnungsdatum: rd,
      faellig_am: bezahlt || gutschrift ? null : fd || (rd ? new Date(Date.parse(rd) + 14 * 86400000).toISOString().slice(0, 10) : null),
      faellig_geschaetzt: !bezahlt && !gutschrift && !fd,
      bezahlt,
    },
  };
}

// --- export (wird für n8n entfernt) ---
module.exports = { pruefeRechnung, betrag, datum, ibanGueltig, uidGueltig, KLEINBETRAG_GRENZE };
