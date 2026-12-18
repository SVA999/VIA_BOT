/** Registrar, editar y borrar movimientos desde el panel; ajustar saldos (UI-6, UI-12, UI-20, LIB-4). */
import { Hono, type Context } from "hono";
import type { FC } from "hono/jsx";
import type { Draft, PersonContext, Transaction } from "../../domain/types";
import { activeCategories, isSpendable } from "../../domain/types";
import { formatMoney } from "../../domain/money";
import { adjustBalance, balanceWarning } from "../../services/record";
import { RegisterForm, type RegisterValues } from "../components/tx";
import { Icon, Layout, PageHeader } from "../components/ui";
import { href, id, parseMoney, safePath, text, validDate, withFlash } from "../forms";
import { chosenBook, formCategories, pageCtx } from "../page";
import type { WebEnv } from "../app";

type Parsed = { draft: Draft } | { errors: Record<string, string>; values: RegisterValues };

/** Lee y valida el formulario de registro. El libro lo decide la cuenta elegida. */
export function parseRegisterForm(ctx: PersonContext, body: Record<string, unknown>, today: string, existing?: Transaction): Parsed {
  const values = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v ?? "")])) as RegisterValues;
  const errors: Record<string, string> = {};
  const type = (["expense", "income", "transfer"].includes(values.type ?? "") ? values.type : "expense") as Draft["type"];
  const amount = parseMoney(body.amount);
  if (!amount) errors.amount = "Escribe un monto válido, por ejemplo 45.000";
  const date = validDate(body.occurred_on, today);
  if (!date) errors.date = "Elige una fecha de hoy o anterior";

  let accountId: number | null = null;
  let toAccountId: number | null = null;
  let categoryId: number | null = null;
  let bookId: number | null = null;
  if (type === "transfer") {
    const from = ctx.accounts.find((a) => a.id === id(body.from_account_id));
    const to = ctx.accounts.find((a) => a.id === id(body.to_account_id));
    if (!from) errors.account = "Elige de qué cuenta sale la plata";
    if (!to) errors.to = "Elige a qué cuenta va la plata";
    else if (from && to.id === from.id) errors.to = "La cuenta de destino debe ser distinta";
    else if (from && to.book_id !== from.book_id) errors.to = "Las dos cuentas deben ser del mismo libro";
    accountId = from?.id ?? null;
    toAccountId = to?.id ?? null;
    bookId = from?.book_id ?? null;
  } else {
    const acc = ctx.accounts.find((a) => a.id === id(body.account_id) && isSpendable(a));
    if (!acc) errors.account = "Elige de qué cuenta sale o a cuál entra la plata";
    const kind = type === "income" ? "income" : "expense";
    const cat = activeCategories(ctx, kind).find((c) => c.id === id(kind === "income" ? body.category_income : body.category_expense));
    if (!cat) errors.category = "Elige una categoría";
    accountId = acc?.id ?? null;
    categoryId = cat?.id ?? null;
    bookId = acc?.book_id ?? null;
  }
  if (Object.keys(errors).length || !bookId || !amount || !date) return { errors, values };

  const book = ctx.books.find((b) => b.id === bookId)!;
  const members = ctx.householdMembers[book.id] ?? [];
  const wantedPerson = id(body.person_id);
  const personId = book.kind === "household" && wantedPerson && members.includes(wantedPerson) ? wantedPerson : existing?.person_id ?? ctx.person.id;
  const account = ctx.accounts.find((a) => a.id === accountId)!;
  return {
    draft: {
      type, amount, currency: account.currency, description: text(body.description, 120) || "", bookId, categoryId,
      accountId, toAccountId, personId, date, source: "web",
    },
  };
}

function txToValues(t: Transaction): RegisterValues {
  return {
    type: t.type, amount: String(Math.abs(t.amount) / 100).replace(".", ","), description: t.description, occurred_on: t.occurred_on,
    person_id: String(t.person_id ?? ""),
    ...(t.type === "transfer"
      ? { from_account_id: String(t.account_id ?? ""), to_account_id: String(t.to_account_id ?? "") }
      : { account_id: String(t.account_id ?? ""), [t.type === "income" ? "category_income" : "category_expense"]: String(t.category_id ?? "") }),
  };
}

/** Página de confirmación para cuando no hay JavaScript (UI-12). */
const ConfirmPage: FC<{ person: PersonContext["person"]; title: string; message: string; action: string; cancel: string }> = ({ person, title, message, action, cancel }) => (
  <Layout title={title} person={person}>
    <div class="card">
      <h1>{title}</h1>
      <p>{message}</p>
      <form method="post" action={action} class="btn-row">
        <input type="hidden" name="confirmed" value="1" />
        <button type="submit" class="btn btn-danger-solid"><Icon name="trash-2" /> Sí, continuar</button>
        <a class="btn" href={cancel}>Cancelar</a>
      </form>
    </div>
  </Layout>
);

async function ownTx(c: Context<WebEnv>, ctx: PersonContext) {
  const tx = await c.get("app").repos.tx.get(id(c.req.param("id")) ?? 0);
  if (!tx || tx.deleted_at || !ctx.books.some((b) => b.id === tx.book_id)) return null;
  return tx;
}

export function registerRoutes() {
  const r = new Hono<WebEnv>();

  /** Página de registro (sin JS, o cuando el formulario tuvo errores). */
  r.get("/registrar", async (c) => {
    const p = await pageCtx(c);
    const book = chosenBook(c, p.ctx);
    return c.html(
      <Layout title="Registrar" person={p.ctx.person} active="registrar" flash={p.flash}>
        <PageHeader title="Registrar" description="Gasto, ingreso o movimiento entre cuentas." />
        <div class="card">
          <RegisterForm ctx={p.ctx} book={book} categories={await formCategories(c, p.ctx, book)} today={p.today} action="/movimientos" />
        </div>
      </Layout>,
    );
  });

  r.post("/movimientos", async (c) => {
    const p = await pageCtx(c);
    const body = await c.req.parseBody();
    const back = safePath(c.req.query("volver"), "");
    const parsed = parseRegisterForm(p.ctx, body, p.today);
    if ("errors" in parsed) {
      const book = chosenBook(c, p.ctx);
      return c.html(
        <Layout title="Registrar" person={p.ctx.person} active="registrar" flash={{ err: "Revisa los campos marcados" }}>
          <PageHeader title="Registrar" />
          <div class="card">
            <RegisterForm ctx={p.ctx} book={book} categories={await formCategories(c, p.ctx, book)} today={p.today}
              action={`/movimientos${back ? `?volver=${encodeURIComponent(back)}` : ""}`} values={parsed.values} errors={parsed.errors} />
          </div>
        </Layout>,
        422,
      );
    }
    // Saldo insuficiente (LIB-7): avisa una vez; "Guardar igual" reenvía con force=1
    const warning = body.force === "1" ? null : await balanceWarning(c.get("app").repos, p.ctx, parsed.draft);
    if (warning) {
      const book = p.ctx.books.find((b) => b.id === parsed.draft.bookId);
      const values = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v ?? "")])) as RegisterValues;
      return c.html(
        <Layout title="Registrar" person={p.ctx.person} active="registrar">
          <PageHeader title="Registrar" />
          <div class="card">
            <RegisterForm ctx={p.ctx} book={book} categories={await formCategories(c, p.ctx, book)} today={p.today}
              action={`/movimientos${back ? `?volver=${encodeURIComponent(back)}` : ""}`} values={values} warning={warning} />
          </div>
        </Layout>,
        409,
      );
    }
    await c.get("app").repos.tx.insert(parsed.draft, p.ctx.person.id);
    const msg = `Guardado: ${formatMoney(parsed.draft.amount, parsed.draft.currency)}`;
    return c.redirect(withFlash(back || href("/movimientos", { libro: parsed.draft.bookId, mes: parsed.draft.date.slice(0, 7) }), "ok", msg));
  });

  r.get("/movimientos/:id", async (c) => {
    const p = await pageCtx(c);
    const tx = await ownTx(c, p.ctx);
    if (!tx) return c.redirect(withFlash("/movimientos", "err", "Ese movimiento no existe o no tienes acceso"));
    const book = p.ctx.books.find((b) => b.id === tx.book_id);
    const backList = href("/movimientos", { libro: tx.book_id, mes: tx.occurred_on.slice(0, 7) });
    return c.html(
      <Layout title="Editar movimiento" person={p.ctx.person} active="movimientos" flash={p.flash}>
        <a class="btn btn-ghost btn-sm" href={backList}><Icon name="chevron-left" class="icon-sm" /> Volver</a>
        <PageHeader title="Editar movimiento" description={book?.name} />
        <div class="card">
          {tx.type === "adjust" ? (
            <form method="post" action={`/movimientos/${tx.id}`} class="form">
              <input type="hidden" name="type" value="adjust" />
              <div class="field">
                <label for="adj-amount">Monto del ajuste</label>
                <input id="adj-amount" name="amount" inputmode="decimal" required value={String(tx.amount / 100).replace(".", ",")} />
                <span class="hint">Negativo = plata que salió sin registrar; positivo = plata de más.</span>
              </div>
              <div class="field"><label for="adj-desc">Detalle</label><input id="adj-desc" name="description" value={tx.description} maxlength={120} /></div>
              <div class="field"><label for="adj-date">Fecha</label><input id="adj-date" type="date" name="occurred_on" max={p.today} value={tx.occurred_on} required /></div>
              <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> Guardar cambios</button>
            </form>
          ) : (
            <RegisterForm ctx={p.ctx} book={book} categories={await formCategories(c, p.ctx, book)} today={p.today}
              action={`/movimientos/${tx.id}`} submitLabel="Guardar cambios" values={txToValues(tx)} />
          )}
        </div>
        <form method="post" action={`/movimientos/${tx.id}/borrar`} data-confirm="¿Borrar este movimiento? Ya no contará en los totales.">
          <input type="hidden" name="confirmed" value="" />
          <button type="submit" class="btn btn-danger"><Icon name="trash-2" /> Borrar movimiento</button>
        </form>
      </Layout>,
    );
  });

  r.post("/movimientos/:id", async (c) => {
    const p = await pageCtx(c);
    const tx = await ownTx(c, p.ctx);
    if (!tx) return c.redirect(withFlash("/movimientos", "err", "Ese movimiento no existe o no tienes acceso"));
    const body = await c.req.parseBody();
    const repos = c.get("app").repos;
    if (tx.type === "adjust") {
      const amount = parseMoney(body.amount, { allowNegative: true });
      const date = validDate(body.occurred_on, p.today);
      if (!amount || !date) return c.redirect(withFlash(`/movimientos/${tx.id}`, "err", "Revisa el monto y la fecha"));
      await repos.tx.update(tx.id, {
        type: "adjust", amount, currency: tx.currency, description: text(body.description, 120), bookId: tx.book_id, categoryId: null,
        accountId: tx.account_id, toAccountId: null, personId: tx.person_id, date, source: tx.source,
      });
    } else {
      const parsed = parseRegisterForm(p.ctx, body, p.today, tx);
      if ("errors" in parsed) return c.redirect(withFlash(`/movimientos/${tx.id}`, "err", Object.values(parsed.errors)[0]));
      await repos.tx.update(tx.id, { ...parsed.draft, source: tx.source });
    }
    return c.redirect(withFlash(href("/movimientos", { libro: tx.book_id, mes: tx.occurred_on.slice(0, 7) }), "ok", "Cambios guardados"));
  });

  r.post("/movimientos/:id/borrar", async (c) => {
    const p = await pageCtx(c);
    const tx = await ownTx(c, p.ctx);
    if (!tx) return c.redirect("/movimientos");
    const body = await c.req.parseBody();
    if (body.confirmed !== "1") {
      return c.html(<ConfirmPage person={p.ctx.person} title="¿Borrar este movimiento?" message={`${tx.description || "Movimiento"} · ${formatMoney(Math.abs(tx.amount), tx.currency)}`} action={`/movimientos/${tx.id}/borrar`} cancel={`/movimientos/${tx.id}`} />);
    }
    await c.get("app").repos.tx.softDelete(tx.id);
    return c.redirect(withFlash(href("/movimientos", { libro: tx.book_id, mes: tx.occurred_on.slice(0, 7) }), "ok", "Movimiento borrado"));
  });

  /** "¿No cuadra? Ajustar": registra la diferencia como gasto no registrado o ajuste a favor (LIB-4). */
  r.post("/cuentas/:id/ajustar", async (c) => {
    const p = await pageCtx(c);
    const account = p.ctx.accounts.find((a) => a.id === id(c.req.param("id")));
    if (!account) return c.redirect("/");
    const body = await c.req.parseBody();
    const real = parseMoney(body.real, { allowNegative: true, allowZero: true });
    const back = href("/", { libro: account.book_id });
    if (real === null) return c.redirect(withFlash(back, "err", "Escribe el saldo real, por ejemplo 85.000"));
    const res = await adjustBalance(c.get("app").repos, p.ctx, account, real, p.today, "web");
    return c.redirect(withFlash(back, "ok", res.opening ? `Saldo inicial de ${account.name}: ${formatMoney(real, account.currency)}` : res.id === null ? `${account.name} ya cuadraba` : `${account.name} ajustada a ${formatMoney(real, account.currency)}`));
  });

  return r;
}
