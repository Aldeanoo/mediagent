# Solicitudes de contratos de Website Studio

Historial de propuestas y cambios de auditoría. Los ejemplos de contratos son propuestas originales. Consulta [Website Studio](../website-studio.md) para usar el flujo integrado.

La propuesta pedía cambios fuera de `packages/website/` y `templates/website/`. Ya entonces el paquete podía trabajar con `@mos/schemas` y `@mos/workspace` y generar una salida cuando faltaban preferencias web o un menú estructurado.

## 1. `packages/schemas`: Menú, servicios y ajustes de sitio opcionales

En la propuesta inicial `Business` llevaba `offering` y `contact` en texto libre. El sitio separaba `offering` en entradas y marcaba los precios como pendientes. Los campos opcionales permiten incluir menús y metadatos declarados durante el alta o en la Web App.

Esquemas propuestos para `packages/schemas/src/business.ts`.

```ts
export const MenuItem = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  category: z.string().optional(),
  /** Precio indicado por el negocio. Omitir cuando falte. */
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

La propuesta añadía `website: WebsiteSettings.optional()` a `Business` o planteaba guardar los ajustes en `workspaces/<slug>/website.json`.

## 2. `packages/schemas`: Esquema `WebsiteBuildResult` para trabajos `build_website`

`JobType` ya incluía `"build_website"` en `packages/schemas/src/jobs.ts`. El resultado genérico necesitaba un esquema compartido para el worker, el servidor MCP, la API y la Web App.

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

## 3. `packages/mcp`: Herramientas MCP para Website Studio

La propuesta pedía registrar dos herramientas para generar y previsualizar sitios desde el agente.

- **`generate_website`**
  - Entrada `{ business?: string, outDir?: string, siteUrl?: string, locale?: "es" | "it" | "en", themeVariant?: "artisan" | "modern" | "bold" }`
  - Encola `build_website` o ejecuta `generateSite` para compilar localmente. Devuelve `{ jobId, status }` o `{ distDir, pages, sizeBytes, warnings }`.
- **`preview_website`**
  - Entrada `{ business?: string, port?: number }`
  - Llama a `previewSite({ distDir: ws.p("website", "dist"), port })` y devuelve `{ url, port, distDir }`. Conserva un servidor activo por negocio para reutilizarlo o reiniciarlo.

## 4. `packages/core` / `workers/local`: Conectar el ejecutor de `build_website`

El ejecutor local debía llamar a `generateSite({ workspaceDir: workspacesRoot(), businessSlug: ws.slug, outDir: ws.p("website"), options })` para `job.type === "build_website"` y guardar `WebsiteBuildResult` en `job.result`.

## 5. `packages/schemas/src/api.ts`: Ruta de la API para generar sitios desde la Web App

Contrato propuesto para la pestaña «Sitio web».
- `buildWebsite: { method: "POST", path: "/v1/businesses/:businessId/website/build", body: z.object({ siteUrl: z.string().url().optional(), themeVariant: z.enum(["artisan", "modern", "bold"]).optional() }).optional(), res: JobHandle }`

## 6. Archivos raíz `.gitignore` y `.env.example`

- Excluir `workspaces/*/website/` del seguimiento de Git para que los proyectos generados y sus compilaciones queden en local.
- Documentar variables opcionales de Umami en `.env.example`.
  ```dotenv
  # Analítica opcional de Website Studio. Se activa al configurar el ID.
  MOS_UMAMI_WEBSITE_ID=
  MOS_UMAMI_SCRIPT_URL=https://cloud.umami.is/script.js
  ```

## Implementación local registrada durante la integración

- La cola valida la solicitud con las opciones compartidas y añade `outDir`. El resultado local usa `WebsiteBuildOutput` y agrega `previewPath` y `screenshotPath` opcional para Deska.
- Durante la integración se usó una importación directa hasta incorporar `@mos/website` a las dependencias del núcleo y regenerar el lockfile raíz. La compilación queda bajo `website/` en el espacio del negocio.
- `generate_website` devuelve el trabajo de inmediato por defecto. Con `waitSeconds` puede devolver también los detalles de compilación. Otra opción es consultar `result` con `wait_for_jobs`. `preview_website` reutiliza un servidor en loopback por negocio y elige un puerto libre por defecto.

## Integración de la auditoría T-16

- **API y almacenamiento**. Mantener el ZIP privado y las URLs firmadas. Los resultados históricos mantienen el mismo contrato. Antes de volver a firmar una compilación anterior a esta corrección para un negocio real, pedir una regeneración o distinguir los formatos con un campo de versión compartido. Revisar la retirada de archivos históricos y de subidas que queden huérfanas al perderse una concesión.
- **Prueba E2E remota**. Cambiar la aserción de `scripts/e2e-remote.ts` de `index.html` a `dist/index.html` y comprobar `src/`, `public/`, el lockfile y las instrucciones. Mantener las comprobaciones de tamaño exacto y de descarga firmada.
- **Web, panel y skill de Website Studio**. Actualizar los textos de exportación para indicar que la descarga incluye el proyecto editable y el sitio compilado en `dist/`. La compilación sin medios aprobados muestra una portada de marca. Si se presenta una captura de una compilación anterior para un negocio real, pedir una regeneración.
