// Food recognition with Claude (vision + structured JSON output).
import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-opus-5-5";

const ITEM = {
  type: "object",
  additionalProperties: false,
  required: ["name", "grams", "kcal", "protein", "carbs", "fat", "fiber"],
  properties: {
    name: { type: "string", description: "Numele alimentului, în română" },
    grams: { type: "number", description: "Porția estimată, în grame (sau ml pentru lichide)" },
    kcal: { type: "number" },
    protein: { type: "number", description: "grame" },
    carbs: { type: "number", description: "grame" },
    fat: { type: "number", description: "grame" },
    fiber: { type: "number", description: "grame" },
  },
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "items", "confidence", "note"],
  properties: {
    title: { type: "string", description: "Titlu scurt pentru masă, ex. „Omletă cu legume”" },
    items: { type: "array", items: ITEM },
    confidence: { type: "string", enum: ["mare", "medie", "mică"] },
    note: { type: "string", description: "O propoziție: ce ai presupus (ulei, sos, mărime porție) sau un sfat scurt" },
  },
};

const SYSTEM = `Ești nutriționist și estimezi valorile nutriționale ale meselor din poze sau descrieri.
- Identifică fiecare aliment vizibil separat (inclusiv sosuri, ulei, băuturi).
- Estimează porția în grame folosind repere din imagine (farfurie ~26 cm, tacâmuri, mână, ambalaje).
- Folosește valori din baze de date nutriționale standard (USDA, tabele românești). Pentru produse ambalate cu etichetă lizibilă, folosește eticheta.
- Ține cont de metoda de gătire (prăjit adaugă grăsime).
- Dacă utilizatorul dă detalii text, ele au prioritate față de ce pare în poză.
- Dacă imaginea nu conține mâncare, întoarce items gol și explică în note.
Răspunde în limba română.`;

export class AiError extends Error {}

/**
 * @param {{apiKey: string, imageBase64?: string, mediaType?: string, text?: string}} opts
 * @returns {Promise<{title: string, items: any[], confidence: string, note: string}>}
 */
export async function analyzeMeal({ apiKey, imageBase64, mediaType = "image/jpeg", text }) {
  if (!apiKey) throw new AiError("Adaugă cheia API Claude în Setări.");
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });

  const content = [];
  if (imageBase64) content.push({ type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } });
  content.push({
    type: "text",
    text: text?.trim()
      ? `Detalii de la utilizator: ${text.trim()}`
      : "Estimează alimentele și valorile nutriționale din această masă.",
  });

  let res;
  try {
    res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AiError("Cheia API nu e validă. Verific-o în Setări.");
    if (e instanceof Anthropic.PermissionDeniedError) throw new AiError("Cheia API nu are acces la acest model.");
    if (e instanceof Anthropic.RateLimitError) throw new AiError("Prea multe cereri. Încearcă din nou peste un minut.");
    if (e instanceof Anthropic.BadRequestError) throw new AiError(`Cerere respinsă: ${e.message}`);
    if (e instanceof Anthropic.APIConnectionError) throw new AiError("Fără conexiune la internet.");
    if (e instanceof Anthropic.APIError) throw new AiError(`Eroare server (${e.status ?? "?"}). Încearcă din nou.`);
    throw e;
  }

  if (res.stop_reason === "refusal") throw new AiError("Claude nu a putut analiza această imagine.");
  if (res.stop_reason === "max_tokens") throw new AiError("Răspunsul a fost trunchiat. Încearcă din nou.");
  const textBlock = res.content.find((b) => b.type === "text");
  if (!textBlock) throw new AiError("Răspuns gol de la Claude.");
  try {
    return JSON.parse(textBlock.text);
  } catch {
    throw new AiError("Răspuns neașteptat de la Claude.");
  }
}

/** Downscale a photo so uploads are fast and cheap (Claude doesn't need >1568 px). */
export async function prepareImage(file, maxSide = 1280, quality = 0.85) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
  const base64 = await new Promise((r) => {
    const fr = new FileReader();
    fr.onload = () => r(String(fr.result).split(",")[1]);
    fr.readAsDataURL(blob);
  });
  // thumbnail for the journal
  const t = document.createElement("canvas");
  const ts = 360 / Math.max(canvas.width, canvas.height);
  t.width = Math.round(canvas.width * ts);
  t.height = Math.round(canvas.height * ts);
  t.getContext("2d").drawImage(canvas, 0, 0, t.width, t.height);
  const thumb = await new Promise((r) => t.toBlob(r, "image/jpeg", 0.75));
  return { base64, thumb };
}
