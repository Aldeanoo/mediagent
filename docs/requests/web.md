# Solicitudes de contratos y API de la Web App

Historial de propuestas. Las siete solicitudes se integraron. El backend actual filtra trabajos y notificaciones por negocio. Consulta la [referencia vigente](../api.md).

Las propuestas originales se registraron durante el desarrollo de `apps/web`, que entonces usaba adaptadores o alternativas locales.

1. **`listDevices` & `revokeDevice` en `API_ROUTES`**
   - Ya existían `Device`, `linkStart` y `linkComplete`. Faltaban operaciones en Configuración → Dispositivos para listar y revocar equipos.
   - Rutas propuestas:
     - `listDevices: { method: "GET", path: "/v1/businesses/:businessId/devices", res: z.array(Device) }`
     - `revokeDevice: { method: "POST", path: "/v1/devices/:deviceId/revoke", res: Device }`

2. **Esquemas explícitos del cuerpo para `updateBusiness` and `addRule`**
   - `API_ROUTES.updateBusiness` y `API_ROUTES.addRule` solo definían `res`.
   - Propuesta.
     - `UpdateBusinessBody`: parcial de `Business.omit({ id: true, createdAt: true, updatedAt: true, version: true })` más `expectedVersion: z.number().int().nonnegative()`.
     - `AddRuleBody`: `z.object({ text: z.string().min(3).max(300), scope: StyleRule.shape.scope.default("all"), active: z.boolean().default(true) })`.

3. **Ruta `updateBrand` independiente o actualización del conjunto**
   - El alta con `createBusiness` aceptaba `Brand`. Faltaba un update de marca en Configuración.
   - Propuesta. `updateBrand: { method: "PATCH", path: "/v1/businesses/:businessId/brand", body: ..., res: Brand }`.

4. **URLs firmadas de pósteres y storyboard**
   - `API_ROUTES.deliverableUrl` acepta `:deliverableId`. `MediaAsset.derived.posterPath`, `Revision.posterPath` y `storyboardPaths` son rutas relativas al espacio sin ID de entregable.
   - Propuesta. `assetPosterUrl: { method: "GET", path: "/v1/assets/:assetId/poster-url", res: SignedUrl }` (o devolver URLs firmadas en `GET /v1/businesses/:businessId/assets` tras sincronizar con el almacenamiento propuesto entonces).

5. **Marcar una notificación como leída**
   - Propuesta. `markNotificationRead: { method: "PATCH", path: "/v1/notifications/:notificationId/read", res: Notification }`.

6. **Parámetros de consulta en `listJobs` and `listNotifications`**
   - `@mos/web` envía `?businessId=<biz_...>` a `GET /v1/jobs` y `GET /v1/notifications` y también filtra en el cliente. La petición era filtrar en el servidor las listas de usuarios con varios negocios.

7. **Exportar tipos TypeScript inferidos en `packages/schemas/src/api.ts`**
   - `SignedUrl`, `UploadTicket`, `LinkStartResponse`, `CreateBusinessBody`, and `FeedbackBody` exportaban valores Zod sin `export type <Name> = z.infer<typeof <Name>>`. Estas exportaciones permiten usar `import type { SignedUrl } from "@mos/schemas"` directamente.

Resuelto por el orquestador: 1–7 añadidos a API_ROUTES/tipos (incl. setRuleActive y revisionImageUrl). El backend debe filtrar ?businessId= en servidor.

## Guía de reels (resuelta)

8. **Guía de reels: las pestañas de inspección son ahora vistas de la barra de la página**
   - Para: orquestador (propietario de `docs/`).
   - En la ficha de una pieza (`/app/studio/<contentId>`), **Control QA**, **Reglas aplicadas**, **Fotogramas** y **Plan de edición** ya no son cuatro pestañas junto al reproductor. Son vistas de la barra de la página, junto a **Revisión**, y cada una tiene su propia URL (`?tab=qa`, `?tab=rules`, `?tab=storyboard`, `?tab=plan`).
   - Texto desactualizado:
     - `docs/guia-de-uso/05-reels.md:16`: «cuatro pestañas de inspección» junto al reproductor.
     - `docs/guia-de-uso/05-reels.md:20`: «abre la pestaña **Fotogramas**».
     - Mismo término en `docs/guia-de-uso/05-reels.md:58` y `:79` («La pestaña **Control QA**», «la pestaña **Fotogramas**») y en `docs/guia-de-uso/06-reglas-de-negocio.md:50` («abre la pestaña **Reglas aplicadas**»).
   - Propuesta. Describir las vistas en la barra de la página de la pieza en lugar de pestañas junto al reproductor; en la lista de Estudio siguen como pestañas junto a la decisión.
   - Aplicada en las guías de [reels](../guia-de-uso/05-reels.md) y [reglas de negocio](../guia-de-uso/06-reglas-de-negocio.md).
