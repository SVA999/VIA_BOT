# ADR-0009 — Workers AI como proveedor de IA en producción

- **Estado**: rechazada (2026-12-18). El dueño del proyecto eligió desplegar con la capa gratuita de Gemini y asumir el riesgo
  de privacidad (ver ADR-0003, punto 4). Queda como análisis para volver a evaluarla.
- **Fecha**: 2026-12-18
- **Modifica**: ADR-0003 (punto 4: qué proveedor se usa con datos reales)

## Contexto
VIA va a producción con datos reales de la familia (recibos con nombres, montos y documentos). ADR-0003 deja la clave gratuita de
Gemini solo para datos ficticios, porque Google puede usar esos datos para entrenar. Claude Haiku cuesta poco, pero no es cero,
y la meta del proyecto es costo ~0.

Workers AI corre en la misma cuenta de Cloudflare que el Worker:
- **Privacidad**: Cloudflare declara que no entrena con lo que procesa Workers AI y que no retiene los datos más de lo necesario.
  Hubo un incidente reportado en 2026 de respuestas cruzadas entre clientes en un modelo puntual; se tiene en cuenta, pero no
  cambia la conclusión frente a la alternativa gratuita.
- **Costo**: 10.000 neuronas gratis al día. Un recibo gasta del orden de decenas de neuronas, así que el uso familiar queda dentro
  de lo gratuito.
- **Integración**: se usa con un *binding* (`env.AI`), sin clave de API que guardar ni enviar.

## Opciones (modelos revisados el 2026-12-18)

| Modelo | Imagen | Salida estructurada | USD por M (entrada / salida) | Notas |
|---|---|---|---|---|
| `@cf/google/gemma-4-26b-a4b-it` | Sí (mensajes con `image_url`) | `json_schema` | 0,10 / 0,30 | Razonamiento activado por defecto (se puede apagar) |
| `@cf/meta/llama-4-scout-17b-16e-instruct` | Sí (mensajes con `image_url`) | `json_schema` | 0,27 / 0,85 | |
| `@cf/qwen/qwen3.8-27b` | Sí (mensajes con `image_url`) | `json_schema` | 0,45 / 3,20 | Razonamiento alto por defecto: más lento y caro |
| `@cf/meta/llama-3.2-11b-vision-instruct` | Sí (campo `image` en bytes, obsoleto) | No figura | 0,05 / 0,68 | Requiere aceptar la licencia de Meta; formato viejo |
| `@cf/moondream/moondream3.1-9B-A2B` | Sí | No (preguntas sueltas) | 0,30 / 1,00 | No es un modelo de chat |
| `@cf/cloudflare/clef-flash` | Sí | No (probabilidades por opción) | 0,038 / — | Clasifica, no extrae datos |
| `@cf/swiss-ai/apertus-v1.5-8b` | Figura | No figura | No figura | Acceso con formulario |

Los tres primeros usan el **mismo formato** de entrada (mensajes con `image_url`) y de salida (`response_format` con `json_schema`),
así que cambiar entre ellos es cambiar un texto de configuración.

## Decisión
1. Nuevo proveedor `workers` en `src/infra/ai/workers-ai.ts`, con el mismo puerto `AiExtractor` y el mismo esquema de salida
   (`domain/parsing/ai-schema.ts`) que Claude y Gemini.
2. Modelos en orden de intento (como CHAT-10): **Gemma 4 26B** primero (el más barato con salida estructurada) y **Llama 4 Scout**
   de respaldo. `WORKERS_AI_MODEL` cambia el primero sin tocar código.
3. En producción `AI_PROVIDER = "workers"`. Gemini queda solo para pruebas con datos ficticios; Claude, como opción paga.
4. Se adopta solo si la prueba con recibos ficticios (spec 001, CHAT-11) lee bien al menos 8 de cada 10 recibos. Si no, se despliega
   sin IA (el lector rápido sigue funcionando) y esta ADR queda rechazada.

## Consecuencias
- (+) Costo cero con el uso de la familia; los datos no salen de Cloudflare ni se usan para entrenar.
- (+) Sin claves de IA en producción.
- (+) Cambiar de modelo es cambiar `WORKERS_AI_MODEL`; cambiar de proveedor es cambiar `AI_PROVIDER`.
- (−) Calidad menor que Claude o Gemini Flash en fotos difíciles; se mitiga porque la IA nunca guarda sola (ADR-0003) y el bot
  pide escribir el gasto a mano si no entiende.
- (−) En `wrangler dev` el binding llama al servicio real y consume neuronas de la cuenta.
