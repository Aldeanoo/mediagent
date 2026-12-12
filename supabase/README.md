# Supabase

Supabase aporta Auth, Postgres, Realtime y Storage privado. Ejecuta las migraciones [001](migrations/001_schema.sql), [002](migrations/002_queue.sql), [003](migrations/003_supabase_rpc.sql), [004](migrations/004_audit_backend.sql), [005](migrations/005_audit_hardening.sql), [006](migrations/006_analytics.sql), [007](migrations/007_rule_attachments.sql), [008 analítica](migrations/008_analytics_ingest.sql), [008 intake](migrations/008_content_intake.sql), [009](migrations/009_device_capabilities.sql) y [010](migrations/010_version_uploads.sql) en orden mediante SQL Editor. La 010 guarda la reserva de cada vídeo subido como versión (`version_uploads`): la API solo confirma esa clave en la pieza para la que se pidió. Como alternativa usa `pnpm --filter @mos/api db:migrate` con `SUPABASE_DB_URL` en el entorno. Crea un bucket privado `marketing-os` en Storage, con límite de 500 MiB (524 288 000 bytes) por archivo. Ese tamaño lo necesita un vídeo subido como versión nueva ([`MAX_VERSION_UPLOAD_BYTES`](../packages/schemas/src/version-upload.ts)). La API mantiene en 50 MiB el resto de subidas. El límite global de subida del proyecto, en la configuración de Storage, también debe admitir 500 MiB. En el plan gratuito de Supabase ese límite es de 50 MB, así que un vídeo mayor no llega al bucket.

Si la base ya tiene las migraciones 001–003, puedes ejecutar 004–007 juntas en el SQL Editor. Copia las cuatro migraciones numeradas en ese orden.

Para cargar el [seed SQL](seed.sql) en un proyecto de prueba, crea primero un usuario de Supabase Auth. En el editor SQL, ejecuta esta sentencia seguida del contenido de `seed.sql` en la misma sesión.

```sql
SET mos.seed_user_id = 'UUID_DE_UN_USUARIO_DE_AUTH';
```

El seed añade datos de ejemplo para ese usuario. [Modelo y políticas](../docs/data-model.md) · [Configuración](../docs/setup.md).

`pnpm --filter @mos/api test` comprueba las migraciones y operaciones en Postgres embebido. La comprobación de Auth, Storage y Realtime en Supabase requiere un proyecto conectado.
