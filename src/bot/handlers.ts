import { Buffer } from "node:buffer";
import { isSpendable, type Draft, type Env, type Person, type PersonContext } from "../types";
import {
  addMember, clearChatState, countAdmins, createDebtAccount, createInvite, createLoginToken, createPerson, debtOverview,
  debtProgress, deleteDraft, getChatState, materializeDraft,
  getDraft, getPersonByTelegram, getTransaction, householdBookFor, insertTransaction, listHouseholds, listPeople, listTransactions,
  loadContext, logAiUsage, restoreTransaction, saveDraft, setChatState, softDeleteTransaction, txToDraft,
  updateDraft, updatePerson, updateTransaction, useInvite,
} from "../db";
import { Telegram, type Keyboard, type TgCallbackQuery, type TgMessage, type TgUpdate } from "../telegram";
import { quickParse } from "../parse/quick";
import { debtLine, parseDebtIntent } from "../parse/debts";
import { aiAvailable, AiUnavailableError, extractWithAi, type AiInput } from "../parse/ai";
import { accountBalances } from "../reports";
import { formatMoney, parseAmountToken } from "../util/money";
import { addDays, parseDateWords, relativeDay, todayLocal } from "../util/dates";
import { esc, findByName, norm } from "../util/text";
import {
  cardText, deletedKeyboard, grid, isSmallAmount, missingField, moreKeyboard, pendingKeyboard, savedEditKeyboard,
  savedKeyboard, type TargetKind,
} from "./cards";
import { balancesReport, HELP_TEXT, periodReport, type Period } from "./reportText";

export interface BotDeps {
  env: Env;
  tg: Telegram;
  origin: string;
}

const NOT_REGISTERED =
  "👋 Hola. Este bot es privado de la familia.\nPídele al administrador tu <b>enlace de invitación</b> y ábrelo para empezar.";

function tzOffset(env: Env) {
  return Number(env.TIMEZONE_OFFSET_HOURS ?? "-5");
}

/* ═════════════════════════ Entrada ═════════════════════════ */

export async function handleUpdate(update: TgUpdate, deps: BotDeps): Promise<void> {
  if (update.callback_query) return handleCallback(update.callback_query, deps);
  const msg = update.message;
  if (!msg?.from || msg.chat.type !== "private") return;

  const { env, tg } = deps;
  const db = env.DB;
  const text = (msg.text ?? msg.caption ?? "").trim();

  if (msg.text?.startsWith("/start")) return handleStart(msg, msg.text.split(/\s+/)[1] ?? "", deps);

  const person = await getPersonByTelegram(db, msg.from.id);
  if (!person) {
    await tg.send(msg.chat.id, NOT_REGISTERED);
    return;
  }
  if (person.telegram_chat_id !== msg.chat.id) await updatePerson(db, person.id, { telegram_chat_id: msg.chat.id });

  const ctx = await loadContext(db, person);
  const today = todayLocal(tzOffset(env));

  if (msg.photo?.length || msg.document) return handleMedia(msg, ctx, today, deps);
  if (!text) return;

  if (text.startsWith("/")) {
    await clearChatState(db, person.id);
    return handleCommand(text, msg.chat.id, ctx, today, deps);
  }

  const state = await getChatState(db, person.id);
  if (state && (await handleState(state, text, msg.chat.id, ctx, today, deps))) return;

  return handleEntry(text, msg.chat.id, ctx, today, deps, {});
}

/* ═════════════════════════ /start: admin e invitaciones ═════════════════════════ */

async function handleStart(msg: TgMessage, code: string, deps: BotDeps) {
  const { env, tg } = deps;
  const db = env.DB;
  const chatId = msg.chat.id;
  const from = msg.from!;

  const existing = await getPersonByTelegram(db, from.id);
  if (existing) {
    await tg.send(chatId, `¡Hola, ${esc(existing.name)}! 👋\n\n${HELP_TEXT}`);
    return;
  }

  if (code && env.ADMIN_SETUP_CODE && env.ADMIN_SETUP_CODE.length >= 8 && code === env.ADMIN_SETUP_CODE) {
    if ((await countAdmins(db)) > 0) {
      await tg.send(chatId, "Ya hay un administrador. Pídele una invitación.");
      return;
    }
    const admin = await createPerson(db, { name: from.first_name, isAdmin: true, telegramId: from.id, chatId });
    await tg.send(
      chatId,
      `🎉 Listo, <b>${esc(admin.name)}</b>: eres el administrador.\n\n` +
        "Siguiente paso: abre /panel para crear el hogar, agregar a las personas y sus cuentas.\n" +
        "O invita desde aquí: <code>/invitar Mamá casa</code>",
    );
    return;
  }

  if (code) {
    const personId = await useInvite(db, code);
    if (personId) {
      await updatePerson(db, personId, { telegram_id: from.id, telegram_chat_id: chatId });
      const person = (await getPersonByTelegram(db, from.id))!;
      await tg.send(
        chatId,
        `🎉 ¡Bienvenido(a), <b>${esc(person.name)}</b>!\n` +
          `Todos los días a las ${person.reminder_hour}:00 te recordaré registrar tus gastos.\n\n${HELP_TEXT}`,
      );
      return;
    }
    await tg.send(chatId, "Ese enlace ya se usó o venció. Pide uno nuevo al administrador.");
    return;
  }
  await tg.send(chatId, NOT_REGISTERED);
}

/* ═════════════════════════ Comandos ═════════════════════════ */

function defaultBook(ctx: PersonContext) {
  return ctx.books.find((b) => b.id === ctx.person.default_book_id) ?? ctx.books[0];
}

function bookFromWord(ctx: PersonContext, word: string | undefined) {
  if (!word) return undefined;
  const w = norm(word);
  if (w === "casa" || w === "hogar") return ctx.books.find((b) => b.kind === "household");
  if (w === "personal" || w === "mio") return ctx.books.find((b) => b.kind === "personal" && b.owner_person_id === ctx.person.id);
  return findByName(ctx.books, w);
}

async function handleCommand(text: string, chatId: number, ctx: PersonContext, today: string, deps: BotDeps) {
  const { env, tg } = deps;
  const db = env.DB;
  const [rawCmd, ...args] = text.split(/\s+/);
  const cmd = norm(rawCmd.split("@")[0].slice(1));
  const rest = args.join(" ").trim();

  switch (cmd) {
    case "ayuda":
    case "help":
      await tg.send(chatId, HELP_TEXT);
      return;

    case "hoy":
    case "semana":
    case "mes": {
      const book = bookFromWord(ctx, args[0]) ?? defaultBook(ctx);
      if (!book) return void tg.send(chatId, "No tienes libros todavía. Habla con el administrador.");
      const period: Period = cmd === "hoy" ? "d" : cmd === "semana" ? "w" : "m";
      const r = await periodReport(db, ctx, book, period, 0, today);
      await tg.send(chatId, r.text, r.keyboard);
      return;
    }

    case "saldos": {
      const book = bookFromWord(ctx, args[0]) ?? defaultBook(ctx);
      if (!book) return;
      const r = await balancesReport(db, ctx, book);
      await tg.send(chatId, r.text, r.keyboard);
      return;
    }

    case "ultimos": {
      const txs = await listTransactions(db, { bookIds: ctx.books.map((b) => b.id), limit: 10 });
      if (!txs.length) return void tg.send(chatId, "Todavía no hay registros.");
      const lines = ["🧾 <b>Últimos registros</b> (toca un número para corregir o borrar)", ""];
      txs.forEach((t, i) => {
        const cat = ctx.categories.find((c) => c.id === t.category_id);
        const book = ctx.books.find((b) => b.id === t.book_id);
        lines.push(
          `<b>${i + 1}.</b> ${cat?.emoji || "•"} ${esc(t.description || cat?.name || t.type)} — ${formatMoney(Math.abs(t.amount), t.currency)} · ${relativeDay(t.occurred_on, today)}${ctx.books.length > 1 ? ` · <i>${esc(book?.name)}</i>` : ""}`,
        );
      });
      await tg.send(chatId, lines.join("\n"), grid(txs.map((t, i) => ({ text: String(i + 1), callback_data: `t:${t.id}:show` })), 5));
      return;
    }

    case "por": {
      const [who, ...more] = args;
      const target = findByName(ctx.people, who);
      if (!target || !more.length) {
        const names = ctx.people.filter((p) => p.id !== ctx.person.id).map((p) => p.name).join(", ");
        return void tg.send(chatId, `Escribe así: <code>/por mamá 20000 droguería</code>\nPersonas de tu hogar: ${esc(names || "ninguna")}`);
      }
      return handleEntry(more.join(" "), chatId, ctx, today, deps, { forcedPersonId: target.id });
    }

    case "casa":
    case "personal": {
      const book = bookFromWord(ctx, cmd);
      if (!book) return void tg.send(chatId, cmd === "casa" ? "No perteneces a ningún hogar todavía." : "No tienes libro personal.");
      if (!rest) {
        const r = await periodReport(db, ctx, book, "m", 0, today);
        return void tg.send(chatId, r.text, r.keyboard);
      }
      return handleEntry(rest, chatId, ctx, today, deps, { forcedBookId: book.id });
    }

    case "libro": {
      if (ctx.books.length < 2) return void tg.send(chatId, `Tus registros se guardan en <b>${esc(ctx.books[0]?.name ?? "-")}</b>.`);
      const current = defaultBook(ctx);
      await tg.send(
        chatId,
        `Ahora tus gastos se guardan por defecto en <b>${esc(current?.name ?? "-")}</b>.\n¿Dónde quieres guardarlos?`,
        [ctx.books.map((b) => ({ text: `${b.kind === "household" ? "🏠" : "👤"} ${b.name}`, callback_data: `b:${b.id}` }))],
      );
      return;
    }

    case "saldo":
      return reconcile(args, chatId, ctx, today, deps);

    case "deudas":
    case "prestamos":
    case "debo": {
      const r = await debtsReport(db, ctx);
      await tg.send(chatId, r.text, r.keyboard);
      return;
    }

    case "deuda":
      return createDebtCommand(args, chatId, ctx, deps);

    case "recordatorio":
    case "recordatorios": {
      const a = norm(args[0] ?? "");
      if (a === "no" || a === "off" || a === "apagar") {
        await updatePerson(db, ctx.person.id, { reminder_enabled: 0 });
        return void tg.send(chatId, "🔕 Listo, no te enviaré recordatorios. Actívalos con <code>/recordatorio 20</code>");
      }
      const hour = Number(a.replace(/[^0-9]/g, ""));
      if (a && hour >= 0 && hour <= 23 && /\d/.test(a)) {
        await updatePerson(db, ctx.person.id, { reminder_enabled: 1, reminder_hour: hour });
        return void tg.send(chatId, `⏰ Te recordaré todos los días a las <b>${hour}:00</b>.`);
      }
      return void tg.send(
        chatId,
        ctx.person.reminder_enabled
          ? `⏰ Tu recordatorio diario es a las <b>${ctx.person.reminder_hour}:00</b>.\nCámbialo: <code>/recordatorio 21</code> · Apágalo: <code>/recordatorio no</code>`
          : "🔕 Los recordatorios están apagados. Actívalos con <code>/recordatorio 20</code>",
      );
    }

    case "panel":
    case "admin": {
      const token = await createLoginToken(db, ctx.person.id);
      const url = `${deps.origin}/login?t=${token}`;
      const host = new URL(deps.origin).hostname;
      if (host === "localhost" || host === "127.0.0.1") {
        // Telegram no acepta botones hacia el PC local: se manda el enlace para copiarlo en el navegador del PC.
        await tg.send(chatId, `🔐 Modo local: abre este enlace en el navegador de tu PC (sirve una vez, 15 minutos):\n<code>${esc(url)}</code>`);
        return;
      }
      await tg.send(chatId, "🔐 Toca el botón para abrir el panel.\n<i>El enlace sirve una sola vez y vence en 15 minutos.</i>", [
        [{ text: "📊 Abrir panel", url }],
      ]);
      return;
    }

    case "invitar":
      return invite(args, chatId, ctx, deps);

    case "cancelar":
      await tg.send(chatId, "Listo, cancelado.");
      return;

    default:
      await tg.send(chatId, `No conozco ese comando.\n\n${HELP_TEXT}`);
  }
}

async function reconcile(args: string[], chatId: number, ctx: PersonContext, today: string, deps: BotDeps) {
  const { env, tg } = deps;
  const db = env.DB;
  let amount: number | null = null;
  let amountIdx = -1;
  for (let i = 0; i < args.length; i++) {
    const a = parseAmountToken(norm(args[i]), args[i + 1] ? norm(args[i + 1]) : undefined);
    if (a) {
      amount = a.minor;
      amountIdx = i;
      break;
    }
  }
  const nameWords = args.filter((_, i) => i !== amountIdx && i !== amountIdx + 1).join(" ");
  const book = defaultBook(ctx);
  const accounts = [...ctx.accounts.filter((a) => a.book_id === book?.id), ...ctx.accounts.filter((a) => a.book_id !== book?.id)];
  const account = findByName(accounts, nameWords) ?? (nameWords ? undefined : accounts.find((a) => a.is_default));
  if (amount === null || !account) {
    const names = ctx.accounts.filter((a) => a.book_id === book?.id).map((a) => a.name).join(", ");
    return void tg.send(chatId, `Escribe la cuenta y cuánto tienes de verdad:\n<code>/saldo nequi 85000</code>\nCuentas: ${esc(names)}`);
  }
  const balances = await accountBalances(db, account.book_id);
  const current = balances.find((b) => b.account.id === account.id)?.balance ?? 0;
  const diff = amount - current;
  if (diff === 0) return void tg.send(chatId, `✅ ${esc(account.name)} cuadra perfecto: ${formatMoney(amount, account.currency)}`);

  const draft: Draft = {
    type: "adjust",
    amount: diff,
    currency: account.currency,
    description: diff < 0 ? "Gasto no registrado" : "Ajuste a favor",
    bookId: account.book_id,
    categoryId: null,
    accountId: account.id,
    toAccountId: null,
    personId: ctx.person.id,
    date: today,
    source: "command",
  };
  const id = await insertTransaction(db, draft, ctx.person.id);
  await tg.send(
    chatId,
    `⚖️ <b>Ajusté ${esc(account.name)}</b>\nEl bot decía ${formatMoney(current, account.currency)}, tienes ${formatMoney(amount, account.currency)}.\n` +
      `Diferencia: <b>${formatMoney(diff, account.currency, { sign: true })}</b>` +
      (diff < 0 ? "\n<i>Eso es plata que salió y no se registró.</i>" : ""),
    [[{ text: "↩️ Deshacer", callback_data: `t:${id}:del` }]],
  );
}

/** /deudas: lo que debes y lo que te deben, con botón para abonar la cuota. */
async function debtsReport(db: D1Database, ctx: PersonContext): Promise<{ text: string; keyboard: Keyboard }> {
  const rows = await debtOverview(db, ctx.books.map((b) => b.id));
  if (!rows.length) {
    return {
      text:
        "🏦 No tienes deudas ni préstamos registrados.\n\n" +
        "Registrar una deuda: <code>/deuda Moto 6000000</code>\n" +
        "(si ya abonaste: <code>/deuda Moto 6000000 debo 4500000 cuota 250000</code>)\n" +
        "Un préstamo que diste: <code>presté 100000 a Pedro nequi</code>",
      keyboard: [],
    };
  }
  const debts = rows.filter((r) => r.kind !== "receivable");
  const loans = rows.filter((r) => r.kind === "receivable");
  const lines = ["🏦 <b>Deudas y préstamos</b>"];
  const bookName = (id: number) => (ctx.books.length > 1 ? ` <i>· ${esc(ctx.books.find((b) => b.id === id)?.name)}</i>` : "");
  let owe = 0;
  let owed = 0;
  if (debts.length) {
    lines.push("", "<b>Lo que debes</b>");
    for (const r of debts) {
      const p = debtProgress(r);
      if (r.currency === "COP") owe += p.remaining;
      lines.push(`${debtLine(esc(r.name), r.kind, p.remaining, p.pct, r.currency)}${bookName(r.book_id)}`);
      if (r.installment) lines.push(`   Cuota: ${formatMoney(r.installment, r.currency)}`);
    }
  }
  if (loans.length) {
    lines.push("", "<b>Lo que te deben</b>");
    for (const r of loans) {
      const p = debtProgress(r);
      if (r.currency === "COP") owed += p.remaining;
      lines.push(`${debtLine(esc(r.name), r.kind, p.remaining, p.pct, r.currency)}${bookName(r.book_id)}`);
    }
  }
  lines.push("━━━━━━━━━━");
  if (owe) lines.push(`Debes en total: <b>${formatMoney(owe)}</b>`);
  if (owed) lines.push(`Te deben en total: <b>${formatMoney(owed)}</b>`);
  lines.push("", "<i>Abonar:</i> <code>abono Moto 250000 nu</code>", "<i>Cobrar:</i> <code>Pedro me pagó 50000 nequi</code>");
  const keyboard = grid(
    debts
      .filter((r) => r.installment && debtProgress(r).remaining > 0)
      .map((r) => ({ text: `💸 Abonar cuota ${r.name}`, callback_data: `p:${r.id}` })),
    1,
  );
  return { text: lines.join("\n"), keyboard };
}

/** /deuda Moto 6000000 [debo 4500000] [cuota 250000] [casa|personal] */
async function createDebtCommand(args: string[], chatId: number, ctx: PersonContext, deps: BotDeps) {
  const { tg, env } = deps;
  let original: number | null = null;
  let pending: number | null = null;
  let installment: number | null = null;
  let book = defaultBook(ctx);
  const nameWords: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const t = norm(args[i]);
    const next = args[i + 1] ? norm(args[i + 1]) : undefined;
    if ((t === "cuota" || t === "debo" || t === "pendiente" || t === "falta") && next) {
      const a = parseAmountToken(next, args[i + 2] ? norm(args[i + 2]) : undefined);
      if (a) {
        if (t === "cuota") installment = a.minor;
        else pending = a.minor;
        i += a.usedNext ? 2 : 1;
        continue;
      }
    }
    const fromWord = bookFromWord(ctx, t);
    if ((t === "casa" || t === "hogar" || t === "personal") && fromWord) {
      book = fromWord;
      continue;
    }
    const a = parseAmountToken(t, next);
    if (a && original === null) {
      original = a.minor;
      if (a.usedNext) i++;
      continue;
    }
    nameWords.push(args[i]);
  }
  const name = nameWords.join(" ").trim().slice(0, 60);
  if (!name || original === null || !book) {
    return void tg.send(
      chatId,
      "Escribe así:\n<code>/deuda Moto 6000000</code>\nSi ya abonaste parte: <code>/deuda Moto 6000000 debo 4500000 cuota 250000</code>\n" +
        "Agrega <code>casa</code> o <code>personal</code> para elegir dónde va.",
    );
  }
  const remaining = pending ?? original;
  if (remaining > original) return void tg.send(chatId, "Lo que debes no puede ser más que el monto original.");
  const acc = await createDebtAccount(env.DB, {
    bookId: book.id,
    name,
    kind: "debt",
    opening: -remaining,
    principal: original,
    installment,
    currency: book.currency,
  });
  const paid = original - remaining;
  await tg.send(
    chatId,
    `🏦 <b>Deuda registrada: ${esc(acc.name)}</b>\n📒 ${esc(book.name)}\n` +
      `Monto original: ${formatMoney(original)}\n` +
      (paid ? `Ya abonado: ${formatMoney(paid)}\n` : "") +
      `Debes: <b>${formatMoney(remaining)}</b>` +
      (installment ? `\nCuota: ${formatMoney(installment)}` : "") +
      `\n\nPara abonar escribe: <code>abono ${esc(name.split(" ").pop()!.toLowerCase())} ${installment ? installment / 100 : 100000}</code>`,
  );
}

async function invite(args: string[], chatId: number, ctx: PersonContext, deps: BotDeps) {
  const { env, tg } = deps;
  const db = env.DB;
  if (!ctx.person.is_admin) return void tg.send(chatId, "Solo el administrador puede invitar.");
  const toHousehold = args.some((a) => ["casa", "hogar"].includes(norm(a)));
  const name = args.filter((a) => !["casa", "hogar"].includes(norm(a))).join(" ").trim();
  if (!name) return void tg.send(chatId, "Escribe así: <code>/invitar Mamá casa</code> (casa = la agrego al hogar)");

  const people = await listPeople(db);
  let person: Person | undefined = people.find((p) => norm(p.name) === norm(name));
  if (person?.telegram_id) return void tg.send(chatId, `${esc(person.name)} ya está conectado(a).`);
  if (!person) person = await createPerson(db, { name });

  let householdNote = "";
  if (toHousehold) {
    const households = await listHouseholds(db);
    const hb = ctx.books.find((b) => b.kind === "household");
    const household = households.find((h) => h.id === hb?.household_id) ?? households[0];
    if (household) {
      await addMember(db, household.id, person.id);
      // Sus gastos van por defecto al hogar (igual que al agregarla desde el panel).
      const hb = await householdBookFor(db, household.id);
      if (hb && !person.is_admin) await updatePerson(db, person.id, { default_book_id: hb.id });
      householdNote = `\nLa agregué al hogar <b>${esc(household.name)}</b>.`;
    } else {
      householdNote = "\n⚠️ Todavía no hay hogar: créalo en el /panel.";
    }
  }
  const code = await createInvite(db, person.id);
  const me = await tg.call<{ username: string }>("getMe", {});
  const link = `https://t.me/${me?.username ?? "TU_BOT"}?start=${code}`;
  await tg.send(
    chatId,
    `✉️ Invitación para <b>${esc(person.name)}</b>${householdNote}\n\nReenvíale este enlace (sirve 7 días, una vez):\n${link}`,
  );
}

/* ═════════════════════════ Registro de movimientos ═════════════════════════ */

interface EntryOpts {
  forcedBookId?: number;
  forcedPersonId?: number;
}

/** Cambia un borrador de libro y busca la categoría/cuenta equivalente en el nuevo libro. */
export function moveDraftToBook(d: Draft, bookId: number, ctx: PersonContext): Draft {
  if (d.bookId === bookId) return d;
  const book = ctx.books.find((b) => b.id === bookId);
  if (!book) return d;
  const oldCat = ctx.categories.find((c) => c.id === d.categoryId);
  const newCat = oldCat ? ctx.categories.find((c) => c.book_id === bookId && norm(c.name) === norm(oldCat.name)) : undefined;
  const accs = ctx.accounts.filter((a) => a.book_id === bookId);
  const oldAcc = ctx.accounts.find((a) => a.id === d.accountId);
  // Misma cuenta por nombre en el otro libro; si no existe y hay varias, el bot pregunta.
  const newAcc = (oldAcc && accs.find((a) => norm(a.name) === norm(oldAcc.name))) ?? (accs.length === 1 ? accs[0] : undefined);
  const members = ctx.householdMembers[bookId] ?? [];
  return {
    ...d,
    bookId,
    categoryId: newCat?.id ?? null,
    accountId: newAcc?.id ?? null,
    toAccountId: null,
    currency: newAcc?.currency ?? d.currency,
    personId: book.kind === "household" && d.personId && members.includes(d.personId) ? d.personId : ctx.person.id,
    type: d.type === "transfer" ? "expense" : d.type,
  };
}

function applyOpts(d: Draft, ctx: PersonContext, opts: EntryOpts): Draft {
  let out = d;
  if (opts.forcedBookId) out = moveDraftToBook(out, opts.forcedBookId, ctx);
  if (opts.forcedPersonId) {
    const shared = ctx.books.find(
      (b) => b.kind === "household" && (ctx.householdMembers[b.id] ?? []).includes(opts.forcedPersonId!),
    );
    if (shared) out = { ...moveDraftToBook(out, shared.id, ctx), personId: opts.forcedPersonId };
  }
  return out;
}

/** Crea la deuda/préstamo nuevo si hace falta, guarda el movimiento y lo muestra. */
async function persistDraft(db: D1Database, draft: Draft, ctx: PersonContext): Promise<{ id: number; draft: Draft }> {
  const m = await materializeDraft(db, draft);
  if (m.created) ctx.accounts.push(m.created);
  const id = await insertTransaction(db, m.draft, ctx.person.id);
  return { id, draft: m.draft };
}

async function saveAndShow(draft: Draft, chatId: number, ctx: PersonContext, today: string, deps: BotDeps) {
  const saved = await persistDraft(deps.env.DB, draft, ctx);
  await deps.tg.send(chatId, cardText(saved.draft, ctx, today, "saved", await debtNote(deps.env.DB, saved.draft, ctx)), savedKeyboard(saved.id));
}

/** Después de un abono o préstamo, cuánto queda: "Te falta $4.250.000 (29% pagado)". */
async function debtNote(db: D1Database, d: Draft, ctx: PersonContext): Promise<string | undefined> {
  if (d.type !== "transfer") return undefined;
  const ids = [d.accountId, d.toAccountId].filter(Boolean) as number[];
  const related = ctx.accounts.find((a) => ids.includes(a.id) && (a.kind === "debt" || a.kind === "credit" || a.kind === "receivable"));
  if (!related) return undefined;
  const row = (await debtOverview(db, [related.book_id], true)).find((r) => r.id === related.id);
  if (!row) return undefined;
  const p = debtProgress(row);
  if (row.kind === "receivable") {
    return p.remaining > 0 ? `🤝 ${esc(row.name)} todavía te debe <b>${formatMoney(p.remaining, row.currency)}</b>` : `🎉 ${esc(row.name)} ya te pagó todo`;
  }
  return p.remaining > 0
    ? `🏦 Te falta <b>${formatMoney(p.remaining, row.currency)}</b> de ${esc(row.name)}${p.pct ? ` (${p.pct}% pagado)` : ""}`
    : `🎉 ¡${esc(row.name)} quedó pagada!`;
}

async function sendPending(draft: Draft, chatId: number, ctx: PersonContext, today: string, deps: BotDeps, extra?: string) {
  const id = await saveDraft(deps.env.DB, ctx.person.id, chatId, draft);
  await deps.tg.send(chatId, cardText(draft, ctx, today, "pending", extra), pendingKeyboard(id, draft, ctx));
}

async function handleEntry(text: string, chatId: number, ctx: PersonContext, today: string, deps: BotDeps, opts: EntryOpts) {
  const { env, tg } = deps;
  const db = env.DB;
  if (!ctx.books.length) return void tg.send(chatId, "Todavía no tienes dónde guardar gastos. Habla con el administrador.");

  // 1. Deudas y préstamos ("abono moto 250000", "presté 100000 a Pedro")
  const debt = opts.forcedPersonId ? null : parseDebtIntent(text, ctx, today, { forcedBookId: opts.forcedBookId });
  if (debt) {
    if ("error" in debt) return void tg.send(chatId, `🤔 ${debt.error}`);
    if (debt.autoSave) return saveAndShow(debt.draft, chatId, ctx, today, deps);
    return sendPending(debt.draft, chatId, ctx, today, deps);
  }

  // 2. Gastos, ingresos y movimientos ("45000 mercado efectivo")
  const q = quickParse(text, ctx, today, opts);

  if (q.draft && q.autoSave) return saveAndShow(q.draft, chatId, ctx, today, deps);

  const hasWords = /[a-záéíóúñ]{3,}/i.test(text);
  if ((q.needsAi || !q.draft) && hasWords && aiAvailable(env)) {
    const done = await runAi({ text }, chatId, ctx, today, deps, opts);
    if (done) return;
  }

  if (q.draft) return sendPending(q.draft, chatId, ctx, today, deps);

  await tg.send(
    chatId,
    "🤔 No encontré el monto.\nEscribe por ejemplo: <code>45000 mercado</code> o <code>12mil almuerzo</code>\n/ayuda para ver más ejemplos.",
  );
}

/** Devuelve true si la IA respondió algo (borradores o una pregunta). */
async function runAi(input: AiInput, chatId: number, ctx: PersonContext, today: string, deps: BotDeps, opts: EntryOpts): Promise<boolean> {
  const { env, tg } = deps;
  await tg.typing(chatId);
  try {
    const book = defaultBook(ctx);
    const r = await extractWithAi(env, ctx, today, input, book?.id ?? null);
    await logAiUsage(env.DB, {
      personId: ctx.person.id,
      model: r.model,
      kind: input.image || input.pdfBase64 ? "photo" : "text",
      inputTokens: r.usage.inputTokens,
      outputTokens: r.usage.outputTokens,
    });
    if (r.drafts.length) {
      const many = r.drafts.length > 1 ? `🧩 Encontré ${r.drafts.length} registros. Revisa cada uno:` : null;
      if (many) await tg.send(chatId, many);
      for (const d of r.drafts.slice(0, 8)) await sendPending(applyOpts(d, ctx, opts), chatId, ctx, today, deps);
      return true;
    }
    if (r.question) {
      await tg.send(chatId, `🤔 ${esc(r.question)}`);
      return true;
    }
    return false;
  } catch (err) {
    if (!(err instanceof AiUnavailableError)) console.error("IA falló:", err);
    return false;
  }
}

async function handleMedia(msg: TgMessage, ctx: PersonContext, today: string, deps: BotDeps) {
  const { env, tg } = deps;
  const chatId = msg.chat.id;
  if (!aiAvailable(env)) {
    return void tg.send(chatId, "📸 Para leer fotos necesito la IA activada. Por ahora escribe el gasto, por ejemplo: <code>45000 mercado</code>");
  }

  let fileId: string | undefined;
  let mediaKind: "image" | "pdf" = "image";
  if (msg.photo?.length) {
    const sizes = [...msg.photo].sort((a, b) => a.width - b.width);
    fileId = (sizes.filter((s) => s.width <= 1600).pop() ?? sizes[sizes.length - 1]).file_id;
  } else if (msg.document) {
    const mime = msg.document.mime_type ?? "";
    if (mime === "application/pdf") mediaKind = "pdf";
    else if (!mime.startsWith("image/")) return void tg.send(chatId, "Solo puedo leer fotos o PDF de recibos.");
    if ((msg.document.file_size ?? 0) > 4_500_000) return void tg.send(chatId, "El archivo es muy pesado. Manda una foto más liviana.");
    fileId = msg.document.file_id;
  }
  if (!fileId) return;

  await tg.send(chatId, "📸 Leyendo el recibo…");
  const file = await tg.download(fileId);
  if (!file) return void tg.send(chatId, "No pude descargar la imagen. Intenta otra vez.");
  const base64 = Buffer.from(file.bytes).toString("base64");
  const ext = file.path.split(".").pop()?.toLowerCase();
  const mediaType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";

  const caption = (msg.caption ?? "").trim();
  const opts: EntryOpts = {};
  const firstWord = norm(caption.split(/\s+/)[0] ?? "");
  if (firstWord === "/casa" || firstWord === "casa") opts.forcedBookId = bookFromWord(ctx, "casa")?.id;
  if (firstWord === "/personal" || firstWord === "personal") opts.forcedBookId = bookFromWord(ctx, "personal")?.id;

  const input: AiInput = mediaKind === "pdf" ? { pdfBase64: base64, text: caption } : { image: { base64, mediaType }, text: caption };
  const ok = await runAi(input, chatId, ctx, today, deps, opts);
  if (!ok) await tg.send(chatId, "😕 No logré leer el recibo. Escribe el gasto a mano, por ejemplo: <code>45000 mercado</code>");
}

/* ═════════════════════════ Estados (respuestas a "escribe el monto") ═════════════════════════ */

async function handleState(
  state: { state: string; data: Record<string, unknown> },
  text: string,
  chatId: number,
  ctx: PersonContext,
  today: string,
  deps: BotDeps,
): Promise<boolean> {
  const db = deps.env.DB;
  const { kind, id, messageId } = state.data as { kind: TargetKind; id: string; messageId: number };
  const target = await loadTarget(kind, id, ctx, db);
  if (!target) {
    await clearChatState(db, ctx.person.id);
    return false;
  }
  const tokens = text.split(/\s+/).map((t) => norm(t));

  if (state.state === "edit_amount") {
    const a = parseAmountToken(tokens[0], tokens[1]);
    if (!a) {
      await deps.tg.send(chatId, "No entendí el monto. Escríbelo así: <code>45000</code> (o /cancelar)");
      return true;
    }
    target.draft.amount = target.draft.type === "adjust" && target.draft.amount < 0 ? -a.minor : a.minor;
  } else if (state.state === "edit_date") {
    const hit = parseDateWords(tokens, today);
    if (!hit || hit.date > today) {
      await deps.tg.send(chatId, "No entendí la fecha. Escríbela así: <code>15/12</code> o <code>ayer</code> (o /cancelar)");
      return true;
    }
    target.draft.date = hit.date;
  } else {
    await clearChatState(db, ctx.person.id);
    return false;
  }

  await saveTarget(kind, id, target.draft, db);
  await clearChatState(db, ctx.person.id);
  await rerender(kind, id, target.draft, chatId, messageId, ctx, today, deps);
  await deps.tg.send(chatId, "✅ Corregido (arriba está actualizado).");
  return true;
}

/* ═════════════════════════ Botones ═════════════════════════ */

interface Target {
  draft: Draft;
  deleted: boolean;
}

async function loadTarget(kind: TargetKind, id: string, ctx: PersonContext, db: D1Database): Promise<Target | null> {
  if (kind === "d") {
    const d = await getDraft(db, id);
    return d && d.personId === ctx.person.id ? { draft: d.draft, deleted: false } : null;
  }
  const t = await getTransaction(db, Number(id));
  if (!t || !ctx.books.some((b) => b.id === t.book_id)) return null;
  return { draft: txToDraft(t), deleted: Boolean(t.deleted_at) };
}

async function saveTarget(kind: TargetKind, id: string, draft: Draft, db: D1Database) {
  if (kind === "d") await updateDraft(db, id, draft);
  else await updateTransaction(db, Number(id), draft);
}

async function rerender(
  kind: TargetKind, id: string, draft: Draft, chatId: number, messageId: number,
  ctx: PersonContext, today: string, deps: BotDeps,
) {
  if (kind === "d") await deps.tg.edit(chatId, messageId, cardText(draft, ctx, today, "pending"), pendingKeyboard(id, draft, ctx));
  else await deps.tg.edit(chatId, messageId, cardText(draft, ctx, today, "saved"), savedEditKeyboard(Number(id), draft, ctx));
}

async function handleCallback(cb: TgCallbackQuery, deps: BotDeps) {
  const { env, tg } = deps;
  const db = env.DB;
  const person = await getPersonByTelegram(db, cb.from.id);
  const msg = cb.message;
  if (!person || !msg || !cb.data) {
    await tg.answer(cb.id);
    return;
  }
  const ctx = await loadContext(db, person);
  const today = todayLocal(tzOffset(env));
  const chatId = msg.chat.id;
  const messageId = msg.message_id;
  const parts = cb.data.split(":");
  const [scope] = parts;

  // Reportes
  if (scope === "r") {
    const [, period, bookId, offset] = parts;
    const book = ctx.books.find((b) => b.id === Number(bookId));
    if (book) {
      const r = await periodReport(db, ctx, book, period as Period, Number(offset), today);
      await tg.edit(chatId, messageId, r.text, r.keyboard);
    }
    await tg.answer(cb.id);
    return;
  }
  if (scope === "s") {
    const book = ctx.books.find((b) => b.id === Number(parts[1]));
    if (book) {
      const r = await balancesReport(db, ctx, book);
      await tg.edit(chatId, messageId, r.text, r.keyboard);
    }
    await tg.answer(cb.id);
    return;
  }
  if (scope === "b") {
    const book = ctx.books.find((b) => b.id === Number(parts[1]));
    if (book) {
      await updatePerson(db, person.id, { default_book_id: book.id });
      await tg.edit(chatId, messageId, `👍 Desde ahora tus gastos se guardan en <b>${esc(book.name)}</b>.\nPara uno distinto escribe /casa o /personal antes del gasto.`);
    }
    await tg.answer(cb.id);
    return;
  }
  if (scope === "p") {
    // Abonar la cuota de una deuda desde /deudas
    const acc = ctx.accounts.find((a) => a.id === Number(parts[1]) && (a.kind === "debt" || a.kind === "credit"));
    if (acc?.installment) {
      const money = ctx.accounts.filter((a) => a.book_id === acc.book_id && isSpendable(a) && a.id !== acc.id);
      await sendPending(
        {
          type: "transfer",
          amount: acc.installment,
          currency: acc.currency,
          description: `Abono ${acc.name}`,
          bookId: acc.book_id,
          categoryId: null,
          accountId: money.length === 1 ? money[0].id : null,
          toAccountId: acc.id,
          personId: person.id,
          date: today,
          source: "command",
        },
        chatId, ctx, today, deps,
      );
    }
    await tg.answer(cb.id);
    return;
  }
  if (scope === "n") {
    await tg.edit(chatId, messageId, "🙌 ¡Perfecto! Día sin gastos. Hasta mañana.");
    await tg.answer(cb.id, "¡Bien! 💪");
    return;
  }
  if (scope !== "d" && scope !== "t") {
    await tg.answer(cb.id);
    return;
  }

  const kind = scope as TargetKind;
  const [, id, action, arg] = parts;
  const target = await loadTarget(kind, id, ctx, db);
  if (!target) {
    await tg.answer(cb.id, "Este registro ya no está disponible.");
    await tg.edit(chatId, messageId, "⌛ Este registro ya no está disponible.");
    return;
  }
  const d = target.draft;
  const book = ctx.books.find((b) => b.id === d.bookId);
  const back = { text: "⬅️ Volver", callback_data: `${kind}:${id}:back` };
  const showPicker = async (title: string, kb: Keyboard) => {
    await tg.edit(chatId, messageId, `${cardText(d, ctx, today, kind === "d" ? "pending" : "saved")}\n\n<b>${title}</b>`, [...kb, [back]]);
    await tg.answer(cb.id);
  };
  const update = async (next: Draft, note?: string) => {
    await saveTarget(kind, id, next, db);
    await rerender(kind, id, next, chatId, messageId, ctx, today, deps);
    await tg.answer(cb.id, note);
  };

  const saveNow = async (draft: Draft) => {
    const saved = await persistDraft(db, draft, ctx);
    await deleteDraft(db, id);
    await tg.edit(chatId, messageId, cardText(saved.draft, ctx, today, "saved", await debtNote(db, saved.draft, ctx)), savedKeyboard(saved.id));
    await tg.answer(cb.id, "Guardado ✅");
  };
  /** Elección de un toque: si ya no falta nada (y el monto no es dudoso), se guarda de una vez. */
  const quickSet = async (next: Draft) => {
    if (kind === "d" && !missingField(next) && !isSmallAmount(next)) return saveNow(next);
    return update(next);
  };
  const accountOf = (aid: string | undefined) =>
    ctx.accounts.find((a) => a.id === Number(aid) && a.book_id === d.bookId);

  switch (action) {
    case "save": {
      if (kind !== "d") break;
      if (missingField(d)) {
        await rerender(kind, id, d, chatId, messageId, ctx, today, deps);
        await tg.answer(cb.id, "Falta un dato: elígelo con los botones");
        return;
      }
      return saveNow(d);
    }
    case "qa": {
      const acc = accountOf(arg);
      if (!acc) break;
      return quickSet({ ...d, accountId: acc.id, currency: acc.currency });
    }
    case "qt": {
      const acc = accountOf(arg);
      if (!acc || acc.id === d.accountId) break;
      return quickSet({ ...d, toAccountId: acc.id, type: "transfer", categoryId: null });
    }
    case "qc": {
      const cat = ctx.categories.find((c) => c.id === Number(arg) && c.book_id === d.bookId);
      if (!cat) break;
      return quickSet({ ...d, categoryId: cat.id });
    }
    case "more":
      if (kind !== "d") break;
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "pending"), moreKeyboard(id, d, ctx));
      await tg.answer(cb.id);
      return;
    case "cancel":
      if (kind === "d") await deleteDraft(db, id);
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "cancelled"));
      await tg.answer(cb.id);
      return;
    case "del":
      if (kind !== "t") break;
      await softDeleteTransaction(db, Number(id));
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "deleted"), deletedKeyboard(Number(id)));
      await tg.answer(cb.id, "Borrado");
      return;
    case "restore":
      if (kind !== "t") break;
      await restoreTransaction(db, Number(id));
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "saved"), savedKeyboard(Number(id)));
      await tg.answer(cb.id, "Restaurado");
      return;
    case "show":
      if (kind !== "t") break;
      await tg.send(
        chatId,
        cardText(d, ctx, today, target.deleted ? "deleted" : "saved"),
        target.deleted ? deletedKeyboard(Number(id)) : savedKeyboard(Number(id)),
      );
      await tg.answer(cb.id);
      return;
    case "edit":
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "saved"), savedEditKeyboard(Number(id), d, ctx));
      await tg.answer(cb.id);
      return;
    case "done":
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "saved"), savedKeyboard(Number(id)));
      await tg.answer(cb.id);
      return;
    case "back":
      await rerender(kind, id, d, chatId, messageId, ctx, today, deps);
      await tg.answer(cb.id);
      return;

    case "cat":
      if (!arg) return showPicker("Elige la categoría:", pickCategories(kind, id, d, ctx));
      return update({ ...d, categoryId: Number(arg) });
    case "acc":
      if (!arg) return showPicker(d.type === "transfer" ? "¿De qué cuenta sale?" : "¿Con qué cuenta se pagó?", pickAccounts(kind, id, d, ctx, "acc"));
      {
        const acc = ctx.accounts.find((a) => a.id === Number(arg));
        return update({ ...d, accountId: Number(arg), currency: acc?.currency ?? d.currency });
      }
    case "to":
      if (!arg) return showPicker("¿A qué cuenta va la plata?", pickAccounts(kind, id, d, ctx, "to"));
      return update({ ...d, toAccountId: Number(arg), type: "transfer", categoryId: null });
    case "book":
      if (!arg) {
        return showPicker("¿En qué libro va?", [
          ctx.books.map((b) => ({ text: `${b.kind === "household" ? "🏠" : "👤"} ${b.name}`, callback_data: `${kind}:${id}:book:${b.id}` })),
        ]);
      }
      return update(moveDraftToBook(d, Number(arg), ctx));
    case "per": {
      const members = book ? ctx.householdMembers[book.id] ?? [] : [];
      if (!arg) {
        return showPicker(
          "¿De quién es este gasto?",
          grid(members.map((pid) => ({ text: ctx.people.find((p) => p.id === pid)?.name ?? "?", callback_data: `${kind}:${id}:per:${pid}` }))),
        );
      }
      if (!members.includes(Number(arg))) break;
      return update({ ...d, personId: Number(arg) });
    }
    case "date":
      if (!arg) {
        const options = [0, -1, -2, -3, -4, -5].map((o) => {
          const iso = addDays(today, o);
          return { text: relativeDay(iso, today), callback_data: `${kind}:${id}:date:${iso}` };
        });
        return showPicker("¿Qué día fue?", [...grid(options, 3), [{ text: "✍️ Otra fecha", callback_data: `${kind}:${id}:date:otra` }]]);
      }
      if (arg === "otra") {
        await setChatState(db, person.id, "edit_date", { kind, id, messageId });
        await tg.send(chatId, "📅 Escribe la fecha, por ejemplo <code>15/12</code>");
        await tg.answer(cb.id);
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(arg)) break;
      return update({ ...d, date: arg });
    case "amt":
      await setChatState(db, person.id, "edit_amount", { kind, id, messageId });
      await tg.send(chatId, "💲 Escribe el monto correcto, por ejemplo <code>45000</code>");
      await tg.answer(cb.id);
      return;
    case "x1000": {
      const next = { ...d, amount: d.amount * 1000 };
      if (kind === "d" && !missingField(next)) return saveNow(next);
      return update(next, `Ahora: ${formatMoney(next.amount)}`);
    }
    case "flip": {
      const next: Draft = { ...d, type: d.type === "income" ? "expense" : "income", categoryId: null, toAccountId: null };
      await saveTarget(kind, id, next, db);
      target.draft = next;
      await tg.edit(chatId, messageId, `${cardText(next, ctx, today, kind === "d" ? "pending" : "saved")}\n\n<b>Elige la categoría:</b>`, [
        ...pickCategories(kind, id, next, ctx),
        [{ text: "⬅️ Volver", callback_data: `${kind}:${id}:back` }],
      ]);
      await tg.answer(cb.id);
      return;
    }
    case "xfer":
      return showPicker("¿A qué cuenta va la plata?", pickAccounts(kind, id, d, ctx, "to"));
  }
  await tg.answer(cb.id);
}

function pickCategories(kind: TargetKind, id: string, d: Draft, ctx: PersonContext): Keyboard {
  const wanted = d.type === "income" ? "income" : "expense";
  const cats = ctx.categories.filter((c) => c.book_id === d.bookId && c.kind === wanted);
  return grid(cats.map((c) => ({ text: `${c.emoji} ${c.name}`.trim(), callback_data: `${kind}:${id}:cat:${c.id}` })), 2);
}

function pickAccounts(kind: TargetKind, id: string, d: Draft, ctx: PersonContext, field: "acc" | "to"): Keyboard {
  // Gastos e ingresos: solo cuentas con plata. Movimientos: también deudas y préstamos (abonos, préstamos).
  const accs = ctx.accounts.filter(
    (a) => a.book_id === d.bookId && (d.type === "transfer" || isSpendable(a)) && (field === "acc" || a.id !== d.accountId),
  );
  return grid(accs.map((a) => ({ text: a.name, callback_data: `${kind}:${id}:${field}:${a.id}` })), 3);
}
