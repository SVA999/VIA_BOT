/** Deudas (spec 003) y Préstamos (spec 004): páginas separadas con la misma estructura. */
import { Hono, type Context } from "hono";
import type { FC } from "hono/jsx";
import { formatMoney } from "../../domain/money";
import { prettyDate } from "../../domain/dates";
import { PAGE_SIZES } from "../../domain/pagination";
import { isSpendable, type PersonContext } from "../../domain/types";
import { createDebt, debtTotals, lend, listDebts, moveDebt, updateDebt, type DebtAction, type DebtView } from "../../services/debts";
import { Bar, Disclosure, Empty, Icon, Layout, PageHeader, Pagination } from "../components/ui";
import { href, id, parseMoney, text, validDate, withFlash } from "../forms";
import { pageCtx, registerSheet } from "../page";
import { defaultBook } from "../../services/context";
import type { WebEnv } from "../app";

type Which = "debt" | "loan";
const PATH: Record<Which, string> = { debt: "/deudas", loan: "/prestamos" };

const MoneySelect: FC<{ ctx: PersonContext; bookId: number; idAttr: string }> = ({ ctx, bookId, idAttr }) => (
  <select id={idAttr} name="account_id" required>
    <option value="">Elige la cuenta</option>
    {ctx.accounts.filter((a) => a.book_id === bookId && isSpendable(a)).map((a) => <option value={String(a.id)}>{a.name}</option>)}
  </select>
);

const MoveForm: FC<{ ctx: PersonContext; row: DebtView; action: DebtAction; today: string; label: string; accountLabel: string; amount?: number | null }> = ({
  ctx, row, action, today, label, accountLabel, amount,
}) => (
  <form method="post" action={`/deudas/${row.id}/mover`} class="form">
    <input type="hidden" name="action" value={action} />
    <div class="form-grid">
      <div class="field"><label for={`amt-${action}-${row.id}`}>Monto</label>
        <input id={`amt-${action}-${row.id}`} name="amount" inputmode="decimal" required value={amount ? String(amount / 100) : ""} data-money />
        <output class="money-preview"></output></div>
      <div class="field"><label for={`acc-${action}-${row.id}`}>{accountLabel}</label><MoneySelect ctx={ctx} bookId={row.book_id} idAttr={`acc-${action}-${row.id}`} /></div>
      <div class="field"><label for={`date-${action}-${row.id}`}>Fecha</label><input id={`date-${action}-${row.id}`} type="date" name="occurred_on" max={today} value={today} required /></div>
    </div>
    <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> {label}</button>
  </form>
);

const EditForm: FC<{ row: DebtView }> = ({ row }) => {
  const loan = row.kind === "receivable";
  return (
    <form method="post" action={`/deudas/${row.id}`} class="form">
      <div class="form-grid">
        <div class="field"><label for={`n-${row.id}`}>Nombre</label><input id={`n-${row.id}`} name="name" value={row.name} required maxlength={60} /></div>
        <div class="field"><label for={`cp-${row.id}`}>{loan ? "¿Quién te debe?" : "¿A quién le debes?"}</label><input id={`cp-${row.id}`} name="counterparty" value={row.counterparty} maxlength={60} /></div>
        <div class="field"><label for={`p-${row.id}`}>Monto original</label><input id={`p-${row.id}`} name="principal" inputmode="decimal" value={row.principal ? String(row.principal / 100) : ""} />
          <span class="hint">Sirve para mostrar cuánto se ha pagado.</span></div>
        {!loan ? <div class="field"><label for={`i-${row.id}`}>Cuota</label><input id={`i-${row.id}`} name="installment" inputmode="decimal" value={row.installment ? String(row.installment / 100) : ""} /></div> : null}
        <div class="field span-2"><label for={`no-${row.id}`}>Notas</label><input id={`no-${row.id}`} name="notes" value={row.notes} maxlength={300} /></div>
      </div>
      <label class="check"><input type="checkbox" name="closed" checked={!row.active} /> {loan ? "Ya me pagó todo (pasa a Pagados)" : "Ya está pagada (pasa a Pagadas)"}</label>
      <button type="submit" class="btn" data-loading="Guardando…"><Icon name="check" /> Guardar cambios</button>
    </form>
  );
};

const DebtCard: FC<{ ctx: PersonContext; row: DebtView; today: string }> = ({ ctx, row, today }) => {
  const loan = row.kind === "receivable";
  const p = row.progress;
  const book = ctx.books.find((b) => b.id === row.book_id);
  const days = row.last_on ? Math.round((Date.parse(today) - Date.parse(row.last_on)) / 86_400_000) : null;
  return (
    <article class="card debt-card" aria-labelledby={`debt-${row.id}`}>
      <div class="btn-row">
        <Icon name={loan ? "hand-coins" : row.kind === "credit" ? "credit-card" : "landmark"} />
        <h2 id={`debt-${row.id}`}>{row.name}</h2>
        <span class={`tag ${loan ? "tag--loan" : "tag--debt"}`}>{loan ? "te debe" : row.kind === "credit" ? "tarjeta" : "deuda"}</span>
        {p.remaining === 0 ? <span class="tag tag--ok"><Icon name="check" class="icon-sm" /> Al día</span> : null}
        {ctx.books.length > 1 ? <span class="tag">{book?.name}</span> : null}
      </div>
      {row.counterparty && row.counterparty.toLowerCase() !== row.name.toLowerCase() ? <p class="muted small">{loan ? "Te debe" : "Le debes a"}: {row.counterparty}</p> : null}
      <div class="debt-figures">
        <div class="debt-main"><span>{loan ? "Te debe" : "Debes"}</span><strong class={loan ? "amount--loan" : "amount--debt"}>{formatMoney(p.remaining, row.currency)}</strong></div>
        <div><span>{loan ? "Te ha devuelto" : "Has pagado"}</span><strong>{formatMoney(p.done, row.currency)}</strong></div>
        <div><span>Monto original</span><strong>{formatMoney(p.original, row.currency)}</strong></div>
        <div><span>{!loan && row.installment ? "Cuota" : "Último movimiento"}</span><strong>{!loan && row.installment ? formatMoney(row.installment, row.currency) : row.last_on ? `${prettyDate(row.last_on)}${days ? ` (hace ${days} d)` : ""}` : "—"}</strong></div>
      </div>
      <Bar pct={p.pct} tone={loan ? "loan" : "debt"} large label={`${p.pct}% ${loan ? "devuelto" : "pagado"}`} />
      <p class="small muted">{p.pct}% {loan ? "devuelto" : "pagado"}</p>
      {row.notes ? <p class="small">{row.notes}</p> : null}
      {row.active && p.remaining > 0 ? (
        loan ? (
          <>
            <Disclosure title="Registrar que me pagó" icon="arrow-down-left" open><MoveForm ctx={ctx} row={row} action="pago" today={today} label="Registrar pago" accountLabel="¿A qué cuenta entró?" /></Disclosure>
            <Disclosure title="Prestarle más" icon="hand-coins"><MoveForm ctx={ctx} row={row} action="prestar" today={today} label="Registrar préstamo" accountLabel="¿De qué cuenta salió?" /></Disclosure>
          </>
        ) : (
          <>
            <Disclosure title="Abonar" icon="banknote" open><MoveForm ctx={ctx} row={row} action="abono" today={today} label="Registrar abono" accountLabel="¿De qué cuenta salió?" amount={row.installment} /></Disclosure>
            {row.kind === "debt" ? <Disclosure title="Me prestaron más" icon="plus"><MoveForm ctx={ctx} row={row} action="recibir" today={today} label="Registrar" accountLabel="¿A qué cuenta entró?" /></Disclosure> : null}
          </>
        )
      ) : null}
      <Disclosure title="Editar" icon="pencil"><EditForm row={row} /></Disclosure>
      <a class="btn btn-ghost btn-sm" href={href("/movimientos", { libro: row.book_id, cuenta: row.id, desde: "2000-01-01", hasta: today })}><Icon name="receipt" class="icon-sm" /> Ver historial</a>
    </article>
  );
};

async function renderPage(c: Context<WebEnv>, which: Which) {
  const repos = c.get("app").repos;
  const p = await pageCtx(c);
  const { ctx, today } = p;
  const closed = c.req.query("vista") === "pagadas";
  const [page, totals, closedCount] = await Promise.all([
    listDebts(repos, ctx, which, { closed, page: c.req.query("pagina"), pageSize: PAGE_SIZES.debts }),
    debtTotals(repos, ctx, which),
    repos.accounts.countDebts(ctx.books.map((b) => b.id), which, true),
  ]);
  const loan = which === "loan";
  const path = PATH[which];
  const book = defaultBook(ctx);
  const oldestDays = totals.oldest?.last_on ? Math.round((Date.parse(today) - Date.parse(totals.oldest.last_on)) / 86_400_000) : null;

  return c.html(
    <Layout title={loan ? "Préstamos" : "Deudas"} person={ctx.person} active={loan ? "prestamos" : "deudas"} flash={p.flash}
      registerSheet={await registerSheet(c, p, book, path)}>
      <PageHeader title={loan ? "Préstamos" : "Deudas"} description={loan ? "Lo que te deben y lo que te van devolviendo." : "Lo que debes y cuánto has pagado."} />
      <section class="kpis" aria-label="Resumen">
        <div class={`kpi ${loan ? "kpi--loan" : "kpi--debt"}`}><div class="kpi-label"><Icon name={loan ? "hand-coins" : "landmark"} class="icon-sm" /> {loan ? "Te deben" : "Debes"}</div>
          <div class="kpi-value">{formatMoney(totals.remaining)}</div></div>
        <div class="kpi"><div class="kpi-label"><Icon name={loan ? "users" : "calendar"} class="icon-sm" /> {loan ? "Personas" : "Cuotas del mes"}</div>
          <div class="kpi-value">{loan ? totals.rows.filter((r) => r.progress.remaining > 0).length : formatMoney(totals.installments)}</div></div>
        <div class="kpi"><div class="kpi-label"><Icon name="info" class="icon-sm" /> {loan ? "Más antiguo sin pagar" : "Activas"}</div>
          <div class="kpi-value">{loan ? (totals.oldest ? totals.oldest.name : "—") : totals.rows.filter((r) => r.progress.remaining > 0).length}</div>
          {loan && oldestDays !== null ? <div class="kpi-note">Último movimiento hace {oldestDays} días</div> : null}</div>
      </section>

      <nav class="tabs" aria-label="Vista">
        <a class="tab" href={path} aria-current={!closed ? "page" : undefined}>Activas</a>
        <a class="tab" href={href(path, { vista: "pagadas" })} aria-current={closed ? "page" : undefined}>{loan ? "Pagados" : "Pagadas"} ({closedCount})</a>
      </nav>

      {page.items.length ? (
        page.items.map((row) => <DebtCard ctx={ctx} row={row} today={today} />)
      ) : (
        <div class="card"><Empty icon={loan ? "hand-coins" : "landmark"} title={closed ? "Nada por aquí todavía" : loan ? "Nadie te debe plata" : "No tienes deudas registradas"}
          text={closed ? undefined : loan ? "Cuando prestes plata, regístrala abajo o en el chat: presté 100000 a Pedro nequi" : "Registra una abajo o en el chat: /deuda Moto 6000000 debo 4500000 cuota 250000"} /></div>
      )}
      <Pagination page={page.page} pages={page.pages} total={page.total} noun={loan ? "préstamos" : "deudas"} hrefFor={(n) => href(path, { vista: closed ? "pagadas" : undefined, pagina: n })} />

      {!closed ? (
        loan ? (
          <Disclosure title="Registrar un préstamo que diste" icon="plus" open={!page.total}>
            <form method="post" action="/prestamos/nuevo" class="form">
              <div class="form-grid">
                <div class="field"><label for="l-who">¿A quién?</label><input id="l-who" name="counterparty" required maxlength={60} placeholder="Pedro" /></div>
                <div class="field"><label for="l-amt">Monto</label><input id="l-amt" name="amount" inputmode="decimal" required placeholder="100.000" data-money /><output class="money-preview"></output></div>
                <div class="field"><label for="l-acc">¿De qué cuenta salió?</label>
                  <select id="l-acc" name="account_id" required><option value="">Elige la cuenta</option>
                    {ctx.accounts.filter(isSpendable).map((a) => <option value={String(a.id)}>{a.name}{ctx.books.length > 1 ? ` · ${ctx.books.find((b) => b.id === a.book_id)?.name}` : ""}</option>)}</select></div>
                <div class="field"><label for="l-date">Fecha</label><input id="l-date" type="date" name="occurred_on" max={today} value={today} required /></div>
              </div>
              <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> Registrar préstamo</button>
            </form>
          </Disclosure>
        ) : (
          <Disclosure title="Registrar una deuda" icon="plus" open={!page.total}>
            <form method="post" action="/deudas/nueva" class="form">
              <div class="form-grid">
                <div class="field"><label for="d-book">Libro</label><select id="d-book" name="book_id">{ctx.books.map((b) => <option value={String(b.id)} selected={b.id === ctx.person.default_book_id}>{b.name}</option>)}</select></div>
                <div class="field"><label for="d-kind">Tipo</label><select id="d-kind" name="kind"><option value="debt">Deuda (crédito, moto, préstamo)</option><option value="credit">Tarjeta de crédito</option></select></div>
                <div class="field"><label for="d-name">Nombre</label><input id="d-name" name="name" required maxlength={60} placeholder="Moto" /></div>
                <div class="field"><label for="d-cp">¿A quién le debes?</label><input id="d-cp" name="counterparty" maxlength={60} placeholder="Banco, concesionario…" /></div>
                <div class="field"><label for="d-p">Monto original</label><input id="d-p" name="principal" inputmode="decimal" required placeholder="6.000.000" data-money /><output class="money-preview"></output></div>
                <div class="field"><label for="d-pend">Lo que debes hoy</label><input id="d-pend" name="pending" inputmode="decimal" placeholder="4.500.000" />
                  <span class="hint">Si ya abonaste parte. Vacío = el monto original.</span></div>
                <div class="field"><label for="d-inst">Cuota <span class="muted small">(opcional)</span></label><input id="d-inst" name="installment" inputmode="decimal" placeholder="250.000" /></div>
              </div>
              <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> Registrar deuda</button>
            </form>
          </Disclosure>
        )
      ) : null}
    </Layout>,
  );
}

export function debtRoutes() {
  const r = new Hono<WebEnv>();
  r.get("/deudas", (c) => renderPage(c, "debt"));
  r.get("/prestamos", (c) => renderPage(c, "loan"));

  r.post("/deudas/nueva", async (c) => {
    const p = await pageCtx(c);
    const body = await c.req.parseBody();
    const book = p.ctx.books.find((b) => b.id === id(body.book_id));
    const principal = parseMoney(body.principal);
    const pending = String(body.pending ?? "").trim() ? parseMoney(body.pending) : principal;
    const installment = String(body.installment ?? "").trim() ? parseMoney(body.installment) : null;
    if (!book || !principal || pending === null || (String(body.installment ?? "").trim() && !installment)) {
      return c.redirect(withFlash("/deudas", "err", "Revisa los datos: libro, monto original, lo que debes y la cuota"));
    }
    const res = await createDebt(c.get("app").repos, {
      book, name: text(body.name, 60), counterparty: text(body.counterparty, 60), kind: body.kind === "credit" ? "credit" : "debt", principal, pending, installment,
    });
    return c.redirect("error" in res ? withFlash("/deudas", "err", res.error) : withFlash("/deudas", "ok", `Deuda "${res.name}" registrada`));
  });

  r.post("/prestamos/nuevo", async (c) => {
    const p = await pageCtx(c);
    const body = await c.req.parseBody();
    const from = p.ctx.accounts.find((a) => a.id === id(body.account_id));
    const amount = parseMoney(body.amount);
    const date = validDate(body.occurred_on, p.today);
    if (!from || !amount || !date) return c.redirect(withFlash("/prestamos", "err", "Revisa el monto, la cuenta y la fecha"));
    const res = await lend(c.get("app").repos, p.ctx, { from, who: text(body.counterparty, 60), amount, date });
    return c.redirect("error" in res ? withFlash("/prestamos", "err", res.error) : withFlash("/prestamos", "ok", `Préstamo a ${res.loan.name} registrado`));
  });

  /** Abonar, recibir más, registrar un pago recibido o prestar más (DEU-3, PRE-6). */
  r.post("/deudas/:id/mover", async (c) => {
    const p = await pageCtx(c);
    const debt = p.ctx.accounts.find((a) => a.id === id(c.req.param("id")) && (a.kind === "debt" || a.kind === "credit" || a.kind === "receivable"));
    const back = debt?.kind === "receivable" ? "/prestamos" : "/deudas";
    const body = await c.req.parseBody();
    const money = p.ctx.accounts.find((a) => a.id === id(body.account_id));
    const amount = parseMoney(body.amount);
    const date = validDate(body.occurred_on, p.today);
    const action = String(body.action) as DebtAction;
    if (!debt || !money || !amount || !date || !["abono", "recibir", "pago", "prestar"].includes(action)) {
      return c.redirect(withFlash(back, "err", "Revisa el monto, la cuenta y la fecha"));
    }
    const res = await moveDebt(c.get("app").repos, p.ctx, { debt, money, action, amount, date, source: "web" });
    return c.redirect("error" in res ? withFlash(back, "err", res.error) : withFlash(back, "ok", `${res.description}: ${formatMoney(amount, debt.currency)}`));
  });

  r.post("/deudas/:id", async (c) => {
    const p = await pageCtx(c);
    const debt = p.ctx.accounts.find((a) => a.id === id(c.req.param("id")) && (a.kind === "debt" || a.kind === "credit" || a.kind === "receivable"));
    // las cerradas no están en el contexto (solo cuentas activas): se buscan aparte con permiso por libro
    const account = debt ?? (await c.get("app").repos.accounts.get(id(c.req.param("id")) ?? 0));
    if (!account || !p.ctx.books.some((b) => b.id === account.book_id) || !["debt", "credit", "receivable"].includes(account.kind)) {
      return c.redirect(withFlash("/deudas", "err", "No tienes acceso a esa cuenta"));
    }
    const body = await c.req.parseBody();
    const principal = String(body.principal ?? "").trim() ? parseMoney(body.principal) : null;
    const installment = String(body.installment ?? "").trim() ? parseMoney(body.installment) : null;
    await updateDebt(c.get("app").repos, account, {
      name: text(body.name, 60), counterparty: text(body.counterparty, 60), principal, installment, notes: text(body.notes, 300), closed: Boolean(body.closed),
    });
    const back = account.kind === "receivable" ? "/prestamos" : "/deudas";
    return c.redirect(withFlash(back, "ok", "Cambios guardados"));
  });

  return r;
}
