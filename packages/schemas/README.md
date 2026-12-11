# @mos/schemas

Contratos Zod y tipos inferidos para negocios, medios, edición, contenido, jobs, panel y API REST. La entrada pública es [`src/index.ts`](src/index.ts). `newId` emite IDs tipados por prefijo, `EditPlan` valida planes y `API_ROUTES` expone métodos, rutas y esquemas de red.

```ts
import { API_ROUTES, canTransition, newId } from "@mos/schemas";

const id = newId("business");
console.log(id, API_ROUTES.getBusiness.path, canTransition("queued", "processing"));
```

Ejecuta `pnpm --filter @mos/schemas typecheck` y `pnpm --filter @mos/schemas test`. Las pruebas cubren IDs, validación de dominio y contratos.
