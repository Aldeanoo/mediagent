# Referencias de estilo

Puedes usar un vídeo como guía de edición para una pieza y guardar su perfil para repetir el estilo en otras. Por ejemplo, pasa un vídeo y escribe «Quiero que el vídeo sea con este estilo, con planos cortos y cortes a tiempo con la música».

## Desde el equipo con MCP

Llama a `add_style_reference` con una ruta autorizada y `userBrief`, o con un enlace público HTTPS de TikTok, Instagram, YouTube, Facebook o Vimeo. El trabajador descarga enlaces con yt-dlp en el equipo. Si el proveedor exige iniciar sesión, usa un archivo local obtenido con permiso. El análisis admite hasta cinco minutos y 36.000 fotogramas. Los archivos locales admiten hasta 1 GiB. La descarga de enlaces requiere yt-dlp en el Python del trabajador y admite hasta 300 MiB. Si la plataforma restringe la descarga pública, usa un archivo local. El trabajador recupera el análisis del mismo SHA-256 dentro del negocio y conserva copias independientes para cada referencia.

El estado `awaiting_visual` indica que el agente ya puede abrir los JPG y la hoja de contacto. Una vez inspeccionados y registrados, el perfil pasa a `ready`. La herramienta `get_style_reference` muestra ritmo, gancho, encuadre, movimiento, color, subtítulos, música, transiciones y texto combinando mediciones y observaciones. [Skill del flujo](../../skills/style-reference/SKILL.md)

## Desde la Web App

El backend admite un enlace o un vídeo MP4, MOV, WebM o M4V en una subida firmada. Para archivos de más de 50 MiB, usa la ruta local MCP. La interfaz de referencias se construye sobre el [contrato HTTP](../api.md#referencias-de-estilo). El trabajador enlazado procesa la tarea cuando está disponible. Con `MOS_STYLE_USE_LINKED_DEVICE=1`, el MCP del mismo equipo puede consultar la referencia web y enviar el análisis visual usando las credenciales de su CLI. Configura `MOS_CLI_CONFIG_DIR` si la CLI tiene su configuración en un directorio distinto del habitual.

## Aplicar, guardar o borrar

Asocia una referencia lista a una pieza o guarda su perfil con un nombre como «Estilo ASMR cocina». Puedes hacer ambas cosas. Las reglas activas del negocio prevalecen sobre el estilo de la pieza y este prevalece sobre los valores predeterminados. El perfil queda fijado al generar el plan, tanto al crear una versión como al rehacer la actual. El QA guarda en esa versión los avisos sobre ritmo, gancho, color, subtítulos, pulso e hitos medibles. Una versión subida carece de plan y muestra un aviso cuando la pieza tiene un estilo cuya conformidad no se puede comprobar. Tras revisar los avisos, «Usar esta versión» selecciona la versión en uso cuando su archivo en alta calidad está listo. El render aplica los ajustes de color y subtítulos que quedan en el plan con su versión. El agente decide encuadre, cortes, estructura, transiciones, efectos y rótulos con las grabaciones autorizadas. Usa los segundos de pulso de la referencia para entender el ritmo y alinea manualmente el montaje con el pulso de la música de la pieza. [Medición con material real](../benchmarks/style-reference.md)

El vídeo y los fotogramas quedan en `workspaces/<slug>/references/<referenceId>/`. La subida web se guarda en el bucket privado del negocio hasta que se borra la referencia. Los fotogramas y el vídeo de referencia no forman parte del inventario de montaje ni del flujo de publicación. Al borrar una referencia web se retira el objeto remoto y se encola la limpieza del equipo vinculado. Si el equipo está desconectado, la limpieza espera a que vuelva. Para un equipo revocado o perdido, borra la copia del directorio local en ese equipo cuando esté disponible. Los perfiles de negocio guardados y las versiones existentes conservan sus ajustes.

[Índice de la guía](00-indice.md) · [Herramientas MCP](../mcp-tools.md#referencias-de-estilo)
