import type { Schedule } from "../../domain/schedules";
import type { NewSchedule, ScheduleRepo, ScheduleRun, ScheduleUpdate } from "../../services/ports";
import { all, placeholders, type DB } from "./client";

const FIELDS = [
  "name", "type", "amount", "currency", "account_id", "to_account_id", "category_id", "person_id", "frequency", "day", "month",
  "mode", "starts_on", "ends_on", "paused", "active",
] as const;

export class D1ScheduleRepo implements ScheduleRepo {
  constructor(private db: DB) {}

  get(id: number) {
    return this.db.prepare("SELECT * FROM schedules WHERE id = ?").bind(id).first<Schedule>();
  }

  listByBooks(bookIds: number[]) {
    if (!bookIds.length) return Promise.resolve([] as Schedule[]);
    return all<Schedule>(
      this.db.prepare(`SELECT * FROM schedules WHERE active = 1 AND book_id IN (${placeholders(bookIds.length)}) ORDER BY day, name`).bind(...bookIds),
    );
  }

  runnable() {
    return all<Schedule>(this.db.prepare("SELECT * FROM schedules WHERE active = 1 AND paused = 0 ORDER BY id"));
  }

  async insert(s: NewSchedule) {
    const r = await this.db
      .prepare(
        `INSERT INTO schedules (book_id, type, name, amount, currency, account_id, to_account_id, category_id, person_id, created_by,
           frequency, day, month, mode, starts_on, ends_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(s.book_id, s.type, s.name, s.amount, s.currency, s.account_id, s.to_account_id, s.category_id, s.person_id, s.created_by,
        s.frequency, s.day, s.month, s.mode, s.starts_on, s.ends_on)
      .first<Schedule>();
    return r!;
  }

  async update(id: number, s: ScheduleUpdate) {
    const keys = FIELDS.filter((k) => k in s);
    if (!keys.length) return;
    await this.db
      .prepare(`UPDATE schedules SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
      .bind(...keys.map((k) => s[k] ?? null), id)
      .run();
  }

  async claimRun(scheduleId: number, dueOn: string, status: ScheduleRun["status"], remindOn: string | null) {
    const r = await this.db
      .prepare("INSERT OR IGNORE INTO schedule_runs (schedule_id, due_on, status, remind_on) VALUES (?, ?, ?, ?)")
      .bind(scheduleId, dueOn, status, remindOn)
      .run();
    return (r.meta?.changes ?? 0) > 0;
  }

  getRun(scheduleId: number, dueOn: string) {
    return this.db.prepare("SELECT * FROM schedule_runs WHERE schedule_id = ? AND due_on = ?").bind(scheduleId, dueOn).first<ScheduleRun>();
  }

  async resolveRun(scheduleId: number, dueOn: string, status: "done" | "skipped", by: number | null) {
    const r = await this.db
      .prepare("UPDATE schedule_runs SET status = ?, resolved_by = ?, remind_on = NULL WHERE schedule_id = ? AND due_on = ? AND status = 'pending'")
      .bind(status, by, scheduleId, dueOn)
      .run();
    return (r.meta?.changes ?? 0) > 0;
  }

  async setRunTransaction(scheduleId: number, dueOn: string, txId: number) {
    await this.db.prepare("UPDATE schedule_runs SET transaction_id = ? WHERE schedule_id = ? AND due_on = ?").bind(txId, scheduleId, dueOn).run();
  }

  remindersDue(today: string) {
    return all<ScheduleRun>(
      this.db
        .prepare(
          `SELECT r.* FROM schedule_runs r JOIN schedules s ON s.id = r.schedule_id
           WHERE r.status = 'pending' AND r.remind_on IS NOT NULL AND r.remind_on <= ? AND s.active = 1 AND s.paused = 0
           ORDER BY r.due_on`,
        )
        .bind(today),
    );
  }

  async setReminder(scheduleId: number, dueOn: string, remindOn: string | null, notices?: Array<[number, number]>) {
    if (notices) {
      await this.db
        .prepare("UPDATE schedule_runs SET remind_on = ?, notices = ? WHERE schedule_id = ? AND due_on = ?")
        .bind(remindOn, JSON.stringify(notices), scheduleId, dueOn)
        .run();
    } else {
      await this.db.prepare("UPDATE schedule_runs SET remind_on = ? WHERE schedule_id = ? AND due_on = ?").bind(remindOn, scheduleId, dueOn).run();
    }
  }
}
