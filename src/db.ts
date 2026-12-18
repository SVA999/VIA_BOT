import type {
  Account, Book, Category, Draft, Household, Person, PersonContext, Transaction,
} from "./types";
import { randomId, sha256Hex } from "./util/text";

type DB = D1Database;

async function all<T>(stmt: D1PreparedStatement): Promise<T[]> {
  const r = await stmt.all<T>();
  return r.results ?? [];
}

/* ───────────── Personas ───────────── */

export function getPerson(db: DB, id: number) {
  return db.prepare("SELECT * FROM people WHERE id = ?").bind(id).first<Person>();
}

export function getPersonByTelegram(db: DB, telegramId: number) {
  return db.prepare("SELECT * FROM people WHERE telegram_id = ? AND active = 1").bind(telegramId).first<Person>();
}

export function listPeople(db: DB) {
  return all<Person>(db.prepare("SELECT * FROM people ORDER BY active DESC, name"));
}

export async function countAdmins(db: DB): Promise<number> {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM people WHERE is_admin = 1").first<{ n: number }>();
  return r?.n ?? 0;
}

export async function createPerson(
  db: DB,
  p: { name: string; aliases?: string; isAdmin?: boolean; telegramId?: number | null; chatId?: number | null },
): Promise<Person> {
  const person = await db
    .prepare(
      `INSERT INTO people (name, aliases, is_admin, telegram_id, telegram_chat_id)
       VALUES (?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(p.name.trim(), p.aliases ?? "", p.isAdmin ? 1 : 0, p.telegramId ?? null, p.chatId ?? null)
    .first<Person>();
  if (!person) throw new Error("No se pudo crear la persona");
  const book = await createBook(db, { name: `Personal ${person.name}`, kind: "personal", ownerPersonId: person.id });
  await db.prepare("UPDATE people SET default_book_id = ? WHERE id = ?").bind(book.id, person.id).run();
  return { ...person, default_book_id: book.id };
}

export async function updatePerson(db: DB, id: number, fields: Partial<Person>) {
  const allowed = [
    "name", "aliases", "is_admin", "active", "default_book_id", "reminder_enabled",
    "reminder_hour", "weekly_summary", "telegram_id", "telegram_chat_id",
  ] as const;
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const key of allowed) {
    if (key in fields) {
      sets.push(`${key} = ?`);
      values.push((fields as Record<string, unknown>)[key] ?? null);
    }
  }
  if (!sets.length) return;
  await db.prepare(`UPDATE people SET ${sets.join(", ")} WHERE id = ?`).bind(...values, id).run();
}

/* ───────────── Hogares y libros ───────────── */

export function listHouseholds(db: DB) {
  return all<Household>(db.prepare("SELECT * FROM households ORDER BY name"));
}

export function listHouseholdMembers(db: DB) {
  return all<{ household_id: number; person_id: number }>(db.prepare("SELECT * FROM household_members"));
}

export async function createHousehold(db: DB, name: string): Promise<{ household: Household; book: Book }> {
  const household = await db
    .prepare("INSERT INTO households (name) VALUES (?) RETURNING *")
    .bind(name.trim())
    .first<Household>();
  if (!household) throw new Error("No se pudo crear el hogar");
  const book = await createBook(db, { name: household.name, kind: "household", householdId: household.id });
  return { household, book };
}

export async function addMember(db: DB, householdId: number, personId: number) {
  await db
    .prepare("INSERT OR IGNORE INTO household_members (household_id, person_id) VALUES (?, ?)")
    .bind(householdId, personId)
    .run();
}

export async function removeMember(db: DB, householdId: number, personId: number) {
  await db
    .prepare("DELETE FROM household_members WHERE household_id = ? AND person_id = ?")
    .bind(householdId, personId)
    .run();
  // Si su libro por defecto era el de ese hogar, vuelve al personal.
  await db
    .prepare(
      `UPDATE people SET default_book_id = (SELECT id FROM books WHERE kind = 'personal' AND owner_person_id = people.id LIMIT 1)
       WHERE id = ? AND default_book_id IN (SELECT id FROM books WHERE household_id = ?)`,
    )
    .bind(personId, householdId)
    .run();
}

export async function createBook(
  db: DB,
  b: { name: string; kind: "personal" | "household"; ownerPersonId?: number; householdId?: number; currency?: string },
): Promise<Book> {
  const book = await db
    .prepare(
      `INSERT INTO books (name, kind, owner_person_id, household_id, currency) VALUES (?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(b.name, b.kind, b.ownerPersonId ?? null, b.householdId ?? null, b.currency ?? "COP")
    .first<Book>();
  if (!book) throw new Error("No se pudo crear el libro");
  await db.batch([
    db
      .prepare(
        `INSERT INTO categories (book_id, name, kind, emoji, aliases, sort)
         SELECT ?, name, kind, emoji, aliases, sort FROM category_templates WHERE book_kind = ?`,
      )
      .bind(book.id, book.kind),
    db
      .prepare(
        `INSERT INTO accounts (book_id, name, kind, currency, aliases, is_default, sort)
         VALUES (?, 'Efectivo', 'cash', ?, 'efectivo,cash,billete,plata', 1, 0)`,
      )
      .bind(book.id, book.currency),
  ]);
  return book;
}

export function getBook(db: DB, id: number) {
  return db.prepare("SELECT * FROM books WHERE id = ?").bind(id).first<Book>();
}

export function listBooks(db: DB) {
  return all<Book>(db.prepare("SELECT * FROM books ORDER BY kind DESC, name"));
}

export function householdBookFor(db: DB, householdId: number) {
  return db.prepare("SELECT * FROM books WHERE household_id = ? AND kind = 'household'").bind(householdId).first<Book>();
}

/** Libros que una persona puede ver y usar: su personal + los de sus hogares. */
export function visibleBooks(db: DB, personId: number) {
  return all<Book>(
    db
      .prepare(
        `SELECT b.* FROM books b
         WHERE b.active = 1 AND (
           (b.kind = 'personal' AND b.owner_person_id = ?1)
           OR (b.kind = 'household' AND b.household_id IN (SELECT household_id FROM household_members WHERE person_id = ?1))
         )
         ORDER BY CASE b.kind WHEN 'household' THEN 0 ELSE 1 END, b.name`,
      )
      .bind(personId),
  );
}

export async function loadContext(db: DB, person: Person): Promise<PersonContext> {
  const books = await visibleBooks(db, person.id);
  const ids = books.map((b) => b.id);
  if (!ids.length) {
    return { person, books, accounts: [], categories: [], people: [person], householdMembers: {} };
  }
  const ph = ids.map(() => "?").join(",");
  const householdIds = books.filter((b) => b.kind === "household").map((b) => b.household_id!);
  const hph = householdIds.map(() => "?").join(",") || "NULL";

  const [accounts, categories, members] = await Promise.all([
    all<Account>(db.prepare(`SELECT * FROM accounts WHERE active = 1 AND book_id IN (${ph}) ORDER BY sort, name`).bind(...ids)),
    all<Category>(db.prepare(`SELECT * FROM categories WHERE active = 1 AND book_id IN (${ph}) ORDER BY sort, name`).bind(...ids)),
    householdIds.length
      ? all<{ household_id: number; person_id: number }>(
          db.prepare(`SELECT * FROM household_members WHERE household_id IN (${hph})`).bind(...householdIds),
        )
      : Promise.resolve([]),
  ]);

  const memberIds = Array.from(new Set([person.id, ...members.map((m) => m.person_id)]));
  const people = await all<Person>(
    db.prepare(`SELECT * FROM people WHERE active = 1 AND id IN (${memberIds.map(() => "?").join(",")})`).bind(...memberIds),
  );
  const householdMembers: Record<number, number[]> = {};
  for (const b of books) {
    if (b.kind === "household") {
      householdMembers[b.id] = members.filter((m) => m.household_id === b.household_id).map((m) => m.person_id);
    }
  }
  return { person, books, accounts, categories, people, householdMembers };
}

/* ───────────── Cuentas y categorías ───────────── */

/** Saldo de una cuenta "a": base + ingresos − gastos ± movimientos ± ajustes */
export const BALANCE_SQL = `(a.opening_balance
  + COALESCE((SELECT SUM(CASE t.type WHEN 'income' THEN t.amount WHEN 'adjust' THEN t.amount ELSE -t.amount END)
              FROM transactions t WHERE t.account_id = a.id AND t.deleted_at IS NULL), 0)
  + COALESCE((SELECT SUM(COALESCE(t.to_amount, t.amount))
              FROM transactions t WHERE t.to_account_id = a.id AND t.type = 'transfer' AND t.deleted_at IS NULL), 0))`;

/** Nombres con los que se reconoce una deuda o préstamo: nombre completo, cada palabra larga y la contraparte. */
export function debtAliases(name: string, counterparty: string): string {
  const words = `${name} ${counterparty}`.split(/\s+/).filter((w) => w.length >= 4);
  return Array.from(new Set([name, counterparty, ...words].map((w) => w.trim().toLowerCase()).filter(Boolean))).join(",");
}

export async function createDebtAccount(
  db: DB,
  a: {
    bookId: number;
    name: string;
    kind: "debt" | "receivable" | "credit";
    counterparty?: string;
    opening?: number;
    principal?: number | null;
    installment?: number | null;
    currency?: string;
    notes?: string;
  },
): Promise<Account> {
  const name = a.name.trim().slice(0, 60);
  const counterparty = (a.counterparty ?? "").trim().slice(0, 60);
  const account = await db
    .prepare(
      `INSERT INTO accounts (book_id, name, kind, currency, opening_balance, aliases, counterparty, principal, installment, notes, sort)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 50) RETURNING *`,
    )
    .bind(a.bookId, name, a.kind, a.currency ?? "COP", a.opening ?? 0, debtAliases(name, counterparty), counterparty,
      a.principal ?? null, a.installment ?? null, (a.notes ?? "").slice(0, 300))
    .first<Account>();
  if (!account) throw new Error("No se pudo crear la cuenta");
  return account;
}

export async function updateDebtAccount(
  db: DB,
  id: number,
  f: { name: string; counterparty: string; principal: number | null; installment: number | null; notes: string; active: number },
) {
  await db
    .prepare(
      `UPDATE accounts SET name = ?, counterparty = ?, aliases = ?, principal = ?, installment = ?, notes = ?, active = ?
       WHERE id = ? AND kind IN ('debt', 'receivable', 'credit')`,
    )
    .bind(f.name.slice(0, 60), f.counterparty.slice(0, 60), debtAliases(f.name, f.counterparty), f.principal, f.installment,
      f.notes.slice(0, 300), f.active, id)
    .run();
}

export interface DebtRow extends Account {
  balance: number;
  total_in: number; // abonos (deuda) o lo prestado (me deben) vía movimientos
  total_out: number; // lo que salió de la cuenta (préstamos recibidos / pagos recibidos)
  last_on: string | null;
}

/** Deudas, tarjetas y préstamos dados de varios libros, con saldo y movimientos. */
export function debtOverview(db: DB, bookIds: number[], includeClosed = false) {
  if (!bookIds.length) return Promise.resolve([] as DebtRow[]);
  return all<DebtRow>(
    db
      .prepare(
        `SELECT a.*, ${BALANCE_SQL} AS balance,
           COALESCE((SELECT SUM(COALESCE(t.to_amount, t.amount)) FROM transactions t
                     WHERE t.to_account_id = a.id AND t.type = 'transfer' AND t.deleted_at IS NULL), 0) AS total_in,
           COALESCE((SELECT SUM(t.amount) FROM transactions t
                     WHERE t.account_id = a.id AND t.type IN ('transfer', 'expense') AND t.deleted_at IS NULL), 0) AS total_out,
           (SELECT MAX(t.occurred_on) FROM transactions t
             WHERE (t.account_id = a.id OR t.to_account_id = a.id) AND t.deleted_at IS NULL) AS last_on
         FROM accounts a
         WHERE a.book_id IN (${bookIds.map(() => "?").join(",")}) AND a.kind IN ('debt', 'receivable', 'credit')
           ${includeClosed ? "" : "AND a.active = 1"}
         ORDER BY a.active DESC, CASE a.kind WHEN 'debt' THEN 0 WHEN 'credit' THEN 1 ELSE 2 END, a.name`,
      )
      .bind(...bookIds),
  );
}

/**
 * Si el borrador trae una deuda o préstamo nuevo (p. ej. primera vez que se le presta a Alejo),
 * lo crea (o reutiliza uno activo con el mismo nombre) y devuelve el borrador con el id real.
 */
export async function materializeDraft(db: DB, d: Draft): Promise<{ draft: Draft; created: Account | null }> {
  if (!d.newAccount) return { draft: d, created: null };
  const { name, kind, side } = d.newAccount;
  const existing = await db
    .prepare("SELECT * FROM accounts WHERE book_id = ? AND kind = ? AND lower(name) = lower(?) AND active = 1")
    .bind(d.bookId, kind, name)
    .first<Account>();
  const account = existing ?? (await createDebtAccount(db, { bookId: d.bookId, name, kind, counterparty: name, currency: d.currency }));
  return {
    draft: {
      ...d,
      newAccount: null,
      accountId: side === "from" ? account.id : d.accountId,
      toAccountId: side === "to" ? account.id : d.toAccountId,
    },
    created: existing ? null : account,
  };
}

export interface DebtProgress {
  /** lo que falta por pagar (deuda) o por cobrar (me deben) */
  remaining: number;
  /** lo ya pagado / ya devuelto */
  done: number;
  /** monto original */
  original: number;
  pct: number;
}

export function debtProgress(r: DebtRow): DebtProgress {
  if (r.kind === "receivable") {
    const remaining = Math.max(0, r.balance);
    const done = r.total_out;
    const original = r.principal ?? remaining + done;
    return { remaining, done, original, pct: original > 0 ? Math.min(100, Math.round((done / original) * 100)) : 0 };
  }
  const remaining = Math.max(0, -r.balance);
  const done = r.principal ? Math.max(0, r.principal - remaining) : r.total_in;
  const original = r.principal ?? remaining + done;
  return { remaining, done, original, pct: original > 0 ? Math.min(100, Math.round((done / original) * 100)) : 0 };
}

export function listAccounts(db: DB, bookId: number, includeInactive = false) {
  return all<Account>(
    db
      .prepare(`SELECT * FROM accounts WHERE book_id = ? ${includeInactive ? "" : "AND active = 1"} ORDER BY active DESC, sort, name`)
      .bind(bookId),
  );
}

export function listCategories(db: DB, bookId: number, includeInactive = false) {
  return all<Category>(
    db
      .prepare(
        `SELECT * FROM categories WHERE book_id = ? ${includeInactive ? "" : "AND active = 1"} ORDER BY active DESC, kind, sort, name`,
      )
      .bind(bookId),
  );
}

export async function upsertAccount(db: DB, a: Partial<Account> & { book_id: number; name: string }) {
  if (a.is_default) {
    await db.prepare("UPDATE accounts SET is_default = 0 WHERE book_id = ?").bind(a.book_id).run();
  }
  if (a.id) {
    await db
      .prepare(
        `UPDATE accounts SET name = ?, kind = ?, currency = ?, opening_balance = ?, aliases = ?, is_default = ?, active = ?, sort = ?
         WHERE id = ? AND book_id = ?`,
      )
      .bind(a.name, a.kind ?? "bank", a.currency ?? "COP", a.opening_balance ?? 0, a.aliases ?? "", a.is_default ?? 0,
        a.active ?? 1, a.sort ?? 0, a.id, a.book_id)
      .run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO accounts (book_id, name, kind, currency, opening_balance, aliases, is_default, sort)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(a.book_id, a.name, a.kind ?? "bank", a.currency ?? "COP", a.opening_balance ?? 0, a.aliases ?? "",
      a.is_default ?? 0, a.sort ?? 0)
    .run();
}

export async function upsertCategory(db: DB, c: Partial<Category> & { book_id: number; name: string }) {
  if (c.id) {
    await db
      .prepare(`UPDATE categories SET name = ?, kind = ?, emoji = ?, aliases = ?, active = ?, sort = ? WHERE id = ? AND book_id = ?`)
      .bind(c.name, c.kind ?? "expense", c.emoji ?? "", c.aliases ?? "", c.active ?? 1, c.sort ?? 0, c.id, c.book_id)
      .run();
    return;
  }
  await db
    .prepare(`INSERT INTO categories (book_id, name, kind, emoji, aliases, sort) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(c.book_id, c.name, c.kind ?? "expense", c.emoji ?? "", c.aliases ?? "", c.sort ?? 50)
    .run();
}

export function getAccount(db: DB, id: number) {
  return db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first<Account>();
}

export function getCategory(db: DB, id: number) {
  return db.prepare("SELECT * FROM categories WHERE id = ?").bind(id).first<Category>();
}

/* ───────────── Movimientos ───────────── */

export async function insertTransaction(db: DB, d: Draft, createdBy: number): Promise<number> {
  const r = await db
    .prepare(
      `INSERT INTO transactions
        (book_id, type, amount, currency, account_id, to_account_id, category_id, description, occurred_on, person_id, created_by, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(d.bookId, d.type, d.amount, d.currency, d.accountId, d.toAccountId, d.categoryId, d.description,
      d.date, d.personId, createdBy, d.source)
    .first<{ id: number }>();
  return r!.id;
}

export async function updateTransaction(db: DB, id: number, d: Draft) {
  await db
    .prepare(
      `UPDATE transactions SET book_id = ?, type = ?, amount = ?, currency = ?, account_id = ?, to_account_id = ?,
         category_id = ?, description = ?, occurred_on = ?, person_id = ?
       WHERE id = ?`,
    )
    .bind(d.bookId, d.type, d.amount, d.currency, d.accountId, d.toAccountId, d.categoryId, d.description,
      d.date, d.personId, id)
    .run();
}

export function getTransaction(db: DB, id: number) {
  return db.prepare("SELECT * FROM transactions WHERE id = ?").bind(id).first<Transaction>();
}

export async function softDeleteTransaction(db: DB, id: number) {
  await db.prepare("UPDATE transactions SET deleted_at = datetime('now') WHERE id = ?").bind(id).run();
}

export async function restoreTransaction(db: DB, id: number) {
  await db.prepare("UPDATE transactions SET deleted_at = NULL WHERE id = ?").bind(id).run();
}

export function txToDraft(t: Transaction): Draft {
  return {
    type: t.type,
    amount: t.amount,
    currency: t.currency,
    description: t.description,
    bookId: t.book_id,
    categoryId: t.category_id,
    accountId: t.account_id,
    toAccountId: t.to_account_id,
    personId: t.person_id,
    date: t.occurred_on,
    source: t.source,
  };
}

export interface TxFilter {
  bookIds: number[];
  from?: string;
  to?: string;
  categoryId?: number;
  personId?: number;
  createdBy?: number;
  /** movimientos que salen de o entran a esta cuenta */
  accountId?: number;
  limit?: number;
}

export function listTransactions(db: DB, f: TxFilter) {
  if (!f.bookIds.length) return Promise.resolve([] as Transaction[]);
  const where = [`deleted_at IS NULL`, `book_id IN (${f.bookIds.map(() => "?").join(",")})`];
  const values: unknown[] = [...f.bookIds];
  if (f.from) { where.push("occurred_on >= ?"); values.push(f.from); }
  if (f.to) { where.push("occurred_on <= ?"); values.push(f.to); }
  if (f.categoryId) { where.push("category_id = ?"); values.push(f.categoryId); }
  if (f.personId) { where.push("person_id = ?"); values.push(f.personId); }
  if (f.createdBy) { where.push("created_by = ?"); values.push(f.createdBy); }
  if (f.accountId) { where.push("(account_id = ? OR to_account_id = ?)"); values.push(f.accountId, f.accountId); }
  const limit = f.limit ? `LIMIT ${Math.floor(f.limit)}` : "";
  return all<Transaction>(
    db
      .prepare(`SELECT * FROM transactions WHERE ${where.join(" AND ")} ORDER BY occurred_on DESC, id DESC ${limit}`)
      .bind(...values),
  );
}

export async function countCreatedOn(db: DB, personId: number, day: string): Promise<{ n: number; total: number }> {
  const r = await db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total
       FROM transactions WHERE created_by = ? AND occurred_on = ? AND deleted_at IS NULL`,
    )
    .bind(personId, day)
    .first<{ n: number; total: number }>();
  return { n: r?.n ?? 0, total: r?.total ?? 0 };
}

/* ───────────── Borradores y estado del chat ───────────── */

export async function saveDraft(db: DB, personId: number, chatId: number, draft: Draft): Promise<string> {
  const id = randomId(8);
  await db.prepare("INSERT INTO drafts (id, person_id, chat_id, data) VALUES (?, ?, ?, ?)")
    .bind(id, personId, chatId, JSON.stringify(draft)).run();
  // limpieza de borradores viejos
  await db.prepare("DELETE FROM drafts WHERE created_at < datetime('now', '-3 days')").run();
  return id;
}

export async function getDraft(db: DB, id: string): Promise<{ personId: number; draft: Draft } | null> {
  const r = await db.prepare("SELECT * FROM drafts WHERE id = ?").bind(id).first<{ person_id: number; data: string }>();
  return r ? { personId: r.person_id, draft: JSON.parse(r.data) as Draft } : null;
}

export async function updateDraft(db: DB, id: string, draft: Draft) {
  await db.prepare("UPDATE drafts SET data = ? WHERE id = ?").bind(JSON.stringify(draft), id).run();
}

export async function deleteDraft(db: DB, id: string) {
  await db.prepare("DELETE FROM drafts WHERE id = ?").bind(id).run();
}

export async function getChatState(db: DB, personId: number): Promise<{ state: string; data: Record<string, unknown> } | null> {
  const r = await db
    .prepare("SELECT * FROM chat_state WHERE person_id = ? AND updated_at > datetime('now', '-30 minutes')")
    .bind(personId)
    .first<{ state: string; data: string }>();
  return r ? { state: r.state, data: JSON.parse(r.data) } : null;
}

export async function setChatState(db: DB, personId: number, state: string, data: Record<string, unknown> = {}) {
  await db
    .prepare(
      `INSERT INTO chat_state (person_id, state, data, updated_at) VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(person_id) DO UPDATE SET state = excluded.state, data = excluded.data, updated_at = excluded.updated_at`,
    )
    .bind(personId, state, JSON.stringify(data))
    .run();
}

export async function clearChatState(db: DB, personId: number) {
  await db.prepare("DELETE FROM chat_state WHERE person_id = ?").bind(personId).run();
}

/* ───────────── Invitaciones, enlaces de acceso y sesiones ───────────── */

export async function createInvite(db: DB, personId: number): Promise<string> {
  const code = randomId(12);
  await db.prepare("DELETE FROM invites WHERE person_id = ? AND used_at IS NULL").bind(personId).run();
  await db.prepare("INSERT INTO invites (code, person_id, expires_at) VALUES (?, ?, datetime('now', '+7 days'))")
    .bind(code, personId).run();
  return code;
}

export async function useInvite(db: DB, code: string): Promise<number | null> {
  const r = await db
    .prepare(
      `UPDATE invites SET used_at = datetime('now')
       WHERE code = ? AND used_at IS NULL AND expires_at > datetime('now') RETURNING person_id`,
    )
    .bind(code)
    .first<{ person_id: number }>();
  return r?.person_id ?? null;
}

export async function createLoginToken(db: DB, personId: number): Promise<string> {
  const token = randomId(32);
  await db.prepare("INSERT INTO login_tokens (token_hash, person_id, expires_at) VALUES (?, ?, datetime('now', '+15 minutes'))")
    .bind(await sha256Hex(token), personId).run();
  return token;
}

export async function useLoginToken(db: DB, token: string): Promise<number | null> {
  const r = await db
    .prepare(
      `UPDATE login_tokens SET used_at = datetime('now')
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now') RETURNING person_id`,
    )
    .bind(await sha256Hex(token))
    .first<{ person_id: number }>();
  return r?.person_id ?? null;
}

export async function createSession(db: DB, personId: number): Promise<string> {
  const token = randomId(40);
  await db.prepare("INSERT INTO sessions (token_hash, person_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))")
    .bind(await sha256Hex(token), personId).run();
  await db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  return token;
}

export async function sessionPerson(db: DB, token: string): Promise<Person | null> {
  return db
    .prepare(
      `SELECT p.* FROM sessions s JOIN people p ON p.id = s.person_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND p.active = 1`,
    )
    .bind(await sha256Hex(token))
    .first<Person>();
}

export async function deleteSession(db: DB, token: string) {
  await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
}

/* ───────────── Recordatorios e IA ───────────── */

export async function markReminder(db: DB, personId: number, day: string, kind: string): Promise<boolean> {
  const r = await db
    .prepare("INSERT OR IGNORE INTO reminder_log (person_id, day, kind) VALUES (?, ?, ?)")
    .bind(personId, day, kind)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function logAiUsage(
  db: DB,
  u: { personId: number | null; model: string; kind: string; inputTokens: number; outputTokens: number },
) {
  await db
    .prepare("INSERT INTO ai_usage (person_id, model, kind, input_tokens, output_tokens) VALUES (?, ?, ?, ?, ?)")
    .bind(u.personId, u.model, u.kind, u.inputTokens, u.outputTokens)
    .run();
}

export function aiUsageSince(db: DB, since: string) {
  return db
    .prepare(
      `SELECT COUNT(*) AS calls,
              COALESCE(SUM(CASE WHEN kind = 'photo' THEN 1 ELSE 0 END), 0) AS photos,
              -- tokens que se cobran: solo los de Claude (Gemini se usa en su nivel gratuito para pruebas)
              COALESCE(SUM(CASE WHEN model LIKE 'claude%' THEN input_tokens ELSE 0 END), 0) AS input_tokens,
              COALESCE(SUM(CASE WHEN model LIKE 'claude%' THEN output_tokens ELSE 0 END), 0) AS output_tokens,
              COALESCE(SUM(CASE WHEN model LIKE 'claude%' THEN 0 ELSE 1 END), 0) AS other_calls
       FROM ai_usage WHERE created_at >= ?`,
    )
    .bind(since)
    .first<{ calls: number; input_tokens: number; output_tokens: number; photos: number; other_calls: number }>();
}
