# Marketing OS — Sistema visual y de componentes (`DESIGN.md`)

Fuente de verdad del tema **shadcn/ui** (`style: new-york`, `base: radix`, `iconLibrary: lucide`, Tailwind CSS v4) definido en `apps/web/app/globals.css`. Compartido exactamente entre todas las vistas de trabajo `/app/*` y el Community Panel de Deska (`apps/deska-panel/panel.css`).

**Dirección estética (modo Operar vs. modo Persuadir):**
- **Área de trabajo (`/app/*` y panel de Deska):** precisión neutra de herramienta profesional sobre **blanco puro (`#FFFFFF`)** con barra lateral en gris cálido muy claro (`#FAFAF9`) y bordes hairline (`#E7E5E4`). Eliminar el tinte crema del espacio de trabajo evita sesgos de color al revisar reels HDR→BT.709 e imágenes de referencia («así sí» / «así no») y eleva la legibilidad en sesiones largas.
- **Landing pública (`/`), `/auth/*` y `/onboarding`:** conservan el papel cálido editorial (`#F7F3EC`) de `:root`, sin tocar la landing. El blanco se activa solo en `/app/*`: `apps/web/app/app/layout.tsx` envuelve el shell en `.theme-workspace` (con `display: contents`) y `globals.css` aplica los tokens blancos con `:root:has(.theme-workspace)`, de modo que `<body>` y los overlays en portal (diálogos, menús, paleta Ctrl+K) también quedan en blanco. Justificación: la landing opera en modo *Persuade* presentando el oficio artesanal de *Pizzeria Fuoco Lento*, donde el papel cálido aporta personalidad diferenciada frente a SaaS genéricos; en cambio, el área de trabajo opera en modo *Operate* y prioriza neutralidad cromática y máxima densidad legible.
- En ambas superficies se mantienen idénticos el rojo primario `#B83823`, la familia tipográfica (`Fraunces` + `Plus Jakarta Sans` + `JetBrains Mono`), el radio base (`10px`) y la política de cero degradados decorativos / cero «AI slop».

---

## 1. Tabla de tokens shadcn/ui — Área de trabajo blanca (fuente de verdad)

Todos los tokens se definen con su valor **Hex exacto** en el bloque `:root:has(.theme-workspace)` dentro de `apps/web/app/globals.css` (replicados en `apps/deska-panel/panel.css`) y se mapean mediante `@theme inline`. Se documenta el equivalente **OKLCH** y la relación de contraste **WCAG AA/AAA** medida sobre las superficies donde se usan.

| Variable CSS | Utilidad Tailwind | Hex | Equivalente OKLCH | Contraste verificado / Uso |
|---|---|---|---|---|
| `--background` | `bg-background` | `#FFFFFF` | `oklch(1.0000 0.0000 0.00)` | Fondo puro del área de trabajo (`/app/*`) y panel de Deska. |
| `--foreground` | `text-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Tinta principal (**17.74:1** sobre `#FFFFFF`, **17.00:1** sobre `--sidebar`, AAA). |
| `--card` | `bg-card` | `#FFFFFF` | `oklch(1.0000 0.0000 0.00)` | Tarjetas y paneles delimitados por borde hairline `1px` (`--border`) + `shadow-xs`. |
| `--card-foreground` | `text-card-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--card` (**17.74:1**, AAA). |
| `--popover` | `bg-popover` | `#FFFFFF` | `oklch(1.0000 0.0000 0.00)` | Menús flotantes, `CommandDialog`, `Select`, `Popover`, `DropdownMenu`, `Sonner`. |
| `--popover-foreground` | `text-popover-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--popover` (**17.74:1**, AAA). |
| `--primary` | `bg-primary` / `text-primary` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Rojo terracota de marca (**5.86:1** sobre `#FFFFFF`, **5.30:1** sobre `--primary-soft`, AA). |
| `--primary-foreground` | `text-primary-foreground` | `#FFFFFF` | `oklch(1.0000 0.0000 0.00)` | Texto sobre `--primary` (**5.86:1**, AA). |
| `--primary-hover` | `bg-primary-hover` | `#9B2D1B` | `oklch(0.4640 0.1488 31.94)` | Estado `:hover` de acciones primarias (**7.52:1** con `#FFFFFF`, AAA). |
| `--primary-soft` | `bg-primary-soft` | `#FDF2F0` | `oklch(0.9681 0.0124 27.60)` | Tinte suave de selección, resaltado de búsqueda y badges `accent`. |
| `--secondary` | `bg-secondary` | `#F5F5F4` | `oklch(0.9702 0.0011 106.42)` | Botones secundarios, disparador de búsqueda y chips neutrales (**16.29:1** con `--foreground`). |
| `--secondary-foreground` | `text-secondary-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--secondary`. |
| `--muted` | `bg-muted` | `#F5F5F4` | `oklch(0.9702 0.0011 106.42)` | Rieles de pestañas, bandas suaves, esqueletos y zonas de subida de adjuntos. |
| `--muted-foreground` | `text-muted-foreground` | `#57534E` | `oklch(0.4444 0.0110 73.64)` | Texto secundario y metadatos (**7.64:1** sobre `#FFFFFF`, **7.32:1** sobre `--sidebar`, **7.01:1** sobre `--muted`, AAA). |
| `--accent` | `bg-accent` | `#F0EFED` | `oklch(0.9530 0.0029 84.56)` | Hover en controles ghost/outline, ítems de menú y resultado activo en paleta Ctrl+K (**15.54:1** con `--foreground`). |
| `--accent-foreground` | `text-accent-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto sobre `--accent`. |
| `--destructive` | `bg-destructive` / `text-destructive` | `#B42318` | `oklch(0.5003 0.1821 29.51)` | Errores, eliminar adjuntos y etiquetas «Así no» (**6.65:1** sobre `#FFFFFF`, **6.02:1** sobre `--destructive-soft`, AA). |
| `--destructive-foreground` | `text-destructive-foreground` | `#FFFFFF` | `oklch(1.0000 0.0000 0.00)` | Texto sobre `--destructive` (**6.65:1**, AA). |
| `--destructive-soft` | `bg-destructive-soft` | `#FEF2F2` | `oklch(0.9705 0.0129 17.38)` | Fondo de alertas de error y badges «Así no». |
| `--border` | `border-border` | `#E7E5E4` | `oklch(0.9232 0.0026 48.72)` | Divisores hairline `1px` y bordes sutiles de tarjetas sobre blanco. |
| `--input` | `border-input` | `#D6D3D1` | `oklch(0.8687 0.0043 56.37)` | Borde visible de campos de formulario y controles interactivos. |
| `--ring` | `ring-ring` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Contorno de foco visible (`:focus-visible`, **5.86:1** sobre `#FFFFFF`). |
| `--success` | `bg-success` / `text-success` | `#5A6B3A` | `oklch(0.5012 0.0747 124.68)` | Oliva editorial para aprobaciones, QA verificado, sincronía en tiempo real y etiquetas «Así sí» (**5.86:1** sobre `#FFFFFF`, **5.20:1** sobre `--success-soft`, AA). |
| `--success-foreground` | `text-success-foreground` | `#FFFFFF` | `oklch(1.0000 0.0000 0.00)` | Texto sobre `--success` (**5.86:1**, AA). |
| `--success-soft` | `bg-success-soft` | `#EEF4E8` | `oklch(0.9587 0.0156 127.60)` | Fondo suave de confirmación y badges «Así sí». |
| `--warning` | `bg-warning` / `text-warning` | `#B7791F` | `oklch(0.6264 0.1248 70.45)` | Ocre de aviso para iconos, bordes y estados gráficos (**3.40:1** sobre `#FFFFFF`, AA gráfico). |
| `--warning-foreground` | `text-warning-foreground` | `#7D4F0E` | `oklch(0.4691 0.0963 68.83)` | Texto de aviso accesible sobre `--warning-soft` (**6.38:1**, AA). |
| `--warning-soft` | `bg-warning-soft` | `#FEF7E6` | `oklch(0.9765 0.0221 88.20)` | Fondo de avisos, etiquetas «Ejemplo» y campos pendientes. |
| `--chart-1..5` | `bg-chart-*` | `#B83823`, `#5A6B3A`, `#B7791F`, `#57534E`, `#A8A29E` | — | Paleta de gráficos (terracota, oliva, ocre, piedra oscura, piedra clara). |
| `--sidebar` | `bg-sidebar` | `#FAFAF9` | `oklch(0.9851 0.0011 106.42)` | Barra lateral en gris cálido muy claro separada con borde `1px`. |
| `--sidebar-foreground` | `text-sidebar-foreground` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Texto de barra lateral (**17.00:1**, AAA). |
| `--sidebar-primary` | `bg-sidebar-primary` | `#B83823` | `oklch(0.5277 0.1680 31.95)` | Elemento activo principal en sidebar. |
| `--sidebar-primary-foreground` | `text-sidebar-primary-foreground` | `#FFFFFF` | `oklch(1.0000 0.0000 0.00)` | Texto sobre `--sidebar-primary`. |
| `--sidebar-accent` | `bg-sidebar-accent` | `#F0EFED` | `oklch(0.9530 0.0029 84.56)` | Hover/selección suave en navegación lateral. |
| `--sidebar-border` | `border-sidebar-border` | `#E7E5E4` | `oklch(0.9232 0.0026 48.72)` | Borde derecho de la barra lateral. |
| `--surface-code` | `bg-code` | `#1C1917` | `oklch(0.2161 0.0061 56.04)` | Superficie oscura cálida para marco `9:16` y bloques reales de `.mcp.json` / CLI. |
| `--radius` | `rounded-lg` | `0.625rem` (`10px`) | — | Radio base (`sm: 6px`, `md: 8px`, `lg: 10px`, `xl: 14px`, `2xl: 18px`, `frame: 22px`). |

> **Tema editorial público (`:root`):** fuera de `/app/*` se mantienen los tokens originales de `:root` (`--background: #F7F3EC`, `--card: #FFFDF8`, `--secondary: #EFE8DC`, `--muted: #EFE9DF`, `--accent: #EDE4D6`, `--border: #E4DACB`). La landing (`apps/web/app/page.tsx`) no necesita ninguna clase extra.

---

## 2. Tipografía y escala estricta

Se conservan las tres familias cargadas vía `next/font/google` con `display: "swap"` en `apps/web/app/layout.tsx` (y autoalojadas en WOFF2 dentro de `apps/deska-panel/fonts/`):

- **`Fraunces` (`--font-serif` · pesos 500/600/700):** reservada **exclusivamente** para titulares de hero, página y grandes encabezados de sección (`.type-hero`, `.type-display`, `.type-page-title`, `.type-section-title` y `h1` de `PageHeader`). Nunca se usa en `CardTitle`, `DialogTitle`, `h3`, botones ni controles de formulario.
- **`Plus Jakarta Sans` (`--font-sans` · pesos 400/500/600/700):** toda la interfaz, `CardTitle`, subtítulos, cuerpo (`65ch` máx. con `text-wrap: pretty`), formularios y navegación.
- **`JetBrains Mono` (`--font-mono` · pesos 400/500):** exclusivamente datos técnicos (IDs del contrato `cnt_…`/`rev_…`/`rul_…`/`att_…`, atajos `Ctrl K`, códigos de tiempo `00:00–00:02.6`, dimensiones `720×1280` y bloques de código reales), siempre con `tabular-nums`.

---

## 3. Arquitectura de navegación, búsqueda y adjuntos en `/app/*`

- **Barra lateral y pie agrupado (`apps/web/components/app-shell.tsx`):**
  - El pie de la barra lateral agrupa: indicador de **Sincronía** (`Tiempo real` / `Demostración` / `Sin conexión` / `Periódica` con punto de color), insignia **Demostración** cuando aplica, botón de **usuario** (avatar con iniciales, nombre y correo) con `DropdownMenu` (`Configuración`, `Gestión del negocio`, `Dispositivos`, `Restaurar demo` en modo demo, `Cerrar sesión`), y la **campana de notificaciones** con contador (movida desde la cabecera superior; su `Popover` se abre lateralmente/hacia arriba con `collisionPadding={12}`).
  - Con la barra colapsada (`collapsible="icon"`), el pie pasa a modo icono centrado con `Tooltip` accesible en sincronía, avisos y cuenta. En móvil (`390px`), todo el pie vive dentro del drawer (`Sheet`).
- **Buscador global `Ctrl+K` (`apps/web/components/global-search.tsx`):**
  - Disparador en la cabecera de `/app` («Buscar… `Ctrl K`»), abierto con `Ctrl+K` / `Cmd+K` y `/`.
  - `CommandDialog` (`cmdk`) con filtrado difuso tolerante a acentos y mayúsculas, resaltado `<mark>` de coincidencias, historial de recientes en `localStorage`, grupos con icono/subtítulo/estado/atajo y estado vacío accionable. Combina índice en cliente (`WorkspaceContext` + entidades cacheadas) con `GET /v1/businesses/:businessId/search?q=` para inventario y transcripciones.
- **Imágenes de referencia en reglas (`apps/web/components/rules/rule-attachments.tsx`):**
  - En `/app/rules`, cada regla y el formulario de nueva regla permiten adjuntar imágenes («Así sí» `do` / «Así no» `dont` / «Referencia» `reference`) mediante arrastrar y soltar, pegar desde portapapeles (`Ctrl+V`) o selector de archivo (`JPG`/`PNG`/`WebP`/`HEIC`, máx. `10 MB`).
  - Miniaturas `4:3` con badge de tipo y visor ampliado (`Dialog`) con edición de pie de foto/tipo, metadatos técnicos y confirmación de borrado. El mismo patrón se refleja en la vista de Reglas del panel de Deska cuando `set_rules` incluye rutas locales en `media/`.

---

## 4. Componentes shadcn/ui instalados (33 archivos en `components/ui/`)

Instalados con la CLI oficial (`pnpm dlx shadcn@latest add …`, registro `@shadcn`, estilo `new-york`, base `radix`, `lucide-react`, `tw-animate-css`):

- **Primitivas oficiales (31):** `alert`, `avatar`, `badge`, `breadcrumb`, `button`, `card`, `checkbox`, `command`, `dialog`, `dropdown-menu`, `field`, `hover-card`, `input`, `label`, `popover`, `progress`, `scroll-area`, `select`, `separator`, `sheet`, `sidebar`, `skeleton`, `sonner`, `spinner`, `switch`, `table`, `tabs`, `textarea`, `toggle`, `toggle-group`, `tooltip`.
- **Adaptadores de compatibilidad (2):** `components/ui/controls.tsx`, `components/ui/status-badge.tsx`.

---

## 5. Revisión visual y accesibilidad (Chromium 1440 / 390 y Deska Panel)

Capturas generadas y revisadas visualmente:
- **Shell, búsqueda y reglas (`apps/web/.screenshots/shell/`):** `/app`, `/app/studio`, `/app/rules` (con adjuntos y visor ampliado abierto), paleta `Ctrl+K` con resultados para «forno» y menú de usuario del pie en `1440px` y `390px`.
- **Panel de Deska en tema blanco (`apps/deska-panel/dev/screenshots/white/`):** escenarios de inicio, revisión y reglas con miniaturas locales verificados sin peticiones externas y sin violaciones WCAG A/AA.
