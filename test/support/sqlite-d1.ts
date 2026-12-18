/**
 * Base SQLite en memoria con la MISMA API que usa VIA de D1 (prepare/bind/first/all/run/batch),
 * construida sobre node:sqlite. Permite probar servicios y repositorios con el esquema y el SQL reales (ARQ-4).
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createRepos } from "../../src/infra/d1";
import type { AppDeps } from "../../src/services/context";
import type { AiExtractor } from "../../src/services/ports";

type Value = string | number | null | bigint | Uint8Array;

class Statement {
  constructor(private db: DatabaseSync, private sql: string, private params: Value[] = []) {}

  bind(...params: unknown[]) {
    return new Statement(this.db, this.sql, params.map((p) => (p === undefined ? null : (p as Value))));
  }

  async first<T>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params);
    return (row ? { ...row } : null) as T | null;
  }

  async all<T>() {
    const rows = this.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r }));
    return { results: rows as T[], success: true, meta: {} };
  }

  async run() {
    const r = this.db.prepare(this.sql).run(...this.params);
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function createTestDb(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(readFileSync(fileURLToPath(new URL("../../migrations/0001_init.sql", import.meta.url).href), "utf8"));
  const api = {
    prepare: (sql: string) => new Statement(db, sql),
    batch: async (stmts: Statement[]) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    exec: async (sql: string) => {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },
  };
  return api as unknown as D1Database;
}

/** Dependencias de prueba: base real en memoria, reloj fijo y una IA falsa (sin red). */
export function testDeps(today = "2026-12-17", ai?: Partial<AiExtractor>): AppDeps {
  return {
    repos: createRepos(createTestDb()),
    clock: { today: () => today, now: () => new Date(`${today}T15:00:00Z`) },
    ai: {
      provider: null,
      extract: async () => ({ parsed: null, model: "test", usage: { inputTokens: 0, outputTokens: 0 } }),
      ...ai,
    },
  };
}
