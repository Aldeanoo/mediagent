# @mos/cli

`marketing-os` enlaza un dispositivo, guarda su configuración, sincroniza el espacio local y consume trabajos de la API. `login` es un alias de `link`. `doctor` comprueba FFmpeg, FFprobe, Python con faster-whisper y escritura en disco. `status` lista los trabajos del equipo. La [interfaz de comandos](src/index.ts) incluye `--api-url` para cambiar el origen.

En la Web App conectada, genera el código desde Configuración para el negocio. Desde la raíz ejecuta los siguientes comandos en orden y mantén el worker activo mientras se realizan trabajos.

```powershell
pnpm --filter @mos/cli start --help
pnpm --filter @mos/cli start link --code '<código-de-enlace>'
pnpm --filter @mos/cli start init
pnpm --filter @mos/cli start sync
pnpm --filter @mos/cli start worker
```

Usa `worker --once` para una sola consulta a la cola. `--types` limita los trabajos reclamados y `--workspace-dir` apunta a otra raíz de espacios. Los tokens quedan en el directorio de configuración de la CLI. [Permisos y resolución de conflictos](../api/README.md#sincronización-y-archivos).

La Web App puede encolar `import_path` en un equipo vinculado. El worker primero lista los medios y, tras la confirmación, registra la carpeta como origen de solo lectura y comparte el inventario con la API. Ajusta `MOS_IMPORT_ROOTS` para dar acceso a raíces adicionales o restringir el equipo a una carpeta dedicada. De forma predeterminada se admiten el perfil de usuario y los volúmenes de datos, con exclusiones para ubicaciones protegidas. La variable sustituye esos valores y usa el separador de rutas del sistema (`;` en Windows, `:` en macOS o Linux).

`pnpm --filter @mos/cli typecheck` y `pnpm --filter @mos/cli test` comprueban tipos, credenciales, sincronización y worker.
