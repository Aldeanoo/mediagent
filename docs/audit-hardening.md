# Correcciones de la auditoría de Marketing OS

La rama `fix/audit-hardening` integra las correcciones de la auditoría sobre `9c6b9c4`. El entorno de referencia usa Supabase Storage y un equipo vinculado para renderizar. Cada ticket exige una prueba de regresión o una comprobación reproducible del recorrido afectado.

| Ticket | Trabajo | Criterio de aceptación |
| --- | --- | --- |
| AUD-01 · T-18 | Backend, datos y cola | Una subida se convierte en inventario utilizable. La vinculación y el primer sync preservan cambios y versiones. Aprobar exige una preview con QA y los reintentos recuperan trabajos sin duplicar entregas. |
| AUD-02 · T-20 | Web App | Cambiar de negocio no cruza escrituras. La subida, la revisión, el acceso, la descarga y los estados de error tienen un recorrido verificable. El comando de lint funciona con la versión instalada de Next. |
| AUD-03 · T-22 | Núcleo y multimedia | El máster usa los insumos revisados, la cola local recupera trabajos interrumpidos y transcripciones, calendario e informes se conservan con referencias válidas. |
| AUD-04 · T-21 | Website Studio | La exportación excluye material sin aprobar e incluye el proyecto Astro editable junto con el sitio estático. |
| AUD-05 · T-19 | Panel de Deska | Las decisiones obsoletas no impiden tramitar decisiones vigentes. El panel mantiene el ámbito del negocio y comunica fallos. |
| AUD-06 · T-23 | Analíticas e informes | La pantalla consulta datos atribuidos a una fuente y muestra el estado real de la configuración. Las publicaciones preparadas requieren confirmación externa para cambiar su estado final. |
| AUD-07 · Rama de integración | Corrección desde web y chat | El feedback guardado puede convertirse en una revisión nueva con un plan validado y un trabajo de preview. La revisión de origen y su feedback se conservan. |
| AUD-08 · T-24 | Cómputo | Los destinos expuestos coinciden con las capacidades disponibles y un destino sin proveedor activo devuelve un error explícito. |

La validación de integración comprueba el monorepo, la compilación web, el manifiesto del panel y el flujo de render con material autorizado. Las comprobaciones que necesitan servicios reales se registran con el proveedor y el resultado observado.
