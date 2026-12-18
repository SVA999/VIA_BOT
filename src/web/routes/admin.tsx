/** Administrar (solo admin): personas, hogares, cuentas y categorías. */
import { Hono } from "hono";
import type { FC } from "hono/jsx";
import { clampPage, PAGE_SIZES } from "../../domain/pagination";
import type { Book, Person } from "../../domain/types";
import { addToHousehold, createHousehold, invitePerson, removeFromHousehold } from "../../services/people";
import { Disclosure, Empty, Icon, Layout, PageHeader, Pagination, type Flash } from "../components/ui";
import { href, id, text, withFlash } from "../forms";
import { pageCtx } from "../page";
import { configRoutes } from "./admin-config";
import { MessagePage } from "./auth";
import type { WebEnv } from "../app";

// Precios de Claude Haiku 5.5 por millón de tokens (USD)
const AI_PRICE_IN = 0.1;
const AI_PRICE_OUT = 0.5;

export const AdminTabs: FC<{ current: "personas" | "hogares" | "cuentas" | "categorias" }> = ({ current }) => (
  <nav class="tabs" aria-label="Secciones de administración">
    {([["personas", "/admin", "Personas"], ["hogares", "/admin/hogares", "Hogares"], ["cuentas", "/admin/cuentas", "Cuentas"], ["categorias", "/admin/categorias", "Categorías"]] as const).map(([k, h, l]) => (
      <a class="tab" href={h} aria-current={current === k ? "page" : undefined}>{l}</a>
    ))}
  </nav>
);

export const AdminLayout: FC<{ me: Person; current: "personas" | "hogares" | "cuentas" | "categorias"; flash?: Flash; children?: unknown }> = ({ me, current, flash, children }) => (
  <Layout title="Administrar" person={me} active="admin" flash={flash}>
    <PageHeader title="Administrar" description="Personas, hogares, cuentas y categorías de la familia." />
    <AdminTabs current={current} />
    {children as never}
  </Layout>
);

export function bookLabel(b: Book, people: Person[]) {
  return b.kind === "personal" ? `Personal de ${people.find((p) => p.id === b.owner_person_id)?.name ?? "?"}` : b.name;
}

export function adminRoutes() {
  const r = new Hono<WebEnv>();
  r.use("*", async (c, next) => {
    if (!c.get("person").is_admin) return c.html(<MessagePage title="Sin permiso" body="Esta sección es solo para el administrador." person={c.get("person")} />, 403);
    await next();
  });

  /* ───────────── Personas ───────────── */
  r.get("/", async (c) => {
    const app = c.get("app");
    const repos = app.repos;
    const p = await pageCtx(c);
    const total = await repos.people.count();
    const { page, pages, offset } = clampPage(c.req.query("pagina"), total, PAGE_SIZES.admin);
    const [people, books, households, members, ai] = await Promise.all([
      repos.people.list({ limit: PAGE_SIZES.admin, offset }),
      repos.books.list(),
      repos.households.list(),
      repos.households.members(),
      repos.activity.aiUsageSince(`${p.today.slice(0, 7)}-01`),
    ]);
    const allPeople = await repos.people.list();
    const cost = (ai.input_tokens * AI_PRICE_IN + ai.output_tokens * AI_PRICE_OUT) / 1_000_000;
    const invitedId = id(c.req.query("invitado"));
    const code = c.req.query("codigo");
    const invited = invitedId && code && /^[A-Za-z0-9]{8,20}$/.test(code) ? allPeople.find((x) => x.id === invitedId) : undefined;
    const me = await app.repos.people.get(p.ctx.person.id);
    const bot = invited ? await c.get("botUsername")() : null;

    return c.html(
      <AdminLayout me={me!} current="personas" flash={p.flash}>
        {invited ? (
          <div class="card" role="status">
            <h2><Icon name="link" /> Invitación para {invited.name}</h2>
            <p class="muted">Reenvíale este enlace por WhatsApp. Sirve 7 días y una sola vez.</p>
            <input readonly value={`https://t.me/${bot ?? "TU_BOT"}?start=${code}`} aria-label="Enlace de invitación" />
          </div>
        ) : null}
        <section class="card" aria-labelledby="h-people">
          <div class="card-head"><h2 id="h-people"><Icon name="users" /> Personas</h2></div>
          <ul class="rows">
            {people.map((person) => (
              <li class="row">
                <span class="row-name">
                  <span>{person.name}</span>
                  {person.is_admin ? <span class="tag">admin</span> : null}
                  {person.active ? null : <span class="tag">inactiva</span>}
                </span>
                <span class="small muted">{person.telegram_id ? "Conectada" : "Sin conectar"} · {person.reminder_enabled ? `${person.reminder_hour}:00` : "sin recordatorio"}</span>
                <div class="span-2">
                  <Disclosure title="Editar" icon="pencil">
                    <form method="post" action={`/admin/personas/${person.id}`} class="form">
                      <div class="form-grid">
                        <div class="field"><label for={`pn-${person.id}`}>Nombre</label><input id={`pn-${person.id}`} name="name" value={person.name} required maxlength={40} /></div>
                        <div class="field"><label for={`pa-${person.id}`}>Otros nombres</label><input id={`pa-${person.id}`} name="aliases" value={person.aliases} placeholder="mamá, ma" />
                          <span class="hint">Para registrar a su nombre: "mamá 20000 droguería".</span></div>
                        <div class="field"><label for={`pr-${person.id}`}>Recordatorio diario</label>
                          <select id={`pr-${person.id}`} name="reminder_hour"><option value="off" selected={!person.reminder_enabled}>Apagado</option>
                            {Array.from({ length: 24 }, (_, h) => <option value={String(h)} selected={Boolean(person.reminder_enabled) && person.reminder_hour === h}>{h}:00</option>)}</select></div>
                        <div class="field"><label for={`pb-${person.id}`}>Guardar sus gastos por defecto en</label>
                          <select id={`pb-${person.id}`} name="default_book_id">
                            {books.filter((b) => (b.kind === "personal" ? b.owner_person_id === person.id : members.some((m) => m.household_id === b.household_id && m.person_id === person.id)))
                              .map((b) => <option value={String(b.id)} selected={person.default_book_id === b.id}>{bookLabel(b, allPeople)}</option>)}
                          </select></div>
                      </div>
                      <label class="check"><input type="checkbox" name="weekly_summary" checked={Boolean(person.weekly_summary)} /> Resumen semanal y mensual</label>
                      {person.id !== p.ctx.person.id ? (
                        <>
                          <label class="check"><input type="checkbox" name="is_admin" checked={Boolean(person.is_admin)} /> Administrador</label>
                          <label class="check"><input type="checkbox" name="active" checked={Boolean(person.active)} /> Activa (si la desactivas, ya no puede usar el bot ni el panel)</label>
                        </>
                      ) : null}
                      <div class="btn-row">
                        <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> Guardar</button>
                      </div>
                    </form>
                    {person.telegram_id ? null : (
                      <form method="post" action={`/admin/personas/${person.id}/invitacion`}>
                        <button type="submit" class="btn btn-sm"><Icon name="link" class="icon-sm" /> Generar enlace de invitación</button>
                      </form>
                    )}
                  </Disclosure>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} pages={pages} total={total} noun="personas" hrefFor={(n) => href("/admin", { pagina: n })} />
        </section>

        <Disclosure title="Agregar persona" icon="plus" open={total <= 1}>
          <form method="post" action="/admin/personas" class="form">
            <div class="form-grid">
              <div class="field"><label for="np-name">Nombre</label><input id="np-name" name="name" required maxlength={40} placeholder="Mamá" /></div>
              <div class="field"><label for="np-al">Otros nombres</label><input id="np-al" name="aliases" placeholder="mama, ma" /></div>
              <div class="field span-2"><label for="np-h">Agregar al hogar</label>
                <select id="np-h" name="household_id"><option value="">Solo libro personal</option>{households.map((h) => <option value={String(h.id)}>{h.name}</option>)}</select>
                <span class="hint">Cada persona tiene su libro personal privado. En un hogar, además ve y registra en el libro compartido.</span></div>
            </div>
            <button type="submit" class="btn btn-action" data-loading="Creando…"><Icon name="plus" /> Crear e invitar</button>
          </form>
        </Disclosure>

        <section class="card" aria-labelledby="h-ai">
          <div class="card-head"><h2 id="h-ai"><Icon name="info" /> Uso de IA este mes</h2></div>
          <p class="small muted">Proveedor activo: <strong>{app.ai.provider === "anthropic" ? "Claude (Haiku 5.5)" : app.ai.provider === "gemini" ? "Gemini (solo pruebas)" : "Ninguno: solo formato simple"}</strong></p>
          {ai.calls ? (
            <p>{ai.calls} lecturas ({ai.photos} fotos){ai.other_calls ? ` · ${ai.other_calls} con Gemini (gratis)` : ""}. Costo estimado de Claude: <strong>US${cost.toFixed(3)}</strong> (≈ ${Math.round(cost * 4000).toLocaleString("es-CO")} COP).</p>
          ) : <p class="muted">Sin uso de IA este mes. Los mensajes tipo "45000 mercado efectivo" no la necesitan.</p>}
        </section>
      </AdminLayout>,
    );
  });

  r.post("/personas", async (c) => {
    const body = await c.req.parseBody();
    const name = text(body.name, 40);
    if (!name) return c.redirect(withFlash("/admin", "err", "Escribe el nombre"));
    const res = await invitePerson(c.get("app").repos, name, { householdId: id(body.household_id), aliases: text(body.aliases, 200) });
    if (res.alreadyConnected) return c.redirect(withFlash("/admin", "err", `${res.person.name} ya está conectada`));
    return c.redirect(href("/admin", { invitado: res.person.id, codigo: res.code }));
  });

  r.post("/personas/:id", async (c) => {
    const repos = c.get("app").repos;
    const personId = id(c.req.param("id"));
    const person = personId ? await repos.people.get(personId) : null;
    if (!person) return c.redirect("/admin");
    const body = await c.req.parseBody();
    const isMe = person.id === c.get("person").id;
    const reminder = String(body.reminder_hour ?? "off");
    const hour = Number(reminder);
    const bookId = id(body.default_book_id);
    const visible = bookId ? (await repos.books.visibleTo(person.id)).some((b) => b.id === bookId) : false;
    await repos.people.update(person.id, {
      name: text(body.name, 40) || person.name,
      aliases: text(body.aliases, 200),
      weekly_summary: body.weekly_summary ? 1 : 0,
      reminder_enabled: reminder === "off" ? 0 : 1,
      ...(reminder !== "off" && Number.isInteger(hour) && hour >= 0 && hour <= 23 ? { reminder_hour: hour } : {}),
      ...(visible ? { default_book_id: bookId } : {}),
      ...(isMe ? {} : { is_admin: body.is_admin ? 1 : 0, active: body.active ? 1 : 0 }),
    });
    return c.redirect(withFlash("/admin", "ok", `${person.name} actualizada`));
  });

  r.post("/personas/:id/invitacion", async (c) => {
    const repos = c.get("app").repos;
    const person = await repos.people.get(id(c.req.param("id")) ?? 0);
    if (!person) return c.redirect("/admin");
    return c.redirect(href("/admin", { invitado: person.id, codigo: await repos.auth.createInvite(person.id) }));
  });

  /* ───────────── Hogares ───────────── */
  r.get("/hogares", async (c) => {
    const repos = c.get("app").repos;
    const p = await pageCtx(c);
    const total = await repos.households.count();
    const { page, pages, offset } = clampPage(c.req.query("pagina"), total, PAGE_SIZES.admin);
    const [households, members, people, books] = await Promise.all([
      repos.households.list({ limit: PAGE_SIZES.admin, offset }), repos.households.members(), repos.people.list(), repos.books.list(),
    ]);
    return c.html(
      <AdminLayout me={p.ctx.person} current="hogares" flash={p.flash}>
        {households.length ? households.map((h) => {
          const ids = members.filter((m) => m.household_id === h.id).map((m) => m.person_id);
          const book = books.find((b) => b.household_id === h.id);
          return (
            <section class="card" aria-labelledby={`h-${h.id}`}>
              <div class="card-head"><h2 id={`h-${h.id}`}><Icon name="house" /> {h.name}</h2>{book ? <a href={`/admin/libros/${book.id}`}>Cuentas <Icon name="chevron-right" class="icon-sm" /></a> : null}</div>
              <ul class="rows">
                {ids.map((pid) => (
                  <li class="row">
                    <span class="row-name">{people.find((x) => x.id === pid)?.name}</span>
                    <form method="post" action={`/admin/hogares/${h.id}/quitar/${pid}`} data-confirm="¿Quitar del hogar? Sus registros se conservan.">
                      <input type="hidden" name="confirmed" value="" />
                      <button type="submit" class="btn btn-sm btn-danger"><Icon name="x" class="icon-sm" /> Quitar</button>
                    </form>
                  </li>
                ))}
              </ul>
              {!ids.length ? <p class="muted">Sin miembros todavía.</p> : null}
              <form method="post" action={`/admin/hogares/${h.id}/miembros`} class="btn-row">
                <label class="sr-only" for={`add-${h.id}`}>Persona para agregar</label>
                <select id={`add-${h.id}`} name="person_id">{people.filter((x) => !ids.includes(x.id) && x.active).map((x) => <option value={String(x.id)}>{x.name}</option>)}</select>
                <button type="submit" class="btn"><Icon name="plus" class="icon-sm" /> Agregar</button>
              </form>
            </section>
          );
        }) : <div class="card"><Empty icon="house" title="Todavía no hay hogares" text="Crea uno para que la familia comparta un libro de gastos." /></div>}
        <Pagination page={page} pages={pages} total={total} noun="hogares" hrefFor={(n) => href("/admin/hogares", { pagina: n })} />
        <Disclosure title="Crear hogar" icon="plus" open={!total}>
          <form method="post" action="/admin/hogares" class="btn-row">
            <label class="sr-only" for="nh">Nombre del hogar</label>
            <input id="nh" name="name" required maxlength={40} placeholder="Casa" />
            <button type="submit" class="btn btn-action"><Icon name="plus" /> Crear</button>
          </form>
        </Disclosure>
      </AdminLayout>,
    );
  });

  r.post("/hogares", async (c) => {
    const name = text((await c.req.parseBody()).name, 40);
    if (!name) return c.redirect(withFlash("/admin/hogares", "err", "Escribe el nombre del hogar"));
    await createHousehold(c.get("app").repos, name);
    return c.redirect(withFlash("/admin/hogares", "ok", `Hogar "${name}" creado. Ahora agrega a sus miembros.`));
  });

  r.post("/hogares/:id/miembros", async (c) => {
    const personId = id((await c.req.parseBody()).person_id);
    const householdId = id(c.req.param("id"));
    if (personId && householdId) await addToHousehold(c.get("app").repos, householdId, personId);
    return c.redirect(withFlash("/admin/hogares", "ok", "Miembro agregado"));
  });

  r.post("/hogares/:id/quitar/:pid", async (c) => {
    const body = await c.req.parseBody();
    const householdId = id(c.req.param("id"));
    const personId = id(c.req.param("pid"));
    if (!householdId || !personId) return c.redirect("/admin/hogares");
    if (body.confirmed !== "1") {
      return c.html(
        <Layout title="Quitar del hogar" person={c.get("person")}>
          <div class="card"><h1>¿Quitar del hogar?</h1><p>Sus registros se conservan; solo deja de ver y registrar en el libro del hogar.</p>
            <form method="post" action={`/admin/hogares/${householdId}/quitar/${personId}`} class="btn-row">
              <input type="hidden" name="confirmed" value="1" />
              <button type="submit" class="btn btn-danger-solid">Sí, quitar</button><a class="btn" href="/admin/hogares">Cancelar</a>
            </form></div>
        </Layout>,
      );
    }
    await removeFromHousehold(c.get("app").repos, householdId, personId);
    return c.redirect(withFlash("/admin/hogares", "ok", "Miembro quitado del hogar"));
  });

  r.route("/", configRoutes());
  return r;
}
