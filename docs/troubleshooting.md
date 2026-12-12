# Diagnóstico

| Síntoma | Qué comprobar |
| --- | --- |
| Rutas largas en Windows, `ENAMETOOLONG` o rutas que fallan al extraer el ZIP | Usa una raíz más corta para clonar, extraer o generar proyectos. Para el espacio local, define `MOS_WORKSPACES_DIR` con una ruta absoluta corta. Si Git tropieza con rutas largas al clonar o extraer, revisa su configuración de rutas largas y la política de Windows. |
| El ZIP funciona con un tar pero falla desde Git Bash | Comprueba qué ejecutable se está usando. En Windows, usa el tar de Windows para inspeccionar el ZIP. El E2E remoto y las pruebas del worker lo seleccionan explícitamente. |
| `ENOSPC` o disco lleno | Comprueba la unidad del workspace y la de temporales. Calcula espacio para originales remotos de trabajo, proxies, transcripciones, renders, `dist/` y el ZIP. Conserva los originales y los artefactos revisados. Después de recuperar espacio, consulta la cola y reintenta los trabajos fallidos que lo permitan. |
| NVENC aparece en la lista de FFmpeg pero falla al codificar | Consulta `check_hardware`. El motor prueba una codificación breve y usa un encoder disponible. El camino de CPU usa libx264. CUDA para Whisper se decide aparte. |
| HDR HLG lavado, oscuro o sin color | Confirma con FFprobe que el original HLG conserve sus metadatos de color y que el FFmpeg elegido incluya zscale y libass. El motor convierte los medios HLG a SDR BT.709 en sus derivados de vídeo. Conserva intacto el original. |
| Falla la transcripción o falta un modelo | Comprueba el intérprete de `MOS_PYTHON` y sus dependencias. En CPU se puede fijar `MOS_WHISPER_DEVICE=cpu`. La primera transcripción puede descargar el modelo. |
| Epidemic Sound devuelve HTTP 401 | Omite el catálogo en la demo con `MOS_DEMO_NO_MUSIC=1`. Revisa autorización y licencia con el proveedor antes de usar una pista. |
| Turbopack espera cambios de archivos continuamente en Windows | Si tarda en compilar en un worktree en uso, prueba el servidor de desarrollo con webpack mediante `pnpm --filter @mos/web dev --webpack`. |
| La UI enseña fixtures al enlazar un equipo | Para usar Supabase Auth y la API, inicia la Web App con `NEXT_PUBLIC_API_MOCK=0`. La Web App de demostración se identifica en pantalla. |
| La UI indica «Solo local» | Comprueba que el worker terminó y sincronizó la entrega. Un render de más de 50 MiB se queda en el equipo. Solo un vídeo subido como versión llega a 500 MiB. Si hay objeto privado y la URL venció, solicita una nueva desde la UI. |
| «Subir vídeo» falla al enviar un vídeo de más de 50 MB | El bucket `marketing-os` y el límite global de subida del proyecto de Supabase deben admitir 500 MiB por archivo. En el plan gratuito el límite global es de 50 MB. [Supabase](../supabase/README.md). |
| «Subir vídeo» devuelve `upload_rejected` | El mensaje indica qué bloqueo no cumple el vídeo. Exporta otra vez el vídeo y súbelo. Los avisos no impiden la subida. [Reglas de la subida](architecture.md#del-inventario-al-máster). |
| La pieza sigue en **Procesando vídeo** | En la Web App, el trabajo `import_version` lo ejecuta el worker de un equipo enlazado (`marketing-os worker`). Comprueba que esté en marcha y consulta el trabajo. En MCP, sigue el `jobId` con `wait_for_jobs`. Si el trabajo falla, la pieza se libera y no queda versión. |
| El panel muestra una revisión pero su vídeo falta | Recarga el paquete que contiene el MP4 y vuelve a enviar el snapshot correspondiente. Consulta las acciones y la rotación de medios. |
| Versión desfasada, `version_in_use` o HTTP 409 | Vuelve a leer la pieza o el registro antes de usar una versión o guardar. Una versión en uso o pendiente de uso no se rehace: crea otra versión. Una versión subida tampoco (`uploaded_version`): crea otra versión o sube otro vídeo. `no_generated_version` indica que la pieza solo tiene vídeos subidos y no hay plan del que partir. Para sincronización, identifica las dos versiones y resuelve con el comando de la CLI. |

```powershell
Get-Command tar, ffmpeg, ffprobe
& "$env:SystemRoot/System32/tar.exe" -tf '<ruta-al-zip>'
ffprobe -v error -select_streams v:0 -show_entries stream=color_space,color_transfer,color_primaries '<ruta-al-original>'
pnpm --filter @mos/cli start doctor
```

[Motor multimedia](../packages/media-engine/README.md) · [CLI](../apps/cli/README.md) · [Panel](../apps/deska-panel/README.md).
