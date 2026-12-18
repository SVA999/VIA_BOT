# ADR-0001 — Cloudflare Workers + D1 como plataforma

- **Estado**: aceptada
- **Fecha**: 2026-12-17

## Contexto
La app debe estar siempre disponible (webhook de Telegram, recordatorios), costar ~0 y no depender del PC de nadie.
El volumen es pequeño: una familia, cientos de registros al mes.

## Opciones
1. **Cloudflare Workers + D1** — plan gratuito generoso, cron incluido, SQLite administrado, despliegue con un comando.
2. Servidor propio / PC de la casa — gratis pero se cae cuando se apaga.
3. Google Apps Script + Sheets — visible en hoja de cálculo, pero el webhook de Telegram es poco confiable (redirecciones 302) y es difícil de probar.
4. VPS (Railway, Render, Fly) — más flexible, pero con costo o con "dormido" en planes gratuitos.

## Decisión
Opción 1.

## Consecuencias
- (+) Sin costo, sin mantenimiento de servidores, latencia baja en Colombia.
- (+) Cron nativo para recordatorios.
- (−) Límite de CPU por petición (10 ms en plan gratuito): el trabajo pesado (IA) es I/O y se hace con `waitUntil`.
- (−) D1 es SQLite: sin `ALTER` de restricciones `CHECK`; los cambios de esquema grandes requieren recrear tablas (ver ADR-0008).
