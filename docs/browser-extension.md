# Extensión de Marketing OS para Chrome y Edge

La extensión recoge estadísticas de Instagram, TikTok, YouTube y Facebook con la sesión que ya tienes abierta en el mismo perfil del navegador. La configuración de perfiles y negocios viene de tu Marketing OS local y los esquemas Zod de emparejamiento, configuración e ingesta se comparten directamente desde `@mos/schemas/analytics-ingest`.

## Instalar y emparejar

1. En la raíz del repositorio, ejecuta `pnpm install` y `pnpm --filter @mos/browser-extension build`. La carpeta que contiene `manifest.json` es `apps/browser-extension/dist`.
2. En Chrome, abre `chrome://extensions`. En Edge, abre `edge://extensions`. Activa **Modo de desarrollador**, pulsa **Cargar descomprimida** y selecciona `dist`. Si recibiste el ZIP, extráelo y selecciona la carpeta que contiene `manifest.json`. [Guía de Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) · [Guía de Edge](https://learn.microsoft.com/microsoft-edge/extensions-chromium/getting-started/extension-sideloading)
3. En la web de Marketing OS, abre **Configuración → Extensión del navegador** y genera un código. En el menú de la extensión, abre **Configuración**, conserva la URL predeterminada de la API (`127.0.0.1:8787` por HTTP) o usa `localhost:8787` con el mismo esquema, pega el código y pulsa **Emparejar**.
4. Abre el popup y pulsa **Actualizar ahora**. Consulta el estado por red y abre **Ver registro** para revisar qué páginas se abrieron, a qué hora y con qué resultado. Puedes pausar cada red desde su interruptor.
5. Si quieres desvincular este navegador, pulsa **Desemparejar**. La extensión elimina el token, la alarma y las últimas lecturas de este navegador.

La hora diaria viene de la configuración de Marketing OS. **Usar otra hora en este navegador** establece una preferencia local. Desmarca la opción y guarda el horario para volver a usar la hora de la web. Cada lectura diaria puede empezar hasta 15 minutos antes o después de la hora elegida. Al volver a abrir el navegador, se recupera una lectura vencida o una ausencia de más de 24 horas desde el último intento. Se necesita una ventana normal abierta.

## Métricas que puede leer

| Red | Perfil y publicaciones públicas | Perfil propio |
| --- | --- | --- |
| YouTube | Suscriptores, cantidad de vídeos y vistas del canal si están en la página. Vistas, «Me gusta», comentarios y fecha por vídeo o Short si se muestran. | Studio lee vistas, impresiones, alcance cuando se publica como audiencia única y variación de suscriptores del canal. En Contenido y Estadísticas por vídeo recoge contadores, duración media y porcentaje medio visto. [YouTube Analytics](https://support.google.com/youtube/answer/12220281) · [Retención](https://support.google.com/youtube/answer/9314415) |
| TikTok | Seguidores, seguidos, vídeos y «Me gusta» acumulados. Vistas, «Me gusta», comentarios, compartidos y fecha de vídeos o carruseles. | TikTok Studio añade vistas, visitas al perfil y nuevos seguidores del periodo. En el contenido puede leer guardados, compartidos, tiempo medio y retención cuando la tabla o el detalle los muestran. |
| Instagram | Seguidores, seguidos y publicaciones. Reproducciones, «Me gusta», comentarios y fecha cuando están disponibles en posts y reels. | El panel profesional puede mostrar alcance, impresiones, vistas, visitas, seguidores e interacciones. En las estadísticas de un reel puede leer alcance, guardados, compartidos y tiempo medio si hay un enlace de estadísticas accesible desde la página. [Panel profesional de Instagram](https://www.secure.facebook.com/business/learn/lessons/instagram-insights-course) |
| Facebook | Seguidores y «Me gusta» de la página. Vistas, reacciones, comentarios, compartidos y fecha en las publicaciones y reels de la página. | Business Suite añade alcance, impresiones, vistas, visitas, nuevos seguidores e interacciones del periodo. El contenido puede incluir alcance, vistas, reacciones, comentarios, compartidos y tiempo medio por publicación. [Estadísticas de Meta Business Suite](https://z-p4-lookaside.fbsbx.com/business/help/4185855074991336?id=916550222172854) |

El extractor conserva los datos estructurados disponibles y completa los campos faltantes con el HTML. Los contadores abreviados se convierten en estimaciones enteras. Las estadísticas de cuenta requieren un periodo identificable en la página. Las métricas ausentes se omiten.

## Permisos y privacidad

| Permiso | Para qué se utiliza |
| --- | --- |
| `storage` | Guarda el token de Marketing OS, preferencias, programación y las últimas 20 lecturas en este navegador. |
| `alarms` | Programa la lectura diaria y reintenta cuando falta una ventana normal. |
| `tabs` | Abre y cierra las pestañas de lectura y comprueba su dirección y estado. |
| `scripting` | Ejecuta el lector local en cada pestaña de lectura cuando está cargada. |
| `notifications` | Avisa si una red exige una sesión o una verificación. |

Los permisos de sitio se limitan a Instagram, TikTok, YouTube, YouTube Studio, Facebook, Meta Business Suite y la API HTTP de loopback en el puerto 8787. El lector funciona en el entorno aislado de la extensión. Usa el HTML y los datos estructurados ya presentes en la pestaña. Omite las cookies, contraseñas, tokens de redes sociales, pies de foto, mensajes y archivos multimedia. El lote enviado incluye métricas, referencias canónicas de perfil y publicación, fechas disponibles y el estado del perfil. Se conservan únicamente los parámetros necesarios para identificar algunas publicaciones o páginas de Facebook y vídeos de YouTube.

Las lecturas abren una sola pestaña inactiva cada vez, esperan de 3 a 8 segundos entre páginas y tienen un tope de 20 páginas. Si una red pide login, verificación o CAPTCHA, la extensión deja de abrir páginas de esa red durante la lectura, muestra una alerta en el icono y solicita una notificación del navegador. Resuelve el aviso desde tu sesión habitual en la propia red. El permiso de notificaciones del sistema puede condicionar la aparición del aviso.

La web puede solicitar una lectura o consultar su estado mediante mensajes externos. Se admiten los orígenes HTTP `localhost:3000` y `127.0.0.1:3000`. Usa el ID que aparece en la ficha de la extensión del navegador. El estado externo expone únicamente el emparejamiento, la fecha de la última lectura completada y el resumen por red. El token se envía en el encabezado Bearer de la API local.

## Verificación y mantenimiento

```sh
pnpm --filter @mos/browser-extension typecheck
pnpm --filter @mos/browser-extension test
pnpm --filter @mos/browser-extension build
pnpm --filter @mos/browser-extension exec playwright install chromium
pnpm --filter @mos/browser-extension test:e2e
pnpm --filter @mos/browser-extension zip
pnpm -r typecheck
```

`dev` recompila con cambios locales. Recarga la ficha de la extensión desde el navegador para aplicar cambios al manifiesto o al service worker. `zip` genera `apps/browser-extension/marketing-os-browser-extension.zip` con los archivos de instalación. El E2E usa un mock HTTP en el puerto 8787 y un servidor HTTPS de fixtures local. Chromium conserva los nombres de dominio de las redes al abrir las pestañas de prueba. Las capturas se guardan en `apps/browser-extension/.screenshots/`. [Extensiones en Playwright](https://playwright.dev/docs/chrome-extensions)

Las fixtures sintéticas reproducen formas públicas de datos embebidos y HTML semántico con valores ficticios. [Renderizadores de YouTube](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/youtube/_tab.py) · [Datos de hidratación de TikTok](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/tiktok.py) · [Estructuras de Instagram](https://github.com/instaloader/instaloader/blob/master/instaloader/structures.py)

La cobertura depende del HTML, la región y el tipo de cuenta. Los paneles y enlaces son variables. La extensión deja fuera las métricas que requieren clics, cambiar de cuenta o activo, recorrer más páginas o cuya procedencia no puede confirmar. Las pruebas usan datos de muestra y Chromium. Chrome y Edge se instalan de forma descomprimida y la verificación con cuentas reales queda pendiente.
