# @mos/website

Genera sitios estáticos con Astro a partir del negocio, su marca y los contenidos con una versión en uso. `generateSite` escribe y compila el proyecto. `previewSite` sirve el directorio compilado en loopback y `captureWebsite` captura la página con Chromium. El [punto de entrada público](src/index.ts) exporta también modelo, temas y preparación de medios. La [plantilla Astro](../../templates/website/README.md) vive fuera de este paquete.

```bash
pnpm --filter @mos/website cli generate fuoco-lento --serve
```

Ejecuta `pnpm --filter @mos/website typecheck` y `pnpm --filter @mos/website test` para comprobar tipos, generación, medios, modelo y tema. Para compilar desde la Web App y descargar el ZIP privado, consulta [Website Studio](../../docs/website-studio.md).
