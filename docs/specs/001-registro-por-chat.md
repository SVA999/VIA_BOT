# 001 — Registro por chat

- Estado: implementada (iteración 1)
- Relacionado: ADR-0003, ADR-0004

## Objetivo
Registrar gastos, ingresos y movimientos escribiéndole al bot como se le escribiría a una persona.

## Comportamiento
- Lector rápido (sin IA): monto (`45000`, `45mil`, `45k`, `1,5 millones`), categoría por palabras clave, cuenta por nombre o alias (incluye frases como "tarjeta bancolombia"), fecha (`ayer`, `el lunes`, `15/12`), persona del hogar (`mamá 20000 droguería`), libro (`casa`, `personal`).
- **Cuenta obligatoria**: si el libro tiene varias cuentas y el mensaje no dice cuál, el bot muestra botones de cuentas; un toque guarda.
- Si falta la categoría: botones de categorías; un toque guarda.
- Monto dudoso (`50 almuerzo`): pregunta `Eran $50.000` / `Guardar $50`.
- Texto libre, varios montos o fotos/PDF → IA → borrador para confirmar.
- Tras guardar: `Deshacer` y `Corregir` (categoría, cuenta, monto, fecha, libro, persona, tipo).
- Recordatorio diario a la hora de cada persona; resumen semanal (domingo) y mensual (día 1).

## Criterios de aceptación (cubiertos por `test/quick.test.ts` y `scripts/simulate.mjs`)
- **CHAT-1** `45000 mercado efectivo` se guarda sin preguntar y sin IA.
- **CHAT-2** `45000 mercado` en un libro con varias cuentas muestra botones de cuentas; un toque guarda.
- **CHAT-3** `38500 gasolina tarjeta bancolombia` elige la cuenta de varias palabras.
- **CHAT-4** `bancolombia/efectivo` no se toma como movimiento: pregunta.
- **CHAT-5** `30000 regalo tía efectivo` es gasto aunque "regalo" active una categoría de ingreso.
- **CHAT-6** Monto pequeño sin "mil" no se guarda solo.
- **CHAT-7** Un desconocido recibe "bot privado"; una invitación no se reutiliza.
- **CHAT-8** El recordatorio no se repite el mismo día.
- **CHAT-9** El signo del monto vale en cualquier posición: `2/12 +1750000 salario nequi` y `salario +1750000 nequi` son ingresos;
  `-45000` es gasto. Un `+` o `-` que no va pegado a un número no cambia el tipo.
- **CHAT-10** La IA nunca deja el chat colgado: cada intento tiene un tiempo límite (20 s). Si el modelo está saturado o no responde
  (429, 5xx o tiempo agotado), se intenta el siguiente modelo de la lista; si todos fallan, el bot pide escribir el gasto a mano.
  Gemini usa primero `gemini-flash-lite-latest` (pequeño, rápido y de bajo costo) y luego `gemini-flash-latest`; `GEMINI_MODEL` cambia el primero.
- **CHAT-11** *(descartada: ADR-0009 rechazada)* Con `AI_PROVIDER=workers`, el texto libre y las fotos se leen con Workers AI, sin clave de API.
  Usa primero `@cf/google/gemma-4-26b-a4b-it` y de respaldo `@cf/meta/llama-4-scout-17b-16e-instruct` (mismas reglas de CHAT-10);
  `WORKERS_AI_MODEL` cambia el primero. Devuelve el mismo esquema que los demás proveedores y nunca guarda sin confirmar.
  Se acepta si, con 10 recibos y 10 frases **ficticias** (`scripts/ai-eval.mjs`), acierta monto y tipo en al menos 8 de cada 10
  y la categoría en al menos 7 de cada 10; el informe dice también el tiempo y las neuronas por lectura.
