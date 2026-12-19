/** Despacha los comandos del chat ("/mes", "/deudas"…) a su manejador. */
import { esc, findByName, norm } from "../domain/text";
import type { PersonContext } from "../domain/types";
import { defaultBook } from "../services/context";
import { bookFromWord, createDebtCommand, inviteCommand, reconcile, reminderCommand, sendPanelLink } from "./actions";
import { handleEntry } from "./entry";
import { debtsMessage, lastMovements, yearMessage } from "./queries";
import { fixedMessage } from "./schedules";
import { balancesReport, HELP_TEXT, periodReport, type Period } from "./texts";
import type { BotDeps } from "./deps";

export async function handleCommand(deps: BotDeps, chatId: number, ctx: PersonContext, text: string) {
  const { tg } = deps;
  const repos = deps.app.repos;
  const today = deps.app.clock.today();
  const [rawCmd, ...args] = text.split(/\s+/);
  const cmd = norm(rawCmd.split("@")[0].slice(1));
  const rest = args.join(" ").trim();
  const send = (r: { text: string; keyboard: Parameters<typeof tg.send>[2] }) => tg.send(chatId, r.text, r.keyboard);

  switch (cmd) {
    case "ayuda":
    case "help":
      return void await tg.send(chatId, HELP_TEXT);

    case "hoy":
    case "semana":
    case "mes": {
      const book = bookFromWord(ctx, args[0]) ?? defaultBook(ctx);
      if (!book) return void await tg.send(chatId, "No tienes libros todavía. Habla con el administrador.");
      const period: Period = cmd === "hoy" ? "d" : cmd === "semana" ? "w" : "m";
      return void send(await periodReport(repos, ctx, book, period, 0, today));
    }

    case "anio":
    case "ano":
    case "año": {
      const book = bookFromWord(ctx, args[0]) ?? defaultBook(ctx);
      if (!book) return;
      return void send(await yearMessage(deps, ctx, book));
    }

    case "saldos": {
      const book = bookFromWord(ctx, args[0]) ?? defaultBook(ctx);
      if (!book) return;
      return void send(await balancesReport(repos, ctx, book));
    }

    case "ultimos":
      return void send(await lastMovements(deps, ctx));

    case "deudas":
    case "debo":
      return void send(await debtsMessage(deps, ctx, "debt"));

    case "fijos":
    case "programados":
      return void send(await fixedMessage(deps, ctx));

    case "prestamos":
    case "medeben":
      return void send(await debtsMessage(deps, ctx, "loan"));

    case "por": {
      const [who, ...more] = args;
      const target = findByName(ctx.people, who);
      if (!target || !more.length) {
        const names = ctx.people.filter((p) => p.id !== ctx.person.id).map((p) => p.name).join(", ");
        return void await tg.send(chatId, `Escribe así: <code>/por mamá 20000 droguería</code>\nPersonas de tu hogar: ${esc(names || "ninguna")}`);
      }
      return handleEntry(deps, chatId, ctx, more.join(" "), { forcedPersonId: target.id });
    }

    case "casa":
    case "personal": {
      const book = bookFromWord(ctx, cmd);
      if (!book) return void await tg.send(chatId, cmd === "casa" ? "No perteneces a ningún hogar todavía." : "No tienes libro personal.");
      if (!rest) return void send(await periodReport(repos, ctx, book, "m", 0, today));
      return handleEntry(deps, chatId, ctx, rest, { forcedBookId: book.id });
    }

    case "libro": {
      if (ctx.books.length < 2) return void await tg.send(chatId, `Tus registros se guardan en <b>${esc(ctx.books[0]?.name ?? "-")}</b>.`);
      return void await tg.send(
        chatId,
        `Ahora tus gastos se guardan por defecto en <b>${esc(defaultBook(ctx)?.name ?? "-")}</b>.\n¿Dónde quieres guardarlos?`,
        [ctx.books.map((b) => ({ text: `${b.kind === "household" ? "🏠" : "👤"} ${b.name}`, callback_data: `b:${b.id}` }))],
      );
    }

    case "saldo":
      return reconcile(deps, chatId, ctx, args);

    case "deuda":
      return createDebtCommand(deps, chatId, ctx, args);

    case "recordatorio":
    case "recordatorios":
      return reminderCommand(deps, chatId, ctx, args[0]);

    case "panel":
    case "admin":
      return sendPanelLink(deps, chatId, ctx);

    case "invitar":
      return inviteCommand(deps, chatId, ctx, args);

    case "cancelar":
      return void await tg.send(chatId, "Listo, cancelado.");

    default:
      return void await tg.send(chatId, `No conozco ese comando.\n\n${HELP_TEXT}`);
  }
}
