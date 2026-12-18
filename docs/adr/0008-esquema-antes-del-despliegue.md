# ADR-0008 — Esquema consolidado hasta el primer despliegue

- **Estado**: aceptada
- **Fecha**: 2026-12-18

## Contexto
El esquema cambia rápido mientras no hay datos reales (categorías globales, tipos de cuenta). Una cadena de migraciones
para datos que no existen solo agrega ruido.

## Decisión
- Hasta la versión **1.0** (primer despliegue con datos reales), `migrations/0001_init.sql` se edita directamente y las bases
  locales y de simulación se recrean.
- Desde 1.0, **las migraciones aplicadas son inmutables**: todo cambio es una migración nueva (`0002_…`), probada contra una copia de datos.

## Consecuencias
- (+) Historial de esquema limpio para el lanzamiento.
- (−) Quien tenga una base local vieja debe recrearla (`npm run db:migrate:local` tras borrar `.wrangler/`), documentado en el README.
