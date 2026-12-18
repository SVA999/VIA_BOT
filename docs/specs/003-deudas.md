# 003 — Deudas (lo que debo)

- Estado: implementada (iteración 1; separada de préstamos en la iteración 2)
- Relacionado: spec 004, spec 009

## Objetivo
Saber cuánto se debe, cuánto se ha pagado y registrar abonos sin hacer cuentas a mano.

## Comportamiento
- Una deuda es una cuenta tipo **deuda** (crédito, moto, préstamo recibido) o **tarjeta de crédito**, con: nombre, a quién se le debe, monto original, cuota (opcional), notas.
- Registrar: chat `/deuda Moto 6000000 debo 4500000 cuota 250000` o formulario en la página Deudas.
- Abonar: chat `abono moto 250000 nu`, botón **Abonar cuota** en `/deudas`, o formulario. Tras abonar se informa cuánto falta y el % pagado.
- Préstamo recibido: `me prestaron 500000 Juan nequi` crea la deuda y la plata entra a la cuenta.
- Cerrar: al quedar en cero se sugiere cerrarla; las cerradas van a "Pagadas" (historial).

## Iteración 2 — cambios
- **DEU-1** Página propia **Deudas** en el menú (separada de Préstamos), con resumen arriba: total que debes, cuota total del mes, deudas activas.
- **DEU-2** Cada deuda como tarjeta: nombre, a quién, saldo, barra de avance accesible (`<progress>` con texto), cuota, último abono, acciones (Abonar, Historial, Editar).
- **DEU-3** "Abonar" abre un formulario corto con la cuota sugerida y la cuenta de origen (solo cuentas con plata del mismo libro).
- **DEU-4** Lista paginada (spec 009); pagadas en pestaña aparte.
- **DEU-5** En el chat, `/deudas` muestra solo deudas; los préstamos van en `/prestamos`.
- **DEU-6** Una persona no puede ver ni abonar deudas de libros a los que no pertenece (ya verificado en simulación).
