# 007 — Movimientos por año y mes, con filtros avanzados

- Estado: implementada (iteración 2)
- Relacionado: spec 008, spec 009

## Objetivo
Encontrar cualquier movimiento rápido y revisar los meses como en una hoja de cálculo (una "hoja" por mes, un libro por año).

## Comportamiento

```
Movimientos · Casa
[ 2025 | 2026 ▾ ]                             ← año
Ene Feb Mar Abr May Jun Jul Ago Sep Oct Nov [Dic] Año   ← pestañas (desplazables en móvil)
Ingresos $2.400.000 · Gastos $1.235.000 · Neto $1.165.000 · 42 movimientos
[Filtros (2)]                                  ← abre panel de filtros
──────────────
17 dic  Mercado D1            Mercado · Efectivo   −$45.000
16 dic  Recibo de luz         Servicios · Nequi    −$80.000
…
‹ Anterior   Página 1 de 3   Siguiente ›
```

## Criterios de aceptación
- **MOV-1** Selector de **año** (años con movimientos + el actual) y **pestañas de mes** Ene…Dic + "Año completo". El mes actual viene seleccionado. Meses sin movimientos se ven atenuados.
- **MOV-2** Totales del periodo filtrado arriba: ingresos, gastos, neto y cantidad (sobre todos los resultados, no solo la página).
- **MOV-3** Filtros (en un panel plegable que muestra cuántos hay activos): tipo (gasto, ingreso, movimiento, ajuste), categoría, cuenta, persona (hogar), texto en el detalle, monto mínimo y máximo, rango de fechas (reemplaza la pestaña de mes). Botón "Limpiar filtros".
- **MOV-4** Orden: fecha (reciente primero, por defecto) o monto (mayor primero).
- **MOV-5** Los filtros viven en la URL (se pueden guardar o compartir) y se conservan al paginar.
- **MOV-6** Paginación de 20 por página (spec 009).
- **MOV-7** Móvil: tarjetas; escritorio: tabla. Tocar un movimiento abre su edición.
- **MOV-8** "Exportar" descarga en CSV **todos** los resultados filtrados (no solo la página), compatible con Excel en español (separador `;`, BOM UTF-8).
- **MOV-9** Los filtros se validan en el servidor (ids existentes y del libro, montos válidos, fechas válidas); un filtro inválido se ignora y se avisa.
