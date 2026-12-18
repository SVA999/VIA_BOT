# Guía de uso de VIA

## Cómo está organizado

| Concepto | Qué es |
|---|---|
| **Persona** | Quien usa el bot (por ejemplo papá, mamá e hijos). Una es **administradora**. |
| **Hogar** | Grupo de personas que comparten gastos (ej: "Casa" con papá y mamá). |
| **Libro** | Dónde se guardan los movimientos. Cada persona tiene uno **personal** y cada hogar uno **compartido**. |
| **Cuenta** | Efectivo, Nequi, banco… con su **saldo inicial**. También tarjetas de crédito, deudas y préstamos ("me deben"). En COP, USD o EUR. |
| **Categoría** | Mercado, Servicios, Transporte… (globales para toda la familia) con **palabras clave** que permiten registrar sin IA. |
| **Movimiento** | Gasto, ingreso, movimiento entre cuentas o **ajuste de saldo** (la diferencia entre lo registrado y lo que hay de verdad: gastos no registrados). |

## El bot de Telegram

| Escribe | Qué pasa |
|---|---|
| `45000 mercado efectivo` | Gasto en Mercado desde Efectivo, guardado al instante (sin IA) |
| `38500 gasolina tarjeta banco` | Reconoce cuentas de varias palabras (nombre u "otros nombres" de la cuenta) |
| `45000 mercado` | No dice la cuenta → el bot muestra los botones de las cuentas y con un toque queda guardado |
| `12mil almuerzo nequi` · `ayer 80 mil luz efectivo` | Entiende "mil", "k", "lucas", fechas (`ayer`, `el lunes`, `15/12`) |
| `pagué 80 mil de la luz con nequi` | Texto libre → IA → confirmas con un botón |
| Foto del recibo o PDF | La IA lee el total, la fecha y el comercio → confirmas |
| `+1500000 salario nequi` | Ingreso a la cuenta Nequi (el `+` va al principio) |
| `100000 de banco a nequi` · `saqué 50000 de banco a efectivo` | Movimiento entre cuentas propias |
| `mamá 20000 droguería efectivo` · `/por mamá 20000 droguería` | Gasto de otra persona del hogar |
| `/casa 45000 mercado` · `/personal 15000 almuerzo` | Elegir el libro |
| `/hoy` `/semana` `/mes` `/saldos` | Resúmenes (con botones para cambiar de periodo y libro) |
| `/anio` | El año mes a mes, la categoría que más crece y enlace al reporte completo |
| `/ultimos` | Corregir o borrar registros recientes (con "Ver más") |
| `/saldo nequi 85000` | Cuadra la cuenta con lo real y registra la diferencia como "no registrado" |
| `/deuda Moto 6000000 debo 4500000 cuota 250000` | Registra una deuda (con lo ya pagado y la cuota) |
| `abono moto 250000 banco` | Abono a la deuda: baja lo que debes y te dice cuánto falta |
| `pagué la tarjeta 200000 de banco` | Pago de tarjeta de crédito |
| `presté 100000 a Pedro nequi` | Préstamo que diste (si Pedro es nuevo, se crea al confirmar) |
| `Pedro me pagó 50000 nequi` | Pedro te devolvió parte |
| `me prestaron 500000 Juan nequi` | Préstamo que recibiste: entra la plata y queda la deuda |
| `/deudas` · `/prestamos` | Lo que debes · lo que te deben, con botón para abonar |
| `/libro` | Cambiar dónde se guardan los gastos por defecto |
| `/recordatorio 20` · `/recordatorio no` | Hora del recordatorio diario |
| `/panel` | Enlace de un solo uso al panel web |
| `/invitar Mamá casa` | (Admin) crea a la persona, la agrega al hogar y da su enlace de invitación |

Después de cada registro aparecen **Deshacer** y **Corregir** (categoría, cuenta, monto, fecha, libro, persona, gasto/ingreso).
Los botones de categoría muestran las 8 más usadas por la familia en los últimos 90 días, más **Ver todas**.

**Las cuentas son de cada libro.** La Casa puede tener solo Efectivo y Nequi, y un libro personal varias cuentas en distintas monedas. Reglas:
- Si el libro tiene **una sola cuenta**, se usa sin preguntar.
- Si el mensaje nombra una cuenta que **solo existe en otro de tus libros**, el registro va a ese libro.
- Dos cuentas sin palabra de movimiento (`nequi efectivo`, `banco/efectivo`) → el bot pregunta cuál fue; no lo toma como transferencia.
- Tarjeta de **crédito**: los gastos con ella aumentan la deuda y pagarla es un movimiento `de banco a tarjeta`.

**Recordatorios automáticos** (a la hora de cada persona): diario ("¿tuviste gastos hoy?"), resumen semanal los domingos y resumen del mes anterior el día 1.

## Deudas y préstamos

- **Deuda** (yo debo): moto, crédito, celular… Se registra con el monto original, lo que se debe hoy y la cuota. Cada abono la baja y muestra el avance (ej: una moto de 6.000.000 de la que se deben 4.500.000 → 25 % pagado).
- **Tarjeta de crédito**: los gastos con la tarjeta aumentan la deuda; pagarla es un abono.
- **Préstamos** (me deben): `presté 100000 a Pedro` crea a Pedro la primera vez; los pagos que te hace bajan lo que te debe.
- En el resumen del mes, los **abonos** y lo **prestado** se descuentan de lo que queda, y lo que **te devolvieron** se suma.
  Los pagos de tarjeta no se vuelven a restar porque los gastos ya se contaron al comprar.

## Panel web

- **Resumen**: gastos, ingresos y lo que queda del mes; en qué se fue la plata; quién gastó; saldos ("¿No cuadra? Ajustar"); deudas y préstamos; gastos por día; últimos movimientos.
- **Registrar** (botón flotante): gasto, ingreso o movimiento entre cuentas; el formulario muestra solo los campos del tipo elegido.
- **Movimientos**: por año y mes, con filtros (tipo, categoría, cuenta, persona, texto, montos, fechas, orden), editar, borrar y exportar CSV.
- **Reportes**: el año mes a mes, categorías, cuentas, personas y comparación con el año anterior; CSV.
- **Deudas** y **Préstamos**: avance, abonar, prestar más, editar, cerrar e historial.
- **Administrar** (solo admin): personas, hogares y miembros, cuentas de cada libro, categorías, enlaces de invitación y costo de la IA del mes.

El admin configura cuentas y categorías, pero **no ve los movimientos personales** de otras personas.
