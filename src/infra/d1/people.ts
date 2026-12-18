import type { Book, Household, Person } from "../../domain/types";
import type { BookRepo, HouseholdRepo, NewPerson, PeopleRepo, PersonUpdate } from "../../services/ports";
import { all, limitClause, placeholders, type DB } from "./client";

const PERSON_FIELDS = [
  "name", "aliases", "is_admin", "active", "default_book_id", "reminder_enabled",
  "reminder_hour", "weekly_summary", "telegram_id", "telegram_chat_id",
] as const;

export class D1PeopleRepo implements PeopleRepo {
  constructor(private db: DB) {}

  get(id: number) {
    return this.db.prepare("SELECT * FROM people WHERE id = ?").bind(id).first<Person>();
  }

  byTelegram(telegramId: number) {
    return this.db.prepare("SELECT * FROM people WHERE telegram_id = ? AND active = 1").bind(telegramId).first<Person>();
  }

  list(opts?: { limit?: number; offset?: number }) {
    return all<Person>(this.db.prepare(`SELECT * FROM people ORDER BY active DESC, name ${limitClause(opts)}`));
  }

  async count() {
    return (await this.db.prepare("SELECT COUNT(*) AS n FROM people").first<{ n: number }>())?.n ?? 0;
  }

  async countAdmins() {
    return (await this.db.prepare("SELECT COUNT(*) AS n FROM people WHERE is_admin = 1").first<{ n: number }>())?.n ?? 0;
  }

  async insert(p: NewPerson) {
    const person = await this.db
      .prepare("INSERT INTO people (name, aliases, is_admin, telegram_id, telegram_chat_id) VALUES (?, ?, ?, ?, ?) RETURNING *")
      .bind(p.name.trim(), p.aliases ?? "", p.isAdmin ? 1 : 0, p.telegramId ?? null, p.chatId ?? null)
      .first<Person>();
    if (!person) throw new Error("No se pudo crear la persona");
    return person;
  }

  async update(id: number, fields: PersonUpdate) {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const key of PERSON_FIELDS) {
      if (key in fields) {
        sets.push(`${key} = ?`);
        values.push((fields as Record<string, unknown>)[key] ?? null);
      }
    }
    if (!sets.length) return;
    await this.db.prepare(`UPDATE people SET ${sets.join(", ")} WHERE id = ?`).bind(...values, id).run();
  }

  dueForReminder(hour: number) {
    return all<Person>(
      this.db
        .prepare("SELECT * FROM people WHERE active = 1 AND telegram_chat_id IS NOT NULL AND reminder_enabled = 1 AND reminder_hour = ?")
        .bind(hour),
    );
  }

  byIds(ids: number[]) {
    if (!ids.length) return Promise.resolve([] as Person[]);
    return all<Person>(this.db.prepare(`SELECT * FROM people WHERE active = 1 AND id IN (${placeholders(ids.length)})`).bind(...ids));
  }
}

export class D1BookRepo implements BookRepo {
  constructor(private db: DB) {}

  get(id: number) {
    return this.db.prepare("SELECT * FROM books WHERE id = ?").bind(id).first<Book>();
  }

  list() {
    return all<Book>(this.db.prepare("SELECT * FROM books ORDER BY kind DESC, name"));
  }

  visibleTo(personId: number) {
    return all<Book>(
      this.db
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

  async insert(b: { name: string; kind: Book["kind"]; ownerPersonId?: number; householdId?: number; currency?: string }) {
    const book = await this.db
      .prepare("INSERT INTO books (name, kind, owner_person_id, household_id, currency) VALUES (?, ?, ?, ?, ?) RETURNING *")
      .bind(b.name, b.kind, b.ownerPersonId ?? null, b.householdId ?? null, b.currency ?? "COP")
      .first<Book>();
    if (!book) throw new Error("No se pudo crear el libro");
    return book;
  }

  forHousehold(householdId: number) {
    return this.db.prepare("SELECT * FROM books WHERE household_id = ? AND kind = 'household'").bind(householdId).first<Book>();
  }

  personalOf(personId: number) {
    return this.db.prepare("SELECT * FROM books WHERE kind = 'personal' AND owner_person_id = ?").bind(personId).first<Book>();
  }
}

export class D1HouseholdRepo implements HouseholdRepo {
  constructor(private db: DB) {}

  list(opts?: { limit?: number; offset?: number }) {
    return all<Household>(this.db.prepare(`SELECT * FROM households ORDER BY name ${limitClause(opts)}`));
  }

  async count() {
    return (await this.db.prepare("SELECT COUNT(*) AS n FROM households").first<{ n: number }>())?.n ?? 0;
  }

  async insert(name: string) {
    const h = await this.db.prepare("INSERT INTO households (name) VALUES (?) RETURNING *").bind(name.trim()).first<Household>();
    if (!h) throw new Error("No se pudo crear el hogar");
    return h;
  }

  members(householdIds?: number[]) {
    if (householdIds && !householdIds.length) return Promise.resolve([]);
    const stmt = householdIds
      ? this.db.prepare(`SELECT * FROM household_members WHERE household_id IN (${placeholders(householdIds.length)})`).bind(...householdIds)
      : this.db.prepare("SELECT * FROM household_members");
    return all<{ household_id: number; person_id: number }>(stmt);
  }

  async addMember(householdId: number, personId: number) {
    await this.db.prepare("INSERT OR IGNORE INTO household_members (household_id, person_id) VALUES (?, ?)").bind(householdId, personId).run();
  }

  async removeMember(householdId: number, personId: number) {
    await this.db.prepare("DELETE FROM household_members WHERE household_id = ? AND person_id = ?").bind(householdId, personId).run();
  }
}
