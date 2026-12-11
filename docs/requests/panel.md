# Contratos solicitados por el panel de Deska

1. Añadir `learnRule: z.boolean().optional()` a `PanelDecision`. La casilla «Guardar como regla» necesita transmitir su valor hasta el núcleo cuando la decisión es `request_changes`. El panel incorpora el campo en la salida de su acción mientras se actualiza el contrato compartido.
2. Exportar `PanelSnapshotInput` para el transporte de la acción `set_snapshot`, con fichas derivadas de `PanelContentCard.omit({ storyboardFiles: true })`. El snapshot del dominio conserva su forma actual. Deska rechaza `contents.items.storyboardFiles.items` por estar a profundidad cinco. El publicador del panel puede enviar fotogramas en `upsert_content` tras cada snapshot.

El panel guarda la cola y la vista en un único documento del SDK para confirmar decisiones y su indicador «Procesando» en una sola escritura. La acción `get_pending_decisions` es su interfaz pública y devuelve un objeto con `decisions` y `hasMore`, tal como exige el esquema raíz de Deska.
Resuelto por el orquestador: ambos cambios aplicados en @mos/schemas (PanelSnapshotInput, PanelDecision.learnRule) y get_panel_snapshot devuelve { setSnapshot, upsertContents }.

## T-16 · Consumidor de la cola

Actualizar la guía `skills/ugc-video-editing/SKILL.md` y cualquier consumidor del panel. La lectura `get_pending_decisions` devuelve `businessId` para el lote y `decisionId` para cada intento. Resolver la revisión actual con `get_content` para ese negocio, comprobar si la aprobación o corrección ya consta en el núcleo y enviar `ack_decisions({ businessId, decisions: [{ contentId, revision, decisionId, outcome }] })`. Los resultados definitivos son `applied`, `stale`, `not_found` y `rejected`. Los errores transitorios se quedan en cola. Para avanzar, la siguiente lectura pasa `{ businessId, afterDecisionId }` con el ID del último intento leído. El publicador debe añadir `businessId: setSnapshot.business.id` a los upserts y demás acciones parciales. Estos campos de transporte ya están definidos en el manifiesto del panel.

El núcleo puede ejecutar el protocolo con los contratos existentes. Para automatizar la clasificación del rechazo sin depender de mensajes, se solicita que `approve_revision` y `request_changes` distingan el motivo verificable en la respuesta estructurada, con los valores estables `stale_revision`, `review_closed` y `qa_blocked`. El consumidor trata los dos primeros como `stale`, comprueba si la operación ya estaba aplicada en un reintento y usa `rejected` para QA bloqueado. Conserva en cola los fallos sin clasificación definitiva.
