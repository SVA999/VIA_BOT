// Genera public/icons.svg: un sprite con SOLO los íconos Lucide que usa la interfaz (ADR-0007).
// Uso: npm run icons   (después de agregar un nombre a la lista)
// Lucide: https://lucide.dev · licencia ISC (ver public/icons.svg y README).
import { readFileSync, writeFileSync } from "node:fs";

export const ICONS = [
  "menu", "x", "plus", "layout-dashboard", "arrow-left-right", "chart-column", "landmark", "hand-coins", "settings",
  "log-out", "chevron-left", "chevron-right", "chevron-down", "sliders-horizontal", "search", "download", "pencil",
  "trash-2", "wallet", "arrow-down-left", "arrow-up-right", "scale", "check", "triangle-alert", "info", "circle-check",
  "users", "house", "user", "tag", "credit-card", "calendar", "piggy-bank", "undo-2", "receipt", "trending-up",
  "trending-down", "inbox", "circle-help", "filter-x", "banknote", "link", "eye", "repeat", "pause", "play",
];

const symbols = ICONS.map((name) => {
  const svg = readFileSync(new URL(`../node_modules/lucide-static/icons/${name}.svg`, import.meta.url), "utf8");
  const inner = svg
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^[\s\S]*?<svg[^>]*>/, "")
    .replace(/<\/svg>\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return `<symbol id="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</symbol>`;
});

const sprite = `<!-- Íconos de Lucide (https://lucide.dev), licencia ISC. Generado por scripts/build-icons.mjs: no editar a mano. -->
<svg xmlns="http://www.w3.org/2000/svg">
${symbols.join("\n")}
</svg>
`;
writeFileSync(new URL("../public/icons.svg", import.meta.url), sprite);
console.log(`public/icons.svg: ${ICONS.length} íconos`);
