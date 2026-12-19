/** Textos del chat (HTML de Telegram). Aquí sí se usan emojis: el chat no tiene íconos (ADR-0007). */
import { formatMoney } from "../domain/money";
import { compareText, debtProgress, type YearReport } from "../domain/summary";
import { esc } from "../domain/text";
import { dayRange, monthRange, prettyDate, weekRange, type Range } from "../domain/dates";
import type { Book, DebtRow, PersonContext } from "../domain/types";
import { periodSummary } from "../services/reports";
import type { Repos } from "../services/ports";
import type { Keyboard } from "../infra/telegram";

export const NOT_REGISTERED =
  "👋 Hola. Este bot es privado de la familia.\nPídele al administrador tu <b>enlace de invitación</b> y ábrelo para empezar.";

export const HELP_TEXT = `👋 <b>Así se usa VIA</b>

<b>Registrar un gasto</b> — monto, en qué y de qué cuenta salió:
<code>45000 mercado efectivo</code>
<code>38500 gasolina tarjeta bancolombia</code>
<code>ayer 12mil almuerzo nequi</code>
Si no dices la cuenta, te muestro los botones para elegirla.
O escribe normal: <i>"pagué 80 mil de la luz con nequi"</i>
También puedes mandar una <b>foto del recibo</b> 📸

<b>Ingresos</b> (a qué cuenta entró): <code>+1500000 salario nequi</code>
<b>Movimientos</b> entre cuentas: <code>100000 de nu a nequi</code> · <code>saqué 50000 de bancolombia a efectivo</code>
<b>Gasto de otra persona</b> de la casa: <code>mamá 20000 droguería efectivo</code> o <code>/por mamá 20000 droguería</code>
<b>Elegir dónde guardar</b>: <code>/casa 45000 mercado</code> · <code>/personal 15000 almuerzo</code>

<b>Deudas</b>
Registrar: <code>/deuda Moto 6000000 debo 4500000 cuota 250000</code>
Abonar: <code>abono moto 250000 nu</code> · Ver: /deudas

<b>Préstamos</b> (lo que te deben)
Prestar: <code>presté 100000 a Pedro nequi</code>
Te pagaron: <code>Pedro me pagó 50000 nequi</code> · Ver: /prestamos

<b>Ver cómo vamos</b>
/hoy · /semana · /mes · /anio · /saldos · /fijos
/ultimos — corregir o borrar
/panel — abrir el panel con gráficas

Después de cada registro puedes tocar <b>↩️ Deshacer</b> o <b>✏️ Corregir</b>.`;

export type Period = "d" | "w" | "m";

const PERIODS: Record<Period, { prev: string; fn: (today: string, offset: number) => Range }> = {
  d: { prev: "ayer", fn: dayRange },
  w: { prev: "la semana pasada", fn: weekRange },
  m: { prev: "el mes pasado", fn: monthRange },
};

function bar(pct: number, width = 10): string {
  const filled = Math.max(pct > 0 ? 1 : 0, Math.round((pct / 100) * width));
  return "▓".repeat(filled) + "░".repeat(width - filled);
}

export async function periodReport(
  repos: Repos,
  ctx: PersonContext,
  book: Book,
  period: Period,
  offset: number,
  today: string,
): Promise<{ text: string; keyboard: Keyboard }> {
  const { fn, prev } = PERIODS[period];
  const range = fn(today, offset);
  const prevRange = fn(today, offset - 1);
  const [{ txs, summary: s }, { summary: p }] = await Promise.all([
    periodSummary(repos, ctx, book, range.from, range.to),
    periodSummary(repos, ctx, book, prevRange.from, prevRange.to),
  ]);

  const lines: string[] = [];
  const rangeText = range.from === range.to ? prettyDate(range.from) : `${prettyDate(range.from)} – ${prettyDate(range.to)}`;
  lines.push(`📊 <b>${esc(book.name)}</b> · ${esc(range.label)}`);
  if (period !== "m") lines.push(`<i>${rangeText}</i>`);
  lines.push("");

  if (s.count === 0) {
    lines.push("No hay registros en este periodo.", "Escribe un gasto así: <code>45000 mercado efectivo</code>");
  } else {
    lines.push(`💸 Gastos: <b>${formatMoney(s.expense, s.currency)}</b>`);
    if (s.income > 0) lines.push(`💰 Ingresos: <b>${formatMoney(s.income, s.currency)}</b>`);
    if (s.untracked > 0) lines.push(`⚠️ Sin registrar: ${formatMoney(s.untracked, s.currency)}`);
    if (s.adjustIn > 0) lines.push(`⚖️ Ajuste a favor: ${formatMoney(s.adjustIn, s.currency)}`);
    if (s.debtPayments > 0) lines.push(`🏦 Abonos a deudas: ${formatMoney(s.debtPayments, s.currency)}`);
    if (s.cardPayments > 0) lines.push(`💳 Pagos de tarjeta: ${formatMoney(s.cardPayments, s.currency)}`);
    if (s.lent > 0) lines.push(`🤝 Prestaste: ${formatMoney(s.lent, s.currency)}`);
    if (s.repaid > 0) lines.push(`↩️ Te devolvieron: ${formatMoney(s.repaid, s.currency)}`);
    if (s.borrowed > 0) lines.push(`🏦 Te prestaron: ${formatMoney(s.borrowed, s.currency)}`);
    if (s.income > 0 || s.repaid > 0) {
      lines.push(`${s.balance >= 0 ? "🟢 Quedan" : "🔴 Faltan"}: <b>${formatMoney(Math.abs(s.balance), s.currency)}</b>`);
    }
    const cmp = compareText(s.expense, p.expense, prev);
    if (cmp) lines.push(`<i>Gastos: ${cmp}</i>`);

    if (period === "d" || s.count <= 6) {
      lines.push("", "<b>Registros:</b>");
      for (const t of txs.slice(0, 20)) {
        const cat = ctx.categories.find((c) => c.id === t.category_id);
        const who = book.kind === "household" ? ctx.people.find((pp) => pp.id === t.person_id)?.name : null;
        const sign = t.type === "income" ? "+" : t.type === "transfer" ? "↔ " : "";
        lines.push(
          `${cat?.emoji || (t.type === "transfer" ? "🔁" : "•")} ${esc(t.description || cat?.name || "")} — ${sign}${formatMoney(Math.abs(t.amount), t.currency)}${who ? ` <i>(${esc(who)})</i>` : ""}`,
        );
      }
    } else if (s.byCategory.length) {
      lines.push("", "<b>¿En qué se fue la plata?</b>");
      for (const c of s.byCategory.slice(0, 8)) {
        lines.push(`${c.emoji || "•"} ${esc(c.name)} — <b>${formatMoney(c.total, s.currency)}</b> (${c.pct}%)`, `<code>${bar(c.pct)}</code>`);
      }
      const rest = s.byCategory.slice(8);
      if (rest.length) lines.push(`📦 Otras ${rest.length} — ${formatMoney(rest.reduce((a, c) => a + c.total, 0), s.currency)}`);
    }
    if (book.kind === "household" && s.byPerson.length > 1) {
      lines.push("", "<b>¿Quién gastó?</b>", s.byPerson.map((x) => `${esc(x.name)} ${formatMoney(x.total, s.currency)} (${x.pct}%)`).join(" · "));
    }
  }

  const keyboard: Keyboard = [
    [
      { text: "◀️ Anterior", callback_data: `r:${period}:${book.id}:${offset - 1}` },
      ...(offset < 0 ? [{ text: "Siguiente ▶️", callback_data: `r:${period}:${book.id}:${offset + 1}` }] : []),
    ],
    [
      { text: period === "d" ? "• Hoy •" : "Hoy", callback_data: `r:d:${book.id}:0` },
      { text: period === "w" ? "• Semana •" : "Semana", callback_data: `r:w:${book.id}:0` },
      { text: period === "m" ? "• Mes •" : "Mes", callback_data: `r:m:${book.id}:0` },
    ],
  ];
  if (ctx.books.length > 1) {
    keyboard.push(
      ctx.books.map((b) => ({
        text: `${b.id === book.id ? "• " : ""}${b.kind === "household" ? "🏠" : "👤"} ${b.name}${b.id === book.id ? " •" : ""}`,
        callback_data: `r:${period}:${b.id}:${offset}`,
      })),
    );
  }
  return { text: lines.join("\n"), keyboard };
}

export async function balancesReport(repos: Repos, ctx: PersonContext, book: Book): Promise<{ text: string; keyboard: Keyboard }> {
  const balances = await repos.accounts.balances(book.id);
  const lines = [`💳 <b>Saldos · ${esc(book.name)}</b>`, ""];
  const byCurrency = new Map<string, number>();
  for (const { account: a, balance } of balances) {
    const label = a.kind === "credit" ? " <i>(tarjeta)</i>" : a.kind === "savings" ? " <i>(ahorro)</i>" : "";
    lines.push(`${esc(a.name)}${label}: <b>${formatMoney(balance, a.currency)}</b>`);
    byCurrency.set(a.currency, (byCurrency.get(a.currency) ?? 0) + balance);
  }
  if (!balances.length) lines.push("No hay cuentas en este libro.");
  if (balances.length > 1) {
    lines.push("━━━━━━━━━━");
    for (const [cur, total] of byCurrency) lines.push(`Total ${cur}: <b>${formatMoney(total, cur)}</b>`);
  }
  lines.push("", "<i>¿No cuadra? Ajusta con</i> <code>/saldo nequi 85000</code>", "<i>Deudas:</i> /deudas · <i>Préstamos:</i> /prestamos");
  const keyboard: Keyboard =
    ctx.books.length > 1 ? [ctx.books.map((b) => ({ text: `${b.id === book.id ? "• " : ""}${b.name}`, callback_data: `s:${b.id}` }))] : [];
  return { text: lines.join("\n"), keyboard };
}

/** Una línea por deuda o préstamo: "🏦 Moto: debes $4.250.000 (29% pagado)" */
export function debtLine(r: DebtRow, ctx: PersonContext): string {
  const p = debtProgress(r);
  const book = ctx.books.length > 1 ? ` <i>· ${esc(ctx.books.find((b) => b.id === r.book_id)?.name)}</i>` : "";
  if (r.kind === "receivable") {
    return `🤝 ${esc(r.name)}: te debe <b>${formatMoney(p.remaining, r.currency)}</b>${p.pct ? ` (${p.pct}% devuelto)` : ""}${book}`;
  }
  const icon = r.kind === "credit" ? "💳" : "🏦";
  const cuota = r.installment ? `\n   Cuota: ${formatMoney(r.installment, r.currency)}` : "";
  return `${icon} ${esc(r.name)}: debes <b>${formatMoney(p.remaining, r.currency)}</b>${p.pct ? ` (${p.pct}% pagado)` : ""}${book}${cuota}`;
}

/** Nota después de abonar o prestar: cuánto falta. */
export function debtNoteText(r: DebtRow): string {
  const p = debtProgress(r);
  if (r.kind === "receivable") {
    return p.remaining > 0 ? `🤝 ${esc(r.name)} todavía te debe <b>${formatMoney(p.remaining, r.currency)}</b>` : `🎉 ${esc(r.name)} ya te pagó todo`;
  }
  return p.remaining > 0
    ? `🏦 Te falta <b>${formatMoney(p.remaining, r.currency)}</b> de ${esc(r.name)}${p.pct ? ` (${p.pct}% pagado)` : ""}`
    : `🎉 ¡${esc(r.name)} quedó pagada!`;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** /anio (REP-9) */
export function yearText(book: Book, r: YearReport): string {
  const cur = r.currency;
  const lines = [`📅 <b>${esc(book.name)} · ${r.year}</b>`, ""];
  if (!r.totals.count) return [...lines, "Todavía no hay registros este año."].join("\n");
  lines.push(
    `💰 Ingresos: <b>${formatMoney(r.totals.income, cur)}</b>`,
    `💸 Gastos: <b>${formatMoney(r.totals.expense + r.totals.untracked, cur)}</b>`,
    `${r.totals.balance >= 0 ? "🟢 Quedaron" : "🔴 Faltaron"}: <b>${formatMoney(Math.abs(r.totals.balance), cur)}</b>`,
    `<i>Promedio de gastos al mes: ${formatMoney(r.averages.expense + r.averages.untracked, cur)}</i>`,
  );
  if (r.topMonth) lines.push(`📈 Mes con más gasto: <b>${MONTHS[r.topMonth - 1]}</b> (${formatMoney(r.months[r.topMonth - 1].expense + r.months[r.topMonth - 1].untracked, cur)})`);
  if (r.categories.length) {
    lines.push("", "<b>Top 3 categorías</b>");
    r.categories.slice(0, 3).forEach((c, i) => lines.push(`${i + 1}. ${c.emoji} ${esc(c.name)} — ${formatMoney(c.total, cur)} (${c.pct}%)`));
  }
  return lines.join("\n");
}
