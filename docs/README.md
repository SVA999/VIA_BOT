# Documentación de VIA

| Documento | Contenido |
|---|---|
| [vision.md](vision.md) | Problema, usuarios, principios y alcance |
| [architecture.md](architecture.md) | Capas, flujo de un registro, modelo de datos |
| [specs/](specs/README.md) | Especificaciones con criterios de aceptación (qué se construye y cómo se verifica) |
| [adr/](adr/) | Registros de decisiones de arquitectura |
| [process/ai-assisted-development.md](process/ai-assisted-development.md) | Cómo se desarrolla con IA |
| [guia-de-uso.md](guia-de-uso.md) | Cómo usar el bot y el panel (para la familia) |
| [instalacion.md](instalacion.md) | Probar en el PC, conectar un bot real y desplegar en Cloudflare |

## Decisiones (ADR)

| ADR | Decisión | Estado |
|---|---|---|
| [0001](adr/0001-cloudflare-workers-d1.md) | Cloudflare Workers + D1 | Aceptada |
| [0002](adr/0002-hono-ssr-mejora-progresiva.md) | Hono JSX SSR + mejora progresiva (sin SPA) | Aceptada |
| [0003](adr/0003-ia-hibrida-intercambiable.md) | Reglas primero, IA solo cuando aporta, proveedor intercambiable | Aceptada |
| [0004](adr/0004-montos-en-centavos.md) | Montos en centavos | Aceptada |
| [0005](adr/0005-categorias-globales.md) | Categorías globales ordenadas por uso | Aceptada |
| [0006](adr/0006-seguridad-del-panel.md) | Acceso sin contraseñas | Aceptada |
| [0007](adr/0007-iconos-lucide.md) | Íconos Lucide; emojis solo como contenido | Aceptada |
| [0008](adr/0008-esquema-antes-del-despliegue.md) | Esquema consolidado hasta v1.0 | Aceptada |
| [0009](adr/0009-workers-ai-para-produccion.md) | Workers AI como IA en producción | Rechazada |
