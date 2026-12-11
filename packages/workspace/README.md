# @mos/workspace

Persistencia de espacios JSON en disco. `Workspace.create`, `Workspace.list` y `Workspace.open` gestionan los espacios. Una instancia lee y actualiza el perfil, inventario, revisiones, transcripciones, calendario, trabajos e informes. Los auxiliares públicos de [`src/fs.ts`](src/fs.ts) validan datos y rutas y gestionan escrituras y bloqueos.

```ts
import { Workspace } from "@mos/workspace";

const workspace = await Workspace.open("fuoco-lento");
const { business } = await workspace.bundle();
console.log(business.id);
```

Ejecuta desde la raíz o establece una raíz absoluta con `MOS_WORKSPACES_DIR`. Desde la raíz, `pnpm --filter @mos/workspace typecheck` y `pnpm --filter @mos/workspace test` comprueban tipos y persistencia, versiones y rutas.
