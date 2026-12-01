// Tests für Freigabe-Seite, CSV und Kalendereintrag
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { baueFreigabeHtml, baueCsv, baueIcs, euro } = require('../src/ausgabe.js');
const { pruefeRechnung } = require('../src/pruefung.js');

test('Beträge werden österreichisch angezeigt', () => {
  assert.equal(euro(1234.5), '1.234,50 €');
  assert.equal(euro(null), '–');
});

test('Freigabe-Seite maskiert HTML aus der Rechnung', () => {
  const boese = { lieferant_name: '<img src=x onerror=alert(1)>', rechnungsnummer: '<script>x</script>', positionen: [] };
  const e = pruefeRechnung(boese, { heute: '2026-11-27' });
  const html = baueFreigabeHtml(boese, e);
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('🔴'));
});

test('CSV: Semikolon, Dezimalkomma, BOM, keine Excel-Formeln', () => {
  const csv = baueCsv([{ lieferant_name: '=HYPERLINK("http://x")', netto: 384.4, ust_satz: 20, kommentar: 'a;b' }]);
  assert.ok(csv.startsWith('﻿Erfasst am;'));
  assert.ok(csv.includes(';384,40;'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`));
  assert.ok(csv.includes('"a;b"'));
});

test('Kalendereintrag ist ganztägig, mit Erinnerung und gefalteten Zeilen', () => {
  const ics = baueIcs({ uid: 'ATU12345675-RE-1', faellig_am: '2026-12-03', lieferant: 'Muster Bürobedarf GmbH', rechnungsnummer: 'RE-1', brutto: 461.28, iban: 'AT98 9999 1000 0001 2026', jetzt: '2026-11-27T10:00:00.000Z' });
  assert.match(ics, /DTSTART;VALUE=DATE:20261203\r\n/);
  assert.match(ics, /DTEND;VALUE=DATE:20261204\r\n/);
  assert.match(ics, /TRIGGER:-P2D/);
  assert.match(ics, /DTSTAMP:20261127T100000Z/);
  for (const zeile of ics.split('\r\n')) assert.ok(Buffer.byteLength(zeile) <= 75, zeile);
});

test('Position ohne Mengenangabe wird als 1 × angezeigt', () => {
  const r = { positionen: [{ bezeichnung: 'Gleitsichtgläser', menge: null, einzelpreis_netto: 279.85, gesamt_netto: 279.85 }] };
  const h = baueFreigabeHtml(r, { ampel: 'gruen', befunde: [], werte: {} }, {});
  assert.match(h, /<li>1 × Gleitsichtgläser = 279,85/);
});
