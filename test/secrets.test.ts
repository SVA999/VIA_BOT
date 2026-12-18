/**
 * POR-7: el repositorio es público. Ningún archivo versionado puede contener secretos.
 * Revisa los archivos que git versiona (o versionaría): tokens de Telegram, claves de Anthropic y de Google.
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const PATTERNS: Array<[string, RegExp]> = [
  ["token de Telegram", /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ["clave de Anthropic", /sk-ant-[A-Za-z0-9_-]{20,}/],
  ["clave de Google", /AIza[0-9A-Za-z_-]{35}/],
  ["clave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

function trackedFiles(): string[] {
  try {
    const out = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" });
    return out.split("\n").filter((f) => f && !f.endsWith("package-lock.json") && !/\.(png|jpe?g|gif|ico|woff2?)$/.test(f));
  } catch {
    return []; // sin git (p. ej. un zip): no hay qué revisar
  }
}

describe("sin secretos en el repositorio (POR-7)", () => {
  it("ningún archivo versionado contiene tokens ni claves", () => {
    const hits: string[] = [];
    for (const file of trackedFiles()) {
      let text = "";
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      for (const [name, re] of PATTERNS) if (re.test(text)) hits.push(`${file}: ${name}`);
    }
    expect(hits).toEqual([]);
  });

  it(".dev.vars (con claves reales) está ignorado por git", () => {
    const ignored = execSync("git check-ignore .dev.vars", { encoding: "utf8" }).trim();
    expect(ignored).toBe(".dev.vars");
  });
});
