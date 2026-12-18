# Arquitectura

## Vista general

```mermaid
flowchart LR
  subgraph Usuarios
    TG[Telegram]
    BR[Navegador móvil]
  end
  subgraph CF[Cloudflare Worker]
    BOT[bot/ — interfaz de chat]
    WEB[web/ — panel SSR]
    SVC[services/ — casos de uso]
    DOM[domain/ — reglas puras]
    INF[infra/ — D1, Telegram, IA]
    CRON[Cron horario — recordatorios]
  end
  D1[(D1 — SQLite)]
  AI[Claude Haiku / Gemini]
  ASSETS[public/ — CSS, JS, íconos]

  TG -- webhook --> BOT
  BR -- HTTPS --> WEB
  BR -- estáticos --> ASSETS
  BOT --> SVC
  WEB --> SVC
  CRON --> SVC
  SVC --> DOM
  SVC --> INF
  INF --> D1
  INF --> AI
  INF -- respuestas --> TG
```

## Capas y reglas de dependencia

| Capa | Responsabilidad | Puede importar |
|---|---|---|
| `domain/` | Tipos, dinero, fechas, lectores de mensajes (rápido, deudas), cálculos de resúmenes y avance de deudas | Solo `domain/` |
| `services/` | Casos de uso: registrar movimiento, abonar, prestar, ajustar saldo, reportes, recordatorios, invitaciones | `domain/`, interfaces de repositorio |
| `infra/` | Repositorios D1, cliente Telegram, proveedores de IA (Claude, Gemini) | `domain/` y los **puertos** de `services/ports.ts` (las interfaces que implementa) |
| `bot/` | Traducir mensajes y botones de Telegram a casos de uso y respuestas | `services/`, `domain/` |
| `web/` | Rutas Hono, vistas JSX, validación de formularios | `services/`, `domain/` |

Por qué: el dominio (lo más valioso y más probado) no depende de Cloudflare ni de Telegram.
Cambiar de base de datos o agregar WhatsApp solo toca `infra/` y una nueva interfaz.
Estas reglas no dependen de la buena voluntad: `test/architecture.test.ts` falla si alguien las rompe.

Principios aplicados: separación de responsabilidades, inversión de dependencias (servicios dependen de interfaces de repositorio),
funciones puras en el dominio, una responsabilidad por módulo, validación en los bordes (bot/web) y reglas en el centro.

## Estado actual vs. objetivo

El código actual (iteración 1) funciona y está probado, pero `bot/handlers.ts` (~900 líneas), `web/app.tsx` (~600) y `db.ts` (~560)
mezclan interfaz, reglas y SQL. La iteración 2 los divide según la tabla de arriba (spec `docs/specs/010-arquitectura.md`),
sin cambiar comportamiento: la simulación de 72 verificaciones es la red de seguridad del refactor.

## Modelo de datos

```mermaid
erDiagram
  people ||--o{ household_members : pertenece
  households ||--o{ household_members : tiene
  people ||--o| books : "libro personal"
  households ||--|| books : "libro del hogar"
  books ||--o{ accounts : tiene
  books ||--o{ transactions : registra
  categories ||--o{ transactions : clasifica
  accounts ||--o{ transactions : "origen / destino"
```

- **Libro**: personal (de una persona, privado) o del hogar (compartido por sus miembros).
- **Cuenta**: efectivo, banco, billetera, ahorro, tarjeta de crédito, **deuda** (saldo negativo) o **me deben** (saldo positivo).
- **Movimiento**: gasto, ingreso, movimiento entre cuentas o ajuste. Abonos y préstamos son movimientos entre una cuenta con plata y una deuda/préstamo.
- **Categoría**: global para toda la familia (ADR-0005).
- **Montos**: enteros en centavos (ADR-0004).

## Flujo de un registro por chat

```mermaid
sequenceDiagram
  participant U as Persona
  participant T as Telegram
  participant B as bot/
  participant S as services/
  participant D as domain/
  participant A as IA
  U->>T: "38500 gasolina tarjeta bancolombia"
  T->>B: webhook (con secreto)
  B->>S: registrar(texto, persona)
  S->>D: lector de deudas / lector rápido
  alt entendido sin IA
    D-->>S: borrador completo
    S-->>B: guardado
  else texto libre o foto
    S->>A: extraer (solo nombres de cuentas y categorías, sin token ni historial)
    A-->>S: movimientos estructurados
    S-->>B: borrador para confirmar
  end
  B->>T: tarjeta con botones (Deshacer / Corregir / elegir cuenta)
```

## Seguridad

Resumen en el README; decisiones en ADR-0006. Superficies: webhook (secreto en cabecera), panel (enlace de un solo uso + cookie de sesión con hash),
formularios (CSRF por Origin + validación), datos (permisos por libro), cabeceras (CSP estricta sin scripts en línea).
