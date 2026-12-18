/**
 * Proveedor Gemini (API REST de Google AI Studio). Pensado para PRUEBAS gratuitas.
 * ⚠️ En el nivel gratuito Google puede usar lo que se envía para mejorar sus productos:
 *    usa solo datos de prueba, o activa facturación en el proyecto antes de usarlo con datos reales.
 */
import { ResultSchema, type AiInput, type AiParsed, type ProviderResult } from "../../domain/parsing/ai-schema";

const nullableString = { type: "STRING", nullable: true };

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          type: { type: "STRING", enum: ["expense", "income", "transfer"] },
          amount: { type: "NUMBER" },
          currency: { type: "STRING", enum: ["COP", "USD", "EUR"] },
          description: { type: "STRING" },
          book: nullableString,
          category: nullableString,
          account: nullableString,
          to_account: nullableString,
          person: nullableString,
          date: nullableString,
        },
        required: ["type", "amount", "currency", "description", "book", "category", "account", "to_account", "person", "date"],
        propertyOrdering: ["type", "amount", "currency", "description", "book", "category", "account", "to_account", "person", "date"],
      },
    },
    question: nullableString,
  },
  required: ["items", "question"],
};

/** Gemini a veces omite campos opcionales: se completan con null antes de validar. */
function normalize(raw: unknown): AiParsed | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { items?: unknown[]; question?: unknown };
  const fields = ["book", "category", "account", "to_account", "person", "date"];
  const items = (Array.isArray(obj.items) ? obj.items : []).map((it) => {
    const item = { ...(it as Record<string, unknown>) };
    for (const f of fields) if (item[f] === undefined || item[f] === "") item[f] = null;
    if (typeof item.amount === "string") item.amount = Number(String(item.amount).replace(/[^\d.]/g, ""));
    return item;
  });
  const parsed = ResultSchema.safeParse({ items, question: typeof obj.question === "string" ? obj.question : null });
  return parsed.success ? parsed.data : null;
}

/** Modelos en orden de preferencia (CHAT-10): primero el pequeño y barato; el siguiente solo si el anterior está saturado. */
export const GEMINI_MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"];
const TIMEOUT_MS = 20_000;

/** 429 (cuota), 5xx (saturado) o tiempo agotado: vale la pena probar con otro modelo. */
function retryable(status: number) {
  return status === 429 || status >= 500;
}

export async function geminiExtract(cfg: { apiKey: string; model?: string }, system: string, prompt: string, input: AiInput): Promise<ProviderResult> {
  const models = [...new Set([cfg.model, ...GEMINI_MODELS].filter((m): m is string => Boolean(m)))];
  const parts: Array<Record<string, unknown>> = [];
  if (input.image) parts.push({ inlineData: { mimeType: input.image.mediaType, data: input.image.base64 } });
  if (input.pdfBase64) parts.push({ inlineData: { mimeType: "application/pdf", data: input.pdfBase64 } });
  parts.push({ text: prompt });
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts }],
    generationConfig: { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, temperature: 0.1 },
  });

  let lastError = "";
  for (const model of models) {
    let res: Response;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": cfg.apiKey },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      lastError = `${model}: ${err instanceof Error && err.name === "TimeoutError" ? "sin respuesta en 20 s" : String(err)}`;
      continue; // tiempo agotado o red caída: siguiente modelo
    }
    if (!res.ok) {
      lastError = `${model} respondió ${res.status}: ${(await res.text()).slice(0, 200)}`;
      if (retryable(res.status)) continue;
      break; // 400/403 (clave o solicitud inválida): otro modelo no lo arregla
    }
    return readResponse(res, model);
  }
  throw new Error(`Gemini no respondió. ${lastError}`);
}

async function readResponse(res: Response, model: string): Promise<ProviderResult> {
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  const usage = {
    inputTokens: json.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: (json.usageMetadata?.candidatesTokenCount ?? 0) + (json.usageMetadata?.thoughtsTokenCount ?? 0),
  };
  let raw: unknown = null;
  try {
    raw = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    raw = null;
  }
  return { parsed: normalize(raw), model, usage };
}
