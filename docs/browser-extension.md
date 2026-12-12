# Extensión de Marketing OS para Chrome y Edge

La extensión recoge estadísticas de Instagram, TikTok, YouTube y Facebook con la sesión que ya tienes abierta en el mismo perfil del navegador. La configuración de perfiles y negocios viene de tu Marketing OS local y los esquemas Zod de emparejamiento, configuración e ingesta se comparten directamente desde `@mos/schemas/analytics-ingest`.

## Instalar y emparejar

La extensión usa una clave pública RSA-2048 embebida en `manifest.json` (`"key"`) que fija su ID en Chrome y Edge independientemente de la carpeta desde la que se cargue:

- **ID fijo:** `boaceooedcmicgcmfklgcomgafdhddbc`
- **Versión:** `1.0.0` (visible en el popup y en la página de configuración)

### Instalación oficial en 4 pasos

1. Desde la raíz del repositorio, ejecuta `pnpm extension:release`. El script compila la extensión y deja los archivos descomprimidos en `<repo>/extension/marketing-os` (con `manifest.json` directamente dentro) junto con el paquete distribuible `<repo>/extension/marketing-os-extension.zip`, e imprime la ruta absoluta y el ID fijo.
2. Abre `chrome://extensions` en Chrome o `edge://extensions` en Edge.
3. Activa **Modo de desarrollador**.
4. Pulsa **Cargar descomprimida** y selecciona `<repo>/extension/marketing-os`. [Guía de Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) · [Guía de Edge](https://learn.microsoft.com/microsoft-edge/extensions-chromium/getting-started/extension-sideloading)

### Cómo actualizar

Cuando haya cambios en la extensión, vuelve a ejecutar `pnpm extension:release` en la raíz del repositorio y pulsa el botón **Recargar** en la ficha de la extensión dentro de `chrome://extensions` o `edge://extensions`. Al mantener el ID fijo, se conservan el emparejamiento y las preferencias locales.

### Emparejamiento y uso

1. En la web de Marketing OS (`http://localhost:3000` o `http://127.0.0.1:3000`), abre **Configuración → Extensión del navegador**. La web detecta automáticamente si la extensión está instalada con su ID fijo (se puede sobrescribir opcionalmente con `NEXT_PUBLIC_EXTENSION_ID`).
2. Pulsa **Generar código**. En el menú de la extensión, abre **Configuración**, conserva la URL predeterminada de la API (`http://127.0.0.1:8787` o `http://localhost:8787`), pega el código y pulsa **Emparejar**.
3. Abre el popup y pulsa **Actualizar ahora**, o utiliza **Sincronizar ahora** desde **Analíticas → Redes sociales** en la web. Consulta el estado por red y abre **Ver registro** para revisar qué páginas se abrieron, a qué hora y con qué resultado. Puedes pausar cada red desde su interruptor.
4. Si quieres desvincular este navegador, pulsa **Desemparejar**. La extensión elimina el token, la alarma y las últimas lecturas de este navegador.

> **Clave privada de firma:** la clave privada RSA-2048 correspondiente a `"key"` no se versiona en el repositorio. Se guarda localmente en `%APPDATA%/MarketingOS/extension-signing-key.pem` y solo es necesaria si en el futuro se empaqueta un `.crx`.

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

La web puede solicitar una lectura (`mos.sync_now`) o consultar su estado (`mos.status`) mediante mensajes externos dirigidos al ID fijo `boaceooedcmicgcmfklgcomgafdhddbc` (o el definido en `NEXT_PUBLIC_EXTENSION_ID`). Se admiten únicamente los orígenes HTTP `localhost:3000` y `127.0.0.1:3000`. El estado externo expone únicamente el emparejamiento, la fecha de la última lectura completada y el resumen por red. El token se envía en el encabezado Bearer de la API local.

## Verificación y mantenimiento

```sh
pnpm extension:release
pnpm --filter @mos/browser-extension typecheck
pnpm --filter @mos/browser-extension test
pnpm --filter @mos/browser-extension build
pnpm --filter @mos/browser-extension exec playwright install chromium
pnpm --filter @mos/browser-extension test:e2e
pnpm --filter @mos/browser-extension zip
pnpm -r typecheck
```

`pnpm extension:release` compila la extensión, genera `extension/marketing-os/` (carpeta estable ignorada por git) y `extension/marketing-os-extension.zip`, e imprime la ruta absoluta y el ID fijo. `dev` recompila con cambios locales. Recarga la ficha de la extensión desde el navegador para aplicar cambios al manifiesto o al service worker. El E2E usa un mock HTTP en un puerto efímero local (enrutado sin interferir con el puerto 8787 ni el 3000) y un servidor HTTPS de fixtures local. Chromium conserva los nombres de dominio de las redes al abrir las pestañas de prueba. Las capturas se guardan en `apps/browser-extension/.screenshots/`. [Extensiones en Playwright](https://playwright.dev/docs/chrome-extensions)

Las fixtures sintéticas reproducen formas públicas de datos embebidos y HTML semántico con valores ficticios. [Renderizadores de YouTube](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/youtube/_tab.py) · [Datos de hidratación de TikTok](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/tiktok.py) · [Estructuras de Instagram](https://github.com/instaloader/instaloader/blob/master/instaloader/structures.py)

La cobertura depende del HTML, la región y el tipo de cuenta. Los paneles y enlaces son variables. La extensión deja fuera las métricas que requieren clics, cambiar de cuenta o activo, recorrer más páginas o cuya procedencia no puede confirmar. Las pruebas usan datos de muestra y Chromium. Chrome y Edge se instalan de forma descomprimida y la verificación con cuentas reales queda pendiente.
