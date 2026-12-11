# @mos/core

Orquesta el flujo editorial local sobre `Workspace`. `scanFolder`, `importFiles` y `recordAnalysis` cubren el inventario. `proposeRevision`, `requestChanges`, `approveRevision` y `queueFinalRender` gestionan el historial editorial. `kickRunner` ejecuta la cola y `retryLocalJob` reencola los fallos admitidos. Expone compilación de sitios y proyecciones para Deska. [Entrada pública](src/index.ts).

```ts
import { inventorySummary } from "@mos/core";
import { Workspace } from "@mos/workspace";

console.log(await inventorySummary(await Workspace.open("fuoco-lento")));
```

`pnpm --filter @mos/core typecheck` verifica los tipos. `pnpm --filter @mos/core test` verifica el flujo, los reintentos y la conservación de insumos.
