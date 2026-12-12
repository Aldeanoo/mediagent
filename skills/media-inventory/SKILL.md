---
name: media-inventory
description: Inventaría un lote de material grabado (vídeos y fotos de un negocio) con Marketing OS. Úsala cuando el usuario trae una carpeta nueva, dice "haz inventario", "mira qué hay en este lote" o antes de proponer contenido.
---

# Inventario de un lote

El inventario convierte una carpeta de material bruto en un mapa de **qué hay, qué sirve y para qué**. Tú haces de analista visual: el sistema te da los hechos técnicos y las hojas de fotogramas, y tú las miras y describes lo que ves.

## Pasos

1. **Autoriza e importa.** En Deska, prioriza la ruta absoluta de la carpeta en el equipo que ya tiene los archivos. Usa `preview_source_folder` cuando el usuario solicite una vista previa. Tras confirmarla, usa `add_source_folder` y `import_media` con la misma ruta y el mismo valor de `recursive`. Pasa la huella en `manifest` si hiciste una vista previa. Espera con `wait_for_jobs`. Los originales se leen en su carpeta. Un vídeo ya montado que el usuario quiere publicar no es material bruto: súbelo como versión de su pieza con `upload_version` (skill `ugc-video-editing`).
2. **Resumen técnico.** `list_media`: cuántos vídeos, fotos y Live Photos hay, minutos totales y si son HDR. Los clips de menos de 2 s y los de Live Photo (`live-photo-motion`) rara vez valen para un reel. Prioriza vídeos independientes de más de 5 s.
3. **Prepara.** `prepare_media` con `["contact_sheet"]` para todos los vídeos útiles, y con `["transcribe"]` para los que tienen audio si el negocio tiene vídeos con voz (`dialogueLed`) o si sospechas que alguien habla. Usa el idioma del contenido del negocio. Al solicitar otro idioma o modelo, pásalos tanto a `prepare_media` como a `get_transcript`. Cada variante se conserva y el modelo por defecto es `large-v3`.
4. **Mira cada hoja.** `get_contact_sheet` devuelve la imagen con marcas de tiempo y, si la hay, la transcripción. Describe **solo lo que ves**:
   - `description`: una o dos frases concretas ("El pizzaiolo estira la masa sobre mármol y añade tomate; al final mete la pizza al horno").
   - `tags`: ingredientes, acciones, espacios, personas.
   - `people`: quién aparece (usa los protagonistas de la marca si los reconoces; si no, "persona").
   - `quality`: `usable`, `weak` (movida, tapada, a contraluz) o `unusable`.
   - `moments`: tramos en segundos con lo que ocurre (gancho visual, frase completa, gesto clave, plato terminado).
   - `suggestedUses`: reel, foto, apoyo (b-roll), cierre.
   Después guarda con `record_media_analysis`. No inventes ingredientes ni personas que no se ven. Si algo es ambiguo, dilo.
5. **Historias.** Agrupa los clips en **historias editoriales**: una receta, un pedido especial, el horno, el servicio a mesa. Para cada historia indica los clips y tramos, si hay voz, el gancho posible y qué falta.
6. **Informe.** Guarda con `write_report` y un título como `inventario-<fecha>`. Incluye totales, historias propuestas, clips descartados y por qué, y qué grabar la próxima vez. Cada guardado devuelve su propio ID y ruta. Consulta el historial con `list_reports`.
7. **Panel.** Llama a `get_panel_snapshot`. Envía `setSnapshot` a `marketing_os__set_snapshot` y `setIntakeCatalog` a `marketing_os__set_intake_catalog`. Usa `set_intake_preview` y `set_intake_batch` con el negocio y el `requestId` de la solicitud para mostrar la vista previa y el progreso. Usa los IDs reales que devuelve el trabajo de importación.

## Rendimiento

Lotes grandes (cientos de archivos): importa todo, pero prepara hojas y transcripciones primero de los vídeos independientes de más duración. Mira las hojas en tandas y guarda el análisis según avanzas, no al final.
