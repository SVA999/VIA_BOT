/** Reglas de arquitectura verificadas automáticamente (spec 010). */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) ? [p] : [];
  });
}

const all = files(SRC).map((p) => ({ path: relative(SRC, p).split(sep).join("/"), text: readFileSync(p, "utf8") }));
const importsOf = (text: string) => Array.from(text.matchAll(/^\s*(?:import|export)[^"']*from\s+["']([^"']+)["']/gm)).map((m) => m[1]);
/** Resuelve un import relativo a una ruta dentro de src/ ("domain/money", "infra/d1/…"). */
const resolve = (file: string, spec: string) => {
  if (!spec.startsWith(".")) return spec;
  const parts = file.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
};

describe("arquitectura por capas", () => {
  it("la prueba de verdad revisa el código (no pasa en vacío)", () => {
    expect(all.length).toBeGreaterThan(40);
    expect(all.some((f) => f.path === "domain/parsing/quick.ts")).toBe(true);
  });

  it("ARQ-1: domain/ no depende de nada fuera de domain/ (solo zod como librería pura)", () => {
    const bad = all
      .filter((f) => f.path.startsWith("domain/"))
      .flatMap((f) => importsOf(f.text).map((i) => ({ f: f.path, i: resolve(f.path, i) })))
      .filter(({ i }) => !(i.startsWith("domain/") || i === "zod"));
    expect(bad).toEqual([]);
  });

  it("ARQ-2: bot/ y web/ no tocan la base de datos (ni infra/d1 ni SQL)", () => {
    const ui = all.filter((f) => f.path.startsWith("bot/") || f.path.startsWith("web/"));
    const imports = ui.flatMap((f) => importsOf(f.text).map((i) => ({ f: f.path, i: resolve(f.path, i) }))).filter(({ i }) => i.startsWith("infra/d1"));
    const sql = ui.filter((f) => /\.prepare\(|\bSELECT\s|\bINSERT\s+INTO\b|\bUPDATE\s+\w+\s+SET\b/.test(f.text)).map((f) => f.path);
    expect(imports).toEqual([]);
    expect(sql).toEqual([]);
  });

  it("services/ no depende de las interfaces (bot, web) ni de la infraestructura concreta", () => {
    const bad = all
      .filter((f) => f.path.startsWith("services/"))
      .flatMap((f) => importsOf(f.text).map((i) => ({ f: f.path, i: resolve(f.path, i) })))
      .filter(({ i }) => i.startsWith("bot/") || i.startsWith("web/") || i.startsWith("infra/"));
    expect(bad).toEqual([]);
  });

  it("infra/ implementa los puertos: del proyecto solo importa domain/, services/ports y env (inversión de dependencias)", () => {
    const allowed = (i: string) => i.startsWith("domain/") || i.startsWith("infra/") || i === "services/ports" || i === "env";
    const bad = all
      .filter((f) => f.path.startsWith("infra/"))
      .flatMap((f) => importsOf(f.text).filter((i) => i.startsWith(".")).map((i) => ({ f: f.path, i: resolve(f.path, i) })))
      .filter(({ i }) => !allowed(i));
    expect(bad).toEqual([]);
  });

  it("ARQ-6: solo index.ts arma las implementaciones concretas (createRepos / createAiExtractor)", () => {
    const users = all.filter((f) => /\bcreateRepos\(|\bcreateAiExtractor\(/.test(f.text) && !f.path.startsWith("infra/")).map((f) => f.path);
    expect(users).toEqual(["index.ts"]);
  });

  it("ARQ-3: ningún archivo pasa de ~300 líneas", () => {
    const long = all.map((f) => ({ f: f.path, lines: f.text.split("\n").length })).filter((x) => x.lines > 300);
    expect(long).toEqual([]);
  });
});
