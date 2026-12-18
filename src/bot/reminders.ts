/**
 * Se ejecuta cada hora (cron). A cada persona le llega, a su hora:
 *  - diario: recordatorio para registrar (con lo que lleva hoy) — CHAT-8: no se repite el mismo día;
 *  - domingo: resumen de la semana;
 *  - día 1: resumen del mes anterior.
 */
import { formatMoney } from "../domain/money";
import { isoDate, localNow } from "../domain/dates";
import { esc } from "../domain/text";
import { loadContext } from "../services/context";
import { periodReport } from "./texts";
import type { BotDeps } from "./deps";

export async function runReminders(deps: BotDeps, offsetHours: number, now: Date): Promise<{ sent: number }> {
  const { tg } = deps;
  const repos = deps.app.repos;
  const local = localNow(offsetHours, now);
  const hour = local.getUTCHours();
  const today = isoDate(local);
  const isSunday = local.getUTCDay() === 0;
  const isFirstOfMonth = local.getUTCDate() === 1;
  let sent = 0;

  for (const person of await repos.people.dueForReminder(hour)) {
    const chatId = person.telegram_chat_id!;
    try {
      if (await repos.activity.markReminder(person.id, today, "daily")) {
        const { n, total } = await repos.tx.createdOn(person.id, today);
        if (n === 0) {
          await tg.send(
            chatId,
            `🌙 Hola ${esc(person.name)}, ¿tuviste gastos hoy?\nEscríbelos aquí, por ejemplo: <code>20000 almuerzo efectivo</code>\nO manda la foto del recibo 📸`,
            [[{ text: "✅ Hoy no gasté nada", callback_data: "n:ok" }]],
          );
        } else {
          await tg.send(
            chatId,
            `🌙 ${esc(person.name)}, hoy llevas <b>${n}</b> registro${n === 1 ? "" : "s"} (${formatMoney(total)} en gastos).\n¿Te falta alguno?`,
            person.default_book_id ? [[{ text: "📊 Ver lo de hoy", callback_data: `r:d:${person.default_book_id}:0` }]] : undefined,
          );
        }
        sent++;
      }
      if ((isSunday || isFirstOfMonth) && person.weekly_summary) {
        const ctx = await loadContext(repos, person);
        if (isSunday && (await repos.activity.markReminder(person.id, today, "weekly"))) {
          for (const book of ctx.books) {
            const rep = await periodReport(repos, ctx, book, "w", 0, today);
            await tg.send(chatId, `🗓️ <b>Resumen de la semana</b>\n\n${rep.text}`, rep.keyboard);
            sent++;
          }
        }
        if (isFirstOfMonth && (await repos.activity.markReminder(person.id, today, "monthly"))) {
          for (const book of ctx.books) {
            const rep = await periodReport(repos, ctx, book, "m", -1, today);
            await tg.send(chatId, `📅 <b>Así les fue el mes pasado</b>\n\n${rep.text}`, rep.keyboard);
            sent++;
          }
        }
      }
    } catch (err) {
      console.error(`Recordatorio para ${person.id} falló:`, err);
    }
  }
  return { sent };
}
