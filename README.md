# GD Finanzas

Finanzas familiares sin complicaciones: se registran gastos **escribiéndole a un bot de Telegram** (o mandando la foto del recibo), y se ven en el chat o en un **panel web** claro.

- **Gratis de operar**: Cloudflare Workers + base de datos D1 (plan gratuito).
- **IA casi gratis**: los mensajes tipo `45000 mercado efectivo` se leen sin IA. Solo el texto libre y las fotos usan IA: Claude Haiku 5.5 (≈ US$0,0003 por mensaje) o Gemini para pruebas.
- **Siempre se sabe dónde está la plata**: cada registro dice de qué cuenta sale o a cuál entra. Si el mensaje no lo dice, el bot pregunta con botones.
- **Privado**: cada persona tiene su libro personal (solo lo ve ella). El hogar tiene un libro compartido.

## ¿Cómo funciona un bot de Telegram? (para principiantes)

1. **El bot es una cuenta de Telegram** que creas con [@BotFather](https://t.me/BotFather). BotFather te da un **token**: es la llave para controlar el bot. Trátalo como una contraseña.
2. **El bot no "piensa" solo.** Cuando alguien le escribe, Telegram guarda el mensaje y se lo entrega a **tu programa** (este proyecto). El programa decide qué responder y le pide a Telegram que envíe la respuesta.
3. **Hay dos formas de recibir los mensajes:**
   - **Webhook** (para cuando está publicado): Telegram le *avisa* a una dirección de internet (`https://…workers.dev/telegram`) cada vez que llega un mensaje. Necesita que el programa esté en internet.
   - **Long polling** (para probar en tu PC): tu PC le *pregunta* a Telegram cada rato "¿hay mensajes nuevos?". No necesita estar en internet. Eso hace `npm run bot:local`.
4. **Solo una forma a la vez**: si el bot tiene webhook, el polling no recibe nada. `bot:local` quita el webhook mientras pruebas; al terminar, abre `/setup` del Worker publicado para volver a conectarlo.

## Cómo está organizado

| Concepto | Qué es |
|---|---|
| **Persona** | Quien usa el bot (por ejemplo papá, mamá e hijos). Una es **administradora**. |
| **Hogar** | Grupo de personas que comparten gastos (ej: "Casa" con papá y mamá). |
| **Libro** | Dónde se guardan los movimientos. Cada persona tiene uno **personal** y cada hogar uno **compartido**. |
| **Cuenta** | Efectivo, Nequi, Nu, Bancolombia… con su **saldo inicial** (lo que había al empezar). También ahorro, deudas y préstamos ("me deben"). En COP, USD o EUR. |
| **Categoría** | Mercado, Servicios, Transporte… con **palabras clave** que permiten registrar sin IA. |
| **Movimiento** | Gasto, ingreso, movimiento entre cuentas o **ajuste de saldo** (la diferencia entre lo registrado y lo que hay de verdad: gastos no rastreados). |

## Uso del bot

| Escribe | Qué pasa |
|---|---|
| `45000 mercado efectivo` | Gasto en Mercado desde Efectivo, guardado al instante (sin IA) |
| `38500 gasolina tarjeta bancolombia` | Reconoce cuentas de varias palabras (nombre o "otros nombres" de la cuenta) |
| `45000 mercado` | No dice la cuenta → el bot muestra **💳 Efectivo · 💳 Nequi…** y con un toque queda guardado |
| `12mil almuerzo nequi` · `ayer 80 mil luz efectivo` | Entiende "mil", "k", "lucas", fechas (`ayer`, `el lunes`, `15/12`) |
| `pagué 80 mil de la luz con nequi` | Texto libre → IA → confirmas con un botón |
| 📸 Foto del recibo o PDF | IA lee el total, la fecha y el comercio (y la cuenta si el recibo la muestra) → confirmas |
| `+1500000 salario nequi` | Ingreso a la cuenta Nequi |
| `100000 de nu a nequi` · `saqué 50000 de bancolombia a efectivo` | Movimiento entre cuentas propias |
| `mamá 20000 droguería efectivo` · `/por mamá 20000 droguería` | Gasto de otra persona del hogar |
| `/casa 45000 mercado` · `/personal 15000 almuerzo` | Elegir el libro |
| `/hoy` `/semana` `/mes` `/saldos` | Resúmenes (con botones para cambiar de periodo y libro) |
| `/ultimos` | Corregir o borrar registros recientes |
| `/saldo nequi 85000` | Cuadra la cuenta con lo real y registra la diferencia como "no registrado" |
| `/deuda Moto 6000000 debo 4500000 cuota 250000` | Registra una deuda (con lo ya abonado y la cuota) |
| `abono Moto 250000 nu` | Abono a la deuda: baja lo que debes y te dice cuánto falta |
| `pagué la tarjeta 200000 de nu` | Pago de tarjeta de crédito |
| `presté 100000 a Pedro nequi` | Préstamo que diste (si Pedro es nuevo, se crea al confirmar) |
| `Pedro me pagó 50000 nequi` | Pedro te devolvió parte |
| `me prestaron 500000 Juan nequi` | Préstamo que recibiste: entra la plata y queda la deuda |
| `/deudas` | Lo que debes y lo que te deben, con botón **Abonar cuota** |
| `/libro` | Cambiar dónde se guardan los gastos por defecto |
| `/recordatorio 20` · `/recordatorio no` | Hora del recordatorio diario |
| `/panel` | Enlace de un solo uso al panel web |
| `/invitar Mamá casa` | (Admin) crea a la persona, la agrega al hogar y da su enlace de invitación |

Después de cada registro aparecen **↩️ Deshacer** y **✏️ Corregir** (categoría, cuenta, monto, fecha, libro, persona, gasto/ingreso).

**Las cuentas son de cada libro.** La Casa puede tener solo Efectivo y Nequi, y tu libro personal Nu, Nequi, Bancolombia, Efectivo y cuentas en USD/EUR. Reglas:
- Si el libro tiene **una sola cuenta**, se usa sin preguntar.
- Si el mensaje nombra una cuenta que **solo existe en otro de tus libros**, el registro va a ese libro.
- Dos cuentas sin palabra de movimiento (`nequi efectivo`, `bancolombia/efectivo`) → el bot pregunta cuál fue, no lo toma como transferencia.
- Tarjeta de **crédito**: créala como cuenta tipo **Deuda** (saldo negativo). Los gastos con ella aumentan la deuda y pagarla es un movimiento `de bancolombia a tarjeta`.

**Recordatorios automáticos** (a la hora de cada persona): diario ("¿tuviste gastos hoy?"), resumen semanal los domingos y resumen del mes anterior el día 1.

### Deudas y préstamos

Funcionan para cualquier persona y cualquier libro (tuyas, de tus padres o de la casa):

- **Deuda** (yo debo): moto, crédito, celular… Se registra con el monto original, lo que se debe hoy y la cuota. Cada abono la baja y muestra el avance (ej: una moto de 6.000.000 de la que se deben 4.500.000 → 25% pagado).
- **Tarjeta de crédito**: los gastos con la tarjeta aumentan la deuda; pagarla es un abono.
- **Me deben** (préstamos que diste): `presté 100000 a Pedro` crea a Pedro la primera vez; los pagos que te hace bajan lo que te debe.
- En el resumen del mes, los **abonos** y lo **prestado** se descuentan de lo que queda, y lo que **te devolvieron** se suma. Los pagos de tarjeta no se vuelven a restar porque los gastos ya se contaron al comprar.

## Panel web

- **Resumen** (editable): registrar gastos, ingresos o movimientos; ajustar el saldo de una cuenta ("¿No cuadra? Ajustar"); editar los últimos movimientos; gastos, ingresos y lo que queda; en qué se fue la plata; quién gastó; saldos; deudas; gastos por día.
- **Movimientos**: lista con filtros, agregar, editar, borrar y exportar CSV (abre en Excel).
- **Deudas**: lo que debes y lo que te deben, con avance, abonar, registrar pagos, prestar más, editar, cerrar e historial de cada una.
- **Administrar** (solo admin): personas, hogares y miembros, cuentas y categorías de cada libro, enlaces de invitación y costo de la IA del mes.

El admin configura cuentas y categorías de todos los libros, pero **no ve los movimientos personales** de otras personas.

---

## Probar tu bot real en el PC (sin publicar nada)

Así hablas con tu bot de verdad desde Telegram (celular o PC) mientras el programa corre en tu computador.

1. **Crea el bot**: en Telegram abre [@BotFather](https://t.me/BotFather) → `/newbot` → escribe un nombre (ej: *GD Finanzas*) y un usuario que termine en `bot` (ej: *gdfinanzas_familia_bot*). Copia el **token**.
2. **Configura**: copia la plantilla y llena `.dev.vars` (token, un secreto inventado y un código de admin inventado):
   ```powershell
   Copy-Item .dev.vars.example .dev.vars
   ```
3. **Base de datos local** (una vez):
   ```powershell
   npm run db:migrate:local
   ```
4. **Terminal 1**, el servidor:
   ```powershell
   npm run dev
   ```
5. **Terminal 2**, el puente con Telegram:
   ```powershell
   npm run bot:local
   ```
   Te muestra un enlace `https://t.me/TU_BOT?start=…`: ábrelo y quedas como administrador.
6. Escríbele al bot. `/panel` te da un enlace para abrir **en el navegador del PC** (en modo local el panel solo existe en tu computador).

Los datos de esta prueba quedan en `.wrangler/state` (tu PC) y no pasan a producción.

## IA: Gemini para probar, Claude para uso real

El proveedor se cambia sin tocar código, con `AI_PROVIDER` (`gemini`, `anthropic` o vacío = automático, primero Claude):

| | Gemini (Google AI Studio) | Claude Haiku 5.5 (Anthropic) |
|---|---|---|
| Costo | Nivel gratuito con límites | ≈ US$0,10/mes con uso normal (prepago, mínimo ≈ US$5) |
| Clave | [aistudio.google.com](https://aistudio.google.com) → *Get API key* → `GEMINI_API_KEY` | Consola de Anthropic → `ANTHROPIC_API_KEY` |
| Privacidad | ⚠️ En el **nivel gratuito**, Google puede usar lo que envías para mejorar sus productos y pide no enviar información personal | No se usa para entrenar |
| Uso recomendado | **Solo pruebas con datos inventados** (recibos de ejemplo, gastos ficticios) | Uso real con la familia |

Sin ninguna clave el bot igual funciona con el formato simple (`45000 mercado efectivo`); solo no entiende texto libre ni fotos. El panel (Administrar → Uso de IA) muestra el proveedor activo y el costo del mes.

## Simulación automática

Prueba toda la app sin Telegram ni IA (usa `.dev.vars.sim` y su propia base de datos en `.wrangler/sim`):

```powershell
npm run db:migrate:sim
```
```powershell
npm run dev:sim
```
En otra terminal:
```powershell
npm run simulate
```

Para ver el panel con los datos de la simulación (no hay Telegram para pedir `/panel`):

```powershell
npm run sim:login
```

Abre el enlace que muestra. Para entrar como otra persona: `npm run sim:login -- papa` o `-- mama`.

## Puesta en marcha (una sola vez)

Necesitas: cuenta de [Cloudflare](https://dash.cloudflare.com/sign-up) (gratis), Telegram y, para la IA, una cuenta en la [Consola de Anthropic](https://platform.claude.com).

```powershell
npm install
```

1. **Crea el bot** en Telegram con [@BotFather](https://t.me/BotFather): `/newbot` → guarda el *token*.
2. **Entra a Cloudflare** desde la terminal:
   ```powershell
   npx wrangler login
   ```
3. **Crea la base de datos** y copia el `database_id` que aparece en `wrangler.jsonc`:
   ```powershell
   npx wrangler d1 create gd_finance
   ```
   ```powershell
   npm run db:migrate:remote
   ```
4. **Guarda los secretos** (cada comando te pide el valor):
   ```powershell
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   ```
   ```powershell
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   ```
   ```powershell
   npx wrangler secret put ADMIN_SETUP_CODE
   ```
   ```powershell
   npx wrangler secret put ANTHROPIC_API_KEY
   ```
   - `TELEGRAM_WEBHOOK_SECRET`: una cadena larga inventada (solo letras, números, `_` y `-`).
   - `ADMIN_SETUP_CODE`: otra cadena inventada (mínimo 8 caracteres, solo letras y números); con ella te vuelves admin.
   - `ANTHROPIC_API_KEY`: opcional. Sin ella el bot funciona igual con el formato simple, pero no lee texto libre ni fotos. (Para producción no uses la clave gratuita de Gemini: ver la sección de IA.)
5. **Publica**:
   ```powershell
   npm run deploy
   ```
   Te da una URL como `https://gd-finance.TU-SUBDOMINIO.workers.dev`.
6. **Conecta el bot**: abre en el navegador `https://gd-finance.TU-SUBDOMINIO.workers.dev/setup?code=TU_ADMIN_SETUP_CODE`. Te muestra el enlace para volverte administrador (`https://t.me/TU_BOT?start=...`): ábrelo en Telegram.
7. En el bot escribe `/panel` → **Administrar**:
   - Crea el hogar **Casa**.
   - Agrega a **Papá** y **Mamá** al hogar (el panel te da su enlace de invitación para reenviárselo por WhatsApp).
   - En **Cuentas y categorías** agrega sus cuentas (Nequi, Bancolombia…) con el saldo actual, y en tu libro personal las tuyas (Nu, Nequi, Bancolombia, Efectivo, préstamos, deudas).

### La API de Claude

- Compra créditos en la Consola (mínimo ≈ US$5). **Vencen 1 año después de la compra**; con este uso, US$5 alcanzan de sobra.
- Pon un **límite de gasto mensual** en la Consola para no tener sorpresas.
- El panel muestra el consumo real del mes (Administrar → Uso de IA).

## Seguridad

- **Bot privado**: solo responde a personas invitadas (enlace de un solo uso, vence en 7 días). Cualquiera puede encontrar el bot por su nombre, pero no puede ver ni registrar nada.
- **Webhook firmado**: Telegram envía un secreto en cada mensaje; sin él, el servidor responde 403.
- **Panel**: acceso con enlace de un solo uso (15 minutos) que da el bot; la sesión es una cookie `HttpOnly`, `Secure`, `SameSite=Lax` (con prefijo `__Host-` en https) que dura 30 días. En la base de datos solo se guardan **hashes** de enlaces y sesiones.
- **Permisos**: cada persona solo ve y modifica los libros a los que pertenece; los libros personales son privados (ni el admin ve sus movimientos). Administrar es solo para el admin.
- **Formularios**: protección CSRF (se rechazan formularios desde otros sitios), validación de montos (tope de 100 mil millones), fechas (no futuras) y textos (largo máximo).
- **Cabeceras**: Content-Security-Policy sin scripts, sin iframes (`frame-ancestors 'none'`), `Referrer-Policy: no-referrer`, `Cache-Control: no-store` en páginas con datos.
- **Base de datos**: todas las consultas con parámetros (sin SQL armado con texto del usuario). Los borrados son "suaves" (se pueden restaurar).
- **Errores**: se registran en los logs de Cloudflare sin mostrar detalles internos al usuario.
- **Secretos**: nunca en el código; van con `wrangler secret put` (producción) o `.dev.vars` (local, ignorado por git). El token de Telegram nunca se envía a la IA.

## Pruebas

```powershell
npm test
```

Pruebas del lector rápido (montos, fechas, cuentas de varias palabras, libro según la cuenta, movimientos, categorías) y de deudas (abonos, préstamos, pagos, avance y resumen).

## Estructura

```
src/
  index.ts           Rutas: webhook de Telegram, /setup, cron de recordatorios
  bot/handlers.ts    Comandos, registro, fotos, botones de corrección
  bot/cards.ts       Tarjetas de confirmación del chat
  bot/reportText.ts  Resúmenes /hoy /semana /mes /saldos
  parse/quick.ts     Lector sin IA ("45000 mercado efectivo")
  parse/debts.ts     Abonos, préstamos y pagos ("abono moto 250000", "presté 100000 a Pedro")
  web/debts.tsx      Página de deudas y préstamos
  parse/ai.ts        Lector con IA (texto libre, fotos, PDF) y elección de proveedor
  parse/gemini.ts    Proveedor Gemini (pruebas)
  parse/schema.ts    Formato que debe devolver la IA
scripts/
  local-bot.mjs      Usa el bot real desde el PC (long polling)
  simulate.mjs       Simulación automática de una familia
  reminders.ts       Recordatorios diarios y resúmenes semanales/mensuales
  reports.ts         Totales por categoría/persona y saldos de cuentas
  web/               Panel (Hono JSX): resumen, movimientos, administración
  db.ts              Acceso a D1
migrations/          Esquema SQL y categorías por defecto
```
