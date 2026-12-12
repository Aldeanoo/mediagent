# Solicitudes de integración

Estos documentos conservan el contexto de cada solicitud. Para instalar y operar la revisión actual usa el [índice de guías](../README.md).

Las solicitudes anteriores a las versiones en uso mencionan aprobaciones, `approve_revision`, `renderFinal`, `approvedRevisionId` y estados como `final_ready`. Ese flujo ya no existe: una pieza tiene versiones y como mucho una en uso, que se elige con `use_revision` o `useRevision`. El modelo vigente está en [Arquitectura](../architecture.md#del-inventario-al-máster).

| Solicitud | Estado o referencia vigente |
| --- | --- |
| [Analítica](analytics.md) | Configuración de Umami, evidencias e informes. |
| [Backend](backend.md) | Historial de integración. Para la prueba remota vigente, usa [Website Studio](../website-studio.md#prueba-remota). |
| [Cómputo](compute.md) | Contrato del adaptador Modal. Queda pendiente el ejecutor desplegado. |
| [Motor multimedia](media-engine.md) | Historial de integración. La API y las opciones actuales están en el [README del motor](../../packages/media-engine/README.md). |
| [Panel](panel.md) | Historial de contratos y tratamiento de decisiones. Consulta la [guía del panel](../../apps/deska-panel/README.md). |
| [Web](web.md) | Propuestas iniciales resueltas en los contratos compartidos. Las rutas y los filtros vigentes están en la [API HTTP](../api.md). |
| [Verificación en Windows](docs.md) | Resultados de prueba y seguimiento de los fallos de lint y limpieza. |
| [Website Studio](website.md) | Propuesta inicial y seguimiento de auditoría. La guía actual describe el [ZIP editable](../website-studio.md). |
