/** Convierte la respuesta estructurada de la IA en borradores con ids reales (función pura). */
import { activeCategories, isSpendable, type Draft, type PersonContext, type TxSource } from "../types";
import { findByName } from "../text";
import { isValidAmount, toMinor } from "../money";
import type { AiItem } from "./ai-schema";

export function itemsToDrafts(items: AiItem[], ctx: PersonContext, today: string, defaultBookId: number | null, source: TxSource): Draft[] {
  const drafts: Draft[] = [];
  const personal = ctx.books.find((b) => b.kind === "personal" && b.owner_person_id === ctx.person.id);
  for (const it of items) {
    const amount = toMinor(it.amount);
    if (!isValidAmount(amount)) continue;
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
    const accs = ctx.accounts.filter((a) => a.book_id === theBook.id);
    const money = accs.filter(isSpendable);
    const kind = it.type === "income" ? "income" : "expense";
    const category = it.type === "transfer" ? undefined : findByName(activeCategories(ctx, kind), it.category);
    const inCurrency = money.filter((a) => a.currency === it.currency);
    // Sin cuenta clara no se adivina: si hay varias, el bot pregunta. Gastos e ingresos solo con cuentas con plata.
    const account = findByName(it.type === "transfer" ? accs : money, it.account) ?? (inCurrency.length === 1 ? inCurrency[0] : undefined);
    const toAccount = it.type === "transfer" ? findByName(accs, it.to_account) : undefined;
    const date = it.date && /^\d{4}-\d{2}-\d{2}$/.test(it.date) && it.date <= today ? it.date : today;

    drafts.push({
      type: it.type,
      amount,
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
