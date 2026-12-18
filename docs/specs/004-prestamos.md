# 004 — Préstamos (lo que me deben)

- Estado: implementada (iteración 2)
- Relacionado: spec 003, spec 009

## Objetivo
Saber quién debe plata, cuánto y desde cuándo; registrar lo que van devolviendo.

## Comportamiento
- Un préstamo es una cuenta tipo **me deben**, una por persona/entidad y libro.
- Prestar: chat `presté 100000 a Pedro nequi` (la primera vez crea a Pedro y pide confirmar) o formulario.
- Cobrar: chat `Pedro me pagó 40000 nequi` o formulario "Registrar pago".
- Prestarle más suma al mismo préstamo.

## Criterios de aceptación
- **PRE-1** Página propia **Préstamos** en el menú, separada de Deudas, con resumen: total que te deben, número de personas, el más antiguo sin pagar.
- **PRE-2** Cada préstamo como tarjeta: persona, saldo pendiente, prestado total, devuelto, avance (`<progress>`), días desde el último movimiento, acciones (Registrar pago, Prestar más, Historial, Editar).
- **PRE-3** Al quedar en cero se marca "Al día" y pasa a la pestaña "Pagados".
- **PRE-4** Chat: comando `/prestamos` con la lista y total; `/deudas` ya no los muestra.
- **PRE-5** Lista paginada (spec 009).
- **PRE-6** La cuenta de destino de un pago recibido debe ser una cuenta con plata del mismo libro (validado en servidor).
