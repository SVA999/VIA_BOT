# Cambios

## 0.3.0 — Iteración 3 (2026-12-18)

Guiada por las specs 001, 002, 005, 006 y 012. Primer despliegue en Cloudflare.

### Producto
- **Pagos fijos** (spec 012): ingresos, gastos y pagos a deudas que se repiten cada mes o cada año. Automáticos (se registran solos y
  avisan con Deshacer) o con recordatorio (Ya lo pagué · Otro monto · Mañana · No este mes). Avisos a todo el hogar; la primera
  respuesta vale para todos. Página "Pagos fijos", comando `/fijos` y filtro "Solo pagos fijos" en Movimientos.
- **Categoría Bonos** (CAT-7) y **"Tienen en total"** en el Resumen (UI-27).
- **Saldos**: los ajustes se netean (LIB-5), una cuenta sin movimientos recibe saldo inicial (LIB-6) y se avisa si un gasto la deja
  en negativo (LIB-7).
- Chat: el signo del monto vale en cualquier posición (CHAT-9); la IA tiene tiempo límite y modelo de respaldo (CHAT-10).
- Formularios: el monto se escribe con puntos de miles y los campos se muestran según el tipo y la frecuencia.

### Ingeniería
- Corregido: los mensajes del bot se perdían porque no se esperaban los envíos a Telegram.
- Desplegado en Cloudflare Workers + D1 con secretos fuera del código. IA en producción: Gemini Flash-Lite
  (ADR-0003 actualizada; Workers AI evaluado y descartado por ahora en ADR-0009).
- 105 pruebas y 116 verificaciones de punta a punta.

## 0.2.0 — Iteración 2 (2026-12-18)

Guiada por las specs 003–011 (`docs/specs/`).

### Producto
- **Nombre: VIA** (POR-1).
- **Panel rediseñado, mobile first** (spec 005): menú hamburguesa en celular y barra lateral en escritorio, botón flotante **Registrar** con hoja inferior,
  formulario por tipo (Gasto · Ingreso · Movimiento) que oculta lo que no aplica y no deja elegir la misma cuenta en "Desde" y "Hacia",
  vista previa del monto, avisos que se ocultan solos, confirmaciones accesibles, estados vacíos didácticos, íconos Lucide (sin emojis en la interfaz),
  paleta de blancos, grises y verdes oscuros, animaciones que respetan `prefers-reduced-motion`.
- **Movimientos por año y mes** como un Excel (spec 007): pestañas de mes, totales del resultado completo, filtros avanzados (tipo, categoría, cuenta,
  persona, texto, montos, fechas, orden) en la URL, exportación CSV de todo el resultado.
- **Reportes** (spec 008): el año mes a mes, gráfico de ingresos vs gastos, categorías del año y por mes, por cuenta y por persona, comparaciones, CSV.
  En el chat: `/anio`.
- **Deudas y Préstamos separados** (specs 003/004), en el panel y en el chat (`/deudas`, `/prestamos`).
- **Categorías globales ordenadas por uso** (spec 006): sin campo "Orden"; máximo 8 botones en el chat + "Ver todas"; palabras clave sin repetirse.
- **Paginación en todas las listas** (spec 009), incluido `/ultimos` en el chat.
- **Modo demo** (`npm run demo`) con una familia ficticia y 3 meses de datos.

### Ingeniería
- **Arquitectura por capas** (spec 010): `domain/` puro, `services/` con puertos (inversión de dependencias), `infra/` (D1, Telegram, IA), `bot/` y `web/` delgados,
  `index.ts` como único punto de composición. Ningún archivo supera 300 líneas.
- **Pruebas**: dominio, servicios contra **SQLite real en memoria** (`node:sqlite` con la API de D1), reglas de arquitectura y búsqueda de secretos.
  Simulación de punta a punta con 105 verificaciones etiquetadas con su criterio de aceptación.
- **CI** en GitHub Actions: tipos, pruebas, sprite de íconos y simulación completa.
- **Seguridad**: CSP sin `unsafe-inline` (CSS/JS como archivos estáticos), sin redirecciones abiertas tras el acceso, rutas de prueba solo en localhost.
- Documentación: visión, arquitectura, 8 ADR, 11 specs y el proceso de desarrollo asistido con IA.

## 0.1.0 — Iteración 1 (2026-12-17)
- Bot de Telegram: registro rápido sin IA, IA (Claude/Gemini) para texto libre y fotos, cuenta obligatoria, correcciones con botones, recordatorios.
- Libros personales y del hogar, cuentas por libro, ajustes de saldo, deudas y préstamos.
- Panel web inicial y administración.
