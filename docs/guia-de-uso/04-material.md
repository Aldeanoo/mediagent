# 04. Material y carpetas fuente

Marketing OS te ofrece **dos formas reales** de incorporar vídeos, fotos y audios a tu inventario: subirlos desde el navegador o indexar una carpeta directamente en tu equipo vinculado **sin doble subida**. En ambos casos, tus archivos originales nunca se modifican.

## Qué vía elegir

| Criterio | Desde este navegador | Desde una ruta del equipo vinculado |
| --- | --- | --- |
| **Tamaño máximo por archivo** | **50 MB** (límite del bucket en plan gratuito). | Sin límite de subida: los originales 4K se quedan en tu disco. |
| **Velocidad con vídeos pesados** | Sube el archivo completo a Supabase Storage (PUT directo `<= 6 MB` o TUS reanudable `> 6 MB`). | Instantáneo: el trabajador local lee metadatos con FFprobe y solo comparte el inventario (y derivados opcionales). |
| **Requisitos** | Solo navegador y API/Supabase activos. | Equipo vinculado con `marketing-os link` y `marketing-os worker` en ejecución. |
| **Dónde quedan los originales** | Bucket privado de Supabase (`remote-only`). | En tu carpeta local de solo lectura (`local`, etiqueta **Solo local**). |

## Vía 1: Subir archivos desde el navegador

> En las capturas de esta página se han difuminado algunas zonas de las miniaturas por privacidad.

![Subida de archivos desde el navegador](../../apps/web/.screenshots/intake/navegador-1440.png)

1. En **Panel** (`/app`) o **Estudio de contenido** (`/app/studio`), pulsa el botón **Subir contenido** y elige **Subir archivos**.
2. En la pestaña **Desde este navegador**, arrastra tus archivos o carpetas a la zona **Arrastra vídeos, fotos, audio o carpetas**, o pulsa **Elegir archivos** / **Elegir carpeta**.
3. Formatos admitidos:
   - **Vídeo:** `.mov`, `.mp4`, `.m4v`, `.webm` (en servidor la validación de medios acepta MP4 y MOV para inventario).
   - **Foto:** `.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`, `.avif`.
   - **Audio:** `.mp3`, `.m4a`, `.wav`.
   - **Límites por lote:** hasta **500 archivos** por lote y **50 MB** por archivo.
4. Para archivos de más de **6 MB**, la subida usa protocolo **TUS reanudable** en bloques de 6 MB y muestra los botones **Pausar** y **Reanudar** por si se corta la conexión.
5. Al terminar cada archivo, el servidor valida el tamaño, ejecuta `ffprobe` y calcula el hash **SHA-256** antes de registrar el lote.

**Qué deberías ver:** el cuadro cambia a **Lote incorporado** con el botón **Crear pieza con este material**, y los nuevos archivos aparecen en **Estudio de contenido → Inventario**.

## Vía 2: Usar una carpeta del equipo vinculado (sin doble subida)

Esta es la forma recomendada para grabaciones de móvil en 4K o lotes grandes.

![Importación desde ruta del equipo vinculado](../../apps/web/.screenshots/intake/ruta-1440.png)

### Paso 1. Enlazar tu equipo con `marketing-os link`

1. En la Web App (en modo real, `NEXT_PUBLIC_API_MOCK=0`), abre **Configuración → Integraciones** (`/app/settings?tab=repo`).
2. Pulsa **Generar código de vinculación**. Obtendrás un código de 8 caracteres de un solo uso válido durante **10 minutos** y el comando exacto listo para copiar.
3. En una terminal de tu equipo (desde la raíz del repositorio), enlaza el equipo, inicializa el espacio y arranca el trabajador:

**PowerShell (Windows):**

```powershell
pnpm --filter @mos/cli start --api-url "http://127.0.0.1:8787" link --code "TU_CODIGO"
pnpm --filter @mos/cli start init
pnpm --filter @mos/cli start sync
pnpm --filter @mos/cli start worker
```

**Bash (macOS / Linux):**

```bash
pnpm --filter @mos/cli start --api-url "http://127.0.0.1:8787" link --code "TU_CODIGO"
pnpm --filter @mos/cli start init
pnpm --filter @mos/cli start sync
pnpm --filter @mos/cli start worker
```

> **Consejo:** si instalaste el binario global o dentro del workspace, el nombre del comando es `marketing-os` (por ejemplo `marketing-os link --code TU_CODIGO`; `login` es un alias de `link`). Las credenciales se guardan con permisos restringidos de usuario en `~/.marketing-os/credentials.json`.

**Qué deberías ver:** en **Configuración → Dispositivos**, tu equipo aparece como **Worker conectado** junto con sus capacidades detectadas (GPU/NVENC, versión de FFmpeg y estado de Whisper).

### Paso 2. Previsualizar e importar la carpeta desde la Web App

1. Pulsa **Subir contenido → Usar carpeta del dispositivo** (pestaña **Desde una ruta del equipo vinculado**).
2. Selecciona tu **Equipo vinculado** (debe mostrarse como **En línea**).
3. Escribe la **Ruta de la carpeta** absoluta donde están tus grabaciones (por ejemplo `D:\Rodajes\2026-12-horno` en Windows o `/Users/ana/Rodajes/horno` en macOS) y marca **Incluir subcarpetas** si aplica.
4. Pulsa **Ver vista previa**. El trabajador inspecciona los archivos sin registrar todavía la carpeta.
5. Revisa la tabla **Vista previa · N archivos** (`Archivo`, `Tamaño`, `Duración`). Opcionalmente marca en **Derivados opcionales de vídeo**:
   - **Generar proxies** (copias ligeras para revisar rápido).
   - **Generar hojas de contacto** (mosaico de fotogramas para inspección).
6. Pulsa **Confirmar importación**.

**Qué deberías ver:** el trabajador registra la carpeta como origen autorizado de solo lectura, calcula los hashes y sincroniza el inventario con la API. En **Estudio de contenido → Inventario**, esos recursos muestran la etiqueta **Solo local** (y **HDR** si el vídeo original viene en HLG o PQ).

## Carpetas fuente y seguridad de rutas (`MOS_IMPORT_ROOTS`)

Tanto el trabajador local como el servidor MCP validan cada carpeta antes de leerla:

- **Solo lectura:** Marketing OS nunca renombra, mueve ni sobreescribe archivos dentro de tus carpetas fuente. Todo lo derivado va a `workspaces/<slug>/inventory/`.
- **Raíces permitidas por defecto:** tu carpeta de usuario (excluyendo `AppData`/`Library`) y los volúmenes de datos no de sistema.
- **Restringir o ampliar raíces:** define `MOS_IMPORT_ROOTS` en `.env` del equipo donde corre el worker o MCP (separadas por `;` en Windows y `:` en macOS/Linux). Al definir esta variable, **sustituye** las raíces por defecto.
- **Rutas siempre bloqueadas:** carpetas sensibles (`.ssh`, `.aws`, `.gnupg`, `.git`, `.env*`, credenciales), directorios del sistema operativo, raíces de unidad, enlaces simbólicos y hardlinks (`nlink > 1`).

## Crear una pieza desde el material incorporado

![Diálogo de crear pieza](../../apps/web/.screenshots/intake/pieza-1440.png)

1. Pulsa **Subir contenido → Crear pieza** (o el botón **Crear pieza con este material** al terminar un lote).
2. Rellena **Título**, **Objetivo**, **Red** y elige la **Campaña**.
3. Selecciona entre 1 y 60 archivos de **Material del inventario** (debe haber al menos un vídeo o una foto).
4. Pulsa **Crear pieza**.

**Qué deberías ver:** aparece **Pieza en cola** con el enlace **Ver ficha de la pieza** hacia `/app/studio/<contentId>`, donde podrás seguir el progreso de la primera vista previa.

---

[← 03. Tu primer negocio](03-primer-negocio.md) · [Índice](00-indice.md) · Siguiente: [05. Reels, revisiones y QA →](05-reels.md)
