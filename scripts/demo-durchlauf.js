// Spielt eine Rechnung im Browser durch das n8n-Formular und macht Screenshots.
// Dient auch als End-to-End-Test gegen die laufende KI-Box.
//
// Aufruf:  node scripts/demo-durchlauf.js beispielrechnungen/01_buerobedarf_korrekt.pdf Freigeben
// Braucht: laufende KI-Box (docker compose up -d) und npm install playwright

const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const BASIS = process.env.KI_BOX_URL || 'http://localhost:5678';
const [datei, entscheidung = 'Freigeben', kuerzel, kommentar] = process.argv.slice(2);
if (!datei) {
  console.error('Aufruf: node scripts/demo-durchlauf.js <rechnung.pdf> [Freigeben|Ablehnen] [kuerzel] [kommentar]');
  process.exit(1);
}
const name = kuerzel || path.basename(datei, '.pdf');
const ZIEL = path.resolve(__dirname, '..', 'docs', 'screenshots');
fs.mkdirSync(ZIEL, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 }, deviceScaleFactor: 2, locale: 'de-AT' });

  await page.goto(`${BASIS}/form/rechnung`);
  await page.locator('input[type=file]').setInputFiles(datei);
  if (process.env.SCREENSHOT_FORMULAR) await page.screenshot({ path: path.join(ZIEL, '01_formular.png') });

  const start = Date.now();
  await page.locator('button[type=submit], #submit-btn').first().click();

  // Warten, bis die KI fertig ist und die Freigabe-Seite erscheint
  await page.getByText('Entscheidung', { exact: false }).first().waitFor({ timeout: 10 * 60 * 1000 });
  const sekunden = Math.round((Date.now() - start) / 1000);
  await page.waitForTimeout(500);
  const ampel = (await page.locator('h3').first().textContent()) || '';
  await page.screenshot({ path: path.join(ZIEL, `freigabe_${name}.png`), fullPage: true });

  await page.getByLabel(entscheidung, { exact: true }).check();
  if (kommentar) await page.locator('textarea').fill(kommentar);
  await page.locator('button[type=submit], #submit-btn').first().click();
  // Abschlussseite: Text aus dem Knoten "Protokollieren"
  await page.getByText(entscheidung === 'Freigeben' ? 'ist in der Vorerfassung' : 'wurde abgelehnt').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ZIEL, `fertig_${name}.png`) });

  console.log(JSON.stringify({ datei: path.basename(datei), ampel: ampel.trim(), sekunden_bis_freigabeseite: sekunden, entscheidung }));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
