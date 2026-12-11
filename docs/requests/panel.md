# Contratos solicitados por el panel de Deska

1. Añadir `learnRule: z.boolean().optional()` a `PanelDecision`. La casilla «Guardar como regla» necesita transmitir su valor hasta el núcleo cuando la decisión es `request_changes`. El panel incorpora el campo en la salida de su acción mientras se actualiza el contrato compartido.
2. Exportar `PanelSnapshotInput` para el transporte de la acción `set_snapshot`, con fichas derivadas de `PanelContentCard.omit({ storyboardFiles: true })`. El snapshot del dominio conserva su forma actual. Deska rechaza `contents.items.storyboardFiles.items` por estar a profundidad cinco. El publicador del panel puede enviar fotogramas en `upsert_content` tras cada snapshot.

El panel guarda la cola y la vista en un único documento del SDK para confirmar decisiones y su indicador «Procesando» en una sola escritura. La acción `get_pending_decisions` es su interfaz pública y devuelve un objeto con `decisions` y `hasMore`, tal como exige el esquema raíz de Deska.
Resuelto por el orquestador: ambos cambios aplicados en @mos/schemas (PanelSnapshotInput, PanelDecision.learnRule) y get_panel_snapshot devuelve { setSnapshot, upsertContents }.
