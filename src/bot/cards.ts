/** Tarjetas de movimientos en el chat y sus botones. */
import { isSpendable, type Category, type Draft, type PersonContext } from "../domain/types";
import { isSmallAmount, missingField } from "../domain/drafts";
import { formatMoney } from "../domain/money";
import { relativeDay } from "../domain/dates";
import { esc } from "../domain/text";
import type { Keyboard } from "../infra/telegram";

export { isSmallAmount, missingField };

export type TargetKind = "d" | "t"; // d = borrador (sin guardar), t = movimiento guardado
export type CardStatus = "pending" | "saved" | "deleted" | "cancelled";

/** Botones de categoría que caben de una vez (CAT-3); el resto en "Ver todas". */
export const QUICK_CATEGORIES = 8;

function accountQuestion(d: Draft): string {
  if (d.type === "income") return "👉 ¿A qué cuenta entró la plata?";
  if (d.type === "transfer") return "👉 ¿De qué cuenta sale la plata?";
  return "👉 ¿De qué cuenta salió la plata?";
}

/** Nombre del tipo de movimiento entre cuentas según qué cuentas toca. */
export function transferLabel(d: Draft, ctx: PersonContext): string {
  const from = ctx.accounts.find((a) => a.id === d.accountId);
  const to = ctx.accounts.find((a) => a.id === d.toAccountId);
  const fromKind = from?.kind ?? (d.newAccount?.side === "from" ? d.newAccount.kind : undefined);
  const toKind = to?.kind ?? (d.newAccount?.side === "to" ? d.newAccount.kind : undefined);
  if (toKind === "debt" || toKind === "credit") return "🏦 <b>Abono a deuda</b>";
  if (toKind === "receivable") return "🤝 <b>Préstamo que diste</b>";
  if (fromKind === "receivable") return "↩️ <b>Te pagaron</b>";
  if (fromKind === "debt") return "🏦 <b>Préstamo que recibiste</b>";
  return "🔁 <b>Movimiento</b>";
}

export function cardText(d: Draft, ctx: PersonContext, today: string, status: CardStatus, extra?: string): string {
  const book = ctx.books.find((b) => b.id === d.bookId);
  const cat = ctx.categories.find((c) => c.id === d.categoryId);
  const acc = ctx.accounts.find((a) => a.id === d.accountId);
  const toAcc = ctx.accounts.find((a) => a.id === d.toAccountId);
  const person = ctx.people.find((p) => p.id === d.personId);
  const amount = `<b>${formatMoney(d.amount, d.currency)}</b>`;
  const newName = d.newAccount ? `${d.newAccount.name} (nuevo)` : undefined;
  const fromName = acc?.name ?? (d.newAccount?.side === "from" ? newName : undefined);
  const toName = toAcc?.name ?? (d.newAccount?.side === "to" ? newName : undefined);

  let head: string;
  if (d.type === "transfer") head = `${transferLabel(d, ctx)} · ${amount}`;
  else if (d.type === "income") head = `${cat?.emoji || "💰"} <b>${esc(cat?.name ?? "Ingreso")}</b> · +${amount}`;
  else if (d.type === "adjust") head = `⚖️ <b>Ajuste de saldo</b> · ${amount}`;
  else head = `${cat?.emoji || "❔"} <b>${esc(cat?.name ?? "Sin categoría")}</b> · ${amount}`;

  const lines = [head];
  if (d.description && d.description !== cat?.name) lines.push(`📝 ${esc(d.description)}`);
  const where = [`📒 ${esc(book?.name ?? "?")}`];
  if (d.type === "transfer") where.push(`💳 ${esc(fromName ?? "¿?")} → ${esc(toName ?? "¿?")}`);
  else where.push(`💳 ${d.type === "income" ? "a " : ""}${esc(acc?.name ?? "¿?")}`);
  if (book?.kind === "household" && person) where.push(`👤 ${esc(person.name)}`);
  lines.push(where.join(" · "));
  lines.push(`📅 ${relativeDay(d.date, today)}`);

  if (status === "pending") {
    const missing = missingField(d);
    if (missing === "acc") lines.push(accountQuestion(d));
    else if (missing === "to") lines.push("👉 ¿A qué cuenta va la plata?");
    else if (missing === "cat") lines.push("👉 ¿Qué categoría es?");
    else if (isSmallAmount(d)) lines.push(`⚠️ ¿Seguro que son ${formatMoney(d.amount)}? ¿O eran ${formatMoney(d.amount * 1000)}?`);
    else if (d.warning) lines.push(`⚠️ <b>Saldo insuficiente</b>: ${esc(d.warning)}`);
  }
  if (extra) lines.push(extra);

  const footer: Record<CardStatus, string> = {
    pending: "⏳ <i>Sin guardar</i>",
    saved: "✅ <i>Guardado</i>",
    deleted: "🗑️ <i>Borrado</i>",
    cancelled: "❌ <i>Cancelado</i>",
  };
  lines.push(footer[status]);
  return lines.join("\n");
}

/** Botones en filas de a 2 (o 3) */
export function grid(buttons: Array<{ text: string; callback_data: string }>, perRow = 2): Keyboard {
  const rows: Keyboard = [];
  for (let i = 0; i < buttons.length; i += perRow) rows.push(buttons.slice(i, i + perRow));
  return rows;
}

/** Botones de cuentas con plata (no deudas ni préstamos) del libro del borrador. */
function accountButtons(prefix: string, d: Draft, ctx: PersonContext, exclude?: number | null) {
  return ctx.accounts
    .filter((a) => a.book_id === d.bookId && a.id !== exclude && isSpendable(a))
    .map((a) => ({ text: `💳 ${a.name}${a.currency !== "COP" ? ` (${a.currency})` : ""}`, callback_data: `${prefix}:${a.id}` }));
}

/** Botones de categorías (ya ordenadas por uso). */
export function categoryButtons(prefix: string, cats: Category[]) {
  return cats.map((c) => ({ text: `${c.emoji} ${c.name}`.trim(), callback_data: `${prefix}:${c.id}` }));
}

/**
 * Teclado de un borrador: muestra solo lo que falta, para que con un toque quede guardado.
 * `rankedCats`: categorías del tipo del borrador ordenadas por uso (se muestran las primeras 8 + "Ver todas").
 * Las demás correcciones están en "✏️ Más opciones".
 */
export function pendingKeyboard(id: string, d: Draft, ctx: PersonContext, rankedCats: Category[] = []): Keyboard {
  const p = `d:${id}`;
  const missing = missingField(d);
  const rows: Keyboard = [];
  if (missing === "acc") rows.push(...grid(accountButtons(`${p}:qa`, d, ctx), 2));
  else if (missing === "to") rows.push(...grid(accountButtons(`${p}:qt`, d, ctx, d.accountId), 2));
  else if (missing === "cat") {
    rows.push(...grid(categoryButtons(`${p}:qc`, rankedCats.slice(0, QUICK_CATEGORIES)), 2));
    if (rankedCats.length > QUICK_CATEGORIES) rows.push([{ text: "📋 Ver todas", callback_data: `${p}:allcat` }]);
  } else if (isSmallAmount(d)) {
    rows.push([{ text: `✅ Eran ${formatMoney(d.amount * 1000)}`, callback_data: `${p}:x1000` }]);
    rows.push([{ text: `Guardar ${formatMoney(d.amount)}`, callback_data: `${p}:save` }]);
  } else {
    rows.push([{ text: d.warning ? "✅ Guardar igual" : "✅ Guardar", callback_data: `${p}:save` }]);
  }
  rows.push([{ text: "❌ Cancelar", callback_data: `${p}:cancel` }, { text: "✏️ Más opciones", callback_data: `${p}:more` }]);
  return rows;
}

/** Todas las correcciones posibles (borrador o movimiento guardado). */
export function editRows(kind: TargetKind, id: string | number, d: Draft, ctx: PersonContext): Keyboard {
  const book = ctx.books.find((b) => b.id === d.bookId);
  const members = book ? ctx.householdMembers[book.id] ?? [] : [];
  const p = `${kind}:${id}`;
  const row1 = d.type === "transfer"
    ? [{ text: "💳 Origen", callback_data: `${p}:acc` }, { text: "➡️ Destino", callback_data: `${p}:to` }]
    : [{ text: "🏷️ Categoría", callback_data: `${p}:cat` }, { text: "💳 Cuenta", callback_data: `${p}:acc` }];
  row1.push({ text: "💲 Monto", callback_data: `${p}:amt` });
  const row2 = [{ text: "📅 Fecha", callback_data: `${p}:date` }];
  if (ctx.books.length > 1) row2.unshift({ text: "📒 Libro", callback_data: `${p}:book` });
  if (book?.kind === "household" && members.length > 1) row2.push({ text: "👤 Persona", callback_data: `${p}:per` });
  const row3 = [{ text: d.type === "income" ? "↕️ Era gasto" : "↕️ Era ingreso", callback_data: `${p}:flip` }];
  if (d.type !== "transfer") row3.push({ text: "🔁 Era movimiento", callback_data: `${p}:xfer` });
  return [row1, row2, row3];
}

export function moreKeyboard(id: string, d: Draft, ctx: PersonContext): Keyboard {
  return [
    ...editRows("d", id, d, ctx),
    [{ text: "⬅️ Volver", callback_data: `d:${id}:back` }, { text: "❌ Cancelar", callback_data: `d:${id}:cancel` }],
  ];
}

export function savedKeyboard(id: number): Keyboard {
  return [[{ text: "↩️ Deshacer", callback_data: `t:${id}:del` }, { text: "✏️ Corregir", callback_data: `t:${id}:edit` }]];
}

export function savedEditKeyboard(id: number, d: Draft, ctx: PersonContext): Keyboard {
  return [...editRows("t", id, d, ctx), [{ text: "🗑️ Borrar", callback_data: `t:${id}:del` }, { text: "✔️ Listo", callback_data: `t:${id}:done` }]];
}

export function deletedKeyboard(id: number): Keyboard {
  return [[{ text: "↩️ Restaurar", callback_data: `t:${id}:restore` }]];
}
