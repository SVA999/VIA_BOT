/** minúsculas y sin tildes: "Mamá" -> "mama" */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

export function splitAliases(aliases: string): string[] {
  return aliases
    .split(",")
    .map((a) => norm(a))
    .filter((a) => a.length > 0);
}

/** Nombres con los que se puede reconocer algo: su nombre + alias. */
export function namesOf(item: { name: string; aliases?: string }): string[] {
  const names = [norm(item.name), ...splitAliases(item.aliases ?? "")];
  return Array.from(new Set(names.filter(Boolean)));
}

/** Escapa texto para parse_mode HTML de Telegram y para HTML en general. */
export function esc(s: string | number | null | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Busca un elemento por nombre exacto/alias normalizado, luego por "empieza con". */
export function findByName<T extends { name: string; aliases?: string }>(
  items: T[],
  query: string | null | undefined,
): T | undefined {
  if (!query) return undefined;
  const q = norm(query);
  if (!q) return undefined;
  const exact = items.find((it) => namesOf(it).includes(q));
  if (exact) return exact;
  return items.find((it) => namesOf(it).some((n) => n.startsWith(q) || q.startsWith(n)));
}
