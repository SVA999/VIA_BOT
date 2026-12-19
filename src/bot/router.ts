/** Entrada del bot: decide qué hacer con cada actualización de Telegram. */
import { esc } from "../domain/text";
import { loadContext } from "../services/context";
import { startChat } from "../services/people";
import type { TgMessage, TgUpdate } from "../infra/telegram";
import { handleCallback } from "./callbacks";
import { handleCommand } from "./commands";
import { handleEntry, handleMedia, handleState } from "./entry";
import { handleScheduleAmount } from "./schedules";
import { HELP_TEXT, NOT_REGISTERED } from "./texts";
import type { BotDeps } from "./deps";

export async function handleUpdate(deps: BotDeps, update: TgUpdate): Promise<void> {
  if (update.callback_query) {
    await handleCallback(deps, update.callback_query);
    return;
  }
  const msg = update.message;
  if (!msg?.from || msg.chat.type !== "private") return; // solo chats privados

  const repos = deps.app.repos;
  if (msg.text?.startsWith("/start")) return handleStart(deps, msg, msg.text.split(/\s+/)[1] ?? "");

  const person = await repos.people.byTelegram(msg.from.id);
  if (!person) return void await deps.tg.send(msg.chat.id, NOT_REGISTERED);
  if (person.telegram_chat_id !== msg.chat.id) await repos.people.update(person.id, { telegram_chat_id: msg.chat.id });

  const ctx = await loadContext(repos, person);
  if (msg.photo?.length || msg.document) return handleMedia(deps, msg, ctx);

  const text = (msg.text ?? "").trim();
  if (!text) return;
  if (text.startsWith("/")) {
    await repos.drafts.clearChatState(person.id);
    return handleCommand(deps, msg.chat.id, ctx, text);
  }
  const state = await repos.drafts.getChatState(person.id);
  if (state?.state === "sched_amount" && (await handleScheduleAmount(deps, state.data, text, msg.chat.id, ctx))) return;
  if (state && state.state !== "sched_amount" && (await handleState(deps, state, text, msg.chat.id, ctx))) return;
  return handleEntry(deps, msg.chat.id, ctx, text, {});
}

async function handleStart(deps: BotDeps, msg: TgMessage, code: string) {
  const chatId = msg.chat.id;
  const r = await startChat(deps.app.repos, { telegramId: msg.from!.id, chatId, firstName: msg.from!.first_name }, code, deps.setupCode);
  switch (r.kind) {
    case "existing":
      return void await deps.tg.send(chatId, `¡Hola, ${esc(r.person.name)}! 👋\n\n${HELP_TEXT}`);
    case "admin-created":
      return void await deps.tg.send(
        chatId,
        `🎉 Listo, <b>${esc(r.person.name)}</b>: eres el administrador de VIA.\n\n` +
          "Siguiente paso: abre /panel para crear el hogar, agregar a las personas y sus cuentas.\n" +
          "O invita desde aquí: <code>/invitar Mamá casa</code>",
      );
    case "admin-exists":
      return void await deps.tg.send(chatId, "Ya hay un administrador. Pídele una invitación.");
    case "joined":
      return void await deps.tg.send(
        chatId,
        `🎉 ¡Bienvenido(a) a VIA, <b>${esc(r.person.name)}</b>!\n` +
          `Todos los días a las ${r.person.reminder_hour}:00 te recordaré registrar tus gastos.\n\n${HELP_TEXT}`,
      );
    case "invalid-invite":
      return void await deps.tg.send(chatId, "Ese enlace ya se usó o venció. Pide uno nuevo al administrador.");
    default:
      return void await deps.tg.send(chatId, NOT_REGISTERED);
  }
}
