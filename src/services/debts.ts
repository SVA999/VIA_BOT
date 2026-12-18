/** Deudas (spec 003) y préstamos dados (spec 004). */
import { norm } from "../domain/text";
import { clampPage } from "../domain/pagination";
import { debtProgress, type DebtProgress } from "../domain/summary";
import { isLiability, isSpendable, type Account, type Book, type DebtRow, type Page, type PersonContext } from "../domain/types";
import { debtAliases } from "./record";
import type { Repos } from "./ports";

export type DebtView = DebtRow & { progress: DebtProgress };

const withProgress = (r: DebtRow): DebtView => ({ ...r, progress: debtProgress(r) });

/** Lista paginada de deudas o préstamos de los libros de la persona (DEU-4, PRE-5). */
export async function listDebts(
  repos: Repos,
  ctx: PersonContext,
  which: "debt" | "loan",
  opts: { closed?: boolean; page?: unknown; pageSize: number },
): Promise<Page<DebtView>> {
  const bookIds = ctx.books.map((b) => b.id);
  const total = await repos.accounts.countDebts(bookIds, which, opts.closed);
  const { page, pages, offset } = clampPage(opts.page, total, opts.pageSize);
  const rows = await repos.accounts.debts(bookIds, which, { closed: opts.closed, limit: opts.pageSize, offset });
  return { items: rows.map(withProgress), total, page, pages, pageSize: opts.pageSize };
}

/** Totales (en COP) de lo que se debe o lo que le deben a la persona. */
export async function debtTotals(repos: Repos, ctx: PersonContext, which: "debt" | "loan") {
  const rows = (await repos.accounts.debts(ctx.books.map((b) => b.id), which)).map(withProgress);
  const cop = rows.filter((r) => r.currency === "COP");
  return {
    count: rows.length,
    remaining: cop.reduce((s, r) => s + r.progress.remaining, 0),
    installments: cop.filter((r) => r.progress.remaining > 0).reduce((s, r) => s + (r.installment ?? 0), 0),
    oldest: [...cop].filter((r) => r.progress.remaining > 0).sort((a, b) => (a.last_on ?? "").localeCompare(b.last_on ?? ""))[0] ?? null,
    rows,
  };
}

/** Estado de una deuda o préstamo concreto (para el mensaje "Te falta $X"). */
export async function debtStatus(repos: Repos, account: Account): Promise<DebtView | null> {
  const which = account.kind === "receivable" ? "loan" : "debt";
  const rows = await repos.accounts.debts([account.book_id], which, { closed: !account.active });
  const row = rows.find((r) => r.id === account.id);
  return row ? withProgress(row) : null;
}

export interface NewDebt {
  book: Book;
  name: string;
  counterparty?: string;
  kind: "debt" | "credit";
  principal: number;
  /** lo que se debe hoy (si ya se abonó parte); por defecto el monto original */
  pending?: number | null;
  installment?: number | null;
}

/** Registra una deuda existente (DEU, /deuda). Valida que lo pendiente no supere el original. */
export async function createDebt(repos: Repos, d: NewDebt): Promise<Account | { error: string }> {
  const pending = d.pending ?? d.principal;
  if (!d.name.trim()) return { error: "Falta el nombre de la deuda" };
  if (pending > d.principal) return { error: "Lo que debes no puede ser más que el monto original" };
  const name = d.name.trim().slice(0, 60);
  const counterparty = (d.counterparty ?? "").trim().slice(0, 60);
  return repos.accounts.insert({
    bookId: d.book.id, name, kind: d.kind, currency: d.book.currency, opening: -pending,
    principal: d.principal, installment: d.installment ?? null, counterparty, aliases: debtAliases(name, counterparty),
  });
}

export async function updateDebt(
  repos: Repos,
  account: Account,
  f: { name: string; counterparty: string; principal: number | null; installment: number | null; notes: string; closed: boolean },
) {
  const name = f.name.trim().slice(0, 60) || account.name;
  await repos.accounts.update(account.id, {
    name, counterparty: f.counterparty.slice(0, 60), aliases: debtAliases(name, f.counterparty),
    principal: f.principal, installment: f.installment, notes: f.notes.slice(0, 300), active: f.closed ? 0 : 1,
  });
}

export type DebtAction = "abono" | "recibir" | "pago" | "prestar";

/**
 * Mueve plata entre una cuenta con plata y una deuda/préstamo del mismo libro.
 * abono: plata -> deuda · recibir: deuda -> plata · pago (me pagaron): préstamo -> plata · prestar: plata -> préstamo
 */
export async function moveDebt(
  repos: Repos,
  ctx: PersonContext,
  p: { debt: Account; money: Account; action: DebtAction; amount: number; date: string; source: "web" | "command" },
): Promise<{ id: number; description: string } | { error: string }> {
  const { debt, money } = p;
  if (!isSpendable(money) || money.book_id !== debt.book_id || money.id === debt.id) {
    return { error: "La cuenta debe ser una cuenta con plata del mismo libro" };
  }
  const moves: Record<DebtAction, { from: Account; to: Account; desc: string; allowed: boolean }> = {
    abono: { from: money, to: debt, desc: `Abono ${debt.name}`, allowed: isLiability(debt) },
    recibir: { from: debt, to: money, desc: `Préstamo de ${debt.name}`, allowed: debt.kind === "debt" },
    pago: { from: debt, to: money, desc: `${debt.name} pagó`, allowed: debt.kind === "receivable" },
    prestar: { from: money, to: debt, desc: `Préstamo a ${debt.name}`, allowed: debt.kind === "receivable" },
  };
  const m = moves[p.action];
  if (!m?.allowed) return { error: "Acción no válida para esta cuenta" };
  const id = await repos.tx.insert(
    {
      type: "transfer", amount: p.amount, currency: debt.currency, description: m.desc, bookId: debt.book_id, categoryId: null,
      accountId: m.from.id, toAccountId: m.to.id, personId: ctx.person.id, date: p.date, source: p.source,
    },
    ctx.person.id,
  );
  return { id, description: m.desc };
}

/** Préstamo nuevo desde el panel: reutiliza la cuenta "me deben" de esa persona en ese libro si existe. */
export async function lend(
  repos: Repos,
  ctx: PersonContext,
  p: { from: Account; who: string; amount: number; date: string },
): Promise<{ loan: Account } | { error: string }> {
  if (!isSpendable(p.from)) return { error: "La cuenta de origen debe tener plata" };
  const who = p.who.trim().slice(0, 60);
  if (!who) return { error: "¿A quién le prestaste?" };
  const loan =
    ctx.accounts.find((a) => a.book_id === p.from.book_id && a.kind === "receivable" && norm(a.name) === norm(who)) ??
    (await repos.accounts.insert({ bookId: p.from.book_id, name: who, kind: "receivable", counterparty: who, currency: p.from.currency, aliases: debtAliases(who, who) }));
  const r = await moveDebt(repos, ctx, { debt: loan, money: p.from, action: "prestar", amount: p.amount, date: p.date, source: "web" });
  return "error" in r ? r : { loan };
}
