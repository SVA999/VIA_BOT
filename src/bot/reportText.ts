import type { Book, PersonContext } from "../types";
import type { Keyboard } from "../telegram";
import { accountBalances, bookSummary, compareText } from "../reports";
import { formatMoney } from "../util/money";
import { dayRange, monthRange, prettyDate, weekRange, type Range } from "../util/dates";
import { esc } from "../util/text";

export type Period = "d" | "w" | "m";

const PERIOD_NAMES: Record<Period, { prev: string; fn: (today: string, offset: number) => Range }> = {
  d: { prev: "ayer", fn: dayRange },
  w: { prev: "la semana pasada", fn: weekRange },
  m: { prev: "el mes pasado", fn: monthRange },
};

function bar(pct: number, width = 10): string {
  const filled = Math.max(pct > 0 ? 1 : 0, Math.round((pct / 100) * width));
  return "▓".repeat(filled) + "░".repeat(width - filled);
}

export async function periodReport(
  db: D1Database,
  ctx: PersonContext,
  book: Book,
  period: Period,
  offset: number,
  today: string,
): Promise<{ text: string; keyboard: Keyboard }> {
  const { fn, prev } = PERIOD_NAMES[period];
  const range = fn(today, offset);
  const prevRange = fn(today, offset - 1);
  const [{ txs, summary: s }, { summary: p }] = await Promise.all([
    bookSummary(db, book, ctx.categories, ctx.people, range.from, range.to, ctx.accounts),
    bookSummary(db, book, ctx.categories, ctx.people, prevRange.from, prevRange.to, ctx.accounts),
  ]);

  const lines: string[] = [];
  const rangeText = range.from === range.to ? prettyDate(range.from) : `${prettyDate(range.from)} – ${prettyDate(range.to)}`;
  lines.push(`📊 <b>${esc(book.name)}</b> · ${esc(range.label)}`);
  if (period !== "m") lines.push(`<i>${rangeText}</i>`);
  lines.push("");

  if (s.count === 0) {
    lines.push("No hay registros en este periodo.");
    lines.push("Escribe un gasto así: <code>45000 mercado</code>");
  } else {
    lines.push(`💸 Gastos: <b>${formatMoney(s.expense, s.currency)}</b>`);
    if (s.income > 0) lines.push(`💰 Ingresos: <b>${formatMoney(s.income, s.currency)}</b>`);
    if (s.untracked > 0) lines.push(`⚠️ Sin registrar: ${formatMoney(s.untracked, s.currency)}`);
    if (s.debtPayments > 0) lines.push(`🏦 Abonos a deudas: ${formatMoney(s.debtPayments, s.currency)}`);
    if (s.cardPayments > 0) lines.push(`💳 Pagos de tarjeta: ${formatMoney(s.cardPayments, s.currency)}`);
    if (s.lent > 0) lines.push(`🤝 Prestaste: ${formatMoney(s.lent, s.currency)}`);
    if (s.repaid > 0) lines.push(`↩️ Te devolvieron: ${formatMoney(s.repaid, s.currency)}`);
    if (s.borrowed > 0) lines.push(`🏦 Te prestaron: ${formatMoney(s.borrowed, s.currency)}`);
    if (s.income > 0 || s.repaid > 0) {
      const ok = s.balance >= 0;
      lines.push(`${ok ? "🟢 Quedan" : "🔴 Faltan"}: <b>${formatMoney(Math.abs(s.balance), s.currency)}</b>`);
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
      const top = s.byCategory.slice(0, 8);
      for (const c of top) {
        lines.push(`${c.emoji || "•"} ${esc(c.name)} — <b>${formatMoney(c.total, s.currency)}</b> (${c.pct}%)`);
        lines.push(`<code>${bar(c.pct)}</code>`);
      }
      const rest = s.byCategory.slice(8);
      if (rest.length) {
        const restTotal = rest.reduce((a, c) => a + c.total, 0);
        lines.push(`📦 Otras ${rest.length} — ${formatMoney(restTotal, s.currency)}`);
      }
    }

    if (book.kind === "household" && s.byPerson.length > 1) {
      lines.push("", "<b>¿Quién gastó?</b>");
      lines.push(s.byPerson.map((x) => `${esc(x.name)} ${formatMoney(x.total, s.currency)} (${x.pct}%)`).join(" · "));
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

export async function balancesReport(db: D1Database, ctx: PersonContext, book: Book): Promise<{ text: string; keyboard: Keyboard }> {
  const balances = await accountBalances(db, book.id);
  const lines = [`💳 <b>Saldos · ${esc(book.name)}</b>`, ""];
  const byCurrency = new Map<string, number>();
  for (const { account: a, balance } of balances) {
    const label = a.kind === "debt" ? " <i>(deuda)</i>" : a.kind === "receivable" ? " <i>(me deben)</i>" : a.kind === "savings" ? " <i>(ahorro)</i>" : "";
    lines.push(`${a.name}${label}: <b>${formatMoney(balance, a.currency)}</b>`);
    // Las deudas se guardan con saldo negativo, así que el total ya es el patrimonio neto.
    byCurrency.set(a.currency, (byCurrency.get(a.currency) ?? 0) + balance);
  }
  if (!balances.length) lines.push("No hay cuentas en este libro.");
  if (balances.length > 1) {
    lines.push("━━━━━━━━━━");
    for (const [cur, total] of byCurrency) lines.push(`Total ${cur}: <b>${formatMoney(total, cur)}</b>`);
  }
  lines.push("", "<i>¿No cuadra? Ajusta con</i> <code>/saldo nequi 85000</code>", "<i>Deudas y préstamos:</i> /deudas");
  const keyboard: Keyboard =
    ctx.books.length > 1
      ? [ctx.books.map((b) => ({ text: `${b.id === book.id ? "• " : ""}${b.name}`, callback_data: `s:${b.id}` }))]
      : [];
  return { text: lines.join("\n"), keyboard };
}

export const HELP_TEXT = `👋 <b>Así se usa</b>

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

<b>Deudas y préstamos</b>
Registrar una deuda: <code>/deuda Moto 6000000 debo 4500000 cuota 250000</code>
Abonar: <code>abono Moto 250000 nu</code>
Prestar: <code>presté 100000 a Pedro nequi</code>
Te pagaron: <code>Pedro me pagó 50000 nequi</code>
Te prestaron: <code>me prestaron 500000 Juan nequi</code>
Ver todo: /deudas

<b>Ver cómo vamos</b>
/hoy · /semana · /mes · /saldos
/ultimos — corregir o borrar
/panel — abrir el panel con gráficas

Después de cada registro puedes tocar <b>↩️ Deshacer</b> o <b>✏️ Corregir</b>.`;
