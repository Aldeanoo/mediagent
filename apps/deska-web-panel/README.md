# Marketing OS Web para Deska

Panel comunitario de Deska que muestra la Web App de Marketing OS ocupando todo el panel con `deska.embed`. Arriba tiene una barra de 40 px con la marca y dos botones:

- **Inicio**: quita la Web App y la vuelve a cargar en `/app`. El SDK no permite navegar dentro del embed, así que volver al inicio y recargar son lo mismo. La sesión pertenece al panel y se mantiene.
- **Abrir en el navegador**: abre la misma dirección fuera de Deska.

Mientras la Web App carga, el panel lo indica. Si el sitio tarda más de 12 segundos, si no hay red o si Deska devuelve un error, lo explica en la página. Fuera de Deska (sin su SDK), avisa de que el panel solo funciona dentro de Deska.

Es un paquete distinto de [`apps/deska-panel`](../deska-panel/README.md). Ese panel declara `agent`, y Deska no deja que un panel con `agent` declare `embeds`.

## Archivos

| Archivo | Qué es |
| --- | --- |
| `panel.json` | Manifiesto: id `marketing-os-web`, versión, icono, color, permiso `open-url`, host en `embeds` y `signedInEmbeds`. |
| `index.html`, `panel.css`, `panel.js` | La página del panel: barra y hueco del embed. Sin peticiones de red ni CDNs. |
| `icon.svg` | Icono del panel: la «M» de la marca sobre el rojo de la Web App (`#b83823`). |
| `screenshots/` | Capturas para el Marketplace (1280×800, png). |
| `SUBMIT.md` | Notas para enviarlo a revisión: texto de «qué cambió», comprobaciones y riesgos. |

## Tema

La barra usa los tokens de tema que Deska escribe en la página (`--deska-bg`, `--deska-surface`, `--deska-text`, `--deska-focus`…), así que sigue el tema claro u oscuro y el acento que elija cada persona. Hasta que Deska los envía, y fuera de Deska, usa la paleta del espacio de trabajo de la Web App (`apps/web/app/globals.css`) según `prefers-color-scheme`. El rojo de la marca solo aparece en el icono.

## Cargarlo

1. En Deska, abre **Marketplace → Yours → My panels → Create a panel → Load a folder**.
2. Elige la carpeta `apps/deska-web-panel`.
3. Añade el panel al canvas. La primera vez que pulses **Abrir en el navegador**, Deska pregunta antes de abrir el enlace.

Si Deska muestra **What to fix**, ahí está el resultado de sus comprobaciones.

## Direcciones

La Web App está publicada en Vercel, en `https://marketing-os-web-chi.vercel.app/app`. La API publicada es `https://marketing-os-api-psi.vercel.app`; la Web App embebida la llama directamente, así que no hace falta declararla en `embeds`.

## Cambiar el host

Si la Web App cambia de dirección, hay que cambiarla en dos sitios:

1. `panel.js`: la constante `WEB_APP_URL` (dirección completa, con `https://` y la ruta `/app`).
2. `panel.json`: el host dentro de `embeds`, sin esquema, ruta ni puerto. Por ejemplo, `marketing-os-web-chi.vercel.app`.

Después, recarga la carpeta en Deska. Si los dos sitios no coinciden, el panel muestra «Deska no permite mostrar este sitio. Revisa el host en panel.json.». En una versión ya publicada, cambiar `embeds` pide una revisión nueva.

## Límites del embed

- Inicio de sesión: funciona con contraseña, con código por correo o como invitado. El inicio con GitHub (OAuth por redirección) no funciona dentro del embed.
- `signedInEmbeds` mantiene la sesión solo después de que Deska verifique la versión. Hasta entonces, la Web App se ve sin sesión.
- No hay descargas, portapapeles ni pantalla completa dentro del embed. Para eso, usa **Abrir en el navegador**.
- La dirección tiene que ser `https` y del host declarado.

## Publicarlo en el Marketplace

Para publicarlo hace falta pasar la revisión de Deska: una versión con `embeds` siempre se revisa. Los pasos, el texto de «qué cambió» y los riesgos están en [SUBMIT.md](SUBMIT.md). Referencias: [manifiesto](https://www.deska.dev/docs/panel-manifest), [publicación](https://www.deska.dev/docs/panel-publishing) y [SDK](https://www.deska.dev/docs/panel-sdk).

### Volver a hacer las capturas

Las capturas de `screenshots/` muestran la página real del panel (este `index.html` con `panel.css` y `panel.js`) con la Web App publicada debajo, iniciada con la cuenta de demostración del negocio de ejemplo Fuoco Lento. Se hicieron con Playwright a 1280×800: primero, capturas de la Web App en claro y en oscuro (`prefers-color-scheme`); después, la página del panel con un SDK `deska` simulado que coloca cada captura en el hueco del embed. El SDK simulado solo sirve para las capturas y no forma parte del paquete.
