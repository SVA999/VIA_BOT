# VIA — finanzas familiares por chat

[![CI](https://github.com/SVA999/VIA_BOT/actions/workflows/ci.yml/badge.svg)](https://github.com/SVA999/VIA_BOT/actions/workflows/ci.yml)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-1f5f3f)

**VIA** permite que una familia lleve sus cuentas **escribiéndole a un bot de Telegram** ("45000 mercado efectivo") o mandándole la foto de un recibo,
y ver todo en un **panel web** pensado para personas no técnicas.

Nació de un problema real: mis padres no sabían en qué se iba la plata y una hoja de Excel no funcionaba para ellos.
La regla de diseño fue simple: **si mis papás no lo entienden, no está terminado**.

**Estado:** en uso real por mi familia desde diciembre de 2026, desplegado en Cloudflare con costo de infraestructura cero.

| 12 especificaciones | 9 decisiones (ADR) | 105 pruebas | 116 verificaciones de punta a punta | 0 USD/mes |
|:-:|:-:|:-:|:-:|:-:|

<p align="center">
  <img src="docs/img/resumen-movil.jpg" alt="Resumen del mes en el celular: gastos, ingresos, lo que queda y en qué se fue la plata" width="260">
  &nbsp;
  <img src="docs/img/resumen-escritorio.jpg" alt="Resumen del mes en escritorio con menú lateral, saldos y quién gastó" width="540">
</p>

> Capturas tomadas del [modo demo](#pruébalo-en-3-comandos) (familia ficticia).

## Qué hace

**En el chat**

```
Tú:   45000 mercado efectivo
VIA:  🛒 Mercado · $45.000
      📒 Casa · 💳 Efectivo · 👤 Mamá
      ✅ Guardado                        [↩️ Deshacer] [✏️ Corregir]

Tú:   12mil almuerzo
VIA:  🍽️ Comida fuera · $12.000
      👉 ¿De qué cuenta salió la plata?   [💳 Efectivo] [💳 Nequi]

Tú:   abono moto 250000 banco
VIA:  🏦 Abono a deuda · $250.000  (Banco → Moto)
      🏦 Te falta $4.000.000 de Moto (33% pagado)
      ✅ Guardado
```

- **Registro sin fricción**: montos como `12mil`, `80 lucas`, `45k`; fechas como `ayer` o `15/12`; cuentas de varias palabras.
- **IA solo cuando hace falta**: el formato simple se lee con reglas (gratis e instantáneo); el texto libre y las fotos de recibos usan IA.
- **Siempre se sabe dónde está la plata**: cada registro tiene cuenta de origen o destino; si falta, el bot pregunta con botones.
- **Deudas y préstamos**: abonos, avance, "presté 100000 a Pedro", "Pedro me pagó 50000".
- **Pagos fijos**: el sueldo, el bono de mercado o Netflix se registran solos cada mes; la tarjeta o los servicios, el bot los pregunta
  ("Ya lo pagué", "Otro monto", "Mañana"). Le avisa a todo el hogar y la primera respuesta vale para todos.
- **Avisa antes de equivocarse**: si un gasto deja una cuenta en negativo, pide confirmar.
- Resúmenes (`/hoy`, `/mes`, `/anio`, `/fijos`), correcciones con botones y recordatorios diarios.

**En el panel**

| | |
|---|---|
| ![Reporte del año: ingresos, gastos y lo que quedó, con gráfico por mes](docs/img/reportes-escritorio.jpg) | ![Formulario para registrar desde el celular](docs/img/registrar-movil.jpg) |

- **Mobile first**: menú hamburguesa, botón flotante **Registrar**, formulario que muestra solo lo necesario según el tipo.
- **Movimientos por año y mes** (como pestañas de Excel), filtros avanzados y exportación CSV.
- **Reportes** del año, por categoría, cuenta y persona.
- **Pagos fijos** agrupados en ingresos, suscripciones y cuotas, con el total que se va cada mes.
- **"Tienen en total"**: cuánta plata hay hoy entre todas las cuentas, no solo lo que quedó del mes.
- **Privado por diseño**: cada persona tiene su libro personal; el hogar, uno compartido. Ni el administrador ve los libros personales ajenos.

Guía completa: [docs/guia-de-uso.md](docs/guia-de-uso.md).

## Pruébalo en 3 comandos

Sin cuentas, sin claves y sin Telegram:

```powershell
git clone https://github.com/SVA999/VIA_BOT.git via
```
```powershell
cd via; npm install
```
```powershell
npm run demo
```

Abre el enlace que imprime: es el panel de una familia ficticia con 3 meses de datos.
Para conectar un bot real o publicarlo en Cloudflare: [docs/instalacion.md](docs/instalacion.md).

## Cómo está construido

```mermaid
flowchart LR
  TG[Telegram] -->|webhook firmado| BOT[bot/]
  NAV[Navegador] -->|SSR + CSRF| WEB[web/]
  CRON[Cron horario] --> BOT
  BOT --> SVC[services/<br/>casos de uso]
  WEB --> SVC
  SVC --> DOM[domain/<br/>reglas puras]
  SVC -.puertos.-> INFRA[infra/<br/>D1 · Telegram · IA]
  INFRA --> D1[(Cloudflare D1)]
  INFRA --> AI[Gemini Flash-Lite / Claude Haiku]
```

- **`domain/`**: reglas puras (dinero en centavos, fechas, lector de mensajes, cálculos de reportes). Sin I/O, probado al 100 %.
- **`services/`**: casos de uso que dependen de **puertos** (interfaces), no de la base de datos: se prueban contra SQLite en memoria.
- **`infra/`**: adaptadores (repositorios D1, cliente de Telegram, proveedores de IA intercambiables).
- **`bot/`** y **`web/`**: interfaces delgadas, sin SQL. `index.ts` es el único lugar que arma las piezas.

Las reglas de dependencia **se verifican con pruebas** ([`test/architecture.test.ts`](test/architecture.test.ts)). Detalle en [docs/architecture.md](docs/architecture.md).

| Pieza | Elección | Por qué |
|---|---|---|
| Ejecución | Cloudflare Workers + D1 | Costo cero para una familia, sin servidores que mantener ([ADR-0001](docs/adr/0001-cloudflare-workers-d1.md)) |
| Web | Hono JSX en el servidor + JS mínimo | Rápido en celulares viejos, funciona sin JS, sin SPA que mantener ([ADR-0002](docs/adr/0002-hono-ssr-mejora-progresiva.md)) |
| IA | Reglas primero; Gemini Flash-Lite (con modelo de respaldo y tiempo límite) o Claude Haiku detrás de una interfaz | El 80–90 % de los registros no usa IA; el proveedor se cambia con una variable ([ADR-0003](docs/adr/0003-ia-hibrida-intercambiable.md); alternativas evaluadas en [ADR-0009](docs/adr/0009-workers-ai-para-produccion.md)) |
| Tareas programadas | Cron de Workers cada hora | Recordatorios y pagos fijos sin servidor; cada ocurrencia se registra una sola vez aunque el cron se repita |
| Dinero | Enteros en centavos | Sin errores de redondeo ([ADR-0004](docs/adr/0004-montos-en-centavos.md)) |
| Íconos | Lucide en un sprite SVG | Consistentes y accesibles; emojis solo en el chat y las categorías ([ADR-0007](docs/adr/0007-iconos-lucide.md)) |

Todas las decisiones: [docs/adr/](docs/README.md).

## Seguridad y privacidad

- **Sin contraseñas**: el panel se abre con un enlace de un solo uso (15 min) que da el bot; la sesión es una cookie `HttpOnly`, `Secure`, `SameSite`, con prefijo `__Host-`. Solo se guardan **hashes** ([ADR-0006](docs/adr/0006-seguridad-del-panel.md)).
- **CSP estricta** sin `unsafe-inline`, protección CSRF, `frame-ancestors 'none'`, `no-store` en páginas con datos.
- Cada caso de uso **verifica el acceso** al libro o cuenta; los libros personales son privados.
- SQL solo con parámetros; montos, fechas y textos validados; el webhook exige un secreto.
- Secretos fuera del código; una prueba revisa que no se versionen tokens ni claves ([`test/secrets.test.ts`](test/secrets.test.ts)).
- El repositorio es público: **solo datos ficticios** en código, pruebas y documentación.

## Calidad

| Comando | Qué verifica |
|---|---|
| `npm run typecheck` | TypeScript estricto |
| `npm test` | Dominio, servicios contra SQLite real, reglas de arquitectura y búsqueda de secretos |
| `npm run simulate` | Una familia completa de punta a punta (chat, panel y cron) con 116 verificaciones, cada una con el criterio de aceptación que cubre |

La [CI](.github/workflows/ci.yml) corre las tres en cada push y pull request.

## Desarrollo asistido con IA

VIA se construyó con un asistente de IA (Claude) bajo un proceso **guiado por especificaciones**:

1. **Spec primero**: cada cambio empieza en [`docs/specs/`](docs/specs/README.md) con criterios de aceptación numerados (`UI-3`, `MOV-2`…). Yo la apruebo antes de que se escriba código.
2. **Decisiones explícitas** en ADR, con opciones descartadas y consecuencias.
3. **Cada criterio tiene una prueba** que lo nombra; si la spec resulta incorrecta, se corrige la spec antes que el código.
4. **Reglas para la IA** en [`CLAUDE.md`](CLAUDE.md): capas, convenciones, privacidad y formato de commits.
5. **Revisión humana** del diff antes de cada commit.

El proceso, y los errores reales que atrapó, están en [docs/process/ai-assisted-development.md](docs/process/ai-assisted-development.md).

## Problemas reales que resolví

- **El bot no respondía en producción local.** Las respuestas a Telegram se lanzaban sin esperar (`void send(...)`) y Workers cancela
  lo pendiente al terminar la petición. Se corrigió esperando cada envío; ahora hay una regla y una prueba para eso.
- **Ajustar un saldo inflaba los reportes.** Corregir una cuenta creaba un "gasto" y luego un "ingreso" del mismo valor. Los ajustes
  ahora se netean y aparecen aparte como "Ajuste a favor" o "Sin registrar" (LIB-5).
- **La IA dejaba el chat colgado** cuando Gemini estaba saturado. Cada intento tiene 20 s y hay un modelo de respaldo (CHAT-10).
- **Un pago fijo no puede registrarse dos veces** aunque el cron corra varias veces o haya estado apagado: cada ocurrencia tiene una
  clave única en la base, y la primera persona que responde un recordatorio lo resuelve para todo el hogar (PROG-1, PROG-4).

## Documentación

- [Visión](docs/vision.md) · [Arquitectura](docs/architecture.md) · [Specs](docs/specs/README.md) · [ADR](docs/README.md)
- [Guía de uso](docs/guia-de-uso.md) · [Instalación y despliegue](docs/instalacion.md) · [Cambios](CHANGELOG.md)

## Licencia

[MIT](LICENSE). Íconos de [Lucide](https://lucide.dev) (ISC).
