# Marketing OS — Sistema visual y de componentes (`DESIGN.md`)

Fuente de verdad del tema **shadcn/ui** (`style: new-york`, `base: radix`, `iconLibrary: lucide`, Tailwind CSS v4) definido en `apps/web/app/globals.css`. Compartido exactamente con las vistas `/app/*` y el Community Panel de Deska.

**Dirección estética:** nivel Linear / Vercel / Resend / Cal.com sobre papel cálido editorial, precisión de herramienta profesional y producto real como protagonista (cero «AI slop», cero degradados decorativos, cero métricas inventadas). Se entrega exclusivamente un tema claro editorial impecable (sin modo oscuro parcial).

---

## 1. Tabla de tokens shadcn/ui (fuente de verdad)

Todos los tokens se definen con su valor **Hex exacto** en `:root` dentro de `apps/web/app/globals.css` y se mapean mediante `@theme inline` (Tailwind CSS v4 soporta modificadores de opacidad directamente sobre variables hex con `color-mix`). Se documenta también el equivalente **OKLCH** y la relación de contraste **WCAG AA/AAA** medida.

| Variable CSS | Utilidad Tailwind | Hex | Equivalente OKLCH | Contraste verificado / Uso |
|---|---|---|---|---|
| `--background` | `bg-background` | `#F7F3EC` | `oklch(0.9653 0.0102 81.80)` | Papel cálido principal de página. |
| `--foreground` | `text-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Tinta principal (**15.81:1** sobre `--background`, **17.20:1** sobre `--card`, AAA). |
| `--card` | `bg-card` | `#FFFDF8` | `oklch(0.9942 0.0069 88.64)` | Superficie elevada de tarjetas, hojas de formulario y estudio. |
| `--card-foreground` | `text-card-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--card` (**17.20:1**, AAA). |
| `--popover` | `bg-popover` | `#FFFDF8` | `oklch(0.9942 0.0069 88.64)` | Menús flotantes, `Select`, `Popover`, `DropdownMenu`, `Sonner`. |
| `--popover-foreground` | `text-popover-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--popover` (**17.20:1**, AAA). |
| `--primary` | `bg-primary` / `text-primary` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Terracota de marca (**5.23:1** sobre `--background`, **5.69:1** sobre `--card`, AA). |
| `--primary-foreground` | `text-primary-foreground` | `#FFF8F0` | `oklch(0.9824 0.0130 71.33)` | Texto sobre `--primary` (**5.50:1**, AA). |
| `--primary-hover` | `bg-primary-hover` | `#9B2D1B` | `oklch(0.4640 0.1488 31.94)` | Estado `:hover` de acciones primarias. |
| `--primary-soft` | `bg-primary-soft` | `#F9E9E5` | `oklch(0.9462 0.0199 30.80)` | Tinte cálido de selección (`::selection`, badges `accent`, toggle activo). |
| `--secondary` | `bg-secondary` | `#EFE8DC` | `oklch(0.9332 0.0177 81.33)` | Botones secundarios y chips neutrales (**14.36:1** con `--foreground`). |
| `--secondary-foreground` | `text-secondary-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--secondary`. |
| `--muted` | `bg-muted` | `#EFE9DF` | `oklch(0.9360 0.0149 80.71)` | Bandas suaves alternadas, rieles de tabs y campos deshabilitados. |
| `--muted-foreground` | `text-muted-foreground` | `#6B6258` | `oklch(0.5015 0.0193 70.30)` | Texto secundario y metadatos (**5.40:1** sobre `--background`, **5.88:1** sobre `--card`, **4.95:1** sobre `--muted`, AA). |
| `--accent` | `bg-accent` | `#EDE4D6` | `oklch(0.9222 0.0211 79.09)` | Hover en controles ghost/outline e ítems de menú (**13.88:1** con `--foreground`). |
| `--accent-foreground` | `text-accent-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--accent`. |
| `--destructive` | `bg-destructive` / `text-destructive` | `#B42318` | `oklch(0.5003 0.1821 29.51)` | Errores y acciones destructivas (**6.47:1** sobre `--card`, **6.24:1** con `--destructive-foreground`, AA). |
| `--destructive-foreground` | `text-destructive-foreground` | `#FFF8F0` | `oklch(0.9824 0.0130 71.33)` | Texto sobre `--destructive`. |
| `--destructive-soft` | `bg-destructive-soft` | `#FBEAE8` | `oklch(0.9493 0.0195 27.10)` | Fondo de alertas de error (`Alert variant="destructive"`). |
| `--border` | `border-border` | `#E4DACB` | `oklch(0.8923 0.0230 78.21)` | Divisores hairline `1px` y bordes de tarjetas. |
| `--input` | `border-input` | `#E4DACB` | `oklch(0.8923 0.0230 78.21)` | Borde estándar de inputs, textareas y selects. |
| `--ring` | `ring-ring` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Anillo y contorno de foco visible (`:focus-visible`). |
| `--success` | `bg-success` / `text-success` | `#5A6B3A` | `oklch(0.5012 0.0747 124.68)` | Oliva editorial para aprobaciones, QA verificado y reglas activas (**5.28:1** sobre `--background`, **5.74:1** sobre `--card`, **5.12:1** sobre `--success-soft`, AA). |
| `--success-foreground` | `text-success-foreground` | `#FFFDF8` | `oklch(0.9942 0.0069 88.64)` | Texto sobre `--success` (**5.74:1**, AA). |
| `--success-soft` | `bg-success-soft` | `#EDF2E5` | `oklch(0.9538 0.0180 123.97)` | Fondo suave de confirmación y `StyleRule` guardada. |
| `--warning` | `bg-warning` / `text-warning` | `#B7791F` | `oklch(0.6264 0.1248 70.45)` | Ocre de aviso para iconos, bordes y estados gráficos (**3.29:1** sobre `--background`, AA gráfico/grande). |
| `--warning-foreground` | `text-warning-foreground` | `#7D4F0E` | `oklch(0.4691 0.0963 68.83)` | Texto de aviso accesible sobre `--warning-soft` (**6.19:1**, AA). |
| `--warning-soft` | `bg-warning-soft` | `#F9F0DD` | `oklch(0.9571 0.0269 85.66)` | Fondo de avisos, etiquetas «Ejemplo» y campos pendientes. |
| `--chart-1` | `bg-chart-1` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Serie 1 — Terracota. |
| `--chart-2` | `bg-chart-2` | `#5A6B3A` | `oklch(0.5012 0.0747 124.68)` | Serie 2 — Oliva. |
| `--chart-3` | `bg-chart-3` | `#B7791F` | `oklch(0.6264 0.1248 70.45)` | Serie 3 — Ocre. |
| `--chart-4` | `bg-chart-4` | `#6B6258` | `oklch(0.5015 0.0193 70.30)` | Serie 4 — Tinta suave. |
| `--chart-5` | `bg-chart-5` | `#C9B9A3` | `oklch(0.7933 0.0353 75.90)` | Serie 5 — Arena. |
| `--sidebar` | `bg-sidebar` | `#F3EEE5` | `oklch(0.9505 0.0131 82.40)` | Fondo de barra lateral de `/app/*`. |
| `--sidebar-foreground` | `text-sidebar-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto de barra lateral (**15.13:1**, AAA). |
| `--sidebar-primary` | `bg-sidebar-primary` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Elemento activo principal en sidebar. |
| `--sidebar-primary-foreground` | `text-sidebar-primary-foreground` | `#FFF8F0` | `oklch(0.9824 0.0130 71.33)` | Texto sobre `--sidebar-primary`. |
| `--sidebar-accent` | `bg-sidebar-accent` | `#E9E1D3` | `oklch(0.9123 0.0207 81.78)` | Hover/selección suave en navegación lateral. |
| `--sidebar-accent-foreground` | `text-sidebar-accent-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--sidebar-accent`. |
| `--sidebar-border` | `border-sidebar-border` | `#E4DACB` | `oklch(0.8923 0.0230 78.21)` | Borde derecho de la barra lateral. |
| `--sidebar-ring` | `ring-sidebar-ring` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Anillo de foco en controles del sidebar. |
| `--surface-code` | `bg-code` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Superficie oscura cálida para marco `9:16` y bloques reales de `.mcp.json` / CLI. |
| `--surface-code-elevated` | `bg-code-elevated` | `#26221F` | `oklch(0.2554 0.0085 56.10)` | Cabecera y pie de bloques de código. |
| `--surface-code-border` | `border-code-border` | `#38322C` | `oklch(0.3204 0.0135 58.20)` | Hairline `1px` interno en bloques oscuros. |
| `--radius` | `rounded-lg` | `0.625rem` (`10px`) | — | Radio base (`sm: 6px`, `md: 8px`, `lg: 10px`, `xl: 14px`, `2xl: 18px`, `frame: 22px`). |

> **Compatibilidad con `/app/*`:** `globals.css` mantiene alias hacia atrás (`--color-canvas`, `--color-panel`, `--color-subtle`, `--color-border-strong`, `--color-ink`, `--color-ink-muted`, `--color-ink-subtle`, `--color-ok`, `--color-ok-soft`, `--color-warn`, `--color-warn-soft`, `--color-error`, `--color-error-soft`) apuntando a los tokens shadcn para que las vistas de `/app/*` sigan compilando sin regresiones durante la migración en paralelo.

---

## 2. Tipografía y escala estricta

Se conservan las tres familias cargadas vía `next/font/google` con `display: "swap"` en `apps/web/app/layout.tsx`:

- **`Fraunces` (`--font-serif` · pesos 500/600/700):** reservada **exclusivamente** para titulares de hero, página y grandes encabezados de sección (`.type-hero`, `.type-display`, `.type-page-title`, `.type-section-title`). Nunca se usa en `CardTitle`, `DialogTitle`, `h3`, botones ni controles de formulario.
- **`Plus Jakarta Sans` (`--font-sans` · pesos 400/500/600/700):** toda la interfaz, `CardTitle`, subtítulos, cuerpo (`65ch` máx. con `text-wrap: pretty`), formularios y navegación.
- **`JetBrains Mono` (`--font-mono` · pesos 400/500):** exclusivamente datos técnicos (IDs del contrato `cnt_…`/`rev_…`/`rul_…`, códigos de tiempo `00:00–00:02.6`, rutas `workspaces/<slug>/` y bloques de código reales), siempre con `tabular-nums`.

### Escala estricta (`12 / 13 / 14 / 16 / 20 / 24 / 32 / 48 / 64` px)

| Nivel | Utilidad / Clase | Tamaño | Familia | Tracking / Reglas |
|---|---|---|---|---|
| Hero `h1` | `.type-hero` | `clamp(32px, 4.2vw, 64px)` | Fraunces (600) | `-0.03em`, `line-height: 1.05`, `text-wrap: balance` |
| Sección `h2` | `.type-display` | `clamp(32px, 3vw, 48px)` | Fraunces (600) | `-0.025em`, `line-height: 1.08`, `text-wrap: balance` |
| Página `h1` (Auth/Onboarding) | `.type-page-title` | `32px` | Fraunces (600) | `-0.022em`, `line-height: 1.12`, `text-wrap: balance` |
| Sección secundaria `h2` | `.type-section-title` | `clamp(24px, 2.2vw, 32px)` | Fraunces (600) | `-0.02em`, `line-height: 1.14`, `text-wrap: balance` |
| Subtítulo / `CardTitle` principal | `.type-heading` / `text-xl` | `20px` | Plus Jakarta Sans (600) | `-0.015em`, `line-height: 1.28` |
| Cuerpo principal / Lead | `.type-lead` / `text-base` | `16px` | Plus Jakarta Sans (400) | `line-height: 1.62`, `text-wrap: pretty` |
| Interfaz / Controles | `text-sm` | `14px` | Plus Jakarta Sans (400/500) | Controles, navegación, formularios |
| Notas / Sub-descripciones | `text-[13px]` | `13px` | Plus Jakarta Sans (400) | Detalles secundarios y bloques de storyboard |
| Metadatos / Badges / Mono | `text-xs` | `12px` | Sans / JetBrains Mono | `tabular-nums` obligatorio en cifras |

---

## 3. Componentes shadcn/ui instalados (33 archivos en `components/ui/`)

Instalados con la CLI oficial (`pnpm dlx shadcn@latest add …`, registro `@shadcn`, estilo `new-york`, base `radix`, `lucide-react`, `tw-animate-css`) y acompañados de `hooks/use-mobile.ts` (implementado con `useSyncExternalStore`) más `TooltipProvider` y `Toaster` (`sonner`) montados en `app/layout.tsx`:

- **Primitivas oficiales (31):** `alert`, `avatar`, `badge`, `breadcrumb`, `button`, `card`, `checkbox`, `command`, `dialog`, `dropdown-menu`, `field`, `hover-card`, `input`, `label`, `popover`, `progress`, `scroll-area`, `select`, `separator`, `sheet`, `sidebar`, `skeleton`, `sonner`, `spinner`, `switch`, `table`, `tabs`, `textarea`, `toggle`, `toggle-group`, `tooltip`.
- **Adaptadores de compatibilidad para `/app/*` (2):**
  - `components/ui/controls.tsx`: envuelve `Switch`, `Checkbox` (`CheckboxField`), `SelectField` (alineado a `h-9`) y `SegmentedTabs` con las mismas props previas.
  - `components/ui/status-badge.tsx`: `ContentStatusBadge`, `JobStatusBadge` y `CampaignStatusBadge` construidos sobre shadcn `Badge` con variantes semánticas (`success`, `warning`, `error`, `neutral`) y textos en español.
  - `button.tsx`, `badge.tsx` e `input.tsx` conservan las variantes/reexportaciones previas (`primary`, `success`, `size="md"`, `ok`/`warn`/`error`/`neutral`/`accent`, y reexportación de `Label`/`Textarea` desde `input.tsx`).
- **Alturas unificadas de control:** `xs = 28px (h-7)`, `sm = 32px (h-8)`, `default/md = 36px (h-9)` en `Button`, `Input`, `SelectTrigger`, `SelectField`, `TabsList` y `ToggleGroupItem`; `lg = 40px (h-10)` y `xl = 44px (h-11)`.

---

## 4. Reglas aplicadas de cada skill

| Skill consultada | Reglas concretas aplicadas en Marketing OS |
|---|---|
| **`shadcn`** (`SKILL.md`, `rules/styling.md`, `rules/forms.md`, `rules/composition.md`, `rules/icons.md`, `design-system.md`) | Instalación vía CLI oficial (`pnpm dlx shadcn@latest add …`); uso de tokens semánticos (`bg-background`, `bg-card`, `text-muted-foreground`, `bg-primary`) sin colores Tailwind crudos; `gap-*` y `size-*` en lugar de `space-y-*`/`w-* h-*`; formularios en Auth y Onboarding compuestos con `FieldGroup` + `Field` + `FieldLabel` + `FieldSet` + `FieldLegend` + `data-invalid`/`aria-invalid`; selector de canales con `ToggleGroup` en lugar de botones en bucle; avisos con `Alert` y divisores con `Separator`; estado de carga en `Button` con `Spinner` + `data-icon="inline-start"` + `disabled`; iconos dentro de botones usando `data-icon` sin clases de tamaño manuales; `TooltipProvider` y `Toaster` (`sonner`, tema claro) en `app/layout.tsx`; hex exactos en `globals.css` y recuento real de componentes desde disco. |
| **`web-design-guidelines`** (`references/command.md`) | Skip link al contenido principal (`#contenido-principal`), `scroll-margin-top` en secciones con ancla, `aria-hidden="true"` en iconos decorativos y `aria-label` en botones de solo icono; `overscroll-behavior: contain` en `Dialog`/`Sheet` y `overscroll-behavior: none` en `html` solo bajo `@media (pointer: fine)`; `touch-action: manipulation`; `name`, `autoComplete`, `inputMode`, `spellCheck={false}` en correos/handles/hex, y foco automático al primer campo inválido al enviar; tipografía con elipsis reales (`…`), comillas españolas (`«»`), espacios duros (`34,1&nbsp;s`) y `translate="no"` en marcas, rutas y código; dimensiones explícitas (`width`/`height`) en todas las imágenes y control explícito de pausa/audio en el vídeo del hero. |
| **`emil-design-eng`** (`SKILL.md`) | Curvas personalizadas (`--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` y `--ease-in-out`); eliminación de `transition: all` en `Button`, `Switch`, `Tabs` y controles, listando propiedades exactas con duraciones `150–200 ms`; respuesta táctil de presión `active:scale-[0.98]` sin rebotes; `.hover-lift` restringido a `@media (hover: hover) and (pointer: fine)`; entrada del hero únicamente en `transform` + `opacity`; `TooltipProvider delayDuration={300}`; respeto estricto de `prefers-reduced-motion: reduce` (CSS + pausa automática del reel del hero). |
| **`impeccable`** (`SKILL.md`, `reference/craft-floor.md`) | Eliminación de kickers/eyebrows encima de titulares, tarjetas anidadas, rejillas repetitivas de tarjetas idénticas y barras decorativas en un solo borde (reemplazadas por bordes completos, tintes suaves o resaltado tipográfico del timecode activo); elevación declarada una sola vez (hairline `1px` + `shadow-xs` sutil en tarjetas y `shadow-frame` únicamente en el marco físico `9:16`); contraste AA/AAA comprobado en cada pareja (incluyendo `--warning-foreground: #7D4F0E` a **6.19:1** sobre `--warning-soft`); `::selection`, `caret-color` y foco visible adaptados a la paleta; verificación visual real en Chromium en 390/768/1440 antes de cerrar. |
| **`design-taste-frontend`** (`SKILL.md`) | Hero centrado en el producto real (reel vertical `9:16` aprobado de *Pizzeria Fuoco Lento*) con titular concreto, un hecho verificable y dos acciones claras (`Crear cuenta gratis` / `Explorar demo: Fuoco Lento`); una sola entrada animada al cargar (sin fade-in en cada sección al hacer scroll); bordes laterales alineados (`max-w-6xl px-5 sm:px-8`), sin scroll horizontal en 390/768/1440; botones a ancho completo en móvil (`390px`); todas las fotografías y fotogramas reales renderizados sin huecos vacíos ni captions redundantes; cero emojis, cero brillos/gradientes decorativos, cero testimonios o métricas inventadas y etiquetado explícito «Ejemplo» para el negocio ficticio. |

---

## 5. Revisión visual y accesibilidad (Chromium 390 / 768 / 1440)

Capturas generadas en `apps/web/.screenshots/` (ignoradas en git) contra `NEXT_PUBLIC_API_MOCK=1` en `http://localhost:3101`:

- **Landing (`/`):** hero, `#flujo` (`StudioShowcase`), `#revision` (`BeforeAfterLoop`), `#accesos` (`EntryPointsSwitcher`), garantías y footer en 1440, 768 y 390.
- **Auth (`/auth/login`, `/auth/register`):** vistas en 1440, 768 y 390.
- **Onboarding (`/onboarding`):** pasos 1, 2 (selects + `ToggleGroup`) y 4 (`Switch` + `SelectField` + `CheckboxField`) en 1440, más paso 1 en 768 y 390.
- **Incidencias detectadas y corregidas en la revisión:**
  1. Desbordamiento horizontal en `390px` dentro de `StudioShowcase` (`scrollWidth: 480` → `390`) al añadir `min-w-0` a los hijos del grid.
  2. Desalineación en la segunda fila de `EntryPointsSwitcher` y truncado en el pie del reproductor `9:16`.
  3. Botones del hero y tarjeta de demo en `390px` igualados a ancho completo (`w-full sm:w-auto`).
  4. Espaciado de `<FieldLegend>` y etiqueta del selector de subtítulos en Onboarding paso 4.
  5. Enlaces del footer con `whitespace-nowrap` en `768px` y decodificación inmediata de las imágenes `v1`/`v2`.
