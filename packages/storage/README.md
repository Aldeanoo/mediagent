# @mos/storage

Claves de objetos, tickets de subida y lecturas temporales del bucket privado. `ObjectStorage` aplica las convenciones del dominio sobre un `StorageProvider`. `SupabaseStorageProvider` implementa el proveedor integrado. `MAX_UPLOAD_BYTES` (50 MiB) define el límite de subida. Solo un vídeo subido como versión, y su archivo convertido, llegan a `MAX_VERSION_UPLOAD_BYTES` (500 MiB) con la opción `maxBytes`, así que el bucket debe admitir ese tamaño. `remove` borra un objeto del negocio; la API lo usa para no dejar vídeos subidos que ninguna versión publica. [API pública](src/index.ts).

```ts
import { newId } from "@mos/schemas";
import { objectKey } from "@mos/storage";

const key = objectKey(newId("business"), "asset", newId("asset"), "toma.mov");
console.log(key);
```

Ejecuta `pnpm --filter @mos/storage typecheck` y `pnpm --filter @mos/storage test`. Las pruebas usan un proveedor local de prueba y comprueban claves, tamaños y firma.
