/**
 * Registrar movimientos desde texto, foto o formulario (spec 001).
 * Orden: deudas/préstamos -> lector rápido -> IA (solo si aporta, ADR-0003).
 */
import { applyEntryOpts, type EntryOpts } from "../domain/drafts";
import { parseDebtIntent } from "../domain/parsing/debts";
import { quickParse } from "../domain/parsing/quick";
import { AI_SYSTEM_PROMPT, describeContext } from "../domain/parsing/ai-prompt";
import { itemsToDrafts } from "../domain/parsing/ai-items";
import type { AiInput } from "../domain/parsing/ai-schema";
import { formatMoney } from "../domain/money";
import { negativeAfter, type Account, type Draft, type PersonContext } from "../domain/types";
import { defaultBook, type AppDeps } from "./context";
import type { Repos } from "./ports";

export type Interpretation =
  /** Se entendió todo: guardar sin preguntar */
  | { kind: "save"; draft: Draft }
  /** Falta algo (cuenta, categoría, monto dudoso) o es una deuda/préstamo nuevo: confirmar con botones */
  | { kind: "confirm"; draft: Draft; aiCouldHelp: boolean }
  /** No hay monto o es ambiguo: probar con IA si hay texto */
  | { kind: "unclear"; aiCouldHelp: boolean }
  /** Error explicable (p. ej. "¿A quién le prestaste?") */
  | { kind: "error"; message: string };

/** Interpreta un mensaje de texto SIN IA. */
export function interpret(ctx: PersonContext, text: string, today: string, opts: EntryOpts = {}): Interpretation {
  if (!opts.forcedPersonId) {
    const debt = parseDebtIntent(text, ctx, today, { forcedBookId: opts.forcedBookId });
    if (debt) {
      if ("error" in debt) return { kind: "error", message: debt.error };
      return debt.autoSave ? { kind: "save", draft: debt.draft } : { kind: "confirm", draft: debt.draft, aiCouldHelp: false };
    }
  }
  const q = quickParse(text, ctx, today, opts);
  const hasWords = /[a-záéíóúñ]{3,}/i.test(text);
  if (q.draft && q.autoSave) return { kind: "save", draft: q.draft };
  if (q.draft) return { kind: "confirm", draft: q.draft, aiCouldHelp: q.needsAi && hasWords };
  // Sin monto claro: la IA puede entender texto libre ("pagué ochenta mil de la luz") o hacer una pregunta
  return { kind: "unclear", aiCouldHelp: hasWords };
}

/** Interpreta con IA (texto libre, fotos, PDF). Registra el consumo para mostrar el costo real. */
export async function interpretWithAi(
  deps: AppDeps,
  ctx: PersonContext,
  input: AiInput,
  opts: EntryOpts = {},
): Promise<{ drafts: Draft[]; question: string | null } | null> {
  if (!deps.ai.provider) return null;
  const today = deps.clock.today();
  const book = defaultBook(ctx);
  const userText = input.text?.trim()
    ? `Mensaje: ${input.text.trim()}`
    : input.image || input.pdfBase64
      ? "Mensaje: (solo la imagen o documento, sin texto)"
      : "Mensaje: (vacío)";
  const prompt = `${describeContext(ctx, today, book)}\n\n${userText}`;
  const r = await deps.ai.extract(AI_SYSTEM_PROMPT, prompt, input);
  await deps.repos.activity.logAiUsage({
    personId: ctx.person.id,
    model: r.model,
    kind: input.image || input.pdfBase64 ? "photo" : "text",
    inputTokens: r.usage.inputTokens,
    outputTokens: r.usage.outputTokens,
  });
  if (!r.parsed) return { drafts: [], question: null };
  const source = input.image || input.pdfBase64 ? "photo" : "ai";
  const drafts = itemsToDrafts(r.parsed.items, ctx, today, book?.id ?? null, source).map((d) => applyEntryOpts(d, ctx, opts));
  return { drafts, question: r.parsed.question };
}

/**
 * Guarda un borrador. Si trae una deuda o préstamo nuevo (primera vez que se le presta a alguien),
 * lo crea (o reutiliza uno activo con el mismo nombre) y lo agrega al contexto.
 */
export async function persistDraft(repos: Repos, ctx: PersonContext, d: Draft): Promise<{ id: number; draft: Draft; created: Account | null }> {
  let draft = d;
  let created: Account | null = null;
  if (d.newAccount) {
    const { name, kind, side } = d.newAccount;
    const existing = await repos.accounts.findActiveByName(d.bookId, kind, name);
    const account = existing ?? (await repos.accounts.insert({
      bookId: d.bookId, name, kind, counterparty: name, currency: d.currency, aliases: debtAliases(name, name),
    }));
    if (!existing) {
      created = account;
      ctx.accounts.push(account);
    }
    draft = {
      ...d,
      newAccount: null,
      accountId: side === "from" ? account.id : d.accountId,
      toAccountId: side === "to" ? account.id : d.toAccountId,
    };
  }
  const id = await repos.tx.insert(draft, ctx.person.id);
  return { id, draft, created };
}

/** Aviso de saldo insuficiente (LIB-7): "Efectivo quedaría en −$X", o null si no aplica. */
export async function balanceWarning(repos: Repos, ctx: PersonContext, d: Draft): Promise<string | null> {
  const account = ctx.accounts.find((a) => a.id === d.accountId);
  if (!account) return null;
  const balance = (await repos.accounts.balances(account.book_id)).find((b) => b.account.id === account.id)?.balance ?? 0;
  const after = negativeAfter(d, account, balance);
  return after === null ? null : `${account.name} quedaría en ${formatMoney(after, account.currency)}`;
}

/** Nombres con los que se reconoce una deuda o préstamo: nombre completo, cada palabra larga y la contraparte. */
export function debtAliases(name: string, counterparty: string): string {
  const words = `${name} ${counterparty}`.split(/\s+/).filter((w) => w.length >= 4);
  return Array.from(new Set([name, counterparty, ...words].map((w) => w.trim().toLowerCase()).filter(Boolean))).join(",");
}

/**
 * Ajusta el saldo de una cuenta a lo que hay de verdad (LIB-4). La diferencia queda como "no registrado" o "ajuste a favor".
 * Si la cuenta no tiene movimientos, cambia su saldo inicial: es la plata con la que arranca, no un ingreso (LIB-6).
 */
export async function adjustBalance(
  repos: Repos,
  ctx: PersonContext,
  account: Account,
  real: number,
  today: string,
  source: Draft["source"],
): Promise<{ id: number | null; current: number; diff: number; opening: boolean }> {
  const current = (await repos.accounts.balances(account.book_id, { includeDebts: true })).find((b) => b.account.id === account.id)?.balance ?? 0;
  const diff = real - current;
  if (diff === 0) return { id: null, current, diff, opening: false };
  const { count } = await repos.tx.totals({ bookIds: [account.book_id], accountId: account.id });
  if (count === 0) {
    await repos.accounts.update(account.id, { opening_balance: real });
    return { id: null, current, diff, opening: true };
  }
  const id = await repos.tx.insert(
    {
      type: "adjust", amount: diff, currency: account.currency, description: diff < 0 ? "Gasto no registrado" : "Ajuste a favor",
      bookId: account.book_id, categoryId: null, accountId: account.id, toAccountId: null, personId: ctx.person.id, date: today, source,
    },
    ctx.person.id,
  );
  return { id, current, diff, opening: false };
}
