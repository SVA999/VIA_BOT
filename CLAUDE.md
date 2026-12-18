# VIA — guía del proyecto para asistentes de IA

VIA es una app de finanzas familiares: registro por Telegram (texto, fotos) y panel web. Corre en Cloudflare Workers + D1.
Usuarios principales: **personas no técnicas** (padres). Todo se diseña para ellas.

## Cómo se trabaja aquí (spec-driven)

1. **Nada se implementa sin spec.** Cada cambio parte de un archivo en `docs/specs/` con criterios de aceptación numerados (p. ej. `UI-3`, `MOV-2`).
2. Las decisiones de arquitectura van en `docs/adr/` (una decisión por archivo, con contexto, opciones y consecuencias).
3. Al implementar: cada criterio de aceptación debe quedar cubierto por una prueba (unitaria o en `scripts/simulate.mjs`) que lo nombre en su descripción.
4. Si al implementar algo la spec resulta incorrecta o incompleta, **primero se actualiza la spec**, luego el código.
5. El humano aprueba la spec antes de implementar y revisa el diff antes de cada commit.

Proceso completo: `docs/process/ai-assisted-development.md`.

## Comandos

| Comando | Para qué |
|---|---|
| `npm test` | Pruebas unitarias (vitest) |
| `npm run typecheck` | TypeScript estricto |
| `npm run db:migrate:sim` + `npm run dev:sim` + `npm run simulate` | Simulación de una familia completa (sin Telegram ni IA) |
| `npm run sim:login` | Enlace al panel con los datos de la simulación |
| `npm run demo` | Servidor con una familia ficticia y 3 meses de datos (para capturas y revisión visual) |
| `npm run icons` | Regenera `public/icons.svg` desde la lista de `scripts/build-icons.mjs` (la CI verifica que esté al día) |
| `npm run dev` + `npm run bot:local` | Bot real de Telegram contra el servidor local |

Antes de dar algo por terminado: `npm run typecheck`, `npm test` y la simulación deben pasar.

## Arquitectura (resumen; detalle en `docs/architecture.md`)

```
src/domain/      Reglas puras: dinero, fechas, lectores de mensajes, cálculos. Sin I/O. 100% probado.
src/services/    Casos de uso (registrar, abonar, reportes). Orquestan dominio + repositorios.
src/infra/       Adaptadores: D1 (repositorios), Telegram, proveedores de IA.
src/bot/         Interfaz de Telegram: traduce mensajes a casos de uso. Sin SQL.
src/web/         Interfaz web (Hono JSX SSR + mejora progresiva). Sin SQL.
public/          CSS, JS y sprite de iconos servidos como archivos estáticos.
```

Reglas de dependencia: `domain` no importa nada del proyecto fuera de `domain`. `bot` y `web` no importan `infra/db` directamente: usan `services`.

## Convenciones

- **Idiomas**: identificadores de código en inglés; comentarios, documentación, interfaz y mensajes en español (Colombia).
- **Dinero**: siempre enteros en unidades menores (centavos). Nunca `float` para montos guardados. Ver ADR-0004.
- **Fechas**: `YYYY-MM-DD` en hora local (UTC-5). Ver `src/domain/dates.ts`.
- **SQL**: solo consultas con parámetros (`.bind`). Nunca interpolar texto del usuario.
- **Interfaz web**: mobile first; sin emojis en la interfaz (solo íconos Lucide del sprite). Los emojis se permiten en mensajes de Telegram y como identidad de las categorías.
- **Accesibilidad**: contraste AA, objetivos táctiles de 44 px, etiquetas en todos los campos, foco visible, `prefers-reduced-motion`.
- **Sin scripts ni estilos en línea**: la CSP lo prohíbe. JS y CSS van en `public/`.
- **Archivos**: si un archivo pasa de ~300 líneas, probablemente mezcla responsabilidades: dividir.

## Seguridad y privacidad (no negociable)

- **El repositorio es público.** Nunca escribir datos reales de la familia (nombres, montos, saldos, deudas, capturas) en código, pruebas, docs ni commits. Usar datos ficticios.
- Secretos solo en `.dev.vars` (ignorado) o `wrangler secret put`. Nunca en código ni en logs.
- Cada endpoint verifica que la persona tenga acceso al libro/cuenta que toca.
- Las rutas `/__dev/*` solo existen con `TELEGRAM_DRY_RUN=1` y desde localhost.
- El token de Telegram nunca se envía a la IA ni a terceros.

## Commits

Mensajes en español, en imperativo, referenciando la spec: `feat(movimientos): navegación por año y mes [MOV-1]`.
Commits hechos con ayuda de IA llevan el trailer `Co-Authored-By`.
