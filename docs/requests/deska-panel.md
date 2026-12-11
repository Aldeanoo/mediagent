# Proyección de reglas y miniaturas de inventario en Deska

El manifiesto del panel admite dos campos opcionales compatibles con el snapshot existente. El núcleo sigue publicando todas sus proyecciones actuales.

- Añadir `rules[].active` como booleano opcional al contrato compartido y proyectar también las reglas desactivadas dentro del límite de 50. Las entradas antiguas se entienden como activas.
- Añadir `inventory.thumbnailFiles` como lista opcional de hasta seis rutas locales `media/`. Publicar copias de miniaturas ya generadas en el workspace, dentro del presupuesto de medios y del paquete. Sin estos archivos el panel muestra los totales y el mensaje de miniaturas ausentes.

El panel ya valida y renderiza los dos campos cuando el agente los incluye. La extensión no cambia los IDs, la cola de revisión ni la forma de los snapshots antiguos.
