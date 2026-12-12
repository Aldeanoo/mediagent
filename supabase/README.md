# Supabase

Supabase aporta Auth, Postgres, Realtime y Storage privado. Ejecuta las migraciones numeradas desde `001_schema.sql` hasta [014_style_references.sql](migrations/014_style_references.sql) en orden mediante SQL Editor. Como alternativa usa `pnpm --filter @mos/api db:migrate` con `SUPABASE_DB_URL` en el entorno. Crea el bucket privado `marketing-os`. Configura `MOS_STORAGE_MAX_OBJECT_MB` con el menor límite entre el bucket y el proyecto, en MB decimales. El valor predeterminado es 50 (50 000 000 bytes), compatible con el plan gratuito. La API rechaza el vídeo por encima de ese límite antes de firmar la subida. El flujo local de MCP y Deska admite hasta 500 MiB.

Si la base ya tiene `012_data_read_indexes.sql`, aplica primero [013_version_uploads.sql](migrations/013_version_uploads.sql). Crea las reservas de subida y amplía `mos_commit_ops`. La migración es idempotente y no cambia Storage. Si faltan migraciones anteriores, aplícalas en orden. `apply-perf.sql` reproduce la 012 y `apply-settings.sql` reproduce la 011.

Para referencias de estilo, aplica [014_style_references.sql](migrations/014_style_references.sql) después de [013_version_uploads.sql](migrations/013_version_uploads.sql). Puedes aplicarla antes de desplegar el código de referencias de estilo. Conserva el RPC de la 013 y añade un RPC específico para las referencias. [apply-style-references.sql](migrations/apply-style-references.sql) contiene el mismo SQL para el editor. Los estilos guardados se sincronizan con las preferencias del negocio. La tabla de referencias conserva sus propias versiones y tombstones de eliminación sin contenido.

Para cargar el [seed SQL](seed.sql) en un proyecto de prueba, crea primero un usuario de Supabase Auth. En el editor SQL, ejecuta esta sentencia seguida del contenido de `seed.sql` en la misma sesión.

```sql
SET mos.seed_user_id = 'UUID_DE_UN_USUARIO_DE_AUTH';
```

El seed añade datos de ejemplo para ese usuario. [Modelo y políticas](../docs/data-model.md) · [Configuración](../docs/setup.md).

`pnpm --filter @mos/api test` comprueba las migraciones y operaciones en Postgres embebido. La comprobación de Auth, Storage y Realtime en Supabase requiere un proyecto conectado.
