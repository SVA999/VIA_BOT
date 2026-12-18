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
