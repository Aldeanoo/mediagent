# Analíticas e informes editoriales

## Conectar Umami

Configura el entorno de la API. En local el arranque existente carga el `.env` de la raíz. Usa una credencial autorizada con acceso de lectura al sitio del negocio.

```dotenv
# Identificadores ficticios. Sustituye el ID del negocio y el ID del sitio.
MOS_ANALYTICS_UMAMI_SITES='{"biz_00000000000000000000000000":{"websiteId":"11111111-1111-4111-8111-111111111111","apiBaseUrl":"https://umami.example/api","tokenEnv":"MOS_UMAMI_READ_TOKEN_FIRST"}}'
MOS_UMAMI_READ_TOKEN_FIRST=
```

- Usa el ID `biz_…` de Marketing OS como clave y asigna un sitio distinto a cada negocio. Los valores con prefijo `MOS_UMAMI_READ_TOKEN_` se inyectan solo en la API. Omite la entrada de un negocio para desconectarlo.
- Para una instalación propia indica la base `https://<servidor>/api` y una clave o token Bearer compatible con la respuesta numérica del endpoint de estadísticas. HTTP se admite en loopback. [Referencia de estadísticas de Umami](https://docs.umami.is/docs/api-reference/get-website-stats)
- Si el negocio ya tiene una cuenta autorizada de Umami Cloud, usa `https://api.umami.is/v1` o su ruta regional `/us` o `/eu` con la clave existente de esa cuenta. [Autenticación y regiones de Umami Cloud](https://docs.umami.is/docs/cloud/api-key)
- La lectura usa `GET`, un plazo de seis segundos y rechaza redirecciones. El estado vacío exige una respuesta válida con todas las métricas a cero. La configuración de recogida de datos en el sitio se gestiona por separado.

## Consultar o descargar

`GET /v1/businesses/:businessId/analytics?days=30` acepta `7`, `30` y `90` días anteriores a la generación, en UTC. Se autoriza el negocio antes de consultar la fuente. La respuesta se sirve sin caché.

El informe y su descarga Markdown incluyen fuente, fecha de consulta, intervalo e ID del sitio cuando se pudo leer. Las operaciones incluyen piezas creadas, actualizadas o vinculadas a trabajos y entregables del periodo, con estado actual y evidencias por ID. Los tiempos de trabajo incluyen la espera desde el alta y se calculan si el fin pertenece al periodo. La duración del render procede del entregable. El QA con huella discrepante se omite y el QA histórico sin huella se identifica. Las métricas sociales figuran como desactivadas hasta disponer de una importación validada o una cuenta autorizada.

## Preparación manual

`POST /v1/businesses/:businessId/analytics/manual-preparation` recibe `contentId`, `revisionId`, `platform`, `scheduledFor`, `copy` y `confirmed: true`. Requiere una sesión de usuario y que `revisionId` sea la versión en uso de la pieza (`inUseRevisionId`).

La API devuelve un comprobante `prepared` con ID, fecha, usuario que confirmó, versión de la pieza, texto, plataforma y fecha prevista en UTC en la pantalla. Descárgalo para conservarlo. La preparación se realiza sin conexión a la plataforma y el comprobante se guarda por descarga local. Usa `MOS_ANALYTICS_MANUAL_PREPARATION=0` para desactivarla.

## Puntos de integración

| Archivo | Cambios aditivos |
|---|---|
| `packages/schemas/src/api.ts` | Imports de esquemas existentes para sus proyecciones, contratos de consulta e informe y del comprobante manual, dos entradas en `API_ROUTES`. |
| `apps/api/src/app.ts` | Imports de analíticas, opción de inyección aislada, inicialización con el entorno del servidor y registro de dos handlers bajo la autenticación existente. |
| `apps/web/lib/api.ts` | Imports de tipos y dos métodos que reutilizan el cliente autenticado y los esquemas de respuesta. En demo devuelven un error explícito. |
| `apps/web/app/app/analytics` y `apps/web/components/analytics` | Consulta por negocio, vista de evidencias, exportación Markdown y formulario con comprobante descargable. |

Para el equipo web, retirar «Próximamente» de Analíticas en `apps/web/components/app-shell.tsx` y actualizar la ficha de la ruta en `apps/web/README.md`.

Las pruebas usan registros sintéticos declarados, un repositorio efímero y un servidor Umami de prueba en loopback. Ejecuta `pnpm --filter @mos/api test -- src/analytics.test.ts` y `pnpm --filter @mos/web test -- test/analytics.test.tsx`.
