/** Administración de categorías globales (spec 006). */
import { aliasConflict } from "../domain/categories";
import type { Category } from "../domain/types";
import type { Repos } from "./ports";

export interface CategoryInput {
  id?: number;
  name: string;
  kind: Category["kind"];
  emoji: string;
  aliases: string;
  active: boolean;
}

/** Crea o actualiza una categoría. Rechaza nombres vacíos o palabras clave repetidas en otra categoría (CAT-4). */
export async function saveCategory(repos: Repos, input: CategoryInput): Promise<{ ok: true } | { error: string }> {
  const name = input.name.trim().slice(0, 40);
  if (!name) return { error: "La categoría necesita un nombre" };
  const aliases = input.aliases
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
    .join(",")
    .slice(0, 500);
  const all = await repos.categories.list();
  if (all.some((c) => c.id !== input.id && c.name.toLowerCase() === name.toLowerCase())) {
    return { error: `Ya existe una categoría llamada "${name}"` };
  }
  const conflict = aliasConflict({ id: input.id, name, aliases }, all.filter((c) => c.active));
  if (conflict) return { error: `La palabra "${conflict.word}" ya activa la categoría "${conflict.category.name}"` };
  const data = { name, kind: input.kind, emoji: input.emoji.trim().slice(0, 8), aliases, active: input.active ? 1 : 0 };
  if (input.id) await repos.categories.update(input.id, data);
  else await repos.categories.insert(data);
  return { ok: true };
}
