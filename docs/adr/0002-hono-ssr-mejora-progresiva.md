# ADR-0002 — Panel con Hono JSX (SSR) + mejora progresiva, sin framework SPA

- **Estado**: aceptada
- **Fecha**: 2026-12-18

## Contexto
El panel lo usan personas no técnicas, casi siempre desde el celular y a veces con datos móviles lentos.
Necesita: menú hamburguesa, formularios que cambian según el tipo de movimiento, animaciones simples y botones flotantes.
Se evaluó si conviene migrar a un framework de interfaz.

## Opciones
1. **Mantener Hono JSX con renderizado en el servidor + un JS pequeño de mejora progresiva** servido como archivo estático.
2. React / Next.js (SPA o SSR híbrido) — ecosistema grande, pero requiere build complejo, adaptador para Workers (OpenNext) y envía mucho JS al celular.
3. SvelteKit / Astro con adaptador de Cloudflare — buen rendimiento, pero implica reescribir el panel y agregar una segunda forma de servir páginas.
4. HTMX — interacciones parciales sin escribir JS; útil, pero las necesidades actuales se cubren con <5 KB de JS propio.

## Decisión
Opción 1. Hono ya *es* el framework web; lo que se agrega es una capa de presentación ordenada:
- Componentes JSX pequeños y reutilizables (`web/components/`).
- CSS con *design tokens* (variables) en `public/app.css`, mobile first.
- `public/app.js` (JS moderno sin dependencias, <5 KB) solo para mejoras: menú, mostrar/ocultar campos, confirmaciones, avisos.
  **Todo funciona sin JS** (los formularios son HTML estándar).
- Archivos estáticos con *Workers Static Assets* (caché del navegador, sin CDN externos).

## Consecuencias
- (+) Páginas rápidas en celulares de gama baja; cero hidratación.
- (+) CSP estricta posible (`script-src 'self'`), sin `unsafe-inline`.
- (+) Un solo lenguaje de plantillas, fácil de leer en un portafolio.
- (−) Interacciones muy ricas (arrastrar, gráficos interactivos) costarían más; si aparecen, se reevalúa con HTMX o islas.
