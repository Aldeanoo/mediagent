# Seguridad y privacidad

- Parte de [`.env.example`](../.env.example). Guarda la clave de servicio de Supabase, el URI de Postgres y los tokens de proveedores solo en el entorno del servidor. Las variables `NEXT_PUBLIC_*` son visibles en el navegador. La Web App necesita la URL y la clave pública de Supabase.
- La API verifica tokens de Supabase Auth o tokens revocables de dispositivo. El dispositivo queda restringido al negocio vinculado. El token se guarda en credenciales locales con permisos de usuario y su hash se conserva en la base. El código de enlace es de un solo uso y caduca a los diez minutos.
- RLS permite lecturas a miembros de la organización y limita las columnas sensibles que pueden consultarse desde el navegador. La API aplica su propio control de alcance al operar con credenciales de servidor. Los tokens de prueba `MOS_DEV_TOKEN` solo se aceptan en memoria y loopback.
- Storage usa un bucket privado. Las URLs de lectura expiran en dos minutos. Un ticket para subir un original requiere PUT y confirmación de la API. Se valida tamaño, formato y SHA-256 al registrarlo. El worker comprueba tamaño y hash al descargar un original remoto y limpia su copia temporal.
- Conserva las carpetas autorizadas de origen en solo lectura. Los derivados y resultados van al espacio local. El panel empaqueta copias reducidas para revisión y actúa a través del agente. Carga únicamente medios que deban compartirse con el público de ese panel.
- El ZIP de Website Studio incluye fuente editable y `dist/`. El empaquetado usa una lista de entradas del proyecto y excluye credenciales y dependencias instaladas. Publica el sitio deliberadamente tras revisar los medios de las versiones en uso.

[Configuración](setup.md) · [Operaciones de Storage](../apps/api/README.md#registrar-material-subido-desde-la-web).
