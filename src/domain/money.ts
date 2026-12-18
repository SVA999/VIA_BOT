/**
 * Dinero en unidades menores (centavos). $45.000 COP = 4_500_000.
 */

const SYMBOL: Record<string, string> = { COP: "$", USD: "US$", EUR: "€" };

/** Tope de seguridad: ningún monto puede superar 100 mil millones (evita errores de digitación y desbordes). */
export const MAX_MINOR = 100_000_000_000 * 100;

export function isValidAmount(minor: number): boolean {
  return Number.isSafeInteger(minor) && minor > 0 && minor <= MAX_MINOR;
}

export function toMinor(major: number): number {
  return Math.round(major * 100);
}

export function toMajor(minor: number): number {
  return minor / 100;
}

/** 4_500_000 COP -> "$45.000" ; 12_345 USD -> "US$123,45" */
export function formatMoney(minor: number, currency = "COP", opts: { sign?: boolean } = {}): string {
  const major = Math.abs(minor) / 100;
  const decimals = currency === "COP" ? (Number.isInteger(major) ? 0 : 2) : 2;
  const [int, dec] = major.toFixed(decimals).split(".");
  const intFmt = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const body = dec ? `${intFmt},${dec}` : intFmt;
  const sym = SYMBOL[currency] ?? `${currency} `;
  const sign = minor < 0 ? "-" : opts.sign && minor > 0 ? "+" : "";
  return `${sign}${sym}${body}`;
}

/** Versión corta para gráficas: $1,2M · $450k · $8.500 */
export function formatShort(minor: number, currency = "COP"): string {
  const major = Math.abs(minor) / 100;
  const sym = SYMBOL[currency] ?? "";
  const sign = minor < 0 ? "-" : "";
  if (major >= 1_000_000) return `${sign}${sym}${(major / 1_000_000).toFixed(1).replace(".", ",").replace(",0", "")}M`;
  if (major >= 10_000) return `${sign}${sym}${Math.round(major / 1000)}k`;
  return formatMoney(minor, currency);
}

const MULTIPLIERS: Array<[RegExp, number]> = [
  [/^(millones|millon|millón|palos|palo|m)$/, 1_000_000],
  [/^(mil|k|lucas|luca|barras|barra)$/, 1_000],
];

/**
 * Convierte un número escrito por una persona en Colombia a unidades menores.
 * Acepta: 45000, 45.000, 45,000, $45.000, 45mil, 45 mil, 45k, 1.5M, 1,5 millones, 2 palos, 12.50 (USD)
 * Devuelve null si no es un monto.
 */
export function parseAmountToken(token: string, nextToken?: string): { minor: number; usedNext: boolean } | null {
  let t = token.toLowerCase().replace(/^\$|^cop|^us\$/, "").replace(/\$$/, "");
  if (!t) return null;

  // sufijo pegado: 45mil, 45k, 1.5m, 2palos
  const m = t.match(/^(\d+(?:[.,]\d+)*)(mil|k|lucas|luca|millones|millon|millón|m|palos|palo)$/);
  let numPart = t;
  let mult = 1;
  let usedNext = false;
  if (m) {
    numPart = m[1];
    mult = m[2] === "mil" || m[2] === "k" || m[2].startsWith("luca") ? 1_000 : 1_000_000;
  } else if (!/^\d+(?:[.,]\d+)*$/.test(t)) {
    return null;
  } else if (nextToken) {
    const n = nextToken.toLowerCase();
    for (const [re, value] of MULTIPLIERS) {
      if (re.test(n) && n !== "m") {
        mult = value;
        usedNext = true;
        break;
      }
    }
  }

  const value = parseLocaleNumber(numPart, mult > 1);
  if (value === null || !isFinite(value) || value <= 0) return null;
  const minor = Math.round(value * mult * 100);
  if (!isValidAmount(minor)) return null;
  return { minor, usedNext };
}

/**
 * "45.000" -> 45000 ; "1.234.567" -> 1234567 ; "12,50" -> 12.5 ; "1.5" (con multiplicador) -> 1.5
 * Regla: un separador seguido de exactamente 3 dígitos es de miles (salvo que haya multiplicador).
 */
export function parseLocaleNumber(s: string, hasMultiplier = false): number | null {
  if (!/^\d+(?:[.,]\d+)*$/.test(s)) return null;
  const parts = s.split(/[.,]/);
  if (parts.length === 1) return Number(parts[0]);
  const seps = s.replace(/\d/g, "");
  const last = parts[parts.length - 1];

  if (hasMultiplier && parts.length === 2) {
    return Number(`${parts[0]}.${last}`); // 1.5 mil, 1,5 millones
  }
  if (parts.length === 2 && last.length !== 3) {
    return Number(`${parts[0]}.${last}`); // decimal: 12,50 / 12.5
  }
  // varios separadores: si el último es distinto a los anteriores y no tiene 3 dígitos -> decimal
  const lastSep = seps[seps.length - 1];
  const allSame = seps.split("").every((c) => c === lastSep);
  if (!allSame && last.length !== 3) {
    const intPart = parts.slice(0, -1).join("");
    return Number(`${intPart}.${last}`);
  }
  if (parts.slice(1).every((p) => p.length === 3)) return Number(parts.join(""));
  return null;
}
