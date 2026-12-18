import type { Env, Person } from "./types";
import { countCreatedOn, loadContext, markReminder } from "./db";
import { Telegram } from "./telegram";
import { periodReport } from "./bot/reportText";
import { formatMoney } from "./util/money";
import { isoDate, localNow } from "./util/dates";
import { esc } from "./util/text";

/**
 * Se ejecuta cada hora (cron). A cada persona le llega:
 *  - Diario, a su hora: recordatorio para registrar gastos (con lo que lleva hoy).
 *  - Domingo, a su hora: resumen de la semana.
 *  - Día 1 del mes, a su hora: resumen del mes anterior.
 */
export async function runReminders(env: Env, now = new Date()): Promise<{ sent: number }> {
  const db = env.DB;
  const tg = new Telegram(env);
  const local = localNow(Number(env.TIMEZONE_OFFSET_HOURS ?? "-5"), now);
  const hour = local.getUTCHours();
  const today = isoDate(local);
  const isSunday = local.getUTCDay() === 0;
  const isFirstOfMonth = local.getUTCDate() === 1;

  const r = await db
    .prepare(
      `SELECT * FROM people WHERE active = 1 AND telegram_chat_id IS NOT NULL AND reminder_enabled = 1 AND reminder_hour = ?`,
    )
    .bind(hour)
    .all<Person>();
  let sent = 0;

  for (const person of r.results ?? []) {
    const chatId = person.telegram_chat_id!;
    try {
      if (await markReminder(db, person.id, today, "daily")) {
        const { n, total } = await countCreatedOn(db, person.id, today);
        if (n === 0) {
          await tg.send(
            chatId,
            `🌙 Hola ${esc(person.name)}, ¿tuviste gastos hoy?\nEscríbelos aquí, por ejemplo: <code>20000 almuerzo</code>\nO manda la foto del recibo 📸`,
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
        const ctx = await loadContext(db, person);
        if (isSunday && (await markReminder(db, person.id, today, "weekly"))) {
          for (const book of ctx.books) {
            const rep = await periodReport(db, ctx, book, "w", 0, today);
            await tg.send(chatId, `🗓️ <b>Resumen de la semana</b>\n\n${rep.text}`, rep.keyboard);
            sent++;
          }
        }
        if (isFirstOfMonth && (await markReminder(db, person.id, today, "monthly"))) {
          for (const book of ctx.books) {
            const rep = await periodReport(db, ctx, book, "m", -1, today);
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
