# 03. Tu primer negocio

Antes de importar vídeos o pedir reels, Marketing OS necesita conocer lo esencial de tu negocio: qué ofreces, en qué idioma hablas en tus vídeos, cómo es tu marca y qué estilo de edición prefieres. Todo lo que aún no tengas decidido puedes dejarlo marcado como pendiente sin inventar datos.

## Opción A: Crear tu negocio desde la Web App (`/onboarding`)

1. Abre `http://localhost:3000`. Si estás en modo real, inicia sesión o crea una cuenta en `/auth/register` (si Supabase requiere confirmación por correo, confirma el enlace antes de continuar).
2. Accede a `/onboarding` (o pulsa **Probar alta** si estás en modo demostración). Verás el asistente **Configura tu negocio** dividido en **5 pasos** (`Paso 1 de 5`).

### Paso 1 de 5 · Tu negocio

Rellena los datos básicos de identidad:

- **Nombre del negocio \*** *(único campo obligatorio, mínimo 2 caracteres)*. Justo debajo verás la ruta prevista del espacio local: `Carpeta del espacio: workspaces/<slug>`.
- **Sector**, **¿Qué vendes y qué te hace especial?**, **¿Quién es tu público?** y **Ubicación** (Ciudad, Región/Provincia, País y Dirección del local).

### Paso 2 de 5 · Idiomas y canales

- **Idioma de la aplicación e informes:** idioma en el que quieres leer la interfaz y los resúmenes (por ejemplo, `Español`).
- **Idioma de tus subtítulos y textos publicados:** idioma real de tus vídeos y copy (admite `Español`, `Italiano`, `Inglés`, `Francés`, `Portugués` y `Catalán`). Puede ser distinto al de la interfaz (como en Fuoco Lento: interfaz en español y cocina/subtítulos en italiano).
- **Objetivos de marketing:** escribe objetivos concretos y pulsa **Añadir**.
- **Canales donde quieres publicar:** marca tus redes principales (`Instagram`, `TikTok`, `Facebook`, `YouTube`, `Web`, `Google Business`, `Otro`). Por defecto vienen seleccionados `Instagram` y `TikTok`.

### Paso 3 de 5 · Identidad y personas

- **Tono de voz:** describe cómo habla tu marca (por ejemplo, cercano, artesano, directo).
- **Colores de marca:** elige colores con el selector o código hexadecimal y pulsa **Añadir color**.
- **Logotipo:** queda marcado inicialmente como **Pendiente para después** (`brand.logoPath` en `pending`) para que puedas subirlo más adelante sin bloquear el alta.
- **Protagonistas en cámara:** añade las personas reales que salen en tus vídeos (**Nombre**, **Rol** y casilla **Debe aparecer siempre en cámara**).

### Paso 4 de 5 · Edición de vídeo

Define las preferencias iniciales que alimentarán todos los planes de edición (`preferences.editing`):

- **Subtítulos en reels:** activa o desactiva, elige estilo (**Karaoke por palabra** o **Estático por frase**), posición (**Abajo (recomendado)**, **Centro** o **Arriba**) y **Color palabra activa** (`#B83823` por defecto).
- **Cierre de marca:** activa o desactiva y define la **Duración (segundos)** (por defecto `3`).
- **Música de fondo:** activa o desactiva, elige fuente (**Pistas locales en tu workspace** o **Epidemic Sound**) y estilo/ambiente.
- **Ritmo, gancho y acabado:** formato predeterminado (`9:16`, `4:5`, `1:1`, `16:9`), perfil de color (**Cálido natural (cocina / oficio)**, **Natural neutro** o **Sin ajuste de color**), duración del gancho inicial (`3 s`), cambio de plano mínimo/máximo (`2–3 s`) y casilla **Priorizar el diálogo hablado al montar**.

*(Los ajustes técnicos base se inicializan en vista previa `720p`, final `1080p`, `30 fps`, atenuación de música bajo voz `-14 dB` y fotografía `4:5` con color natural.)*

### Paso 5 de 5 · Contacto y redes

- Completa **Horarios de apertura**, **Teléfono**, **Correo de contacto**, **Sitio web actual** y tus **Redes sociales del negocio (opcional)** (`Instagram`, `TikTok`, `YouTube`, `Facebook`, `X (Twitter)`, `LinkedIn`, `Perfil de Empresa en Google`).
- En cualquier bloque opcional de los pasos 1 a 5 puedes pulsar **Lo dejo pendiente** para guardarlo en `business.pending`. El paso 5 muestra el resumen de cuántos campos quedan pendientes.
- Pulsa **Crear negocio y entrar**.

**Qué deberías ver:** la Web App guarda el negocio mediante `POST /v1/businesses`, lo fija como negocio activo y te lleva al **Panel** (`/app`). Si dejaste campos pendientes, verás un aviso en **Configuración → Negocio** para completarlos cuando quieras.

*(El onboarding conversacional asistido por IA desde la web está previsto próximamente.)*

## Opción B: Dar de alta el negocio con un agente MCP

Si prefieres hacerlo conversando con tu agente en local (sin necesidad de cuenta web):

1. Conecta el servidor MCP de [`.mcp.json`](../../.mcp.json) (ver [11. Deska, MCP y skills](11-deska.md)).
2. Pide al agente que siga la skill [`business-onboarding`](../../.agents/skills/business-onboarding/SKILL.md): te hará una entrevista estructurada en 6 rondas cortas y guardará todo mediante `create_business` en `workspaces/<slug>/` (`business.json`, `brand.json`, `preferences.json` y `strategy.md`).
3. Comprueba el resultado pidiéndole que ejecute `get_business` con tu `slug`.

> **Consejo para sincronizar un negocio local con la Web App:** si creaste el negocio primero por MCP en tu disco y luego quieres verlo en la Web App conectada, registra ese mismo `business.id` en la API al darlo de alta para que `marketing-os sync` una ambos espacios sin duplicar el negocio.

## Primeras reglas tras crear el negocio

Una vez dentro de `/app`, abre **Reglas del negocio** (`/app/rules`) y añade tus 2 o 3 líneas rojas iniciales (por ejemplo: qué nunca debe salir en cámara, qué logotipo usar o cómo pronunciar el nombre del local). Tienes todos los detalles en [06. Reglas del negocio](06-reglas-de-negocio.md).

---

[← 02. Instalación y puesta en marcha](02-instalacion.md) · [Índice](00-indice.md) · Siguiente: [04. Material y carpetas fuente →](04-material.md)
