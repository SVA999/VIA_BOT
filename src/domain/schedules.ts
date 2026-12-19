/**
 * Movimientos programados (spec 012): reglas puras de fechas, montos y grupos.
 * Un programado es un molde: cada ocurrencia (día que toca) se registra o se recuerda una sola vez.
 */
import { addDays } from "./dates";
import type { Draft } from "./types";

export type ScheduleFrequency = "monthly" | "yearly";
export type ScheduleMode = "auto" | "remind";

export interface Schedule {
  id: number;
  book_id: number;
  type: "expense" | "income" | "transfer";
  name: string;
  amount: number;
  currency: string;
  account_id: number;
  to_account_id: number | null;
  category_id: number | null;
  person_id: number | null;
  created_by: number | null;
  frequency: ScheduleFrequency;
  /** 1-28, o 0 = último día del mes */
  day: number;
  /** 1-12, solo anuales */
  month: number | null;
  mode: ScheduleMode;
  starts_on: string;
  ends_on: string | null;
  paused: number;
  active: number;
}

export type ScheduleGroup = "income" | "subscription" | "payment";

/** Días que se miran hacia atrás si el cron no corrió (PROG-2). */
export const CATCH_UP_DAYS = 31;

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Fecha en que cae el programado en ese mes (PROG-3), o null si ese mes no le toca (anual). */
export function occurrenceIn(s: Pick<Schedule, "frequency" | "day" | "month">, year: number, month: number): string | null {
  if (s.frequency === "yearly" && s.month !== month) return null;
  const day = s.day === 0 ? lastDayOfMonth(year, month) : Math.min(s.day, lastDayOfMonth(year, month));
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Ocurrencias entre `from` y `to` (inclusive), respetando desde/hasta (PROG-6). */
export function occurrencesBetween(s: Pick<Schedule, "frequency" | "day" | "month" | "starts_on" | "ends_on">, from: string, to: string): string[] {
  const start = from > s.starts_on ? from : s.starts_on;
  const end = s.ends_on && s.ends_on < to ? s.ends_on : to;
  if (start > end) return [];
  const out: string[] = [];
  let [y, m] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    const d = occurrenceIn(s, y, m);
    if (d && d >= start && d <= end) out.push(d);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** Ocurrencias que ya vencieron y aún pueden registrarse (máximo los últimos 31 días, PROG-2). */
export function dueOccurrences(s: Schedule, today: string): string[] {
  if (!s.active || s.paused) return [];
  return occurrencesBetween(s, addDays(today, -(CATCH_UP_DAYS - 1)), today);
}

/** Próxima fecha (hoy incluido), o null si ya terminó. */
export function nextOccurrence(s: Pick<Schedule, "frequency" | "day" | "month" | "starts_on" | "ends_on">, today: string): string | null {
  return occurrencesBetween(s, today, addDays(today, 400))[0] ?? null;
}

/** Monto mensual equivalente: los anuales se prorratean entre 12 (PROG-8). */
export function monthlyAmount(s: Pick<Schedule, "amount" | "frequency">): number {
  return s.frequency === "yearly" ? Math.round(s.amount / 12) : s.amount;
}

/** Grupo de la página Pagos fijos. */
export function scheduleGroup(s: Pick<Schedule, "type" | "category_id">, subscriptionsCategoryId: number | null): ScheduleGroup {
  if (s.type === "income") return "income";
  if (s.type === "expense" && subscriptionsCategoryId !== null && s.category_id === subscriptionsCategoryId) return "subscription";
  return "payment";
}

export interface MonthlyTotals {
  fixedExpenses: number;
  subscriptions: number;
  income: number;
}

/** Totales al mes de los programados activos y sin pausa de una moneda. */
export function monthlyTotals(list: Schedule[], subscriptionsCategoryId: number | null, currency: string): MonthlyTotals {
  const t: MonthlyTotals = { fixedExpenses: 0, subscriptions: 0, income: 0 };
  for (const s of list) {
    if (!s.active || s.paused || s.currency !== currency) continue;
    const amount = monthlyAmount(s);
    const group = scheduleGroup(s, subscriptionsCategoryId);
    if (group === "income") t.income += amount;
    else {
      t.fixedExpenses += amount;
      if (group === "subscription") t.subscriptions += amount;
    }
  }
  return t;
}

/**
 * Pago hacia una deuda: nunca por más de lo que falta (PROG-5).
 * `remaining` es lo que se debe (positivo). Devuelve el monto a pagar y si con él se termina.
 */
export function capToDebt(amount: number, remaining: number): { amount: number; finished: boolean } {
  if (remaining <= 0) return { amount: 0, finished: true };
  return amount >= remaining ? { amount: remaining, finished: true } : { amount, finished: false };
}

/** Movimiento que crea una ocurrencia. */
export function scheduleDraft(s: Schedule, date: string, amount = s.amount): Draft {
  return {
    type: s.type, amount, currency: s.currency, description: s.name, bookId: s.book_id, categoryId: s.type === "transfer" ? null : s.category_id,
    accountId: s.account_id, toAccountId: s.type === "transfer" ? s.to_account_id : null, personId: s.person_id, date, source: "schedule",
    scheduleId: s.id,
  };
}

/** "en 3 días", "hoy", "mañana" */
export function daysUntil(date: string, today: string): string {
  const n = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  if (n <= 0) return "hoy";
  if (n === 1) return "mañana";
  return `en ${n} días`;
}
