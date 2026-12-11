# Integración del cómputo remoto

## Contrato para la Web App

Consulta `GET /v1/businesses/:businessId/compute/capabilities` con el token del negocio activo. Cada destino tiene un campo `available`. En Modal y Colab, `types` enumera los trabajos admitidos. Sin un ejecutor autorizado, Modal devuelve `{ "available": false, "types": [] }`. El equipo local figura como disponible tras recibir actividad reciente de un worker vinculado. La cola local admite trabajos mientras el equipo está desconectado.

La Web App puede habilitar Modal cuando la respuesta indique que está disponible y que admite el tipo de trabajo elegido. El selector actual de ajustes debe consumir estas capacidades. Queda por añadir las rutas de capacidades y descarga a `API_ROUTES` y a sus clientes tipados.

`POST /v1/jobs` con `compute: "modal"` admite `type: "contact_sheet"` e `input: { assetId, frames? }`. El número de fotogramas va de 1 a 12 y el valor predeterminado es 12. Se requiere una cuenta de usuario y un vídeo MP4 o MOV registrado en el almacenamiento privado del mismo negocio. Se devuelve un `JobHandle` y el estado se consulta en `GET /v1/jobs/:jobId`. Tras completarse, `GET /v1/jobs/:jobId/compute/output` ofrece una URL firmada temporal para el JPEG. El registro del trabajo conserva la clave del objeto.

- `409 modal_unavailable` o `409 colab_unavailable` indica que el destino solicitado no tiene un proveedor activo.
- `400 compute_type_unsupported` indica que un Modal activo no admite el tipo solicitado.
- `409 remote_asset_required` indica que falta una copia privada válida del vídeo registrado.
- `409 job_key_conflict` indica que la clave de idempotencia ya se usó para otro trabajo.

## Contrato del ejecutor de Modal

La integración se activa con `MOS_MODAL_URL`, `MOS_MODAL_PROXY_KEY`, `MOS_MODAL_PROXY_SECRET`, `MOS_MODAL_WORKER_SECRET` y una lista explícita de negocios en `MOS_MODAL_BUSINESS_IDS` (IDs separados por comas). La URL debe ser HTTPS y apuntar al origen de la aplicación en `*.modal.run`. La API comprueba que el bucket sea privado y que la respuesta autenticada de `GET /health` indique `protocol: "mos-contact-sheet-v1"`, `storageOrigin` y `bucket` coincidentes.

`POST /execute` recibe el protocolo, los IDs del negocio, del trabajo y del vídeo, el nombre, el tamaño, el SHA-256, el número de fotogramas y las dos URLs firmadas. El ejecutor debe comprobar que ambas URLs estén limitadas al origen, bucket y objetos esperados. Debe validar el tamaño y el SHA-256 del vídeo descargado, generar la hoja de contacto y subir el JPEG antes de responder `{ "status": "completed" }`. Puede devolver `{ "status": "failed", "code": "..." }` con uno de los códigos `source_unavailable`, `source_changed`, `unsupported_media`, `render_failed` o `upload_failed`. La API verifica que el objeto de salida exista con un tamaño válido. Si pierde la respuesta, comprueba el objeto al vencer el plazo de ejecución y evita un segundo envío.

Queda pendiente disponer de un ejecutor compatible desplegado en Modal y validar el recorrido con Storage privado y un vídeo de prueba autorizado. Las pruebas de esta rama usan un repositorio en memoria, almacenamiento de prueba y respuestas simuladas del proveedor.
