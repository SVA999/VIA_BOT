/** Pagos fijos: ingresos, suscripciones y cuotas que se repiten (spec 012, PROG-7, PROG-8). */
import { Hono, type Context } from "hono";
import type { FC } from "hono/jsx";
import { formatMoney } from "../../domain/money";
import { daysUntil, type Schedule, type ScheduleGroup } from "../../domain/schedules";
import { activeCategories, isLiability, isSpendable, type PersonContext } from "../../domain/types";
import {
  buildSchedule, canUseSchedule, createSchedule, hasPastOccurrence, listSchedules, type ScheduleInput, type ScheduleView,
} from "../../services/schedules";
import { Disclosure, Empty, Icon, Layout, PageHeader } from "../components/ui";
import { id, parseMoney, text, withFlash } from "../forms";
import { pageCtx, registerSheet } from "../page";
import { defaultBook } from "../../services/context";
import type { WebEnv } from "../app";

const GROUPS: Array<{ key: ScheduleGroup; title: string; icon: string; empty: string }> = [
  { key: "income", title: "Ingresos fijos", icon: "trending-up", empty: "Sueldo, bonos, arriendos que reciben…" },
  { key: "subscription", title: "Suscripciones", icon: "repeat", empty: "Netflix, Spotify, plan de celular…" },
  { key: "payment", title: "Pagos y cuotas", icon: "landmark", empty: "Arriendo, servicios, cuotas de deudas, tarjeta…" },
];
const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const isoDay = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) && !Number.isNaN(Date.parse(String(v))) ? String(v) : null);

function dayLabel(s: Pick<Schedule, "frequency" | "day" | "month">): string {
  const day = s.day === 0 ? "el último día" : `el día ${s.day}`;
  return s.frequency === "yearly" ? `Cada año, ${day} de ${MONTHS[(s.month ?? 1) - 1].toLowerCase()}` : `Cada mes, ${day}`;
}

/** Formulario de crear o editar (UI-6 + frecuencia, día, modo y desde/hasta). Funciona sin JS. */
const ScheduleForm: FC<{ ctx: PersonContext; today: string; s?: Schedule; prefix: string }> = ({ ctx, today, s, prefix }) => {
  const f = (name: string) => `${prefix}-${name}`;
  const money = ctx.accounts.filter((a) => a.active && isSpendable(a));
  const debts = ctx.accounts.filter((a) => a.active && isLiability(a));
  const book = (bookId: number) => (ctx.books.length > 1 ? ` (${ctx.books.find((b) => b.id === bookId)?.name ?? ""})` : "");
  const seg = (name: string, legend: string, opts: Array<[string, string]>, value: string) => (
    <fieldset class={`segmented ${opts.length === 2 ? "segmented--2" : ""} span-2`}>
      <legend>{legend}</legend>
      {opts.map(([v, label]) => <label><input type="radio" name={name} value={v} checked={value === v} />{label}</label>)}
    </fieldset>
  );
  const amount = s ? formatMoney(s.amount, s.currency).replace(/^[^\d]+/, "") : "";
  return (
    <form method="post" action={s ? `/fijos/${s.id}` : "/fijos"} class="form register schedule-form">
      <div class="form-grid">
        {seg("type", "¿Qué es?", [["expense", "Gasto"], ["income", "Ingreso"], ["transfer", "Pago a deuda"]], s?.type ?? "expense")}
        <div class="field"><label for={f("name")}>Nombre</label>
          <input id={f("name")} name="name" required maxlength={60} value={s?.name ?? ""} placeholder="Ej: Netflix, Bono mercado" /></div>
        <div class="field"><label for={f("amount")}>Monto</label>
          <input id={f("amount")} name="amount" inputmode="decimal" autocomplete="off" required value={amount} placeholder="45.000" data-money />
          <output class="money-preview" for={f("amount")}></output></div>
        <div class="field"><label for={f("account")}>Cuenta</label>
          <select id={f("account")} name="account_id" required>
            <option value="">Elige la cuenta</option>
            {money.map((a) => <option value={String(a.id)} selected={s?.account_id === a.id}>{a.name}{book(a.book_id)}</option>)}
          </select></div>
        <div class="field" data-show="expense"><label for={f("cat-e")}>Categoría</label>
          <select id={f("cat-e")} name="category_expense">
            <option value="">Elige la categoría</option>
            {activeCategories(ctx, "expense").map((c) => <option value={String(c.id)} selected={s?.category_id === c.id}>{c.emoji} {c.name}</option>)}
          </select></div>
        <div class="field" data-show="income"><label for={f("cat-i")}>Categoría</label>
          <select id={f("cat-i")} name="category_income">
            <option value="">Elige la categoría</option>
            {activeCategories(ctx, "income").map((c) => <option value={String(c.id)} selected={s?.category_id === c.id}>{c.emoji} {c.name}</option>)}
          </select></div>
        <div class="field" data-show="transfer"><label for={f("to")}>Deuda o tarjeta que se paga</label>
          <select id={f("to")} name="to_account_id">
            <option value="">Elige la deuda o tarjeta</option>
            {debts.map((a) => <option value={String(a.id)} selected={s?.to_account_id === a.id}>{a.name}{book(a.book_id)}</option>)}
          </select>
          <span class="hint">Termina solo cuando la deuda llega a cero.</span></div>
        {seg("frequency", "¿Cada cuánto?", [["monthly", "Cada mes"], ["yearly", "Cada año"]], s?.frequency ?? "monthly")}
        <div class="field"><label for={f("day")}>Día</label>
          <select id={f("day")} name="day">
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option value={String(d)} selected={(s?.day ?? Number(today.slice(8, 10))) === d}>{d}</option>)}
            <option value="0" selected={s?.day === 0 || (!s && Number(today.slice(8, 10)) > 28)}>Último día del mes</option>
          </select></div>
        <div class="field" data-yearly><label for={f("month")}>Mes</label>
          <select id={f("month")} name="month">
            {MONTHS.map((m, i) => <option value={String(i + 1)} selected={(s?.month ?? Number(today.slice(5, 7))) === i + 1}>{m}</option>)}
          </select></div>
        {seg("mode", "¿Qué hago ese día?", [["auto", "Registrarlo solo"], ["remind", "Preguntarme"]], s?.mode ?? "auto")}
        <p class="hint span-2 mode-hint" data-mode="auto">Para montos fijos: bono, sueldo, Netflix. Te aviso con «Deshacer».</p>
        <p class="hint span-2 mode-hint" data-mode="remind">Para montos que cambian: tarjeta, servicios. Te pregunto cuánto fue.</p>
        <div class="field"><label for={f("from")}>Desde</label>
          <input id={f("from")} type="date" name="starts_on" required value={s?.starts_on ?? today} /></div>
        <div class="field"><label for={f("until")}>Hasta (opcional)</label>
          <input id={f("until")} type="date" name="ends_on" value={s?.ends_on ?? ""} /></div>
      </div>
      {s ? null : (
        <label class="check"><input type="checkbox" name="include_past" value="1" /> Si el día de este mes ya pasó, registrar también el de este mes</label>
      )}
      <button type="submit" class="btn btn-action" data-loading="Guardando…"><Icon name="check" /> {s ? "Guardar cambios" : "Crear pago fijo"}</button>
    </form>
  );
};

const Row: FC<{ ctx: PersonContext; s: ScheduleView; today: string }> = ({ ctx, s, today }) => {
  const acc = ctx.accounts.find((a) => a.id === s.account_id)?.name ?? "";
  const to = ctx.accounts.find((a) => a.id === s.to_account_id)?.name;
  return (
    <li class="card fixed-row">
      <div class="row">
        <span class="row-name"><strong>{s.name}</strong>{s.paused ? <span class="tag">pausado</span> : null}{s.mode === "remind" ? <span class="tag">te pregunta</span> : null}</span>
        <span class={`amount ${s.type === "income" ? "amount--pos" : ""}`}>{s.type === "income" ? "+" : ""}{formatMoney(s.amount, s.currency)}</span>
      </div>
      <p class="small muted">
        {dayLabel(s)} · {to ? `${acc} → ${to}` : acc}
        {s.next ? ` · próximo ${daysUntil(s.next, today)}` : s.paused ? "" : " · terminado"}
      </p>
      <div class="btn-row">
        <form method="post" action={`/fijos/${s.id}/pausar`}>
          <button type="submit" class="btn btn-sm">{s.paused ? <><Icon name="play" class="icon-sm" /> Reanudar</> : <><Icon name="pause" class="icon-sm" /> Pausar</>}</button>
        </form>
        <form method="post" action={`/fijos/${s.id}/borrar`} data-confirm={`¿Borrar «${s.name}»? Los movimientos que ya registró se conservan.`}>
          <input type="hidden" name="confirmed" value="" />
          <button type="submit" class="btn btn-sm btn-danger"><Icon name="trash-2" class="icon-sm" /> Borrar</button>
        </form>
      </div>
      <Disclosure title="Editar" icon="pencil"><ScheduleForm ctx={ctx} today={today} s={s} prefix={`e${s.id}`} /></Disclosure>
    </li>
  );
};

function readInput(body: Record<string, unknown>, today: string): { input: ScheduleInput } | { error: string } {
  const type = (["expense", "income", "transfer"].includes(String(body.type)) ? body.type : "expense") as Schedule["type"];
  const amount = parseMoney(body.amount);
  if (!amount) return { error: "Escribe un monto válido, por ejemplo 45.000" };
  const startsOn = isoDay(body.starts_on) ?? today;
  const endsOn = body.ends_on ? isoDay(body.ends_on) : null;
  if (body.ends_on && !endsOn) return { error: "Revisa la fecha final" };
  const day = Number(body.day);
  return {
    input: {
      name: text(body.name, 60), type, amount, accountId: id(body.account_id) ?? 0, toAccountId: id(body.to_account_id), categoryId: id(type === "income" ? body.category_income : body.category_expense),
      personId: null, frequency: body.frequency === "yearly" ? "yearly" : "monthly", day: Number.isInteger(day) ? day : -1,
      month: id(body.month), mode: body.mode === "remind" ? "remind" : "auto", startsOn, endsOn,
    },
  };
}

async function ownSchedule(c: Context<WebEnv>, ctx: PersonContext) {
  return canUseSchedule(ctx, await c.get("app").repos.schedules.get(id(c.req.param("id")) ?? 0));
}

export function fixedRoutes() {
  const r = new Hono<WebEnv>();

  r.get("/fijos", async (c) => {
    const p = await pageCtx(c);
    const { ctx, today } = p;
    const { items, totals, currency } = await listSchedules(c.get("app").repos, ctx, today);
    return c.html(
      <Layout title="Pagos fijos" person={ctx.person} active="fijos" flash={p.flash} registerSheet={await registerSheet(c, p, defaultBook(ctx), "/fijos")}>
        <PageHeader title="Pagos fijos" description="Lo que se repite cada mes o cada año: se registra solo o el bot te pregunta." />
        <div class="totals-bar" aria-label="Totales al mes">
          <div class="total-pill"><span>Gastos fijos al mes</span><strong class="amount--neg">{formatMoney(totals.fixedExpenses, currency)}</strong></div>
          <div class="total-pill"><span>Suscripciones</span><strong>{formatMoney(totals.subscriptions, currency)}</strong></div>
          <div class="total-pill"><span>Ingresos fijos</span><strong class="amount--pos">{formatMoney(totals.income, currency)}</strong></div>
        </div>
        <p class="small muted">Los pagos de cada año se cuentan divididos entre 12.</p>
        <Disclosure title="Nuevo pago fijo" icon="plus" open={!items.length}>
          {ctx.accounts.length ? <ScheduleForm ctx={ctx} today={today} prefix="new" /> : <p>Primero crea una cuenta en Administrar.</p>}
        </Disclosure>
        {GROUPS.map((g) => {
          const rows = items.filter((s) => s.group === g.key);
          return (
            <section class="fixed-group" aria-labelledby={`h-${g.key}`}>
              <h2 id={`h-${g.key}`}><Icon name={g.icon} /> {g.title}</h2>
              {rows.length ? <ul class="fixed-list">{rows.map((s) => <Row ctx={ctx} s={s} today={today} />)}</ul> : <Empty icon={g.icon} title="Ninguno todavía" text={g.empty} />}
            </section>
          );
        })}
      </Layout>,
    );
  });

  r.post("/fijos", async (c) => {
    const p = await pageCtx(c);
    const body = await c.req.parseBody();
    const read = readInput(body, p.today);
    if ("error" in read) return c.redirect(withFlash("/fijos", "err", read.error));
    const built = buildSchedule(p.ctx, read.input);
    if ("errors" in built) return c.redirect(withFlash("/fijos", "err", Object.values(built.errors)[0]));
    const repos = c.get("app").repos;
    const created = await createSchedule(repos, built.schedule, p.today, body.include_past === "1");
    const past = hasPastOccurrence(created, p.today) && body.include_past === "1";
    return c.redirect(withFlash("/fijos", "ok", `Pago fijo creado: ${created.name}${past ? " (y registrado el de este mes)" : ""}`));
  });

  r.post("/fijos/:id", async (c) => {
    const p = await pageCtx(c);
    const s = await ownSchedule(c, p.ctx);
    if (!s) return c.redirect(withFlash("/fijos", "err", "Ese pago fijo no existe o no tienes acceso"));
    const read = readInput(await c.req.parseBody(), p.today);
    if ("error" in read) return c.redirect(withFlash("/fijos", "err", read.error));
    const built = buildSchedule(p.ctx, { ...read.input, personId: s.person_id });
    if ("errors" in built) return c.redirect(withFlash("/fijos", "err", Object.values(built.errors)[0]));
    if (built.schedule.book_id !== s.book_id) return c.redirect(withFlash("/fijos", "err", "La cuenta debe ser del mismo libro"));
    const { book_id: _b, created_by: _c, ...fields } = built.schedule;
    await c.get("app").repos.schedules.update(s.id, fields);
    return c.redirect(withFlash("/fijos", "ok", "Cambios guardados"));
  });

  r.post("/fijos/:id/pausar", async (c) => {
    const p = await pageCtx(c);
    const s = await ownSchedule(c, p.ctx);
    if (!s) return c.redirect("/fijos");
    await c.get("app").repos.schedules.update(s.id, { paused: s.paused ? 0 : 1 });
    return c.redirect(withFlash("/fijos", "ok", s.paused ? `${s.name}: reanudado` : `${s.name}: pausado`));
  });

  r.post("/fijos/:id/borrar", async (c) => {
    const p = await pageCtx(c);
    const s = await ownSchedule(c, p.ctx);
    if (!s) return c.redirect("/fijos");
    await c.get("app").repos.schedules.update(s.id, { active: 0 });
    return c.redirect(withFlash("/fijos", "ok", `${s.name}: borrado`));
  });

  return r;
}
