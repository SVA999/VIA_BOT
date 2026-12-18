/** Borradores (d) y movimientos guardados (t) que se pueden corregir desde el chat. */
import type { Draft, PersonContext, Transaction } from "../domain/types";
import { missingField } from "../domain/drafts";
import { rankedCategories } from "../services/context";
import { cardText, pendingKeyboard, savedEditKeyboard, type TargetKind } from "./cards";
import type { BotDeps } from "./deps";

export interface Target {
  draft: Draft;
  deleted: boolean;
}

export function txToDraft(t: Transaction): Draft {
  return {
    type: t.type, amount: t.amount, currency: t.currency, description: t.description, bookId: t.book_id,
    categoryId: t.category_id, accountId: t.account_id, toAccountId: t.to_account_id, personId: t.person_id,
    date: t.occurred_on, source: t.source,
  };
}

/** Carga un borrador (solo de su autor) o un movimiento (solo de un libro visible). */
export async function loadTarget(deps: BotDeps, kind: TargetKind, id: string, ctx: PersonContext): Promise<Target | null> {
  const repos = deps.app.repos;
  if (kind === "d") {
    const d = await repos.drafts.get(id);
    return d && d.personId === ctx.person.id ? { draft: d.draft, deleted: false } : null;
  }
  const t = await repos.tx.get(Number(id));
  if (!t || !ctx.books.some((b) => b.id === t.book_id)) return null;
  return { draft: txToDraft(t), deleted: Boolean(t.deleted_at) };
}

export async function saveTarget(deps: BotDeps, kind: TargetKind, id: string, draft: Draft) {
  if (kind === "d") await deps.app.repos.drafts.update(id, draft);
  else await deps.app.repos.tx.update(Number(id), draft);
}

/** Categorías para los botones del borrador (solo si le falta la categoría). */
export async function categoriesFor(deps: BotDeps, ctx: PersonContext, d: Draft) {
  return missingField(d) === "cat" ? rankedCategories(deps.app, ctx, d.bookId, d.type === "income" ? "income" : "expense") : [];
}

export async function rerender(deps: BotDeps, kind: TargetKind, id: string, draft: Draft, chatId: number, messageId: number, ctx: PersonContext) {
  const today = deps.app.clock.today();
  if (kind === "d") {
    await deps.tg.edit(chatId, messageId, cardText(draft, ctx, today, "pending"), pendingKeyboard(id, draft, ctx, await categoriesFor(deps, ctx, draft)));
  } else {
    await deps.tg.edit(chatId, messageId, cardText(draft, ctx, today, "saved"), savedEditKeyboard(Number(id), draft, ctx));
  }
}
