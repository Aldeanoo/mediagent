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

Playwright arranca automáticamente `@mos/web` en `http://127.0.0.1:3105` con `NEXT_PUBLIC_API_MOCK=1` (configurable con `E2E_PORT` o `E2E_BASE_URL`). El banco del panel de Deska usa `E2E_PANEL_PORT` o el siguiente puerto después de `E2E_PORT`.

Para regenerar las capturas del flujo de ingesta en `apps/web/.screenshots/intake/`, ejecuta:

```powershell
$env:MOS_CAPTURE_INTAKE = '1'
pnpm --filter @mos/e2e test:e2e content-intake.spec.ts
Remove-Item Env:\MOS_CAPTURE_INTAKE
```

## Cobertura

- `specs/content-intake.spec.ts` cubre subida, vista previa e importación por ruta, lotes y creación de una pieza a 1440 y 390 px. Incluye axe y el banco local del panel de Deska.

- `specs/demo-flow.spec.ts`:
  - Carga de landing (`/`) y CTAs principales + entrada al demo (`/app`).
  - Content Studio (`/app/studio`): apertura de pieza, versión v2, QA y «Usar esta versión» hasta que queda en uso.
  - Solicitud de cambios sobre revisión v2 con guardado de regla y actualización de estado.
  - Reglas del negocio (`/app/rules`): activación y desactivación mediante `switch` accesible.
- `specs/accessibility.spec.ts`:
  - Auditoría automatizada `axe-core` (WCAG 2.0/2.1/2.2 A/AA) en `/`, `/app`, `/app/studio` y `/app/rules`.
