# 09. Analíticas de redes y web

Marketing OS recoge estadísticas de **Instagram, Facebook, TikTok y YouTube** sin pedir claves OAuth de plataformas ni pagar herramientas de terceros, y combina esos datos con el tráfico web de **Umami**. En **Analíticas** (`/app/analytics`), la barra superior reúne **Resumen**, **Redes sociales** y **Web**. La página incluye el selector de periodo (**Últimos 7 días**, **Últimos 30 días**, **Últimos 90 días**) y el botón **Descargar informe** en Markdown.

![Panel de Analíticas en Marketing OS](../../apps/web/public/landing/analytics-1440.webp)

Cada métrica muestra siempre su origen (**Importado**, **Extensión** o **Público**) y su fecha de captura. Cuando un dato no está disponible se muestra un guion (`—`).

## 1. Importar estadísticas (CSV y XLSX) con guía por red

Es la vía más fiable y completa, porque proviene directamente de tus paneles oficiales.

1. Abre **Analíticas → Redes sociales** (`/app/analytics?tab=redes`) y ve al bloque **Importar estadísticas**.
2. Despliega la guía de la red que quieras exportar:

| Red | Dónde exportar el informe oficial | Formato y notas |
| --- | --- | --- |
| **Instagram** | En ordenador, abre **Meta Business Suite → Estadísticas → Contenido**, elige tu cuenta profesional de Instagram, selecciona **28 días** y pulsa **Exportar datos**. | CSV o XLSX. |
| **Facebook** | En **Meta Business Suite → Estadísticas → Contenido**, selecciona tu página, elige **28 días** y pulsa **Exportar datos**. | CSV o XLSX. |
| **TikTok** | En ordenador, abre **TikTok Studio → Analíticas → Contenido** (o Web Business Suite en cuentas de empresa), elige **28 días** y pulsa **Descargar datos** / **Exportar**. | CSV o XLSX (según disponibilidad de la cuenta). |
| **YouTube** | Abre **YouTube Studio → Estadísticas → Modo avanzado** (o **Ver más**), desglose por **Contenido**, periodo **28 días** y **Exportar vista actual → CSV**. | Si descarga un ZIP, extráelo y sube **`Table data.csv`** (o *Datos de tabla*). Google limita la exportación a 500 filas. |

3. Conserva el nombre original del archivo (ayuda a detectar la red automáticamente). Arrástralo a **Arrastra tus archivos aquí** o pulsa **Seleccionar archivos**.
   - **Límites:** hasta **10 archivos** y **8 MB en total** por carga (`.csv` y `.xlsx`).
4. Revisa el **Resumen de importación** (red detectada, filas, días con datos, publicaciones y avisos). Si el archivo no identifica su red y salen 0 filas, elige la red en **Ayuda para identificar la red** y vuelve a revisar.
5. Pulsa **Confirmar importación**.

**Qué deberías ver:** los KPIs (`Reproducciones`, `Alcance`, `Interacciones`, `Seguidores`, `Retención media`), la gráfica **Evolución diaria en redes** y **Publicaciones destacadas** se actualizan con etiquetas de origen **Importado**.

## 2. Extensión de navegador para Chrome y Edge

La extensión oficial MV3 (`@mos/browser-extension`, versión `1.0.0`, **ID fijo `boaceooedcmicgcmfklgcomgafdhddbc`**) lee métricas desde la sesión que ya tienes abierta en tu navegador, en segundo plano, abriendo una sola pestaña inactiva cada vez.

![Popup de la extensión de Marketing OS](../../apps/browser-extension/.screenshots/popup.png)

### Paso 1. Compilar y cargar la extensión (4 pasos)

1. Desde la raíz del repositorio, ejecuta:

```bash
pnpm extension:release
```

   **Qué deberías ver:** el script compila la extensión, crea la carpeta estable `<repo>/extension/marketing-os` (con `manifest.json` dentro) y `<repo>/extension/marketing-os-extension.zip`, e imprime la ruta absoluta y el ID fijo `boaceooedcmicgcmfklgcomgafdhddbc`.
2. Abre `chrome://extensions` en Chrome o `edge://extensions` en Edge.
3. Activa el interruptor **Modo de desarrollador** (esquina superior derecha).
4. Pulsa **Cargar descomprimida** y selecciona la carpeta **`<repo>/extension/marketing-os`** *(no cargues `apps/browser-extension/dist` manualmente; usa `extension/marketing-os`)*.

> **Cómo actualizarla tras cambios en el repo:** vuelve a ejecutar `pnpm extension:release` y pulsa **Recargar** en la ficha de la extensión. Como el ID es fijo, conservas tu emparejamiento y horario.

### Paso 2. Emparejar con tu negocio

![Opciones de emparejamiento de la extensión](../../apps/browser-extension/.screenshots/options.png)

1. Con la API (`8787`) y la Web App (`3000`) en marcha, abre **Configuración → Extensión** (`/app/settings?tab=extension`) o el bloque **Extensión para Chrome/Edge** en **Analíticas → Redes sociales**.
2. Comprueba que aparece el estado **Instalada** (la web detecta automáticamente el ID fijo). Pulsa **Generar código** para obtener un código de un solo uso válido durante **10 minutos**.
3. Abre el icono de la extensión en Chrome/Edge y entra en **Configuración**:
   - Conserva la **URL de la API local** (`http://127.0.0.1:8787` o `http://localhost:8787`).
   - Pega el código en **Código de emparejamiento** y pulsa **Emparejar**.

**Qué deberías ver:** el distintivo de la extensión cambia a **Emparejada** y en la web pasa a **Instalada y emparejada**.

### Paso 3. Sincronizar, programar y revisar el registro

- **Lectura manual:** pulsa **Actualizar ahora** en el popup de la extensión, o **Sincronizar ahora** desde **Analíticas → Redes sociales** / **Configuración → Extensión**.
- **Lectura diaria automática:** la API entrega el horario **`08:00`** (hora local del navegador), con una variación aleatoria de `±15 minutos`. Puedes fijar otra hora en **Configuración** de la extensión marcando **Usar otra hora en este navegador** y pulsando **Guardar horario**. Necesita una ventana normal del navegador abierta; si estuvo cerrado más de 24 horas, recupera la lectura al volver a abrirlo.
- **Ritmo seguro y límites:** espera entre **3 y 8 segundos** entre páginas y lee un máximo de **20 páginas** por ejecución (rotando el cursor para seguir con los perfiles restantes en la siguiente pasada). Si una red pide inicio de sesión o CAPTCHA, la extensión se detiene de inmediato para esa red, muestra `!` en el icono y te avisa para que lo resuelvas tú mismo.
- **Pausar o desvincular:** puedes desactivar cualquier red desde su interruptor en el popup, revisar las últimas 20 ejecuciones en **Ver registro**, o desvincular el navegador con **Desemparejar** (o **Revocar acceso** desde **Configuración → Extensión**).

## 3. Respaldo automático público (`yt-dlp` e Instaloader)

Si la extensión lleva más de **24 horas** sin conseguir una lectura de algún perfil, el **trabajador local** puede consultar los datos públicos disponibles sin iniciar sesión:

1. Instala las dependencias Python del trabajador (`yt-dlp==2026.12.6` e `instaloader==4.16.1`) como se indica en [02. Instalación](02-instalacion.md#paso-2-instalar-dependencias-python-transcripción-qa-de-voz-y-respaldo-de-analíticas).
2. Mantén tu equipo vinculado ejecutando `pnpm --filter @mos/cli start worker`.
3. **Ejecución automática:** cuando el worker reclama tareas pasadas las **08:00** del servidor, la API encola automáticamente el trabajo `analytics_public_sync` para los perfiles sin lectura reciente de la extensión.
4. **Ejecución manual:** en **Analíticas → Redes sociales**, ve a **Respaldo automático público** y pulsa **Actualizar**.
5. **Qué hace exactamente:** usa `yt-dlp` en YouTube, TikTok y Facebook e `Instaloader` anónimo en Instagram; lee hasta **12 publicaciones por perfil**, espera **4 segundos** entre perfiles y **no descarga vídeos ni inicia sesión**. Si una red impone un muro de acceso, queda registrado como `login_wall` y verás el aviso **Lectura pública limitada por la red** en el registro de lecturas.

## 4. Seguimiento de la competencia

1. En **Analíticas → Redes sociales**, abre el bloque **Competencia** y pulsa **Añadir competidor** (puedes registrar hasta **11 competidores** por negocio).
2. Escribe el **Nombre** y los enlaces o usuarios públicos en **Instagram**, **Facebook**, **TikTok** y **YouTube**, y pulsa **Guardar competidor**.
3. Tanto la extensión como el respaldo público incluyen automáticamente los perfiles de tus competidores en su configuración.
4. Revisa la tabla **Comparación de perfiles** para comparar **Seguidores**, **Crecimiento** (requiere una lectura anterior al periodo seleccionado), **Vistas medias** y **Publicaciones por semana** (requiere fechas de publicación).

## 5. Analítica web (Umami)

Abre **Analíticas → Web** (`/app/analytics?tab=web`) tras configurar Umami en [08. Estudio web](08-estudio-web.md#configurar-analítica-web-gratuita-con-umami). Verás el origen (**Umami Cloud** o **Umami autoalojado**), cinco KPIs (**Visitantes**, **Visitas**, **Páginas vistas**, **Rebote**, **Duración media**), la gráfica **Tráfico web diario** y el desglose por **Páginas principales**, **Referentes**, **Países** y **Dispositivos**.

---

[← 08. Estudio web (Astro y Umami)](08-estudio-web.md) · [Índice](00-indice.md) · Siguiente: [10. Asistente lateral y chat →](10-asistente.md)
