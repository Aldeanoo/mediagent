# Supabase

Supabase aporta Auth, Postgres, Realtime y Storage privado. Ejecuta las 11 migraciones desde `001_schema.sql` hasta `011_device_extension_metadata.sql` en orden mediante SQL Editor. Como alternativa usa `pnpm --filter @mos/api db:migrate` con `SUPABASE_DB_URL` en el entorno. Crea un bucket privado `marketing-os` en Storage, con límite de 50 MiB por archivo.

Si la base ya tiene las migraciones `001`–`010`, ejecuta `011_device_extension_metadata.sql`. `apply-settings.sql` contiene esa misma migración para aplicarla desde el SQL Editor; úsalo solo si todavía no has aplicado la migración `011`.

Para cargar el [seed SQL](seed.sql) en un proyecto de prueba, crea primero un usuario de Supabase Auth. En el editor SQL, ejecuta esta sentencia seguida del contenido de `seed.sql` en la misma sesión.

```sql
SET mos.seed_user_id = 'UUID_DE_UN_USUARIO_DE_AUTH';
```

El seed añade datos de ejemplo para ese usuario. [Modelo y políticas](../docs/data-model.md) · [Configuración](../docs/setup.md).

`pnpm --filter @mos/api test` comprueba las migraciones y operaciones en Postgres embebido. La comprobación de Auth, Storage y Realtime en Supabase requiere un proyecto conectado.
