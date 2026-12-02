// Baut workflows/ki-box-rechnungen.json aus den Quelldateien in src/.
//
// Warum ein Build-Schritt? Die Prüfregeln sollen nur an EINER Stelle stehen
// (src/pruefung.js) und dort getestet werden. Dieses Skript kopiert genau
// diesen Code in die n8n-Knoten. So kann der Workflow nicht unbemerkt von
// den Tests abweichen (tests/workflow.test.js prüft das).
//
// Aufruf: npm run build

const fs = require('node:fs');
const path = require('node:path');

const WURZEL = path.resolve(__dirname, '..');
const lies = (datei) => fs.readFileSync(path.join(WURZEL, datei), 'utf8');
const ohneExport = (code) => code.split('// --- export (wird für n8n entfernt) ---')[0].trimEnd();

const BIBLIOTHEK = [ohneExport(lies('src/pruefung.js')), ohneExport(lies('src/ausgabe.js'))].join('\n\n');

const anfrageCode = lies('src/n8n/anfrage.js')
  .replace('__PROMPT__', JSON.stringify(lies('src/prompt.txt').trim()))
  .replace('__SCHEMA__', JSON.stringify(JSON.parse(lies('src/schema.json'))));
const pruefenCode = `${BIBLIOTHEK}\n\n${lies('src/n8n/pruefen.js')}`;
const protokollCode = `${ohneExport(lies('src/ausgabe.js'))}\n\n${lies('src/n8n/protokollieren.js')}`;

const FORM_CSS = `
:root { --font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; --color-primary: #1a3045; --color-submit-btn-bg: #1a3045; --container-width: 560px; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 16px; font-size: 14px; }
th { text-align: left; width: 38%; color: #4a5a68; font-weight: 500; padding: 6px 8px 6px 0; vertical-align: top; }
td { padding: 6px 0; border-bottom: 1px solid #e3e8ed; }
ul { padding-left: 18px; margin: 4px 0 12px; font-size: 14px; }
li { margin: 3px 0; }
h3 { margin: 4px 0 8px; }
`.trim();

const EINSTELLUNGEN = {
  ollama_url: 'http://ollama:11434',
  modell: 'ministral-3:3b',
  freigabegrenze: 5000,
  eigene_uid: 'ATU98765434', // UID des eigenen Betriebs (hier die erfundene Kanzlei aus den Beispielrechnungen)
};

let zaehler = 0;
const id = () => `00000000-0000-4000-8000-${String(++zaehler).padStart(12, '0')}`;

const notiz = (inhalt, x, y, breite, hoehe, farbe) => ({
  parameters: { content: inhalt, height: hoehe, width: breite, color: farbe },
  id: id(),
  name: `Notiz ${zaehler}`,
  type: 'n8n-nodes-base.stickyNote',
  typeVersion: 1,
  position: [x, y],
});

const Y = 300;
const knoten = [
  notiz('## ① Eingang\nRechnung als PDF über ein Formular im Firmennetz hochladen. Text aus dem PDF holen.', -40, 120, 460, 360, 7),
  notiz('## ② KI liest – lokal\nOllama läuft im selben Docker-Netz. Die Rechnung verlässt den Rechner nicht. Das JSON-Schema zwingt das Modell in feste Felder.', 440, 120, 680, 360, 4),
  notiz('## ③ Code prüft\nFeste Regeln nach § 11 UStG: Summen, Steuersatz, UID, IBAN, Dubletten, Fristen. Keine KI.', 1140, 120, 240, 360, 6),
  notiz('## ④ Mensch entscheidet\nFreigabe-Seite mit Ampel. Ohne Klick wird nichts übernommen.', 1400, 120, 240, 360, 3),
  notiz('## ⑤ Ablage\nJede Entscheidung wird protokolliert. Freigegebene Rechnungen landen in der Vorerfassung (CSV), die Zahlungsfrist als Kalendereintrag (.ics).', 1660, 120, 1060, 360, 5),
  {
    parameters: {
      formTitle: 'KI-Box: Rechnung einreichen',
      formDescription: 'PDF hochladen. Die KI liest die Rechnung lokal aus, fester Code prüft sie, und Sie entscheiden auf der nächsten Seite. Bitte nur Testrechnungen verwenden.',
      formFields: {
        values: [
          { fieldLabel: 'Rechnung', fieldType: 'file', multipleFiles: false, acceptFileTypes: '.pdf', requiredField: true },
        ],
      },
      options: { path: 'rechnung', buttonLabel: 'Rechnung prüfen lassen', appendAttribution: false, customCss: FORM_CSS },
    },
    id: id(),
    name: 'Rechnung hochladen',
    type: 'n8n-nodes-base.formTrigger',
    typeVersion: 2.3,
    position: [0, Y],
    webhookId: '6b1f7a4e-6a0c-4d8e-9a77-0c1e2b3d4f50',
  },
  {
    parameters: { operation: 'pdf', binaryPropertyName: 'Rechnung', options: {} },
    id: id(),
    name: 'PDF lesen',
    type: 'n8n-nodes-base.extractFromFile',
    typeVersion: 1,
    position: [220, Y],
  },
  {
    parameters: {
      assignments: {
        assignments: [
          { id: id(), name: 'text', value: '={{ $json.text }}', type: 'string' },
          { id: id(), name: 'dateiname', value: "={{ $('Rechnung hochladen').item.binary.Rechnung.fileName }}", type: 'string' },
          { id: id(), name: 'ollama_url', value: EINSTELLUNGEN.ollama_url, type: 'string' },
          { id: id(), name: 'modell', value: EINSTELLUNGEN.modell, type: 'string' },
          { id: id(), name: 'freigabegrenze', value: EINSTELLUNGEN.freigabegrenze, type: 'number' },
          { id: id(), name: 'eigene_uid', value: EINSTELLUNGEN.eigene_uid, type: 'string' },
        ],
      },
      options: {},
    },
    id: id(),
    name: 'Einstellungen',
    type: 'n8n-nodes-base.set',
    typeVersion: 3.4,
    position: [500, Y],
    notes: 'Hier Modell, Adresse von Ollama und die Betragsgrenze für das Vier-Augen-Prinzip ändern.',
    notesInFlow: true,
  },
  {
    parameters: { mode: 'runOnceForEachItem', jsCode: anfrageCode },
    id: id(),
    name: 'KI-Anfrage bauen',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [720, Y],
  },
  {
    parameters: {
      method: 'POST',
      url: '={{ $json.ollama_url }}/api/chat',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json.anfrage) }}',
      options: { timeout: 600000 },
    },
    id: id(),
    name: 'KI liest Rechnung',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: [940, Y],
    // Stürzt das Modell ab, noch einmal versuchen. Klappt es wieder nicht,
    // geht es trotzdem weiter: "Prüfen" zeigt dann Rot und "händisch erfassen".
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 5000,
    onError: 'continueRegularOutput',
  },
  {
    parameters: { mode: 'runOnceForEachItem', jsCode: pruefenCode },
    id: id(),
    name: 'Prüfen',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [1200, Y],
  },
  {
    parameters: {
      formFields: {
        values: [
          { fieldType: 'html', html: '{{ $json.freigabe_html }}' },
          {
            fieldLabel: 'Entscheidung',
            fieldType: 'radio',
            fieldOptions: { values: [{ option: 'Freigeben' }, { option: 'Ablehnen' }] },
            requiredField: true,
          },
          { fieldLabel: 'Kommentar', fieldType: 'textarea', placeholder: 'optional, z. B. Grund für die Ablehnung' },
        ],
      },
      options: { formTitle: 'Freigabe', buttonLabel: 'Entscheidung speichern', customCss: FORM_CSS },
    },
    id: id(),
    name: 'Freigabe',
    type: 'n8n-nodes-base.form',
    typeVersion: 2.3,
    position: [1460, Y],
    webhookId: '6b1f7a4e-6a0c-4d8e-9a77-0c1e2b3d4f51',
  },
  {
    parameters: { mode: 'runOnceForEachItem', jsCode: protokollCode },
    id: id(),
    name: 'Protokollieren',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [1720, Y],
  },
  {
    parameters: { operation: 'write', fileName: '/daten/ausgang/vorerfassung.csv', dataPropertyName: 'csv', options: {} },
    id: id(),
    name: 'Vorerfassung speichern',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1,
    position: [1940, Y],
  },
  {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [
          {
            id: id(),
            leftValue: "={{ !!$('Protokollieren').first().json.ics_datei }}",
            rightValue: '',
            operator: { type: 'boolean', operation: 'true', singleValue: true },
          },
        ],
        combinator: 'and',
      },
      options: {},
    },
    id: id(),
    name: 'Frist eintragen?',
    type: 'n8n-nodes-base.if',
    typeVersion: 2.2,
    position: [2160, Y],
  },
  {
    parameters: {
      operation: 'write',
      fileName: "=/daten/ausgang/fristen/{{ $('Protokollieren').first().json.ics_datei }}",
      dataPropertyName: 'ics',
      options: {},
    },
    id: id(),
    name: 'Frist speichern',
    type: 'n8n-nodes-base.readWriteFile',
    typeVersion: 1,
    position: [2380, Y - 100],
  },
  {
    parameters: {
      operation: 'completion',
      completionTitle: "={{ $('Protokollieren').first().json.entscheidung === 'Freigeben' ? 'Freigegeben' : 'Abgelehnt' }}",
      completionMessage: "={{ $('Protokollieren').first().json.meldung }}",
      options: { customCss: FORM_CSS },
    },
    id: id(),
    name: 'Fertig',
    type: 'n8n-nodes-base.form',
    typeVersion: 2.3,
    position: [2600, Y],
    webhookId: '6b1f7a4e-6a0c-4d8e-9a77-0c1e2b3d4f52',
  },
];

const weiter = (...ziele) => ({ main: [ziele.map((z) => ({ node: z, type: 'main', index: 0 }))] });
const connections = {
  'Rechnung hochladen': weiter('PDF lesen'),
  'PDF lesen': weiter('Einstellungen'),
  Einstellungen: weiter('KI-Anfrage bauen'),
  'KI-Anfrage bauen': weiter('KI liest Rechnung'),
  'KI liest Rechnung': weiter('Prüfen'),
  'Prüfen': weiter('Freigabe'),
  Freigabe: weiter('Protokollieren'),
  Protokollieren: weiter('Vorerfassung speichern'),
  'Vorerfassung speichern': weiter('Frist eintragen?'),
  'Frist eintragen?': {
    main: [
      [{ node: 'Frist speichern', type: 'main', index: 0 }],
      [{ node: 'Fertig', type: 'main', index: 0 }],
    ],
  },
  'Frist speichern': weiter('Fertig'),
};

const workflow = {
  id: 'KiBoxRechnung001',
  name: 'KI-Box: Eingangsrechnungen prüfen',
  nodes: knoten,
  connections,
  settings: {
    executionOrder: 'v1',
    timezone: 'Europe/Vienna',
    saveManualExecutions: true,
    saveDataSuccessExecution: 'all',
    saveDataErrorExecution: 'all',
  },
  pinData: {},
  meta: { templateCredsSetupCompleted: true },
  tags: [],
};

function baue() {
  return JSON.stringify(workflow, null, 2) + '\n';
}

module.exports = { baue };

if (require.main === module) {
  const ziel = path.join(WURZEL, 'workflows', 'ki-box-rechnungen.json');
  fs.writeFileSync(ziel, baue());
  console.log('geschrieben:', path.relative(WURZEL, ziel));
}
