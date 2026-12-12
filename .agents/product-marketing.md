# Product Marketing Context — Marketing OS

**Document version:** v1  
**Last updated:** 2026-12-11  
**Alcance:** Marketing OS (repositorio `marketing-os`, monorepo pnpm). Todos los hechos y citas técnicas salen del código y la documentación de este repositorio; los datos de clientes o negocio aún no medidos se marcan explícitamente con `[NEED: ...]`.

---

## Product Overview

**One-liner:** Estudio de marketing guiado por agentes que convierte las grabaciones reales de un negocio con oficio en reels revisados, fotos, calendario editorial, sitio web Astro e informes trazables, sin tocar los originales.

**What it does:** Marketing OS conecta el material grabado con el teléfono en el día a día del local (vídeos 4K HDR del iPhone, fotos HEIC, audio real en el idioma del negocio) con un núcleo compartido de contratos tipados (`@mos/schemas`) y un motor de medios local basado en FFmpeg y transcripción. Un agente editorial inventaría los clips, propone planes de edición que respetan reglas persistentes del negocio, genera previews ligeras en 720p con control de calidad automatizado, aprende nuevas reglas a partir de cada corrección del dueño y renderiza el máster en alta calidad desde los archivos originales solo cuando el dueño elige la versión que quiere usar.

**Product category:** Sistema operativo de marketing guiado por agentes (agent-first marketing OS) para negocios locales y de oficio; vive entre editores de vídeo cortos asistidos por IA y agencias de contenido mensual.

**Product type:** Núcleo local-first de código propietario (monorepo TypeScript + adaptador Python) accesible desde tres superficies que comparten los mismos IDs, estados y versiones:
1. Repositorio local con tu propio agente por servidor MCP (`@mos/mcp`, 33 herramientas sobre stdio) y CLI (`marketing-os`).
2. Web App en navegador (`apps/web`, Next.js) respaldada por API Hono (`apps/api`, puerto 8787) y Supabase Auth/Storage/Realtime.
3. Community Panel de Deska (`apps/deska-panel`), con revisión sin red y cola local de decisiones.

**Business model:** `[NEED: definir modelo de precios y licenciamiento post-Deskathon; hoy el repositorio es proyecto de competición en construcción con ejecución local gratuita y capa cloud opcional sobre Supabase]`.

---

## Target Audience

**Target companies:** Pequeños negocios con oficio visible que ya graban material real en su jornada: hostelería artesanal (pizzerías, panaderías, obradores, cafeterías de especialidad, trattorias), talleres (cerámica, carpintería, sastrería, floristería), comercio local de producto propio y estudios de servicios presenciales. Equipos de 1 a 15 personas sin departamento de marketing interno.

**Decision-makers:**
- **Dueño/a u operador principal** (por ejemplo, el pizzaiolo o la fundadora del taller): graba el material, revisa las versiones, elige cuál está en uso y paga la solución.
- **Socio técnico, familiar o consultor/agencia pequeña**: instala el repositorio, vincula el equipo local con el worker o configura el agente en Deska/MCP para el negocio.

**Primary use case:** Convertir una carpeta semanal de tomas grabadas con el móvil durante el servicio en reels verticales listos para publicar, fotos editadas, calendario por canal y una web estática actualizada, sin repetir cada semana las mismas correcciones de estilo ni perder horas montando vídeo a mano.

**Jobs to be done:**
- Transformar grabaciones crudas de cocina o taller (HEVC 4K HLG, 60 fps, tomas largas con fallos y dedos en el objetivo) en piezas listas para publicar sin aprender edición de vídeo.
- Corregir una preview en lenguaje natural («empieza con la pizza entrando al horno», «subtítulos abajo») y que el sistema recuerde ese criterio en todos los vídeos siguientes.
- Mantener redes sociales, calendario y sitio web alimentados únicamente con material real que el dueño eligió, sin inventar precios, horarios ni promesas falsas.

**Use cases:**
- Inventario automático de un lote semanal de clips (proxy, hoja de contacto con marcas de tiempo, transcripción con marcas por palabra y detección de tomas descartables).
- Ciclo de versiones v1 → corrección con aprendizaje de regla → v2 → «Usar esta versión» → máster 1080p/4K desde los originales en solo lectura.
- Generación de un sitio web estático Astro (`@mos/website`) a partir del perfil del negocio y de las versiones en uso, descargable como proyecto ZIP editable.
- Propuesta de calendario editorial respetando idiomas de producto (`business.languages.ui` para el dueño, `business.languages.content` para subtítulos y copys) y confirmación explícita antes de publicar.

---

## Personas

| Persona | Cares about | Challenge | Value we promise |
|---|---|---|---|
| **Dueño de negocio con oficio** (Decision Maker / Reviewer) | Llenar mesas entre semana, recibir encargos, sonar auténtico y no dedicar la noche a editar vídeo | Graba en el móvil durante el servicio, pero los clips mueren en la galería; las agencias son caras y genéricas, y editar a mano le quita horas de oficio | Revisa previews de 720p en minutos desde la Web App o el panel de Deska, corrige en su idioma y solo pone en uso la versión que representa su casa |
| **Operador técnico / Creador con agente** (Technical Influencer / Implementer) | Control local de archivos, reproducibilidad, contratos estrictos y cero caja negra | Conectar FFmpeg, transcripciones, versiones y webs a mano para un cliente o negocio familiar es frágil y se rompe entre herramientas | Un núcleo con esquemas Zod, 33 herramientas MCP, worker local con leases e idempotencia y proyecto Astro reproducible en ZIP |
| **Micro-agencia / Freelance de redes** (Champion) | Escalar cuentas locales sin rehacer el briefing cada lunes | Cada cliente repite las mismas correcciones de tono, encuadre y subtítulos por WhatsApp | Memoria editorial por negocio (`preferences.json` con `StyleRule` versionadas) y trazabilidad por ID desde la toma original hasta el informe |

---

## Problems & Pain Points

**Core problem:** Los negocios con oficio graban el mejor contenido posible (trabajo real en vivo), pero el flujo para convertir esos clips en campañas publicadas se rompe entre cinco herramientas desconectadas: móvil, nube, editor de vídeo, chat de correcciones y hoja de calendario.

**Why alternatives fall short:**
- Los editores manuales exigen tiempo de montaje cada semana y no recuerdan las reglas editoriales del negocio.
- Los recortadores automáticos de IA están pensados para podcasts o talking heads en estudio, no para cocina/taller con cortes guiados por acción física, audio ambiente real y reglas aprendidas por corrección.
- Las agencias tradicionales cobran cuotas mensuales altas, pierden la voz del oficio tras plantillas genéricas y mezclan correcciones en hilos de WhatsApp sin historial de revisiones.
- La mayoría de herramientas destruyen metadatos, sobrescriben versiones (`reel_final_v3_bueno.mp4`) o generan contenido sintético con datos inventados.

**What it costs them:** `[NEED: entrevistas con negocios reales para cuantificar horas semanales perdidas y coste de agencia en euros]`. En el flujo observable del repositorio, cada lote de grabación (como el caso de ejemplo de 12 tomas y 4,6 GB en HLG 4K) requiere clasificación, transcripción, tone-mapping HDR→SDR BT.709, corte sin partir palabras, subtítulos karaoke sincronizados, control de calidad, calendario y actualización web.

**Emotional tension:** Frustración de saber que el trabajo diario merece verse, cansancio de repetir siempre los mismos ajustes («no cortes mis frases», «pon los subtítulos abajo») y desconfianza hacia herramientas de IA que inventan ofertas, deforman el color natural de la comida o publican sin permiso.

---

## Competitive Landscape

| Tipo | Competidor | Qué hace bien | Dónde falla para nuestro ICP |
|---|---|---|---|
| **Directo** | **CapCut** | Edición móvil/desktop rápida, plantillas y subtítulos automáticos con baja fricción inicial | Sigue siendo edición manual clip a clip; no inventaría lotes desde una carpeta de solo lectura, no aprende reglas editoriales persistentes entre sesiones, ni conecta la versión elegida con calendario y sitio web |
| **Directo** | **Opus Clip** | Recorte automático rápido de vídeos largos (podcasts, entrevistas) a clips verticales con subtítulos | Optimizado para monólogos frontales en vídeo largo; no gestiona múltiples tomas de cocina/taller con selección visual por hoja de contacto, no ofrece ciclo de revisión con reglas aprendidas ni render máster local desde originales 4K HLG |
| **Directo** | **Descript** | Edición basada en transcripción de texto y flujo sólido para audio/vídeo hablado | Pensado para creadores y equipos de podcast/marketing que operan una línea de tiempo; no actúa como agente autónomo que propone campañas, aplica QA técnico automatizado, construye la web Astro del negocio ni trabaja vía MCP/Deska |
| **Secundario** | **Agencias de marketing local / community managers** | Trato humano, estrategia y ejecución llave en mano | Coste recurrente alto para un negocio pequeño, dependencia de terceros para cada cambio, pérdida de autenticidad del oficio y correcciones dispersas sin versión ni trazabilidad |
| **Indirecto** | **Hacerlo a mano (móvil + Canva + WhatsApp + Google Sheets)** | Coste de software casi cero y control total | Consume horas fuera del horario del local, se abandona en semanas pico y deja el material bueno atrapado en el teléfono sin publicar |

---

## Differentiation

**Key differentiators (verificados en el repositorio):**
1. **Memoria editorial que aprende de cada corrección (`StyleRule`):** Al pedir cambios con `request_changes` (`learnRule: true`), el feedback queda vinculado a la revisión y pasa a `preferences.json` como regla activa (`source.kind = "correction"`). El agente consulta esas reglas y declara `rulesApplied` en cada `EditPlan` posterior (`packages/schemas/src/business.ts`, `packages/mcp/src/server.ts`).
2. **Originales en solo lectura y máster real desde fuente:** Las carpetas autorizadas nunca se modifican ni se copian al repositorio (`workspaces/<slug>/inventory/assets.json` guarda ruta absoluta y SHA-256). Las previews se renderizan en 720p y el máster final (1080p/4K) se renderiza desde los originales cuando el dueño elige esa versión, con tone-mapping HDR HLG a SDR BT.709 (`docs/integration.md`, `packages/media-engine`).
3. **Motor controlado con QA verificable, no prompts sueltos:** Los agentes solo emiten un `EditPlan` tipado en JSON; `MediaEngine` construye argumentos FFmpeg controlados y ejecuta hasta 21 comprobaciones de QA (duración, resolución, SDR BT.709, continuidad de palabras habladas, sonoridad −14 LUFS, pico real, sincronía de subtítulos) antes de dar por válida una revisión (`packages/media-engine`, `workspaces/fuoco-lento`).
4. **Mismo núcleo, tres formas de entrar:** Un único workspace y contratos Zod (`@mos/schemas`) compartidos entre agente local MCP/CLI, Web App y Community Panel de Deska, con los mismos IDs (`biz_`, `ast_`, `cnt_`, `rev_`, `rul_`, `job_`) y control optimista de versiones (`expectedVersion`, HTTP 409).
5. **Del reel en uso a la web estática sin inventar datos:** Website Studio (`@mos/website`) genera un proyecto Astro completo y un ZIP editable tomando únicamente la versión en uso de cada pieza (`inUseRevisionId`) con QA superada; lo desconocido queda marcado como pendiente (`pending`), nunca inventado (`docs/website-studio.md`, `packages/website`).

**How we do it differently:** En vez de darte otra línea de tiempo donde editas tú cada semana, o una IA que genera contenido inventado de la nada, Marketing OS parte siempre de tu material real grabado, separa la decisión creativa del agente de la ejecución determinista del motor de medios y espera a que elijas la versión que quieres usar antes de renderizarla en alta calidad o publicarla.

**Why that's better:** Menos tiempo editando, cero riesgo de perder originales o publicar datos inventados, y una calidad que mejora de una semana a la siguiente en lugar de empezar de cero con cada vídeo.

**Why customers choose us:** `[NEED: validar con primeros usuarios piloto; hipótesis actual basada en el diseño del producto: autenticidad sin esfuerzo manual + reglas que persisten + control total antes de publicar]`.

---

## Objections

| Objection | Response (basada en el repo) |
|---|---|
| «La IA hace vídeos falsos o genéricos que no parecen de mi negocio» | Marketing OS no genera vídeos sintéticos: edita exclusivamente las tomas reales que tú grabas en tu local, conserva tu voz y tu color natural (`colorProfile: "natural"` con conversión HLG→SDR BT.709) y obliga a mantener al protagonista real cuando así lo define tu marca (`mustAppear: true`). |
| «No quiero que una herramienta publique cosas sin mi permiso ni que invente precios u horarios» | Ninguna versión pasa a alta calidad ni se confirma en el calendario sin que la elijas tú (`use_revision`). Una versión nueva no sustituye a la que está en uso hasta que la eliges. Los campos que no rellenas van a `pending` y la web los muestra como «pendiente de confirmar», nunca inventados. |
| «No tengo tiempo ni perfil técnico para aprender otro editor ni usar la terminal» | Si llevas el local, revisas cada versión, pides otra en español natural y eliges «Usar esta versión» desde la Web App (móvil o escritorio) o desde el panel de Deska. La CLI y el servidor MCP quedan para quien prefiera trabajar con su propio agente en local. |
| «Me da miedo que borre o estropee mis vídeos originales de 4K» | Las carpetas de origen autorizadas son estrictamente de solo lectura (`add_source_folder`). Todo lo derivado (proxies, previews, storyboards, exportaciones y web) se escribe en `workspaces/<slug>/` sin tocar los originales. |

**Anti-persona (quién NO encaja):**
- Equipos de postproducción audiovisual o cineastas que necesitan gradación avanzada en DaVinci Resolve, VFX o control manual cuadro a cuadro en timeline.
- Negocios sin material real dispuesto a grabarse que buscan avatares sintéticos o vídeos 100 % generados por IA sin rostro ni oficio real.
- Grandes corporaciones con flujos de aprobación legal multinivel y DAM empresarial (hoy el sistema está diseñado para organizaciones pequeñas con workspace local y sincronización ligera).

---

## Switching Dynamics (JTBD Four Forces)

- **Push (qué les empuja a salir de lo actual):** Decenas de vídeos útiles acumulados en el carrete del móvil que nunca se publican; repetir cada semana las mismas indicaciones al editor o a la agencia; pagar cuotas mensuales sin notar coherencia entre redes y web.
- **Pull (qué les atrae de Marketing OS):** Ver una preview real de su propio material con subtítulos en el idioma del vídeo, pedir un cambio en una frase y comprobar que el siguiente reel ya nace con esa regla aplicada y la web se actualiza con la versión que eligió.
- **Habit (qué les frena por inercia):** Subir una historia rápida desde Instagram sin editar, o seguir enviando clips sueltos por WhatsApp al familiar/freelance de siempre.
- **Anxiety (qué les preocupa al cambiar):** Miedo a que el setup local (FFmpeg, worker) sea complicado, miedo a perder calidad de imagen 4K HDR o miedo a que un agente publique algo fuera de tono sin revisión.

---

## Customer Language

*Nota de rigor: todavía no hay entrevistas grabadas con clientes reales de pago. Las frases literales de clientes se marcan como pendientes (`[NEED]`) y se separan del vocabulario operativo presente en el repositorio y en el caso de ejemplo Fuoco Lento.*

**How they describe the problem:**
- `[NEED: 5-10 citas textuales de dueños de negocios locales entrevistados sobre cómo graban y publican hoy]`
- Ejemplos de lenguaje operativo ya reflejado en el producto (`apps/web/app/page.tsx`, `workspaces/fuoco-lento/preferences.json`):
  - «El gancho es lento, empieza con la pizza entrando al horno.» (feedback real de prueba en `preferences.json`)
  - «Nunca cortar una frase del pizzaiolo a medias.»
  - «Archivos llamados `reel_final_v3_bueno.mp4` sin rastro de qué cambió.»

**How they describe us:**
- `[NEED: recoger descripciones literales tras demos con usuarios reales y feedback del jurado de la Deskathon]`

**Words to use:** material real, oficio, tomas, lote, preview 720p, máster final, versión, versión en uso, regla aprendida, elección explícita, originales en solo lectura, sin inventar datos, pendientes de confirmar.

**Words to avoid:** plataforma revolucionaria, magia de IA, piloto automático total, contenido viral garantizado, solución integral 360°, ecosistema omnicanal, optimizar/potenciar/transformar sin cifra ni mecanismo.

**Glossary:**

| Term | Meaning in Marketing OS |
|---|---|
| **Workspace** | Carpeta local de un negocio (`workspaces/<slug>/`) con perfil, marca, preferencias, inventario, campañas, calendario, web e informes. |
| **Lote** | Conjunto de vídeos y fotos reales importados desde una carpeta autorizada de solo lectura. |
| **EditPlan** | Plan de edición estructurado en JSON (clips, tiempos, subtítulos, cierre, música, `rulesApplied`) que el agente envía al motor de medios. |
| **Revisión (`rev_`)** | Versión inmutable de una pieza (`plan.json`, `preview.mp4`, `storyboard/`, `qa.json`, `final.mp4`). Nunca se sobrescribe una revisión anterior. |
| **Regla aprendida (`rul_`)** | Criterio editorial persistente guardado en `preferences.json` a partir de una corrección del dueño (`source.kind = "correction"`). |
| **Website Studio** | Generador de sitios estáticos Astro (`@mos/website`) que publica solo las versiones en uso y exporta el proyecto editable en ZIP. |

---

## Brand Values

Cada valor es una frase pronunciable, una promesa concreta y el coste real que asumimos para sostenerla.

**1. Tu material real primero; nunca inventamos datos.**  
Si falta un horario, un precio o una métrica, el sistema lo marca como pendiente en vez de rellenarlo con texto plausible.  
*Costs us:* Demos menos «perfectas» cuando faltan datos del cliente y más fricción inicial porque el dueño tiene que confirmar horarios, precios y métricas reales en lugar de dejar que la IA rellene huecos.

**2. Nada sale ni se renderiza en alta calidad sin que elijas la versión.**

Una preview nunca se convierte en máster ni en publicación confirmada por omisión; tú revisas la versión exacta y pulsas «Usar esta versión».

*Costs us:* No podemos vender la promesa de «marketing 100 % en piloto automático sin intervención», aunque sea un reclamo popular en competidores.

**3. Los originales no se tocan.**  
Las carpetas de tu negocio se leen siempre en modo solo lectura; proxies, previews, renders y webs viven aparte con trazabilidad por hash.  
*Costs us:* Más complejidad técnica en el worker local, validación de rutas/symlinks y gestión de espacio en `workspaces/<slug>/` en lugar de editar o subir todo directo a una nube centralizada.

**4. Cada corrección enseña al sistema.**  
Cuando corriges un detalle en una revisión, ese criterio se guarda como regla activa y auditable para no repetir la misma conversación la semana siguiente.  
*Costs us:* Esquemas más estrictos (`StyleRule`, `rulesApplied`, versiones con conflicto HTTP 409) y rechazar atajos de «prompt libre» donde el agente improvisa cada vez.

**5. Ninguna simulación disfrazada de acción real.**  
Cuando un ejecutor remoto o una integración no está conectada, la interfaz lo dice con claridad y muestra el motivo; los controles de calidad verifican bytes reales.  
*Costs us:* Más tiempo de ingeniería en pruebas reales con FFmpeg/FFprobe, Astro y validadores de contrato, y renunciar a trucos visuales de demo que parecen funcionar pero no ejecutan nada.

**Where each one is enforced:**
1. *No inventar datos:* `Business.pending` en `packages/schemas/src/business.ts`, `Report.metrics` con fuente y fecha obligatorias en `packages/schemas/src/content.ts`, etiquetas «Precio pendiente» / «Horario pendiente» en `packages/website/src/mapper.ts` y `AGENTS.md` regla 10.
2. *Elección explícita:* `useRevision` exige una `preview` con QA superada (`versionUseBlocker` en `packages/schemas/src/versions.ts`), una entrada `confirmed` del calendario exige una versión en uso, `Publication.externalConfirmation` en `packages/schemas/src/content.ts`, `skills/content-calendar/SKILL.md` paso 5.
3. *Originales en solo lectura:* `AGENTS.md` regla 4, `add_source_folder` en `packages/mcp/src/server.ts`, aislamiento de medios en `packages/website/src/media.ts` (`scopedFile`, bloqueo de symlinks).
4. *Reglas aprendidas:* `StyleRule` en `packages/schemas/src/business.ts`, `request_changes` con `learnRule` en `packages/mcp/src/server.ts`, caso verificado en `workspaces/fuoco-lento/preferences.json` (`rul_01M9HVV1WWDJ16CQW2SEX4CN5S`).
5. *Sin simulaciones falsas:* `AGENTS.md` regla 6, `docs/audit-hardening.md` AUD-08 (Modal/Colab desactivados con motivo cuando no están disponibles), verificación FFprobe + QA de 21 comprobaciones en `packages/media-engine`.

---

## Brand Voice

Perfil construido a partir del tono ya presente en `AGENTS.md`, `README.md`, `docs/website-studio.md` y `apps/web/app/page.tsx`.

| Attribute | Means | Doesn't mean | Example line (del repo) |
|---|---|---|---|
| **De taller, sin humo** | Frases directas con objetos reales (carpeta, pala del horno, preview 720p, ZIP editable) y verbos de acción | Coloquialismo forzado, bromas sobre el cliente o simplificación infantil | «Grabas en el teléfono durante el servicio, subes clips sin nombre a una nube...» (`apps/web/app/page.tsx`) |
| **Riguroso con los límites** | Dice exactamente qué está verificado, qué queda en local y qué sigue pendiente | Lenguaje legalista frío o exceso de jerga técnica hacia el dueño del negocio | «Los resultados sin copia remota muestran "solo local".» (`apps/api/README.md`) |
| **A favor del dueño del oficio** | Habla desde la realidad de quien lleva el negocio y defiende su autenticidad frente a plantillas genéricas | Atacar a agencias o competidores con arrogancia | «El pizzaiolo habla como en su cocina.» (`workspaces/fuoco-lento/brand.json`) |
| **Preciso en la arquitectura** | Cuando habla a perfiles técnicos o al jurado, nombra el mecanismo real (Zod, MCP, FFprobe, BT.709, Astro) | Llenar la landing para dueños de acrónimos innecesarios | «Los agentes solo envían EditPlan JSON; el motor construye argv controlados de FFmpeg.» (`docs/integration.md`) |

**Tone by context:**
- **Landing / producto (dueños):** Claro, concreto y cercano; nombra escenas del oficio y el resultado visible, sin siglas técnicas arriba del pliegue.
- **Pitch / jurado técnico (Deskathon):** Demostrativo y verificable; enlaza el problema real del negocio con decisiones técnicas concretas y evidencia ejecutada.
- **Errores y avisos en producto:** Una frase con qué ocurrió y una frase con qué hacer ahora; sin excusas largas ni bromas.
- **Documentación y CLI/MCP:** Conciso, imperativo, con contratos, rutas y códigos de estado explícitos.
- **Redes sociales (Marketing OS):** Enseñar piezas reales antes/después, reglas aprendidas y decisiones de producto; nunca broetry ni listas de emojis.

**Terms we own:** núcleo compartido, originales en solo lectura, preview 720p, revisión inmutable, regla aprendida, máster verificado, Website Studio.

**Never use (and why):**
- **«Piloto automático» / «sin esfuerzo»:** Contradice nuestra promesa de elección explícita y revisión humana.
- **«Magia de IA» / «revolucionario» / «game-changer»:** Suena a humo de pitch genérico y erosiona la confianza de negocios prácticos.
- **«Plataforma all-in-one»:** Frase de plantilla que podría firmar cualquier competidor (falla el swap test).
- **«Viralidad garantizada»:** Promesa infalsificable; Marketing OS trabaja con métricas atribuibles a fuente y fecha.

---

## Proof Points

*Solo hechos verificables en este repositorio y en el workspace de ejemplo Fuoco Lento (marcado `isExample: true`).*

**Metrics (técnicas verificadas en el repo):**
- **33 herramientas MCP** en `packages/mcp/src/server.ts` cubriendo onboarding, inventario, transcripción, producción, revisión con aprendizaje de reglas, Website Studio, calendario, informes y panel de Deska.
- **3 superficies sobre un mismo núcleo** (`@mos/schemas` + `@mos/core` + `@mos/workspace`): agente local (MCP/CLI), Web App (Next.js + Hono + Supabase) y Community Panel de Deska sin red.
- **21 comprobaciones automáticas de QA** ejecutadas sobre la v2 elegida del reel real «Dal banco al forno» (`cnt_01M9HVSFDJ713KNY193AW061VN`, 34,13 s, 1080×1920, H.264 NVENC, SDR BT.709, 41 palabras verificadas sin cortes internos, −13,8 LUFS, pico real −1,4 dBTP; 20 en verde y 1 aviso no bloqueante de pausa de 2,43 s).
- **Caso de ejemplo real end-to-end (Pizzeria Fuoco Lento, `isExample: true`):** lote de 12 tomas reales grabadas en cocina (4 clips 4K HEVC HLG 60 fps + 8 Live Photos, 2 descartadas automáticamente por objetivo tapado), 6 reglas activas (5 de onboarding + 1 aprendida de corrección en v1→v2: abrir con la pizza entrando al horno en los 3 primeros segundos), máster 1080p verificado y sitio web Astro estático generado a partir de la versión en uso.
- **Rendimiento y SEO medidos en Website Studio (Fuoco Lento):** ver cifras exactas antes/después en `docs/skill-trials/web-seo.md`.

**Customers:** `[NEED: primeros negocios piloto reales; hoy Fuoco Lento es negocio ficticio de ejemplo (`isExample: true`) usando metraje real autorizado de cocina]`.

**Testimonials:** `[NEED: testimonios reales con nombre y negocio tras primeras pruebas con usuarios]`.

**Value themes:**

| Theme | Proof (evidencia en repo) |
|---|---|
| Flujo real sobre grabaciones difíciles (iPhone 4K HDR HLG 60 fps) | `assets.json` de Fuoco Lento (`hevc`, `hdr: "hlg"`, `59.95 fps`) + conversión verificada `sdr_bt709` en `revision.json` |
| Aprendizaje real de una corrección a la siguiente revisión | `rul_01M9HVV1WWDJ16CQW2SEX4CN5S` en `preferences.json` nacida del feedback en v1 y listada en `editPlan.rulesApplied` de v2 |
| Cero inventos en la web del negocio | `Business.pending = ["contact.hours"]`, `pricePending: true` en los 4 ítems de carta, `disambiguatingDescription` de ejemplo y sin `priceRange`/`aggregateRating` inventados en JSON-LD |
| Proyecto web portable y reproducible | `workers/local/test/website.test.ts` extrae el ZIP, edita `src/data/site.json`, recompila con Astro offline y verifica determinismo byte a byte |

---

## Goals

**Business goal:**
- Corto plazo (Deskathon): demostrar al jurado un sistema completo, real y verificable de principio a fin (sin simulaciones ocultas) que convierte metraje crudo de un negocio en reels revisados, web Astro y calendario desde tres interfaces sobre el mismo núcleo.
- Medio plazo (post-Deskathon): `[NEED: definir objetivo de captación de negocios piloto y métricas de activación]`.

**Conversion action:**
- En la Web App: crear cuenta / abrir demo de Fuoco Lento y vincular el equipo local para procesar el primer lote.
- En el repo / comunidad técnica: clonar el monorepo y arrancar el servidor MCP (`pnpm mcp`) o cargar el panel comunitario en Deska.

**Current metrics:** `[NEED: métricas de uso en producción; aún en fase pre-lanzamiento Deskathon]`.

---

## Learnings

*Decisiones y lecciones contrastadas. Más reciente primero. Se inicia vacía y se completa conforme se publiquen pruebas reales.*

| Date | Learning | Evidence | Applies to | Status |
|---|---|---|---|---|
| | | | | |

---

## Changelog

- v1 (2026-12-11) — Contexto inicial redactado a partir de la evidencia del repositorio (arquitectura, ICP de negocios con oficio, competidores, valores con costes y cumplimiento en código, voz de marca y pruebas verificables).
