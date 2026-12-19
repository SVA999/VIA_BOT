# ADR-0003 — Lectura híbrida: reglas primero, IA solo cuando aporta (proveedor intercambiable)

- **Estado**: aceptada
- **Fecha**: 2026-12-17

## Contexto
La meta es costo ~0, pero los padres escriben en lenguaje natural y mandan fotos de recibos.

## Decisión
1. Un **lector por reglas** (sin IA, gratis, determinista y probado) entiende el formato común: `45000 mercado nequi`, `abono moto 250000`, `presté 100000 a Pedro`.
2. Solo si no entiende (texto libre, varios montos, categoría desconocida) o llega una foto/PDF, se llama a la **IA** con *structured outputs* (esquema validado con Zod).
3. La IA **nunca guarda directo**: devuelve un borrador que la persona confirma con un botón.
4. Proveedor intercambiable por configuración (`AI_PROVIDER`): Claude Haiku 5.5 para uso real; Gemini (nivel gratuito) solo para pruebas con datos ficticios, porque Google puede usar esos datos para entrenar.
   *Actualización 2026-12-18*: en producción se usa la capa gratuita de Gemini por decisión explícita del dueño del proyecto,
   que acepta que Google pueda usar esos mensajes y fotos para mejorar sus modelos. Alternativas evaluadas: ADR-0009.
5. A la IA solo se le envían el mensaje y los **nombres** de cuentas, categorías y personas. Nunca saldos, historial ni el token de Telegram.

## Consecuencias
- (+) ~0,1 USD/mes con uso normal; el 80–90 % de los registros no usa IA.
- (+) Comportamiento predecible y probado en el caso común.
- (−) Dos caminos de lectura que mantener; mitigado con pruebas para ambos y un esquema de salida compartido (`domain/ai-schema.ts`).
