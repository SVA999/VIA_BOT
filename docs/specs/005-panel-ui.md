# 005 — Panel: mobile first, claro y accesible

- Estado: implementada (iteración 2)
- Relacionado: ADR-0002, ADR-0007, spec 009

## Objetivo
Que una persona no técnica entienda en segundos cómo va la plata y pueda registrar o corregir algo sin ayuda, desde el celular.

## Alcance
Rediseño visual y de interacción de todas las páginas del panel. No cambia reglas de negocio.

## Estructura (mobile first)

```
┌───────────────────────────┐        Escritorio (≥ 1024 px)
│ ☰  VIA          Diciembre │        ┌────────┬──────────────────────────┐
├───────────────────────────┤        │ VIA    │  Resumen        [+ Registrar]
│ Casa · Personal  (chips)  │        │ Resumen│  ┌────┐┌────┐┌────┐      │
│ ┌───────────┐┌──────────┐ │        │ Movim. │  │Gast││Ingr││Qued│      │
│ │ Gastos    ││ Ingresos │ │        │ Report.│  └────┘└────┘└────┘      │
│ │ $1.235.000││$2.400.000│ │        │ Deudas │  …                       │
│ └───────────┘└──────────┘ │        │ Préstam│                          │
│ ┌───────────────────────┐ │        │ Admin  │                          │
│ │ Quedan     $1.165.000 │ │        └────────┴──────────────────────────┘
│ └───────────────────────┘ │
│ ¿En qué se fue la plata?  │
│ ▓▓▓▓▓▓▓░░ Mercado  36 %   │
│ …                         │
│                      (＋)  │  ← botón flotante "Registrar"
└───────────────────────────┘
```

## Criterios de aceptación

### Navegación
- **UI-1** En pantallas < 1024 px, la barra superior muestra la marca **VIA**, el periodo y un botón de **menú hamburguesa** (ícono + etiqueta accesible "Abrir menú").
  El menú se abre como panel lateral con: Resumen, Movimientos, Reportes, Deudas, Préstamos, Administrar (solo admin), Salir.
  Se cierra con el botón, tocando fuera o con `Esc`; mantiene el foco dentro mientras está abierto; `aria-expanded` refleja el estado; la página actual tiene `aria-current="page"`.
- **UI-2** En ≥ 1024 px el menú es una barra lateral fija (sin hamburguesa).
- **UI-3** Sin JavaScript el menú sigue funcionando (enlace a `#menu` o `<details>`).

### Acción principal: Registrar
- **UI-4** Un **botón flotante** "Registrar" (ícono `plus` + texto en ≥ 640 px) visible en todas las páginas, abajo a la derecha, con el **color de acción** (distinto del de navegación), sombra y 56 px de alto.
  En escritorio también aparece en la barra superior.
- **UI-5** Abre una **hoja inferior** (en móvil) o un diálogo (escritorio) con el formulario. Sin JS, lleva a la página `/registrar`.
- **UI-6** El formulario empieza con un **selector de tipo** de 3 botones: Gasto · Ingreso · Movimiento.
  - Gasto/Ingreso: Monto, Categoría (solo las del tipo), Cuenta (solo cuentas con plata), Detalle, Fecha, ¿De quién? (solo en libros del hogar).
  - Movimiento: Monto, Desde, Hacia, Detalle, Fecha. **Los campos de movimiento están ocultos** si el tipo es Gasto/Ingreso y viceversa (los ocultos se desactivan para no enviarse).
  - En "Hacia" **no aparece la cuenta elegida en "Desde"** (se actualiza al cambiar). El servidor también lo valida.
- **UI-7** El monto usa teclado numérico (`inputmode="decimal"`) y muestra el valor formateado debajo mientras se escribe ("$45.000").
- **UI-8** Al guardar: el botón muestra "Guardando…" y se desactiva (evita doble envío); luego aparece un aviso de confirmación.

### Retroalimentación
- **UI-9** Todo elemento interactivo tiene estados *hover*, *active* (leve hundimiento) y *focus-visible* (anillo de 3 px con contraste AA).
- **UI-10** Movimiento con propósito (revisión con los principios de Emil Kowalski): curvas *ease-out* fuertes; todo lo tocable se encoge un poco al presionar (`scale(0.97)`);
  la hoja Registrar y el menú usan una curva tipo cajón (≈ 340 ms) con fondo que aparece con fundido; el diálogo de confirmar aparece desde el centro;
  los avisos salen más rápido de lo que entran. Las tarjetas **no** se animan en cada página (se ven decenas de veces al día); solo los KPI tienen una entrada breve.
  Los efectos de hover con movimiento solo aplican con mouse (`hover: hover`). Con `prefers-reduced-motion: reduce` se desactivan.
- **UI-11** Avisos (*toasts*) arriba en móvil, con ícono, color por tipo (éxito, advertencia, error), `role="status"`/`aria-live="polite"`, y se ocultan a los 5 s (se pueden cerrar).
- **UI-12** Acciones destructivas (borrar, cerrar deuda, quitar miembro) piden confirmación en un diálogo accesible (`<dialog>`); sin JS, en una página de confirmación.
- **UI-13** Estados vacíos didácticos: ícono, una frase de qué significa y un botón con la siguiente acción ("Aún no hay gastos este mes. Registra el primero").

### Sistema visual
- **UI-14** *Design tokens* en CSS: colores, espaciado (escala de 4 px), radios, sombras y tipografía del sistema (16 px base, 1,5 de interlineado).
- **UI-15** Paleta de VIA: **blancos, grises y verdes oscuros**, con contraste AA.

  | Uso | Color | Notas |
  |---|---|---|
  | Fondo de la página | `#F4F5F4` gris muy claro | Separa las tarjetas del fondo |
  | Tarjetas y hojas | `#FFFFFF` | |
  | Bordes y divisores | `#E1E5E2` | |
  | Texto principal | `#18211C` casi negro verdoso | |
  | Texto secundario | `#5A6660` gris | ≥ 4,5:1 sobre blanco |
  | **Marca y acción** (botón flotante, Guardar, Registrar) | `#14532D` verde oscuro (hover `#166534`) | Texto blanco ≈ 10:1. Es el **único** elemento de color sólido: así la acción resalta |
  | Navegación | Texto gris oscuro; página actual con fondo `#E7F2EA` (verde muy claro) y barra lateral verde | La navegación no compite con la acción |
  | Encabezado / barra lateral | `#0F2A1D` verde casi negro (escritorio) o blanco con borde (móvil) | |

  Colores de **significado** (solo en montos, íconos pequeños y franjas; nunca como fondo grande):
  Gastos `#B42318` rojo · Ingresos `#15803D` verde · Deudas `#B54708` ámbar · Préstamos `#1D4ED8` azul.
  El significado nunca depende solo del color: siempre va acompañado de signo (+/−), ícono o texto.
- **UI-16** Las secciones se distinguen por **tonos de gris y verde**: fondo gris claro, tarjetas blancas, encabezados de sección con fondo `#EEF1EF`,
  y las tarjetas de resumen con una franja izquierda de 4 px del color de su significado (gastos, ingresos, deudas, préstamos).
- **UI-17** **Sin emojis en la interfaz**: íconos Lucide del sprite (ADR-0007). Excepción: el emoji de cada categoría, que es su identidad.

### Accesibilidad y claridad
- **UI-18** Enlace "Saltar al contenido", *landmarks* (`header`, `nav`, `main`), un `h1` por página, `lang="es"`.
- **UI-19** Objetivos táctiles ≥ 44×44 px; texto mínimo 16 px en campos (evita el zoom en iOS).
- **UI-20** Cada campo con `label` visible; errores junto al campo (`aria-describedby`), no solo arriba.
- **UI-21** Las barras de porcentaje usan `<progress>`/`<meter>` con el valor en texto (no dependen solo del color).
- **UI-22** Lenguaje cotidiano y ayudas cortas bajo los campos difíciles ("Saldo inicial: lo que había en la cuenta el día que empezaste a usar VIA").
- **UI-23** Listas: en móvil como tarjetas (fecha, detalle, categoría, monto); en escritorio como tabla.

### Técnico
- **UI-24** CSS y JS como archivos estáticos (`public/`), sin CDN externos; JS < 10 KB sin dependencias; todo funciona sin JS.
- **UI-25** CSP sin `unsafe-inline` (ni scripts ni estilos en línea).
- **UI-26** Lighthouse móvil: Accesibilidad ≥ 95, Buenas prácticas ≥ 95, Rendimiento ≥ 90 (se documenta el resultado en el README).
- **UI-27** *(propuesta, iteración 3)* El Resumen muestra, junto a "Quedan", el indicador **"Tienen en total"**: la suma de los saldos de
  las cuentas de plata del libro (efectivo, bancos, billeteras, ahorro, bonos), incluido el saldo inicial. No resta deudas ni préstamos
  (tienen su sección). Con varias monedas, muestra la moneda del libro y avisa "+ cuentas en USD". Responde a "¿cuánta plata tenemos?",
  que "Quedan" (solo el mes) no responde.

## Decisiones tomadas
- Paleta: blancos, grises y verdes oscuros (UI-15), definida por el dueño del producto el 2026-12-18.
- Logo: la palabra "VIA" en tipografía del sistema, peso 800, en verde oscuro (sin imagen por ahora).
