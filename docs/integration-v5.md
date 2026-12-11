# Integración v5 (`integration/v5`)

Rama base: `integration/v4` (`b15665b`). Todas las ramas de funcionalidad se integraron mediante `git merge --no-ff` en orden, verificando `pnpm install` y `pnpm -r typecheck` tras cada merge.

## 1. Merges y resolución de conflictos

| Orden | Rama origen | SHA origen | SHA merge | Conflictos y resolución |
| --- | --- | --- | --- | --- |
| 1 | `feat/analytics-import-extension` | `9741eac` | `d1cdd13` | Sin conflictos. |
| 2 | `feat/browser-extension` | `b5e25d5` | `722ae46` | Sin conflictos (`pnpm-lock.yaml` auto-merged; `pnpm install` + `typecheck` en verde). |
| 3 | `feat/app-layout-themes` | `93ff97d` | `e23973e` | `apps/web/app/app/settings/page.tsx`: se adoptó la navegación vertical y el layout `PageBody` de `feat/app-layout-themes` preservando la pestaña `extension` (`ExtensionSettings`) de `feat/analytics-import-extension` con icono `Puzzle`. |
| 4 | `feat/content-intake` | `ab4aea3` | `58209b6` | 5 archivos: `apps/api/src/app.ts` (se conservaron las guardas y cierres de `analytics_public_sync` e `import_path`); `apps/deska-panel/panel.css` (se conservaron las variables `@media (prefers-color-scheme: dark)` y los estilos `.intake-*`); `apps/web/app/app/page.tsx` (se mantuvo `PageBody` + `icon={LayoutDashboard}` envuelto en `IntakeActions`); `workers/local/src/index.ts` (se conservaron ambos casos en el `switch`); `pnpm-lock.yaml` (regenerado con `pnpm install`). |
| 5 | `feat/assistant-drawer` | `a1ffa11` | `3ccce86` | 5 archivos: `apps/api/src/app.ts` (se conservaron ambos imports y la regla de rutas públicas combinando `publicChat` con `extensionPair` sin reintroducir `isOAuthCallback`); `apps/web/package.json` (se mantuvieron `tus-js-client` y `use-stick-to-bottom`); `docs/api.md` (se combinó la documentación detallada de chat con la nota de Umami sin OAuth de Meta/TikTok); `tests/e2e/playwright.config.ts` (se preservaron el servidor del panel Deska y el servidor mock de chat E2E junto con el flag `E2E_USE_BUILD`); `pnpm-lock.yaml` (regenerado con `pnpm install`). |
| 6 | `feat/landing-verticals-auth` | `7ec1abb` | `7fd6ab0` | `tests/e2e/playwright.config.ts` (+ ajuste de puerto en `tests/e2e/specs/landing-auth.spec.ts`): se mantuvieron los 4 servidores E2E (web mock `:3105`, panel Deska `:3106`, chat mock `:13106` y web auth build `:3107`), resolviendo la colisión de puerto `3106` entre el panel y el servidor de auth. |

## 2. Trabajo de integración (a–g)

- **a) Analíticas con el nuevo diseño (`9e7484f`)**: `/app/analytics` entra en el modo fluido del `AppShell` (`@container`, ancho completo 1440–1920 px), adopta `PageHeader`/`PageBody`, títulos `as="h2"` en Geist, iconos `lucide-react`, animaciones `workspace-view-enter` y `workspace-stagger` con `prefers-reduced-motion`, y gráficos Recharts con trazos/ejes/tooltips y gradientes legibles en claro, oscuro y tema personalizado.
- **b) Extensión sobre `@mos/schemas` y E2E estable (`1e82c37`)**: se eliminó `apps/browser-extension/src/contract.ts` y se consumen los esquemas Zod desde `@mos/schemas/analytics-ingest` (subpath tree-shakeable; `popup.js` 5,1 KiB, `options.js` 8,1 KiB). En el E2E se corrigió la causa raíz de los timeouts: reintento breve de `normalWindow()` en arranque del service worker antes de delegar a la alarma de 60 s, `Connection: close` y timeout acotado en el callback del servidor HTTPS de fixtures, cierre ordenado (`context` antes que los servidores mock/fixture) y reintento ante bloqueo breve del perfil en Windows. Resultado: 5/5 pasadas consecutivas en verde.
- **c) Capacidades de hardware en Dispositivos (`a6bc999`)**: `HardwareReport` añade `hasWhisper` opcional (detectado junto a CUDA en `packages/media-engine/src/hardware.ts`); la CLI y el worker reportan `capabilities` en `linkComplete` y periódicamente en `workerClaim`; nueva migración idempotente `supabase/migrations/009_device_capabilities.sql` con `grant select (capabilities) ... to authenticated` bajo la RLS existente; tarjetas de **Configuración → Dispositivos** muestran GPU/NVENC, versión de FFmpeg y estado de Whisper.
- **d) Limpieza OAuth (`78b9696`)**: eliminadas las referencias residuales a `META_*` y `TIKTOK_*` en `apps/api/README.md` (conservando menciones históricas únicamente en `docs/verification`).
- **e) Test inestable en Windows (`3faa92a`)**: `apps/web/test/lint.test.ts` usa un archivo temporal limpiado en `finally` y `stdio: ["ignore", "pipe", "pipe"]` en lugar de `--stdin` a través de `cmd.exe → npm → npm exec`, eliminando el cuelgue bajo la concurrencia por defecto de `pnpm -r test`.
- **f) Migraciones y `apply-v5.sql`**: `apps/api/test/postgres.test.ts` aplica `001`→`009` dos veces en PGlite (tanto archivo a archivo como en bloque), valida RLS multi-tenant y capacidades de dispositivos. Generado `supabase/migrations/apply-v5.sql` (gitignored) concatenando `008_analytics_ingest.sql`, `008_content_intake.sql` y `009_device_capabilities.sql`.
- **g) Documentación coherente con v5**: actualizados `README.md`, `.env.example`, `docs/README.md`, `docs/setup.md`, `docs/architecture.md`, `docs/api.md`, `docs/browser-extension.md` y este registro; enlace verificado con `node docs/check-links.mjs`.

## 3. Verificación final

Ver sección de resultados actualizada al cierre de la batería de verificación de `integration/v5`.
