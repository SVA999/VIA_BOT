import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { isLiability, isSpendable, type Account, type Draft, type Env, type Person, type PersonContext, type TxType } from "../types";
import {
  addMember, aiUsageSince, createDebtAccount, createHousehold, createInvite, createPerson, createSession, debtOverview,
  debtProgress, deleteSession, getAccount, getBook, getCategory, getPerson, getTransaction, insertTransaction, listAccounts,
  listBooks, listCategories, listHouseholdMembers, listHouseholds, listPeople, listTransactions, loadContext, removeMember,
  sessionPerson, softDeleteTransaction, updateDebtAccount, updatePerson, updateTransaction, upsertAccount, upsertCategory,
  useLoginToken,
} from "../db";
import { accountBalances, summarize } from "../reports";
import { isValidAmount, parseAmountToken } from "../util/money";
import { addDays, monthFromKey, monthKey, monthRange, todayLocal } from "../util/dates";
import { norm } from "../util/text";
import { Telegram } from "../telegram";
import { aiProvider } from "../parse/ai";
import { Dashboard, EditTx, Message, Movements } from "./pages";
import { DebtsPage } from "./debts";
import { AdminHome, BookAdmin } from "./admin";

type Vars = { person: Person };
type App = { Bindings: Env; Variables: Vars };
type Ctx = Context<App>;

const COOKIE = "gd_session";
// Precios de Claude Haiku 5.5 por millón de tokens (USD)
const AI_PRICE_IN = 0.1;
const AI_PRICE_OUT = 0.5;

export const web = new Hono<App>();

/* ───────────── Seguridad ───────────── */

// Cabeceras: sin scripts, sin incrustar la página en otros sitios, sin filtrar la URL (con el token de acceso) a terceros.
web.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      styleSrc: ["'unsafe-inline'"],
      imgSrc: ["'self'", "data:"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
    },
    referrerPolicy: "no-referrer",
  }),
);
// Formularios solo desde este mismo sitio (protección CSRF por cabecera Origin)
web.use("*", csrf());

const isHttps = (c: Ctx) => new URL(c.req.url).protocol === "https:";
// En https la cookie lleva el prefijo __Host- (solo este dominio, siempre segura)
const readSession = (c: Ctx) => (isHttps(c) ? getCookie(c, COOKIE, "host") : getCookie(c, COOKIE));

/* ───────────── Acceso ───────────── */

web.get("/login", async (c) => {
  const token = c.req.query("t") ?? "";
  const personId = /^[A-Za-z0-9]{20,64}$/.test(token) ? await useLoginToken(c.env.DB, token) : null;
  if (!personId) {
    return c.html(<Message title="Enlace vencido" body="Pide un enlace nuevo escribiendo /panel en el bot de Telegram." />, 401);
  }
  const session = await createSession(c.env.DB, personId);
  setCookie(c, COOKIE, session, {
    httpOnly: true,
    secure: isHttps(c),
    sameSite: "Lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    ...(isHttps(c) ? { prefix: "host" as const } : {}),
  });
  return c.redirect("/");
});

web.get("/salir", async (c) => {
  const token = readSession(c);
  if (token) await deleteSession(c.env.DB, token);
  deleteCookie(c, COOKIE, { path: "/", secure: isHttps(c), ...(isHttps(c) ? { prefix: "host" as const } : {}) });
  return c.html(<Message title="Sesión cerrada" body="Para volver a entrar escribe /panel en el bot de Telegram." />);
});

web.use("*", async (c, next) => {
  const token = readSession(c);
  const person = token ? await sessionPerson(c.env.DB, token) : null;
  if (!person) {
    const body = c.env.TELEGRAM_DRY_RUN === "1"
      ? "Modo simulación: ejecuta «npm run sim:login» en una terminal y abre el enlace que te da."
      : "Para entrar, escribe /panel en el bot de Telegram y toca el botón.";
    return c.html(<Message title="GD Finanzas" body={body} />, 401);
  }
  c.set("person", person);
  await next();
  // Datos financieros: que el navegador no los guarde en caché
  c.header("Cache-Control", "no-store");
});

/* ───────────── Utilidades ───────────── */

function today(env: Env) {
  return todayLocal(Number(env.TIMEZONE_OFFSET_HOURS ?? "-5"));
}

function monthNav(key: string, todayIso: string) {
  const range = monthFromKey(key);
  const prevKey = monthKey(monthRange(range.from, -1).from);
  const next = monthKey(monthRange(range.from, 1).from);
  return { range, prevKey, nextKey: next <= monthKey(todayIso) ? next : null };
}

/** Monto escrito en un formulario ("45.000", "1,5 millones"). Devuelve null si no es válido. */
function parseMoneyInput(v: unknown): number | null {
  const s = norm(String(v ?? "")).replace(/\s+/g, "").replace(/^-/, "");
  if (!s) return null;
  if (s === "0") return 0;
  const r = parseAmountToken(s);
  return r && isValidAmount(r.minor) ? r.minor : null;
}

function num(v: unknown): number | null {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isSafeInteger(n) ? n : null;
}

/** Fecha de formulario: YYYY-MM-DD, no futura y no absurda. */
function validDate(v: unknown, todayIso: string): string | null {
  const s = String(v ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= "2000-01-01" && s <= todayIso && !Number.isNaN(Date.parse(s)) ? s : null;
}

function text(v: unknown, max: number): string {
  return String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
}

const flash = (msg: string) => encodeURIComponent(msg);

/** Cuenta que la persona puede usar (de uno de sus libros). */
function visibleAccount(ctx: PersonContext, id: unknown): Account | undefined {
  const n = num(id);
  return n === null ? undefined : ctx.accounts.find((a) => a.id === n);
}

/* ───────────── Resumen ───────────── */

web.get("/", async (c) => {
  const db = c.env.DB;
  const ctx = await loadContext(db, c.get("person"));
  const t = today(c.env);
  const book = ctx.books.find((b) => b.id === num(c.req.query("libro"))) ??
    ctx.books.find((b) => b.id === ctx.person.default_book_id) ?? ctx.books[0];
  if (!book) return c.html(<Message title="Sin libros" body="Pide al administrador que te agregue a un hogar." person={ctx.person} />);

  const key = /^\d{4}-\d{2}$/.test(c.req.query("mes") ?? "") ? c.req.query("mes")! : monthKey(t);
  const { range, prevKey, nextKey } = monthNav(key, t);
  const prevRange = monthFromKey(prevKey);
  const cats = ctx.categories.filter((x) => x.book_id === book.id);

  const [txs, prevTxs, balances, debts] = await Promise.all([
    listTransactions(db, { bookIds: [book.id], from: range.from, to: range.to }),
    listTransactions(db, { bookIds: [book.id], from: prevRange.from, to: prevRange.to }),
    accountBalances(db, book.id),
    debtOverview(db, [book.id]),
  ]);

  const daily: Array<{ day: string; total: number }> = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) daily.push({ day: d, total: 0 });
  for (const tx of txs) {
    if (tx.type !== "expense" || tx.currency !== book.currency) continue;
    const slot = daily.find((x) => x.day === tx.occurred_on);
    if (slot) slot.total += tx.amount;
  }
  const cop = debts.filter((r) => r.currency === "COP");
  const debtSummary = {
    owe: cop.filter((r) => r.kind !== "receivable").reduce((s, r) => s + debtProgress(r).remaining, 0),
    owed: cop.filter((r) => r.kind === "receivable").reduce((s, r) => s + debtProgress(r).remaining, 0),
    count: debts.length,
  };

  return c.html(
    <Dashboard
      ctx={ctx}
      book={book}
      range={range}
      monthKey={key}
      prevKey={prevKey}
      nextKey={nextKey}
      summary={summarize(txs, cats, ctx.people, book.currency, ctx.accounts)}
      prev={summarize(prevTxs, cats, ctx.people, book.currency, ctx.accounts)}
      balances={balances.filter((b) => b.account.kind !== "credit" || b.balance !== 0)}
      daily={daily}
      recent={txs.slice(0, 10)}
      debts={debtSummary}
      today={t}
      flash={c.req.query("ok") ?? null}
    />,
  );
});

/** Ajustar el saldo de una cuenta a lo que hay de verdad (la diferencia queda como "no registrado"). */
web.post("/cuentas/:id/ajustar", async (c) => {
  const db = c.env.DB;
  const ctx = await loadContext(db, c.get("person"));
  const account = visibleAccount(ctx, c.req.param("id"));
  if (!account) return c.redirect("/");
  const body = await c.req.parseBody();
  const raw = String(body.real ?? "").trim();
  const real = parseMoneyInput(raw);
  const back = `/?libro=${account.book_id}`;
  if (real === null) return c.redirect(`${back}&ok=${flash("⚠️ Escribe el saldo real, por ejemplo 85.000")}`);
  const signed = raw.startsWith("-") ? -real : real;
  const current = (await accountBalances(db, account.book_id, { includeDebts: true })).find((b) => b.account.id === account.id)?.balance ?? 0;
  const diff = signed - current;
  if (diff === 0) return c.redirect(`${back}&ok=${flash(`✅ ${account.name} ya cuadraba`)}`);
  await insertTransaction(
    db,
    {
      type: "adjust",
      amount: diff,
      currency: account.currency,
      description: diff < 0 ? "Gasto no registrado" : "Ajuste a favor",
      bookId: account.book_id,
      categoryId: null,
      accountId: account.id,
      toAccountId: null,
      personId: ctx.person.id,
      date: today(c.env),
      source: "web",
    },
    ctx.person.id,
  );
  return c.redirect(`${back}&ok=${flash(`⚖️ ${account.name} ajustada`)}`);
});

/* ───────────── Movimientos ───────────── */

web.get("/movimientos", async (c) => {
  const db = c.env.DB;
  const ctx = await loadContext(db, c.get("person"));
  const t = today(c.env);
  const account = visibleAccount(ctx, c.req.query("cuenta"));
  const book = (account && ctx.books.find((b) => b.id === account.book_id)) ??
    ctx.books.find((b) => b.id === num(c.req.query("libro"))) ??
    ctx.books.find((b) => b.id === ctx.person.default_book_id) ?? ctx.books[0];
  if (!book) return c.redirect("/");
  const key = /^\d{4}-\d{2}$/.test(c.req.query("mes") ?? "") ? c.req.query("mes")! : monthKey(t);
  const { range, prevKey, nextKey } = monthNav(key, t);
  const catId = num(c.req.query("cat")) ?? undefined;
  const personId = num(c.req.query("persona")) ?? undefined;
  // Historial de una cuenta: todos los meses
  const txs = account
    ? await listTransactions(db, { bookIds: [book.id], accountId: account.id, limit: 500 })
    : await listTransactions(db, { bookIds: [book.id], from: range.from, to: range.to, categoryId: catId, personId });
  return c.html(
    <Movements ctx={ctx} book={book} range={range} monthKey={key} prevKey={prevKey} nextKey={nextKey} txs={txs}
      catId={catId} personId={personId} accountName={account?.name} today={t} flash={c.req.query("ok") ?? null} />,
  );
});

async function draftFromForm(c: Ctx, body: Record<string, unknown>, existingType?: TxType) {
  const ctx = await loadContext(c.env.DB, c.get("person"));
  const t = today(c.env);
  const book = ctx.books.find((b) => b.id === num(body.book_id));
  if (!book) return { error: "Libro no válido" as const };
  const type = (["expense", "income", "transfer", "adjust"].includes(String(body.type)) ? String(body.type) : "expense") as TxType;
  if (type === "adjust" && existingType !== "adjust") return { error: "Tipo no válido" as const };
  const amount = parseMoneyInput(body.amount);
  if (!amount) return { error: "Monto no válido" as const };
  const acc = ctx.accounts.find((a) => a.id === num(body.account_id) && a.book_id === book.id);
  if (!acc) return { error: "Elige la cuenta de donde sale o a donde entra la plata" as const };
  // Gastos e ingresos solo con cuentas con plata; las deudas se mueven con abonos/préstamos
  if ((type === "expense" || type === "income") && !isSpendable(acc)) {
    return { error: "Para deudas y préstamos usa un movimiento (o la sección Deudas)" as const };
  }
  const toAcc = type === "transfer" ? ctx.accounts.find((a) => a.id === num(body.to_account_id) && a.book_id === book.id) : undefined;
  if (type === "transfer" && (!toAcc || toAcc.id === acc.id)) return { error: "Elige la cuenta de destino" as const };
  const cat = type === "transfer" || type === "adjust" ? undefined : ctx.categories.find((x) => x.id === num(body.category_id) && x.book_id === book.id);
  const members = ctx.householdMembers[book.id] ?? [];
  const personId = book.kind === "household" && members.includes(num(body.person_id) ?? -1) ? num(body.person_id)! : ctx.person.id;
  const date = validDate(body.occurred_on, t);
  if (!date) return { error: "Fecha no válida" as const };
  const draft: Draft = {
    type,
    amount,
    currency: acc.currency,
    description: text(body.description, 120) || cat?.name || "",
    bookId: book.id,
    categoryId: cat?.id ?? null,
    accountId: acc.id,
    toAccountId: toAcc?.id ?? null,
    personId,
    date,
    source: "web",
  };
  return { draft, ctx };
}

web.post("/movimientos", async (c) => {
  const body = await c.req.parseBody();
  const toHome = c.req.query("volver") === "inicio";
  const r = await draftFromForm(c, body);
  const bookId = num(body.book_id) ?? "";
  if ("error" in r) {
    return c.redirect(`${toHome ? "/" : "/movimientos"}?libro=${bookId}&ok=${flash(`⚠️ ${r.error}`)}`);
  }
  await insertTransaction(c.env.DB, r.draft, c.get("person").id);
  return c.redirect(`${toHome ? "/" : "/movimientos"}?libro=${r.draft.bookId}&mes=${r.draft.date.slice(0, 7)}&ok=${flash("✅ Movimiento agregado")}`);
});

/* ───────────── Deudas y préstamos ───────────── */

web.get("/deudas", async (c) => {
  const db = c.env.DB;
  const ctx = await loadContext(db, c.get("person"));
  const rows = await debtOverview(db, ctx.books.map((b) => b.id), true);
  return c.html(<DebtsPage ctx={ctx} rows={rows} today={today(c.env)} flash={c.req.query("ok") ?? null} />);
});

web.post("/deudas/nueva", async (c) => {
  const ctx = await loadContext(c.env.DB, c.get("person"));
  const body = await c.req.parseBody();
  const book = ctx.books.find((b) => b.id === num(body.book_id));
  const name = text(body.name, 60);
  const principal = parseMoneyInput(body.principal);
  const pending = String(body.pending ?? "").trim() ? parseMoneyInput(body.pending) : principal;
  const installment = String(body.installment ?? "").trim() ? parseMoneyInput(body.installment) : null;
  if (!book || !name || !principal || pending === null || pending > principal || (installment !== null && !installment)) {
    return c.redirect(`/deudas?ok=${flash("⚠️ Revisa los datos: nombre, monto original y lo que debes hoy (no puede ser mayor)")}`);
  }
  await createDebtAccount(c.env.DB, {
    bookId: book.id,
    name,
    kind: String(body.kind) === "credit" ? "credit" : "debt",
    counterparty: text(body.counterparty, 60),
    opening: -pending,
    principal,
    installment,
    currency: book.currency,
  });
  return c.redirect(`/deudas?ok=${flash(`✅ Deuda "${name}" registrada`)}`);
});

web.post("/prestamos/nuevo", async (c) => {
  const db = c.env.DB;
  const ctx = await loadContext(db, c.get("person"));
  const body = await c.req.parseBody();
  const from = visibleAccount(ctx, body.account_id);
  const who = text(body.counterparty, 60);
  const amount = parseMoneyInput(body.amount);
  const date = validDate(body.occurred_on, today(c.env));
  if (!from || !isSpendable(from) || !who || !amount || !date) {
    return c.redirect(`/deudas?ok=${flash("⚠️ Revisa los datos del préstamo")}`);
  }
  // Si ya le habías prestado a esa persona en ese libro, se suma a la misma cuenta
  const existing = ctx.accounts.find((a) => a.book_id === from.book_id && a.kind === "receivable" && norm(a.name) === norm(who));
  const loan = existing ?? (await createDebtAccount(db, { bookId: from.book_id, name: who, kind: "receivable", counterparty: who, currency: from.currency }));
  await insertTransaction(
    db,
    {
      type: "transfer", amount, currency: from.currency, description: `Préstamo a ${loan.name}`, bookId: from.book_id,
      categoryId: null, accountId: from.id, toAccountId: loan.id, personId: ctx.person.id, date, source: "web",
    },
    ctx.person.id,
  );
  return c.redirect(`/deudas?ok=${flash(`🤝 Préstamo a ${loan.name} registrado`)}`);
});

/** Abonar, recibir más, registrar un pago recibido o prestar más. */
web.post("/deudas/:id/mover", async (c) => {
  const db = c.env.DB;
  const ctx = await loadContext(db, c.get("person"));
  const debt = visibleAccount(ctx, c.req.param("id"));
  const body = await c.req.parseBody();
  const action = String(body.action);
  const money = visibleAccount(ctx, body.account_id);
  const amount = parseMoneyInput(body.amount);
  const date = validDate(body.occurred_on, today(c.env));
  const isDebtLike = debt !== undefined && (!isSpendable(debt) || debt.kind === "credit");
  if (!debt || !isDebtLike || !money || !isSpendable(money) || money.book_id !== debt.book_id || money.id === debt.id || !amount || !date) {
    return c.redirect(`/deudas?ok=${flash("⚠️ Revisa el monto, la cuenta y la fecha")}`);
  }
  const moves: Record<string, { from: Account; to: Account; desc: string; allowed: boolean }> = {
    abono: { from: money, to: debt, desc: `Abono ${debt.name}`, allowed: isLiability(debt) },
    recibir: { from: debt, to: money, desc: `Préstamo de ${debt.name}`, allowed: debt.kind === "debt" },
    pago: { from: debt, to: money, desc: `${debt.name} pagó`, allowed: debt.kind === "receivable" },
    prestar: { from: money, to: debt, desc: `Préstamo a ${debt.name}`, allowed: debt.kind === "receivable" },
  };
  const m = moves[action];
  if (!m?.allowed) return c.redirect(`/deudas?ok=${flash("⚠️ Acción no válida")}`);
  await insertTransaction(
    db,
    {
      type: "transfer", amount, currency: debt.currency, description: m.desc, bookId: debt.book_id, categoryId: null,
      accountId: m.from.id, toAccountId: m.to.id, personId: ctx.person.id, date, source: "web",
    },
    ctx.person.id,
  );
  return c.redirect(`/deudas?ok=${flash(`✅ ${m.desc} registrado`)}`);
});

web.post("/deudas/:id", async (c) => {
  const ctx = await loadContext(c.env.DB, c.get("person"));
  const debt = visibleAccount(ctx, c.req.param("id"));
  if (!debt || (isSpendable(debt) && debt.kind !== "credit")) return c.redirect("/deudas");
  const body = await c.req.parseBody();
  const name = text(body.name, 60) || debt.name;
  const principal = String(body.principal ?? "").trim() ? parseMoneyInput(body.principal) : null;
  const installment = String(body.installment ?? "").trim() ? parseMoneyInput(body.installment) : null;
  await updateDebtAccount(c.env.DB, debt.id, {
    name,
    counterparty: text(body.counterparty, 60),
    principal: principal || null,
    installment: installment || null,
    notes: text(body.notes, 300),
    active: body.closed ? 0 : 1,
  });
  return c.redirect(`/deudas?ok=${flash(`✅ ${name} actualizada`)}`);
});

/* ───────────── Editar movimientos ───────────── */

async function ownTx(c: { env: Env; get: (k: "person") => Person }, id: number) {
  const ctx = await loadContext(c.env.DB, c.get("person"));
  const tx = await getTransaction(c.env.DB, id);
  if (!tx || tx.deleted_at || !ctx.books.some((b) => b.id === tx.book_id)) return null;
  return { ctx, tx, book: ctx.books.find((b) => b.id === tx.book_id)! };
}

web.get("/movimientos/:id", async (c) => {
  const r = await ownTx(c, Number(c.req.param("id")));
  if (!r) return c.redirect("/movimientos");
  return c.html(<EditTx ctx={r.ctx} book={r.book} tx={r.tx} today={today(c.env)} />);
});

web.post("/movimientos/:id", async (c) => {
  const r = await ownTx(c, Number(c.req.param("id")));
  if (!r) return c.redirect("/movimientos");
  const body = await c.req.parseBody();
  const d = await draftFromForm(c, body, r.tx.type);
  if ("error" in d) return c.redirect(`/movimientos?libro=${r.book.id}&ok=${encodeURIComponent(`⚠️ ${d.error}`)}`);
  // los ajustes conservan su signo
  if (r.tx.type === "adjust" && d.draft.type === "adjust" && r.tx.amount < 0) d.draft.amount = -d.draft.amount;
  await updateTransaction(c.env.DB, r.tx.id, d.draft);
  return c.redirect(`/movimientos?libro=${d.draft.bookId}&mes=${d.draft.date.slice(0, 7)}&ok=${encodeURIComponent("✅ Cambios guardados")}`);
});

web.post("/movimientos/:id/borrar", async (c) => {
  const r = await ownTx(c, Number(c.req.param("id")));
  if (!r) return c.redirect("/movimientos");
  await softDeleteTransaction(c.env.DB, r.tx.id);
  return c.redirect(`/movimientos?libro=${r.book.id}&mes=${r.tx.occurred_on.slice(0, 7)}&ok=${encodeURIComponent("🗑️ Movimiento borrado")}`);
});

web.get("/export.csv", async (c) => {
  const db = c.env.DB;
  const ctx = await loadContext(db, c.get("person"));
  const book = ctx.books.find((b) => b.id === num(c.req.query("libro")));
  if (!book) return c.text("Libro no válido", 400);
  const key = /^\d{4}-\d{2}$/.test(c.req.query("mes") ?? "") ? c.req.query("mes")! : monthKey(today(c.env));
  const range = monthFromKey(key);
  const txs = await listTransactions(db, { bookIds: [book.id], from: range.from, to: range.to });
  const name = (id: number | null, list: Array<{ id: number; name: string }>) => list.find((x) => x.id === id)?.name ?? "";
  const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const typeName: Record<TxType, string> = { expense: "Gasto", income: "Ingreso", transfer: "Movimiento", adjust: "Ajuste" };
  const rows = [
    ["Fecha", "Tipo", "Detalle", "Categoría", "Cuenta", "Hacia", "Persona", "Monto", "Moneda"].map(cell).join(";"),
    ...txs.reverse().map((t) =>
      [
        t.occurred_on, typeName[t.type], t.description, name(t.category_id, ctx.categories), name(t.account_id, ctx.accounts),
        name(t.to_account_id, ctx.accounts), name(t.person_id, ctx.people),
        String((t.type === "expense" ? -t.amount : t.amount) / 100).replace(".", ","), t.currency,
      ].map(cell).join(";"),
    ),
  ];
  return new Response("﻿" + rows.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${norm(book.name).replace(/[^a-z0-9]+/g, "-")}-${key}.csv"`,
    },
  });
});

/* ───────────── Administración ───────────── */

const admin = new Hono<App>();
admin.use("*", async (c, next) => {
  if (!c.get("person").is_admin) return c.html(<Message title="Sin permiso" body="Esta sección es solo para el administrador." person={c.get("person")} />, 403);
  await next();
});

function providerLabel(p: "anthropic" | "gemini" | null): string {
  if (p === "anthropic") return "Claude (Haiku 5.5)";
  if (p === "gemini") return "Gemini (solo pruebas)";
  return "Ninguno: solo formato simple";
}

async function botLink(env: Env, code: string) {
  const me = await new Telegram(env).call<{ username: string }>("getMe", {});
  return `https://t.me/${me?.username ?? "TU_BOT"}?start=${code}`;
}

admin.get("/", async (c) => {
  const db = c.env.DB;
  const t = today(c.env);
  const [people, households, members, books, ai] = await Promise.all([
    listPeople(db), listHouseholds(db), listHouseholdMembers(db), listBooks(db), aiUsageSince(db, `${t.slice(0, 7)}-01`),
  ]);
  const aiCostUsd = ai ? (ai.input_tokens * AI_PRICE_IN + ai.output_tokens * AI_PRICE_OUT) / 1_000_000 : 0;
  let invite: { name: string; link: string } | null = null;
  const inviteFor = num(c.req.query("invitado"));
  const code = c.req.query("codigo");
  if (inviteFor && code) {
    const p = people.find((x) => x.id === inviteFor);
    if (p) invite = { name: p.name, link: await botLink(c.env, code) };
  }
  return c.html(
    <AdminHome me={c.get("person")} people={people} households={households} members={members} books={books} ai={ai}
      aiCostUsd={aiCostUsd} aiProvider={providerLabel(aiProvider(c.env))} invite={invite} flash={c.req.query("ok") ?? null} />,
  );
});

admin.post("/personas", async (c) => {
  const body = await c.req.parseBody();
  const name = String(body.name ?? "").trim();
  if (!name) return c.redirect("/admin");
  const person = await createPerson(c.env.DB, { name, aliases: String(body.aliases ?? "") });
  const householdId = num(body.household_id);
  if (householdId) {
    await addMember(c.env.DB, householdId, person.id);
    const hb = (await listBooks(c.env.DB)).find((b) => b.household_id === householdId);
    if (hb) await updatePerson(c.env.DB, person.id, { default_book_id: hb.id });
  }
  const code = await createInvite(c.env.DB, person.id);
  return c.redirect(`/admin?invitado=${person.id}&codigo=${code}`);
});

admin.post("/personas/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.parseBody();
  const isMe = id === c.get("person").id;
  const reminder = String(body.reminder_hour ?? "off");
  const fields: Partial<Person> = {
    name: String(body.name ?? "").trim() || undefined,
    aliases: String(body.aliases ?? ""),
    weekly_summary: body.weekly_summary ? 1 : 0,
    reminder_enabled: reminder === "off" ? 0 : 1,
    ...(reminder !== "off" ? { reminder_hour: Math.min(23, Math.max(0, Number(reminder))) } : {}),
    ...(num(body.default_book_id) ? { default_book_id: num(body.default_book_id) } : {}),
    ...(isMe ? {} : { is_admin: body.is_admin ? 1 : 0, active: body.active ? 1 : 0 }),
  };
  if (!fields.name) delete fields.name;
  await updatePerson(c.env.DB, id, fields);
  return c.redirect(`/admin?ok=${encodeURIComponent("✅ Persona actualizada")}`);
});

admin.post("/personas/:id/invitacion", async (c) => {
  const id = Number(c.req.param("id"));
  const person = await getPerson(c.env.DB, id);
  if (!person) return c.redirect("/admin");
  const code = await createInvite(c.env.DB, id);
  return c.redirect(`/admin?invitado=${id}&codigo=${code}`);
});

admin.post("/hogares", async (c) => {
  const body = await c.req.parseBody();
  const name = String(body.name ?? "").trim();
  if (name) await createHousehold(c.env.DB, name);
  return c.redirect(`/admin?ok=${encodeURIComponent(`✅ Hogar "${name}" creado. Ahora agrega a sus miembros.`)}`);
});

admin.post("/hogares/:id/miembros", async (c) => {
  const householdId = Number(c.req.param("id"));
  const body = await c.req.parseBody();
  const personId = num(body.person_id);
  if (personId) {
    await addMember(c.env.DB, householdId, personId);
    // Si la persona todavía usa su libro personal por defecto y no es el admin, el hogar pasa a ser su libro por defecto.
    const person = await getPerson(c.env.DB, personId);
    const hb = (await listBooks(c.env.DB)).find((b) => b.household_id === householdId);
    if (person && hb && !person.is_admin) await updatePerson(c.env.DB, personId, { default_book_id: hb.id });
  }
  return c.redirect(`/admin?ok=${encodeURIComponent("✅ Miembro agregado")}`);
});

admin.post("/hogares/:id/quitar/:pid", async (c) => {
  await removeMember(c.env.DB, Number(c.req.param("id")), Number(c.req.param("pid")));
  return c.redirect(`/admin?ok=${encodeURIComponent("Miembro quitado del hogar")}`);
});

admin.get("/libros/:id", async (c) => {
  const db = c.env.DB;
  const book = await getBook(db, Number(c.req.param("id")));
  if (!book) return c.redirect("/admin");
  const [accounts, categories, people] = await Promise.all([listAccounts(db, book.id, true), listCategories(db, book.id, true), listPeople(db)]);
  const ownerName = people.find((p) => p.id === book.owner_person_id)?.name ?? "";
  return c.html(<BookAdmin me={c.get("person")} book={book} ownerName={ownerName} accounts={accounts} categories={categories} flash={c.req.query("ok") ?? null} />);
});

function accountFromBody(body: Record<string, unknown>) {
  const kinds = ["cash", "bank", "wallet", "savings", "credit", "receivable", "debt", "other"];
  const raw = String(body.opening_balance ?? "0").trim();
  const negative = raw.startsWith("-");
  const opening = parseMoneyInput(raw) ?? 0;
  return {
    name: String(body.name ?? "").trim(),
    kind: (kinds.includes(String(body.kind)) ? String(body.kind) : "bank") as never,
    currency: ["COP", "USD", "EUR"].includes(String(body.currency)) ? String(body.currency) : "COP",
    opening_balance: negative ? -opening : opening,
    aliases: String(body.aliases ?? ""),
    is_default: body.is_default ? 1 : 0,
  };
}

admin.post("/libros/:id/cuentas", async (c) => {
  const bookId = Number(c.req.param("id"));
  const a = accountFromBody(await c.req.parseBody());
  if (a.name) await upsertAccount(c.env.DB, { ...a, book_id: bookId });
  return c.redirect(`/admin/libros/${bookId}?ok=${encodeURIComponent("✅ Cuenta agregada")}`);
});

admin.post("/cuentas/:id", async (c) => {
  const existing = await getAccount(c.env.DB, Number(c.req.param("id")));
  if (!existing) return c.redirect("/admin");
  const body = await c.req.parseBody();
  const a = accountFromBody(body);
  await upsertAccount(c.env.DB, { ...a, name: a.name || existing.name, id: existing.id, book_id: existing.book_id, active: body.active ? 1 : 0, sort: existing.sort });
  return c.redirect(`/admin/libros/${existing.book_id}?ok=${encodeURIComponent("✅ Cuenta actualizada")}`);
});

function categoryFromBody(body: Record<string, unknown>) {
  return {
    name: String(body.name ?? "").trim(),
    kind: (String(body.kind) === "income" ? "income" : "expense") as "income" | "expense",
    emoji: String(body.emoji ?? "").trim().slice(0, 8),
    aliases: String(body.aliases ?? ""),
    sort: Number(body.sort ?? 50) || 50,
  };
}

admin.post("/libros/:id/categorias", async (c) => {
  const bookId = Number(c.req.param("id"));
  const cat = categoryFromBody(await c.req.parseBody());
  if (cat.name) await upsertCategory(c.env.DB, { ...cat, book_id: bookId });
  return c.redirect(`/admin/libros/${bookId}?ok=${encodeURIComponent("✅ Categoría agregada")}`);
});

admin.post("/categorias/:id", async (c) => {
  const existing = await getCategory(c.env.DB, Number(c.req.param("id")));
  if (!existing) return c.redirect("/admin");
  const body = await c.req.parseBody();
  const cat = categoryFromBody(body);
  await upsertCategory(c.env.DB, { ...cat, name: cat.name || existing.name, id: existing.id, book_id: existing.book_id, active: body.active ? 1 : 0 });
  return c.redirect(`/admin/libros/${existing.book_id}?ok=${encodeURIComponent("✅ Categoría actualizada")}`);
});

web.route("/admin", admin);
