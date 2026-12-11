# @mos/storage

Claves de objetos, tickets de subida y lecturas temporales del bucket privado. `ObjectStorage` aplica las convenciones del dominio sobre un `StorageProvider`. `SupabaseStorageProvider` implementa el proveedor integrado. `MAX_UPLOAD_BYTES` define el límite de subida. [API pública](src/index.ts).

```ts
import { newId } from "@mos/schemas";
import { objectKey } from "@mos/storage";

const key = objectKey(newId("business"), "asset", newId("asset"), "toma.mov");
console.log(key);
```

Ejecuta `pnpm --filter @mos/storage typecheck` y `pnpm --filter @mos/storage test`. Las pruebas usan un proveedor local de prueba y comprueban claves, tamaños y firma.
