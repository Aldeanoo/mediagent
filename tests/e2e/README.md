# Marketing OS — E2E Tests (`@mos/e2e`)

Suite E2E mínima y estable con Playwright + `@axe-core/playwright` contra `@mos/web` en modo demostración (`NEXT_PUBLIC_API_MOCK=1`).

## Ejecución

Primera vez (descarga Chromium gestionado por Playwright):

```bash
pnpm --filter @mos/e2e exec playwright install chromium
```

Desde la raíz del monorepo:

```bash
pnpm test:e2e
```

Playwright arranca automáticamente `@mos/web` en `http://127.0.0.1:3105` con `NEXT_PUBLIC_API_MOCK=1` (configurable con `E2E_PORT` o `E2E_BASE_URL`).

## Cobertura

- `specs/demo-flow.spec.ts`:
  - Carga de landing (`/`) y CTAs principales + entrada al demo (`/app`).
  - Content Studio (`/app/studio`): apertura de pieza, revisión v2, QA y aprobación con cambio de estado.
  - Solicitud de cambios sobre revisión v2 con guardado de regla y actualización de estado.
  - Reglas del negocio (`/app/rules`): activación y desactivación mediante `switch` accesible.
- `specs/accessibility.spec.ts`:
  - Auditoría automatizada `axe-core` (WCAG 2.0/2.1/2.2 A/AA) en `/`, `/app`, `/app/studio` y `/app/rules`.
