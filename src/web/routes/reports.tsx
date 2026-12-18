/** Reportes del año (spec 008): la vista que reemplaza revisar hoja por hoja el Excel. */
import { Hono } from "hono";
import type { FC } from "hono/jsx";
import { formatMoney, formatShort } from "../../domain/money";
import { percentChange, type YearReport } from "../../domain/summary";
import { yearReportFor } from "../../services/reports";
import { Bar, Empty, Icon, Layout, PageHeader } from "../components/ui";
import { href, isYear } from "../forms";
import { chosenBook, pageCtx, registerSheet } from "../page";
import { BookChips } from "./home";
import type { WebEnv } from "../app";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MONTHS_LONG = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Barras de ingresos vs gastos por mes (REP-3). La tabla "Mes a mes" es su equivalente accesible. */
const YearChart: FC<{ r: YearReport }> = ({ r }) => {
  const spent = (m: YearReport["months"][number]) => m.expense + m.untracked; // gastos + no registrado, igual que el Resumen
  const max = Math.max(1, ...r.months.flatMap((m) => [m.income, spent(m)]));
  const H = 120;
  return (
    <figure>
      <svg class="chart" viewBox="0 0 360 140" role="img" aria-labelledby="chart-title chart-desc">
        <title id="chart-title">Ingresos y gastos por mes de {r.year}</title>
        <desc id="chart-desc">Barras verdes: ingresos. Barras rojas: gastos. Los valores exactos están en la tabla Mes a mes.</desc>
        <line class="c-axis" x1="0" y1={H} x2="360" y2={H} />
        {r.months.map((m, i) => {
          const x = i * 30 + 4;
          const hi = (m.income / max) * (H - 4);
          const he = (spent(m) / max) * (H - 4);
          return (
            <g>
              <rect class="c-income" x={x} y={H - hi} width="10" height={hi} rx="2"><title>{`${MONTHS[i]}: ingresos ${formatMoney(m.income, r.currency)}`}</title></rect>
              <rect class="c-expense" x={x + 11} y={H - he} width="10" height={he} rx="2"><title>{`${MONTHS[i]}: gastos ${formatMoney(spent(m), r.currency)}`}</title></rect>
              <text x={x + 11} y={H + 13} text-anchor="middle">{MONTHS[i]}</text>
            </g>
          );
        })}
      </svg>
      <figcaption class="legend"><span><i class="l-income"></i>Ingresos</span><span><i class="l-expense"></i>Gastos</span></figcaption>
    </figure>
  );
};

const Delta: FC<{ current: number; previous: number; label: string; currency: string }> = ({ current, previous, label, currency }) => {
  const d = percentChange(current, previous);
  return (
    <div class="total-pill">
      <span>{label}</span>
      <strong>{formatMoney(previous, currency)}</strong>
      {d !== null ? (
        <span class={d > 0 ? "amount--neg" : "amount--pos"}>
          <Icon name={d > 0 ? "trending-up" : "trending-down"} class="icon-sm" /> {d > 0 ? `${d}% más ahora` : `${-d}% menos ahora`}
        </span>
      ) : <span>Sin datos para comparar</span>}
    </div>
  );
};

export function reportRoutes() {
  const r = new Hono<WebEnv>();

  r.get("/reportes", async (c) => {
    const repos = c.get("app").repos;
    const p = await pageCtx(c);
    const { ctx, today } = p;
    const book = chosenBook(c, ctx);
    if (!book) return c.redirect("/");
    const thisYear = Number(today.slice(0, 4));
    const year = isYear(c.req.query("anio")) ? Number(c.req.query("anio")) : thisYear;
    const [report, lastYear, years] = await Promise.all([
      yearReportFor(repos, ctx, book, year),
      yearReportFor(repos, ctx, book, year - 1),
      repos.tx.years([book.id]),
    ]);
    const yearOptions = Array.from(new Set([thisYear, year, ...years])).sort((a, b) => b - a);
    const cur = report.currency;
    // Comparación (REP-7): el mes actual si es este año; si no, diciembre
    const m = year === thisYear ? Number(today.slice(5, 7)) : 12;
    const spentIn = (row: YearReport["months"][number]) => row.expense + row.untracked;
    const current = spentIn(report.months[m - 1]);
    const prevMonth = m > 1 ? spentIn(report.months[m - 2]) : spentIn(lastYear.months[11]);
    const sameLastYear = spentIn(lastYear.months[m - 1]);
    const matrix = report.categories.slice(0, 8);
    const peopleShown = book.kind === "household" && report.byPerson.length > 1;

    return c.html(
      <Layout title="Reportes" subtitle={`${book.name} · ${year}`} person={ctx.person} active="reportes" flash={p.flash}
        registerSheet={await registerSheet(c, p, book, href("/reportes", { libro: book.id, anio: year }))}>
        <PageHeader title={`Reporte ${year}`} description={book.name}>
          <a class="btn btn-sm" href={href("/reportes.csv", { libro: book.id, anio: year })}><Icon name="download" class="icon-sm" /> Exportar</a>
        </PageHeader>
        <BookChips ctx={ctx} book={book} path="/reportes" params={{ anio: year }} />
        <form method="get" action="/reportes" class="year-select">
          <input type="hidden" name="libro" value={String(book.id)} />
          <label for="anio" class="label">Año</label>
          <select id="anio" name="anio" data-autosubmit>{yearOptions.map((y) => <option value={String(y)} selected={y === year}>{y}</option>)}</select>
          <noscript><button type="submit" class="btn btn-sm">Ver</button></noscript>
        </form>

        {!report.totals.count ? (
          <div class="card"><Empty icon="chart-column" title={`No hay registros en ${year}`} text="Cuando registren gastos e ingresos, aquí verán el año completo." /></div>
        ) : (
          <>
            <section class="kpis" aria-label="Totales del año">
              <div class="kpi kpi--income"><div class="kpi-label"><Icon name="trending-up" class="icon-sm" /> Ingresos</div><div class="kpi-value">{formatMoney(report.totals.income, cur)}</div><div class="kpi-note">Promedio {formatShort(report.averages.income, cur)} al mes</div></div>
              <div class="kpi kpi--expense"><div class="kpi-label"><Icon name="trending-down" class="icon-sm" /> Gastos</div><div class="kpi-value">{formatMoney(report.totals.expense + report.totals.untracked, cur)}</div><div class="kpi-note">Promedio {formatShort(report.averages.expense + report.averages.untracked, cur)} al mes{report.totals.untracked ? " · incluye lo no registrado" : ""}</div></div>
              <div class={`kpi kpi--balance ${report.totals.balance < 0 ? "kpi--negative" : ""}`}><div class="kpi-label"><Icon name="wallet" class="icon-sm" /> {report.totals.balance >= 0 ? "Quedaron" : "Faltaron"}</div><div class="kpi-value">{formatMoney(Math.abs(report.totals.balance), cur)}</div>
                {report.topMonth ? <div class="kpi-note">Mes con más gasto: {MONTHS_LONG[report.topMonth - 1]}</div> : null}</div>
            </section>

            <section class="card" aria-labelledby="h-chart">
              <div class="card-head"><h2 id="h-chart"><Icon name="chart-column" /> Ingresos y gastos por mes</h2></div>
              <YearChart r={report} />
            </section>

            <section class="card" aria-labelledby="h-compare">
              <div class="card-head"><h2 id="h-compare"><Icon name="scale" /> Gastos de {MONTHS_LONG[m - 1]}: {formatMoney(current, cur)}</h2></div>
              <div class="totals-bar">
                <Delta current={current} previous={prevMonth} label="Mes anterior" currency={cur} />
                <Delta current={current} previous={sameLastYear} label={`${MONTHS_LONG[m - 1]} de ${year - 1}`} currency={cur} />
              </div>
            </section>

            <section class="card" aria-labelledby="h-months">
              <div class="card-head"><h2 id="h-months"><Icon name="calendar" /> Mes a mes</h2></div>
              <div class="table-scroll">
                <table class="table">
                  <thead><tr><th scope="col">Mes</th><th class="num" scope="col">Ingresos</th><th class="num" scope="col">Gastos</th><th class="num" scope="col">Abonos</th><th class="num" scope="col">Prestado</th><th class="num" scope="col">Devuelto</th><th class="num" scope="col">Quedan</th></tr></thead>
                  <tbody>
                    {report.months.map((row) => (
                      <tr>
                        <th scope="row"><a href={href("/movimientos", { libro: book.id, anio: year, mes: row.month })}>{MONTHS[row.month - 1]}</a></th>
                        <td class="num">{formatMoney(row.income, cur)}</td><td class="num">{formatMoney(row.expense + row.untracked, cur)}</td>
                        <td class="num">{formatMoney(row.debtPayments, cur)}</td><td class="num">{formatMoney(row.lent, cur)}</td><td class="num">{formatMoney(row.repaid, cur)}</td>
                        <td class={`num ${row.balance < 0 ? "amount--neg" : ""}`}>{formatMoney(row.balance, cur)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td>Total</td><td class="num">{formatMoney(report.totals.income, cur)}</td><td class="num">{formatMoney(report.totals.expense + report.totals.untracked, cur)}</td><td class="num">{formatMoney(report.totals.debtPayments, cur)}</td><td class="num">{formatMoney(report.totals.lent, cur)}</td><td class="num">{formatMoney(report.totals.repaid, cur)}</td><td class="num">{formatMoney(report.totals.balance, cur)}</td></tr>
                    <tr><td>Promedio</td><td class="num">{formatMoney(report.averages.income, cur)}</td><td class="num">{formatMoney(report.averages.expense + report.averages.untracked, cur)}</td><td class="num">{formatMoney(report.averages.debtPayments, cur)}</td><td class="num">{formatMoney(report.averages.lent, cur)}</td><td class="num">{formatMoney(report.averages.repaid, cur)}</td><td class="num">{formatMoney(report.averages.balance, cur)}</td></tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <div class="split">
              <section class="card" aria-labelledby="h-cats">
                <div class="card-head"><h2 id="h-cats"><Icon name="tag" /> ¿En qué se fue la plata?</h2></div>
                <ul class="rows">
                  {report.categories.map((cat) => (
                    <li>
                      <a class="row row-link" href={href("/movimientos", { libro: book.id, anio: year, mes: "todo", cat: cat.categoryId ?? undefined })}>
                        <span class="row-name"><span class="emoji" aria-hidden="true">{cat.emoji}</span><span>{cat.name}</span></span>
                        <span class="amount">{formatMoney(cat.total, cur)} <span class="muted small">{cat.pct}%</span></span>
                        <Bar pct={cat.pct} tone="expense" label={`${cat.name}: ${cat.pct}% del año`} />
                        <span class="small muted">Promedio {formatShort(cat.avg, cur)} al mes</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
              <div>
                <section class="card" aria-labelledby="h-acc">
                  <div class="card-head"><h2 id="h-acc"><Icon name="wallet" /> Por cuenta</h2></div>
                  <table class="table"><thead><tr><th scope="col">Cuenta</th><th class="num" scope="col">Entró</th><th class="num" scope="col">Salió</th></tr></thead>
                    <tbody>{report.byAccount.map((a) => <tr><th scope="row">{a.name}</th><td class="num amount--pos">{formatMoney(a.in, cur)}</td><td class="num amount--neg">{formatMoney(a.out, cur)}</td></tr>)}</tbody></table>
                </section>
                {peopleShown ? (
                  <section class="card" aria-labelledby="h-ppl">
                    <div class="card-head"><h2 id="h-ppl"><Icon name="users" /> Por persona</h2></div>
                    <ul class="rows">{report.byPerson.map((x) => <li class="row"><span class="row-name">{x.name}</span><span class="amount">{formatMoney(x.total, cur)}</span><Bar pct={x.pct} label={`${x.name}: ${x.pct}%`} /></li>)}</ul>
                  </section>
                ) : null}
              </div>
            </div>

            {matrix.length ? (
              <section class="card" aria-labelledby="h-matrix">
                <div class="card-head"><h2 id="h-matrix"><Icon name="sliders-horizontal" /> Categorías mes a mes</h2></div>
                <div class="table-scroll">
                  <table class="table">
                    <thead><tr><th scope="col">Categoría</th>{MONTHS.map((mn) => <th class="num" scope="col">{mn}</th>)}</tr></thead>
                    <tbody>{matrix.map((cat) => <tr><th scope="row" class="nowrap">{cat.emoji} {cat.name}</th>{cat.monthly.map((v) => <td class="num">{v ? formatShort(v, cur) : "—"}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              </section>
            ) : null}
          </>
        )}
      </Layout>,
    );
  });

  /** CSV del reporte anual (REP-8). */
  r.get("/reportes.csv", async (c) => {
    const p = await pageCtx(c);
    const book = chosenBook(c, p.ctx);
    if (!book) return c.text("Libro no válido", 400);
    const year = isYear(c.req.query("anio")) ? Number(c.req.query("anio")) : Number(p.today.slice(0, 4));
    const rep = await yearReportFor(c.get("app").repos, p.ctx, book, year);
    const n = (v: number) => String(v / 100).replace(".", ",");
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [
      ["Mes", "Ingresos", "Gastos", "Sin registrar", "Abonos a deudas", "Prestado", "Devuelto", "Quedan"].map(cell).join(";"),
      ...rep.months.map((m) => [MONTHS_LONG[m.month - 1], n(m.income), n(m.expense), n(m.untracked), n(m.debtPayments), n(m.lent), n(m.repaid), n(m.balance)].map(cell).join(";")),
      "",
      ["Categoría", "Total", "%", "Promedio mensual", ...MONTHS].map(cell).join(";"),
      ...rep.categories.map((c2) => [c2.name, n(c2.total), c2.pct, n(c2.avg), ...c2.monthly.map(n)].map(cell).join(";")),
    ];
    return new Response("\uFEFF" + rows.join("\r\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="via-reporte-${year}.csv"`, "cache-control": "no-store" },
    });
  });

  return r;
}
