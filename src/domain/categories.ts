/** Orden automático de categorías por uso (ADR-0005, CAT-3). */
import { namesOf } from "./text";
import type { Category } from "./types";

/**
 * Ordena por uso (más usadas primero) y luego alfabéticamente.
 * `usage` = id de categoría -> cantidad de movimientos recientes en el libro.
 */
export function rankCategories(categories: Category[], usage: Map<number, number>): Category[] {
  return [...categories].sort((a, b) => {
    const diff = (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0);
    return diff !== 0 ? diff : a.name.localeCompare(b.name, "es");
  });
}

/**
 * Palabras clave repetidas entre categorías (CAT-4).
 * Devuelve la palabra en conflicto y la categoría que ya la usa, o null.
 */
export function aliasConflict(
  candidate: { id?: number; name: string; aliases: string },
  categories: Category[],
): { word: string; category: Category } | null {
  const mine = namesOf(candidate);
  for (const c of categories) {
    if (c.id === candidate.id) continue;
    const theirs = new Set(namesOf(c));
    const word = mine.find((w) => theirs.has(w));
    if (word) return { word, category: c };
  }
  return null;
}
