// n8n-Knoten "Prüfen"
// Darüber steht der Inhalt von src/pruefung.js und src/ausgabe.js.
const einstellungen = $('Einstellungen').item.json;

let rechnung = null;
let kiFehler = null;
try {
  rechnung = JSON.parse($json.message.content);
} catch (e) {
  kiFehler = $json.error
    ? 'Das Sprachmodell hat keine Antwort geliefert (auch nicht beim zweiten Versuch). Rechnung bitte händisch erfassen.'
    : 'Die Antwort der KI war kein gültiges JSON. Rechnung bitte händisch erfassen.';
}

// Gedächtnis des Workflows: welche Rechnungen wurden schon freigegeben?
const speicher = $getWorkflowStaticData('global');
const bekannte = (speicher.rechnungen || []).filter((r) => r.entscheidung === 'Freigeben');

const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' });
const ergebnis = pruefeRechnung(rechnung, {
  bekannte,
  heute,
  freigabegrenze: Number(einstellungen.freigabegrenze),
  textLaenge: String(einstellungen.text || '').trim().length,
  eigeneUid: einstellungen.eigene_uid,
});
if (kiFehler) {
  ergebnis.befunde.unshift({ stufe: 'fehler', code: 'KI_ANTWORT', text: kiFehler });
  ergebnis.ampel = 'rot';
}

const dauer = $json.total_duration ? Math.round($json.total_duration / 1e9) : null;

return {
  json: {
    dateiname: einstellungen.dateiname,
    modell: einstellungen.modell,
    ki_dauer_s: dauer,
    rechnung: rechnung || {},
    ergebnis,
    freigabe_html: baueFreigabeHtml(rechnung, ergebnis, {
      dateiname: einstellungen.dateiname,
      dauer,
      modell: einstellungen.modell,
    }),
  },
};
