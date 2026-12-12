# Analíticas de redes sociales y Umami

## Importar estadísticas

En **Analíticas → Redes sociales → Importar estadísticas**, abre la guía de una red. Sube hasta 10 archivos CSV o XLSX y 8 MB en total. El resumen muestra la red detectada, las filas, los días con datos, las publicaciones y los avisos. Revisa el resumen y confirma para guardar. Si el informe no identifica su red en la cabecera, el nombre o los enlaces, elígela en el campo de ayuda y vuelve a revisar.

Guías contrastadas con documentación oficial el **11 de diciembre de 2026**. Las páginas de Studio y Business Suite requieren una sesión con acceso a la cuenta. Las etiquetas pueden variar con el idioma y la versión de la interfaz.

| Red | Cómo exportar | Fuentes |
| --- | --- | --- |
| Instagram | Desde un ordenador, abre Estadísticas → Contenido en Meta Business Suite. Selecciona la cuenta profesional de Instagram vinculada al negocio. Elige 28 días, pulsa **Exportar datos**, selecciona las publicaciones y descarga CSV o XLSX cuando esté disponible. | [Abrir Estadísticas de contenido](https://business.facebook.com/latest/insights/content) · [Guía de Meta Business Suite](https://es-es.facebook.com/business/learn/lessons/meta-business-suite-inbox-insights) · [Estadísticas de Instagram](https://www.secure.facebook.com/business/learn/lessons/instagram-insights-course) |
| Facebook | Desde el mismo panel, elige una página en la que puedas ver estadísticas. En Contenido, escoge 28 días y **Exportar datos**. Selecciona el conjunto de métricas y CSV o XLSX cuando esté disponible. | [Abrir Estadísticas de contenido](https://business.facebook.com/latest/insights/content) · [Guía de Meta Business Suite](https://es-es.facebook.com/business/learn/lessons/meta-business-suite-inbox-insights) |
| TikTok | En escritorio, abre TikTok Studio → Analíticas → Contenido. Si aparece **Descargar datos** o **Exportar**, descarga CSV o XLSX. Empieza por 28 días cuando el selector lo permita. Las cuentas de empresa pueden descargar el resumen oficial desde Analíticas de Web Business Suite. La documentación pública confirma la descarga en escritorio y los rangos de Business Suite. La ubicación exacta del botón en Studio y el formato ofrecido pueden variar por cuenta. | [Abrir TikTok Studio](https://www.tiktok.com/tiktokstudio/analytics) · [Guía oficial de analíticas de TikTok](https://newsroom.tiktok.com/product-tutorial-tiktok-analytics?lang=en) · [Web Business Suite](https://ads.tiktok.com/resources/help/article/navigate-web-business-suite) |
| YouTube | En YouTube Studio, abre Estadísticas → **Modo avanzado** o **Ver más**. Selecciona el desglose por contenido, un periodo de 28 días y **Exportar vista actual** como CSV. Si se descarga un ZIP, extráelo y sube **Table data.csv** o **Datos de tabla**. Google limita la exportación a 500 filas. | [Abrir YouTube Studio](https://studio.youtube.com/) · [Modo avanzado y exportación](https://support.google.com/youtube/answer/9717005?hl=es) |

Las guías de Meta y Google confirman los pasos de navegación. La disponibilidad de cada botón dentro de una cuenta autenticada queda sujeta al acceso y a la versión que muestra la plataforma. Los formatos de tabla aceptan encabezados habituales en español e inglés, incluidos `Post ID` y `Permalink` de Meta, `Video views` y `Watched full video` de TikTok, y `Content`, `Video publish time` y `Views` de YouTube. Conserva los nombres de los ficheros originales para facilitar la detección.

## Extensión para Chrome/Edge

1. Desde la raíz del repositorio ejecuta `pnpm extension:release`. El comando compila la extensión en la carpeta estable `<repo>/extension/marketing-os` con su ID fijo (`boaceooedcmicgcmfklgcomgafdhddbc`).
2. Abre `chrome://extensions` o `edge://extensions` y activa el **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona `<repo>/extension/marketing-os`. [Guía completa de la extensión](browser-extension.md).
4. Genera un código en **Configuración → Extensión** (o **Analíticas → Redes sociales**) y pégalo en **Configuración** de la extensión. Está vinculado al negocio, caduca en diez minutos y se utiliza una vez.
5. Comprueba el emparejamiento, lanza **Sincronizar ahora** o revoca el acceso desde **Configuración → Extensión**. En **Analíticas → Redes sociales** puedes revisar la última lectura y los avisos de inicio de sesión o captcha.

La extensión tiene su propio token revocable y ámbitos de configuración e ingesta. El horario que recibe es **08:00**, en hora local del navegador. La configuración incluye los perfiles propios y los competidores de ese negocio.

## Respaldo automático público

El trabajador local consulta las publicaciones públicas de YouTube, TikTok y Facebook con yt-dlp y de Instagram con Instaloader anónimo. En Facebook, yt-dlp recibe los enlaces a vídeos que la página pública muestra en su HTML. Lee hasta 12 por perfil, espera cuatro segundos entre perfiles y no inicia sesión ni descarga medios. Un límite o muro de acceso se registra como necesidad de iniciar sesión en el registro de lecturas. El volumen disponible depende de la red. Una publicación puede traer vistas y faltar su fecha o viceversa.

Instala las dependencias en el mismo Python que usa el trabajador:

```powershell
python -m pip install -r workers/local/python/requirements.txt
```

Si utilizas un entorno virtual, define `MOS_PYTHON` con su ejecutable. Las versiones fijadas son **yt-dlp 2026.12.6** e **Instaloader 4.16.1**. Para actualizarlas, cambia las versiones de `requirements.txt`, reinstala en ese entorno y repite las pruebas de lectura y normalización. [yt-dlp](https://github.com/yt-dlp/yt-dlp) · [Instaloader](https://instaloader.github.io/)

Enlaza el trabajador desde Configuración y mantenlo en ejecución. Al reclamar tareas después de las 08:00 del servidor, la API prepara el trabajo diario para los perfiles sin una lectura exitosa de la extensión en las últimas 24 horas. Desde **Actualizar** también puedes solicitarlo. La cola aplica reserva, latidos y reintentos.

Las métricas pueden aparecer como **Importado**, **Extensión** o **Público**, con la fecha de captura. Las lecturas de competencia se comparan por perfil. El crecimiento necesita una lectura anterior al periodo seleccionado y la frecuencia necesita fechas de publicación. Un valor no disponible se muestra con un guion.

## Prueba pública del 11 de diciembre de 2026

Se solicitaron tres publicaciones por perfil con yt-dlp 2026.12.6. [Google Developers en YouTube](https://www.youtube.com/@GoogleDevelopers/videos) devolvió tres vídeos y 520, 627 y 55.000 vistas. La lectura plana no devolvió fechas ni seguidores en ese canal. [@tiktok](https://www.tiktok.com/@tiktok) devolvió un muro de acceso o límite y el trabajador lo registró como `login_wall`, con cero publicaciones.

La prueba sin red conserva los campos del primer resultado de YouTube y una proyección reducida de la [respuesta pública archivada de Instagram](https://github.com/MohanSha/InstagramResearch/blob/master/custom_endpoint/profile_posts_custom.md#structure-of-posts-list_of_posts--number-depending-on-the-first-param-in-url) que Instaloader carga como `Post`.

## Umami

**Estudio web → Umami** permite habilitar Umami Cloud con el plan Hobby gratuito o usar una instancia autoalojada. Guarda la configuración del sitio en el negocio. La clave o el token permanecen en el servidor. Tras generar y desplegar el sitio con el script activado, consulta las métricas en **Analíticas → Web**. [Configuración del rastreador](https://umami.is/docs/tracker-configuration) · [API de Umami](https://umami.is/docs/api)
