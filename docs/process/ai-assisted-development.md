# Desarrollo asistido con IA

VIA se construye con un asistente de IA (Claude Code) bajo un proceso **guiado por especificaciones**.
La IA escribe gran parte del código; las decisiones, la revisión y la responsabilidad son humanas.

## Ciclo

```mermaid
flowchart LR
  A[Necesidad del usuario] --> B[Spec con criterios de aceptación]
  B --> C{Revisión humana}
  C -- cambios --> B
  C -- aprobada --> D[Plan de implementación]
  D --> E[Código + pruebas que citan los criterios]
  E --> F[Verificación: typecheck, pruebas, simulación, revisión visual]
  F --> G{Revisión humana del diff}
  G -- cambios --> E
  G -- ok --> H[Commit con referencia a la spec]
  H --> I[Uso real / retroalimentación]
  I --> A
```

## Reglas

1. **La spec es el contrato.** La IA no agrega funciones fuera de la spec; si descubre que falta algo, propone cambiar la spec.
2. **Todo criterio de aceptación tiene una prueba.** Unitarias para el dominio; la simulación (`scripts/simulate.mjs`) para flujos completos de chat y panel.
3. **Decisiones con contexto.** Cuando hay opciones reales (plataforma, framework, modelo de datos), se escribe un ADR con alternativas y consecuencias.
4. **Verificar, no suponer.** La IA ejecuta las pruebas y la simulación, y revisa la interfaz en un navegador antes de dar algo por terminado.
   Los errores encontrados así se documentan (ver ejemplos abajo).
5. **Privacidad.** El repositorio es público: la IA trabaja con datos ficticios; nunca copia datos reales de la familia a código, pruebas o commits.
6. **El humano decide lo irreversible**: commits, push, despliegues y cambios en servicios externos.

## Ejemplos reales de errores atrapados por el proceso (iteración 1)

| Error | Cómo se detectó | Corrección |
|---|---|---|
| "30000 regalo tía" se guardaba como **ingreso** (la palabra activaba una categoría de ingreso) | Simulación | Las categorías solo se buscan del mismo tipo; prueba `CHAT-5` |
| Al invitar desde el bot, los gastos del invitado iban a su libro personal en vez de la casa | Simulación | Se asigna el libro del hogar; verificación en la simulación |
| El manejador de errores convertía el rechazo CSRF (403) en un 500 | Simulación de seguridad | Respetar `HTTPException`; verificación CSRF |
| Datos reales del Excel de ejemplo quedaron en el README público | Auditoría antes de publicar | Reemplazo por datos ficticios, reescritura del commit, regla en `CLAUDE.md` y control en CI (POR-7) |

## Qué se le pide a la IA en cada tarea

- Leer `CLAUDE.md` y la spec correspondiente.
- Proponer el plan antes de tocar código cuando el cambio es grande.
- Mantener las capas (spec 010) y los límites de tamaño de archivo.
- Terminar con: qué cambió, qué se verificó y qué no.
