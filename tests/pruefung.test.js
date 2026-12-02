// Tests für die Prüfregeln. Start: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pruefeRechnung, betrag, datum, ibanGueltig, uidGueltig } = require('../src/pruefung.js');

const HEUTE = '2026-11-27';

// So sieht eine saubere Rechnung aus, wenn die KI sie gelesen hat
// (entspricht beispielrechnungen/01_buerobedarf_korrekt.pdf)
const korrekt = () => ({
  lieferant_name: 'Muster Bürobedarf GmbH',
  lieferant_adresse: 'Annenstraße 99, 8020 Graz',
  lieferant_uid: 'ATU12345675',
  empfaenger_name: 'Kanzlei Beispiel & Partner',
  empfaenger_adresse: 'Musterplatz 1, 8010 Graz',
  empfaenger_uid: 'ATU98765434',
  rechnungsnummer: 'RE-2026-0417',
  rechnungsdatum: '19.11.2026',
  leistungsdatum: '19.11.2026',
  faellig_am: '03.12.2026',
  positionen: [
    { bezeichnung: 'Kopierpapier', menge: 6, einzelpreis_netto: 24.9, gesamt_netto: 149.4 },
    { bezeichnung: 'Toner', menge: 2, einzelpreis_netto: 89, gesamt_netto: 178 },
    { bezeichnung: 'Ordner', menge: 20, einzelpreis_netto: 2.85, gesamt_netto: 57 },
  ],
  netto_summe: 384.4,
  ust_satz: 20,
  ust_betrag: 76.88,
  brutto_summe: 461.28,
  iban: 'AT98 9999 1000 0001 2026',
});

const codes = (e) => e.befunde.map((b) => b.code);

test('saubere Rechnung bekommt grüne Ampel', () => {
  const e = pruefeRechnung(korrekt(), { heute: HEUTE });
  assert.equal(e.ampel, 'gruen', JSON.stringify(e.befunde));
  assert.equal(e.werte.faellig_am, '2026-12-03');
});

test('Summenfehler wird erkannt (Kaffee-Rechnung)', () => {
  const r = {
    ...korrekt(),
    lieferant_uid: 'ATU24681351',
    netto_summe: 235.6, ust_satz: 10, ust_betrag: 23.56, brutto_summe: 268.0,
    positionen: [{ bezeichnung: 'Kaffee', menge: 8, einzelpreis_netto: 18.5, gesamt_netto: 148 },
      { bezeichnung: 'Espresso', menge: 4, einzelpreis_netto: 21.9, gesamt_netto: 87.6 }],
  };
  const e = pruefeRechnung(r, { heute: HEUTE });
  assert.equal(e.ampel, 'rot');
  assert.ok(codes(e).includes('SUMME'));
  assert.match(e.befunde.find((b) => b.code === 'SUMME').text, /259,16|259\.16/);
});

test('falsch ausgewiesene Steuer wird erkannt', () => {
  const e = pruefeRechnung({ ...korrekt(), ust_betrag: 70, brutto_summe: 454.4 }, { heute: HEUTE });
  assert.ok(codes(e).includes('UST_BETRAG'));
});

test('IBAN mit Zahlendreher wird abgelehnt', () => {
  const e = pruefeRechnung({ ...korrekt(), iban: 'AT369999300000001341' }, { heute: HEUTE });
  assert.equal(e.ampel, 'rot');
  assert.ok(codes(e).includes('IBAN_UNGUELTIG'));
});

test('Kleinbetragsrechnung braucht keinen Empfänger und keine UID', () => {
  const e = pruefeRechnung({
    lieferant_name: 'Papierhandlung Beispiel', lieferant_adresse: 'Sackstraße 3, 8010 Graz',
    rechnungsnummer: 'K-55821', rechnungsdatum: '20.11.2026', leistungsdatum: '20.11.2026',
    positionen: [{ bezeichnung: 'Kugelschreiber', menge: 1, einzelpreis_netto: null, gesamt_netto: null }],
    ust_satz: 20, brutto_summe: 32.0, bezahlt: true,
  }, { heute: HEUTE });
  assert.ok(codes(e).includes('KLEINBETRAG'));
  assert.ok(!codes(e).includes('PFLICHT_EMPFAENGER'));
  assert.ok(!codes(e).includes('PFLICHT_UID'));
  assert.equal(e.ampel, 'gruen', JSON.stringify(e.befunde));
  assert.ok(codes(e).includes('BEZAHLT'));
  assert.equal(e.werte.faellig_am, null); // kein Kalendereintrag für bezahlte Belege
});

test('über 400 € fehlt der Empfänger: Fehler', () => {
  const e = pruefeRechnung({ ...korrekt(), empfaenger_name: null }, { heute: HEUTE });
  assert.ok(codes(e).includes('PFLICHT_EMPFAENGER'));
});

test('über 10.000 € ist die UID des Empfängers Pflicht', () => {
  const r = { ...korrekt(), empfaenger_uid: null, netto_summe: 10000, ust_betrag: 2000, brutto_summe: 12000, positionen: [{ bezeichnung: 'X', menge: 1, einzelpreis_netto: 10000, gesamt_netto: 10000 }] };
  const e = pruefeRechnung(r, { heute: HEUTE });
  assert.ok(codes(e).includes('PFLICHT_UID_EMPFAENGER'));
  assert.ok(codes(e).includes('VIER_AUGEN'));
});

test('doppelt eingereichte Rechnung wird erkannt', () => {
  const bekannte = [{ lieferant_uid: 'ATU12345675', rechnungsnummer: 're-2026-0417' }];
  const e = pruefeRechnung(korrekt(), { heute: HEUTE, bekannte });
  assert.ok(codes(e).includes('DUBLETTE'));
  assert.equal(e.ampel, 'rot');
});

test('gleiche Nummer bei anderem Lieferanten ist keine Dublette', () => {
  const bekannte = [{ lieferant_uid: 'ATU13579135', rechnungsnummer: 'RE-2026-0417' }];
  const e = pruefeRechnung(korrekt(), { heute: HEUTE, bekannte });
  assert.ok(!codes(e).includes('DUBLETTE'));
});

test('deutscher Steuersatz 19 % gibt Warnung', () => {
  const e = pruefeRechnung({ ...korrekt(), ust_satz: 19, ust_betrag: 73.04, brutto_summe: 457.44 }, { heute: HEUTE });
  assert.ok(codes(e).includes('UST_SATZ'));
  assert.equal(e.ampel, 'gelb');
});

test('Rechnung aus der Zukunft und Fälligkeit vor Rechnungsdatum', () => {
  const e = pruefeRechnung({ ...korrekt(), rechnungsdatum: '01.12.2026', faellig_am: '28.11.2026' }, { heute: HEUTE });
  assert.ok(codes(e).includes('DATUM_ZUKUNFT'));
  assert.ok(codes(e).includes('FAELLIG_VOR_RECHNUNG'));
});

test('fehlende Fälligkeit: 14 Tage ab Rechnungsdatum geschätzt', () => {
  const e = pruefeRechnung({ ...korrekt(), faellig_am: null }, { heute: HEUTE });
  assert.equal(e.werte.faellig_am, '2026-12-03');
  assert.equal(e.werte.faellig_geschaetzt, true);
});

test('hoher Betrag verlangt Vier-Augen-Freigabe', () => {
  const r = { ...korrekt(), netto_summe: 6600, ust_betrag: 1320, brutto_summe: 7920, positionen: [{ bezeichnung: 'Server', menge: 1, einzelpreis_netto: 6600, gesamt_netto: 6600 }] };
  const e = pruefeRechnung(r, { heute: HEUTE, freigabegrenze: 5000 });
  assert.ok(codes(e).includes('VIER_AUGEN'));
  assert.equal(e.ampel, 'gelb');
});

test('leere KI-Antwort führt zu Fehlern statt Absturz', () => {
  const e = pruefeRechnung(null, { heute: HEUTE });
  assert.equal(e.ampel, 'rot');
  assert.ok(e.befunde.length > 3);
});

test('Beträge in österreichischer Schreibweise', () => {
  assert.equal(betrag('1.234,56 €'), 1234.56);
  assert.equal(betrag('EUR 99,90'), 99.9);
  assert.equal(betrag('1,234.56'), 1234.56);
  assert.equal(betrag('1.234'), 1234);
  assert.equal(betrag(12.5), 12.5);
  assert.equal(betrag(''), null);
  assert.equal(betrag('abc'), null);
});

test('Datumsformate', () => {
  assert.equal(datum('05.11.2026'), '2026-11-05');
  assert.equal(datum('5.1.2026'), '2026-01-05');
  assert.equal(datum('2026-11-05'), '2026-11-05');
  assert.equal(datum('31.02.2026'), null);
  assert.equal(datum('Oktober 2026'), null);
});

test('IBAN-Prüfsumme', () => {
  assert.equal(ibanGueltig('AT61 1904 3002 3457 3201'), true); // Beispiel-IBAN aus ISO 13616
  assert.equal(ibanGueltig('AT61 1904 3002 3457 3210'), false);
  assert.equal(ibanGueltig('AT6119043002345732'), false); // zu kurz
  assert.equal(ibanGueltig('DE89370400440532013000'), true);
});

test('UID-Prüfziffer Österreich', () => {
  assert.equal(uidGueltig('ATU12345675'), true);
  assert.equal(uidGueltig('ATU12345676'), false);
  assert.equal(uidGueltig('ATU1234567'), false);
  assert.equal(uidGueltig('AT U12345675'), true);
  assert.equal(uidGueltig('DE123456789'), true); // nur Format
});

test('falsch gelesene Menge in einer Position wird gemeldet', () => {
  const r = korrekt();
  r.positionen[0].menge = 5; // KI hat "Karton à 5 Pkg." als Menge gelesen
  const e = pruefeRechnung(r, { heute: HEUTE });
  assert.ok(codes(e).includes('POSITION_GELESEN'));
  assert.equal(e.ampel, 'gelb');
});

test('Kassenbeleg: Netto und Steuer werden aus dem Bruttobetrag herausgerechnet', () => {
  const beleg = {
    lieferant_name: 'Papierhandlung Beispiel', lieferant_adresse: 'Sackstraße 3, 8010 Graz',
    leistungsdatum: '20.11.2026', rechnungsdatum: '20.11.2026', bezahlt: true,
    positionen: [{ bezeichnung: 'Kugelschreiber', menge: 1, einzelpreis_netto: 12, gesamt_netto: 12 }],
    ust_satz: 20, brutto_summe: 32,
  };
  const ohne = pruefeRechnung(beleg, { heute: HEUTE });
  assert.equal(ohne.werte.netto, 26.67);
  assert.equal(ohne.werte.ust, 5.33);
  // KI liest Brutto als Netto und rechnet Steuer dazu: Lesefehler, kein Summenfehler
  const falsch = pruefeRechnung({ ...beleg, netto_summe: 32, ust_betrag: 6.4 }, { heute: HEUTE });
  assert.ok(falsch.befunde.some((b) => b.code === 'NETTO_GLEICH_BRUTTO'));
  assert.ok(!falsch.befunde.some((b) => b.code === 'SUMME'));
  assert.equal(falsch.ampel, 'gelb');
});

test('Positionen mit Bruttopreisen (Privatkunden-Rechnung) sind kein Fehler', () => {
  const r = { ...korrekt(), positionen: [
    { bezeichnung: 'Fassung', menge: 1, einzelpreis_netto: 184.95, gesamt_netto: 184.95 },
    { bezeichnung: 'Gläser', menge: 1, einzelpreis_netto: 276.33, gesamt_netto: 276.33 },
  ] };
  const e = pruefeRechnung(r, { heute: HEUTE });
  assert.ok(!codes(e).includes('POSITIONEN'), JSON.stringify(e.befunde));
  const fehlt = pruefeRechnung({ ...r, positionen: r.positionen.slice(0, 1) }, { heute: HEUTE });
  assert.ok(codes(fehlt).includes('POSITIONEN'));
});

test('Überfällig-Hinweis zeigt das Datum österreichisch', () => {
  const e = pruefeRechnung({ ...korrekt(), faellig_am: '20.11.2026' }, { heute: HEUTE });
  assert.match(e.befunde.find((b) => b.code === 'UEBERFAELLIG').text, /20\.11\.2026/);
});

test('Reverse Charge mit Hinweis: gelb mit eigenem Befund statt UST_NULL', () => {
  const e = pruefeRechnung({ ...korrekt(), ust_satz: 0, ust_betrag: 0, brutto_summe: 384.4,
    steuerhinweis: 'Übergang der Steuerschuld auf den Leistungsempfänger gem. § 19 Abs. 1a UStG' }, { heute: HEUTE });
  assert.ok(codes(e).includes('REVERSE_CHARGE'));
  assert.ok(!codes(e).includes('UST_NULL'));
  assert.equal(e.ampel, 'gelb');
});

test('Kleinunternehmer braucht keine UID und ist grün', () => {
  const e = pruefeRechnung({ ...korrekt(), lieferant_uid: null, ust_satz: 0, ust_betrag: 0, brutto_summe: 384.4,
    steuerhinweis: 'Umsatzsteuerbefreit – Kleinunternehmer gem. § 6 Abs. 1 Z 27 UStG' }, { heute: HEUTE });
  assert.ok(codes(e).includes('KLEINUNTERNEHMER'));
  assert.ok(!codes(e).includes('PFLICHT_UID'));
  assert.equal(e.ampel, 'gruen', JSON.stringify(e.befunde));
});

test('Null Prozent ohne Begründung bleibt eine Warnung', () => {
  const e = pruefeRechnung({ ...korrekt(), ust_satz: 0, ust_betrag: 0, brutto_summe: 384.4 }, { heute: HEUTE });
  assert.ok(codes(e).includes('UST_NULL'));
});

test('Gutschrift: negativer Betrag, keine Frist, kein Kleinbetrag', () => {
  const e = pruefeRechnung({ ...korrekt(), iban: null, faellig_am: null, netto_summe: -100, ust_betrag: -20, brutto_summe: -120,
    positionen: [{ bezeichnung: 'Retour Toner', menge: 1, einzelpreis_netto: -100, gesamt_netto: -100 }] }, { heute: HEUTE });
  assert.ok(codes(e).includes('GUTSCHRIFT'));
  assert.ok(!codes(e).includes('KLEINBETRAG'));
  assert.ok(!codes(e).includes('IBAN_FEHLT'));
  assert.equal(e.werte.faellig_am, null);
  assert.equal(e.ampel, 'gelb', JSON.stringify(e.befunde));
});

test('PDF ohne Text (Scan) wird rot', () => {
  const e = pruefeRechnung(korrekt(), { heute: HEUTE, textLaenge: 3 });
  assert.ok(codes(e).includes('KEIN_TEXT'));
  assert.equal(e.ampel, 'rot');
  assert.ok(!codes(pruefeRechnung(korrekt(), { heute: HEUTE, textLaenge: 900 })).includes('KEIN_TEXT'));
});

test('Empfänger-UID als Lieferanten-UID gelesen: rot', () => {
  const e = pruefeRechnung({ ...korrekt(), lieferant_uid: 'ATU98765434' }, { heute: HEUTE });
  assert.ok(codes(e).includes('UID_VERWECHSELT'));
  assert.equal(e.ampel, 'rot');
});

test('Gutschrift mit vergessenem Minus beim Gesamtbetrag wird korrigiert', () => {
  const e = pruefeRechnung({ ...korrekt(), iban: null, faellig_am: null, netto_summe: -146, ust_betrag: -29.2, brutto_summe: 175.2,
    positionen: [{ bezeichnung: 'Retour', menge: 1, einzelpreis_netto: -146, gesamt_netto: -146 }] }, { heute: HEUTE });
  assert.ok(codes(e).includes('VORZEICHEN'));
  assert.ok(codes(e).includes('GUTSCHRIFT'));
  assert.ok(!codes(e).includes('SUMME'));
  assert.equal(e.werte.brutto, -175.2);
});

test('Gemischte Steuersätze werden je Satz nachgerechnet', () => {
  const r = { ...korrekt(), netto_summe: 640.5, ust_satz: 20, ust_betrag: 82.5, brutto_summe: 723,
    ust_aufteilung: [{ satz: 10, netto: 470, ust: 47 }, { satz: 20, netto: 170.5, ust: 34.1 }],
    positionen: [{ bezeichnung: 'Kaffee', menge: 1, einzelpreis_netto: 470, gesamt_netto: 470 }, { bezeichnung: 'Spülmittel', menge: 1, einzelpreis_netto: 170.5, gesamt_netto: 170.5 }] };
  const gut = pruefeRechnung({ ...r, ust_betrag: 81.1, brutto_summe: 721.6 }, { heute: HEUTE });
  assert.equal(gut.ampel, 'gruen', JSON.stringify(gut.befunde));
  const falsch = pruefeRechnung({ ...r, ust_aufteilung: [{ satz: 10, netto: 470, ust: 48.4 }, { satz: 20, netto: 170.5, ust: 34.1 }] }, { heute: HEUTE });
  assert.ok(codes(falsch).includes('UST_BETRAG'));
});

test('Eigene UID als Lieferanten-UID erkannt, auch ohne Empfänger-UID', () => {
  const e = pruefeRechnung({ ...korrekt(), lieferant_uid: 'ATU98765434', empfaenger_uid: null }, { heute: HEUTE, eigeneUid: 'ATU 98765434' });
  assert.ok(codes(e).includes('UID_VERWECHSELT'));
});

test('Reverse Charge ohne gelesenen Steuersatz gilt als 0 %', () => {
  const e = pruefeRechnung({ ...korrekt(), ust_satz: null, ust_betrag: 0, brutto_summe: 384.4,
    steuerhinweis: 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge)' }, { heute: HEUTE });
  assert.ok(!codes(e).includes('PFLICHT_UST_SATZ'));
  assert.ok(codes(e).includes('REVERSE_CHARGE'));
});

test('Empfänger gleich Lieferant gilt als fehlender Empfänger', () => {
  const e = pruefeRechnung({ ...korrekt(), empfaenger_name: 'Muster Bürobedarf GmbH' }, { heute: HEUTE });
  assert.ok(codes(e).includes('PFLICHT_EMPFAENGER'));
});

test('Kassenbeleg: Netto 0 und Steuer 0 heißt "nicht angegeben"', () => {
  const e = pruefeRechnung({ lieferant_name: 'Papierhandlung', lieferant_adresse: 'Sackstraße 3, 8010 Graz', leistungsdatum: '20.11.2026',
    rechnungsdatum: '20.11.2026', bezahlt: true, positionen: [{ bezeichnung: 'Stift', menge: 1, einzelpreis_netto: 32, gesamt_netto: 32 }],
    ust_satz: 20, netto_summe: 0, ust_betrag: 0, brutto_summe: 32 }, { heute: HEUTE });
  assert.ok(!codes(e).includes('SUMME'));
  assert.equal(e.werte.netto, 26.67);
});

test('Steuersatz mit Rundungsrest (10.000000000000009) gilt als 10 %', () => {
  const e = pruefeRechnung({ ...korrekt(), ust_satz: 20.000000000000004 }, { heute: HEUTE });
  assert.ok(!codes(e).includes('UST_SATZ'));
});
