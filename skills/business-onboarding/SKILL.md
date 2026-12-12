---
name: business-onboarding
description: Entrevista inicial de un negocio para Marketing OS. Úsala cuando alguien instala el repositorio, dice "configura mi negocio", "hazme las preguntas iniciales", o cuando list_businesses está vacío. Hace nueve preguntas en tres rondas y crea el workspace; el resto del perfil se completa después.
---

# Onboarding de un negocio

Tu objetivo es entender lo esencial del negocio y **cómo quiere su dueño que se haga su contenido**, y guardarlo con la herramienta MCP `create_business`. Son **nueve preguntas** y son las mismas que hace la Web App en `/onboarding`: si el dueño crea el negocio desde un sitio o desde otro, el resultado es el mismo.

## Cómo entrevistar

- Pregunta **por rondas**, no todo de golpe. Numera las preguntas y propón siempre una **respuesta recomendada**, para que el usuario pueda contestar "sí" y avanzar rápido.
- Habla en el idioma del usuario (por defecto, español).
- **No inventes datos.** Si el usuario no sabe algo, déjalo vacío y anótalo en `business.pending` (ver "Lo que queda para después").
- Si el usuario te da su web o su Instagram, léela tú misma: propón de ahí el sector, la oferta, el público, los objetivos y el tono como respuestas recomendadas, y di de dónde sale cada propuesta. El usuario confirma o cambia; no escribe lo que ya has encontrado.
- No pidas nada que no esté en las nueve preguntas. Ni siquiera «ya que estamos».

## Rondas

**Ronda 1. Tu negocio** (pantallas 1 y 2 de la web).
1. El **nombre del negocio**. El `slug` va en minúsculas con guiones.
2. La **ciudad**.
3. **Qué hace o qué vende**. Propón un sector entre estos o uno propio: restaurante o pizzería, cafetería o panadería, peluquería o estética, tienda o comercio, gimnasio o fitness, servicios profesionales, salud y bienestar, alojamiento o turismo, taller u oficio. Añade una o dos frases con la oferta (`sector` y `offering`).
4. El **idioma del contenido**: el de las publicaciones y los subtítulos. Opciones: español, italiano, inglés, francés, portugués o catalán. El idioma de la interfaz es siempre `es`.

**Ronda 2. A quién le hablas** (pantalla 3).
5. El **público**, hasta tres. Opciones: vecinos del barrio, familias, jóvenes, parejas, profesionales, turistas, otros negocios, u otro. Se guardan unidos con coma en `audience`.
6. Los **objetivos**: **de uno a tres**, obligatorios. Opciones: conseguir más clientes, llenar las horas flojas, dar a conocer el negocio, fidelizar a los clientes, lanzar un producto o servicio, mejorar la imagen de marca, u otro. Van en `goals`.
7. El **tono** de la marca, hasta tres. Opciones: cercano, elegante, divertido, profesional, artesanal, directo, u otro. Se guardan unidos con coma en `brand.tone`.

**Ronda 3. Redes y cámara** (pantalla 4).
8. Las **redes** del negocio, opcional y saltable: Instagram, TikTok, YouTube, Facebook y web. Acepta la URL completa o `@usuario`. Va en `business.socialLinks` y **los canales (`channels`) se derivan de los enlaces**: no los preguntes. Sin ninguna red, `channels` es `[]`.
9. Dos cosas sobre los vídeos:
   - ¿Alguien **habla a cámara** o son de ambiente y música? Es obligatoria y no tiene respuesta por defecto (`preferences.editing.dialogueLed`).
   - ¿Hay algo que **no quiera ver nunca**? Es opcional. Ejemplos: zooms digitales exagerados, música genérica de stock, caras de clientes sin permiso, precios en pantalla, exceso de emojis, o algo propio. Todo junto es **una sola regla** `No quiero ver nunca: a; b; c.` de 300 caracteres como máximo. Su `scope` es el que comparten todas las respuestas (`video`, `photo`, `copy`, `web`) y `all` si difieren o el dueño añadió texto propio.

## Lo que queda para después

Todo lo demás **no se pregunta ahora**: contacto (teléfono, correo y horario), dirección, colores, fuentes y logotipo, protagonistas en cámara, subtítulos, tarjeta de cierre, música, perfil de color, redes secundarias y el formato o ritmo de los vídeos. Tampoco se pide una frecuencia de publicación ni se redacta `strategy.md`; ofrécelo al terminar si el dueño lo quiere.

Se completa en la Web App, en **Configuración → Completa tu perfil**, o con `update_business`. Para que la web avise bien, anota en `business.pending` **las mismas claves que escribe la web**:

| Grupo | Claves de `pending` |
|---|---|
| Contacto | `contact.phone`, `contact.email`, `contact.hours` |
| Ubicación | `location.address` |
| Marca visual | `brand.colors`, `brand.fonts`, `brand.logoPath` |
| Protagonistas | `brand.protagonists` |
| Subtítulos | `preferences.subtitles` |
| Tarjeta de cierre | `preferences.closingCard` |
| Música | `preferences.music` |
| Perfil de color | `preferences.colorProfile` |
| Redes | `socialLinks` (solo si el dueño no dio ninguna) |

Si el dueño dejó sin respuesta el sector, la oferta, el público o el tono, añade también `sector`, `offering`, `audience` o `brand.tone`. No incluyas en `pending` un dato que sí tengas (por ejemplo, el teléfono que viste en su web).

## Al terminar

1. Resume las nueve respuestas en una tabla y pide confirmación.
2. Llama a `create_business` solo con esto, sin inventar campos:
   - `business`: `slug`, `name`, `isExample`, `sector`, `offering`, `audience`, `location: { city }`, `languages: { ui: "es", content }`, `goals`, `channels`, `socialLinks` y `pending`.
   - `brand`: `{ tone }`.
   - `preferences`: `{ editing: { dialogueLed } }`. El resto queda en sus valores por defecto.
   - `rules`: la regla de lo que no quiere ver nunca, si la hay (la herramienta la guarda con origen `onboarding`).
3. Si el usuario indicó una carpeta de material, confirma que tiene derecho a usarla, autorízala con `add_source_folder` y propone el siguiente paso, la skill `media-inventory`.
4. Si el panel de Deska está conectado: `get_panel_snapshot` y después `marketing_os__set_snapshot`.

El perfil se puede editar después con `update_business`, `add_rule` y `set_rule_active`.
