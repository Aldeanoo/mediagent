# Correcciones de la auditoría de Marketing OS

Este registro recoge la validación histórica de la integración. Para reproducir la demo actual, usa el [guion de demostración](demo-runbook.md). Las aprobaciones, `renderFinal`, la etapa `approve` y `--approve-preview` que cita pertenecen al flujo anterior a las versiones en uso. Hoy se elige una versión con `use_revision` o `useRevision`, la etapa se llama `use` y la opción `--use-preview`. El modelo vigente está en [Arquitectura](architecture.md#del-inventario-al-máster).

La rama `integration/audit` reúne AUD-01 a AUD-08 sobre `fix/audit-hardening`. La validación de integración usa datos de prueba y una compilación web en modo mock.

| Ticket | Estado final | Comprobación |
| --- | --- | --- |
| AUD-01 · T-18 | Integrado. El PUT se confirma con `completeAssetUpload` y la Web incorpora el registro devuelto. Las aprobaciones validan la vista previa y el QA. Los reintentos protegen la cola y las entregas. | Pruebas de rutas, sincronización y cola. La regresión de subida comprueba el registro de los mismos bytes y su presencia en el inventario. |
| AUD-02 · T-20 | Integrado. Content Studio aísla operaciones por negocio, muestra los conflictos de aprobación y sigue el ID nuevo de un render final reintentado. | Pruebas de Web para cambio de negocio, confirmación sin repetir el PUT, errores 409, progreso, acceso y descargas. |
| AUD-03 · T-22 | Integrado. La revisión fija los insumos antes de aprobarse. La cola local recupera trabajos y conserva las referencias a transcripciones, calendario e informes. | Pruebas del núcleo con insumos modificados, recuperación y un reel nuevo que se aprueba conservando el historial. |
| AUD-04 · T-21 | Integrado. El ZIP privado contiene el proyecto Astro editable y el sitio en `dist/`. La compilación solo publica material aprobado y la Web solicita una URL firmada al descargar. | La prueba del worker abre el ZIP, edita su fuente y recompila. `e2e-remote.ts` comprueba las entradas y compara el tamaño y el SHA-256 de los bytes descargados. |
| AUD-05 · T-19 | Integrado en la base. El panel conserva las decisiones por negocio y permite tramitar las vigentes tras un rechazo o un fallo reintentable. | Validador del manifiesto y pruebas de la cola de decisiones. |
| AUD-06 · T-23 | Integrado en la base. Analíticas muestra las fuentes, evidencias y el estado de Umami. Las publicaciones preparadas requieren confirmación externa. | Pruebas de informes, atribución y confirmación. |
| AUD-07 | Integrado en la base y conservado en Content Studio. El feedback guardado puede preparar una revisión nueva desde Web y chat, con plan validado y trabajo de vista previa. | Pruebas de API para la revisión y de Web para el flujo de feedback. |
| AUD-08 · T-24 | Integrado. Configuración consulta capacidades por negocio. El equipo local es el predeterminado. Modal y Colab se muestran desactivados con su motivo cuando están indisponibles. | Pruebas de API y Web con proveedores de prueba. Queda por desplegar y verificar un ejecutor compatible de Modal con almacenamiento privado. |

`pnpm exec tsx scripts/e2e-demo.ts final` crea un reel, genera sus vistas previas y aprueba la revisión corregida antes de solicitar el máster. `pnpm exec tsx scripts/seed-demo.ts [carpeta] --approve-preview` inicializa el negocio ficticio y recorre el mismo flujo hasta aprobar la vista previa. Sin la opción, el seed prepara el espacio de trabajo.

El despliegue requiere aplicar `supabase/migrations/004_audit_backend.sql` y disponer de `ffprobe` en la API para registrar subidas. Esta integración deja el E2E remoto verificado por tipos y fixtures. La ejecución con Supabase y la prueba con metraje real quedan fuera de esta validación.
