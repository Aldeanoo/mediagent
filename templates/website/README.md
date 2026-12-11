# Sitio Astro editable

El directorio `dist/` contiene el sitio listo para alojar en un servidor estático. Publica el contenido de ese directorio.

Para editar y volver a compilar, usa Node.js 24 y pnpm 12.8.1. Extrae el ZIP en una carpeta propia y ejecuta estos comandos desde esa carpeta.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm preview
```

Edita los datos públicos en `src/data/site.json`, los componentes en `src/` y las imágenes en `public/media/`. Si publicas en otra dirección, actualiza la URL canónica y las URLs de Open Graph y JSON-LD en los datos del sitio.
