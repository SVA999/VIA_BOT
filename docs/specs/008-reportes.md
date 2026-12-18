# 008 — Reportes

- Estado: implementada (iteración 2)
- Relacionado: spec 007

## Objetivo
Entender la tendencia: ¿gastamos más que el año pasado?, ¿en qué mes se fue más?, ¿qué categoría crece?

## Reparto entre chat y web
| | Chat (bot) | Web (Reportes) |
|---|---|---|
| Para qué | Consulta rápida en el momento | Análisis con calma |
| Qué muestra | `/hoy`, `/semana`, `/mes` (ya existen) y **`/anio`** (nuevo, texto corto) | Año completo, comparaciones, tablas y gráficos |
| Automático | Resumen semanal (domingo) y mensual (día 1) — ya existen | — |

## Criterios de aceptación — web
- **REP-1** Página **Reportes** con selector de libro y año.
- **REP-2** Tabla "Mes a mes" (12 filas + total y promedio): ingresos, gastos, abonos a deudas, prestado, devuelto, **quedan**. Es el equivalente a revisar las hojas mensuales del Excel en una sola vista.
- **REP-3** Gráfico de barras SVG ingresos vs. gastos por mes, accesible (tabla equivalente y `title`/`desc` en el SVG).
- **REP-4** "¿En qué se fue la plata?" del año: categorías con total, % y promedio mensual; tocar una lleva a Movimientos filtrados.
- **REP-5** Matriz categoría × mes (las 8 categorías principales) para ver qué crece o baja.
- **REP-6** Por cuenta (cuánto salió y entró de cada una) y, en hogares, por persona.
- **REP-7** Comparación del mes actual con el mes anterior y con el mismo mes del año pasado.
- **REP-8** Exportar el reporte del año en CSV.

## Criterios de aceptación — chat
- **REP-9** `/anio` responde: total de ingresos y gastos del año, mes con más gasto, top 3 categorías, y un botón "Ver reporte completo" (enlace de un solo uso al panel).
