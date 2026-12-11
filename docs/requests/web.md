# Schema & API requests from `@mos/web`

Requested additions to `packages/schemas/src/api.ts` (and `apps/api`) discovered while building `apps/web`. None of these block the current web build—`@mos/web` uses local adapters or graceful fallbacks in the meantime.

1. **`listDevices` & `revokeDevice` routes in `API_ROUTES`**
   - `Device` already exists in `packages/schemas/src/jobs.ts`, and `linkStart` / `linkComplete` exist in `API_ROUTES`, but there is no route to list or revoke linked devices for Configuración → Dispositivos.
   - Suggested routes:
     - `listDevices: { method: "GET", path: "/v1/businesses/:businessId/devices", res: z.array(Device) }`
     - `revokeDevice: { method: "POST", path: "/v1/devices/:deviceId/revoke", res: Device }`

2. **Explicit request body schemas for `updateBusiness` and `addRule`**
   - `API_ROUTES.updateBusiness` and `API_ROUTES.addRule` currently define `res` without `body`.
   - Suggested:
     - `UpdateBusinessBody`: partial of `Business.omit({ id: true, createdAt: true, updatedAt: true, version: true })` plus `expectedVersion: z.number().int().nonnegative()`.
     - `AddRuleBody`: `z.object({ text: z.string().min(3).max(300), scope: StyleRule.shape.scope.default("all"), active: z.boolean().default(true) })`.

3. **Separate `updateBrand` route (or bundle patch)**
   - `Brand` (`tone`, `colors`, `protagonists`, `logoPath`) can be submitted at onboarding via `createBusiness`, but cannot yet be updated later from Configuración.
   - Suggested: `updateBrand: { method: "PATCH", path: "/v1/businesses/:businessId/brand", body: ..., res: Brand }`.

4. **Signed URL route for asset posters / revision storyboards**
   - `API_ROUTES.deliverableUrl` accepts `:deliverableId`, while `MediaAsset.derived.posterPath` and `Revision.posterPath` / `storyboardPaths` are workspace-relative paths without a deliverable ID.
   - Suggested: `assetPosterUrl: { method: "GET", path: "/v1/assets/:assetId/poster-url", res: SignedUrl }` (or returning signed URLs directly on `GET /v1/businesses/:businessId/assets` when synced to R2).

5. **Mark notification as read**
   - Suggested: `markNotificationRead: { method: "PATCH", path: "/v1/notifications/:notificationId/read", res: Notification }`.

6. **Query param documentation on `listJobs` and `listNotifications`**
   - `@mos/web` passes `?businessId=<biz_...>` to `GET /v1/jobs` and `GET /v1/notifications` and also filters client-side; confirming server-side filtering avoids over-fetching when a user manages multiple businesses.

7. **Export inferred TypeScript types in `packages/schemas/src/api.ts`**
   - `SignedUrl`, `UploadTicket`, `LinkStartResponse`, `CreateBusinessBody`, and `FeedbackBody` currently export Zod runtime values without `export type <Name> = z.infer<typeof <Name>>`. Adding those type exports lets consumers write `import type { SignedUrl } from "@mos/schemas"` directly.

Resuelto por el orquestador: 1–7 añadidos a API_ROUTES/tipos (incl. setRuleActive y revisionImageUrl). El backend debe filtrar ?businessId= en servidor.
