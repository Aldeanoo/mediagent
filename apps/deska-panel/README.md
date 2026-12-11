# Marketing OS para Deska

Desde la raíz del worktree, prepara la muestra sintética con FFmpeg en el PATH.

```powershell
node apps/deska-panel/dev/generate-media.mjs
```

En Deska, abre **Marketplace → Yours → My panels → Create a panel → Load a folder** y elige `apps/deska-panel`, la carpeta que contiene `panel.json`. En la biblioteca de paneles (`Ctrl+Shift+E`), la ruta documentada es **Community → Build a panel → Load a folder**. Añade el panel al canvas y pulsa reproducir.

El MP4 mide 720 × 1280, dura cinco segundos y usa H.264 + AAC, con `faststart`. Si el MP4 falla, se muestran los fotogramas de prueba.

La política de Deska permite vídeo de la misma procedencia que el paquete. El límite de 20 MB se aplica al código y las páginas. El MP4 y los JPG cuentan para los límites totales del paquete (1 GB comprimido, 2 GB descomprimido en publicación). Deska documenta la recarga de la carpeta al cambiar un archivo. Queda por comprobar en la app si copiar un archivo nuevo desencadena esa recarga automáticamente.

Política propuesta para `media/`: conservar las últimas tres previsualizaciones con nombre por revisión y sus imágenes, hasta 18 MB en total. Retirar primero las revisiones antiguas y conservar los originales fuera del panel.

[Manifiesto y límites](https://www.deska.dev/docs/panel-manifest) · [Sandbox](https://www.deska.dev/docs/panel-sandbox) · [Pruebas con carpetas](https://www.deska.dev/docs/panel-debugging)
