// n8n-Knoten "KI-Anfrage bauen"
// Baut die Anfrage an das lokale Sprachmodell (Ollama).
// "format" zwingt das Modell, genau dieses JSON-Schema zu liefern.
const PROMPT = __PROMPT__;
const SCHEMA = __SCHEMA__;

const text = String($json.text || '').slice(0, 12000); // sehr lange PDFs kürzen

return {
  json: {
    ...$json,
    anfrage: {
      model: $json.modell,
      stream: false,
      format: SCHEMA,
      options: { temperature: 0 },
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: 'Rechnungstext:\n\n' + text },
      ],
    },
  },
};
