/** Contexto de una persona: lo que puede ver y usar. Base de todos los permisos (LIB-1). */
import { rankCategories } from "../domain/categories";
import { addDays } from "../domain/dates";
import { activeCategories, type Account, type Book, type Category, type Person, type PersonContext } from "../domain/types";
import type { AiExtractor, Clock, Repos } from "./ports";

/** Dependencias de los casos de uso (inyectadas desde src/index.ts). */
export interface AppDeps {
  repos: Repos;
  ai: AiExtractor;
  clock: Clock;
}

export async function loadContext(repos: Repos, person: Person): Promise<PersonContext> {
  const books = await repos.books.visibleTo(person.id);
  const householdIds = books.filter((b) => b.kind === "household").map((b) => b.household_id!);
  const [accounts, categories, members] = await Promise.all([
    repos.accounts.listByBooks(books.map((b) => b.id)),
    repos.categories.list(),
    repos.households.members(householdIds),
  ]);
  const memberIds = Array.from(new Set([person.id, ...members.map((m) => m.person_id)]));
  const people = await repos.people.byIds(memberIds);
  const householdMembers: Record<number, number[]> = {};
  for (const b of books) {
    if (b.kind === "household") {
      householdMembers[b.id] = members.filter((m) => m.household_id === b.household_id).map((m) => m.person_id);
    }
  }
  return { person, books, accounts, categories, people, householdMembers };
}

/* ───────────── Permisos (se usan en el bot y en la web) ───────────── */

export function canUseBook(ctx: PersonContext, bookId: number | null | undefined): Book | undefined {
  return ctx.books.find((b) => b.id === bookId);
}

export function canUseAccount(ctx: PersonContext, accountId: unknown): Account | undefined {
  const id = Number(accountId);
  return Number.isSafeInteger(id) ? ctx.accounts.find((a) => a.id === id) : undefined;
}

export function defaultBook(ctx: PersonContext): Book | undefined {
  return ctx.books.find((b) => b.id === ctx.person.default_book_id) ?? ctx.books[0];
}

/** Categorías activas de un tipo, ordenadas por uso en el libro durante los últimos 90 días (CAT-3). */
export async function rankedCategories(
  deps: Pick<AppDeps, "repos" | "clock">,
  ctx: PersonContext,
  bookId: number,
  kind: Category["kind"],
): Promise<Category[]> {
  const usage = await deps.repos.categories.usage(bookId, addDays(deps.clock.today(), -90));
  return rankCategories(activeCategories(ctx, kind), usage);
}
