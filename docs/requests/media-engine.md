# Solicitudes de integración del motor multimedia

Historial de integración. El lockfile se integra desde la raíz y el trabajador actual está descrito en su [README](../../workers/local/README.md).

## Contratos

- Añadir a la verificación un `RenderKind` o las dimensiones esperadas del entregable. El contrato actual pasa solo la ruta, el plan y el contexto. El motor local deriva la calidad de `preview.mp4` o `final.mp4`. Con otro nombre, acepta las dimensiones de cualquiera de las dos calidades según el plan.
- Actualizar el comentario de `MediaEngine.validatePlan`. Devuelve `{ ok: false, errors }` para que la interfaz pueda mostrar todos los errores. `render` convierte ese resultado en `EnginePlanError`.

## Integración del repositorio

- Regenerar el `pnpm-lock.yaml` de la raíz al integrar `@mos/media-engine` y `@mos/worker-local`. El motor añade Sharp y el trabajador enlaza ambos paquetes. En el worktree de medios se instalaron las dependencias con `pnpm install --no-lockfile`.
- El trabajador mantiene sus esquemas de entrada locales mientras el orquestador conecta la persistencia. Los trabajos de render reciben `input.plan` y el contexto de la revisión por dependencia. Los demás usan `input.assetId` y los campos opcionales descritos en el README del trabajador.
