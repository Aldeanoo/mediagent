# Marketing OS Web — Sistema visual (`DESIGN.md`)

Documento de referencia para los tokens compartidos en `app/globals.css`, las primitivas de `components/ui/**` y los criterios editoriales de la landing pública, autenticación y onboarding.

---

## 1. Referencias estudiadas y qué tomamos de cada una

| Referencia | Qué observamos | Qué aplicamos en Marketing OS |
|---|---|---|
| **Linear** | Titular directo de una frase sin adjetivos vacíos, bordes hairline de `1px`, contención visual y producto real como protagonista. | Hero con afirmación concreta en 1 titular + 1 frase, divisores estructurales de `1px` y eliminación de tarjetas repetitivas y adornos decorativos. |
| **Vercel** | Bloques de código y CLI legibles en superficie oscura con precisión monoespaciada y navegación superior mínima. | Bloque real de `.mcp.json`, comando `marketing-os link` y flujo de Deska en `JetBrains Mono` con botón de copia real y cabecera limpia de 3 enlaces. |
| **Frame.io y Descript** | El vídeo es prueba de producto, no adorno: revisiones numeradas, códigos de tiempo y comentarios atados a un fotograma o corte exacto. | Vista previa fiel de Content Studio con tira de fotogramas reales (`00:00`–`00:32`), checklist de QA y correspondencia directa entre feedback en v1 y regla en v2. |
| **Captions y Opus Clip** | Presentación limpia de formato vertical `9:16` con control de audio/progreso y comparación tangible de antes y después. | Reproductor `9:16` del reel aprobado real en el hero (autoplay silenciado + cambio a versión con audio al mismo segundo) y comparativa real `v1` vs `v2`. |
| **Arc** | Calidez humana y sensación táctil sin perder rigor de herramienta profesional. | Transiciones breves y discretas (`150ms`), micro-detalles en estados de foco y formularios sin ruido. |
| **Kinfolk y Bon Appétit** | Papel cálido en lugar de blanco estéril, serif editorial con carácter para titulares, composición asimétrica y fotografía real de oficio. | Fondo `#FAF8F4`, `Fraunces` en titulares con `text-wrap: balance`, fotografía real extraída de cocina en lugar de stock/IA y márgenes generosos. |

---

## 2. Tokens de color y contraste (WCAG AA+)

Todos los nombres de variable CSS y `@theme inline` son compatibles hacia atrás con las vistas `/app/*`.

| Token CSS | Clase Tailwind | Hex | Uso y contraste mínimo |
|---|---|---|---|
| `--surface-canvas` | `bg-canvas` | `#FAF8F4` | Papel crema principal de página. |
| `--surface-panel` | `bg-panel` | `#FFFFFF` | Superficies elevadas, formularios y tarjetas de estudio. |
| `--surface-muted` | `bg-muted` | `#F2EDE4` | Bandas secundarias y fondos de controles inactivos. |
| `--surface-subtle` | `bg-subtle` | `#EAE3D7` | Estados hover en botones secundarios y rieles. |
| `--surface-border` | `border-border` | `#E3DBCD` | Divisores hairline `1px` estándar. |
| `--surface-border-strong` | `border-border-strong` | `#CFC5B3` | *(Nuevo)* Borde de énfasis en hover de controles y campos. |
| `--surface-code` | `bg-code` | `#1A1613` | *(Nuevo)* Superficie cálida casi negra para marcos `9:16` y código real. |
| `--surface-code-elevated` | `bg-code-elevated` | `#241F1B` | *(Nuevo)* Barra superior y pestañas dentro de bloques de código. |
| `--surface-code-border` | `border-code-border` | `#332C26` | *(Nuevo)* Hairline `1px` dentro de superficies oscuras. |
| `--ink` | `text-ink` | `#1D1916` | Texto principal (~15.7:1 sobre canvas, ~17.5:1 sobre panel). |
| `--ink-muted` | `text-ink-muted` | `#5B5249` | Texto secundario (~7.3:1 sobre canvas, ~7.8:1 sobre panel). |
| `--ink-subtle` | `text-ink-subtle` | `#6D6359` | Metadatos y ayudas (~5.5:1 sobre canvas, ~5.0:1 sobre muted — supera AA 4.5:1). |
| `--accent` | `bg-accent` / `text-accent` | `#B83823` | Terracota de marca (~5.2:1 con texto blanco, ~5.0:1 sobre canvas). |
| `--accent-hover` | `bg-accent-hover` | `#962B19` | Estado hover de acciones primarias. |
| `--accent-soft` | `bg-accent-soft` | `#F8E8E4` | Tinte suave de selección y estados activos. |
| `--status-ok` | `text-ok` / `bg-ok` | `#256045` | Oliva sobrio para estados aprobados y QA verificado (~6.7:1 sobre canvas). |
| `--status-ok-soft` | `bg-ok-soft` | `#E6F2EC` | Fondo suave de confirmación / regla activa. |
| `--status-warn` | `text-warn` | `#8A520D` | Ámbar oscuro para estados pendientes y aviso de ejemplo (~5.8:1 sobre `warn-soft`). |
| `--status-warn-soft` | `bg-warn-soft` | `#FBF1DD` | Fondo suave de ejemplo y advertencias. |
| `--status-error` | `text-error` | `#A62626` | Error de formulario o validación (~6.0:1 sobre `error-soft`). |
| `--status-error-soft` | `bg-error-soft` | `#FBE9E9` | Fondo de alertas de error. |

---

## 3. Escala tipográfica y ritmo

- **Titulares (`--font-display` · Fraunces, pesos 500/600/700)** — siempre con `letter-spacing: -0.02em` y `text-wrap: balance`:
  - `h1` hero: `clamp(2.25rem, 4.1vw, 3.5rem)` (`36px`–`56px`), `leading-[1.06]`.
  - `h2` sección: `clamp(1.75rem, 2.7vw, 2.375rem)` (`28px`–`38px`), `leading-[1.12]`.
  - `h3` subsección / tarjeta: `1.125rem`–`1.25rem` (`18px`–`20px`), `leading-snug`.
- **Interfaz y cuerpo (`--font-sans` · Plus Jakarta Sans, pesos 400/500/600/700)** — párrafos con `text-wrap: pretty` y longitud máxima `56–65ch`:
  - Subtítulo principal: `1.0625rem`–`1.125rem` (`17px`–`18px`), `leading-[1.6]`.
  - Cuerpo: `0.9375rem` / `0.875rem` (`15px` / `14px`), `leading-[1.6]`.
  - Metadatos y etiquetas: `0.75rem` (`12px`), en caja de oración (evitamos etiquetas decorativas todo en mayúsculas).
- **Datos y código (`--font-mono` · JetBrains Mono, pesos 400/500)**:
  - Reservado exclusivamente para IDs del contrato (`cnt_…`, `rev_…`, `rul_…`), códigos de tiempo (`00:00–00:02.6`), especificaciones técnicas (`720×1280 · 30 fps`) y bloques de código reales (`.mcp.json`, CLI). Siempre con `tabular-nums`.

---

## 4. Retícula, radios, bordes y sombras

- **Retícula base 4 / 8 px**:
  - Contenedor principal: `max-w-6xl` (`1152px`), márgenes laterales `px-5 sm:px-8`.
  - Ritmo vertical de secciones: `py-16 sm:py-24` (`64px` / `96px`).
  - Alturas de controles unificadas: `sm = 32px (h-8)`, `md = 40px (h-10)`, `lg = 44px (h-11)`. Inputs y selects usan `40px (h-10)` para alinear exactamente con botones `md`.
- **Escala única de radios**:
  - `--radius-sm`: `6px` (`0.375rem`) — chips de código, checkboxes, etiquetas compactas.
  - `--radius-md`: `10px` (`0.625rem`) — botones, inputs, selects, pestañas internas.
  - `--radius-lg`: `14px` (`0.875rem`) — tarjetas, paneles de estudio, contenedores de formulario.
  - `--radius-frame`: `22px` (`1.375rem`) — marco `9:16` del reel vertical.
- **Bordes y sombras**:
  - Bordes hairline `1px` (`border-border` / `border-border-strong`) como estructura principal.
  - Dos únicas elevaciones sutiles: `.shadow-panel` (hojas de formulario y botones primarios) y `.shadow-frame` (marco físico del reel `9:16`).

---

## 5. Accesibilidad y movimiento

- **Foco visible**: `:focus-visible` con `2px solid var(--accent)` y `outline-offset: 2px` en toda la app.
- **`prefers-reduced-motion: reduce`**: desactiva transiciones/animaciones en CSS y evita el `autoplay` del vídeo del hero, mostrando `poster.webp` en pausa con botón explícito de reproducción.
- **Activos reales de ejemplo**: todos los recursos de `public/demo/landing/` provienen del reel real aprobado y la revisión 1 de **Pizzeria Fuoco Lento** (negocio ficticio siempre etiquetado como «Ejemplo»).
