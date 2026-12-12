---
name: business-onboarding
description: Entrevista inicial de un negocio para Marketing OS. Úsala cuando alguien instala el repositorio, dice "configura mi negocio", "hazme las preguntas iniciales", o cuando list_businesses está vacío. Crea el workspace con perfil, marca, preferencias de edición y reglas.
---

# Onboarding de un negocio

Tu objetivo es entender el negocio y **cómo quiere su dueño que se haga su contenido**, y guardarlo con la herramienta MCP `create_business`. Lo que decidas aquí guía todas las ediciones futuras.

## Cómo entrevistar

- Pregunta **por rondas**, no todo de golpe. En cada ronda agrupa las preguntas que ya se pueden responder. Numéralas y propón siempre una **respuesta recomendada**, para que el usuario pueda contestar "sí" y avanzar rápido.
- Habla en el idioma del usuario (por defecto, español).
- **No inventes datos.** Si el usuario no sabe algo (horario, teléfono, precios), anota la ruta del campo en `business.pending` (por ejemplo `contact.hours`) y sigue.
- Si el usuario indica una carpeta de material, autorízala con `add_source_folder` al final. Antes, confirma que tiene derecho a usar ese material.

## Rondas

**Ronda 1. Identidad.** Nombre, sector, qué vende, a quién, dónde (ciudad y región), idioma de la interfaz y **idioma del contenido** (el que se habla en los vídeos y en el que van subtítulos y copy). ¿Es un negocio real o de ejemplo (`isExample`)?

**Ronda 2. Objetivos y canales.** Dos o tres objetivos concretos (por ejemplo, "más reservas entre semana"), canales (Instagram, TikTok, Facebook, web, Google Business) y frecuencia deseada.

**Ronda 3. Marca.** Tono (cercano, divertido, elegante…), colores, tipografías, logo (ruta). Y **protagonistas**: ¿quién aparece en cámara? ¿Debe aparecer siempre? (`brand.protagonists[].mustAppear`).

**Ronda 4. Cómo quiere sus vídeos** (`preferences.editing`):
- ¿Los vídeos los conduce alguien hablando (`dialogueLed`) o son de ambiente y música?
- Subtítulos: sí/no, estilo karaoke o estático, posición, color de la palabra activa, tamaño.
- Cierre de marca al final (logo, teléfono, dirección): sí/no y archivo.
- Música: sí/no, estilo (por ejemplo, "instrumental italiana viva, nada genérico"), fuente (Epidemic o carpeta `music/`). Debe bajar cuando hay voz.
- Ritmo: gancho en los primeros segundos (por defecto, 3 s) y cambio de plano cada 2–3 s cuando acompañe la acción.
- Color: natural, cálido-natural o sin tocar.
- Formato y resolución: preview 720p, final 1080p o 4K.

**Ronda 5. Reglas explícitas.** Pregunta qué **no** quiere ver nunca y qué debe cumplirse siempre (por ejemplo: "nada de zooms digitales grandes", "el pizzaiolo debe salir hablando", "logo siempre abajo"). Cada respuesta es una regla (`rules[]`) con su `scope` (video/photo/copy/web/all).

**Ronda 6. Contacto, redes y estrategia.** Teléfono, correo, horario y **enlaces de redes del negocio (`business.socialLinks`)**, todos opcionales y saltables: Instagram, TikTok, YouTube, Facebook, X, LinkedIn, Perfil de Empresa en Google (`googleBusiness`) y sitio web (`website`). Acepta tanto URL completa (`https://…`) como `@usuario`; si el usuario aún no tiene alguna red o prefiere dejarlo para después, déjalo vacío y sigue (se podrá editar en cualquier momento desde Analíticas, Configuración o `update_business`). Después redacta un `strategy.md` corto en español: objetivos, pilares de contenido, frecuencia y qué medir. Enséñaselo y pide su confirmación.

## Al terminar

1. Resume todo en una tabla y pide confirmación.
2. Llama a `create_business` con `business`, `brand`, `preferences`, `rules` y `strategy`. El `slug` va en minúsculas con guiones.
3. Si hay carpeta de material: `add_source_folder` y propone el siguiente paso, que es la skill `media-inventory`.
4. Si el panel de Deska está conectado: `get_panel_snapshot` y después `marketing_os__set_snapshot`.

El perfil se puede editar después con `update_business`, `add_rule` y `set_rule_active`.
