# 006 — Categorías globales ordenadas por uso

- Estado: implementada (iteración 2)
- Relacionado: ADR-0005, ADR-0008

## Objetivo
Una sola lista de categorías para toda la familia, sin configurar "orden", y con los botones más útiles primero.

## ¿Qué era el "Orden"?
Era la posición de la categoría en los botones del chat y en las listas (1 = primero). Era manual y confuso: **se elimina**.

## Comportamiento
- Tabla `categories` sin `book_id`: cada categoría tiene nombre, tipo (gasto/ingreso), emoji, palabras clave y estado (activa/archivada).
- Orden automático en botones y listas: más usadas en ese libro en los últimos 90 días primero; luego alfabético.
- En el chat se muestran como máximo 8 botones + "Ver todas".
- Solo el admin crea, edita o archiva. Archivar no borra el historial.

## Lista inicial (fusión de las plantillas actuales, sin "Deudas": los abonos ya no son gastos sueltos)
Gastos: Mercado, Comida fuera, Servicios, Arriendo, Transporte, Vehículo, Salud, Educación, Hogar, Cuidado familiar, Ropa, Suscripciones, Salidas, Regalos, Antojos, Donaciones, Mascotas, Otros.
Ingresos: Salario, Ventas, Otros ingresos.

## Criterios de aceptación
- **CAT-1** Una categoría creada por el admin aparece en todos los libros (chat y panel).
- **CAT-2** El formulario de categoría no tiene campo "Orden"; tiene: emoji, nombre, tipo, palabras clave (con ayuda: "si alguien escribe esta palabra, va a esta categoría"), activa.
- **CAT-3** Con 3 gastos en "Transporte" y 1 en "Mercado" en los últimos 90 días, los botones del chat muestran Transporte antes que Mercado.
- **CAT-4** Dos categorías no pueden tener la misma palabra clave (el formulario lo avisa).
- **CAT-5** Archivar una categoría la quita de botones y formularios, pero los movimientos viejos la siguen mostrando.
- **CAT-6** Los reportes de distintos libros usan las mismas categorías (comparables).
- **CAT-7** *(propuesta, iteración 3)* Categoría de ingreso **Bonos** 🎟️ (palabras clave: `bono, bonos, sodexo, tarjeta bono`)
  en la lista inicial, para separar en Reportes los bonos de alimentación o de mercado del salario (spec 012).
