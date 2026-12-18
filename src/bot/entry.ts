/** Registro desde el chat: texto libre, fotos/PDF y respuestas a "escribe el monto / la fecha". */
import { Buffer } from "node:buffer";
import type { EntryOpts } from "../domain/drafts";
import { parseAmountToken } from "../domain/money";
import { parseDateWords } from "../domain/dates";
import { esc, norm } from "../domain/text";
import type { Draft, PersonContext } from "../domain/types";
import type { AiInput } from "../domain/parsing/ai-schema";
import { balanceWarning, interpret, interpretWithAi, persistDraft } from "../services/record";
import { debtStatus } from "../services/debts";
import type { TgMessage } from "../infra/telegram";
import { cardText, pendingKeyboard, savedKeyboard, type TargetKind } from "./cards";
import { categoriesFor, loadTarget, rerender, saveTarget } from "./targets";
import { debtNoteText } from "./texts";
import type { BotDeps } from "./deps";

/** Muestra un borrador con los botones de lo que falta. */
export async function sendPending(deps: BotDeps, chatId: number, ctx: PersonContext, draft: Draft) {
  const id = await deps.app.repos.drafts.save(ctx.person.id, chatId, draft);
  const today = deps.app.clock.today();
  await deps.tg.send(chatId, cardText(draft, ctx, today, "pending"), pendingKeyboard(id, draft, ctx, await categoriesFor(deps, ctx, draft)));
}

/** Después de un abono o préstamo: "Te falta $X". */
export async function debtNote(deps: BotDeps, ctx: PersonContext, d: Draft): Promise<string | undefined> {
  if (d.type !== "transfer") return undefined;
  const ids = [d.accountId, d.toAccountId].filter(Boolean) as number[];
  const related = ctx.accounts.find((a) => ids.includes(a.id) && (a.kind === "debt" || a.kind === "credit" || a.kind === "receivable"));
  if (!related) return undefined;
  const row = await debtStatus(deps.app.repos, related);
  return row ? debtNoteText(row) : undefined;
}

/** Guarda y muestra la tarjeta "Guardado" con Deshacer/Corregir. */
export async function saveAndShow(deps: BotDeps, chatId: number, ctx: PersonContext, draft: Draft) {
  const saved = await persistDraft(deps.app.repos, ctx, draft);
  const today = deps.app.clock.today();
  await deps.tg.send(chatId, cardText(saved.draft, ctx, today, "saved", await debtNote(deps, ctx, saved.draft)), savedKeyboard(saved.id));
}

/** Devuelve true si la IA respondió algo (borradores o una pregunta). */
async function runAi(deps: BotDeps, chatId: number, ctx: PersonContext, input: AiInput, opts: EntryOpts): Promise<boolean> {
  await deps.tg.typing(chatId);
  try {
    const r = await interpretWithAi(deps.app, ctx, input, opts);
    if (!r) return false;
    if (r.drafts.length) {
      if (r.drafts.length > 1) await deps.tg.send(chatId, `🧩 Encontré ${r.drafts.length} registros. Revisa cada uno:`);
      for (const d of r.drafts.slice(0, 8)) await sendPending(deps, chatId, ctx, d);
      return true;
    }
    if (r.question) {
      await deps.tg.send(chatId, `🤔 ${esc(r.question)}`);
      return true;
    }
    return false;
  } catch (err) {
    console.error("IA falló:", err);
    return false;
  }
}

export async function handleEntry(deps: BotDeps, chatId: number, ctx: PersonContext, text: string, opts: EntryOpts) {
  if (!ctx.books.length) return void await deps.tg.send(chatId, "Todavía no tienes dónde guardar gastos. Habla con el administrador.");
  const r = interpret(ctx, text, deps.app.clock.today(), opts);

  if (r.kind === "error") return void await deps.tg.send(chatId, `🤔 ${r.message}`);
  if (r.kind === "save") {
    // Saldo insuficiente (LIB-7): no se guarda solo, se pide confirmar
    const warning = await balanceWarning(deps.app.repos, ctx, r.draft);
    return warning ? sendPending(deps, chatId, ctx, { ...r.draft, warning }) : saveAndShow(deps, chatId, ctx, r.draft);
  }
  if (r.aiCouldHelp && deps.app.ai.provider && (await runAi(deps, chatId, ctx, { text }, opts))) return;
  if (r.kind === "confirm") return sendPending(deps, chatId, ctx, r.draft);

  await deps.tg.send(
    chatId,
    "🤔 No encontré el monto.\nEscribe por ejemplo: <code>45000 mercado efectivo</code> o <code>12mil almuerzo nequi</code>\n/ayuda para ver más ejemplos.",
  );
}

export async function handleMedia(deps: BotDeps, msg: TgMessage, ctx: PersonContext) {
  const { tg } = deps;
  const chatId = msg.chat.id;
  if (!deps.app.ai.provider) {
    return void await tg.send(chatId, "📸 Para leer fotos necesito la IA activada. Por ahora escribe el gasto, por ejemplo: <code>45000 mercado efectivo</code>");
  }
  let fileId: string | undefined;
  let isPdf = false;
  if (msg.photo?.length) {
    const sizes = [...msg.photo].sort((a, b) => a.width - b.width);
    fileId = (sizes.filter((s) => s.width <= 1600).pop() ?? sizes[sizes.length - 1]).file_id;
  } else if (msg.document) {
    const mime = msg.document.mime_type ?? "";
    if (mime === "application/pdf") isPdf = true;
    else if (!mime.startsWith("image/")) return void await tg.send(chatId, "Solo puedo leer fotos o PDF de recibos.");
    if ((msg.document.file_size ?? 0) > 4_500_000) return void await tg.send(chatId, "El archivo es muy pesado. Manda una foto más liviana.");
    fileId = msg.document.file_id;
  }
  if (!fileId) return;

  await tg.send(chatId, "📸 Leyendo el recibo…");
  const file = await tg.download(fileId);
  if (!file) return void await tg.send(chatId, "No pude descargar la imagen. Intenta otra vez.");
  const base64 = Buffer.from(file.bytes).toString("base64");
  const ext = file.path.split(".").pop()?.toLowerCase();
  const mediaType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";

  const caption = (msg.caption ?? "").trim();
  const first = norm(caption.split(/\s+/)[0] ?? "").replace(/^\//, "");
  const opts: EntryOpts = {};
  if (first === "casa") opts.forcedBookId = ctx.books.find((b) => b.kind === "household")?.id;
  if (first === "personal") opts.forcedBookId = ctx.books.find((b) => b.kind === "personal" && b.owner_person_id === ctx.person.id)?.id;

  const input: AiInput = isPdf ? { pdfBase64: base64, text: caption } : { image: { base64, mediaType }, text: caption };
  if (!(await runAi(deps, chatId, ctx, input, opts))) {
    await tg.send(chatId, "😕 No logré leer el recibo. Escribe el gasto a mano, por ejemplo: <code>45000 mercado efectivo</code>");
  }
}

/** Respuesta a "escribe el monto" / "escribe la fecha". Devuelve true si la consumió. */
export async function handleState(
  deps: BotDeps,
  state: { state: string; data: Record<string, unknown> },
  text: string,
  chatId: number,
  ctx: PersonContext,
): Promise<boolean> {
  const repos = deps.app.repos;
  const today = deps.app.clock.today();
  const { kind, id, messageId } = state.data as { kind: TargetKind; id: string; messageId: number };
  const target = await loadTarget(deps, kind, id, ctx);
  if (!target) {
    await repos.drafts.clearChatState(ctx.person.id);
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
    await repos.drafts.clearChatState(ctx.person.id);
    return false;
  }
  await saveTarget(deps, kind, id, target.draft);
  await repos.drafts.clearChatState(ctx.person.id);
  await rerender(deps, kind, id, target.draft, chatId, messageId, ctx);
  await deps.tg.send(chatId, "✅ Corregido (arriba está actualizado).");
  return true;
}
