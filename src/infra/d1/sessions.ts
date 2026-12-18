/** Borradores del chat, estado de conversación, invitaciones, accesos, sesiones y actividad. */
import type { Draft, Person } from "../../domain/types";
import type { ActivityRepo, AuthRepo, DraftRepo } from "../../services/ports";
import { randomId, sha256Hex, type DB } from "./client";

export class D1DraftRepo implements DraftRepo {
  constructor(private db: DB) {}

  async save(personId: number, chatId: number, d: Draft) {
    const id = randomId(8);
    await this.db.prepare("INSERT INTO drafts (id, person_id, chat_id, data) VALUES (?, ?, ?, ?)").bind(id, personId, chatId, JSON.stringify(d)).run();
    // limpieza de borradores viejos
    await this.db.prepare("DELETE FROM drafts WHERE created_at < datetime('now', '-3 days')").run();
    return id;
  }

  async get(id: string) {
    const r = await this.db.prepare("SELECT * FROM drafts WHERE id = ?").bind(id).first<{ person_id: number; data: string }>();
    return r ? { personId: r.person_id, draft: JSON.parse(r.data) as Draft } : null;
  }

  async update(id: string, d: Draft) {
    await this.db.prepare("UPDATE drafts SET data = ? WHERE id = ?").bind(JSON.stringify(d), id).run();
  }

  async delete(id: string) {
    await this.db.prepare("DELETE FROM drafts WHERE id = ?").bind(id).run();
  }

  async getChatState(personId: number) {
    const r = await this.db
      .prepare("SELECT * FROM chat_state WHERE person_id = ? AND updated_at > datetime('now', '-30 minutes')")
      .bind(personId)
      .first<{ state: string; data: string }>();
    return r ? { state: r.state, data: JSON.parse(r.data) as Record<string, unknown> } : null;
  }

  async setChatState(personId: number, state: string, data: Record<string, unknown> = {}) {
    await this.db
      .prepare(
        `INSERT INTO chat_state (person_id, state, data, updated_at) VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(person_id) DO UPDATE SET state = excluded.state, data = excluded.data, updated_at = excluded.updated_at`,
      )
      .bind(personId, state, JSON.stringify(data))
      .run();
  }

  async clearChatState(personId: number) {
    await this.db.prepare("DELETE FROM chat_state WHERE person_id = ?").bind(personId).run();
  }
}

export class D1AuthRepo implements AuthRepo {
  constructor(private db: DB) {}

  async createInvite(personId: number) {
    const code = randomId(12);
    await this.db.prepare("DELETE FROM invites WHERE person_id = ? AND used_at IS NULL").bind(personId).run();
    await this.db.prepare("INSERT INTO invites (code, person_id, expires_at) VALUES (?, ?, datetime('now', '+7 days'))").bind(code, personId).run();
    return code;
  }

  async useInvite(code: string) {
    const r = await this.db
      .prepare("UPDATE invites SET used_at = datetime('now') WHERE code = ? AND used_at IS NULL AND expires_at > datetime('now') RETURNING person_id")
      .bind(code)
      .first<{ person_id: number }>();
    return r?.person_id ?? null;
  }

  async createLoginToken(personId: number) {
    const token = randomId(32);
    await this.db
      .prepare("INSERT INTO login_tokens (token_hash, person_id, expires_at) VALUES (?, ?, datetime('now', '+15 minutes'))")
      .bind(await sha256Hex(token), personId)
      .run();
    return token;
  }

  async useLoginToken(token: string) {
    const r = await this.db
      .prepare(
        "UPDATE login_tokens SET used_at = datetime('now') WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now') RETURNING person_id",
      )
      .bind(await sha256Hex(token))
      .first<{ person_id: number }>();
    return r?.person_id ?? null;
  }

  async createSession(personId: number) {
    const token = randomId(40);
    await this.db
      .prepare("INSERT INTO sessions (token_hash, person_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))")
      .bind(await sha256Hex(token), personId)
      .run();
    await this.db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
    return token;
  }

  async sessionPerson(token: string) {
    return this.db
      .prepare(
        `SELECT p.* FROM sessions s JOIN people p ON p.id = s.person_id
         WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND p.active = 1`,
      )
      .bind(await sha256Hex(token))
      .first<Person>();
  }

  async deleteSession(token: string) {
    await this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
  }
}

export class D1ActivityRepo implements ActivityRepo {
  constructor(private db: DB) {}

  async markReminder(personId: number, day: string, kind: string) {
    const r = await this.db.prepare("INSERT OR IGNORE INTO reminder_log (person_id, day, kind) VALUES (?, ?, ?)").bind(personId, day, kind).run();
    return (r.meta.changes ?? 0) > 0;
  }

  async logAiUsage(u: { personId: number | null; model: string; kind: string; inputTokens: number; outputTokens: number }) {
    await this.db
      .prepare("INSERT INTO ai_usage (person_id, model, kind, input_tokens, output_tokens) VALUES (?, ?, ?, ?, ?)")
      .bind(u.personId, u.model, u.kind, u.inputTokens, u.outputTokens)
      .run();
  }

  async aiUsageSince(since: string) {
    const r = await this.db
      .prepare(
        `SELECT COUNT(*) AS calls,
                COALESCE(SUM(CASE WHEN kind = 'photo' THEN 1 ELSE 0 END), 0) AS photos,
                COALESCE(SUM(CASE WHEN model LIKE 'claude%' THEN input_tokens ELSE 0 END), 0) AS input_tokens,
                COALESCE(SUM(CASE WHEN model LIKE 'claude%' THEN output_tokens ELSE 0 END), 0) AS output_tokens,
                COALESCE(SUM(CASE WHEN model LIKE 'claude%' THEN 0 ELSE 1 END), 0) AS other_calls
         FROM ai_usage WHERE created_at >= ?`,
      )
      .bind(since)
      .first<{ calls: number; input_tokens: number; output_tokens: number; photos: number; other_calls: number }>();
    return r ?? { calls: 0, input_tokens: 0, output_tokens: 0, photos: 0, other_calls: 0 };
  }
}
