import type { Draft, Transaction } from "../../domain/types";
import type { TransactionRepo, TxFilter, TxTotals } from "../../services/ports";
import { all, limitClause, placeholders, type DB } from "./client";

/** Construye el WHERE de un filtro. Todo va por parámetros; el texto se escapa para LIKE. */
function where(f: TxFilter): { sql: string; values: unknown[] } {
  const parts = ["deleted_at IS NULL", `book_id IN (${placeholders(f.bookIds.length)})`];
  const values: unknown[] = [...f.bookIds];
  const add = (sql: string, ...v: unknown[]) => {
    parts.push(sql);
    values.push(...v);
  };
  if (f.from) add("occurred_on >= ?", f.from);
  if (f.to) add("occurred_on <= ?", f.to);
  if (f.types?.length) add(`type IN (${placeholders(f.types.length)})`, ...f.types);
  if (f.categoryId) add("category_id = ?", f.categoryId);
  if (f.personId) add("person_id = ?", f.personId);
  if (f.createdBy) add("created_by = ?", f.createdBy);
  if (f.accountId) add("(account_id = ? OR to_account_id = ?)", f.accountId, f.accountId);
  if (f.scheduled) parts.push("schedule_id IS NOT NULL");
  if (f.q) add("description LIKE ? ESCAPE '\\'", `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
  if (f.min !== undefined) add("ABS(amount) >= ?", f.min);
  if (f.max !== undefined) add("ABS(amount) <= ?", f.max);
  return { sql: parts.join(" AND "), values };
}

export class D1TransactionRepo implements TransactionRepo {
  constructor(private db: DB) {}

  get(id: number) {
    return this.db.prepare("SELECT * FROM transactions WHERE id = ?").bind(id).first<Transaction>();
  }

  async insert(d: Draft, createdBy: number) {
    const r = await this.db
      .prepare(
        `INSERT INTO transactions
          (book_id, type, amount, currency, account_id, to_account_id, category_id, description, occurred_on, person_id, created_by, source, schedule_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .bind(d.bookId, d.type, d.amount, d.currency, d.accountId, d.toAccountId, d.categoryId, d.description, d.date, d.personId, createdBy, d.source, d.scheduleId ?? null)
      .first<{ id: number }>();
    return r!.id;
  }

  async update(id: number, d: Draft) {
    await this.db
      .prepare(
        `UPDATE transactions SET book_id = ?, type = ?, amount = ?, currency = ?, account_id = ?, to_account_id = ?,
           category_id = ?, description = ?, occurred_on = ?, person_id = ?
         WHERE id = ?`,
      )
      .bind(d.bookId, d.type, d.amount, d.currency, d.accountId, d.toAccountId, d.categoryId, d.description, d.date, d.personId, id)
      .run();
  }

  async softDelete(id: number) {
    await this.db.prepare("UPDATE transactions SET deleted_at = datetime('now') WHERE id = ?").bind(id).run();
  }

  async restore(id: number) {
    await this.db.prepare("UPDATE transactions SET deleted_at = NULL WHERE id = ?").bind(id).run();
  }

  list(f: TxFilter, page?: { limit: number; offset: number }) {
    if (!f.bookIds.length) return Promise.resolve([] as Transaction[]);
    const w = where(f);
    const order = f.sort === "amount" ? "ABS(amount) DESC, occurred_on DESC, id DESC" : "occurred_on DESC, id DESC";
    return all<Transaction>(this.db.prepare(`SELECT * FROM transactions WHERE ${w.sql} ORDER BY ${order} ${limitClause(page)}`).bind(...w.values));
  }

  async totals(f: TxFilter): Promise<TxTotals> {
    if (!f.bookIds.length) return { count: 0, income: 0, expense: 0, adjustIn: 0 };
    const w = where(f);
    const r = await this.db
      .prepare(
        `SELECT COUNT(*) AS count,
           COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
           COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense,
           COALESCE(SUM(CASE WHEN type = 'adjust' THEN amount ELSE 0 END), 0) AS adjust
         FROM transactions WHERE ${w.sql}`,
      )
      .bind(...w.values)
      .first<{ count: number; income: number; expense: number; adjust: number }>();
    if (!r) return { count: 0, income: 0, expense: 0, adjustIn: 0 };
    // Los ajustes se netean (LIB-5): negativo = sin registrar (gasto); positivo = ajuste a favor (no es ingreso)
    return { count: r.count, income: r.income, expense: r.expense + Math.max(0, -r.adjust), adjustIn: Math.max(0, r.adjust) };
  }

  async createdOn(personId: number, day: string) {
    const r = await this.db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total
         FROM transactions WHERE created_by = ? AND occurred_on = ? AND deleted_at IS NULL`,
      )
      .bind(personId, day)
      .first<{ n: number; total: number }>();
    return { n: r?.n ?? 0, total: r?.total ?? 0 };
  }

  async years(bookIds: number[]) {
    if (!bookIds.length) return [];
    const rows = await all<{ y: string }>(
      this.db
        .prepare(
          `SELECT DISTINCT substr(occurred_on, 1, 4) AS y FROM transactions
           WHERE deleted_at IS NULL AND book_id IN (${placeholders(bookIds.length)}) ORDER BY y DESC`,
        )
        .bind(...bookIds),
    );
    return rows.map((r) => Number(r.y)).filter(Number.isFinite);
  }

  async monthsWithData(bookId: number, year: number) {
    const rows = await all<{ m: string }>(
      this.db
        .prepare(
          `SELECT DISTINCT substr(occurred_on, 6, 2) AS m FROM transactions
           WHERE deleted_at IS NULL AND book_id = ? AND occurred_on LIKE ?`,
        )
        .bind(bookId, `${year}-%`),
    );
    return rows.map((r) => Number(r.m));
  }
}
