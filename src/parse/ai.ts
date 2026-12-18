/**
 * Lector con IA para texto libre, fotos de recibos y PDFs.
 * Solo se usa cuando el lector rápido no entiende el mensaje, así el costo queda en centavos.
 *
 * Proveedor intercambiable (variable AI_PROVIDER):
 *   - "anthropic": Claude Haiku 5.5 (recomendado para uso real)
 *   - "gemini":    Gemini (sirve para probar gratis; ver advertencia de privacidad en el README)
 *   - vacío:       automático, usa el que tenga clave (primero Claude)
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { isSpendable, type Book, type Draft, type Env, type PersonContext, type TxSource } from "../types";
import { findByName } from "../util/text";
import { toMinor } from "../util/money";
import { geminiExtract } from "./gemini";
import { ResultSchema, type AiInput, type AiItem, type ProviderResult } from "./schema";

export type { AiInput } from "./schema";

export const SYSTEM = `Eres el asistente que registra gastos e ingresos de una familia colombiana en un chat de Telegram.
Convierte el mensaje (o la foto de un recibo, factura o comprobante de transferencia) en movimientos.

Reglas:
- Los montos están en pesos colombianos (COP) salvo que se diga otra moneda. En Colombia "50 mil", "50k" y "50 lucas" son 50000; "un palo" o "1 millón" es 1000000. Si escriben un número pequeño como "50" para algo que claramente cuesta miles (almuerzo, mercado, droguería), interprétalo en miles (50000).
- amount es el valor en la moneda, como número sin separadores (45000, 12.5).
- Recibos y facturas: usa el TOTAL pagado (no subtotales, impuestos sueltos ni el cambio). Un recibo es un solo movimiento, salvo que el texto pida separarlo. Usa la fecha del recibo si se ve.
- Comprobantes de Nequi, Bancolombia, Nu, Daviplata: el monto enviado es un gasto (o transferencia si va a otra cuenta propia); el recibido es un ingreso.
- book, category, account, to_account y person deben ser EXACTAMENTE uno de los nombres de la lista, o null.
- account: la cuenta de donde SALE la plata (gasto o movimiento) o a donde ENTRA (ingreso). Solo si el mensaje o el recibo lo indica ("con Nequi", "tarjeta Bancolombia", "en efectivo", "TARJETA DEBITO" en el recibo). Si no se sabe, null: no adivines, el bot le preguntará a la persona.
- category: la que mejor encaje según el tipo (gasto o ingreso) dentro del libro elegido.
- person: solo cuando el gasto es de otra persona del hogar ("mamá pagó...", "lo de papá"); si es de quien escribe, null.
- book: null salvo que mencionen "casa", "hogar" o "personal", que el gasto sea claramente de otra persona del hogar, o que la cuenta mencionada solo exista en un libro.
- transfer: mover plata entre dos cuentas propias ("pasé 100 mil de Nu a Nequi", "saqué 50 mil del cajero"). También los abonos a una deuda o tarjeta (to_account = la deuda) y los préstamos (to_account = la cuenta "me deben" de esa persona).
- date: YYYY-MM-DD. "ayer", "el lunes", etc. se calculan desde la fecha de hoy. null si es hoy.
- description: corta (máximo 6 palabras), en español natural: "Almuerzo", "Mercado D1", "Recibo de luz".
- Si el mensaje no es un gasto ni un ingreso, o falta el monto, devuelve items vacío y en question escribe una pregunta corta y amable para la persona.`;

export interface AiResult {
  drafts: Draft[];
  question: string | null;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export class AiUnavailableError extends Error {}

export function aiProvider(env: Env): "anthropic" | "gemini" | null {
  const wanted = (env.AI_PROVIDER ?? "").trim().toLowerCase();
  if (wanted === "anthropic") return env.ANTHROPIC_API_KEY ? "anthropic" : null;
  if (wanted === "gemini") return env.GEMINI_API_KEY ? "gemini" : null;
  if (env.ANTHROPIC_API_KEY) return "anthropic";
  if (env.GEMINI_API_KEY) return "gemini";
  return null;
}

export function aiAvailable(env: Env): boolean {
  return aiProvider(env) !== null;
}

export function describeContext(ctx: PersonContext, today: string, preferredBook: Book | undefined): string {
  const weekday = new Date(`${today}T00:00:00Z`).toLocaleDateString("es-CO", { weekday: "long", timeZone: "UTC" });
  const lines = [
    `Hoy es ${today} (${weekday}). Quien escribe: ${ctx.person.name}.`,
    `Libro por defecto: ${preferredBook?.name ?? "-"}.`,
    "Libros disponibles:",
  ];
  for (const b of ctx.books) {
    const members = (ctx.householdMembers[b.id] ?? [])
      .map((id) => ctx.people.find((p) => p.id === id)?.name)
      .filter(Boolean);
    lines.push(`- ${b.name} (${b.kind === "household" ? `hogar compartido; miembros: ${members.join(", ")}` : "personal, solo de quien escribe"})`);
    const cats = ctx.categories.filter((c) => c.book_id === b.id);
    lines.push(`  Categorías de gasto: ${cats.filter((c) => c.kind === "expense").map((c) => c.name).join(", ") || "-"}`);
    lines.push(`  Categorías de ingreso: ${cats.filter((c) => c.kind === "income").map((c) => c.name).join(", ") || "-"}`);
    const accs = ctx.accounts.filter((a) => a.book_id === b.id);
    const kindName: Record<string, string> = { debt: "deuda", credit: "tarjeta de crédito", receivable: "me deben" };
    lines.push(
      `  Cuentas: ${accs.map((a) => `${a.name} (${a.currency}${kindName[a.kind] ? `, ${kindName[a.kind]}` : ""}${a.aliases ? `; también: ${a.aliases}` : ""})`).join(", ") || "-"}`,
    );
  }
  return lines.join("\n");
}

/** Convierte lo que devolvió la IA en borradores con ids reales. */
export function itemsToDrafts(items: AiItem[], ctx: PersonContext, today: string, defaultBookId: number | null, source: TxSource): Draft[] {
  const drafts: Draft[] = [];
  const personal = ctx.books.find((b) => b.kind === "personal" && b.owner_person_id === ctx.person.id);
  for (const it of items) {
    if (!(it.amount > 0)) continue;
    let book = findByName(ctx.books, it.book);
    // La cuenta mencionada puede decidir el libro
    if (!book && it.account) {
      const owners = new Set(ctx.accounts.filter((a) => findByName([a], it.account)).map((a) => a.book_id));
      const defaultHasIt = defaultBookId !== null && owners.has(defaultBookId);
      if (!defaultHasIt && owners.size === 1) book = ctx.books.find((b) => owners.has(b.id));
    }
    book = book ?? ctx.books.find((b) => b.id === defaultBookId) ?? personal ?? ctx.books[0];
    if (!book) continue;

    const other = it.person ? findByName(ctx.people, it.person) : undefined;
    let personId = ctx.person.id;
    if (other && other.id !== ctx.person.id) {
      const shared = ctx.books.filter((b) => b.kind === "household" && (ctx.householdMembers[b.id] ?? []).includes(other.id));
      if (shared.length) {
        if (book.kind !== "household" || !shared.includes(book)) book = shared[0];
        personId = other.id;
      }
    }
    const theBook = book;
    const cats = ctx.categories.filter((c) => c.book_id === theBook.id);
    const accs = ctx.accounts.filter((a) => a.book_id === theBook.id);
    const money = accs.filter(isSpendable);
    const kind = it.type === "income" ? "income" : "expense";
    const category = it.type === "transfer" ? undefined : findByName(cats.filter((c) => c.kind === kind), it.category);
    const inCurrency = money.filter((a) => a.currency === it.currency);
    // Sin cuenta clara no se adivina: si hay varias, el bot pregunta. Gastos e ingresos solo con cuentas con plata.
    const account = findByName(it.type === "transfer" ? accs : money, it.account) ?? (inCurrency.length === 1 ? inCurrency[0] : undefined);
    const toAccount = it.type === "transfer" ? findByName(accs, it.to_account) : undefined;
    const date = it.date && /^\d{4}-\d{2}-\d{2}$/.test(it.date) && it.date <= today ? it.date : today;

    drafts.push({
      type: it.type,
      amount: toMinor(it.amount),
      currency: account?.currency ?? it.currency,
      description: it.description.slice(0, 120),
      bookId: theBook.id,
      categoryId: category?.id ?? null,
      accountId: account?.id ?? null,
      toAccountId: toAccount?.id ?? null,
      personId: theBook.kind === "household" ? personId : ctx.person.id,
      date,
      source,
    });
  }
  return drafts;
}

async function anthropicExtract(env: Env, prompt: string, input: AiInput): Promise<ProviderResult> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 25_000 });
  const model = env.AI_MODEL || "claude-haiku-5-5";
  const content: Anthropic.ContentBlockParam[] = [];
  if (input.image) {
    content.push({ type: "image", source: { type: "base64", media_type: input.image.mediaType, data: input.image.base64 } });
  }
  if (input.pdfBase64) {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdfBase64 } });
  }
  content.push({ type: "text", text: prompt });

  const response = await client.messages.parse({
    model,
    max_tokens: 4000,
    system: SYSTEM,
    output_config: { effort: "low", format: zodOutputFormat(ResultSchema) },
    messages: [{ role: "user", content }],
  });
  const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
  if (response.stop_reason === "refusal") return { parsed: null, model, usage };
  return { parsed: response.parsed_output ?? null, model, usage };
}

export async function extractWithAi(
  env: Env,
  ctx: PersonContext,
  today: string,
  input: AiInput,
  defaultBookId: number | null,
): Promise<AiResult> {
  const provider = aiProvider(env);
  if (!provider) throw new AiUnavailableError("No hay clave de IA configurada");
  const preferredBook = ctx.books.find((b) => b.id === defaultBookId);
  const userText = input.text?.trim()
    ? `Mensaje: ${input.text.trim()}`
    : input.image || input.pdfBase64
      ? "Mensaje: (solo la imagen o documento, sin texto)"
      : "Mensaje: (vacío)";
  const prompt = `${describeContext(ctx, today, preferredBook)}\n\n${userText}`;

  const r = provider === "anthropic" ? await anthropicExtract(env, prompt, input) : await geminiExtract(env, SYSTEM, prompt, input);
  if (!r.parsed) return { drafts: [], question: null, model: r.model, usage: r.usage };
  const source: TxSource = input.image || input.pdfBase64 ? "photo" : "ai";
  return {
    drafts: itemsToDrafts(r.parsed.items, ctx, today, defaultBookId, source),
    question: r.parsed.question,
    model: r.model,
    usage: r.usage,
  };
}
