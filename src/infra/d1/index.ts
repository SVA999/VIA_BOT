/** Crea todos los repositorios D1. Solo lo usa el punto de composición (src/index.ts) y las pruebas. */
import type { Repos } from "../../services/ports";
import type { DB } from "./client";
import { D1AccountRepo } from "./accounts";
import { D1CategoryRepo } from "./categories";
import { D1BookRepo, D1HouseholdRepo, D1PeopleRepo } from "./people";
import { D1ActivityRepo, D1AuthRepo, D1DraftRepo } from "./sessions";
import { D1ScheduleRepo } from "./schedules";
import { D1TransactionRepo } from "./transactions";

export function createRepos(db: DB): Repos {
  return {
    people: new D1PeopleRepo(db),
    books: new D1BookRepo(db),
    households: new D1HouseholdRepo(db),
    accounts: new D1AccountRepo(db),
    categories: new D1CategoryRepo(db),
    tx: new D1TransactionRepo(db),
    drafts: new D1DraftRepo(db),
    auth: new D1AuthRepo(db),
    activity: new D1ActivityRepo(db),
    schedules: new D1ScheduleRepo(db),
  };
}
