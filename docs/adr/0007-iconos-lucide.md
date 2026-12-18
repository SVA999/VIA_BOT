# ADR-0007 — Íconos Lucide en la interfaz; emojis solo donde son contenido

- **Estado**: aceptada (implementada en la iteración 2)
- **Fecha**: 2026-12-18

## Contexto
Los emojis se ven distinto en cada celular, no se pueden colorear y lectores de pantalla los leen en voz alta ("cara sonriente...").

## Decisión
- Interfaz web: íconos de **Lucide** (licencia ISC), tomados del paquete `lucide-static` y empaquetados en un **sprite SVG**
  (`public/icons.svg`) generado por `scripts/build-icons.mjs` con solo los íconos usados. Se usan con `<svg><use href="/icons.svg#nombre"/></svg>`,
  heredan el color del texto y llevan `aria-hidden` (el significado lo da el texto al lado).
- Emojis permitidos: mensajes de Telegram (el chat no tiene íconos) y la identidad visual de cada categoría (el admin la elige).

## Consecuencias
- (+) Íconos consistentes, nítidos, accesibles y livianos (un solo archivo en caché).
- (+) Sin descargas manuales: el sprite se regenera con un comando.
- (−) Una dependencia de desarrollo más (`lucide-static`); no llega al navegador más que lo usado.
