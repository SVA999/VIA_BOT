import type { Account, AccountKind, DebtRow } from "../../domain/types";
import type { AccountRepo, NewAccount } from "../../services/ports";
import { all, limitClause, placeholders, type DB } from "./client";

/** Saldo de una cuenta "a": base + ingresos − gastos ± movimientos ± ajustes */
export const BALANCE_SQL = `(a.opening_balance
  + COALESCE((SELECT SUM(CASE t.type WHEN 'income' THEN t.amount WHEN 'adjust' THEN t.amount ELSE -t.amount END)
              FROM transactions t WHERE t.account_id = a.id AND t.deleted_at IS NULL), 0)
  + COALESCE((SELECT SUM(COALESCE(t.to_amount, t.amount))
              FROM transactions t WHERE t.to_account_id = a.id AND t.type = 'transfer' AND t.deleted_at IS NULL), 0))`;

const DEBT_KINDS: Record<"debt" | "loan", string> = {
  debt: "'debt', 'credit'",
  loan: "'receivable'",
};

const UPDATABLE = [
  "name", "kind", "currency", "opening_balance", "aliases", "is_default", "active", "sort",
  "counterparty", "principal", "installment", "notes",
] as const;

export class D1AccountRepo implements AccountRepo {
  constructor(private db: DB) {}

  get(id: number) {
    return this.db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first<Account>();
  }

  listByBook(bookId: number, opts: { includeInactive?: boolean; limit?: number; offset?: number } = {}) {
    return all<Account>(
      this.db
        .prepare(
          `SELECT * FROM accounts WHERE book_id = ? ${opts.includeInactive ? "" : "AND active = 1"}
           ORDER BY active DESC, sort, name ${limitClause(opts)}`,
        )
        .bind(bookId),
    );
  }

  async countByBook(bookId: number, includeInactive = false) {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM accounts WHERE book_id = ? ${includeInactive ? "" : "AND active = 1"}`)
      .bind(bookId)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  listByBooks(bookIds: number[]) {
    if (!bookIds.length) return Promise.resolve([] as Account[]);
    return all<Account>(
      this.db.prepare(`SELECT * FROM accounts WHERE active = 1 AND book_id IN (${placeholders(bookIds.length)}) ORDER BY sort, name`).bind(...bookIds),
    );
  }

  async insert(a: NewAccount) {
    if (a.isDefault) await this.db.prepare("UPDATE accounts SET is_default = 0 WHERE book_id = ?").bind(a.bookId).run();
    const acc = await this.db
      .prepare(
        `INSERT INTO accounts (book_id, name, kind, currency, opening_balance, aliases, is_default, counterparty, principal, installment, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(a.bookId, a.name.trim().slice(0, 60), a.kind, a.currency ?? "COP", a.opening ?? 0, a.aliases ?? "", a.isDefault ? 1 : 0,
        (a.counterparty ?? "").slice(0, 60), a.principal ?? null, a.installment ?? null, (a.notes ?? "").slice(0, 300))
      .first<Account>();
    if (!acc) throw new Error("No se pudo crear la cuenta");
    return acc;
  }

  async update(id: number, a: Partial<Omit<Account, "id" | "book_id" | "created_at">>) {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const key of UPDATABLE) {
      if (key in a) {
        sets.push(`${key} = ?`);
        values.push((a as Record<string, unknown>)[key] ?? null);
      }
    }
    if (!sets.length) return;
    if (a.is_default) {
      await this.db.prepare("UPDATE accounts SET is_default = 0 WHERE book_id = (SELECT book_id FROM accounts WHERE id = ?)").bind(id).run();
    }
    await this.db.prepare(`UPDATE accounts SET ${sets.join(", ")} WHERE id = ?`).bind(...values, id).run();
  }

  findActiveByName(bookId: number, kind: AccountKind, name: string) {
    return this.db
      .prepare("SELECT * FROM accounts WHERE book_id = ? AND kind = ? AND lower(name) = lower(?) AND active = 1")
      .bind(bookId, kind, name)
      .first<Account>();
  }

  async balances(bookId: number, opts: { includeDebts?: boolean } = {}) {
    const rows = await all<Account & { balance: number }>(
      this.db
        .prepare(
          `SELECT a.*, ${BALANCE_SQL} AS balance FROM accounts a
           WHERE a.book_id = ? AND a.active = 1 ${opts.includeDebts ? "" : "AND a.kind NOT IN ('debt', 'receivable')"}
           ORDER BY a.sort, a.name`,
        )
        .bind(bookId),
    );
    return rows.map((row) => ({ account: row, balance: row.balance }));
  }

  debts(bookIds: number[], which: "debt" | "loan", opts: { closed?: boolean; limit?: number; offset?: number } = {}) {
    if (!bookIds.length) return Promise.resolve([] as DebtRow[]);
    return all<DebtRow>(
      this.db
        .prepare(
          `SELECT a.*, ${BALANCE_SQL} AS balance,
             COALESCE((SELECT SUM(COALESCE(t.to_amount, t.amount)) FROM transactions t
                       WHERE t.to_account_id = a.id AND t.type = 'transfer' AND t.deleted_at IS NULL), 0) AS total_in,
             COALESCE((SELECT SUM(t.amount) FROM transactions t
                       WHERE t.account_id = a.id AND t.type IN ('transfer', 'expense') AND t.deleted_at IS NULL), 0) AS total_out,
             (SELECT MAX(t.occurred_on) FROM transactions t
               WHERE (t.account_id = a.id OR t.to_account_id = a.id) AND t.deleted_at IS NULL) AS last_on
           FROM accounts a
           WHERE a.book_id IN (${placeholders(bookIds.length)}) AND a.kind IN (${DEBT_KINDS[which]}) AND a.active = ?
           ORDER BY a.name ${limitClause(opts)}`,
        )
        .bind(...bookIds, opts.closed ? 0 : 1),
    );
  }

  async countDebts(bookIds: number[], which: "debt" | "loan", closed = false) {
    if (!bookIds.length) return 0;
    const r = await this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM accounts WHERE book_id IN (${placeholders(bookIds.length)}) AND kind IN (${DEBT_KINDS[which]}) AND active = ?`,
      )
      .bind(...bookIds, closed ? 0 : 1)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }
}
