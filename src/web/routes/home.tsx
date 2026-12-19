/** Resumen del mes: lo más importante en un vistazo (spec 005). */
import { Hono } from "hono";
import type { FC } from "hono/jsx";
import { addDays, monthFromKey, monthKey, monthRange, prettyDate } from "../../domain/dates";
import { formatMoney, formatShort } from "../../domain/money";
import { moneyOnHand, percentChange, type Summary } from "../../domain/summary";
import type { Book, PersonContext, Transaction } from "../../domain/types";
import { debtTotals } from "../../services/debts";
import { periodSummary } from "../../services/reports";
import { TxList } from "../components/tx";
import { Bar, Empty, Icon, Layout } from "../components/ui";
import { href, isMonthKey } from "../forms";
import { chosenBook, pageCtx, registerSheet } from "../page";
import type { WebEnv } from "../app";

export const BookChips: FC<{ ctx: PersonContext; book: Book; path: string; params?: Record<string, string | number | undefined> }> = ({ ctx, book, path, params = {} }) =>
  ctx.books.length > 1 ? (
    <nav class="chips" aria-label="Libro">
      {ctx.books.map((b) => (
        <a class="chip" href={href(path, { ...params, libro: b.id })} aria-current={b.id === book.id ? "true" : undefined}>
          <Icon name={b.kind === "household" ? "house" : "user"} class="icon-sm" /> {b.name}
        </a>
      ))}
    </nav>
  ) : null;

export const MonthNav: FC<{ path: string; book: Book; monthKey: string; today: string; params?: Record<string, string | number | undefined> }> = ({ path, book, monthKey: key, today, params = {} }) => {
  const range = monthFromKey(key);
  const prev = monthKey(monthRange(range.from, -1).from);
  const next = monthKey(monthRange(range.from, 1).from);
  return (
    <div class="period-nav">
      <a class="icon-btn" href={href(path, { ...params, libro: book.id, mes: prev })} aria-label="Mes anterior"><Icon name="chevron-left" /></a>
      <strong>{range.label}</strong>
      {next <= monthKey(today) ? (
        <a class="icon-btn" href={href(path, { ...params, libro: book.id, mes: next })} aria-label="Mes siguiente"><Icon name="chevron-right" /></a>
      ) : null}
    </div>
  );
};

/** Gastos por día (SVG accesible con título por barra). */
const DailyChart: FC<{ days: Array<{ day: string; total: number }>; currency: string }> = ({ days, currency }) => {
  const max = Math.max(1, ...days.map((d) => d.total));
  const w = days.length * 10;
  return (
    <svg class="chart" viewBox={`0 0 ${w} 64`} role="img" aria-label="Gastos por día del mes">
      {days.map((d, i) => {
        const h = d.total > 0 ? Math.max(2, (d.total / max) * 60) : 1.5;
        return (
          <rect class={d.total > 0 ? "c-day" : "c-zero"} x={i * 10 + 1.5} y={64 - h} width="7" height={h} rx="1.5">
            <title>{`${prettyDate(d.day)}: ${formatMoney(d.total, currency)}`}</title>
          </rect>
        );
      })}
    </svg>
  );
};

const Kpis: FC<{ s: Summary; prev: Summary; onHand: { total: number; otherCurrencies: string[] } }> = ({ s, prev, onHand }) => {
  const cur = s.currency;
  const change = percentChange(s.expense, prev.expense);
  return (
    <section class="kpis" aria-label="Totales del mes">
      <div class="kpi kpi--expense">
        <div class="kpi-label"><Icon name="trending-down" class="icon-sm" /> Gastos</div>
        <div class="kpi-value">{formatMoney(s.expense + s.untracked, cur)}</div>
        {change !== null ? (
          <div class="kpi-note">{Math.abs(change) < 3 ? "Parecido al mes pasado" : change > 0 ? `${change}% más que el mes pasado` : `${-change}% menos que el mes pasado`}</div>
        ) : null}
      </div>
      <div class="kpi kpi--income">
        <div class="kpi-label"><Icon name="trending-up" class="icon-sm" /> Ingresos</div>
        <div class="kpi-value">{formatMoney(s.income, cur)}</div>
      </div>
      <div class={`kpi kpi--balance ${s.balance < 0 ? "kpi--negative" : ""}`}>
        <div class="kpi-label"><Icon name="wallet" class="icon-sm" /> {s.balance >= 0 ? "Quedan" : "Faltan"}</div>
        <div class="kpi-value">{formatMoney(Math.abs(s.balance), cur)}</div>
        <div class="kpi-note">Ingresos menos gastos{s.debtPayments || s.lent ? ", abonos y préstamos" : ""}</div>
      </div>
      <div class={`kpi kpi--total ${onHand.total < 0 ? "kpi--negative" : ""}`}>
        <div class="kpi-label"><Icon name="piggy-bank" class="icon-sm" /> Tienen en total</div>
        <div class="kpi-value">{formatMoney(onHand.total, cur)}</div>
        <div class="kpi-note">Plata en todas las cuentas hoy{onHand.otherCurrencies.length ? ` · + cuentas en ${onHand.otherCurrencies.join(", ")}` : ""}</div>
      </div>
    </section>
  );
};

export function homeRoutes() {
  const r = new Hono<WebEnv>();

  r.get("/", async (c) => {
    const repos = c.get("app").repos;
    const p = await pageCtx(c);
    const { ctx, today } = p;
    const book = chosenBook(c, ctx);
    if (!book) return c.html(<Layout title="Resumen" person={ctx.person}><Empty title="Aún no tienes libros" text="Pide al administrador que te agregue a un hogar." /></Layout>);

    const key = isMonthKey(c.req.query("mes")) ? c.req.query("mes")! : monthKey(today);
    const range = monthFromKey(key);
    const prevRange = monthRange(range.from, -1);
    const [{ txs, summary: s }, { summary: prev }, balances, debts, loans] = await Promise.all([
      periodSummary(repos, ctx, book, range.from, range.to),
      periodSummary(repos, ctx, book, prevRange.from, prevRange.to),
      repos.accounts.balances(book.id),
      debtTotals(repos, { ...ctx, books: [book] }, "debt"),
      debtTotals(repos, { ...ctx, books: [book] }, "loan"),
    ]);
    const days: Array<{ day: string; total: number }> = [];
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.push({ day: d, total: 0 });
    for (const t of txs) if (t.type === "expense" && t.currency === book.currency) days.find((x) => x.day === t.occurred_on)!.total += t.amount;
    const cur = s.currency;
    const back = href("/", { libro: book.id, mes: key });

    return c.html(
      <Layout title="Resumen" subtitle={`${book.name} · ${range.label}`} person={ctx.person} active="inicio" flash={p.flash} registerSheet={await registerSheet(c, p, book, back)}>
        <h1 class="sr-only">Resumen de {book.name}</h1>
        <BookChips ctx={ctx} book={book} path="/" params={{ mes: key }} />
        <MonthNav path="/" book={book} monthKey={key} today={today} />
        <Kpis s={s} prev={prev} onHand={moneyOnHand(balances, book.currency)} />

        {s.debtPayments || s.lent || s.repaid || s.borrowed || s.cardPayments || s.untracked || s.adjustIn ? (
          <div class="card flows" aria-label="Otros movimientos del mes">
            {s.debtPayments ? <span><Icon name="landmark" class="icon-sm" /> Abonos a deudas: {formatMoney(s.debtPayments, cur)}</span> : null}
            {s.cardPayments ? <span><Icon name="credit-card" class="icon-sm" /> Pagos de tarjeta: {formatMoney(s.cardPayments, cur)}</span> : null}
            {s.lent ? <span><Icon name="hand-coins" class="icon-sm" /> Prestaste: {formatMoney(s.lent, cur)}</span> : null}
            {s.repaid ? <span><Icon name="arrow-down-left" class="icon-sm" /> Te devolvieron: {formatMoney(s.repaid, cur)}</span> : null}
            {s.borrowed ? <span><Icon name="banknote" class="icon-sm" /> Te prestaron: {formatMoney(s.borrowed, cur)}</span> : null}
            {s.untracked ? <span><Icon name="scale" class="icon-sm" /> Sin registrar: {formatMoney(s.untracked, cur)}</span> : null}
            {s.adjustIn ? <span><Icon name="scale" class="icon-sm" /> Ajuste a favor: {formatMoney(s.adjustIn, cur)}</span> : null}
          </div>
        ) : null}

        <div class="split">
          <section class="card" aria-labelledby="h-cats">
            <div class="card-head">
              <h2 id="h-cats"><Icon name="tag" /> ¿En qué se fue la plata?</h2>
              <a href={href("/reportes", { libro: book.id })}>Reportes <Icon name="chevron-right" class="icon-sm" /></a>
            </div>
            {s.byCategory.length ? (
              <ul class="rows">
                {s.byCategory.slice(0, 8).map((cat) => (
                  <li>
                    <a class="row row-link" href={href("/movimientos", { libro: book.id, mes: key, cat: cat.categoryId ?? undefined })}>
                      <span class="row-name"><span class="emoji" aria-hidden="true">{cat.emoji}</span><span>{cat.name}</span></span>
                      <span class="amount">{formatMoney(cat.total, cur)} <span class="muted small">{cat.pct}%</span></span>
                      <Bar pct={cat.pct} tone="expense" label={`${cat.name}: ${cat.pct}% de los gastos`} />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon="receipt" title="Aún no hay gastos este mes" text="Registra el primero con el botón Registrar o escribiéndole al bot." />
            )}
          </section>

          <div>
            {book.kind === "household" && s.byPerson.length > 1 ? (
              <section class="card" aria-labelledby="h-people">
                <div class="card-head"><h2 id="h-people"><Icon name="users" /> ¿Quién gastó?</h2></div>
                <ul class="rows">
                  {s.byPerson.map((x) => (
                    <li class="row">
                      <span class="row-name">{x.name}</span>
                      <span class="amount">{formatMoney(x.total, cur)}</span>
                      <Bar pct={x.pct} label={`${x.name}: ${x.pct}%`} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section class="card" aria-labelledby="h-bal">
              <div class="card-head"><h2 id="h-bal"><Icon name="wallet" /> Saldos</h2></div>
              {balances.length ? (
                <ul class="rows">
                  {balances.map(({ account, balance }) => (
                    <li class="row">
                      <span class="row-name">{account.name} {account.kind === "credit" ? <span class="tag">tarjeta</span> : null}</span>
                      <span class={`amount ${balance < 0 ? "amount--neg" : ""}`}>{formatMoney(balance, account.currency)}</span>
                      <details class="span-2">
                        <summary class="small muted">¿No cuadra? Ajustar</summary>
                        <form method="post" action={`/cuentas/${account.id}/ajustar`} class="btn-row">
                          <label class="sr-only" for={`real-${account.id}`}>Saldo real de {account.name}</label>
                          <input id={`real-${account.id}`} name="real" inputmode="decimal" required placeholder="¿Cuánto hay de verdad?" />
                          <button type="submit" class="btn btn-sm" data-loading="Ajustando…">Ajustar</button>
                        </form>
                      </details>
                    </li>
                  ))}
                </ul>
              ) : <Empty icon="wallet" title="Sin cuentas" text="El administrador puede agregarlas en Administrar." />}
            </section>

            <div class="split">
              <a class="card" href="/deudas">
                <div class="kpi-label"><Icon name="landmark" class="icon-sm" /> Debes</div>
                <div class="kpi-value amount--debt">{formatShort(debts.remaining)}</div>
                <div class="kpi-note">{debts.count ? `${debts.count} deuda${debts.count === 1 ? "" : "s"}` : "Sin deudas"}</div>
              </a>
              <a class="card" href="/prestamos">
                <div class="kpi-label"><Icon name="hand-coins" class="icon-sm" /> Te deben</div>
                <div class="kpi-value amount--loan">{formatShort(loans.remaining)}</div>
                <div class="kpi-note">{loans.count ? `${loans.count} préstamo${loans.count === 1 ? "" : "s"}` : "Nadie te debe"}</div>
              </a>
            </div>
          </div>
        </div>

        <section class="card" aria-labelledby="h-days">
          <div class="card-head"><h2 id="h-days"><Icon name="calendar" /> Gastos por día</h2></div>
          <DailyChart days={days} currency={cur} />
        </section>

        <section class="card" aria-labelledby="h-last">
          <div class="card-head">
            <h2 id="h-last"><Icon name="receipt" /> Últimos movimientos</h2>
            <a href={href("/movimientos", { libro: book.id, mes: key })}>Ver todos <Icon name="chevron-right" class="icon-sm" /></a>
          </div>
          {txs.length ? <TxList ctx={ctx} txs={txs.slice(0, 6) as Transaction[]} showPerson={book.kind === "household"} /> : <Empty title="Sin movimientos este mes" />}
        </section>
      </Layout>,
    );
  });

  return r;
}
