// Prüft den n8n-Workflow, ohne n8n zu starten
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { baue } = require('../scripts/baue-workflow.js');

const datei = path.join(__dirname, '..', 'workflows', 'ki-box-rechnungen.json');
const wf = JSON.parse(fs.readFileSync(datei, 'utf8'));

test('Workflow-Datei ist aktuell (npm run build ausgeführt)', () => {
  assert.equal(fs.readFileSync(datei, 'utf8'), baue(), 'workflows/ki-box-rechnungen.json ist veraltet: npm run build');
});

test('alle Verbindungen zeigen auf vorhandene Knoten', () => {
  const namen = new Set(wf.nodes.map((n) => n.name));
  for (const [von, ausgaenge] of Object.entries(wf.connections)) {
    assert.ok(namen.has(von), von);
    for (const ziele of ausgaenge.main) for (const z of ziele) assert.ok(namen.has(z.node), z.node);
  }
});

test('jeder Arbeitsknoten ist angeschlossen', () => {
  const ziele = new Set(Object.values(wf.connections).flatMap((a) => a.main.flat().map((z) => z.node)));
  for (const n of wf.nodes) {
    if (n.type === 'n8n-nodes-base.stickyNote' || n.type === 'n8n-nodes-base.formTrigger') continue;
    assert.ok(ziele.has(n.name), `${n.name} hat keinen Eingang`);
  }
});

test('Code-Knoten sind gültiges JavaScript', () => {
  for (const n of wf.nodes.filter((k) => k.type === 'n8n-nodes-base.code')) {
    assert.doesNotThrow(() => new Function('$json', '$', '$getWorkflowStaticData', n.parameters.jsCode), n.name);
  }
});

test('Prüfen-Knoten rechnet wie die getestete Datei', async () => {
  const code = wf.nodes.find((n) => n.name === 'Prüfen').parameters.jsCode;
  const rechnung = { lieferant_name: 'X', brutto_summe: 268, netto_summe: 235.6, ust_betrag: 23.56, ust_satz: 10 };
  const fn = new Function('$json', '$', '$getWorkflowStaticData', code);
  const speicher = {};
  const aus = fn(
    { message: { content: JSON.stringify(rechnung) }, total_duration: 41e9 },
    () => ({ item: { json: { freigabegrenze: 5000, dateiname: 'test.pdf', modell: 'm' } } }),
    () => speicher,
  );
  assert.equal(aus.json.ergebnis.ampel, 'rot');
  assert.ok(aus.json.ergebnis.befunde.some((b) => b.code === 'SUMME'));
  assert.equal(aus.json.ki_dauer_s, 41);
});

test('keine Cloud-KI: die KI-Anfrage geht an Ollama im eigenen Netz', () => {
  const http = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.httpRequest');
  assert.equal(http.length, 1);
  const einstellungen = wf.nodes.find((n) => n.name === 'Einstellungen');
  const url = einstellungen.parameters.assignments.assignments.find((a) => a.name === 'ollama_url').value;
  assert.equal(url, 'http://ollama:11434');
});

test('Abschlussseite nutzt keine .item-Verweise (n8n kann sie beim Anzeigen nicht auflösen)', () => {
  const fertig = wf.nodes.find((n) => n.name === 'Fertig');
  const text = JSON.stringify(fertig.parameters);
  assert.ok(!text.includes('.item.'), 'Im Knoten "Fertig" .first() statt .item verwenden');
});
