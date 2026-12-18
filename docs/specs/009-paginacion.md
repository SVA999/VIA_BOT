# 009 — Paginación en todas las listas

- Estado: implementada (iteración 2)

## Objetivo
Que ninguna página crezca sin límite (rápida en celulares) y que sea fácil moverse por listas largas.

## Comportamiento
- Paginación en el servidor con `LIMIT/OFFSET` y conteo total; parámetro `?pagina=N` en la URL que conserva los demás filtros.
- Tamaños: movimientos 20; deudas y préstamos 10; administración (personas, cuentas, categorías) 15; chat `/ultimos` 10 con botón "Ver más".
- Componente único `Pagination` (web) y helper `paginate()` (servicios) reutilizados en todas las listas.

## Criterios de aceptación
- **PAG-1** Listas con paginación: Movimientos, Deudas, Préstamos (activos y cerrados), Administrar → Personas, Hogares, Cuentas de un libro, Categorías; y `/ultimos` en el chat.
- **PAG-2** Controles "Anterior" / "Siguiente" + "Página X de Y" + total de elementos; deshabilitados en los extremos; objetivos de 44 px.
- **PAG-3** `pagina` fuera de rango (0, negativa, mayor al total, texto) se corrige a la más cercana válida.
- **PAG-4** Los totales de la página (p. ej. gastos del mes) se calculan sobre todos los resultados, no solo la página visible.
- **PAG-5** La paginación se anuncia a lectores de pantalla (`nav aria-label="Paginación"`, `aria-current` en la página actual).
