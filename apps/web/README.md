# Marketing OS — Web App (`@mos/web`)

Interfaz web móvil y escritorio para dueños de negocio en **Marketing OS**, construida con Next.js (App Router), TypeScript estricto, Tailwind CSS, Supabase Auth y Vercel AI SDK UI, consumiendo los contratos compartidos de `@mos/schemas`.

## Variables de entorno

`next.config.ts` lee automáticamente el archivo `.env` de la raíz del monorepo (y permite sobrescribirlo desde `apps/web/.env.local`):

- `NEXT_PUBLIC_SUPABASE_URL` (o respaldo desde `SUPABASE_URL` en `.env` raíz)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (o respaldo desde `SUPABASE_ANON_KEY` en `.env` raíz)
- `NEXT_PUBLIC_API_URL` — URL base de `apps/api` (por defecto `http://localhost:8787`)
- `NEXT_PUBLIC_API_MOCK` — `1` para activar el modo de demostración con fixtures de **Pizzeria Fuoco Lento** validados con Zod; `0` (por defecto) para conectar únicamente contra la API real.

> Cuando `NEXT_PUBLIC_API_MOCK` no es `1`, la app **nunca** devuelve datos simulados de respaldo: muestra errores reales si la API o Supabase no están disponibles.

## Cómo ejecutar

Desde la raíz del repositorio:

### 1. Modo demostración (sin API ni credenciales de Supabase)

PowerShell:
```powershell
$env:NEXT_PUBLIC_API_MOCK="1"
pnpm --filter @mos/web dev
```

Bash:
```bash
NEXT_PUBLIC_API_MOCK=1 pnpm --filter @mos/web dev
```

Abre `http://localhost:3000`. Verás el aviso permanente **«Datos de demostración»** y el negocio de ejemplo **Pizzeria Fuoco Lento** con la etiqueta **«Ejemplo»**.

En este modo no hay equipo vinculado: las vistas previas de una versión nueva y la alta calidad se simulan en unos segundos reutilizando el vídeo de ejemplo, y sus trabajos lo indican («Simulación de la demostración»). **Subir vídeo** también se simula: no guarda el archivo y la versión subida reproduce el vídeo de la versión sobre la que se subió, con sus avisos y solo los controles que no dependen de un plan. Las reglas y los errores de las versiones son los mismos que en la API.

### 2. Modo real (con `apps/api` en puerto 8787 y Supabase Auth)

1. Configura `.env` en la raíz del repositorio con `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y (si procede) `NEXT_PUBLIC_API_URL=http://localhost:8787`.
2. Inicia la API (`apps/api`) en el puerto `8787`.
3. Arranca la web en el puerto `3000`:

```bash
pnpm --filter @mos/web dev
```

## Comprobaciones

```bash
pnpm --filter @mos/web lint
pnpm --filter @mos/web typecheck
pnpm --filter @mos/web test
pnpm --filter @mos/web build
```

El comando de lint ejecuta ESLint con los presets de Next y TypeScript. La primera ejecución descarga las versiones fijadas en el script de `apps/web/package.json` y las guarda en la caché local de la web. Las pruebas usan fixtures y simulan las respuestas de la API y del almacén.

### Integración con AUD-01

- El inventario confirma la subida después de recibir el `MediaAsset` de `POST /v1/businesses/:businessId/uploads/complete`. El servidor necesita verificar el objeto y registrar el asset. El cliente puede repetir el registro con la misma clave.
- Para usar una versión, su vista previa debe tener QA superado (`POST /v1/contents/:contentId/use`). Sin archivo de alta calidad, la versión queda pendiente mientras se prepara y la versión en uso no cambia; si falla, la ficha ofrece «Reintentar alta calidad». Reencolar un trabajo fallido depende de la cola de AUD-01 y sus migraciones.
- **Subir vídeo**, junto a **Crear otra versión**, sube un MP4 o MOV de hasta 500 MiB como la versión siguiente. Reutiliza la subida del inventario (PUT firmado o TUS con progreso) y confirma con `POST /v1/contents/:contentId/version-upload/complete`. Mientras el worker de un equipo enlazado procesa el vídeo, la ficha muestra **Procesando vídeo** y la versión en uso no cambia. La versión resultante lleva la marca **Subida**, sus avisos y, si se convirtió, «Convertido a H.264 para que se vea bien en redes». No tiene plan: **Trabajar en la actual** queda desactivada y **Crear otra versión** parte de la última versión generada, o se desactiva si la pieza solo tiene vídeos subidos. **Usar esta versión** la pone en uso al momento. [Secuencia de la subida](../api/README.md#subir-un-vídeo-como-versión).
- Con AUD-01, la descarga del ZIP solicita un enlace mediante `GET /v1/businesses/:businessId/website/builds/:jobId/zip-url`. El cliente acepta también el enlace que la API anterior incluía en el resumen de la última compilación.

## Pantallas incluidas

1. `/` — Landing pública
2. `/auth/login` y `/auth/register` — Acceso y registro con Supabase Auth
3. `/onboarding` — Asistente de alta (`POST /v1/businesses`) con «Lo dejo pendiente» → `business.pending`
4. `/app` — Panel con selector de negocio, campañas, trabajos en vivo (Supabase Realtime con fallback a polling) y campana de notificaciones
5. `/app/studio` y `/app/studio/[contentId]` — Inventario, campañas, historial, reproducción y descarga por URL firmada, disponibilidad local, QA, versiones (crear otra versión, trabajar en la actual, subir vídeo, usar esta versión) y alta calidad
6. `/app/rules` — Reglas del negocio con origen, activación y alta manual
7. `/app/chat` — Chat en streaming (`useChat`) contra `POST /v1/chat` con tarjetas enlazadas a piezas y trabajos
8. `/app/calendar` — Calendario mensual y vista de lista
9. `/app/website` — Generación de sitios Astro en el equipo vinculado, configuración de **Analítica web (Umami Cloud / autoalojado)** con inyección controlada de `<script defer>` y exportación del proyecto.
10. `/app/analytics` — Panel en tres pestañas (**Resumen · Redes · Web**): gestión de `socialLinks`, conexiones gratuitas (YouTube API pública, OAuth Meta/TikTok e importación CSV nativa), gráficas con shadcn/Recharts, publicaciones enlazadas a Content Studio, tráfico web de Umami e informes editoriales.
11. `/app/settings` — Perfil del negocio (incluidos enlaces de redes sociales), código de vinculación de repositorio (`marketing-os link --code XXXXXXXX`), dispositivos y modo de IA
