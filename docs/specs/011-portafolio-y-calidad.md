# 011 — Nombre VIA, calidad y presentación de portafolio

- Estado: implementada (iteración 2)

## Objetivo
Que alguien que revisa el repositorio entienda en 2 minutos qué es VIA, cómo está construido y cómo se usó la IA,
y pueda probarlo sin cuentas ni claves.

## Criterios de aceptación
- **POR-1** El proyecto se llama **VIA** en todo: README, interfaz, bot, `package.json`, `wrangler.jsonc` (worker `via`, base `via`).
- **POR-2** README de portafolio: qué problema resuelve, capturas (móvil y escritorio, tomadas del modo demo) y una conversación de ejemplo del chat, características, arquitectura (diagrama), stack y por qué, decisiones (enlaces a ADR), seguridad, cómo correrlo en 3 comandos, cómo se desarrolló con IA.
  El GIF del chat requiere el bot real de Telegram: lo graba el humano con datos ficticios (`docs/img/chat.gif`) y reemplaza la conversación de ejemplo.
  Las guías largas (uso del bot, instalación y despliegue) van en `docs/` para que el README se lea en 2 minutos.
- **POR-3** **Modo demo** sin claves: `npm run demo` levanta la simulación con una familia ficticia (datos variados de 3 meses) y abre el panel.
- **POR-4** CI en GitHub Actions en cada push y PR: typecheck, pruebas unitarias, simulación completa. Insignia en el README.
- **POR-5** `LICENSE` (MIT) y atribución de Lucide (ISC).
- **POR-6** `CHANGELOG.md` por iteración, vinculado a las specs.
- **POR-7** Ningún dato real en el repositorio: una prueba/CI revisa patrones de secretos (tokens de Telegram, claves de Anthropic/Google) en los archivos versionados.
- **POR-8** Convenciones de commits (`tipo(área): descripción [SPEC-ID]`) documentadas en `CLAUDE.md`.

## Sugerencia
Renombrar el repositorio de GitHub a `via` (el nombre actual tiene un error de tipeo: "Finace").
