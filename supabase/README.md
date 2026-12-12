# Supabase

Supabase aporta Auth, Postgres, Realtime y Storage privado. Ejecuta las 10 migraciones [001](migrations/001_schema.sql), [002](migrations/002_queue.sql), [003](migrations/003_supabase_rpc.sql), [004](migrations/004_audit_backend.sql), [005](migrations/005_audit_hardening.sql), [006](migrations/006_analytics.sql), [007](migrations/007_rule_attachments.sql), [008 (analíticas)](migrations/008_analytics_ingest.sql), [008 (ingesta)](migrations/008_content_intake.sql) y [009](migrations/009_device_capabilities.sql) en orden mediante SQL Editor. Como alternativa usa `pnpm --filter @mos/api db:migrate` con `SUPABASE_DB_URL` en el entorno. Crea un bucket privado `marketing-os` en Storage, con límite de 50 MiB por archivo.

Si la base ya tiene las migraciones `001`–`007`, ejecuta `008_analytics_ingest.sql`, `008_content_intake.sql` y `009_device_capabilities.sql` en ese orden.

Para cargar el [seed SQL](seed.sql) en un proyecto de prueba, crea primero un usuario de Supabase Auth. En el editor SQL, ejecuta esta sentencia seguida del contenido de `seed.sql` en la misma sesión.

```sql
SET mos.seed_user_id = 'UUID_DE_UN_USUARIO_DE_AUTH';
```

El seed añade datos de ejemplo para ese usuario. [Modelo y políticas](../docs/data-model.md) · [Configuración](../docs/setup.md).

`pnpm --filter @mos/api test` comprueba las migraciones y operaciones en Postgres embebido. La comprobación de Auth, Storage y Realtime en Supabase requiere un proyecto conectado.
