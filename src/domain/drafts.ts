/** Reglas sobre borradores de movimientos (puras): qué falta, cambios de libro, opciones forzadas. */
import { norm } from "./text";
import { isSpendable, type Draft, type PersonContext } from "./types";

/** Lo primero que falta para poder guardar: la cuenta, el destino o la categoría. */
export type Missing = "acc" | "to" | "cat" | null;

export function missingField(d: Draft): Missing {
  if (!d.accountId && d.newAccount?.side !== "from") return "acc";
  if (d.type === "transfer") return d.toAccountId || d.newAccount?.side === "to" ? null : "to";
  if (d.type === "expense" || d.type === "income") return d.categoryId ? null : "cat";
  return null;
}

/** "50 almuerzo": monto sospechosamente pequeño en COP (quizá eran 50.000). */
export function isSmallAmount(d: Pick<Draft, "currency" | "amount">): boolean {
  return d.currency === "COP" && d.amount < 1000 * 100;
}

/** Cambia un borrador de libro: misma cuenta por nombre si existe; si no y hay varias, queda por preguntar. */
export function moveDraftToBook(d: Draft, bookId: number, ctx: PersonContext): Draft {
  if (d.bookId === bookId) return d;
  const book = ctx.books.find((b) => b.id === bookId);
  if (!book) return d;
  const accs = ctx.accounts.filter((a) => a.book_id === bookId && isSpendable(a));
  const oldAcc = ctx.accounts.find((a) => a.id === d.accountId);
  const newAcc = (oldAcc && accs.find((a) => norm(a.name) === norm(oldAcc.name))) ?? (accs.length === 1 ? accs[0] : undefined);
  const members = ctx.householdMembers[bookId] ?? [];
  return {
    ...d,
    bookId,
    accountId: newAcc?.id ?? null,
    toAccountId: null,
    currency: newAcc?.currency ?? d.currency,
    personId: book.kind === "household" && d.personId && members.includes(d.personId) ? d.personId : ctx.person.id,
    type: d.type === "transfer" ? "expense" : d.type,
    // las categorías son globales: se conservan
  };
}

export interface EntryOpts {
  forcedBookId?: number;
  forcedPersonId?: number;
}

/** Aplica /casa, /personal o /por <persona> a un borrador (p. ej. uno que vino de la IA). */
export function applyEntryOpts(d: Draft, ctx: PersonContext, opts: EntryOpts): Draft {
  let out = d;
  if (opts.forcedBookId) out = moveDraftToBook(out, opts.forcedBookId, ctx);
  if (opts.forcedPersonId) {
    const shared = ctx.books.find((b) => b.kind === "household" && (ctx.householdMembers[b.id] ?? []).includes(opts.forcedPersonId!));
    if (shared) out = { ...moveDraftToBook(out, shared.id, ctx), personId: opts.forcedPersonId };
  }
  return out;
}
