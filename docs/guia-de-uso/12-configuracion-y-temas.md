# 12. Configuración y temas

La barra superior de **Configuración** (`/app/settings`) reúne **9 secciones** para gestionar el perfil del negocio, la apariencia de la aplicación, tus equipos vinculados, la extensión del navegador y tu cuenta.

## Las 9 secciones de Configuración

| Sección | Ruta directa | Qué puedes hacer |
| --- | --- | --- |
| **Negocio** | `/app/settings?tab=profile` | Editar nombre, sector, oferta, público, idiomas de interfaz/contenido, ubicación, horarios, teléfono, correo, web y **Enlaces de redes sociales**. Si hay campos dejados como pendientes en el alta, verás un aviso arriba. Incluye protección frente a conflictos de versión (**Cargar versión actual**). |
| **Marca** | `/app/settings?tab=brand` | Editar el **Tono de voz** (**Guardar tono de marca**) y consultar los **Colores** y **Protagonistas** registrados. |
| **Preferencias** | `/app/settings?tab=preferences` | Resumen de idiomas y acceso rápido a **Reglas del negocio** (`/app/rules`). |
| **Apariencia** | `/app/settings?tab=appearance` | Configurar modo claro, oscuro, sistema y **Tema personalizado** (detallado abajo). |
| **Dispositivos** | `/app/settings?tab=devices` | Ver cada equipo vinculado, su estado (**Worker conectado**, **Sin conexión** o **Revocado**), su última conexión, sus **capacidades de hardware** y revocar el acceso. |
| **Extensión** | `/app/settings?tab=extension` | Comprobar si la extensión Chrome/Edge está detectada, generar códigos de emparejamiento, lanzar **Sincronizar ahora** y revocar navegadores emparejados. |
| **Integraciones** | `/app/settings?tab=repo` | Generar códigos de 8 caracteres para vincular un equipo local (`marketing-os link --code`) con comando copiable. |
| **Cómputo** | `/app/settings?tab=compute` | Consultar el estado de **Equipo local · Predeterminado** y los destinos remotos opcionales (**Modal** y **Colab**, este último sin ejecutor como destino de cómputo). El [cuaderno de Colab](../../deploy/colab/marketing-os-worker.ipynb) es aparte: ejecuta el worker de la CLI como respaldo. |
| **Cuenta** | `/app/settings?tab=account` | Ver tu correo de sesión y **Cerrar sesión** (en modo demo muestra el botón **Iniciar sesión**). |

## Personalizar el tema y la apariencia

1. Abre **Configuración → Apariencia** (`/app/settings?tab=appearance`).
2. En **Modo de color**, elige entre:
   - **Claro** (`light`)
   - **Oscuro** (`dark`)
   - **Sistema** (`system`, predeterminado — sigue la preferencia de tu sistema operativo)
3. Si quieres adaptar los colores y la densidad a tu gusto, activa el interruptor **Tema personalizado**:
   - **Preajustes rápidos:** **Fuoco** (`#B83823` / `#AD6B3D`), **Oliva** (`#506736` / `#A38D4F`), **Océano** (`#17657A` / `#48A0B2`), **Grafito** (`#515762` / `#697F98`) y **Lavanda** (`#724897` / `#A589C3`).
   - **Color primario** y **Color de acento:** selector visual y código hexadecimal libre.
   - **Radio de bordes:** deslizador de **`4 px` a `20 px`** (predeterminado: `10 px`).
   - **Densidad:** **Cómoda** o **Compacta**.
4. Revisa el resultado en tiempo real en la tarjeta **Vista previa**. Para volver al estilo original, pulsa **Restablecer personalización**.

**Dónde se guarda:** la preferencia de tema se almacena localmente en tu navegador (`localStorage` bajo `mos.workspace-theme.v1`) y se aplica también a las gráficas de Analíticas.

## Revisar hardware de tus dispositivos vinculados

En **Configuración → Dispositivos** (`/app/settings?tab=devices`), cada equipo reporta automáticamente sus capacidades reales (detectadas mediante `@mos/media-engine` al enlazar y actualizadas cada 15 minutos mientras corre `marketing-os worker`):

- **GPU / Encoder:** por ejemplo `GPU / h264_nvenc · <modelo GPU>` o `GPU / NVENC · Solo CPU (libx264)`.
- **FFmpeg:** versión detectada (`FFmpeg · <versión>`).
- **Whisper:** `Whisper · CUDA`, `Whisper · CPU` o `Whisper · No instalado`.

Si necesitas retirar un equipo antiguo o perdido, pulsa **Revocar acceso → Confirmar revocación**. La API invalida su token de inmediato y libera cualquier trabajo que tuviera reservado para que otro equipo pueda reclamarlo.

## Acceso y proveedores de inicio de sesión (OAuth)

En modo real (`NEXT_PUBLIC_API_MOCK=0`), las páginas `/auth/login` y `/auth/register` admiten:

- **Correo y contraseña** (con recuperación mediante `/auth/login?recovery=request` y `/auth/login?recovery=update`).
- **Enlace mágico** (botón **Usar un enlace mágico**).
- **Proveedores OAuth de Supabase:** se activan definiendo `NEXT_PUBLIC_AUTH_PROVIDERS` en `.env` (por ejemplo `google,discord`) antes de compilar/arrancar Next.js. Los 4 destacados (`google`, `discord`, `github`, `apple`) aparecen en primer plano y otros 20 (`azure`, `facebook`, `linkedin_oidc`, `slack_oidc`, `x`, `workos`, etc.) bajo **Más opciones**, además de proveedores personalizados `custom:<slug>`.

Consulta la configuración exacta de callbacks PKCE y credenciales por proveedor en [Proveedores de acceso y OAuth](../auth-providers.md).

---

[← 11. Deska, MCP y skills](11-deska.md) · [Índice](00-indice.md) · Siguiente: [13. Solución de problemas →](13-solucion-de-problemas.md)
