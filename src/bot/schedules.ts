/**
 * Movimientos programados en el chat (spec 012): avisos del cron, botones de los recordatorios y /fijos.
 * Los avisos llegan a todas las personas del libro; la primera respuesta a un recordatorio vale para todos.
 */
import { isoDate, localNow, prettyDate } from "../domain/dates";
import { formatMoney, parseAmountToken } from "../domain/money";
import { daysUntil, type Schedule } from "../domain/schedules";
import { esc, norm } from "../domain/text";
import type { PersonContext } from "../domain/types";
import {
  listSchedules, resolveReminder, runDueSchedules, scheduleRecipients, type ReminderAction, type ResolveResult, type ScheduleEvent,
} from "../services/schedules";
import type { Keyboard, TgCallbackQuery } from "../infra/telegram";
import { savedKeyboard } from "./cards";
import type { BotDeps } from "./deps";

/** Hora local desde la que se ejecutan los programados del día. */
export const SCHEDULE_HOUR = 7;

async function accountLine(deps: BotDeps, s: Schedule): Promise<string> {
  const row = (await deps.app.repos.accounts.balances(s.book_id)).find((b) => b.account.id === s.account_id);
  return row ? `Saldo de ${esc(row.account.name)}: ${formatMoney(row.balance, row.account.currency)}` : "";
}

function autoText(e: Extract<ScheduleEvent, { kind: "auto" }>, balance: string): string {
  const s = e.schedule;
  const money = formatMoney(e.amount, s.currency);
  const head = s.type === "income"
    ? `💰 Entró <b>${esc(s.name)}</b>: +${money}`
    : s.type === "transfer"
      ? `🏦 Se pagó <b>${esc(s.name)}</b>: ${money}`
      : `🔁 Se pagó <b>${esc(s.name)}</b>: ${money}`;
  const lines = [`${head} (programado, ${prettyDate(e.dueOn)})`];
  if (balance) lines.push(balance);
  if (e.negative) lines.push(`⚠️ ${esc(e.negative)}`);
  if (e.finished) lines.push("🎉 Con este pago la deuda quedó en cero: el programado terminó.");
  return lines.join("\n");
}

function remindText(s: Schedule, dueOn: string, suggested: number, today: string): string {
  const when = dueOn === today ? "Hoy toca" : `El ${prettyDate(dueOn)} tocaba`;
  return `📅 ${when} <b>${esc(s.name)}</b> (sugerido ${formatMoney(suggested, s.currency)})`;
}

export function remindKeyboard(scheduleId: number, dueOn: string): Keyboard {
  const cb = (a: string) => `F:${scheduleId}:${dueOn}:${a}`;
  return [
    [{ text: "✅ Ya lo pagué", callback_data: cb("ok") }, { text: "✏️ Otro monto", callback_data: cb("amt") }],
    [{ text: "⏰ Mañana", callback_data: cb("tom") }, { text: "🚫 No este mes", callback_data: cb("skip") }],
  ];
}

/** Lo llama el cron cada hora: desde las 7:00 registra y recuerda lo que toca (PROG-1, PROG-2, PROG-9). */
export async function runSchedules(deps: BotDeps, offsetHours: number, now: Date): Promise<{ sent: number }> {
  const local = localNow(offsetHours, now);
  if (local.getUTCHours() < SCHEDULE_HOUR) return { sent: 0 };
  const today = isoDate(local);
  const repos = deps.app.repos;
  let sent = 0;
  for (const e of await runDueSchedules(repos, today)) {
    try {
      const people = await scheduleRecipients(repos, e.schedule);
      if (e.kind === "auto") {
        const text = autoText(e, await accountLine(deps, e.schedule));
        for (const p of people) {
          await deps.tg.send(p.telegram_chat_id!, text, savedKeyboard(e.txId));
          sent++;
        }
      } else {
        const notices: Array<[number, number]> = [];
        for (const p of people) {
          const m = await deps.tg.send(p.telegram_chat_id!, remindText(e.schedule, e.dueOn, e.suggested, today), remindKeyboard(e.schedule.id, e.dueOn));
          if (m) notices.push([p.telegram_chat_id!, m.message_id]);
          sent++;
        }
        await repos.schedules.setReminder(e.schedule.id, e.dueOn, null, notices);
      }
    } catch (err) {
      console.error(`Programado ${e.schedule.id} falló:`, err);
    }
  }
  return { sent };
}

function resultText(r: ResolveResult, s: Schedule | null, who: string): string {
  const name = esc(s?.name ?? "Programado");
  switch (r.kind) {
    case "done":
      return r.txId === null
        ? `✅ <b>${name}</b>: la deuda ya estaba en cero.`
        : `✅ <b>${name}</b>: ${who} registró ${formatMoney(r.amount, s?.currency)}${r.finished ? ". 🎉 La deuda quedó en cero." : "."}`;
    case "skipped":
      return `🚫 <b>${name}</b>: ${who} marcó «No este mes».`;
    case "postponed":
      return `⏰ <b>${name}</b>: te lo recuerdo mañana.`;
    case "already":
      return `👌 <b>${name}</b> ya lo resolvió ${esc(r.by?.name ?? "otra persona")} (${r.status === "skipped" ? "no este mes" : "pagado"}).`;
    default:
      return "⌛ Este recordatorio ya no está disponible.";
  }
}

/** Aplica una respuesta y actualiza el mensaje de todas las personas que lo recibieron. */
async function applyResolution(
  deps: BotDeps, ctx: PersonContext, scheduleId: number, dueOn: string, action: ReminderAction, amount: number | undefined,
  own: { chatId: number; messageId: number },
): Promise<ResolveResult> {
  const repos = deps.app.repos;
  const today = deps.app.clock.today();
  const r = await resolveReminder(repos, ctx, scheduleId, dueOn, action, today, amount);
  const s = await repos.schedules.get(scheduleId);
  const text = resultText(r, s, esc(ctx.person.name));
  const kb = r.kind === "done" && r.txId ? savedKeyboard(r.txId) : undefined;
  if (r.kind === "done" || r.kind === "skipped") {
    const run = await repos.schedules.getRun(scheduleId, dueOn);
    const notices = JSON.parse(run?.notices ?? "[]") as Array<[number, number]>;
    for (const [chatId, messageId] of notices) {
      if (chatId !== own.chatId || messageId !== own.messageId) await deps.tg.edit(chatId, messageId, text);
    }
  }
  await deps.tg.edit(own.chatId, own.messageId, text, kb);
  return r;
}

/** Botones "F:<programado>:<fecha>:<acción>" (PROG-4). */
export async function handleScheduleCallback(deps: BotDeps, cb: TgCallbackQuery, ctx: PersonContext, parts: string[]) {
  const { tg } = deps;
  const [, sid, dueOn, action] = parts;
  const scheduleId = Number(sid);
  const chatId = cb.message!.chat.id;
  const messageId = cb.message!.message_id;
  if (!Number.isSafeInteger(scheduleId) || !/^\d{4}-\d{2}-\d{2}$/.test(dueOn ?? "")) return void await tg.answer(cb.id);
  if (action === "amt") {
    await deps.app.repos.drafts.setChatState(ctx.person.id, "sched_amount", { scheduleId, dueOn, messageId });
    await tg.send(chatId, "💲 Escribe el monto que pagaste, por ejemplo <code>380000</code>");
    return void await tg.answer(cb.id);
  }
  const map: Record<string, ReminderAction> = { ok: "paid", tom: "tomorrow", skip: "skip" };
  if (!map[action]) return void await tg.answer(cb.id);
  const r = await applyResolution(deps, ctx, scheduleId, dueOn, map[action], undefined, { chatId, messageId });
  await tg.answer(cb.id, r.kind === "done" ? "Guardado ✅" : undefined);
}

/** Respuesta a "Escribe el monto que pagaste". Devuelve true si la consumió. */
export async function handleScheduleAmount(deps: BotDeps, data: Record<string, unknown>, text: string, chatId: number, ctx: PersonContext): Promise<boolean> {
  const tokens = text.split(/\s+/).map((t) => norm(t));
  const a = parseAmountToken(tokens[0] ?? "", tokens[1]);
  if (!a) {
    await deps.tg.send(chatId, "No entendí el monto. Escríbelo así: <code>380000</code> (o /cancelar)");
    return true;
  }
  await deps.app.repos.drafts.clearChatState(ctx.person.id);
  const { scheduleId, dueOn, messageId } = data as { scheduleId: number; dueOn: string; messageId: number };
  await applyResolution(deps, ctx, scheduleId, dueOn, "paid", a.minor, { chatId, messageId });
  await deps.tg.send(chatId, "✅ Listo (arriba está actualizado).");
  return true;
}

/** /fijos: lo que toca en los próximos 7 días y el total mensual. */
export async function fixedMessage(deps: BotDeps, ctx: PersonContext): Promise<{ text: string; keyboard: Keyboard }> {
  const today = deps.app.clock.today();
  const { items, totals, currency } = await listSchedules(deps.app.repos, ctx, today);
  const keyboard: Keyboard = [[{ text: "⚙️ Administrar en el panel", callback_data: "P:fijos" }]];
  if (!items.length) {
    return { text: "🔁 Aún no tienes pagos fijos.\nCréalos en el panel (menú «Pagos fijos»): sueldo, bonos, suscripciones, cuotas.", keyboard };
  }
  const soon = items.filter((s) => s.next && Date.parse(s.next) - Date.parse(today) <= 7 * 86_400_000).sort((a, b) => a.next!.localeCompare(b.next!));
  const lines = ["🔁 <b>Pagos fijos</b>", ""];
  if (soon.length) {
    lines.push("<b>Próximos 7 días</b>");
    for (const s of soon) {
      const sign = s.type === "income" ? "+" : "";
      lines.push(`• ${daysUntil(s.next!, today)} · ${esc(s.name)}: ${sign}${formatMoney(s.amount, s.currency)}${s.mode === "remind" ? " (te pregunto)" : ""}`);
    }
  } else {
    lines.push("Nada en los próximos 7 días.");
  }
  lines.push("", `Gastos fijos al mes: <b>${formatMoney(totals.fixedExpenses, currency)}</b>`);
  if (totals.subscriptions) lines.push(`Suscripciones: ${formatMoney(totals.subscriptions, currency)}`);
  if (totals.income) lines.push(`Ingresos fijos: ${formatMoney(totals.income, currency)}`);
  return { text: lines.join("\n"), keyboard };
}
