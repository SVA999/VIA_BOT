/** Movimientos: etiqueta, lista (tarjetas/tabla, UI-23) y formulario de registro (UI-6). */
import type { FC } from "hono/jsx";
import { formatMoney } from "../../domain/money";
import { prettyDate } from "../../domain/dates";
import { isSpendable, type Account, type Book, type Category, type PersonContext, type Transaction } from "../../domain/types";
import { Icon } from "./ui";

export function txLabel(t: Transaction, ctx: PersonContext): { label: string; icon: string; emoji?: string } {
  const acc = (id: number | null) => ctx.accounts.find((a) => a.id === id);
  if (t.type === "adjust") return { label: "Ajuste de saldo", icon: "scale" };
  if (t.type === "transfer") {
    const from = acc(t.account_id);
    const to = acc(t.to_account_id);
    if (to?.kind === "debt" || to?.kind === "credit") return { label: `Abono a ${to.name}`, icon: "landmark" };
    if (to?.kind === "receivable") return { label: `Préstamo a ${to.name}`, icon: "hand-coins" };
    if (from?.kind === "receivable") return { label: `Pago de ${from.name}`, icon: "hand-coins" };
    if (from?.kind === "debt") return { label: `Préstamo de ${from.name}`, icon: "landmark" };
    return { label: `${from?.name ?? "?"} → ${to?.name ?? "?"}`, icon: "arrow-left-right" };
  }
  const cat = ctx.categories.find((c) => c.id === t.category_id);
  return { label: cat?.name ?? "Sin categoría", icon: t.type === "income" ? "arrow-down-left" : "arrow-up-right", emoji: cat?.emoji };
}

/** Monto con signo y color; nunca solo color (UI-15). */
export const Amount: FC<{ t: Transaction }> = ({ t }) => {
  const isIn = t.type === "income" || (t.type === "adjust" && t.amount > 0);
  const neutral = t.type === "transfer";
  return (
    <span class={`amount ${neutral ? "" : isIn ? "amount--pos" : "amount--neg"}`}>
      {neutral ? "" : isIn ? "+" : "−"}
      {formatMoney(Math.abs(t.amount), t.currency)}
    </span>
  );
};

export const TxList: FC<{ ctx: PersonContext; txs: Transaction[]; showPerson?: boolean }> = ({ ctx, txs, showPerson }) => {
  const accountName = (id: number | null) => ctx.accounts.find((a) => a.id === id)?.name ?? "";
  const personName = (id: number | null) => ctx.people.find((p) => p.id === id)?.name ?? "";
  return (
    <>
      <ul class="tx-cards">
        {txs.map((t) => {
          const l = txLabel(t, ctx);
          return (
            <li class="tx-card">
              <a href={`/movimientos/${t.id}`}>
                <span class="tx-icon">{l.emoji ? <span aria-hidden="true">{l.emoji}</span> : <Icon name={l.icon} />}</span>
                <span class="tx-title">{t.description || l.label}</span>
                <Amount t={t} />
                <span class="tx-meta">
                  {prettyDate(t.occurred_on)} · {l.label}
                  {t.type !== "transfer" && accountName(t.account_id) ? ` · ${accountName(t.account_id)}` : ""}
                  {showPerson && personName(t.person_id) ? ` · ${personName(t.person_id)}` : ""}
                  {t.schedule_id ? " · Pago fijo" : ""}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      <div class="tx-table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">Detalle</th>
              <th scope="col">Categoría</th>
              <th scope="col">Cuenta</th>
              {showPerson ? <th scope="col">Persona</th> : null}
              <th scope="col" class="num">Monto</th>
              <th scope="col"><span class="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {txs.map((t) => {
              const l = txLabel(t, ctx);
              return (
                <tr>
                  <td class="nowrap">{prettyDate(t.occurred_on)}</td>
                  <td>{t.description}{t.schedule_id ? <span class="tag"><Icon name="repeat" class="icon-sm" /> fijo</span> : null}</td>
                  <td>{l.emoji ? <span class="emoji" aria-hidden="true">{l.emoji}</span> : null}{l.label}</td>
                  <td>{t.type === "transfer" ? "" : accountName(t.account_id)}</td>
                  {showPerson ? <td>{personName(t.person_id)}</td> : null}
                  <td class="num"><Amount t={t} /></td>
                  <td class="num">
                    <a class="btn btn-sm btn-ghost" href={`/movimientos/${t.id}`} aria-label={`Editar ${t.description || l.label}`}>
                      <Icon name="pencil" class="icon-sm" /> Editar
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
};

/* ───────────── Formulario de registro ───────────── */

export interface RegisterValues {
  type?: string;
  amount?: string;
  category_expense?: string;
  category_income?: string;
  account_id?: string;
  from_account_id?: string;
  to_account_id?: string;
  person_id?: string;
  description?: string;
  occurred_on?: string;
}

export interface RegisterFormProps {
  ctx: PersonContext;
  /** libro preferido: su cuenta por defecto viene seleccionada */
  book: Book | undefined;
  categories: { expense: Category[]; income: Category[] };
  today: string;
  action: string;
  submitLabel?: string;
  values?: RegisterValues;
  errors?: Record<string, string>;
  /** aviso de saldo insuficiente (LIB-7): se muestra arriba del botón, que pasa a "Guardar igual" */
  warning?: string;
  /** prefijo de ids para poder tener dos formularios en la misma página (hoja + página) */
  idPrefix?: string;
}

const ErrorText: FC<{ id: string; msg?: string }> = ({ id, msg }) =>
  msg ? (
    <span class="error-text" id={id}>
      <Icon name="triangle-alert" class="icon-sm" /> {msg}
    </span>
  ) : null;

/** Cuentas agrupadas por libro (la cuenta decide el libro del movimiento). */
const AccountOptions: FC<{ ctx: PersonContext; filter: (a: Account) => boolean; selected?: string }> = ({ ctx, filter, selected }) => (
  <>
    {ctx.books.map((b) => {
      const accs = ctx.accounts.filter((a) => a.book_id === b.id && filter(a));
      if (!accs.length) return null;
      const options = accs.map((a) => (
        <option value={String(a.id)} selected={selected === String(a.id)}>
          {a.name}{a.currency !== "COP" ? ` (${a.currency})` : ""}
        </option>
      ));
      return ctx.books.length > 1 ? <optgroup label={b.name}>{options}</optgroup> : options;
    })}
  </>
);

export const RegisterForm: FC<RegisterFormProps> = ({ ctx, book, categories, today, action, submitLabel = "Guardar", values = {}, errors = {}, warning, idPrefix = "f" }) => {
  const id = (name: string) => `${idPrefix}-${name}`;
  const type = values.type ?? "expense";
  const defaultAccount = String(ctx.accounts.find((a) => a.book_id === book?.id && a.is_default && isSpendable(a))?.id ?? "");
  const households = ctx.books.filter((b) => b.kind === "household");
  const members = Array.from(new Set(households.flatMap((b) => ctx.householdMembers[b.id] ?? [])))
    .map((pid) => ctx.people.find((p) => p.id === pid))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const invalid = (name: string) => (errors[name] ? { "aria-invalid": "true" as const, "aria-describedby": id(`${name}-err`) } : {});

  return (
    <form method="post" action={action} class="form register">
      <fieldset class="segmented">
        <legend>¿Qué vas a registrar?</legend>
        {(["expense", "income", "transfer"] as const).map((t) => (
          <label>
            <input type="radio" name="type" value={t} checked={type === t} />
            {t === "expense" ? "Gasto" : t === "income" ? "Ingreso" : "Movimiento"}
          </label>
        ))}
      </fieldset>

      <div class="field">
        <label for={id("amount")}>Monto</label>
        <input id={id("amount")} name="amount" inputmode="decimal" autocomplete="off" required placeholder="45.000" value={values.amount ?? ""} data-money {...invalid("amount")} />
        <output class="money-preview" for={id("amount")}></output>
        <ErrorText id={id("amount-err")} msg={errors.amount} />
      </div>

      <div class="field" data-show="expense">
        <label for={id("cat-e")}>Categoría</label>
        <select id={id("cat-e")} name="category_expense" {...invalid("category")}>
          <option value="">Elige la categoría</option>
          {categories.expense.map((c) => <option value={String(c.id)} selected={values.category_expense === String(c.id)}>{c.emoji} {c.name}</option>)}
        </select>
        <ErrorText id={id("category-err")} msg={type === "expense" ? errors.category : undefined} />
      </div>
      <div class="field" data-show="income">
        <label for={id("cat-i")}>Categoría</label>
        <select id={id("cat-i")} name="category_income">
          <option value="">Elige la categoría</option>
          {categories.income.map((c) => <option value={String(c.id)} selected={values.category_income === String(c.id)}>{c.emoji} {c.name}</option>)}
        </select>
        <ErrorText id={id("category-err-i")} msg={type === "income" ? errors.category : undefined} />
      </div>

      <div class="field" data-show="expense income">
        <label for={id("account")}>Cuenta</label>
        <select id={id("account")} name="account_id" {...invalid("account")}>
          <option value="">¿De qué cuenta sale o a cuál entra?</option>
          <AccountOptions ctx={ctx} filter={isSpendable} selected={values.account_id ?? defaultAccount} />
        </select>
        <ErrorText id={id("account-err")} msg={type !== "transfer" ? errors.account : undefined} />
      </div>

      <div class="field" data-show="transfer">
        <label for={id("from")}>Desde</label>
        <select id={id("from")} name="from_account_id" data-from>
          <option value="">¿De dónde sale la plata?</option>
          <AccountOptions ctx={ctx} filter={() => true} selected={values.from_account_id ?? defaultAccount} />
        </select>
        <ErrorText id={id("from-err")} msg={type === "transfer" ? errors.account : undefined} />
      </div>
      <div class="field" data-show="transfer">
        <label for={id("to")}>Hacia</label>
        <select id={id("to")} name="to_account_id" data-to>
          <option value="">¿A dónde va la plata?</option>
          <AccountOptions ctx={ctx} filter={() => true} selected={values.to_account_id} />
        </select>
        <span class="hint">Para abonar a una deuda o prestarle a alguien, elige la deuda o el préstamo aquí.</span>
        <ErrorText id={id("to-err")} msg={errors.to} />
      </div>

      {members.length > 1 ? (
        <div class="field" data-show="expense income">
          <label for={id("person")}>¿De quién es? <span class="muted small">(solo en la casa)</span></label>
          <select id={id("person")} name="person_id">
            {members.map((m) => <option value={String(m.id)} selected={(values.person_id ?? String(ctx.person.id)) === String(m.id)}>{m.name}</option>)}
          </select>
        </div>
      ) : null}

      <div class="form-grid">
        <div class="field">
          <label for={id("desc")}>Detalle <span class="muted small">(opcional)</span></label>
          <input id={id("desc")} name="description" maxlength={120} placeholder="Mercado D1" value={values.description ?? ""} />
        </div>
        <div class="field">
          <label for={id("date")}>Fecha</label>
          <input id={id("date")} type="date" name="occurred_on" max={today} required value={values.occurred_on ?? today} {...invalid("date")} />
          <ErrorText id={id("date-err")} msg={errors.date} />
        </div>
      </div>

      {warning ? (
        <div class="notice notice--warn" role="alert">
          <Icon name="triangle-alert" />
          <p><strong>Saldo insuficiente.</strong> {warning}. Si de verdad salió esa plata, guárdalo igual y luego ajusta el saldo.</p>
          <input type="hidden" name="force" value="1" />
        </div>
      ) : null}
      <button type="submit" class="btn btn-action btn-block" data-loading="Guardando…">
        <Icon name="check" /> {warning ? "Guardar igual" : submitLabel}
      </button>
    </form>
  );
};
