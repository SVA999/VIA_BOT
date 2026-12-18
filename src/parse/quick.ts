/**
 * Lector rápido (gratis, sin IA) para mensajes como:
 *   "38500 gasolina tarjeta bancolombia"   "45mil almuerzo nequi"     "mamá 20000 droguería efectivo"
 *   "+1500000 salario nequi"               "100000 de nu a nequi"     "ayer 12.500 bus efectivo"
 *
 * La cuenta (de dónde sale o a dónde entra la plata) es obligatoria: si el libro tiene varias cuentas
 * y el mensaje no dice cuál, el borrador queda sin cuenta y el bot pregunta con botones.
 * Si no entiende con seguridad, devuelve needsAi = true para que la IA lo intente.
 */
import { isSpendable, type Account, type Book, type Category, type Draft, type Person, type PersonContext, type TxType } from "../types";
import { parseAmountToken } from "../util/money";
import { parseDateWords } from "../util/dates";
import { namesOf, norm } from "../util/text";

export interface QuickResult {
  /** null si no hay un monto claro */
  draft: Draft | null;
  /** se puede guardar sin preguntar */
  autoSave: boolean;
  /** conviene pedirle a la IA (texto libre, varios montos, sin categoría) */
  needsAi: boolean;
  /** monto sospechosamente pequeño (p. ej. "50" que quizá es 50.000) */
  smallAmount: boolean;
  /** la cuenta salió del mensaje (o el libro solo tiene una) */
  accountKnown: boolean;
  reason?: string;
}

const INCOME_WORDS = new Set([
  "ingreso", "ingresos", "pagaron", "recibi", "cobre", "sueldo", "salario", "quincena",
  "vendi", "venta", "gane", "abonaron", "consignaron", "entro", "entraron",
]);
const TRANSFER_WORDS = new Set(["paso", "pase", "transferi", "transferencia", "movimiento", "movi", "retire", "retiro", "saque", "->", ">"]);
const FROM_WORDS = new Set(["de", "desde", "del"]);
const TO_WORDS = new Set(["a", "al", "hacia", "para"]);
const PERSONAL_WORDS = new Set(["personal", "mio", "mia", "propio", "propia"]);
const HOUSEHOLD_WORDS = new Set(["casa", "hogar"]);
const PERSON_PREFIX = new Set(["por", "de", "para"]);
const FILLER = new Set([
  "de", "del", "desde", "en", "el", "la", "los", "las", "a", "al", "por", "para", "con", "y", "un", "una",
  "pague", "gaste", "compre", "fue", "fueron", "me", "mi", "se", "lo", "que", "hacia", "con",
]);
const CURRENCY_WORDS: Record<string, string> = {
  usd: "USD", dolar: "USD", dolares: "USD", us: "USD",
  eur: "EUR", euro: "EUR", euros: "EUR",
  cop: "COP", pesos: "COP",
};

function cleanToken(t: string): string {
  return t.replace(/^[¿¡"'(]+|[?!"'),;:.]+$/g, "");
}

/** Palabras originales y normalizadas. "bancolombia/efectivo" -> dos palabras (pero "15/12" sigue siendo una fecha). */
export function tokenize(text: string): { original: string[]; tokens: string[] } {
  const original = text.trim().replace(/(\p{L})\/(\p{L})/gu, "$1 / $2").split(/\s+/).map(cleanToken).filter(Boolean);
  return { original, tokens: original.map((t) => norm(t)) };
}

interface PhraseHit<T> {
  item: T;
  start: number;
  len: number;
}

/**
 * Busca nombres de varias palabras ("tarjeta bancolombia", "comida fuera") en los tokens libres.
 * Prefiere la coincidencia más larga y no reutiliza tokens.
 */
export function matchPhrases<T extends { name: string; aliases?: string }>(
  tokens: string[],
  used: Set<number>,
  items: T[],
): PhraseHit<T>[] {
  const candidates: Array<{ item: T; words: string[] }> = [];
  for (const item of items) {
    for (const n of namesOf(item)) candidates.push({ item, words: n.split(/\s+/).filter(Boolean) });
  }
  candidates.sort((a, b) => b.words.length - a.words.length);
  const hits: PhraseHit<T>[] = [];
  const taken = new Set(used);
  for (const { item, words } of candidates) {
    if (hits.some((h) => h.item === item)) continue;
    for (let i = 0; i + words.length <= tokens.length; i++) {
      let ok = true;
      for (let j = 0; j < words.length; j++) {
        if (taken.has(i + j) || tokens[i + j] !== words[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        hits.push({ item, start: i, len: words.length });
        for (let j = 0; j < words.length; j++) taken.add(i + j);
        break;
      }
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

export function quickParse(
  text: string,
  ctx: PersonContext,
  today: string,
  opts: { forcedBookId?: number; forcedPersonId?: number } = {},
): QuickResult {
  const { original, tokens } = tokenize(text);
  const used = new Set<number>();
  const fail = (reason: string, needsAi = true): QuickResult => ({
    draft: null, autoSave: false, needsAi, smallAmount: false, accountKnown: false, reason,
  });

  if (!tokens.length) return fail("vacío", false);

  // "+45000" -> ingreso ; "-45000" -> gasto
  let type: TxType = "expense";
  if (tokens[0].startsWith("+")) {
    type = "income";
    tokens[0] = tokens[0].slice(1);
    original[0] = original[0].slice(1);
  } else if (tokens[0].startsWith("-")) {
    tokens[0] = tokens[0].slice(1);
    original[0] = original[0].slice(1);
  }
  tokens.forEach((t, i) => {
    if (t === "/" || t === "") used.add(i);
  });

  /* 1. Libro explícito */
  const households = ctx.books.filter((b) => b.kind === "household");
  const personal = ctx.books.find((b) => b.kind === "personal" && b.owner_person_id === ctx.person.id);
  let book: Book | undefined = opts.forcedBookId ? ctx.books.find((b) => b.id === opts.forcedBookId) : undefined;
  let bookExplicit = Boolean(book);
  if (!book) {
    tokens.forEach((t, i) => {
      if (book) return;
      if (HOUSEHOLD_WORDS.has(t) && households.length) {
        book = households[0];
        used.add(i);
      } else if (PERSONAL_WORDS.has(t) && personal) {
        book = personal;
        used.add(i);
      }
    });
    bookExplicit = Boolean(book);
  }

  /* 2. Persona (solo en libros del hogar) */
  let person: Person | undefined = opts.forcedPersonId ? ctx.people.find((p) => p.id === opts.forcedPersonId) : undefined;
  if (!person) {
    tokens.forEach((t, i) => {
      if (person || used.has(i)) return;
      const p = ctx.people.find((pp) => namesOf(pp).includes(t));
      if (p) {
        person = p;
        used.add(i);
        if (i > 0 && PERSON_PREFIX.has(tokens[i - 1])) used.add(i - 1);
      }
    });
  }
  if (person && person.id !== ctx.person.id) {
    // Registrar para otra persona solo es posible en un hogar compartido con ella.
    const shared = households.filter((b) => (ctx.householdMembers[b.id] ?? []).includes(person!.id));
    if (!shared.length) return fail("persona fuera del hogar", false);
    if (!book || book.kind !== "household" || !shared.includes(book)) book = shared[0];
    bookExplicit = true;
  }

  /* 3. Fecha */
  const dateHit = parseDateWords(tokens.map((t, i) => (used.has(i) ? "" : t)), today);
  if (dateHit) dateHit.used.forEach((i) => used.add(i));
  const date = dateHit?.date ?? today;

  /* 4. Monto(s) */
  const amounts: Array<{ minor: number; idx: number; hadMultiplier: boolean }> = [];
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const next = i + 1 < tokens.length && !used.has(i + 1) ? tokens[i + 1] : undefined;
    const a = parseAmountToken(tokens[i], next);
    if (a) {
      const hadMultiplier = a.usedNext || /[a-z]$/.test(tokens[i]);
      amounts.push({ minor: a.minor, idx: i, hadMultiplier });
      used.add(i);
      if (a.usedNext) {
        used.add(i + 1);
        i++;
      }
    }
  }
  if (amounts.length === 0) return fail("sin monto", false);
  if (amounts.length > 1) return fail("varios montos");
  const amount = amounts[0];

  /* 5. Moneda */
  let currency: string | null = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!used.has(i) && CURRENCY_WORDS[tokens[i]]) {
      currency = CURRENCY_WORDS[tokens[i]];
      used.add(i);
    }
  }

  /* 6. Cuentas. Si el libro no es explícito, la cuenta puede decidir el libro
        (p. ej. "nequi" solo existe en el libro personal). */
  const defaultBook = ctx.books.find((b) => b.id === ctx.person.default_book_id) ?? personal ?? ctx.books[0];
  if (!book) book = defaultBook;
  if (!book) return fail("sin libros", false);
  // Solo cuentas con plata: las deudas y préstamos dados se manejan en parse/debts.ts
  const moneyAccounts = ctx.accounts.filter(isSpendable);
  let accountHits = matchPhrases(tokens, used, moneyAccounts.filter((a) => a.book_id === book!.id));
  if (!accountHits.length && !bookExplicit) {
    const otherBooks = ctx.books.filter((b) => b.id !== book!.id);
    const found = otherBooks
      .map((b) => ({ b, hits: matchPhrases(tokens, used, moneyAccounts.filter((a) => a.book_id === b.id)) }))
      .filter((x) => x.hits.length);
    if (found.length === 1) {
      book = found[0].b;
      accountHits = found[0].hits;
    }
  }
  const theBook: Book = book;
  const personId = theBook.kind === "household" ? (person?.id ?? ctx.person.id) : ctx.person.id;
  for (const h of accountHits) for (let j = 0; j < h.len; j++) used.add(h.start + j);
  if (accountHits.length > 2) return fail("demasiadas cuentas");

  /* 7. ¿Es un movimiento entre cuentas? Solo con palabra clara ("paso", "->") o con la forma "de X a Y". */
  const hasTransferWord = tokens.some((t, i) => !used.has(i) && TRANSFER_WORDS.has(t));
  const before = (h: PhraseHit<Account>) => (h.start > 0 ? tokens[h.start - 1] : "");
  let fromAccount: Account | undefined;
  let toAccount: Account | undefined;
  let ambiguousAccounts = false;
  if (accountHits.length === 2) {
    const [a, b] = accountHits;
    if (hasTransferWord || (FROM_WORDS.has(before(a)) && TO_WORDS.has(before(b)))) {
      type = "transfer";
      fromAccount = a.item;
      toAccount = b.item;
    } else {
      ambiguousAccounts = true; // "nequi efectivo": no sabemos cuál
    }
  } else if (accountHits.length === 1) {
    const [a] = accountHits;
    if (hasTransferWord) {
      type = "transfer";
      if (TO_WORDS.has(before(a))) toAccount = a.item;
      else fromAccount = a.item;
    } else {
      fromAccount = a.item;
    }
  } else if (hasTransferWord) {
    type = "transfer";
  }
  tokens.forEach((t, i) => {
    if (TRANSFER_WORDS.has(t)) used.add(i);
  });

  /* 8. Tipo por palabras */
  if (type === "expense" && tokens.some((t) => INCOME_WORDS.has(t))) type = "income";

  /* 9. Categoría: solo del mismo tipo. Un monto sin "+" ni palabra de ingreso es un gasto,
        aunque una palabra (p. ej. "regalo") también active una categoría de ingreso. */
  let category: Category | undefined;
  if (type !== "transfer") {
    const wantedKind = type === "income" ? "income" : "expense";
    const cats = ctx.categories.filter((c) => c.book_id === theBook.id && c.kind === wantedKind);
    // la palabra de la categoría se queda en la descripción, así que no se marca como usada
    category = matchPhrases(tokens, used, cats)[0]?.item;
  }

  /* 10. Cuenta cuando el mensaje no la dice */
  const bookAccounts = moneyAccounts.filter((a) => a.book_id === theBook.id);
  const inCurrency = currency ? bookAccounts.filter((a) => a.currency === currency) : bookAccounts;
  if (!fromAccount && type !== "transfer" && !ambiguousAccounts && inCurrency.length === 1) {
    fromAccount = inCurrency[0]; // solo hay una cuenta posible
  }
  if (type === "transfer" && !fromAccount && toAccount) {
    const others = bookAccounts.filter((a) => a.id !== toAccount!.id);
    if (others.length === 1) fromAccount = others[0];
  }
  const finalCurrency = fromAccount?.currency ?? toAccount?.currency ?? currency ?? theBook.currency;

  /* 11. Descripción: lo que sobra, sin relleno */
  const descTokens = original.filter((_, i) => !used.has(i) && !FILLER.has(tokens[i]));
  let description = descTokens.join(" ").trim();
  if (!description) description = category?.name ?? (type === "transfer" ? "Movimiento" : "");

  const draft: Draft = {
    type,
    amount: amount.minor,
    currency: finalCurrency,
    description: description.slice(0, 120),
    bookId: theBook.id,
    categoryId: category?.id ?? null,
    accountId: fromAccount?.id ?? null,
    toAccountId: toAccount?.id ?? null,
    personId,
    date,
    source: "quick",
  };

  const smallAmount = finalCurrency === "COP" && !amount.hadMultiplier && amount.minor < 1000 * 100;
  const accountKnown = type === "transfer" ? Boolean(fromAccount && toAccount) : Boolean(fromAccount);
  const categoryKnown = type === "transfer" || Boolean(category);
  // Mensajes largos con muchas palabras sin reconocer probablemente son texto libre: mejor la IA.
  const looksFreeText = descTokens.length > 4;

  return {
    draft,
    autoSave: accountKnown && categoryKnown && !smallAmount && !looksFreeText,
    // La IA ayuda con la categoría o con texto libre; la cuenta la pregunta el bot (la IA no la puede adivinar).
    needsAi: !categoryKnown || looksFreeText,
    smallAmount,
    accountKnown,
    reason: !categoryKnown ? "sin categoría" : !accountKnown ? "sin cuenta" : undefined,
  };
}
