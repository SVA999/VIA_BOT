export interface Env {
  DB: D1Database;
  APP_NAME: string;
  TIMEZONE_OFFSET_HOURS: string;
  AI_MODEL: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  ADMIN_SETUP_CODE: string;
  /** "anthropic" | "gemini" | "" (automático: usa la que tenga clave, primero Claude) */
  AI_PROVIDER?: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  TELEGRAM_DRY_RUN?: string;
}

export type TxType = "expense" | "income" | "transfer" | "adjust";
export type TxSource = "quick" | "ai" | "photo" | "web" | "command";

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

export interface Category {
  id: number;
  book_id: number;
  name: string;
  kind: "expense" | "income";
  emoji: string;
  aliases: string;
  active: number;
  sort: number;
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
  /** Deuda o préstamo nuevo que se crea al guardar (p. ej. "presté 100000 a Alejo" la primera vez). */
  newAccount?: { name: string; kind: "debt" | "receivable"; side: "from" | "to" } | null;
}

/** Todo lo que una persona puede usar al registrar: sus libros y lo que hay en ellos. */
export interface PersonContext {
  person: Person;
  books: Book[];
  accounts: Account[];
  categories: Category[];
  /** Personas que comparten algún hogar con esta persona (incluida ella). */
  people: Person[];
  /** book_id del hogar -> ids de miembros */
  householdMembers: Record<number, number[]>;
}
