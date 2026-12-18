/** Utilidades comunes de los repositorios D1. Todas las consultas usan parámetros (.bind). */
export type DB = D1Database;

export async function all<T>(stmt: D1PreparedStatement): Promise<T[]> {
  const r = await stmt.all<T>();
  return r.results ?? [];
}

export function placeholders(n: number): string {
  return Array.from({ length: n }, () => "?").join(",");
}

/** LIMIT/OFFSET seguros (enteros no negativos). */
export function limitClause(opts?: { limit?: number; offset?: number }): string {
  if (!opts?.limit) return "";
  const limit = Math.max(1, Math.floor(opts.limit));
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  return `LIMIT ${limit} OFFSET ${offset}`;
}

/**
 * Id aleatorio criptográficamente seguro. Alfabeto de 56 caracteres sin confundibles (0/O, 1/l/I).
 * Se descartan los bytes ≥ 224 (4 × 56) para que todos los caracteres sean igual de probables.
 */
export function randomId(len = 10): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let out = "";
  while (out.length < len) {
    const bytes = new Uint8Array(len * 2);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit && out.length < len) out += alphabet[b % alphabet.length];
    }
  }
  return out;
}

export async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
