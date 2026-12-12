# Enviar Marketing OS Web a revisión

Notas para enviar la versión `1.0.0` de este panel al Marketplace de Deska con **Submit for review**. Referencias: [manifiesto](https://www.deska.dev/docs/panel-manifest), [publicación y revisión](https://www.deska.dev/docs/panel-publishing), [sandbox](https://www.deska.dev/docs/panel-sandbox) y [tokens de tema](https://www.deska.dev/docs/panel-theming).

## Texto de «qué cambió»

Copia el bloque tal cual (939 caracteres; el límite es 1000).

```text
Primera versión pública de Marketing OS Web, para negocios pequeños que graban su día a día.

Para qué sirve: el negocio (por ejemplo, una pizzería) sube sus grabaciones. El agente propone piezas, reels verticales y fotos, que se revisan y se corrigen antes de usarlas. Cada corrección se guarda como regla de estilo del negocio y se recuerda en las piezas siguientes. Después se planifica el calendario de publicación y se genera la web del negocio. Todo dentro de Deska. La publicación en redes la hace el negocio: el producto no publica por su cuenta.

Cómo funciona el panel: muestra la Web App con deska.embed. La barra tiene Inicio, que vuelve a cargar /app, y Abrir en el navegador (permiso open-url) para descargas y pantalla completa. Con signedInEmbeds la sesión se mantiene entre aperturas. El panel no dibuja formularios ni hace peticiones de red.

Para probarlo sin cuenta: en la pantalla de acceso, «Continuar como invitado».
```

## Antes de pulsar Submit

1. `version` en `panel.json` es mayor que la última enviada (ahora `1.0.0`). Una versión enviada no se puede cambiar: para reenviar, sube el número.
2. En Deska, **Load a folder** con `apps/deska-web-panel` no muestra nada en **What to fix**.
3. Con el panel en el canvas, en tema claro y en tema oscuro, y con otro color de acento:
   - la barra se lee bien y el foco del teclado se ve en **Inicio** y **Abrir en el navegador**;
   - se ve «Cargando la Web App…» hasta que aparece la Web App;
   - **Inicio** vuelve a `/app`;
   - **Abrir en el navegador** pide confirmación la primera vez y abre `https://marketing-os-web-chi.vercel.app/app`.
4. Sin red, la barra muestra «Sin conexión…» y vuelve a la normalidad al recuperarla.
5. Con el permiso `open-url` desactivado, **Abrir en el navegador** explica el error y el resto sigue funcionando.
6. En `screenshots/` hay 5 capturas png de 1280×800, de menos de 2 MB cada una, que muestran el panel tal como se ve con la cuenta de demostración y el negocio de ejemplo:
   - `01-panel-campanas-claro.png`: panel del negocio con las campañas «Pizza del mes» y «Martes a jueves», en claro.
   - `02-estudio-campanas-oscuro.png`: Estudio de contenido con las dos campañas, en oscuro.
   - `03-reglas-claro.png`: las 5 reglas del negocio, en claro.
   - `04-chat-oscuro.png`: Chat con el agente del estudio, sin mensajes enviados, en oscuro.
   - `05-crear-pieza-claro.png`: diálogo «Crear pieza» con la campaña «Pizza del mes» elegida, en claro.
7. `name` (16), `description` (115) y `author` (22) están dentro de sus límites (40, 140 y 40).
8. El paquete solo tiene extensiones permitidas y ningún archivo fuera de esta carpeta.

## Riesgos de la revisión

- **Formulario de acceso dentro del embed.** La lista de Deska pide que el panel nunca dibuje un formulario de contraseña ni una página de acceso. La página del panel no lo hace: el formulario es el de la Web App, dentro del embed, igual que en otros paneles con embeds (por ejemplo, [Nivo](https://deska.dev/panels/nivo-player)). Aun así, la revisión puede verlo como página de acceso, porque `/auth/login` vive en el mismo host que se embebe y Deska no permite embeber páginas de acceso.
- **Dominio `*.vercel.app` compartido.** El host declarado es exacto (`marketing-os-web-chi.vercel.app`), sin comodines, pero es un subdominio de un dominio compartido. La revisión puede pedir un dominio propio.
- **Funciones que no van en el embed.** El sandbox de Deska bloquea descargas, portapapeles, pantalla completa y ventanas nuevas. El acceso con GitHub (OAuth por redirección) no funciona dentro del embed; con Google y con passkey no está comprobado. Para todo eso está **Abrir en el navegador**.
- **Solo escritorio.** El panel está pensado para 1280×800. En anchos pequeños, la barra deja solo los iconos, pero la Web App no está adaptada a un panel estrecho.
- **`signedInEmbeds`.** Hasta que Deska verifique la versión, la Web App se ve sin sesión en cada carga. Cambiar `embeds` o `signedInEmbeds` en una versión futura pide aprobación y verificación nuevas.

## Qué responder si Deska pregunta

- **¿El panel pide contraseñas?** No. La página del panel solo tiene una barra con dos botones y el hueco del embed. El acceso es el de la Web App de Marketing OS, en su propio dominio y dentro del embed. El panel no puede leer el embed ni lo que se escribe en él.
- **¿Por qué `signedInEmbeds`?** Para que la sesión de la Web App se mantenga y no haya que entrar cada vez que se abre el panel.
- **¿Por qué `open-url`?** Para el botón «Abrir en el navegador», que abre la misma dirección fuera de Deska cuando hace falta descargar, copiar, usar pantalla completa o entrar con GitHub.
- **¿Qué datos envía el panel?** Ninguno. No declara `network` y no hace peticiones. La Web App embebida habla con su propia API.
- **¿Cómo se prueba sin cuenta?** En la pantalla de acceso, «Continuar como invitado». Si hace falta una cuenta con datos, la cuenta de demostración se da por un canal privado, nunca en «qué cambió».
- **¿Pueden pedir un dominio propio?** Si la revisión lo exige, se cambia el host en `panel.js` (`WEB_APP_URL`) y en `panel.json` (`embeds`), se sube `version` y se reenvía. Ese cambio pide aprobación nueva.
