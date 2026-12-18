import type { FC } from "hono/jsx";
import { isSpendable, type PersonContext } from "../types";
import { debtProgress, type DebtRow } from "../db";
import { formatMoney } from "../util/money";
import { prettyDate } from "../util/dates";
import { Bar, Flash, Layout } from "./ui";

export interface DebtsProps {
  ctx: PersonContext;
  rows: DebtRow[];
  today: string;
  flash?: string | null;
}

/** Selector de cuentas con plata de un libro */
const MoneySelect: FC<{ ctx: PersonContext; bookId: number; name?: string }> = ({ ctx, bookId, name = "account_id" }) => (
  <select name={name} required>
    <option value="">— Elige la cuenta —</option>
    {ctx.accounts
      .filter((a) => a.book_id === bookId && isSpendable(a))
      .map((a) => <option value={String(a.id)}>{a.name}{a.currency !== "COP" ? ` (${a.currency})` : ""}</option>)}
  </select>
);

const MoveForm: FC<{ ctx: PersonContext; row: DebtRow; action: "abono" | "recibir" | "pago" | "prestar"; today: string; label: string; accountLabel: string }> = ({
  ctx, row, action, today, label, accountLabel,
}) => (
  <form method="post" action={`/deudas/${row.id}/mover`} class="form-grid">
    <input type="hidden" name="action" value={action} />
    <div><label>Monto</label><input name="amount" inputmode="decimal" required value={action === "abono" && row.installment ? String(row.installment / 100) : ""} /></div>
    <div><label>{accountLabel}</label><MoneySelect ctx={ctx} bookId={row.book_id} /></div>
    <div><label>Fecha</label><input type="date" name="occurred_on" max={today} value={today} required /></div>
    <div><button type="submit">{label}</button></div>
  </form>
);

const EditDebt: FC<{ row: DebtRow }> = ({ row }) => (
  <form method="post" action={`/deudas/${row.id}`} class="form-grid">
    <div><label>Nombre</label><input name="name" value={row.name} required maxlength={60} /></div>
    <div><label>{row.kind === "receivable" ? "¿Quién te debe?" : "¿A quién le debes?"}</label><input name="counterparty" value={row.counterparty} maxlength={60} /></div>
    <div><label>Monto original</label><input name="principal" inputmode="decimal" value={row.principal ? String(row.principal / 100) : ""} /></div>
    {row.kind !== "receivable" ? <div><label>Cuota</label><input name="installment" inputmode="decimal" value={row.installment ? String(row.installment / 100) : ""} /></div> : null}
    <div style="grid-column:span 2"><label>Notas</label><input name="notes" value={row.notes} maxlength={300} /></div>
    <div><label><input type="checkbox" name="closed" checked={!row.active} /> {row.kind === "receivable" ? "Ya me pagó todo (cerrar)" : "Ya está pagada (cerrar)"}</label></div>
    <div><button type="submit" class="ghost">Guardar</button></div>
  </form>
);

const DebtCard: FC<{ ctx: PersonContext; row: DebtRow; today: string }> = ({ ctx, row, today }) => {
  const p = debtProgress(row);
  const book = ctx.books.find((b) => b.id === row.book_id);
  const isLoan = row.kind === "receivable";
  return (
    <div class="card" style={row.active ? "" : "opacity:.65"}>
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline">
        <h2 style="margin:0">
          {isLoan ? "🤝" : row.kind === "credit" ? "💳" : "🏦"} {row.name}{" "}
          <span class="tag">{isLoan ? "me debe" : row.kind === "credit" ? "tarjeta" : "deuda"}</span>
          {ctx.books.length > 1 ? <span class="tag">{book?.name}</span> : null}
        </h2>
        <span class="small muted">{row.last_on ? `Último movimiento: ${prettyDate(row.last_on)}` : "Sin movimientos"}</span>
      </div>
      {row.counterparty && row.counterparty.toLowerCase() !== row.name.toLowerCase() ? (
        <div class="small muted">{isLoan ? "Te debe" : "Le debes a"}: {row.counterparty}</div>
      ) : null}
      <div style="display:flex;gap:24px;flex-wrap:wrap;margin:12px 0">
        <div>
          <div class="small muted">{isLoan ? "Te debe" : "Debes"}</div>
          <div style="font-size:26px;font-weight:750" class={isLoan ? "pos" : "neg"}>{formatMoney(p.remaining, row.currency)}</div>
        </div>
        <div>
          <div class="small muted">{isLoan ? "Te ha devuelto" : "Has pagado"}</div>
          <div style="font-size:20px;font-weight:650">{formatMoney(p.done, row.currency)}</div>
        </div>
        <div>
          <div class="small muted">Monto original</div>
          <div style="font-size:20px;font-weight:650">{formatMoney(p.original, row.currency)}</div>
        </div>
        {row.installment && !isLoan ? (
          <div>
            <div class="small muted">Cuota</div>
            <div style="font-size:20px;font-weight:650">{formatMoney(row.installment, row.currency)}</div>
          </div>
        ) : null}
      </div>
      <Bar pct={p.pct} green />
      <div class="small muted" style="margin:4px 0 12px">{p.pct}% {isLoan ? "devuelto" : "pagado"}</div>
      {row.notes ? <p class="small">{row.notes}</p> : null}

      {row.active ? (
        isLoan ? (
          <>
            <details><summary>↩️ Registrar que me pagó</summary><MoveForm ctx={ctx} row={row} action="pago" today={today} label="Registrar pago" accountLabel="¿A qué cuenta entró?" /></details>
            <details style="margin-top:8px"><summary>🤝 Prestarle más</summary><MoveForm ctx={ctx} row={row} action="prestar" today={today} label="Registrar préstamo" accountLabel="¿De qué cuenta salió?" /></details>
          </>
        ) : (
          <>
            <details open={p.remaining > 0}><summary>💸 Abonar</summary><MoveForm ctx={ctx} row={row} action="abono" today={today} label="Registrar abono" accountLabel="¿De qué cuenta salió?" /></details>
            {row.kind === "debt" ? (
              <details style="margin-top:8px"><summary>➕ Me prestaron más</summary><MoveForm ctx={ctx} row={row} action="recibir" today={today} label="Registrar" accountLabel="¿A qué cuenta entró?" /></details>
            ) : null}
          </>
        )
      ) : null}
      <details style="margin-top:8px"><summary>✏️ Editar</summary><EditDebt row={row} /></details>
      <div style="margin-top:10px"><a class="small" href={`/movimientos?libro=${row.book_id}&cuenta=${row.id}`}>Ver historial →</a></div>
    </div>
  );
};

export const DebtsPage: FC<DebtsProps> = ({ ctx, rows, today, flash }) => {
  const active = rows.filter((r) => r.active);
  const closed = rows.filter((r) => !r.active);
  const debts = active.filter((r) => r.kind !== "receivable");
  const loans = active.filter((r) => r.kind === "receivable");
  const owe = debts.filter((r) => r.currency === "COP").reduce((s, r) => s + debtProgress(r).remaining, 0);
  const owed = loans.filter((r) => r.currency === "COP").reduce((s, r) => s + debtProgress(r).remaining, 0);
  const moneyAccounts = ctx.accounts.filter(isSpendable);
  return (
    <Layout title="Deudas y préstamos" person={ctx.person} active="deudas">
      <Flash msg={flash} warn={flash?.startsWith("⚠️")} />
      <h1>🏦 Deudas y préstamos</h1>
      <div class="grid3">
        <div class="kpi red"><div class="label">Lo que debes</div><div class="value">{formatMoney(owe)}</div></div>
        <div class="kpi green"><div class="label">Lo que te deben</div><div class="value">{formatMoney(owed)}</div></div>
        <div class="kpi"><div class="label">Balance</div><div class="value">{formatMoney(owed - owe)}</div></div>
      </div>

      <h2>Lo que debes</h2>
      {debts.length ? debts.map((r) => <DebtCard ctx={ctx} row={r} today={today} />) : <div class="card empty">No tienes deudas registradas. 🎉</div>}

      <h2>Lo que te deben</h2>
      {loans.length ? loans.map((r) => <DebtCard ctx={ctx} row={r} today={today} />) : <div class="card empty">Nadie te debe.</div>}

      <div class="grid2">
        <div class="card">
          <details>
            <summary>➕ Registrar una deuda</summary>
            <form method="post" action="/deudas/nueva" class="form-grid">
              <div>
                <label>Libro</label>
                <select name="book_id">{ctx.books.map((b) => <option value={String(b.id)} selected={b.id === ctx.person.default_book_id}>{b.name}</option>)}</select>
              </div>
              <div><label>Nombre</label><input name="name" required maxlength={60} placeholder="Moto" /></div>
              <div><label>¿A quién le debes?</label><input name="counterparty" maxlength={60} placeholder="Concesionario / Banco" /></div>
              <div>
                <label>Tipo</label>
                <select name="kind"><option value="debt">Deuda (crédito, moto, préstamo)</option><option value="credit">Tarjeta de crédito</option></select>
              </div>
              <div><label>Monto original</label><input name="principal" inputmode="decimal" required placeholder="6.000.000" /></div>
              <div><label>Lo que debes hoy (si ya abonaste)</label><input name="pending" inputmode="decimal" placeholder="4.500.000" /></div>
              <div><label>Cuota (opcional)</label><input name="installment" inputmode="decimal" placeholder="250.000" /></div>
              <div><button type="submit">Registrar deuda</button></div>
            </form>
          </details>
        </div>
        <div class="card">
          <details>
            <summary>🤝 Registrar un préstamo que diste</summary>
            <form method="post" action="/prestamos/nuevo" class="form-grid">
              <div><label>¿A quién?</label><input name="counterparty" required maxlength={60} placeholder="Pedro" /></div>
              <div><label>Monto</label><input name="amount" inputmode="decimal" required placeholder="100.000" /></div>
              <div>
                <label>¿De qué cuenta salió?</label>
                <select name="account_id" required>
                  <option value="">— Elige la cuenta —</option>
                  {moneyAccounts.map((a) => (
                    <option value={String(a.id)}>{a.name}{ctx.books.length > 1 ? ` · ${ctx.books.find((b) => b.id === a.book_id)?.name}` : ""}</option>
                  ))}
                </select>
              </div>
              <div><label>Fecha</label><input type="date" name="occurred_on" max={today} value={today} required /></div>
              <div><button type="submit">Registrar préstamo</button></div>
            </form>
          </details>
        </div>
      </div>

      {closed.length ? (
        <details class="card">
          <summary>✅ Cerradas ({closed.length})</summary>
          {closed.map((r) => <DebtCard ctx={ctx} row={r} today={today} />)}
        </details>
      ) : null}
    </Layout>
  );
};
