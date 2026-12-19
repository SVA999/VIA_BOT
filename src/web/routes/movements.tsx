/** Movimientos por año y mes, con filtros avanzados y exportación (spec 007). */
import { Hono, type Context } from "hono";
import { formatMoney } from "../../domain/money";
import { PAGE_SIZES } from "../../domain/pagination";
import type { Book, PersonContext, TxType } from "../../domain/types";
import { activeCategories } from "../../domain/types";
import type { TxFilter } from "../../services/ports";
import { filteredMovements } from "../../services/reports";
import { TxList, txLabel } from "../components/tx";
import { Disclosure, Empty, Icon, Layout, PageHeader, Pagination } from "../components/ui";
import { href, id, isYear, parseMoney, text, validDate } from "../forms";
import { chosenBook, pageCtx, registerSheet } from "../page";
import { BookChips } from "./home";
import type { WebEnv } from "../app";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const TYPES: Array<{ value: TxType; label: string }> = [
  { value: "expense", label: "Gastos" },
  { value: "income", label: "Ingresos" },
  { value: "transfer", label: "Movimientos entre cuentas" },
  { value: "adjust", label: "Ajustes de saldo" },
];

interface ParsedFilters {
  filter: TxFilter;
  /** parámetros de la URL actual (para paginar y exportar conservando filtros, MOV-5) */
  params: Record<string, string | number | undefined>;
  year: number;
  month: number | null; // null = año completo
  activeCount: number;
  invalid: string[];
}

/** Lee los filtros de la URL y los valida contra lo que la persona puede ver (MOV-9). */
function readFilters(c: Context<WebEnv>, ctx: PersonContext, book: Book, today: string): ParsedFilters {
  const q = (k: string) => c.req.query(k) ?? "";
  const invalid: string[] = [];
  let year = isYear(q("anio")) ? Number(q("anio")) : Number(today.slice(0, 4));
  let month: number | null = Number(today.slice(5, 7));
  const mes = q("mes");
  if (/^\d{4}-\d{2}$/.test(mes)) {
    year = Number(mes.slice(0, 4));
    month = Number(mes.slice(5, 7));
  } else if (mes === "todo") month = null;
  else if (/^\d{1,2}$/.test(mes) && Number(mes) >= 1 && Number(mes) <= 12) month = Number(mes);

  const mm = month ? String(month).padStart(2, "0") : null;
  const filter: TxFilter = {
    bookIds: [book.id],
    from: mm ? `${year}-${mm}-01` : `${year}-01-01`,
    to: mm ? `${year}-${mm}-31` : `${year}-12-31`,
  };
  const params: ParsedFilters["params"] = { libro: book.id, anio: year, mes: month ? String(month) : "todo" };
  let activeCount = 0;

  const tipo = q("tipo");
  if (tipo) {
    if (TYPES.some((t) => t.value === tipo)) { filter.types = [tipo as TxType]; params.tipo = tipo; activeCount++; } else invalid.push("tipo");
  }
  const cat = id(q("cat"));
  if (q("cat")) {
    if (cat && ctx.categories.some((x) => x.id === cat)) { filter.categoryId = cat; params.cat = cat; activeCount++; } else invalid.push("categoría");
  }
  const cuenta = id(q("cuenta"));
  if (q("cuenta")) {
    if (cuenta && ctx.accounts.some((a) => a.id === cuenta && a.book_id === book.id)) { filter.accountId = cuenta; params.cuenta = cuenta; activeCount++; } else invalid.push("cuenta");
  }
  const persona = id(q("persona"));
  if (q("persona")) {
    if (persona && (ctx.householdMembers[book.id] ?? []).includes(persona)) { filter.personId = persona; params.persona = persona; activeCount++; } else invalid.push("persona");
  }
  const texto = text(q("q"), 60);
  if (texto) { filter.q = texto; params.q = texto; activeCount++; }
  const min = q("min") ? parseMoney(q("min"), { allowZero: true }) : null;
  const max = q("max") ? parseMoney(q("max")) : null;
  if (q("min")) { if (min !== null) { filter.min = min; params.min = q("min"); activeCount++; } else invalid.push("monto mínimo"); }
  if (q("max")) { if (max !== null) { filter.max = max; params.max = q("max"); activeCount++; } else invalid.push("monto máximo"); }
  // Rango de fechas: reemplaza la pestaña del mes (MOV-3)
  const desde = q("desde") ? validDate(q("desde"), today) : null;
  const hasta = q("hasta") ? validDate(q("hasta"), today) : null;
  if (q("desde") && !desde) invalid.push("fecha desde");
  if (q("hasta") && !hasta) invalid.push("fecha hasta");
  if (desde || hasta) {
    filter.from = desde ?? "2000-01-01";
    filter.to = hasta ?? today;
    if (desde) params.desde = desde;
    if (hasta) params.hasta = hasta;
    activeCount++;
  }
  if (q("origen") === "programado") { filter.scheduled = true; params.origen = "programado"; activeCount++; }
  else if (q("origen")) invalid.push("origen");
  if (q("orden") === "monto") { filter.sort = "amount"; params.orden = "monto"; }
  return { filter, params, year, month, activeCount, invalid };
}

export function movementRoutes() {
  const r = new Hono<WebEnv>();

  r.get("/movimientos", async (c) => {
    const repos = c.get("app").repos;
    const p = await pageCtx(c);
    const { ctx, today } = p;
    const book = chosenBook(c, ctx);
    if (!book) return c.redirect("/");
    const f = readFilters(c, ctx, book, today);
    const [{ page, totals }, years, monthsWithData] = await Promise.all([
      filteredMovements(repos, f.filter, { page: c.req.query("pagina"), pageSize: PAGE_SIZES.movements }),
      repos.tx.years([book.id]),
      repos.tx.monthsWithData(book.id, f.year),
    ]);
    const yearOptions = Array.from(new Set([Number(today.slice(0, 4)), f.year, ...years])).sort((a, b) => b - a);
    const base = { libro: book.id, anio: f.year };
    const accounts = ctx.accounts.filter((a) => a.book_id === book.id);
    const members = (ctx.householdMembers[book.id] ?? []).map((pid) => ctx.people.find((x) => x.id === pid)).filter((x): x is NonNullable<typeof x> => Boolean(x));
    const flash = f.invalid.length ? { ...p.flash, err: `Se ignoró un filtro no válido: ${f.invalid.join(", ")}` } : p.flash;
    const periodLabel = f.filter.from && (f.params.desde || f.params.hasta) ? "Rango elegido" : f.month ? `${MONTHS[f.month - 1]} ${f.year}` : `Año ${f.year}`;

    return c.html(
      <Layout title="Movimientos" subtitle={`${book.name} · ${periodLabel}`} person={ctx.person} active="movimientos" flash={flash}
        registerSheet={await registerSheet(c, p, book, href("/movimientos", f.params))}>
        <PageHeader title="Movimientos" description={`${book.name} · ${periodLabel}`}>
          <a class="btn btn-sm" href={href("/export.csv", f.params)}><Icon name="download" class="icon-sm" /> Exportar</a>
        </PageHeader>
        <BookChips ctx={ctx} book={book} path="/movimientos" params={{ anio: f.year, mes: f.params.mes }} />

        <form method="get" action="/movimientos" class="year-select">
          <input type="hidden" name="libro" value={String(book.id)} />
          <input type="hidden" name="mes" value={String(f.params.mes)} />
          <label for="anio" class="label">Año</label>
          <select id="anio" name="anio" data-autosubmit>
            {yearOptions.map((y) => <option value={String(y)} selected={y === f.year}>{y}</option>)}
          </select>
          <noscript><button type="submit" class="btn btn-sm">Ver</button></noscript>
        </form>

        <nav class="tabs" aria-label="Mes">
          {MONTHS.map((m, i) => (
            <a class={`tab ${monthsWithData.includes(i + 1) ? "" : "tab--empty"}`} href={href("/movimientos", { ...base, mes: i + 1 })}
              aria-current={f.month === i + 1 && !f.params.desde && !f.params.hasta ? "page" : undefined}>{m}</a>
          ))}
          <a class="tab" href={href("/movimientos", { ...base, mes: "todo" })} aria-current={f.month === null ? "page" : undefined}>Año</a>
        </nav>

        <div class="totals-bar" aria-label="Totales del resultado">
          <div class="total-pill"><span>Ingresos</span><strong class="amount--pos">{formatMoney(totals.income, book.currency)}</strong></div>
          <div class="total-pill"><span>Gastos</span><strong class="amount--neg">{formatMoney(totals.expense, book.currency)}</strong></div>
          <div class="total-pill"><span>Neto</span><strong>{formatMoney(totals.income - totals.expense, book.currency)}</strong></div>
          {totals.adjustIn ? <div class="total-pill"><span>Ajuste a favor</span><strong>{formatMoney(totals.adjustIn, book.currency)}</strong></div> : null}
          <div class="total-pill"><span>Movimientos</span><strong>{totals.count}</strong></div>
        </div>

        <Disclosure title="Filtros" icon="sliders-horizontal" badge={f.activeCount} open={f.activeCount > 0}>
          <form method="get" action="/movimientos" class="form">
            <input type="hidden" name="libro" value={String(book.id)} />
            <input type="hidden" name="anio" value={String(f.year)} />
            <input type="hidden" name="mes" value={String(f.params.mes)} />
            <div class="form-grid">
              <div class="field"><label for="f-tipo">Tipo</label>
                <select id="f-tipo" name="tipo"><option value="">Todos</option>{TYPES.map((t) => <option value={t.value} selected={f.params.tipo === t.value}>{t.label}</option>)}</select></div>
              <div class="field"><label for="f-cat">Categoría</label>
                <select id="f-cat" name="cat"><option value="">Todas</option>{activeCategories(ctx).map((x) => <option value={String(x.id)} selected={f.params.cat === x.id}>{x.emoji} {x.name}</option>)}</select></div>
              <div class="field"><label for="f-cuenta">Cuenta</label>
                <select id="f-cuenta" name="cuenta"><option value="">Todas</option>{accounts.map((a) => <option value={String(a.id)} selected={f.params.cuenta === a.id}>{a.name}</option>)}</select></div>
              {members.length > 1 ? (
                <div class="field"><label for="f-persona">Persona</label>
                  <select id="f-persona" name="persona"><option value="">Todas</option>{members.map((m) => <option value={String(m.id)} selected={f.params.persona === m.id}>{m.name}</option>)}</select></div>
              ) : null}
              <div class="field span-2"><label for="f-q">Buscar en el detalle</label>
                <input id="f-q" name="q" type="search" value={String(f.params.q ?? "")} placeholder="Ej: d1, luz, gasolina" /></div>
              <div class="field"><label for="f-min">Monto mínimo</label><input id="f-min" name="min" inputmode="decimal" value={String(f.params.min ?? "")} /></div>
              <div class="field"><label for="f-max">Monto máximo</label><input id="f-max" name="max" inputmode="decimal" value={String(f.params.max ?? "")} /></div>
              <div class="field"><label for="f-desde">Desde</label><input id="f-desde" name="desde" type="date" max={today} value={String(f.params.desde ?? "")} />
                <span class="hint">Si eliges fechas, reemplazan el mes.</span></div>
              <div class="field"><label for="f-hasta">Hasta</label><input id="f-hasta" name="hasta" type="date" max={today} value={String(f.params.hasta ?? "")} /></div>
              <div class="field"><label for="f-origen">Origen</label>
                <select id="f-origen" name="origen"><option value="">Todos</option><option value="programado" selected={f.params.origen === "programado"}>Solo pagos fijos (programados)</option></select></div>
              <div class="field"><label for="f-orden">Ordenar por</label>
                <select id="f-orden" name="orden"><option value="">Fecha (reciente primero)</option><option value="monto" selected={f.params.orden === "monto"}>Monto (mayor primero)</option></select></div>
            </div>
            <div class="btn-row">
              <button type="submit" class="btn btn-action"><Icon name="search" /> Aplicar filtros</button>
              <a class="btn btn-ghost" href={href("/movimientos", { libro: book.id, anio: f.year, mes: f.params.mes })}><Icon name="filter-x" /> Limpiar</a>
            </div>
          </form>
        </Disclosure>

        <section class="card" aria-label="Lista de movimientos">
          {page.items.length ? (
            <>
              <TxList ctx={ctx} txs={page.items} showPerson={book.kind === "household"} />
              <Pagination page={page.page} pages={page.pages} total={page.total} noun="movimientos" hrefFor={(n) => href("/movimientos", { ...f.params, pagina: n })} />
            </>
          ) : (
            <Empty icon="receipt" title="No hay movimientos aquí" text={f.activeCount ? "Prueba quitando algún filtro." : "Registra uno con el botón Registrar o escribiéndole al bot."} />
          )}
        </section>
      </Layout>,
    );
  });

  /** CSV de TODOS los resultados filtrados (MOV-8), compatible con Excel en español. */
  r.get("/export.csv", async (c) => {
    const p = await pageCtx(c);
    const book = chosenBook(c, p.ctx);
    if (!book) return c.text("Libro no válido", 400);
    const f = readFilters(c, p.ctx, book, p.today);
    const txs = await c.get("app").repos.tx.list(f.filter, { limit: 10_000, offset: 0 });
    const name = (idv: number | null, list: Array<{ id: number; name: string }>) => list.find((x) => x.id === idv)?.name ?? "";
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const typeName: Record<TxType, string> = { expense: "Gasto", income: "Ingreso", transfer: "Movimiento", adjust: "Ajuste" };
    const rows = [
      ["Fecha", "Tipo", "Detalle", "Categoría", "Cuenta", "Hacia", "Persona", "Monto", "Moneda"].map(cell).join(";"),
      ...txs.reverse().map((t) =>
        [
          t.occurred_on, typeName[t.type], t.description, t.type === "transfer" ? txLabel(t, p.ctx).label : name(t.category_id, p.ctx.categories),
          name(t.account_id, p.ctx.accounts), name(t.to_account_id, p.ctx.accounts), name(t.person_id, p.ctx.people),
          String((t.type === "expense" ? -t.amount : t.amount) / 100).replace(".", ","), t.currency,
        ].map(cell).join(";"),
      ),
    ];
    const slug = book.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return new Response("\uFEFF" + rows.join("\r\n"), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="via-${slug}-${f.year}${f.month ? `-${String(f.month).padStart(2, "0")}` : ""}.csv"`,
        "cache-control": "no-store",
      },
    });
  });

  return r;
}
