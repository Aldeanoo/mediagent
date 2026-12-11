# Schema, MCP & Core requests from `@mos/website` (Website Studio)

Requested additions outside `packages/website/` and `templates/website/`. None of these block `@mos/website` today—the package works directly against the existing `@mos/schemas` + `@mos/workspace` contracts and falls back gracefully when structured menu or website preferences are absent.

## 1. `packages/schemas`: Optional structured menu/services and website settings

Currently `Business` only carries free-text `offering` and `contact`, so `@mos/website` splits `offering` into service/menu entries and marks all prices as pending (never inventing prices). Adding optional structured fields lets onboarding or the web UI capture real menus and website metadata cleanly.

Suggested additions to `packages/schemas/src/business.ts`:

```ts
export const MenuItem = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  category: z.string().optional(),
  /** Formatted price as entered by the owner (e.g. "12,50 €"); omit if unknown — never invent. */
  price: z.string().optional(),
  featured: z.boolean().default(false),
});
export type MenuItem = z.infer<typeof MenuItem>;

export const WebsiteSettings = z.object({
  siteUrl: z.string().url().optional(),
  themeVariant: z.enum(["artisan", "modern", "bold"]).optional(),
  locale: z.enum(["es", "it", "en"]).optional(),
  whatsappPhone: z.string().optional(),
  reservationUrl: z.string().url().optional(),
  menu: z.array(MenuItem).default([]),
});
export type WebsiteSettings = z.infer<typeof WebsiteSettings>;
```

And add optional `website: WebsiteSettings.optional()` to `Business` (or store as `workspaces/<slug>/website.json`).

## 2. `packages/schemas`: `WebsiteBuildResult` schema for `build_website` jobs

`JobType` already includes `"build_website"` (`packages/schemas/src/jobs.ts`), and `Job.result` is currently an untyped record. Exporting a shared result schema lets the worker, MCP server, API, and Web App agree on the build output:

```ts
export const WebsiteBuildResult = z.object({
  projectDir: z.string(),
  distDir: z.string(),
  pages: z.array(z.string()),
  sizeBytes: z.number().int().nonnegative(),
  warnings: z.array(z.string()).default([]),
  builtAt: IsoDate,
});
export type WebsiteBuildResult = z.infer<typeof WebsiteBuildResult>;
```

## 3. `packages/mcp`: New MCP tools for Website Studio

Register two tools in `packages/mcp/src/server.ts` so agents can generate and preview a business's static site directly from chat:

- **`generate_website`**
  - Input: `{ business?: string, outDir?: string, siteUrl?: string, locale?: "es" | "it" | "en", themeVariant?: "artisan" | "modern" | "bold" }`
  - Behavior: queues a `build_website` job (or runs `generateSite` from `@mos/website` for fast local builds) and returns `{ jobId, status }` or `{ distDir, pages, sizeBytes, warnings }`.
- **`preview_website`**
  - Input: `{ business?: string, port?: number }`
  - Behavior: calls `previewSite({ distDir: ws.p("website", "dist"), port })` and returns `{ url, port, distDir }` (tracking one active server handle per business slug so repeated calls reuse or restart cleanly).

## 4. `packages/core` / `workers/local`: Wire `build_website` job handler

In the local job runner (`packages/core` / `workers/local`), handle `job.type === "build_website"` by calling `generateSite({ workspaceDir: workspacesRoot(), businessSlug: ws.slug, outDir: ws.p("website"), options })` and storing `WebsiteBuildResult` in `job.result`.

## 5. `packages/schemas/src/api.ts`: Optional API route to trigger website builds from Web App

If the Web App exposes a "Sitio web" studio tab:
- `buildWebsite: { method: "POST", path: "/v1/businesses/:businessId/website/build", body: z.object({ siteUrl: z.string().url().optional(), themeVariant: z.enum(["artisan", "modern", "bold"]).optional() }).optional(), res: JobHandle }`

## 6. Root `.gitignore` & `.env.example`

- Add `workspaces/*/website/` to `.gitignore` so generated Astro projects and `dist/` builds inside local workspaces are never committed accidentally.
- Document optional Umami variables in `.env.example`:
  ```dotenv
  # Optional Website Studio analytics (snippet only rendered if website ID is set)
  MOS_UMAMI_WEBSITE_ID=
  MOS_UMAMI_SCRIPT_URL=https://cloud.umami.is/script.js
  ```

## Local implementation

- The core queue validates its request with the shared build options and adds `outDir`. The local job result uses the shared `WebsiteBuildOutput` contract and adds `previewPath` and an optional `screenshotPath` for Deska.
- Core imports Website Studio's source until the orchestrator can add `@mos/website` to core's dependencies and regenerate the root lockfile. Website output remains inside the business's `website/` tree.
- `generate_website` returns the job immediately by default. `waitSeconds` optionally returns build details in the same response, or callers can read `result` with `wait_for_jobs`. `preview_website` reuses a loopback listener per business and uses an available port by default.

## Integración de la auditoría T-16

- **API y almacenamiento**. Mantener el ZIP privado y las URLs firmadas. Los resultados históricos mantienen el mismo contrato. Antes de volver a firmar una compilación anterior a esta corrección para un negocio real, pedir una regeneración o distinguir los formatos con un campo de versión compartido. Revisar la retirada de archivos históricos y de subidas que queden huérfanas al perderse una concesión.
- **Prueba E2E remota**. Cambiar la aserción de `scripts/e2e-remote.ts` de `index.html` a `dist/index.html` y comprobar `src/`, `public/`, el lockfile y las instrucciones. Mantener las comprobaciones de tamaño exacto y de descarga firmada.
- **Web, panel y skill de Website Studio**. Actualizar los textos de exportación para indicar que la descarga incluye el proyecto editable y el sitio compilado en `dist/`. La compilación sin medios aprobados muestra una portada de marca. Si se presenta una captura de una compilación anterior para un negocio real, pedir una regeneración.
