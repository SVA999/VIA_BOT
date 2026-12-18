# 002 — Libros, cuentas, personas y hogares

- Estado: implementada (iteración 1)
- Relacionado: ADR-0006

## Comportamiento
- Cada persona tiene un **libro personal** privado. Cada **hogar** tiene un libro compartido por sus miembros.
- Las **cuentas son de cada libro**: la casa puede tener Efectivo y Nequi; un libro personal, varias cuentas y divisas.
- Tipos de cuenta: efectivo, banco, billetera, ahorro, tarjeta de crédito, deuda, me deben, otra.
- El administrador crea personas, hogares, cuentas y categorías, y genera invitaciones.
- `/saldo nequi 85000` (o "¿No cuadra? Ajustar" en el panel) registra la diferencia como "gasto no registrado".

## Criterios de aceptación
- **LIB-1** Una persona solo ve los libros a los que pertenece; el admin no ve movimientos personales ajenos.
- **LIB-2** Registrar a nombre de alguien fuera del hogar no es posible.
- **LIB-3** Si la cuenta mencionada solo existe en otro libro de la persona, el registro va a ese libro.
- **LIB-4** El ajuste de saldo deja la cuenta exactamente en el valor indicado.
- **LIB-5** Los ajustes de un periodo se **netean** (por moneda): bajar a 0 y volver a subir al mismo valor da 0.
  Neto negativo = "Sin registrar" (cuenta como gasto, como antes); neto positivo = "Ajuste a favor", en una línea aparte:
  **nunca** cuenta como ingreso ni en "Quedan". Aplica a Resumen, Movimientos, Reportes y al chat.
- **LIB-6** Ajustar una cuenta **sin movimientos** cambia su saldo inicial (es la plata con la que arranca), no crea un movimiento.
- **LIB-7** Saldo insuficiente: si un gasto o movimiento deja una cuenta de plata (efectivo, banco, billetera, ahorro) en negativo,
  se **avisa sin bloquear**. En el chat no se guarda solo: muestra "⚠️ Efectivo quedaría en −$X" con **Guardar igual** y **Cancelar**.
  En el panel, el formulario vuelve con el aviso y un botón **Guardar igual**. Tarjetas de crédito, deudas y préstamos no avisan.
