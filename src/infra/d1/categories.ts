import type { Category } from "../../domain/types";
import type { CategoryRepo } from "../../services/ports";
import { all, limitClause, type DB } from "./client";

export class D1CategoryRepo implements CategoryRepo {
  constructor(private db: DB) {}

  list(opts?: { limit?: number; offset?: number }) {
    // activas primero; gastos antes que ingresos; alfabético
    return all<Category>(this.db.prepare(`SELECT * FROM categories ORDER BY active DESC, kind, name ${limitClause(opts)}`));
  }

  async count() {
    return (await this.db.prepare("SELECT COUNT(*) AS n FROM categories").first<{ n: number }>())?.n ?? 0;
  }

  get(id: number) {
    return this.db.prepare("SELECT * FROM categories WHERE id = ?").bind(id).first<Category>();
  }

  async insert(c: Omit<Category, "id">) {
    const cat = await this.db
      .prepare("INSERT INTO categories (name, kind, emoji, aliases, active) VALUES (?, ?, ?, ?, ?) RETURNING *")
      .bind(c.name, c.kind, c.emoji, c.aliases, c.active)
      .first<Category>();
    if (!cat) throw new Error("No se pudo crear la categoría");
    return cat;
  }

  async update(id: number, c: Omit<Category, "id">) {
    await this.db
      .prepare("UPDATE categories SET name = ?, kind = ?, emoji = ?, aliases = ?, active = ? WHERE id = ?")
      .bind(c.name, c.kind, c.emoji, c.aliases, c.active, id)
      .run();
  }

  async usage(bookId: number, since: string) {
    const rows = await all<{ category_id: number; n: number }>(
      this.db
        .prepare(
          `SELECT category_id, COUNT(*) AS n FROM transactions
           WHERE book_id = ? AND occurred_on >= ? AND category_id IS NOT NULL AND deleted_at IS NULL
           GROUP BY category_id`,
        )
        .bind(bookId, since),
    );
    return new Map(rows.map((r) => [r.category_id, r.n]));
  }
}
