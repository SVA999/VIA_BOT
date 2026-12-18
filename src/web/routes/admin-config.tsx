/** Administrar → Cuentas (por libro) y Categorías globales (spec 006). */
import { Hono, type Context } from "hono";
import type { FC } from "hono/jsx";
import { formatMoney } from "../../domain/money";
import { clampPage, paginate, PAGE_SIZES } from "../../domain/pagination";
import type { Account, AccountKind, Category } from "../../domain/types";
import { saveCategory } from "../../services/categories";
import { Disclosure, Empty, Icon, Pagination } from "../components/ui";
import { href, id, parseMoney, text, withFlash } from "../forms";
import { pageCtx } from "../page";
import { AdminLayout, bookLabel } from "./admin";
import type { WebEnv } from "../app";

export const KIND_LABEL: Record<AccountKind, string> = {
  cash: "Efectivo",
  bank: "Banco (débito / ahorros)",
  wallet: "Billetera (Nequi, Daviplata)",
  savings: "Ahorro",
  credit: "Tarjeta de crédito",
  debt: "Deuda (crédito, moto…)",
  receivable: "Me deben (préstamo dado)",
  other: "Otra",
};
const KINDS = Object.keys(KIND_LABEL) as AccountKind[];

const AccountFields: FC<{ a?: Account; prefix: string }> = ({ a, prefix }) => (
  <div class="form-grid">
    <div class="field"><label for={`${prefix}-n`}>Nombre</label><input id={`${prefix}-n`} name="name" value={a?.name ?? ""} required maxlength={60} placeholder="Nequi" /></div>
    <div class="field"><label for={`${prefix}-k`}>Tipo</label>
      <select id={`${prefix}-k`} name="kind">{KINDS.map((k) => <option value={k} selected={(a?.kind ?? "bank") === k}>{KIND_LABEL[k]}</option>)}</select></div>
    <div class="field"><label for={`${prefix}-c`}>Moneda</label>
      <select id={`${prefix}-c`} name="currency">{["COP", "USD", "EUR"].map((c) => <option value={c} selected={(a?.currency ?? "COP") === c}>{c}</option>)}</select></div>
    <div class="field"><label for={`${prefix}-o`}>Saldo inicial</label><input id={`${prefix}-o`} name="opening_balance" inputmode="decimal" value={a ? String(a.opening_balance / 100) : "0"} />
      <span class="hint">Lo que había el día que empezaste a usar VIA. Deudas: en negativo (ej. -6.000.000).</span></div>
    <div class="field span-2"><label for={`${prefix}-a`}>Otros nombres</label><input id={`${prefix}-a`} name="aliases" value={a?.aliases ?? ""} placeholder="nequi, neki" />
      <span class="hint">Palabras con las que se reconoce en el chat: "45000 mercado neki".</span></div>
    <label class="check"><input type="checkbox" name="is_default" checked={Boolean(a?.is_default)} /> Cuenta por defecto del libro</label>
    {a ? <label class="check"><input type="checkbox" name="active" checked={Boolean(a.active)} /> Activa</label> : null}
  </div>
);

const CategoryFields: FC<{ c?: Category; prefix: string }> = ({ c, prefix }) => (
  <div class="form-grid">
    <div class="field"><label for={`${prefix}-e`}>Emoji</label><input id={`${prefix}-e`} name="emoji" value={c?.emoji ?? ""} maxlength={8} /></div>
    <div class="field"><label for={`${prefix}-n`}>Nombre</label><input id={`${prefix}-n`} name="name" value={c?.name ?? ""} required maxlength={40} /></div>
    <div class="field"><label for={`${prefix}-k`}>Tipo</label>
      <select id={`${prefix}-k`} name="kind"><option value="expense" selected={(c?.kind ?? "expense") === "expense"}>Gasto</option><option value="income" selected={c?.kind === "income"}>Ingreso</option></select></div>
    <div class="field span-2"><label for={`${prefix}-a`}>Palabras clave</label><input id={`${prefix}-a`} name="aliases" value={c?.aliases ?? ""} placeholder="mercado, d1, ara" />
      <span class="hint">Si alguien escribe una de estas palabras, el gasto va a esta categoría sin usar IA. No pueden repetirse en otra categoría.</span></div>
    {c ? <label class="check"><input type="checkbox" name="active" checked={Boolean(c.active)} /> Activa (archivarla no borra los movimientos viejos)</label> : null}
  </div>
);

function accountFromBody(body: Record<string, unknown>) {
  const opening = parseMoney(body.opening_balance, { allowNegative: true, allowZero: true });
  return {
    name: text(body.name, 60),
    kind: (KINDS.includes(String(body.kind) as AccountKind) ? String(body.kind) : "bank") as AccountKind,
    currency: ["COP", "USD", "EUR"].includes(String(body.currency)) ? String(body.currency) : "COP",
    opening_balance: opening ?? 0,
    openingValid: opening !== null || !String(body.opening_balance ?? "").trim(),
    aliases: text(body.aliases, 200).toLowerCase(),
    is_default: body.is_default ? 1 : 0,
  };
}

export function configRoutes() {
  const r = new Hono<WebEnv>();

  /* ───────────── Cuentas: lista de libros ───────────── */
  r.get("/cuentas", async (c) => {
    const repos = c.get("app").repos;
    const p = await pageCtx(c);
    const [books, people] = await Promise.all([repos.books.list(), repos.people.list()]);
    const page = paginate(books, c.req.query("pagina"), PAGE_SIZES.admin);
    return c.html(
      <AdminLayout me={p.ctx.person} current="cuentas" flash={p.flash}>
        <section class="card" aria-labelledby="h-books">
          <div class="card-head"><h2 id="h-books"><Icon name="wallet" /> Libros</h2></div>
          <p class="small muted">Las cuentas son de cada libro. Puedes configurar las de todos, pero los movimientos personales solo los ve su dueño.</p>
          <ul class="rows">
            {page.items.map((b) => (
              <li><a class="row row-link" href={`/admin/libros/${b.id}`}>
                <span class="row-name"><Icon name={b.kind === "household" ? "house" : "user"} /> <span>{bookLabel(b, people)}</span></span>
                <Icon name="chevron-right" />
              </a></li>
            ))}
          </ul>
          <Pagination page={page.page} pages={page.pages} total={page.total} noun="libros" hrefFor={(n) => href("/admin/cuentas", { pagina: n })} />
        </section>
      </AdminLayout>,
    );
  });

  r.get("/libros/:id", async (c) => {
    const repos = c.get("app").repos;
    const p = await pageCtx(c);
    const book = await repos.books.get(id(c.req.param("id")) ?? 0);
    if (!book) return c.redirect("/admin/cuentas");
    const total = await repos.accounts.countByBook(book.id, true);
    const { page, pages, offset } = clampPage(c.req.query("pagina"), total, PAGE_SIZES.admin);
    const [accounts, people] = await Promise.all([repos.accounts.listByBook(book.id, { includeInactive: true, limit: PAGE_SIZES.admin, offset }), repos.people.list()]);
    return c.html(
      <AdminLayout me={p.ctx.person} current="cuentas" flash={p.flash}>
        <a class="btn btn-ghost btn-sm" href="/admin/cuentas"><Icon name="chevron-left" class="icon-sm" /> Libros</a>
        <section class="card" aria-labelledby="h-acc">
          <div class="card-head"><h2 id="h-acc"><Icon name={book.kind === "household" ? "house" : "user"} /> {bookLabel(book, people)}</h2></div>
          {accounts.length ? (
            <ul class="rows">
              {accounts.map((a) => (
                <li class="row">
                  <span class="row-name"><span>{a.name}</span> <span class="tag">{KIND_LABEL[a.kind]}</span>{a.is_default ? <span class="tag tag--ok">por defecto</span> : null}{a.active ? null : <span class="tag">archivada</span>}</span>
                  <span class="small muted">inicial {formatMoney(a.opening_balance, a.currency)}</span>
                  <div class="span-2"><Disclosure title="Editar" icon="pencil">
                    <form method="post" action={`/admin/cuentas/${a.id}`} class="form"><AccountFields a={a} prefix={`a${a.id}`} />
                      <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> Guardar</button></form>
                  </Disclosure></div>
                </li>
              ))}
            </ul>
          ) : <Empty icon="wallet" title="Este libro no tiene cuentas" />}
          <Pagination page={page} pages={pages} total={total} noun="cuentas" hrefFor={(n) => href(`/admin/libros/${book.id}`, { pagina: n })} />
        </section>
        <Disclosure title="Agregar cuenta" icon="plus">
          <form method="post" action={`/admin/libros/${book.id}/cuentas`} class="form"><AccountFields prefix="new" />
            <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="plus" /> Agregar</button></form>
        </Disclosure>
      </AdminLayout>,
    );
  });

  r.post("/libros/:id/cuentas", async (c) => {
    const repos = c.get("app").repos;
    const book = await repos.books.get(id(c.req.param("id")) ?? 0);
    if (!book) return c.redirect("/admin/cuentas");
    const a = accountFromBody(await c.req.parseBody());
    const back = `/admin/libros/${book.id}`;
    if (!a.name || !a.openingValid) return c.redirect(withFlash(back, "err", "Revisa el nombre y el saldo inicial"));
    await repos.accounts.insert({ bookId: book.id, name: a.name, kind: a.kind, currency: a.currency, opening: a.opening_balance, aliases: a.aliases, isDefault: Boolean(a.is_default) });
    return c.redirect(withFlash(back, "ok", `Cuenta "${a.name}" agregada`));
  });

  r.post("/cuentas/:id", async (c) => {
    const repos = c.get("app").repos;
    const existing = await repos.accounts.get(id(c.req.param("id")) ?? 0);
    if (!existing) return c.redirect("/admin/cuentas");
    const body = await c.req.parseBody();
    const a = accountFromBody(body);
    const back = `/admin/libros/${existing.book_id}`;
    if (!a.openingValid) return c.redirect(withFlash(back, "err", "El saldo inicial no es válido"));
    await repos.accounts.update(existing.id, {
      name: a.name || existing.name, kind: a.kind, currency: a.currency, opening_balance: a.opening_balance, aliases: a.aliases,
      is_default: a.is_default, active: body.active ? 1 : 0,
    });
    return c.redirect(withFlash(back, "ok", "Cuenta actualizada"));
  });

  /* ───────────── Categorías globales ───────────── */
  r.get("/categorias", async (c) => {
    const repos = c.get("app").repos;
    const p = await pageCtx(c);
    const total = await repos.categories.count();
    const { page, pages, offset } = clampPage(c.req.query("pagina"), total, PAGE_SIZES.admin);
    const cats = await repos.categories.list({ limit: PAGE_SIZES.admin, offset });
    return c.html(
      <AdminLayout me={p.ctx.person} current="categorias" flash={p.flash}>
        <section class="card" aria-labelledby="h-cat">
          <div class="card-head"><h2 id="h-cat"><Icon name="tag" /> Categorías</h2></div>
          <p class="small muted">Son las mismas para toda la familia. En el chat aparecen primero las más usadas en cada libro.</p>
          <ul class="rows">
            {cats.map((cat) => (
              <li class="row">
                <span class="row-name"><span class="emoji" aria-hidden="true">{cat.emoji}</span><span>{cat.name}</span> <span class="tag">{cat.kind === "income" ? "ingreso" : "gasto"}</span>{cat.active ? null : <span class="tag">archivada</span>}</span>
                <span class="small muted">{cat.aliases.split(",").slice(0, 3).join(", ")}</span>
                <div class="span-2"><Disclosure title="Editar" icon="pencil">
                  <form method="post" action={`/admin/categorias/${cat.id}`} class="form"><CategoryFields c={cat} prefix={`c${cat.id}`} />
                    <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> Guardar</button></form>
                </Disclosure></div>
              </li>
            ))}
          </ul>
          <Pagination page={page} pages={pages} total={total} noun="categorías" hrefFor={(n) => href("/admin/categorias", { pagina: n })} />
        </section>
        <Disclosure title="Agregar categoría" icon="plus">
          <form method="post" action="/admin/categorias" class="form"><CategoryFields prefix="newc" />
            <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="plus" /> Agregar</button></form>
        </Disclosure>
      </AdminLayout>,
    );
  });

  /** Crear (sin id) o editar una categoría; rechaza palabras clave repetidas (CAT-4). */
  async function saveFromForm(c: Context<WebEnv>, catId?: number) {
    const body = await c.req.parseBody();
    const res = await saveCategory(c.get("app").repos, {
      id: catId, name: text(body.name, 40), kind: body.kind === "income" ? "income" : "expense", emoji: text(body.emoji, 8),
      aliases: text(body.aliases, 500), active: catId ? Boolean(body.active) : true,
    });
    return c.redirect("error" in res ? withFlash("/admin/categorias", "err", res.error) : withFlash("/admin/categorias", "ok", "Categoría guardada"));
  }
  r.post("/categorias", (c) => saveFromForm(c));
  r.post("/categorias/:id", (c) => saveFromForm(c, id(c.req.param("id")) ?? undefined));

  return r;
}
