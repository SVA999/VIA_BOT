# 012 — Movimientos programados: ingresos, suscripciones, cuotas y bonos

- Estado: implementada (iteración 3, aprobada 2026-12-18)
- Relacionado: spec 002 (LIB-7), spec 003 (deudas), spec 005 (UI-27), spec 006 (CAT-7), ADR-0008

## Objetivo
Que lo que se repite cada mes (el sueldo, la recarga del bono de mercado, Netflix, la cuota de la moto, el pago de la tarjeta)
no dependa de que alguien se acuerde de anotarlo, y que la familia vea **cuánto se le va al mes en pagos fijos y suscripciones**.

## Alcance
- Entra: programar ingresos, gastos y pagos (movimientos hacia una deuda o tarjeta) que se repiten cada mes o cada año;
  registrarlos solos o recordarlos; ver y administrar todos en una página "Pagos fijos"; avisos por el chat.
- No entra (por ahora): cobros cada semana o cada 15 días, montos que cambian con una fórmula, conexión con bancos.

## Comportamiento

### Qué es un programado
Un molde de movimiento con:
- **Tipo**: ingreso, gasto o pago (movimiento de una cuenta hacia una deuda o tarjeta).
- **Monto**, **cuenta** (y cuenta de destino si es pago), **categoría** (ingreso/gasto), **libro** (lo decide la cuenta) y **persona**.
- **Frecuencia**: mensual (día 1–28 o "último día del mes") o anual (día y mes).
- **Modo**:
  - **Automático**: se registra solo ese día. Para montos fijos: bono, sueldo fijo, Netflix, cuota fija.
  - **Recordar**: ese día el bot pregunta y espera confirmación, con el monto sugerido editable. Para montos que cambian: tarjeta de crédito, servicios.
- **Desde** (fecha de inicio) y **hasta** (opcional). Un pago hacia una deuda **termina solo** cuando la deuda llega a 0.
- **Pausado**: se puede pausar sin borrarlo (p. ej. se canceló una suscripción por unos meses).

### Cuándo y cómo se ejecuta
- El cron horario revisa los programados vencidos a las 7:00 hora local del día que toca.
- Cada ocurrencia se registra **una sola vez** (clave única programado + fecha). Si el servidor no corrió ese día,
  la próxima ejecución registra lo pendiente (máximo los últimos 31 días), con la fecha que le correspondía.
- Al crear uno cuyo día de este mes ya pasó, el formulario pregunta "¿También registrar el de este mes?" (por defecto: no).

### Avisos por el chat (a todas las personas del libro)
- Automático: "💳 Se recargó el **Bono mercado**: +$450.000. Saldo: $612.000" con **Deshacer**.
- Automático que deja una cuenta de plata en negativo: se registra igual (el cobro ya ocurrió) y el aviso agrega
  "⚠️ Nequi quedó en −$X" (coherente con LIB-7).
- Recordar: "📅 Hoy toca **Tarjeta Visa** (sugerido $380.000)" con **Ya lo pagué**, **Otro monto**, **Mañana** y **No este mes**.

### Página "Pagos fijos" (menú, icono `repeat`)
- Tres grupos: **Ingresos fijos**, **Suscripciones** (gastos de categoría Suscripciones) y **Pagos y cuotas** (lo demás).
- Cada fila: nombre, monto, cuenta, próximo día ("en 3 días"), modo y estado; acciones editar, pausar y borrar.
- Arriba: "**Gastos fijos al mes: $X** · Suscripciones: $Y · Ingresos fijos: $Z" (anuales prorrateados / 12).
- Formulario igual al de Registrar (UI-6), más frecuencia, día, modo y desde/hasta.
- Chat: `/fijos` lista los próximos 7 días y el total mensual.

### Bonos (caso de la tarjeta de mercado)
- Una cuenta tipo billetera "Bono mercado" en la Casa + un **ingreso automático** mensual de $450.000 en la categoría **Bonos**.
- Lo no gastado se acumula solo (es el saldo de la cuenta).

## Criterios de aceptación
- **PROG-1** Un programado automático mensual se registra una sola vez en su día, aunque el cron corra varias veces.
- **PROG-2** Si el cron no corrió algunos días, al volver registra cada ocurrencia pendiente (≤ 31 días) con su fecha original, sin duplicar.
- **PROG-3** "Último día del mes" cae el 28/29 de febrero y el 30/31 según el mes.
- **PROG-4** Modo recordar no registra nada hasta que la persona confirma; "Otro monto" registra el monto escrito; "No este mes" omite esa ocurrencia.
- **PROG-5** Un pago programado hacia una deuda no deja la deuda por debajo de 0: el último pago es por lo que falta y el programado se termina.
- **PROG-6** Pausado o fuera de su rango desde/hasta, no se ejecuta ni se recuerda.
- **PROG-7** Solo quien tiene acceso al libro de la cuenta puede ver, crear o editar el programado (LIB-1).
- **PROG-8** La página Pagos fijos muestra los tres grupos y los totales mensuales (anuales prorrateados).
- **PROG-9** El aviso de un automático tiene Deshacer y, si deja una cuenta de plata en negativo, lo dice.
- **PROG-10** Los movimientos creados por un programado quedan marcados (origen "programado") y se pueden filtrar en Movimientos.

## Decisiones
- **Base de datos** (2026-12-18): las tablas `schedules` y `schedule_runs` (y `transactions.schedule_id`) van en `0001_init.sql`
  según ADR-0008; la base local de pruebas se recrea.
- **Avisos de la Casa** (2026-12-18): los avisos y recordatorios de un programado de un libro compartido llegan a **todas las
  personas del libro**. Si es un recordatorio, la primera respuesta («Ya lo pagué», «Otro monto», «Mañana», «No este mes») vale
  para todos y los demás ven en su mensaje quién lo resolvió; nunca se registra dos veces (PROG-1).
