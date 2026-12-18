# ADR-0005 — Categorías globales, ordenadas por uso

- **Estado**: aceptada (implementada en la iteración 2)
- **Fecha**: 2026-12-18

## Contexto
Hoy cada libro (personal u hogar) tiene su propia copia de categorías. Consecuencias: "Mercado" existe varias veces,
los reportes entre libros no se pueden comparar y el administrador debe editar lo mismo en varios lugares.
Además existe un campo "Orden" (posición en los botones) que nadie entiende.

## Opciones
1. Categorías por libro (actual).
2. **Categorías globales** para toda la familia.
3. Globales + categorías propias por libro (híbrido).

## Decisión
Opción 2. Una sola lista, administrada por el admin. Se elimina el campo "Orden": las categorías se ordenan
**automáticamente por uso** en los últimos 90 días (en ese libro), y alfabéticamente si no hay uso.
Así los botones del chat muestran primero lo que cada persona usa más, sin configurar nada.

## Consecuencias
- (+) Reportes comparables entre libros; menos configuración; botones más útiles.
- (−) Una categoría muy personal (p. ej. "Moto") aparece también en la casa. Mitigación: solo se muestran en botones
  las categorías usadas en ese libro + las más comunes; el resto queda en "Ver todas".
- Opción 3 queda como evolución si aparece una necesidad real.
