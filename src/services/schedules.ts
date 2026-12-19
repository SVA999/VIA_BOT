/** Movimientos programados (spec 012): ejecutar, recordar, resolver y listar. */
import { addDays } from "../domain/dates";
import { formatMoney } from "../domain/money";
import {
  capToDebt, dueOccurrences, monthlyTotals, nextOccurrence, scheduleDraft, scheduleGroup, type Schedule, type ScheduleGroup,
} from "../domain/schedules";
import { CASH_KINDS, isLiability, isSpendable, type Person, type PersonContext } from "../domain/types";
import { debtStatus } from "./debts";
import type { NewSchedule, Repos } from "./ports";

export type ScheduleEvent =
  | { kind: "auto"; schedule: Schedule; dueOn: string; txId: number; amount: number; negative: string | null; finished: boolean }
  | { kind: "remind"; schedule: Schedule; dueOn: string; suggested: number };

/** Solo quien ve el libro de la cuenta puede usar el programado (PROG-7). */
export function canUseSchedule(ctx: PersonContext, s: Schedule | null | undefined): Schedule | undefined {
  return s && s.active && ctx.books.some((b) => b.id === s.book_id) ? s : undefined;
}

/** Lo que falta por pagar si el programado va hacia una deuda o tarjeta; null si no aplica. */
async function debtRemaining(repos: Repos, s: Schedule): Promise<number | null> {
  if (s.type !== "transfer" || !s.to_account_id) return null;
  const acc = await repos.accounts.get(s.to_account_id);
  if (!acc || !isLiability(acc)) return null;
  return (await debtStatus(repos, acc))?.progress.remaining ?? 0;
}

/** "Nequi quedó en −$X" si una cuenta de plata quedó en negativo (PROG-9). */
async function negativeNote(repos: Repos, s: Schedule): Promise<string | null> {
  if (s.type === "income") return null;
  const row = (await repos.accounts.balances(s.book_id)).find((b) => b.account.id === s.account_id);
  if (!row || !CASH_KINDS.includes(row.account.kind) || row.balance >= 0) return null;
  return `${row.account.name} quedó en ${formatMoney(row.balance, row.account.currency)}`;
}

/** Registra una ocurrencia. Un pago a deuda no deja la deuda bajo 0 y, si la termina, cierra el programado (PROG-5). */
async function registerOccurrence(repos: Repos, s: Schedule, dueOn: string, amount: number, by: number | null) {
  let value = amount;
  let finished = false;
  const remaining = await debtRemaining(repos, s);
  if (remaining !== null) ({ amount: value, finished } = capToDebt(amount, remaining));
  let txId: number | null = null;
  if (value > 0) {
    txId = await repos.tx.insert(scheduleDraft(s, dueOn, value), by ?? s.created_by ?? s.person_id ?? 0);
    await repos.schedules.setRunTransaction(s.id, dueOn, txId);
  }
  if (finished) await repos.schedules.update(s.id, { active: 0 });
  return { txId, amount: value, finished };
}

/**
 * Revisa todos los programados (lo llama el cron). Cada ocurrencia vencida se reserva una sola vez (PROG-1, PROG-2):
 * los automáticos se registran y los de recordar quedan pendientes. También devuelve los recordatorios aplazados que tocan hoy.
 */
export async function runDueSchedules(repos: Repos, today: string): Promise<ScheduleEvent[]> {
  const events: ScheduleEvent[] = [];
  for (const s of await repos.schedules.runnable()) {
    for (const dueOn of dueOccurrences(s, today)) {
      const auto = s.mode === "auto";
      if (!(await repos.schedules.claimRun(s.id, dueOn, auto ? "done" : "pending", auto ? null : today))) continue;
      if (!auto) continue; // el recordatorio sale abajo, con los aplazados
      const r = await registerOccurrence(repos, s, dueOn, s.amount, null);
      if (r.txId === null) {
        await repos.schedules.resolveRun(s.id, dueOn, "skipped", null);
        continue;
      }
      events.push({ kind: "auto", schedule: s, dueOn, txId: r.txId, amount: r.amount, negative: await negativeNote(repos, s), finished: r.finished });
      if (r.finished) break;
    }
  }
  for (const run of await repos.schedules.remindersDue(today)) {
    const s = await repos.schedules.get(run.schedule_id);
    if (!s) continue;
    const remaining = await debtRemaining(repos, s);
    events.push({ kind: "remind", schedule: s, dueOn: run.due_on, suggested: remaining === null ? s.amount : capToDebt(s.amount, remaining).amount });
  }
  return events;
}

export type ReminderAction = "paid" | "skip" | "tomorrow";
export type ResolveResult =
  | { kind: "done"; txId: number | null; amount: number; finished: boolean }
  | { kind: "skipped" }
  | { kind: "postponed"; to: string }
  | { kind: "already"; by: Person | null; status: string }
  | { kind: "not-found" };

/**
 * Respuesta a un recordatorio (PROG-4). La primera respuesta vale para todo el hogar; las demás ven quién lo resolvió.
 * `amount` = "Otro monto"; sin él se usa el sugerido.
 */
export async function resolveReminder(
  repos: Repos, ctx: PersonContext, scheduleId: number, dueOn: string, action: ReminderAction, today: string, amount?: number,
): Promise<ResolveResult> {
  const s = canUseSchedule(ctx, await repos.schedules.get(scheduleId));
  const run = s ? await repos.schedules.getRun(scheduleId, dueOn) : null;
  if (!s || !run) return { kind: "not-found" };
  if (run.status !== "pending") {
    const by = run.resolved_by ? await repos.people.get(run.resolved_by) : null;
    return { kind: "already", by, status: run.status };
  }
  if (action === "tomorrow") {
    const to = addDays(today, 1);
    await repos.schedules.setReminder(scheduleId, dueOn, to);
    return { kind: "postponed", to };
  }
  if (!(await repos.schedules.resolveRun(scheduleId, dueOn, action === "skip" ? "skipped" : "done", ctx.person.id))) {
    const again = await repos.schedules.getRun(scheduleId, dueOn);
    const by = again?.resolved_by ? await repos.people.get(again.resolved_by) : null;
    return { kind: "already", by, status: again?.status ?? "done" };
  }
  if (action === "skip") return { kind: "skipped" };
  const r = await registerOccurrence(repos, s, dueOn, amount ?? s.amount, ctx.person.id);
  return { kind: "done", ...r };
}

/** Personas que reciben los avisos: todas las del libro (decisión 2026-12-18), con Telegram conectado. */
export async function scheduleRecipients(repos: Repos, s: Schedule): Promise<Person[]> {
  const book = await repos.books.get(s.book_id);
  if (!book) return [];
  let ids: number[] = [];
  if (book.kind === "personal" && book.owner_person_id) ids = [book.owner_person_id];
  else if (book.household_id) ids = (await repos.households.members([book.household_id])).map((m) => m.person_id);
  return (await repos.people.byIds(ids)).filter((p) => p.active && p.telegram_chat_id);
}

/* ───────────── Crear, editar y listar ───────────── */

export interface ScheduleInput {
  name: string;
  type: Schedule["type"];
  amount: number;
  accountId: number;
  toAccountId: number | null;
  categoryId: number | null;
  personId: number | null;
  frequency: Schedule["frequency"];
  day: number;
  month: number | null;
  mode: Schedule["mode"];
  startsOn: string;
  endsOn: string | null;
}

/** Valida contra lo que la persona puede usar (PROG-7). Devuelve el programado listo o los errores. */
export function buildSchedule(ctx: PersonContext, i: ScheduleInput): { schedule: NewSchedule } | { errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  // Gastos e ingresos: cualquier cuenta de plata (también tarjeta, p. ej. Netflix). Pagos a deuda: sale de una cuenta de plata.
  const acc = ctx.accounts.find((a) => a.id === i.accountId && a.active && isSpendable(a) && (i.type !== "transfer" || a.kind !== "credit"));
  if (!acc) errors.account = "Elige la cuenta";
  let to = null;
  if (i.type === "transfer") {
    to = ctx.accounts.find((a) => a.id === i.toAccountId && a.active && isLiability(a));
    if (!to) errors.to = "Elige la deuda o tarjeta que se paga";
    else if (acc && to.book_id !== acc.book_id) errors.to = "La deuda debe ser del mismo libro que la cuenta";
  } else {
    const cat = ctx.categories.find((c) => c.id === i.categoryId && c.active && c.kind === (i.type === "income" ? "income" : "expense"));
    if (!cat) errors.category = "Elige una categoría";
  }
  if (!i.name.trim()) errors.name = "Ponle un nombre, por ejemplo Netflix";
  if (!(i.day >= 0 && i.day <= 28)) errors.day = "Elige un día del 1 al 28 o «último día»";
  if (i.frequency === "yearly" && !(i.month && i.month >= 1 && i.month <= 12)) errors.month = "Elige el mes";
  if (i.endsOn && i.endsOn < i.startsOn) errors.endsOn = "La fecha final debe ser después del inicio";
  if (Object.keys(errors).length || !acc) return { errors };
  const book = ctx.books.find((b) => b.id === acc.book_id)!;
  const members = ctx.householdMembers[book.id] ?? [];
  const personId = book.kind === "household" && i.personId && members.includes(i.personId) ? i.personId : ctx.person.id;
  return {
    schedule: {
      book_id: acc.book_id, type: i.type, name: i.name.trim(), amount: i.amount, currency: acc.currency, account_id: acc.id,
      to_account_id: to?.id ?? null, category_id: i.type === "transfer" ? null : i.categoryId, person_id: personId, created_by: ctx.person.id,
      frequency: i.frequency, day: i.day, month: i.frequency === "yearly" ? i.month : null, mode: i.mode, starts_on: i.startsOn, ends_on: i.endsOn,
    },
  };
}

/**
 * Al crear uno cuyo día de este mes ya pasó: sin "registrar también el de este mes", esas ocurrencias se marcan omitidas
 * para que el cron no las registre de golpe.
 */
export async function createSchedule(repos: Repos, s: NewSchedule, today: string, includePast: boolean): Promise<Schedule> {
  const created = await repos.schedules.insert(s);
  for (const dueOn of dueOccurrences(created, today)) {
    if (dueOn === today) continue; // el de hoy lo hace el cron a su hora
    if (includePast) {
      if (await repos.schedules.claimRun(created.id, dueOn, "done", null)) await registerOccurrence(repos, created, dueOn, created.amount, s.created_by);
    } else {
      await repos.schedules.claimRun(created.id, dueOn, "skipped", null);
    }
  }
  return created;
}

/** ¿El día de este mes (o el último) ya pasó? Para preguntar "¿También registrar el de este mes?". */
export function hasPastOccurrence(s: Schedule, today: string): boolean {
  return dueOccurrences(s, today).some((d) => d < today);
}

export interface ScheduleView extends Schedule {
  group: ScheduleGroup;
  next: string | null;
}

/** Programados de la persona agrupados, con totales mensuales por moneda del libro (PROG-8). */
export async function listSchedules(repos: Repos, ctx: PersonContext, today: string, bookId?: number) {
  const books = bookId ? ctx.books.filter((b) => b.id === bookId) : ctx.books;
  const subs = ctx.categories.find((c) => c.name === "Suscripciones")?.id ?? null;
  const list = await repos.schedules.listByBooks(books.map((b) => b.id));
  const views: ScheduleView[] = list.map((s) => ({ ...s, group: scheduleGroup(s, subs), next: s.paused ? null : nextOccurrence(s, today) }));
  const currency = books[0]?.currency ?? "COP";
  return { items: views, totals: monthlyTotals(list, subs, currency), currency };
}
