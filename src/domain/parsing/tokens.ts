/** Tokenización y búsqueda de nombres de varias palabras (compartido por los lectores del chat). */
import { namesOf, norm } from "../text";

function cleanToken(t: string): string {
  return t.replace(/^[¿¡"'(]+|[?!"'),;:.]+$/g, "");
}

/** Palabras originales y normalizadas. "bancolombia/efectivo" -> dos palabras (pero "15/12" sigue siendo una fecha). */
export function tokenize(text: string): { original: string[]; tokens: string[] } {
  const original = text.trim().replace(/(\p{L})\/(\p{L})/gu, "$1 / $2").split(/\s+/).map(cleanToken).filter(Boolean);
  return { original, tokens: original.map((t) => norm(t)) };
}

export interface PhraseHit<T> {
  item: T;
  start: number;
  len: number;
}

/**
 * Busca nombres de varias palabras ("tarjeta bancolombia", "comida fuera") en los tokens libres.
 * Prefiere la coincidencia más larga y no reutiliza tokens.
 */
export function matchPhrases<T extends { name: string; aliases?: string }>(
  tokens: string[],
  used: Set<number>,
  items: T[],
): PhraseHit<T>[] {
  const candidates: Array<{ item: T; words: string[] }> = [];
  for (const item of items) {
    for (const n of namesOf(item)) candidates.push({ item, words: n.split(/\s+/).filter(Boolean) });
  }
  candidates.sort((a, b) => b.words.length - a.words.length);
  const hits: PhraseHit<T>[] = [];
  const taken = new Set(used);
  for (const { item, words } of candidates) {
    if (hits.some((h) => h.item === item)) continue;
    for (let i = 0; i + words.length <= tokens.length; i++) {
      let ok = true;
      for (let j = 0; j < words.length; j++) {
        if (taken.has(i + j) || tokens[i + j] !== words[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        hits.push({ item, start: i, len: words.length });
        for (let j = 0; j < words.length; j++) taken.add(i + j);
        break;
      }
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}
