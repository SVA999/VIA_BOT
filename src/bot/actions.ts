/** Comandos que cambian algo: /saldo, /deuda, /invitar, /recordatorio y el enlace al panel. */
import { formatMoney, parseAmountToken } from "../domain/money";
import { esc, findByName, norm } from "../domain/text";
import type { PersonContext } from "../domain/types";
import { defaultBook } from "../services/context";
import { createDebt } from "../services/debts";
import { invitePerson } from "../services/people";
import { adjustBalance } from "../services/record";
import type { BotDeps } from "./deps";

export function bookFromWord(ctx: PersonContext, word: string | undefined) {
  if (!word) return undefined;
  const w = norm(word);
  if (w === "casa" || w === "hogar") return ctx.books.find((b) => b.kind === "household");
  if (w === "personal" || w === "mio") return ctx.books.find((b) => b.kind === "personal" && b.owner_person_id === ctx.person.id);
  return findByName(ctx.books, w);
}

/** /saldo nequi 85000 (LIB-4) */
export async function reconcile(deps: BotDeps, chatId: number, ctx: PersonContext, args: string[]) {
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
    return void await deps.tg.send(chatId, `Escribe la cuenta y cuánto tienes de verdad:\n<code>/saldo nequi 85000</code>\nCuentas: ${esc(names)}`);
  }
  const r = await adjustBalance(deps.app.repos, ctx, account, amount, deps.app.clock.today(), "command");
  if (r.opening) return void await deps.tg.send(chatId, `✅ Saldo inicial de ${esc(account.name)}: <b>${formatMoney(amount, account.currency)}</b>\n<i>Como la cuenta no tenía movimientos, no cuenta como ingreso.</i>`);
  if (r.id === null) return void await deps.tg.send(chatId, `✅ ${esc(account.name)} cuadra perfecto: ${formatMoney(amount, account.currency)}`);
  await deps.tg.send(
    chatId,
    `⚖️ <b>Ajusté ${esc(account.name)}</b>\nEl bot decía ${formatMoney(r.current, account.currency)}, tienes ${formatMoney(amount, account.currency)}.\n` +
      `Diferencia: <b>${formatMoney(r.diff, account.currency, { sign: true })}</b>` +
      (r.diff < 0 ? "\n<i>Eso es plata que salió y no se registró.</i>" : ""),
    [[{ text: "↩️ Deshacer", callback_data: `t:${r.id}:del` }]],
  );
}

/** /deuda Moto 6000000 [debo 4500000] [cuota 250000] [casa|personal] */
export async function createDebtCommand(deps: BotDeps, chatId: number, ctx: PersonContext, args: string[]) {
  let original: number | null = null;
  let pending: number | null = null;
  let installment: number | null = null;
  let book = defaultBook(ctx);
  const nameWords: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const t = norm(args[i]);
    const next = args[i + 1] ? norm(args[i + 1]) : undefined;
    if (["cuota", "debo", "pendiente", "falta"].includes(t) && next) {
      const a = parseAmountToken(next, args[i + 2] ? norm(args[i + 2]) : undefined);
      if (a) {
        if (t === "cuota") installment = a.minor;
        else pending = a.minor;
        i += a.usedNext ? 2 : 1;
        continue;
      }
    }
    if (["casa", "hogar", "personal"].includes(t) && bookFromWord(ctx, t)) {
      book = bookFromWord(ctx, t);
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
  const name = nameWords.join(" ").trim();
  if (!name || original === null || !book) {
    return void await deps.tg.send(
      chatId,
      "Escribe así:\n<code>/deuda Moto 6000000</code>\nSi ya abonaste parte: <code>/deuda Moto 6000000 debo 4500000 cuota 250000</code>\n" +
        "Agrega <code>casa</code> o <code>personal</code> para elegir dónde va.",
    );
  }
  const r = await createDebt(deps.app.repos, { book, name, kind: "debt", principal: original, pending, installment });
  if ("error" in r) return void await deps.tg.send(chatId, r.error);
  const remaining = pending ?? original;
  const paid = original - remaining;
  await deps.tg.send(
    chatId,
    `🏦 <b>Deuda registrada: ${esc(r.name)}</b>\n📒 ${esc(book.name)}\n` +
      `Monto original: ${formatMoney(original)}\n` +
      (paid ? `Ya abonado: ${formatMoney(paid)}\n` : "") +
      `Debes: <b>${formatMoney(remaining)}</b>` +
      (installment ? `\nCuota: ${formatMoney(installment)}` : "") +
      `\n\nPara abonar escribe: <code>abono ${esc(name.split(" ").pop()!.toLowerCase())} ${installment ? installment / 100 : 100000}</code>`,
  );
}

/** /invitar Mamá casa (solo admin) */
export async function inviteCommand(deps: BotDeps, chatId: number, ctx: PersonContext, args: string[]) {
  if (!ctx.person.is_admin) return void await deps.tg.send(chatId, "Solo el administrador puede invitar.");
  const toHousehold = args.some((a) => ["casa", "hogar"].includes(norm(a)));
  const name = args.filter((a) => !["casa", "hogar"].includes(norm(a))).join(" ").trim();
  if (!name) return void await deps.tg.send(chatId, "Escribe así: <code>/invitar Mamá casa</code> (casa = la agrego al hogar)");

  const households = await deps.app.repos.households.list();
  const myHousehold = ctx.books.find((b) => b.kind === "household")?.household_id;
  const householdId = toHousehold ? (households.find((h) => h.id === myHousehold) ?? households[0])?.id ?? null : null;
  const r = await invitePerson(deps.app.repos, name, { householdId });
  if (r.alreadyConnected) return void await deps.tg.send(chatId, `${esc(r.person.name)} ya está conectado(a).`);
  const note = !toHousehold ? "" : r.household ? `\nLa agregué al hogar <b>${esc(r.household.name)}</b>.` : "\n⚠️ Todavía no hay hogar: créalo en el /panel.";
  const me = await deps.tg.call<{ username: string }>("getMe", {});
  const link = `https://t.me/${me?.username ?? "TU_BOT"}?start=${r.code}`;
  await deps.tg.send(chatId, `✉️ Invitación para <b>${esc(r.person.name)}</b>${note}\n\nReenvíale este enlace (sirve 7 días, una vez):\n${link}`);
}

/** /recordatorio [hora|no] */
export async function reminderCommand(deps: BotDeps, chatId: number, ctx: PersonContext, arg: string | undefined) {
  const a = norm(arg ?? "");
  if (a === "no" || a === "off" || a === "apagar") {
    await deps.app.repos.people.update(ctx.person.id, { reminder_enabled: 0 });
    return void await deps.tg.send(chatId, "🔕 Listo, no te enviaré recordatorios. Actívalos con <code>/recordatorio 20</code>");
  }
  const hour = Number(a.replace(/[^0-9]/g, ""));
  if (a && /\d/.test(a) && hour >= 0 && hour <= 23) {
    await deps.app.repos.people.update(ctx.person.id, { reminder_enabled: 1, reminder_hour: hour });
    return void await deps.tg.send(chatId, `⏰ Te recordaré todos los días a las <b>${hour}:00</b>.`);
  }
  await deps.tg.send(
    chatId,
    ctx.person.reminder_enabled
      ? `⏰ Tu recordatorio diario es a las <b>${ctx.person.reminder_hour}:00</b>.\nCámbialo: <code>/recordatorio 21</code> · Apágalo: <code>/recordatorio no</code>`
      : "🔕 Los recordatorios están apagados. Actívalos con <code>/recordatorio 20</code>",
  );
}

/** Enlace de un solo uso al panel; `path` permite abrir directo una página (p. ej. reportes). */
export async function sendPanelLink(deps: BotDeps, chatId: number, ctx: PersonContext, path = "/") {
  const token = await deps.app.repos.auth.createLoginToken(ctx.person.id);
  const url = `${deps.origin}/login?t=${token}${path !== "/" ? `&ir=${encodeURIComponent(path)}` : ""}`;
  const host = new URL(deps.origin).hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    // Telegram no acepta botones hacia el PC local: se manda el enlace para copiarlo en el navegador del PC.
    return void await deps.tg.send(chatId, `🔐 Modo local: abre este enlace en el navegador de tu PC (sirve una vez, 15 minutos):\n<code>${esc(url)}</code>`);
  }
  await deps.tg.send(chatId, "🔐 Toca el botón para abrir el panel.\n<i>El enlace sirve una sola vez y vence en 15 minutos.</i>", [
    [{ text: "📊 Abrir panel", url }],
  ]);
}
