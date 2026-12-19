/**
 * Puertos: lo que los casos de uso necesitan del mundo exterior.
 * La infraestructura (src/infra) los implementa; los servicios solo conocen estas interfaces (inversión de dependencias).
 */
import type {
  Account, AccountKind, Book, Category, DebtRow, Draft, Household, Person, Transaction, TxType,
} from "../domain/types";
import type { AiParsed, AiInput } from "../domain/parsing/ai-schema";
import type { Schedule } from "../domain/schedules";

export interface NewPerson {
  name: string;
  aliases?: string;
  isAdmin?: boolean;
  telegramId?: number | null;
  chatId?: number | null;
}

export type PersonUpdate = Partial<
  Pick<Person, "name" | "aliases" | "is_admin" | "active" | "default_book_id" | "reminder_enabled" | "reminder_hour" | "weekly_summary" | "telegram_id" | "telegram_chat_id">
>;

export interface PeopleRepo {
  get(id: number): Promise<Person | null>;
  byTelegram(telegramId: number): Promise<Person | null>;
  list(opts?: { limit?: number; offset?: number }): Promise<Person[]>;
  count(): Promise<number>;
  countAdmins(): Promise<number>;
  insert(p: NewPerson): Promise<Person>;
  update(id: number, fields: PersonUpdate): Promise<void>;
  /** Personas activas con Telegram conectado y recordatorio a esta hora local. */
  dueForReminder(hour: number): Promise<Person[]>;
  byIds(ids: number[]): Promise<Person[]>;
}

export interface BookRepo {
  get(id: number): Promise<Book | null>;
  list(): Promise<Book[]>;
  /** Libro personal de la persona + libros de sus hogares. */
  visibleTo(personId: number): Promise<Book[]>;
  insert(b: { name: string; kind: Book["kind"]; ownerPersonId?: number; householdId?: number; currency?: string }): Promise<Book>;
  forHousehold(householdId: number): Promise<Book | null>;
  personalOf(personId: number): Promise<Book | null>;
}

export interface HouseholdRepo {
  list(opts?: { limit?: number; offset?: number }): Promise<Household[]>;
  count(): Promise<number>;
  insert(name: string): Promise<Household>;
  members(householdIds?: number[]): Promise<Array<{ household_id: number; person_id: number }>>;
  addMember(householdId: number, personId: number): Promise<void>;
  removeMember(householdId: number, personId: number): Promise<void>;
}

export interface NewAccount {
  bookId: number;
  name: string;
  kind: AccountKind;
  currency?: string;
  opening?: number;
  aliases?: string;
  isDefault?: boolean;
  counterparty?: string;
  principal?: number | null;
  installment?: number | null;
  notes?: string;
}

export interface AccountRepo {
  get(id: number): Promise<Account | null>;
  listByBook(bookId: number, opts?: { includeInactive?: boolean; limit?: number; offset?: number }): Promise<Account[]>;
  countByBook(bookId: number, includeInactive?: boolean): Promise<number>;
  listByBooks(bookIds: number[]): Promise<Account[]>;
  insert(a: NewAccount): Promise<Account>;
  update(id: number, a: Partial<Omit<Account, "id" | "book_id" | "created_at">>): Promise<void>;
  findActiveByName(bookId: number, kind: AccountKind, name: string): Promise<Account | null>;
  /** Saldos; por defecto sin deudas ni préstamos. */
  balances(bookId: number, opts?: { includeDebts?: boolean }): Promise<Array<{ account: Account; balance: number }>>;
  /** Deudas/tarjetas (`debt`) o préstamos dados (`loan`) con saldo y acumulados. */
  debts(bookIds: number[], which: "debt" | "loan", opts?: { closed?: boolean; limit?: number; offset?: number }): Promise<DebtRow[]>;
  countDebts(bookIds: number[], which: "debt" | "loan", closed?: boolean): Promise<number>;
}

export interface CategoryRepo {
  list(opts?: { limit?: number; offset?: number }): Promise<Category[]>;
  count(): Promise<number>;
  get(id: number): Promise<Category | null>;
  insert(c: Omit<Category, "id">): Promise<Category>;
  update(id: number, c: Omit<Category, "id">): Promise<void>;
  /** Uso por categoría en un libro desde una fecha (para ordenar por uso). */
  usage(bookId: number, since: string): Promise<Map<number, number>>;
}

export interface TxFilter {
  bookIds: number[];
  from?: string;
  to?: string;
  types?: TxType[];
  categoryId?: number;
  personId?: number;
  createdBy?: number;
  accountId?: number;
  /** solo los creados por un programado (PROG-10) */
  scheduled?: boolean;
  /** texto dentro del detalle */
  q?: string;
  min?: number;
  max?: number;
  sort?: "date" | "amount";
}

export interface TxTotals {
  count: number;
  income: number;
  /** gastos + neto negativo de los ajustes ("sin registrar") */
  expense: number;
  /** neto positivo de los ajustes: "Ajuste a favor", no es ingreso (LIB-5) */
  adjustIn: number;
}

export interface TransactionRepo {
  get(id: number): Promise<Transaction | null>;
  insert(d: Draft, createdBy: number): Promise<number>;
  update(id: number, d: Draft): Promise<void>;
  softDelete(id: number): Promise<void>;
  restore(id: number): Promise<void>;
  list(f: TxFilter, page?: { limit: number; offset: number }): Promise<Transaction[]>;
  totals(f: TxFilter): Promise<TxTotals>;
  createdOn(personId: number, day: string): Promise<{ n: number; total: number }>;
  /** Años con movimientos en estos libros (más reciente primero). */
  years(bookIds: number[]): Promise<number[]>;
  /** Meses (1-12) con movimientos en un año. */
  monthsWithData(bookId: number, year: number): Promise<number[]>;
}

export interface DraftRepo {
  save(personId: number, chatId: number, d: Draft): Promise<string>;
  get(id: string): Promise<{ personId: number; draft: Draft } | null>;
  update(id: string, d: Draft): Promise<void>;
  delete(id: string): Promise<void>;
  getChatState(personId: number): Promise<{ state: string; data: Record<string, unknown> } | null>;
  setChatState(personId: number, state: string, data?: Record<string, unknown>): Promise<void>;
  clearChatState(personId: number): Promise<void>;
}

export interface AuthRepo {
  createInvite(personId: number): Promise<string>;
  useInvite(code: string): Promise<number | null>;
  createLoginToken(personId: number): Promise<string>;
  useLoginToken(token: string): Promise<number | null>;
  createSession(personId: number): Promise<string>;
  sessionPerson(token: string): Promise<Person | null>;
  deleteSession(token: string): Promise<void>;
}

export interface ActivityRepo {
  /** Marca un recordatorio como enviado; false si ya se había enviado. */
  markReminder(personId: number, day: string, kind: string): Promise<boolean>;
  logAiUsage(u: { personId: number | null; model: string; kind: string; inputTokens: number; outputTokens: number }): Promise<void>;
  aiUsageSince(since: string): Promise<{ calls: number; input_tokens: number; output_tokens: number; photos: number; other_calls: number }>;
}

export type NewSchedule = Omit<Schedule, "id" | "paused" | "active">;
export type ScheduleUpdate = Partial<Omit<Schedule, "id" | "book_id" | "created_by">>;

export interface ScheduleRun {
  schedule_id: number;
  due_on: string;
  status: "done" | "pending" | "skipped";
  transaction_id: number | null;
  resolved_by: number | null;
  remind_on: string | null;
  notices: string;
}

/** Movimientos programados (spec 012). */
export interface ScheduleRepo {
  get(id: number): Promise<Schedule | null>;
  /** Activos (también pausados) de estos libros. */
  listByBooks(bookIds: number[]): Promise<Schedule[]>;
  /** Activos y sin pausa de todos los libros (para el cron). */
  runnable(): Promise<Schedule[]>;
  insert(s: NewSchedule): Promise<Schedule>;
  update(id: number, s: ScheduleUpdate): Promise<void>;
  /** Reserva una ocurrencia; false si ya existía (PROG-1). */
  claimRun(scheduleId: number, dueOn: string, status: ScheduleRun["status"], remindOn: string | null): Promise<boolean>;
  getRun(scheduleId: number, dueOn: string): Promise<ScheduleRun | null>;
  /** Pasa una ocurrencia pendiente a hecha u omitida; false si alguien ya la resolvió. */
  resolveRun(scheduleId: number, dueOn: string, status: "done" | "skipped", by: number | null): Promise<boolean>;
  setRunTransaction(scheduleId: number, dueOn: string, txId: number): Promise<void>;
  /** Pendientes cuyo recordatorio toca enviar hoy o antes. */
  remindersDue(today: string): Promise<ScheduleRun[]>;
  setReminder(scheduleId: number, dueOn: string, remindOn: string | null, notices?: Array<[number, number]>): Promise<void>;
}

export interface Repos {
  people: PeopleRepo;
  books: BookRepo;
  households: HouseholdRepo;
  accounts: AccountRepo;
  categories: CategoryRepo;
  tx: TransactionRepo;
  drafts: DraftRepo;
  auth: AuthRepo;
  activity: ActivityRepo;
  schedules: ScheduleRepo;
}

/** Lector con IA (Claude o Gemini). */
export interface AiExtractor {
  readonly provider: "anthropic" | "gemini" | null;
  extract(system: string, prompt: string, input: AiInput): Promise<{ parsed: AiParsed | null; model: string; usage: { inputTokens: number; outputTokens: number } }>;
}

/** Reloj inyectable (para probar recordatorios y fechas). */
export interface Clock {
  today(): string;
  now(): Date;
}
