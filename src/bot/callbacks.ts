/** Botones del chat (callback_data con forma "ámbito:id:acción:arg"). */
import { addDays, relativeDay } from "../domain/dates";
import { isSmallAmount, missingField, moveDraftToBook } from "../domain/drafts";
import { formatMoney } from "../domain/money";
import { esc } from "../domain/text";
import { isSpendable, type Draft, type PersonContext } from "../domain/types";
import { loadContext, rankedCategories } from "../services/context";
import { persistDraft, balanceWarning } from "../services/record";
import type { Keyboard, TgCallbackQuery } from "../infra/telegram";
import { sendPanelLink } from "./actions";
import {
  cardText, categoryButtons, deletedKeyboard, grid, moreKeyboard, savedEditKeyboard, savedKeyboard, type TargetKind,
} from "./cards";
import { debtNote, sendPending } from "./entry";
import { debtsMessage, lastMovements } from "./queries";
import { handleScheduleCallback } from "./schedules";
import { loadTarget, rerender, saveTarget } from "./targets";
import { balancesReport, periodReport, type Period } from "./texts";
import type { BotDeps } from "./deps";

export async function handleCallback(deps: BotDeps, cb: TgCallbackQuery) {
  const { tg } = deps;
  const repos = deps.app.repos;
  const person = await repos.people.byTelegram(cb.from.id);
  const msg = cb.message;
  if (!person || !msg || !cb.data) return void await tg.answer(cb.id);
  const ctx = await loadContext(repos, person);
  const today = deps.app.clock.today();
  const chatId = msg.chat.id;
  const messageId = msg.message_id;
  const parts = cb.data.split(":");
  const edit = async (r: { text: string; keyboard: Keyboard }) => {
    await tg.edit(chatId, messageId, r.text, r.keyboard);
    await tg.answer(cb.id);
  };
  const bookOf = (id: string) => ctx.books.find((b) => b.id === Number(id));

  switch (parts[0]) {
    case "r": {
      const book = bookOf(parts[2]);
      return book ? edit(await periodReport(repos, ctx, book, parts[1] as Period, Number(parts[3]), today)) : tg.answer(cb.id);
    }
    case "s": {
      const book = bookOf(parts[1]);
      return book ? edit(await balancesReport(repos, ctx, book)) : tg.answer(cb.id);
    }
    case "u":
      return edit(await lastMovements(deps, ctx, Number(parts[1])));
    case "L":
      return edit(await debtsMessage(deps, ctx, parts[1] === "loan" ? "loan" : "debt", Number(parts[2])));
    case "R": {
      const book = bookOf(parts[1]);
      await tg.answer(cb.id);
      if (book) await sendPanelLink(deps, chatId, ctx, `/reportes?libro=${book.id}&anio=${Number(parts[2])}`);
      return;
    }
    case "b": {
      const book = bookOf(parts[1]);
      if (book) {
        await repos.people.update(person.id, { default_book_id: book.id });
        await tg.edit(chatId, messageId, `👍 Desde ahora tus gastos se guardan en <b>${esc(book.name)}</b>.\nPara uno distinto escribe /casa o /personal antes del gasto.`);
      }
      return void await tg.answer(cb.id);
    }
    case "p": {
      // Abonar la cuota de una deuda desde /deudas
      const acc = ctx.accounts.find((a) => a.id === Number(parts[1]) && (a.kind === "debt" || a.kind === "credit"));
      if (acc?.installment) {
        const money = ctx.accounts.filter((a) => a.book_id === acc.book_id && isSpendable(a) && a.id !== acc.id);
        await sendPending(deps, chatId, ctx, {
          type: "transfer", amount: acc.installment, currency: acc.currency, description: `Abono ${acc.name}`, bookId: acc.book_id,
          categoryId: null, accountId: money.length === 1 ? money[0].id : null, toAccountId: acc.id, personId: person.id, date: today, source: "command",
        });
      }
      return void await tg.answer(cb.id);
    }
    case "n":
      await tg.edit(chatId, messageId, "🙌 ¡Perfecto! Día sin gastos. Hasta mañana.");
      return void await tg.answer(cb.id, "¡Bien! 💪");
    case "F":
      return handleScheduleCallback(deps, cb, ctx, parts);
    case "P":
      await tg.answer(cb.id);
      if (parts[1] === "fijos") await sendPanelLink(deps, chatId, ctx, "/fijos");
      return;
    case "d":
    case "t":
      return targetAction(deps, cb, ctx, parts[0], parts[1], parts[2], parts[3]);
    default:
      return void await tg.answer(cb.id);
  }
}

/** Acciones sobre un borrador (d) o un movimiento guardado (t). */
async function targetAction(deps: BotDeps, cb: TgCallbackQuery, ctx: PersonContext, kind: TargetKind, id: string, action: string, arg?: string) {
  const { tg } = deps;
  const repos = deps.app.repos;
  const today = deps.app.clock.today();
  const chatId = cb.message!.chat.id;
  const messageId = cb.message!.message_id;
  const target = await loadTarget(deps, kind, id, ctx);
  if (!target) {
    await tg.answer(cb.id, "Este registro ya no está disponible.");
    return void await tg.edit(chatId, messageId, "⌛ Este registro ya no está disponible.");
  }
  const d = target.draft;
  const book = ctx.books.find((b) => b.id === d.bookId);
  const status = kind === "d" ? "pending" : "saved";
  const back = { text: "⬅️ Volver", callback_data: `${kind}:${id}:back` };
  const showPicker = async (title: string, kb: Keyboard) => {
    await tg.edit(chatId, messageId, `${cardText(d, ctx, today, status)}\n\n<b>${title}</b>`, [...kb, [back]]);
    await tg.answer(cb.id);
  };
  /** Cualquier cambio invalida un aviso de saldo anterior (LIB-7), salvo que se pase `keepWarning`. */
  const update = async (next: Draft, note?: string, keepWarning = false) => {
    const n = keepWarning ? next : { ...next, warning: null };
    await saveTarget(deps, kind, id, n);
    await rerender(deps, kind, id, n, chatId, messageId, ctx);
    await tg.answer(cb.id, note);
  };
  const saveNow = async (draft: Draft) => {
    const saved = await persistDraft(repos, ctx, draft);
    await repos.drafts.delete(id);
    await tg.edit(chatId, messageId, cardText(saved.draft, ctx, today, "saved", await debtNote(deps, ctx, saved.draft)), savedKeyboard(saved.id));
    await tg.answer(cb.id, "Guardado ✅");
  };
  /** Guarda, salvo que la cuenta quede en negativo y aún no se haya avisado: entonces avisa (LIB-7). */
  const guardedSave = async (draft: Draft) => {
    if (!draft.warning) {
      const warning = await balanceWarning(repos, ctx, draft);
      if (warning) return update({ ...draft, warning }, "⚠️ Saldo insuficiente", true);
    }
    return saveNow(draft);
  };
  /** Elección de un toque: si ya no falta nada (y el monto no es dudoso), se guarda de una vez. */
  const quickSet = (next: Draft) =>
    kind === "d" && !missingField(next) && !isSmallAmount(next) ? guardedSave({ ...next, warning: null }) : update(next);
  const accountOf = (aid?: string) => ctx.accounts.find((a) => a.id === Number(aid) && a.book_id === d.bookId);
  const allCategories = async (prefix: string) =>
    grid(categoryButtons(prefix, await rankedCategories(deps.app, ctx, d.bookId, d.type === "income" ? "income" : "expense")), 2);

  switch (action) {
    case "save":
      if (kind !== "d") break;
      if (missingField(d)) {
        await rerender(deps, kind, id, d, chatId, messageId, ctx);
        return void await tg.answer(cb.id, "Falta un dato: elígelo con los botones");
      }
      return guardedSave(d); // con el aviso ya mostrado, es "Guardar igual"
    case "qa": {
      const acc = accountOf(arg);
      return acc ? quickSet({ ...d, accountId: acc.id, currency: acc.currency }) : tg.answer(cb.id);
    }
    case "qt": {
      const acc = accountOf(arg);
      return acc && acc.id !== d.accountId ? quickSet({ ...d, toAccountId: acc.id, type: "transfer", categoryId: null }) : tg.answer(cb.id);
    }
    case "qc": {
      const cat = ctx.categories.find((c) => c.id === Number(arg) && c.active);
      return cat ? quickSet({ ...d, categoryId: cat.id }) : tg.answer(cb.id);
    }
    case "allcat":
      return showPicker("Todas las categorías:", await allCategories(`${kind}:${id}:qc`));
    case "more":
      if (kind !== "d") break;
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "pending"), moreKeyboard(id, d, ctx));
      return void await tg.answer(cb.id);
    case "cancel":
      if (kind === "d") await repos.drafts.delete(id);
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "cancelled"));
      return void await tg.answer(cb.id);
    case "del":
      if (kind !== "t") break;
      await repos.tx.softDelete(Number(id));
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "deleted"), deletedKeyboard(Number(id)));
      return void await tg.answer(cb.id, "Borrado");
    case "restore":
      if (kind !== "t") break;
      await repos.tx.restore(Number(id));
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "saved"), savedKeyboard(Number(id)));
      return void await tg.answer(cb.id, "Restaurado");
    case "show":
      if (kind !== "t") break;
      await tg.send(chatId, cardText(d, ctx, today, target.deleted ? "deleted" : "saved"), target.deleted ? deletedKeyboard(Number(id)) : savedKeyboard(Number(id)));
      return void await tg.answer(cb.id);
    case "edit":
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "saved"), savedEditKeyboard(Number(id), d, ctx));
      return void await tg.answer(cb.id);
    case "done":
      await tg.edit(chatId, messageId, cardText(d, ctx, today, "saved"), savedKeyboard(Number(id)));
      return void await tg.answer(cb.id);
    case "back":
      await rerender(deps, kind, id, d, chatId, messageId, ctx);
      return void await tg.answer(cb.id);
    case "cat":
      if (!arg) return showPicker("Elige la categoría:", await allCategories(`${kind}:${id}:cat`));
      return update({ ...d, categoryId: Number(arg) });
    case "acc": {
      if (!arg) return showPicker(d.type === "transfer" ? "¿De qué cuenta sale?" : "¿Con qué cuenta se pagó?", pickAccounts(kind, id, d, ctx, "acc"));
      const acc = accountOf(arg);
      return acc ? update({ ...d, accountId: acc.id, currency: acc.currency }) : tg.answer(cb.id);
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
        return showPicker("¿De quién es este gasto?", grid(members.map((pid) => ({ text: ctx.people.find((p) => p.id === pid)?.name ?? "?", callback_data: `${kind}:${id}:per:${pid}` }))));
      }
      return members.includes(Number(arg)) ? update({ ...d, personId: Number(arg) }) : tg.answer(cb.id);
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
        await repos.drafts.setChatState(ctx.person.id, "edit_date", { kind, id, messageId });
        await tg.send(chatId, "📅 Escribe la fecha, por ejemplo <code>15/12</code>");
        return void await tg.answer(cb.id);
      }
      return /^\d{4}-\d{2}-\d{2}$/.test(arg) && arg <= today ? update({ ...d, date: arg }) : tg.answer(cb.id);
    case "amt":
      await repos.drafts.setChatState(ctx.person.id, "edit_amount", { kind, id, messageId });
      await tg.send(chatId, "💲 Escribe el monto correcto, por ejemplo <code>45000</code>");
      return void await tg.answer(cb.id);
    case "x1000": {
      const next = { ...d, amount: d.amount * 1000 };
      if (kind === "d" && !missingField(next)) return saveNow(next);
      return update(next, `Ahora: ${formatMoney(next.amount)}`);
    }
    case "flip": {
      const next: Draft = { ...d, type: d.type === "income" ? "expense" : "income", categoryId: null, toAccountId: null };
      await saveTarget(deps, kind, id, next);
      const cats = grid(categoryButtons(`${kind}:${id}:cat`, await rankedCategories(deps.app, ctx, d.bookId, next.type === "income" ? "income" : "expense")), 2);
      await tg.edit(chatId, messageId, `${cardText(next, ctx, today, status)}\n\n<b>Elige la categoría:</b>`, [...cats, [back]]);
      return void await tg.answer(cb.id);
    }
    case "xfer":
      return showPicker("¿A qué cuenta va la plata?", pickAccounts(kind, id, d, ctx, "to"));
  }
  await tg.answer(cb.id);
}

function pickAccounts(kind: TargetKind, id: string, d: Draft, ctx: PersonContext, field: "acc" | "to"): Keyboard {
  // Gastos e ingresos: solo cuentas con plata. Movimientos: también deudas y préstamos (abonos, préstamos).
  const accs = ctx.accounts.filter(
    (a) => a.book_id === d.bookId && (d.type === "transfer" || isSpendable(a)) && (field === "acc" || a.id !== d.accountId),
  );
  return grid(accs.map((a) => ({ text: a.name, callback_data: `${kind}:${id}:${field}:${a.id}` })), 3);
}
