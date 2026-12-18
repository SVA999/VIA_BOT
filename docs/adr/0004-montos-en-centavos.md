# ADR-0004 — Montos como enteros en unidades menores

- **Estado**: aceptada
- **Fecha**: 2026-12-17

## Contexto
Hay cuentas en COP (sin decimales en la práctica) y en USD/EUR (con centavos). Los `float` acumulan errores (0,1 + 0,2 ≠ 0,3).

## Decisión
Todo monto se guarda y calcula como **entero en centavos** (`$45.000 COP = 4_500_000`). Solo se convierte al mostrar (`formatMoney`) o al leer lo que escribe la persona (`parseAmountToken`).
Tope de seguridad: 100 mil millones por movimiento (evita errores de digitación y desbordes).

## Consecuencias
- (+) Sumas exactas; mismo código para todas las monedas.
- (−) Hay que recordar dividir/multiplicar por 100 en los bordes; centralizado en `domain/money.ts`.
