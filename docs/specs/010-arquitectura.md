# 010 — Refactor por capas (sin cambiar comportamiento)

- Estado: implementada (iteración 2)
- Relacionado: `docs/architecture.md`

## Objetivo
Que el código muestre separación de responsabilidades clara y sea fácil de probar y extender (p. ej. agregar WhatsApp).
Hoy `bot/handlers.ts` (~900 líneas), `web/app.tsx` (~600) y `db.ts` (~560) mezclan interfaz, reglas de negocio y SQL.

## Estructura objetivo

```
src/
  domain/              # puro, sin I/O
    types.ts  money.ts  dates.ts  text.ts
    parsing/quick.ts  parsing/debts.ts  parsing/ai-schema.ts
    summary.ts         # summarize(), debtProgress(), compare
  services/            # casos de uso; reciben repositorios por parámetro (inyección de dependencias)
    ports.ts           # interfaces: TransactionRepo, AccountRepo, PeopleRepo, Notifier, AiExtractor…
    record.ts          # registrar desde texto/foto, guardar borrador, materializar deuda nueva
    debts.ts  loans.ts  balances.ts  reports.ts  reminders.ts  access.ts (invitaciones, sesiones)
  infra/
    d1/                # una clase por repositorio (SQL solo aquí)
    telegram.ts        # cliente Telegram (Notifier)
    ai/claude.ts  ai/gemini.ts
  bot/
    router.ts          # mensaje/botón -> comando
    commands/*.ts      # un archivo por comando (hoy, mes, deudas, prestamos, saldo, invitar…)
    callbacks.ts  cards.ts  texts.ts
  web/
    routes/*.tsx       # resumen, movimientos, reportes, deudas, prestamos, admin, auth
    components/*.tsx   # Layout, Nav, Fab, Card, Money, Progress, Pagination, Filters, Toast, EmptyState, Icon
    middleware.ts      # seguridad, sesión, CSP
    forms.ts           # validación/parsing de formularios
  index.ts             # composición: crea repositorios y los inyecta (composition root)
public/                # app.css, app.js, icons.svg
```

## Criterios de aceptación
- **ARQ-1** `src/domain/**` no importa nada fuera de `src/domain/` (verificado por una prueba que revisa los `import`).
- **ARQ-2** `src/bot/**` y `src/web/**` no contienen SQL ni importan `src/infra/d1/**`.
- **ARQ-3** Ningún archivo de `src/` supera ~300 líneas.
- **ARQ-4** Los servicios principales (registrar, abonar, prestar, ajustar, reportes) tienen pruebas contra una base **SQLite en memoria** con el esquema real
  (adaptador de pruebas sobre `node:sqlite` que imita la API de D1). Se prefirió a repositorios falsos porque prueba también el SQL, y no requiere mantener dobles de cada repositorio.
- **ARQ-5** Comportamiento del **chat** idéntico: las verificaciones de chat de la simulación de la iteración 1 pasan sin cambiar sus expectativas
  (salvo los cambios pedidos por otras specs: `/deudas` sin préstamos, categorías globales). El panel web se reconstruye directamente sobre las capas nuevas (spec 005),
  así que sus verificaciones se reescriben.
- **ARQ-6** `index.ts` es el único lugar que conoce las implementaciones concretas (composition root).
