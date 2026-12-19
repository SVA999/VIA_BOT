# Instalación, bot local y despliegue

## ¿Cómo funciona un bot de Telegram? (para principiantes)

1. **El bot es una cuenta de Telegram** que creas con [@BotFather](https://t.me/BotFather). BotFather te da un **token**: es la llave para controlar el bot. Trátalo como una contraseña.
2. **El bot no "piensa" solo.** Cuando alguien le escribe, Telegram le entrega el mensaje a **tu programa** (este proyecto), que decide qué responder.
3. **Hay dos formas de recibir los mensajes:**
   - **Webhook** (publicado): Telegram *avisa* a una dirección de internet (`https://…workers.dev/telegram`) cada vez que llega un mensaje.
   - **Long polling** (para probar en tu PC): tu PC *pregunta* a Telegram cada rato "¿hay mensajes nuevos?". Eso hace `npm run bot:local`.
4. **Solo una forma a la vez**: `bot:local` quita el webhook mientras pruebas; al terminar, abre `/setup` del Worker publicado para volver a conectarlo.

Los bots se pueden encontrar por su nombre, pero VIA **solo responde a personas invitadas**.

## Probar sin Telegram ni claves

```powershell
npm run demo
```

Levanta VIA con una familia ficticia y 3 meses de datos, e imprime el enlace para abrir el panel.
Para la simulación automática (lo mismo que corre la CI):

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
```powershell
npm run sim:login
```

`sim:login` imprime un enlace al panel. Para entrar como otra persona: `npm run sim:login -- papa` o `-- mama`.

## Probar tu bot real en el PC (sin publicar nada)

1. **Crea el bot**: en Telegram abre [@BotFather](https://t.me/BotFather) → `/newbot` → un nombre (ej: *VIA*) y un usuario que termine en `bot`. Copia el **token**.
2. **Configura** `.dev.vars` (token, un secreto inventado y un código de admin inventado):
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
   Muestra un enlace `https://t.me/TU_BOT?start=…`: ábrelo y quedas como administrador.
6. Escríbele al bot. `/panel` te da un enlace para abrir **en el navegador del PC**.

Los datos de esta prueba quedan en `.wrangler/state` (tu PC).

## IA: Gemini para probar, Claude para uso real

El proveedor se cambia sin tocar código, con `AI_PROVIDER` (`gemini`, `anthropic` o vacío = automático, primero Claude). Ver [ADR-0003](adr/0003-ia-hibrida-intercambiable.md).

| | Gemini (Google AI Studio) | Claude Haiku 5.5 (Anthropic) |
|---|---|---|
| Costo | Nivel gratuito con límites | ≈ US$0,10/mes con uso familiar (prepago) |
| Clave | [aistudio.google.com](https://aistudio.google.com) → `GEMINI_API_KEY` | Consola de Anthropic → `ANTHROPIC_API_KEY` |
| Privacidad | En el **nivel gratuito**, Google puede usar lo que envías para mejorar sus productos | No se usa para entrenar |
| Uso recomendado | Pruebas con datos inventados; en producción solo si aceptas ese riesgo de privacidad (es lo que usa VIA hoy) | Uso real |

Sin ninguna clave el bot funciona igual con el formato simple (`45000 mercado efectivo`); solo no entiende texto libre ni fotos.

## Despliegue en Cloudflare (una sola vez)

Necesitas: cuenta de [Cloudflare](https://dash.cloudflare.com/sign-up) (gratis), Telegram y, para la IA, una cuenta en la [Consola de Anthropic](https://platform.claude.com).

```powershell
npm install
```

1. **Crea el bot** con [@BotFather](https://t.me/BotFather): `/newbot` → guarda el *token*.
2. **Entra a Cloudflare**:
   ```powershell
   npx wrangler login
   ```
3. **Crea la base de datos** y copia el `database_id` en `wrangler.jsonc`:
   ```powershell
   npx wrangler d1 create via
   ```
   ```powershell
   npm run db:migrate:remote
   ```
4. **Guarda los secretos** (cada comando pide el valor):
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
   (o `GEMINI_API_KEY`, y `"AI_PROVIDER": "gemini"` en `wrangler.jsonc`)
   - `TELEGRAM_WEBHOOK_SECRET`: una cadena larga inventada (letras, números, `_` y `-`).
   - `ADMIN_SETUP_CODE`: otra cadena inventada (mínimo 8 caracteres, letras y números); con ella te vuelves admin.
   - `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`: opcionales.
   - Guarda una copia de estos valores en `.dev.vars.production` (git lo ignora) para no perderlos.
5. **Publica**:
   ```powershell
   npm run deploy
   ```
   Te da una URL como `https://via.TU-SUBDOMINIO.workers.dev`.
6. **Conecta el bot**: abre `https://via.TU-SUBDOMINIO.workers.dev/setup?code=TU_ADMIN_SETUP_CODE`. Te muestra el enlace para volverte administrador: ábrelo en Telegram.
   Desde ese momento el bot de Telegram responde desde Cloudflare y `npm run bot:local` deja de recibir mensajes con ese mismo bot
   (Telegram usa webhook **o** consulta, no ambos). Para probar en el PC usa la simulación o un segundo bot.
7. En el bot escribe `/panel` → **Administrar**: crea el hogar, invita a las personas y agrega las cuentas de cada libro con su saldo actual.

### La API de Claude

- Compra créditos en la Consola (mínimo ≈ US$5). Vencen 1 año después de la compra; con este uso alcanzan de sobra.
- Pon un **límite de gasto mensual** en la Consola.
- El panel muestra el consumo real del mes (Administrar → Uso de IA).
