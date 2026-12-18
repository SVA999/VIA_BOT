/** Resúmenes por periodo, saldos, movimientos filtrados y reporte anual (specs 007 y 008). */
import { clampPage } from "../domain/pagination";
import { summarize, yearReport, type Summary, type YearReport } from "../domain/summary";
import type { Book, Page, PersonContext, Transaction } from "../domain/types";
import type { Repos, TxFilter, TxTotals } from "./ports";

export async function periodSummary(
  repos: Repos,
  ctx: PersonContext,
  book: Book,
  from: string,
  to: string,
): Promise<{ txs: Transaction[]; summary: Summary }> {
  const txs = await repos.tx.list({ bookIds: [book.id], from, to });
  return { txs, summary: summarize(txs, ctx.categories, ctx.people, book.currency, ctx.accounts) };
}

export async function yearReportFor(repos: Repos, ctx: PersonContext, book: Book, year: number): Promise<YearReport> {
  const txs = await repos.tx.list({ bookIds: [book.id], from: `${year}-01-01`, to: `${year}-12-31` });
  const accounts = ctx.accounts.filter((a) => a.book_id === book.id);
  return yearReport(txs, year, ctx.categories, accounts, ctx.people, book.currency);
}

/** Movimientos filtrados y paginados + totales sobre TODOS los resultados (MOV-2, PAG-4). */
export async function filteredMovements(
  repos: Repos,
  filter: TxFilter,
  opts: { page?: unknown; pageSize: number },
): Promise<{ page: Page<Transaction>; totals: TxTotals }> {
  const totals = await repos.tx.totals(filter);
  const { page, pages, offset } = clampPage(opts.page, totals.count, opts.pageSize);
  const items = await repos.tx.list(filter, { limit: opts.pageSize, offset });
  return { page: { items, total: totals.count, page, pages, pageSize: opts.pageSize }, totals };
}
