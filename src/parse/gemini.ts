/**
 * Proveedor Gemini (API REST de Google AI Studio). Pensado para PRUEBAS gratuitas.
 * ⚠️ En el nivel gratuito Google puede usar lo que se envía para mejorar sus productos:
 *    usa solo datos de prueba, o activa facturación en el proyecto antes de usarlo con datos reales.
 */
import type { Env } from "../types";
import { ResultSchema, type AiInput, type AiParsed, type ProviderResult } from "./schema";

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

export async function geminiExtract(env: Env, system: string, prompt: string, input: AiInput): Promise<ProviderResult> {
  const model = env.GEMINI_MODEL || "gemini-flash-latest";
  const parts: Array<Record<string, unknown>> = [];
  if (input.image) parts.push({ inlineData: { mimeType: input.image.mediaType, data: input.image.base64 } });
  if (input.pdfBase64) parts.push({ inlineData: { mimeType: "application/pdf", data: input.pdfBase64 } });
  parts.push({ text: prompt });

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
        temperature: 0.1,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini respondió ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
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
