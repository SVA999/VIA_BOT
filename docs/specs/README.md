# Especificaciones

Cada spec describe **qué** debe hacer VIA y **cómo se verifica**, antes de escribir código.
Los criterios de aceptación tienen un identificador (`UI-3`) que se cita en pruebas y commits.

| Spec | Tema | Estado | Iteración |
|---|---|---|---|
| [001](001-registro-por-chat.md) | Registro por chat (rápido, IA, fotos) | Implementada | 1 |
| [002](002-libros-y-cuentas.md) | Libros, cuentas, personas y hogares | Implementada | 1 |
| [003](003-deudas.md) | Deudas (lo que debo) | Implementada (separada de préstamos en la iteración 2) | 1 → 2 |
| [004](004-prestamos.md) | Préstamos (lo que me deben) | Implementada | 2 |
| [005](005-panel-ui.md) | Panel: mobile first, menú, botón flotante, íconos, accesibilidad | Implementada | 2 |
| [006](006-categorias-globales.md) | Categorías globales ordenadas por uso | Implementada | 2 |
| [007](007-movimientos.md) | Movimientos por año y mes, filtros avanzados | Implementada | 2 |
| [008](008-reportes.md) | Reportes del año (web) y del chat | Implementada | 2 |
| [009](009-paginacion.md) | Paginación en todas las listas | Implementada | 2 |
| [010](010-arquitectura.md) | Refactor por capas (sin cambiar comportamiento) | Implementada | 2 |
| [011](011-portafolio-y-calidad.md) | Nombre VIA, CI, licencia, demo y README de portafolio | Implementada | 2 |
| [012](012-movimientos-programados.md) | Movimientos programados: ingresos, suscripciones, cuotas y bonos | Implementada | 3 |

## Plantilla

```markdown
# NNN — Título
- Estado: propuesta | aprobada | implementada
- Relacionado: ADR-xxxx, spec yyy

## Objetivo        (qué problema resuelve y para quién)
## Alcance         (qué entra / qué no)
## Comportamiento  (reglas, pantallas, mensajes)
## Criterios de aceptación
- **XX-1** Dado … cuando … entonces …
## Preguntas abiertas
```

## Orden de implementación propuesto (iteración 2)

1. **010 Arquitectura** — primero el refactor, protegido por la simulación actual (sin cambios visibles).
2. **006 Categorías globales** — cambia el esquema; mejor antes de construir pantallas nuevas.
3. **005 Panel UI** — base visual (tokens, menú, botón flotante, íconos, componentes).
4. **009 Paginación** → **007 Movimientos** → **003/004 Deudas y préstamos** → **008 Reportes**.
5. **011 Portafolio y calidad** — nombre, CI, demo y README final.
