# @mos/sync

Cliente para sincronizar un espacio con la API. `SyncClient` expone `sync`, `pull`, `push` y `resolve`. El `WorkspaceAdapter` conserva la base remota, aplica cambios y reconoce altas y actualizaciones. La CLI inyecta la implementación predeterminada. `createApiClient` valida las respuestas con `API_ROUTES` y devuelve errores HTTP como `ApiClientError`.

```ts
import { createApiClient } from "@mos/sync";

const api = createApiClient({ baseUrl: "http://127.0.0.1:8787", token: process.env.MOS_DEV_TOKEN });
console.log(await api("listBusinesses"));
```

Con la API en memoria y su token de desarrollo en el entorno, el ejemplo consulta los negocios accesibles. Ejecuta `pnpm --filter @mos/sync typecheck` y `pnpm --filter @mos/sync test` para comprobar los tipos y el flujo de sincronización con un servidor de prueba. [Conflictos](../../docs/architecture.md#local-first-y-conflictos).
