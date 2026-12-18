import type { FC } from "hono/jsx";
import { isSpendable, type Book, type PersonContext, type Transaction } from "../types";
import type { AccountBalance, Summary } from "../reports";
import { formatMoney } from "../util/money";
import { prettyDate, type Range } from "../util/dates";
import { Bar, Flash, Layout } from "./ui";

function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

const BookChips: FC<{ ctx: PersonContext; book: Book; path: string; month: string }> = ({ ctx, book, path, month }) =>
  ctx.books.length > 1 ? (
    <div class="chips">
      {ctx.books.map((b) => (
        <a class={`chip${b.id === book.id ? " on" : ""}`} href={`${path}${qs({ libro: b.id, mes: month })}`}>
          {b.kind === "household" ? "🏠 " : "👤 "}
          {b.name}
        </a>
      ))}
    </div>
  ) : null;

const MonthNav: FC<{ path: string; book: Book; range: Range; prevKey: string; nextKey: string | null; extra?: Record<string, string | number | undefined> }> = ({
  path, book, range, prevKey, nextKey, extra = {},
}) => (
  <div class="monthnav">
    <a href={`${path}${qs({ ...extra, libro: book.id, mes: prevKey })}`} aria-label="Mes anterior">‹</a>
    <strong>{range.label}</strong>
    {nextKey ? <a href={`${path}${qs({ ...extra, libro: book.id, mes: nextKey })}`} aria-label="Mes siguiente">›</a> : null}
  </div>
);

/* ═════════════════════ Resumen ═════════════════════ */

export interface DashboardProps {
  ctx: PersonContext;
  book: Book;
  range: Range;
  monthKey: string;
  prevKey: string;
  nextKey: string | null;
  summary: Summary;
  prev: Summary;
  balances: AccountBalance[];
  daily: Array<{ day: string; total: number }>;
  recent: Transaction[];
  debts: { owe: number; owed: number; count: number };
  today: string;
  flash?: string | null;
}

export const Dashboard: FC<DashboardProps> = (p) => {
  const s = p.summary;
  const cur = s.currency;
  const diff = p.prev.expense > 0 ? Math.round(((s.expense - p.prev.expense) / p.prev.expense) * 100) : null;
  const maxDay = Math.max(1, ...p.daily.map((d) => d.total));
  const n = p.daily.length;
  const flows = [
    s.debtPayments ? `🏦 Abonos a deudas: ${formatMoney(s.debtPayments, cur)}` : null,
    s.lent ? `🤝 Prestaste: ${formatMoney(s.lent, cur)}` : null,
    s.repaid ? `↩️ Te devolvieron: ${formatMoney(s.repaid, cur)}` : null,
    s.cardPayments ? `💳 Pagos de tarjeta: ${formatMoney(s.cardPayments, cur)}` : null,
    s.borrowed ? `🏦 Te prestaron: ${formatMoney(s.borrowed, cur)}` : null,
  ].filter(Boolean);
  return (
    <Layout title="Resumen" person={p.ctx.person} active="inicio">
      <Flash msg={p.flash} warn={p.flash?.startsWith("⚠️")} />
      <BookChips ctx={p.ctx} book={p.book} path="/" month={p.monthKey} />
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <MonthNav path="/" book={p.book} range={p.range} prevKey={p.prevKey} nextKey={p.nextKey} />
      </div>

      <div class="card">
        <details>
          <summary>➕ Registrar gasto, ingreso o movimiento</summary>
          <TxForm ctx={p.ctx} book={p.book} today={p.today} action={`/movimientos?volver=inicio`} />
        </details>
      </div>

      <div class="grid3">
        <div class="kpi red">
          <div class="label">💸 Gastos del mes</div>
          <div class="value">{formatMoney(s.expense + s.untracked, cur)}</div>
          {diff !== null ? (
            <div class="small muted">
              {Math.abs(diff) < 3 ? "Parecido al mes pasado" : diff > 0 ? `▲ ${diff}% más que el mes pasado` : `▼ ${-diff}% menos que el mes pasado`}
            </div>
          ) : null}
        </div>
        <div class="kpi green">
          <div class="label">💰 Ingresos del mes</div>
          <div class="value">{formatMoney(s.income, cur)}</div>
        </div>
        <div class={`kpi ${s.balance >= 0 ? "good" : "bad"}`}>
          <div class="label">{s.balance >= 0 ? "🟢 Quedan" : "🔴 Faltan"}</div>
          <div class="value">{formatMoney(Math.abs(s.balance), cur)}</div>
          {s.untracked > 0 ? <div class="small muted">Incluye {formatMoney(s.untracked, cur)} sin registrar</div> : null}
          {s.debtPayments || s.lent ? <div class="small muted">Ya descuenta abonos y préstamos</div> : null}
        </div>
      </div>
      {flows.length ? <div class="card small" style="display:flex;gap:18px;flex-wrap:wrap">{flows.map((f) => <span>{f}</span>)}</div> : null}

      <div class="grid2">
        <div class="card">
          <h2>¿En qué se fue la plata?</h2>
          {s.byCategory.length === 0 ? (
            <div class="empty">Sin gastos este mes.</div>
          ) : (
            s.byCategory.map((c) => (
              <a class="bar-row" style="color:inherit" href={`/movimientos${qs({ libro: p.book.id, mes: p.monthKey, cat: c.categoryId ?? "" })}`}>
                <span>{c.emoji} {c.name}</span>
                <Bar pct={c.pct} />
                <span class="amount">{formatMoney(c.total, cur)} <span class="muted small">{c.pct}%</span></span>
              </a>
            ))
          )}
        </div>

        <div>
          {p.book.kind === "household" && s.byPerson.length ? (
            <div class="card">
              <h2>¿Quién gastó?</h2>
              {s.byPerson.map((x) => (
                <div class="bar-row">
                  <span>{x.name}</span>
                  <Bar pct={x.pct} />
                  <span class="amount">{formatMoney(x.total, cur)}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div class="card">
            <h2>💳 Saldos</h2>
            {p.balances.length === 0 ? <div class="muted">Sin cuentas.</div> : null}
            {p.balances.map(({ account, balance }) => (
              <div style="border-bottom:1px solid var(--line);padding:6px 0">
                <div class="bar-row" style="grid-template-columns:1fr auto;border:0;padding:2px 0">
                  <span>
                    {account.name}{" "}
                    {account.kind === "credit" ? <span class="tag">tarjeta</span> : account.kind === "savings" ? <span class="tag">ahorro</span> : null}
                  </span>
                  <span class={`amount ${balance < 0 ? "neg" : ""}`}>{formatMoney(balance, account.currency)}</span>
                </div>
                <details>
                  <summary class="small muted">⚖️ ¿No cuadra? Ajustar</summary>
                  <form method="post" action={`/cuentas/${account.id}/ajustar`} style="display:flex;gap:8px;align-items:end">
                    <div style="flex:1"><label>¿Cuánto hay de verdad hoy?</label><input name="real" inputmode="decimal" required placeholder={String(balance / 100)} /></div>
                    <button type="submit" class="ghost">Ajustar</button>
                  </form>
                </details>
              </div>
            ))}
          </div>

          <a class="card" href="/deudas" style="display:block;color:inherit">
            <h2>🏦 Deudas y préstamos →</h2>
            {p.debts.count ? (
              <div style="display:flex;gap:20px;flex-wrap:wrap">
                <span>Debes <b class="neg">{formatMoney(p.debts.owe)}</b></span>
                <span>Te deben <b class="pos">{formatMoney(p.debts.owed)}</b></span>
              </div>
            ) : (
              <span class="muted small">Sin deudas ni préstamos. Toca para registrar uno.</span>
            )}
          </a>

          {s.incomeByCategory.length ? (
            <div class="card">
              <h2>💰 De dónde entró</h2>
              {s.incomeByCategory.map((c) => (
                <div class="bar-row">
                  <span>{c.emoji} {c.name}</span>
                  <Bar pct={c.pct} green />
                  <span class="amount">{formatMoney(c.total, cur)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div class="card">
        <h2>Gastos por día</h2>
        <svg class="days" viewBox={`0 0 ${n * 10} 64`} width="100%" height="110" preserveAspectRatio="none" role="img" aria-label="Gastos por día">
          {p.daily.map((d, i) => {
            const h = d.total > 0 ? Math.max(2, (d.total / maxDay) * 60) : 1.5;
            return (
              <rect class={d.total > 0 ? "" : "zero"} x={i * 10 + 1.5} y={64 - h} width="7" height={h} rx="1.5">
                <title>{`${prettyDate(d.day)}: ${formatMoney(d.total, cur)}`}</title>
              </rect>
            );
          })}
        </svg>
        <div class="small muted" style="display:flex;justify-content:space-between"><span>1</span><span>{n}</span></div>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center"><h2>Últimos movimientos</h2><a href={`/movimientos${qs({ libro: p.book.id, mes: p.monthKey })}`}>Ver todos →</a></div>
        <TxTable ctx={p.ctx} book={p.book} txs={p.recent} />
      </div>
    </Layout>
  );
};

/** Etiqueta de la columna Categoría (o el tipo de movimiento entre cuentas). */
function txLabel(t: Transaction, ctx: PersonContext): string {
  const name = (id: number | null) => ctx.accounts.find((a) => a.id === id)?.name ?? "";
  const kind = (id: number | null) => ctx.accounts.find((a) => a.id === id)?.kind;
  if (t.type === "adjust") return "⚖️ Ajuste";
  if (t.type === "transfer") {
    const to = kind(t.to_account_id);
    const from = kind(t.account_id);
    if (to === "debt" || to === "credit") return `🏦 Abono a ${name(t.to_account_id)}`;
    if (to === "receivable") return `🤝 Préstamo a ${name(t.to_account_id)}`;
    if (from === "receivable") return `↩️ Pago de ${name(t.account_id)}`;
    if (from === "debt") return `🏦 Préstamo de ${name(t.account_id)}`;
    return `🔁 ${name(t.account_id)} → ${name(t.to_account_id)}`;
  }
  const cat = ctx.categories.find((c) => c.id === t.category_id);
  return `${cat?.emoji ?? ""} ${cat?.name ?? "Sin categoría"}`;
}

/* ═════════════════════ Tabla de movimientos ═════════════════════ */

export const TxTable: FC<{ ctx: PersonContext; book: Book; txs: Transaction[]; compact?: boolean }> = ({ ctx, book, txs, compact }) => {
  if (!txs.length) return <div class="empty">No hay movimientos.</div>;
  const name = (id: number | null, list: Array<{ id: number; name: string }>) => list.find((x) => x.id === id)?.name ?? "";
  return (
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Detalle</th>
            <th class="hide-sm">Categoría</th>
            {compact ? null : <th class="hide-sm">Cuenta</th>}
            {book.kind === "household" ? <th class="hide-sm">Persona</th> : null}
            <th class="num">Monto</th>
            {compact ? null : <th></th>}
          </tr>
        </thead>
        <tbody>
          {txs.map((t) => {
            const isIn = t.type === "income" || (t.type === "adjust" && t.amount > 0);
            const label = txLabel(t, ctx);
            return (
              <tr>
                <td class="small">{prettyDate(t.occurred_on)}</td>
                <td>
                  {t.description}
                  <div class="small muted show-sm">
                    {label}
                    {book.kind === "household" ? ` · ${name(t.person_id, ctx.people)}` : ""}
                  </div>
                </td>
                <td class="small hide-sm">{label}</td>
                {compact ? null : <td class="small hide-sm">{name(t.account_id, ctx.accounts)}</td>}
                {book.kind === "household" ? <td class="small hide-sm">{name(t.person_id, ctx.people)}</td> : null}
                <td class={`num ${isIn ? "pos" : t.type === "transfer" ? "" : "neg"}`}>
                  {isIn ? "+" : t.type === "transfer" ? "" : "−"}
                  {formatMoney(Math.abs(t.amount), t.currency)}
                </td>
                {compact ? null : (
                  <td class="num">
                    <a class="btn ghost small" style="padding:4px 10px;font-size:13px" href={`/movimientos/${t.id}`}>Editar</a>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/* ═════════════════════ Formulario de movimiento ═════════════════════ */

export const TxForm: FC<{ ctx: PersonContext; book: Book; tx?: Transaction; today: string; action: string }> = ({ ctx, book, tx, today, action }) => {
  const cats = ctx.categories.filter((c) => c.book_id === book.id);
  const accs = ctx.accounts.filter((a) => a.book_id === book.id);
  const money = accs.filter(isSpendable);
  const debts = accs.filter((a) => !isSpendable(a));
  const members = (ctx.householdMembers[book.id] ?? []).map((id) => ctx.people.find((p) => p.id === id)).filter(Boolean);
  const type = tx?.type ?? "expense";
  return (
    <form method="post" action={action}>
      <input type="hidden" name="book_id" value={String(book.id)} />
      <div class="form-grid">
        <div>
          <label>Tipo</label>
          <select name="type">
            <option value="expense" selected={type === "expense"}>Gasto</option>
            <option value="income" selected={type === "income"}>Ingreso</option>
            <option value="transfer" selected={type === "transfer"}>Movimiento entre cuentas</option>
            {type === "adjust" ? <option value="adjust" selected>Ajuste de saldo</option> : null}
          </select>
        </div>
        <div>
          <label>Monto</label>
          <input name="amount" inputmode="decimal" required placeholder="45.000" value={tx ? String(Math.abs(tx.amount) / 100).replace(".", ",") : ""} />
        </div>
        <div>
          <label>Detalle</label>
          <input name="description" maxlength={120} placeholder="Mercado D1" value={tx?.description ?? ""} />
        </div>
        <div>
          <label>Categoría</label>
          <select name="category_id">
            <option value="">—</option>
            <optgroup label="Gastos">
              {cats.filter((c) => c.kind === "expense").map((c) => (
                <option value={String(c.id)} selected={tx?.category_id === c.id}>{c.emoji} {c.name}</option>
              ))}
            </optgroup>
            <optgroup label="Ingresos">
              {cats.filter((c) => c.kind === "income").map((c) => (
                <option value={String(c.id)} selected={tx?.category_id === c.id}>{c.emoji} {c.name}</option>
              ))}
            </optgroup>
          </select>
        </div>
        <div>
          <label>Cuenta (de dónde sale / a dónde entra)</label>
          <select name="account_id" required>
            <option value="">— Elige la cuenta —</option>
            <optgroup label="Cuentas">
              {money.map((a) => (
                <option value={String(a.id)} selected={tx?.account_id === a.id}>{a.name} ({a.currency})</option>
              ))}
            </optgroup>
            {debts.length ? (
              <optgroup label="Deudas y préstamos (solo movimientos)">
                {debts.map((a) => <option value={String(a.id)} selected={tx?.account_id === a.id}>{a.name}</option>)}
              </optgroup>
            ) : null}
          </select>
        </div>
        <div>
          <label>Hacia (solo movimientos)</label>
          <select name="to_account_id">
            <option value="">—</option>
            <optgroup label="Cuentas">
              {money.map((a) => <option value={String(a.id)} selected={tx?.to_account_id === a.id}>{a.name}</option>)}
            </optgroup>
            {debts.length ? (
              <optgroup label="Deudas y préstamos">
                {debts.map((a) => <option value={String(a.id)} selected={tx?.to_account_id === a.id}>{a.name}</option>)}
              </optgroup>
            ) : null}
          </select>
        </div>
        {book.kind === "household" ? (
          <div>
            <label>¿De quién?</label>
            <select name="person_id">
              {members.map((m) => (
                <option value={String(m!.id)} selected={tx ? tx.person_id === m!.id : m!.id === ctx.person.id}>{m!.name}</option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <label>Fecha</label>
          <input type="date" name="occurred_on" max={today} value={tx?.occurred_on ?? today} required />
        </div>
        <div>
          <button type="submit">{tx ? "Guardar cambios" : "Agregar"}</button>
        </div>
      </div>
    </form>
  );
};

/* ═════════════════════ Página de movimientos ═════════════════════ */

export interface MovementsProps {
  ctx: PersonContext;
  book: Book;
  range: Range;
  monthKey: string;
  prevKey: string;
  nextKey: string | null;
  txs: Transaction[];
  catId?: number;
  personId?: number;
  /** historial completo de una cuenta, deuda o préstamo */
  accountName?: string;
  today: string;
  flash?: string | null;
}

export const Movements: FC<MovementsProps> = (p) => {
  if (p.accountName) {
    return (
      <Layout title={`Historial de ${p.accountName}`} person={p.ctx.person} active="movimientos">
        <a href="/deudas">← Deudas y préstamos</a>
        <h1>Historial de {p.accountName}</h1>
        <div class="card"><TxTable ctx={p.ctx} book={p.book} txs={p.txs} /></div>
      </Layout>
    );
  }
  const cats = p.ctx.categories.filter((c) => c.book_id === p.book.id);
  const members = (p.ctx.householdMembers[p.book.id] ?? []).map((id) => p.ctx.people.find((x) => x.id === id)).filter(Boolean);
  return (
    <Layout title="Movimientos" person={p.ctx.person} active="movimientos">
      <Flash msg={p.flash} warn={p.flash?.startsWith("⚠️")} />
      <BookChips ctx={p.ctx} book={p.book} path="/movimientos" month={p.monthKey} />
      <MonthNav path="/movimientos" book={p.book} range={p.range} prevKey={p.prevKey} nextKey={p.nextKey} extra={{ cat: p.catId, persona: p.personId }} />

      <div class="card">
        <details>
          <summary>➕ Agregar movimiento</summary>
          <TxForm ctx={p.ctx} book={p.book} today={p.today} action="/movimientos" />
        </details>
      </div>

      <div class="card">
        <form method="get" action="/movimientos" class="form-grid" style="margin-bottom:12px">
          <input type="hidden" name="libro" value={String(p.book.id)} />
          <input type="hidden" name="mes" value={p.monthKey} />
          <div>
            <label>Categoría</label>
            <select name="cat">
              <option value="">Todas</option>
              {cats.map((c) => <option value={String(c.id)} selected={p.catId === c.id}>{c.emoji} {c.name}</option>)}
            </select>
          </div>
          {p.book.kind === "household" ? (
            <div>
              <label>Persona</label>
              <select name="persona">
                <option value="">Todas</option>
                {members.map((m) => <option value={String(m!.id)} selected={p.personId === m!.id}>{m!.name}</option>)}
              </select>
            </div>
          ) : null}
          <div style="display:flex;gap:8px">
            <button type="submit" class="ghost">Filtrar</button>
            <a class="btn ghost" href={`/export.csv${qs({ libro: p.book.id, mes: p.monthKey })}`}>⬇️ CSV</a>
          </div>
        </form>
        <TxTable ctx={p.ctx} book={p.book} txs={p.txs} />
      </div>
    </Layout>
  );
};

export const EditTx: FC<{ ctx: PersonContext; book: Book; tx: Transaction; today: string }> = ({ ctx, book, tx, today }) => (
  <Layout title="Editar movimiento" person={ctx.person} active="movimientos">
    <h1>Editar movimiento</h1>
    <div class="card">
      <TxForm ctx={ctx} book={book} tx={tx} today={today} action={`/movimientos/${tx.id}`} />
    </div>
    <div style="display:flex;gap:10px;align-items:flex-start">
      <a class="btn ghost" href={`/movimientos${qs({ libro: book.id, mes: tx.occurred_on.slice(0, 7) })}`}>← Volver</a>
      {/* Confirmación sin JavaScript (la política de seguridad no permite scripts en línea) */}
      <details>
        <summary class="btn danger">🗑️ Borrar</summary>
        <form method="post" action={`/movimientos/${tx.id}/borrar`} style="margin-top:8px">
          <button type="submit" class="danger">Sí, borrar este movimiento</button>
        </form>
      </details>
    </div>
  </Layout>
);

export const Message: FC<{ title: string; body: string; person?: PersonContext["person"] | null }> = ({ title, body, person }) => (
  <Layout title={title} person={person}>
    <div class="card" style="max-width:520px;margin:40px auto;text-align:center">
      <h1>{title}</h1>
      <p class="muted">{body}</p>
    </div>
  </Layout>
);
