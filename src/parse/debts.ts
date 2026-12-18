/**
 * Deudas y préstamos escritos en el chat (sin IA):
 *   "abono moto 250000 nu"        -> abono a la deuda Moto desde Nu
 *   "pagué la tarjeta 200000"       -> abono a la tarjeta de crédito
 *   "presté 100000 a Pedro nequi"   -> préstamo dado (Pedro te debe; se crea si no existe)
 *   "pedro me pagó 50000 nequi"     -> Pedro te devolvió parte
 *   "me prestaron 500000 juan nequi"-> préstamo recibido (le debes a Juan; se crea si no existe)
 * Devuelve null si el mensaje no es de deudas: así sigue el lector normal.
 */
import { isLiability, isSpendable, type Account, type Book, type Draft, type PersonContext } from "../types";
import { formatMoney, parseAmountToken } from "../util/money";
import { parseDateWords } from "../util/dates";
import { matchPhrases, tokenize } from "./quick";

export type DebtIntent = "payment" | "lend" | "repaid" | "borrow";
export type DebtResult = { intent: DebtIntent; draft: Draft; autoSave: boolean } | { intent: DebtIntent; error: string } | null;

const ABONO_WORDS = new Set(["abono", "abone", "abonar", "abonando", "cuota"]);
const PAY_WORDS = new Set(["pague", "pagar", "pagando"]);
const LEND_WORDS = new Set(["preste", "prestamo", "prestarle", "prestamos"]);
const REPAY_WORDS = new Set(["pago", "pagaron", "devolvio", "devolvieron", "abono", "abonaron", "consigno", "devolucion"]);
const GLUE = new Set(["a", "al", "de", "del", "le", "les", "me", "por", "con", "en", "la", "el", "lo", "los", "las", "para", "que", "y", "mi", "su", "una", "un"]);
const BOOK_WORDS: Record<string, "household" | "personal"> = { casa: "household", hogar: "household", personal: "personal" };

function titleCase(words: string[]): string {
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

export function parseDebtIntent(
  text: string,
  ctx: PersonContext,
  today: string,
  opts: { forcedBookId?: number } = {},
): DebtResult {
  const { original, tokens } = tokenize(text);
  if (!tokens.length) return null;
  const used = new Set<number>();
  const has = (set: Set<string>) => tokens.some((t) => set.has(t));

  /* 1. ¿Qué quiere hacer? */
  const borrow = tokens.some(
    (t, i) => t === "prestaron" || (["presto", "prestaste", "presta"].includes(t) && tokens[i - 1] === "me") || (t === "prestado" && tokens[i - 1] === "pedi"),
  );
  const lend = !borrow && has(LEND_WORDS);

  // Deudas, tarjetas y préstamos que la persona puede ver (se reconocen por nombre o por la contraparte)
  const debtAccounts = ctx.accounts.filter((a) => !isSpendable(a) || a.kind === "credit");
  const matchable = debtAccounts.map((a) => ({ name: a.name, aliases: `${a.aliases},${a.counterparty}`, acc: a }));
  const hits = matchPhrases(tokens, used, matchable);
  const liability = hits.find((h) => isLiability(h.item.acc));
  const receivable = hits.find((h) => h.item.acc.kind === "receivable");

  let intent: DebtIntent | null = null;
  if (borrow) intent = "borrow";
  else if (lend) intent = "lend";
  else if (receivable && has(REPAY_WORDS)) intent = "repaid";
  else if (has(ABONO_WORDS) || (has(PAY_WORDS) && liability)) intent = "payment";
  if (!intent) return null;

  const usedHit = (h: { start: number; len: number } | undefined) => {
    if (h) for (let j = 0; j < h.len; j++) used.add(h.start + j);
  };
  const intentWords = new Set([...ABONO_WORDS, ...PAY_WORDS, ...LEND_WORDS, ...REPAY_WORDS, "prestaron", "presto", "prestaste", "presta", "prestado", "pedi"]);
  tokens.forEach((t, i) => {
    if (intentWords.has(t)) used.add(i);
  });

  /* 2. Libro */
  let book: Book | undefined = opts.forcedBookId ? ctx.books.find((b) => b.id === opts.forcedBookId) : undefined;
  tokens.forEach((t, i) => {
    const kind = BOOK_WORDS[t];
    if (!kind || used.has(i)) return;
    used.add(i);
    if (!book) {
      book = kind === "household"
        ? ctx.books.find((b) => b.kind === "household")
        : ctx.books.find((b) => b.kind === "personal" && b.owner_person_id === ctx.person.id);
    }
  });
  const target =
    intent === "payment" ? liability?.item.acc : intent === "repaid" ? receivable?.item.acc : intent === "lend" ? receivable?.item.acc : liability?.item.acc.kind === "debt" ? liability.item.acc : undefined;
  if (target) {
    usedHit(hits.find((h) => h.item.acc.id === target.id));
    book = ctx.books.find((b) => b.id === target.book_id) ?? book;
  }
  if (!book) book = ctx.books.find((b) => b.id === ctx.person.default_book_id) ?? ctx.books[0];
  if (!book) return null;
  const theBook = book;

  /* 3. Fecha y monto */
  const dateHit = parseDateWords(tokens.map((t, i) => (used.has(i) ? "" : t)), today);
  dateHit?.used.forEach((i) => used.add(i));
  const amounts: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const a = parseAmountToken(tokens[i], i + 1 < tokens.length && !used.has(i + 1) ? tokens[i + 1] : undefined);
    if (a) {
      amounts.push(a.minor);
      used.add(i);
      if (a.usedNext) used.add(++i);
    }
  }
  if (amounts.length > 1) return { intent, error: "Escribe un registro por mensaje, por ejemplo: <code>abono Moto 250000</code>" };
  let amount = amounts[0];
  let fromInstallment = false;
  if (!amount && intent === "payment" && target?.installment) {
    amount = target.installment;
    fromInstallment = true;
  }
  if (!amount) {
    const ex = { payment: "abono Moto 250000", lend: "presté 100000 a Pedro", repaid: "Pedro me pagó 50000", borrow: "me prestaron 500000 Juan" }[intent];
    return { intent, error: `Me falta el monto. Escríbelo así: <code>${ex}</code>` };
  }

  /* 4. Cuenta con plata (de dónde sale o a dónde entra) */
  const money = ctx.accounts.filter((a) => a.book_id === theBook.id && isSpendable(a) && a.id !== target?.id);
  const moneyHit = matchPhrases(tokens, used, money)[0];
  usedHit(moneyHit);
  const moneyAccount: Account | undefined = moneyHit?.item ?? (money.length === 1 ? money[0] : undefined);

  /* 5. Nombre de la persona/entidad cuando es nueva (lo que sobra) */
  const leftover = original.filter((_, i) => !used.has(i) && !GLUE.has(tokens[i]) && !/^\d/.test(tokens[i]));
  const newName = leftover.length ? titleCase(leftover.slice(0, 4)) : "";

  const base: Omit<Draft, "type" | "accountId" | "toAccountId" | "description"> = {
    amount,
    currency: target?.currency ?? moneyAccount?.currency ?? theBook.currency,
    bookId: theBook.id,
    categoryId: null,
    personId: ctx.person.id,
    date: dateHit?.date ?? today,
    source: "quick",
    newAccount: null,
  };

  let draft: Draft;
  switch (intent) {
    case "payment": {
      if (!target) {
        const names = ctx.accounts.filter(isLiability).map((a) => a.name);
        return {
          intent,
          error: names.length
            ? `¿A cuál deuda va el abono? Escribe por ejemplo <code>abono ${names[0]} 250000</code>\nTus deudas: ${names.join(", ")}`
            : "No tienes deudas registradas. Créala con <code>/deuda Moto 6000000</code> o en el panel → Deudas.",
        };
      }
      draft = { ...base, type: "transfer", accountId: moneyAccount?.id ?? null, toAccountId: target.id, description: `Abono ${target.name}` };
      break;
    }
    case "lend": {
      if (!target && !newName) return { intent, error: "¿A quién le prestaste? Escribe: <code>presté 100000 a Pedro</code>" };
      draft = {
        ...base,
        type: "transfer",
        accountId: moneyAccount?.id ?? null,
        toAccountId: target?.id ?? null,
        description: `Préstamo a ${target?.name ?? newName}`,
        newAccount: target ? null : { name: newName, kind: "receivable", side: "to" },
      };
      break;
    }
    case "repaid": {
      draft = { ...base, type: "transfer", accountId: target!.id, toAccountId: moneyAccount?.id ?? null, description: `${target!.name} pagó` };
      break;
    }
    case "borrow": {
      if (!target && !newName) return { intent, error: "¿Quién te prestó? Escribe: <code>me prestaron 500000 Juan nequi</code>" };
      draft = {
        ...base,
        type: "transfer",
        accountId: target?.id ?? null,
        toAccountId: moneyAccount?.id ?? null,
        description: `Préstamo de ${target?.name ?? newName}`,
        newAccount: target ? null : { name: newName, kind: "debt", side: "from" },
      };
      break;
    }
  }

  const complete = Boolean(draft.accountId || draft.newAccount?.side === "from") && Boolean(draft.toAccountId || draft.newAccount?.side === "to");
  return { intent, draft, autoSave: complete && !draft.newAccount && !fromInstallment };
}

/** Texto corto de una deuda para el chat: "Moto: debes $4.500.000 (19% pagado)" */
export function debtLine(name: string, kind: Account["kind"], remaining: number, pct: number, currency = "COP"): string {
  if (kind === "receivable") return `🤝 ${name}: te debe <b>${formatMoney(remaining, currency)}</b>${pct ? ` (${pct}% devuelto)` : ""}`;
  return `${kind === "credit" ? "💳" : "🏦"} ${name}: debes <b>${formatMoney(remaining, currency)}</b>${pct ? ` (${pct}% pagado)` : ""}`;
}
