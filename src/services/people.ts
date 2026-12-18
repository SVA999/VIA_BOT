/** Personas, hogares, invitaciones y acceso (spec 002, ADR-0006). */
import { norm } from "../domain/text";
import type { Household, Person } from "../domain/types";
import type { NewPerson, Repos } from "./ports";

/** Crea una persona con su libro personal (privado) y una cuenta de Efectivo. */
export async function createPerson(repos: Repos, p: NewPerson): Promise<Person> {
  const person = await repos.people.insert(p);
  const book = await repos.books.insert({ name: `Personal ${person.name}`, kind: "personal", ownerPersonId: person.id });
  await repos.accounts.insert({ bookId: book.id, name: "Efectivo", kind: "cash", aliases: "efectivo,cash,billete,plata", isDefault: true });
  await repos.people.update(person.id, { default_book_id: book.id });
  return { ...person, default_book_id: book.id };
}

/** Crea un hogar con su libro compartido y una cuenta de Efectivo. */
export async function createHousehold(repos: Repos, name: string): Promise<Household> {
  const household = await repos.households.insert(name);
  const book = await repos.books.insert({ name: household.name, kind: "household", householdId: household.id });
  await repos.accounts.insert({ bookId: book.id, name: "Efectivo", kind: "cash", aliases: "efectivo,cash,billete,plata", isDefault: true });
  return household;
}

/** Agrega a un hogar. Si no es admin, sus gastos pasan a guardarse por defecto en el hogar. */
export async function addToHousehold(repos: Repos, householdId: number, personId: number): Promise<void> {
  await repos.households.addMember(householdId, personId);
  const [person, book] = await Promise.all([repos.people.get(personId), repos.books.forHousehold(householdId)]);
  if (person && book && !person.is_admin) await repos.people.update(personId, { default_book_id: book.id });
}

/** Quita de un hogar (sus registros se conservan). Si ese era su libro por defecto, vuelve al personal. */
export async function removeFromHousehold(repos: Repos, householdId: number, personId: number): Promise<void> {
  await repos.households.removeMember(householdId, personId);
  const [person, book, personal] = await Promise.all([
    repos.people.get(personId),
    repos.books.forHousehold(householdId),
    repos.books.personalOf(personId),
  ]);
  if (person && book && personal && person.default_book_id === book.id) {
    await repos.people.update(personId, { default_book_id: personal.id });
  }
}

export type StartResult =
  | { kind: "existing"; person: Person }
  | { kind: "admin-created"; person: Person }
  | { kind: "admin-exists" }
  | { kind: "joined"; person: Person }
  | { kind: "invalid-invite" }
  | { kind: "unknown" };

/** /start: primera vez del admin (con el código de instalación) o aceptar una invitación. */
export async function startChat(
  repos: Repos,
  from: { telegramId: number; chatId: number; firstName: string },
  code: string,
  setupCode: string,
): Promise<StartResult> {
  const existing = await repos.people.byTelegram(from.telegramId);
  if (existing) return { kind: "existing", person: existing };

  if (code && setupCode.length >= 8 && code === setupCode) {
    if ((await repos.people.countAdmins()) > 0) return { kind: "admin-exists" };
    const person = await createPerson(repos, { name: from.firstName, isAdmin: true, telegramId: from.telegramId, chatId: from.chatId });
    return { kind: "admin-created", person };
  }
  if (code) {
    const personId = await repos.auth.useInvite(code);
    if (!personId) return { kind: "invalid-invite" };
    await repos.people.update(personId, { telegram_id: from.telegramId, telegram_chat_id: from.chatId });
    const person = await repos.people.byTelegram(from.telegramId);
    return person ? { kind: "joined", person } : { kind: "invalid-invite" };
  }
  return { kind: "unknown" };
}

/** Invitación desde el chat o el panel: crea a la persona si no existe y, si se pide, la agrega al hogar. */
export async function invitePerson(
  repos: Repos,
  name: string,
  opts: { householdId?: number | null; aliases?: string } = {},
): Promise<{ person: Person; code: string; alreadyConnected: boolean; household: Household | null }> {
  const people = await repos.people.list();
  let person = people.find((p) => norm(p.name) === norm(name));
  if (person?.telegram_id) return { person, code: "", alreadyConnected: true, household: null };
  if (!person) person = await createPerson(repos, { name, aliases: opts.aliases });
  let household: Household | null = null;
  if (opts.householdId) {
    household = (await repos.households.list()).find((h) => h.id === opts.householdId) ?? null;
    if (household) await addToHousehold(repos, household.id, person.id);
  }
  const code = await repos.auth.createInvite(person.id);
  return { person, code, alreadyConnected: false, household };
}
