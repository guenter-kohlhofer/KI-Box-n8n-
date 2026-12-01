// Spielt das ganze Testset durch die laufende KI-Box und misst die Trefferquote.
//
// Jede Rechnung aus beispielrechnungen/ geht wie im echten Betrieb durch das
// n8n-Formular (Browser), wird freigegeben und landet in ausgang/vorerfassung.csv.
// Danach vergleicht das Skript Ampel, Befunde und gelesene Felder mit
// beispielrechnungen/sollwerte.json und schreibt das Ergebnis nach docs/.
//
// Aufruf:  node scripts/auswertung.js <name-des-laufs>      z. B. 3b
// Braucht: laufende KI-Box mit leerem Gedächtnis (frisch importierter Workflow),
//          npm install playwright

const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const BASIS = process.env.KI_BOX_URL || 'http://localhost:5678';
const WURZEL = path.resolve(__dirname, '..');
const lauf = process.argv[2] || 'lauf';
const nur = process.argv[3] ? process.argv[3].split(',') : null;
const SOLL = JSON.parse(fs.readFileSync(path.join(WURZEL, 'beispielrechnungen', 'sollwerte.json'), 'utf8'))
  .filter((s) => !nur || nur.some((n) => s.datei.startsWith(n)));
const CSV = path.join(WURZEL, 'ausgang', 'vorerfassung.csv');
const BILDER = path.join(WURZEL, 'docs', 'auswertung', lauf);

// CSV der Vorerfassung lesen (Semikolon, Anführungszeichen, BOM)
function leseCsv(datei) {
  if (!fs.existsSync(datei)) return [];
  const text = fs.readFileSync(datei, 'utf8').replace(/^﻿/, '');
  const zeilen = [];
  let feld = '';
  let zeile = [];
  let inAnf = false;
  for (let i = 0; i < text.length; i++) {
    const z = text[i];
    if (inAnf) {
      if (z === '"' && text[i + 1] === '"') { feld += '"'; i++; } else if (z === '"') inAnf = false; else feld += z;
    } else if (z === '"') inAnf = true;
    else if (z === ';') { zeile.push(feld); feld = ''; } else if (z === '\n') { zeile.push(feld.replace(/\r$/, '')); zeilen.push(zeile); zeile = []; feld = ''; } else feld += z;
  }
  if (feld || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  const [kopf, ...rest] = zeilen;
  return rest.map((z) => Object.fromEntries(kopf.map((k, i) => [k, (z[i] || '').replace(/^'/, '')])));
}

const norm = (s) => String(s ?? '').replace(/\s/g, '').toUpperCase();
const zahl = (s) => {
  if (s === null || s === undefined || s === '') return null;
  const n = Number(String(s).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

async function durchlauf(page, datei) {
  await page.goto(`${BASIS}/form/rechnung`);
  await page.locator('input[type=file]').setInputFiles(path.join(WURZEL, 'beispielrechnungen', datei));
  const start = Date.now();
  await page.locator('button[type=submit], #submit-btn').first().click();
  await page.getByText('Entscheidung', { exact: false }).first().waitFor({ timeout: 10 * 60 * 1000 });
  const sekunden = Math.round((Date.now() - start) / 1000);
  await page.waitForTimeout(300);
  fs.mkdirSync(BILDER, { recursive: true });
  await page.screenshot({ path: path.join(BILDER, datei.replace('.pdf', '.png')), fullPage: true });
  await page.getByLabel('Freigeben', { exact: true }).check();
  await page.locator('textarea').fill(`Testlauf ${lauf}`);
  await page.locator('button[type=submit], #submit-btn').first().click();
  await page.getByText('ist in der Vorerfassung').first().waitFor({ timeout: 60000 });
  return sekunden;
}

(async () => {
  const vorher = leseCsv(CSV).length;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 }, locale: 'de-AT' });
  const zeiten = {};
  for (const s of SOLL) {
    try {
      zeiten[s.datei] = await durchlauf(page, s.datei);
      console.log(`${s.datei}: ${zeiten[s.datei]} s`);
    } catch (e) {
      zeiten[s.datei] = null;
      console.log(`${s.datei}: ABGEBROCHEN (${e.message.split('\n')[0]})`);
    }
  }
  await browser.close();

  const neu = leseCsv(CSV).slice(vorher);
  const ergebnisse = SOLL.map((s) => {
    const ist = neu.find((z) => z.Datei === s.datei);
    if (!ist) return { ...s, ok: false, abgebrochen: true, felder_ok: 0, felder_gesamt: 0 };
    const codes = ist.Befunde ? ist.Befunde.split(',').map((c) => c.trim()).filter(Boolean) : [];
    // "A|B": einer der beiden Befunde genügt (gleiche Aussage, anderer Weg)
    const fehlend = s.befunde.filter((c) => !c.split('|').some((x) => codes.includes(x)));
    const einstufung = ist.Ampel === s.ampel && fehlend.length === 0;
    const f = s.felder;
    const pruefung = {
      rechnungsnummer: norm(ist.Rechnungsnummer) === norm(f.rechnungsnummer),
      lieferant_uid: norm(ist.UID) === norm(f.lieferant_uid),
      brutto: zahl(ist.Brutto) !== null && Math.abs(zahl(ist.Brutto) - f.brutto) < 0.015,
      iban: norm(ist.IBAN) === norm(f.iban),
    };
    const zaehlt = !s.befunde.includes('KEIN_TEXT'); // beim Scan gibt es nichts zu lesen
    return {
      datei: s.datei, thema: s.thema, soll: s.ampel, ist: ist.Ampel, soll_befunde: s.befunde, ist_befunde: codes,
      fehlend, ok: einstufung, sekunden: zeiten[s.datei],
      felder: pruefung, felder_ok: zaehlt ? Object.values(pruefung).filter(Boolean).length : 0,
      felder_gesamt: zaehlt ? 4 : 0,
    };
  });

  const richtig = ergebnisse.filter((e) => e.ok).length;
  const felderOk = ergebnisse.reduce((a, e) => a + e.felder_ok, 0);
  const felderGesamt = ergebnisse.reduce((a, e) => a + e.felder_gesamt, 0);
  const sek = ergebnisse.map((e) => e.sekunden).filter((x) => x);
  const zusammenfassung = {
    lauf, datum: new Date().toISOString().slice(0, 10), rechnungen: ergebnisse.length, richtig_eingestuft: richtig,
    felder_richtig: felderOk, felder_gesamt: felderGesamt,
    sekunden_median: sek.sort((a, b) => a - b)[Math.floor(sek.length / 2)] ?? null,
    falsch_gruen: ergebnisse.filter((e) => e.ist === 'gruen' && e.soll !== 'gruen').map((e) => e.datei),
  };
  fs.mkdirSync(path.join(WURZEL, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(WURZEL, 'docs', `auswertung-${lauf}.json`),
    JSON.stringify({ zusammenfassung, ergebnisse }, null, 2) + '\n');
  console.log(JSON.stringify(zusammenfassung, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
