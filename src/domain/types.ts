/**
 * Tipos del dominio de VIA. Sin dependencias de Cloudflare, Telegram ni la base de datos.
 * Montos: enteros en unidades menores (centavos), ver ADR-0004.
 */

export type TxType = "expense" | "income" | "transfer" | "adjust";
export type TxSource = "quick" | "ai" | "photo" | "web" | "command" | "schedule";

export interface Person {
  id: number;
  name: string;
  aliases: string;
  telegram_id: number | null;
  telegram_chat_id: number | null;
  is_admin: number;
  active: number;
  default_book_id: number | null;
  reminder_enabled: number;
  reminder_hour: number;
  weekly_summary: number;
  created_at: string;
}

export interface Household {
  id: number;
  name: string;
}

export interface Book {
  id: number;
  name: string;
  kind: "personal" | "household";
  owner_person_id: number | null;
  household_id: number | null;
  currency: string;
  active: number;
}

export type AccountKind = "cash" | "bank" | "wallet" | "savings" | "credit" | "debt" | "receivable" | "other";

export interface Account {
  id: number;
  book_id: number;
  name: string;
  kind: AccountKind;
  currency: string;
  opening_balance: number;
  aliases: string;
  is_default: number;
  active: number;
  sort: number;
  counterparty: string;
  principal: number | null;
  installment: number | null;
  notes: string;
  created_at: string;
}

/** Cuentas con las que se paga o donde entra plata. Las deudas y préstamos dados no lo son. */
export const SPENDABLE_KINDS: AccountKind[] = ["cash", "bank", "wallet", "savings", "credit", "other"];
export function isSpendable(a: Pick<Account, "kind">): boolean {
  return SPENDABLE_KINDS.includes(a.kind);
}
/** Deudas (yo debo) y tarjetas de crédito */
export function isLiability(a: Pick<Account, "kind">): boolean {
  return a.kind === "debt" || a.kind === "credit";
}

/** Categoría global: la misma para todos los libros (ADR-0005). */
export interface Category {
  id: number;
  name: string;
  kind: "expense" | "income";
  emoji: string;
  aliases: string;
  active: number;
}

export interface Transaction {
  id: number;
  book_id: number;
  type: TxType;
  amount: number;
  currency: string;
  account_id: number | null;
  to_account_id: number | null;
  to_amount: number | null;
  category_id: number | null;
  description: string;
  occurred_on: string;
  person_id: number | null;
  created_by: number | null;
  source: TxSource;
  schedule_id: number | null;
  created_at: string;
  deleted_at: string | null;
}

/** Un movimiento todavía no guardado (o los campos editables de uno guardado). */
export interface Draft {
  type: TxType;
  amount: number; // unidades menores (centavos)
  currency: string;
  description: string;
  bookId: number;
  categoryId: number | null;
  accountId: number | null;
  toAccountId: number | null;
  personId: number | null;
  date: string; // YYYY-MM-DD
  source: TxSource;
  /** Deuda o préstamo nuevo que se crea al guardar (p. ej. "presté 100000 a Pedro" la primera vez). */
  newAccount?: { name: string; kind: "debt" | "receivable"; side: "from" | "to" } | null;
  /** Aviso de saldo insuficiente ya mostrado (LIB-7): con él, "Guardar igual" guarda sin volver a preguntar */
  warning?: string | null;
  /** Programado que lo creó (PROG-10) */
  scheduleId?: number | null;
}

/** Cuentas de plata que avisan si quedan en negativo (LIB-7). Tarjetas, deudas y préstamos no. */
export const CASH_KINDS: AccountKind[] = ["cash", "bank", "wallet", "savings", "other"];

/**
 * Saldo con el que quedaría la cuenta de origen si se guarda el borrador, solo si queda en negativo (LIB-7).
 * `balance` es el saldo actual de esa cuenta.
 */
export function negativeAfter(d: Pick<Draft, "type" | "amount" | "accountId" | "currency">, account: Pick<Account, "id" | "kind" | "currency"> | undefined, balance: number): number | null {
  if (!account || account.id !== d.accountId || account.currency !== d.currency) return null;
  if (d.type !== "expense" && d.type !== "transfer") return null;
  if (!CASH_KINDS.includes(account.kind)) return null;
  const after = balance - d.amount;
  return after < 0 ? after : null;
}

/** Todo lo que una persona puede usar al registrar: sus libros y lo que hay en ellos. */
export interface PersonContext {
  person: Person;
  books: Book[];
  accounts: Account[];
  /** Todas las categorías globales (también archivadas, para mostrar movimientos viejos). */
  categories: Category[];
  /** Personas que comparten algún hogar con esta persona (incluida ella). */
  people: Person[];
  /** book_id del hogar -> ids de miembros */
  householdMembers: Record<number, number[]>;
}

export function activeCategories(ctx: Pick<PersonContext, "categories">, kind?: Category["kind"]): Category[] {
  return ctx.categories.filter((c) => c.active && (!kind || c.kind === kind));
}

/** Cuenta de deuda, tarjeta o préstamo dado, con su saldo y movimientos acumulados. */
export interface DebtRow extends Account {
  balance: number;
  /** abonos (deuda) o lo prestado (me deben) vía movimientos */
  total_in: number;
  /** lo que salió de la cuenta (préstamos recibidos / pagos recibidos) */
  total_out: number;
  last_on: string | null;
}

/** Página de resultados (spec 009). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}
