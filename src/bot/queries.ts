/** Comandos de consulta: /ultimos, /deudas, /prestamos y /anio (con paginación, PAG-1). */
import { formatMoney } from "../domain/money";
import { relativeDay } from "../domain/dates";
import { PAGE_SIZES } from "../domain/pagination";
import { esc } from "../domain/text";
import type { Book, PersonContext } from "../domain/types";
import { debtTotals, listDebts } from "../services/debts";
import { filteredMovements, yearReportFor } from "../services/reports";
import type { Keyboard } from "../infra/telegram";
import { grid } from "./cards";
import { debtLine, yearText } from "./texts";
import type { BotDeps } from "./deps";

/** /ultimos con "Ver más" (u:<página>) */
export async function lastMovements(deps: BotDeps, ctx: PersonContext, pageNo = 1): Promise<{ text: string; keyboard: Keyboard }> {
  const today = deps.app.clock.today();
  const { page } = await filteredMovements(deps.app.repos, { bookIds: ctx.books.map((b) => b.id) }, { page: pageNo, pageSize: PAGE_SIZES.chat });
  if (!page.items.length) return { text: "Todavía no hay registros.", keyboard: [] };
  const lines = [`🧾 <b>Últimos registros</b> · página ${page.page} de ${page.pages}`, "<i>Toca un número para corregir o borrar</i>", ""];
  const start = (page.page - 1) * page.pageSize;
  page.items.forEach((t, i) => {
    const cat = ctx.categories.find((c) => c.id === t.category_id);
    const book = ctx.books.find((b) => b.id === t.book_id);
    lines.push(
      `<b>${start + i + 1}.</b> ${cat?.emoji || "•"} ${esc(t.description || cat?.name || t.type)} — ${formatMoney(Math.abs(t.amount), t.currency)} · ${relativeDay(t.occurred_on, today)}${ctx.books.length > 1 ? ` · <i>${esc(book?.name)}</i>` : ""}`,
    );
  });
  const keyboard = grid(page.items.map((t, i) => ({ text: String(start + i + 1), callback_data: `t:${t.id}:show` })), 5);
  const nav = [];
  if (page.page > 1) nav.push({ text: "◀️ Más recientes", callback_data: `u:${page.page - 1}` });
  if (page.page < page.pages) nav.push({ text: "Ver más ▶️", callback_data: `u:${page.page + 1}` });
  if (nav.length) keyboard.push(nav);
  return { text: lines.join("\n"), keyboard };
}

/** /deudas (DEU-5) o /prestamos (PRE-4), paginados (L:<debt|loan>:<página>). */
export async function debtsMessage(deps: BotDeps, ctx: PersonContext, which: "debt" | "loan", pageNo = 1): Promise<{ text: string; keyboard: Keyboard }> {
  const repos = deps.app.repos;
  const [page, totals] = await Promise.all([
    listDebts(repos, ctx, which, { page: pageNo, pageSize: PAGE_SIZES.chat }),
    debtTotals(repos, ctx, which),
  ]);
  if (!page.total) {
    return {
      text: which === "debt"
        ? "🏦 No tienes deudas registradas. 🎉\n\nRegistrar una: <code>/deuda Moto 6000000</code>\n(si ya abonaste: <code>/deuda Moto 6000000 debo 4500000 cuota 250000</code>)"
        : "🤝 Nadie te debe plata.\n\nRegistrar un préstamo: <code>presté 100000 a Pedro nequi</code>",
      keyboard: [],
    };
  }
  const lines = [which === "debt" ? "🏦 <b>Lo que debes</b>" : "🤝 <b>Lo que te deben</b>", ""];
  for (const r of page.items) lines.push(debtLine(r, ctx));
  lines.push("━━━━━━━━━━");
  if (which === "debt") {
    lines.push(`Debes en total: <b>${formatMoney(totals.remaining)}</b>`);
    if (totals.installments) lines.push(`Cuotas del mes: ${formatMoney(totals.installments)}`);
    lines.push("", "<i>Abonar:</i> <code>abono moto 250000 nu</code>");
  } else {
    lines.push(`Te deben en total: <b>${formatMoney(totals.remaining)}</b>`, "", "<i>Cobrar:</i> <code>Pedro me pagó 50000 nequi</code>");
  }
  if (page.pages > 1) lines.push(`<i>Página ${page.page} de ${page.pages}</i>`);

  const keyboard: Keyboard =
    which === "debt"
      ? grid(
          page.items
            .filter((r) => r.installment && r.progress.remaining > 0)
            .map((r) => ({ text: `💸 Abonar cuota ${r.name}`, callback_data: `p:${r.id}` })),
          1,
        )
      : [];
  const nav = [];
  if (page.page > 1) nav.push({ text: "◀️ Anterior", callback_data: `L:${which}:${page.page - 1}` });
  if (page.page < page.pages) nav.push({ text: "Siguiente ▶️", callback_data: `L:${which}:${page.page + 1}` });
  if (nav.length) keyboard.push(nav);
  return { text: lines.join("\n"), keyboard };
}

/** /anio con enlace al reporte completo (REP-9). */
export async function yearMessage(deps: BotDeps, ctx: PersonContext, book: Book): Promise<{ text: string; keyboard: Keyboard }> {
  const year = Number(deps.app.clock.today().slice(0, 4));
  const report = await yearReportFor(deps.app.repos, ctx, book, year);
  const keyboard: Keyboard = [[{ text: "📊 Ver reporte completo", callback_data: `R:${book.id}:${year}` }]];
  return { text: yearText(book, report), keyboard };
}
