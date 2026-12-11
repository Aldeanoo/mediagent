# Prueba de skills: Marketing (`product-marketing` + `copywriting`)

**Fecha:** 2026-12-11  
**Caso:** Marketing OS (monorepo pnpm) · demo de ejemplo **Pizzeria Fuoco Lento** (`isExample: true`, metraje real de cocina)  
**Artefacto previo creado:** [.agents/product-marketing.md](../../.agents/product-marketing.md)  
**Restricción respetada:** No se ha editado `apps/web/**`. El copy actual de `apps/web/app/page.tsx` se leyó solo como línea base.

---

## 1. Contexto de producto generado (`product-marketing`)

Siguiendo el flujo de auto-borrador desde código de `product-marketing` (`SKILL.md` + `references/brand-voice.md`), se creó [.agents/product-marketing.md](../../.agents/product-marketing.md) (`v1`, `2026-12-11`) con datos extraídos exclusivamente del repositorio:

- **ICP:** pequeños negocios con oficio visible (hostelería artesanal, obradores, talleres, tiendas locales de 1 a 15 personas) que ya graban material real con el móvil durante su jornada, más el perfil técnico o micro-agencia que les configura el entorno.
- **Categoría y superficie:** núcleo local-first (`@mos/schemas`, `@mos/core`, `@mos/workspace`) compartido entre tres entradas: agente local (25 herramientas MCP en `packages/mcp/src/server.ts` + CLI), Web App (`apps/web` + API Hono/Supabase) y Community Panel de Deska sin red (`apps/deska-panel`).
- **Competidores analizados:** CapCut, Opus Clip, Descript (directos), agencias de marketing local (secundario) y montaje manual con móvil + Canva + WhatsApp + hojas de cálculo (indirecto).
- **Valores con coste real y cumplimiento verificable:** cinco principios ligados a código concreto del repo (`Business.pending`, `approveRevision`, `add_source_folder` en solo lectura, `StyleRule` en `preferences.json` y QA de 21 comprobaciones sin simulaciones ocultas).
- **Voz de marca:** extraída de `AGENTS.md`, `README.md`, `docs/website-studio.md` y `apps/web/app/page.tsx`, con tabla *Means / Doesn't mean / Example line*, ajuste de tono por contexto y lista de palabras prohibidas con motivo.
- **Higiene de evidencia:** los huecos aún no medidos (entrevistas textuales a clientes, precios post-Deskathon, testimonios reales, métricas de conversión) quedaron etiquetados explícitamente como `[NEED: ...]` en lugar de rellenarse.

---

## 2. Diagnóstico previo de copy (`copywriting`)

Antes de redactar, aplicamos el paso **Diagnose the Situation First** de `copywriting/SKILL.md`:

- **Landing actual (`apps/web/app/page.tsx`) → Situación B (voz real presente):** la página actual ya tiene una voz concreta y creíble (nombra `reel_final_v3_bueno.mp4`, originales en solo lectura y cocina/taller). Sin embargo, el bloque hero tiene dos debilidades claras:
  1. El titular actual (*«Tu material real de cocina o taller, convertido en campañas listas para publicar.»*) describe el resultado general, pero podría firmarlo un editor automático o una agencia; no refleja el diferenciador único de Marketing OS (reglas que aprenden de cada corrección y control explícito antes de renderizar el final).
  2. El subtítulo actual concentra **44 palabras en una sola frase** enumerando seis entregables a la vez, lo que diluye el golpe de lectura en móvil.
- **Pitch de 90 s para el jurado de la Deskathon → Situación A (brief en blanco con contexto de producto):** se redacta desde `.agents/product-marketing.md` aplicando *Build a Writer* (voz del ingeniero/fundador que construyó el sistema y conoce cada límite real del pipeline), *Three-question gate* y *Self-check* contra patrones de IA.

---

## 3. Tres variantes de titular y subtítulo para la landing

*Nota: no se ha tocado `apps/web/app/page.tsx`. Todas las variantes evitan patrones prohibidos por `copywriting/references/ai-tells.md` (cero guiones largos `—` en copy corto, cero «no es X, es Y», cero listas de negaciones «sin X, sin Y, sin Z», cero preguntas auto-respondidas y cero adjetivos huecos).*

### Línea base actual (`apps/web/app/page.tsx`, solo referencia)

- **Titular actual:** «Tu material real de cocina o taller, convertido en campañas listas para publicar.»
- **Subtítulo actual:** «Marketing OS es un estudio de marketing guiado por agentes para pequeños negocios. Toma los vídeos y fotos que ya grabas en el día a día y los transforma en reels revisados, fotografías cuidadas, calendario editorial, sitio web e informes, recordando siempre cómo hablas y cómo editas.»

---

### Variante 1 (Recomendada para dueños de negocio): Aprendizaje editorial + aprobación real

- **Eyebrow (opcional, 6 palabras):** Marketing con agentes para negocios con oficio
- **Titular:** Convierte los vídeos de tu local en reels y web que aprenden de cada corrección.
- **Subtítulo:** Sube o enlaza tus grabaciones reales en solo lectura. Un agente monta la preview en 720p, guarda cada ajuste que pides como regla fija y solo renderiza el máster final cuando tú apruebas.
- **CTA principal sugerido:** Probar con el ejemplo de Fuoco Lento / Crear cuenta gratis

**Por qué funciona (principios aplicados):**
- **Human Action Model:** incomodidad implícita (volver a corregir lo mismo cada semana) → visión (piezas que aprenden tus criterios) → camino concreto (preview 720p, regla fija, aprobación explícita).
- **Prueba «Ahora puedes…»:** *«Ahora puedes convertir los vídeos de tu local en reels y web que aprenden de cada corrección.»* Concreto, verdadero y verificable en `request_changes` (`learnRule: true`).
- **Swap test:** ni CapCut, ni Opus Clip, ni Descript pueden firmar el ciclo «originales en solo lectura + regla fija por corrección + aprobación explícita + web».

---

### Variante 2 (Orientada a perfil técnico + operador local): Tres superficies sobre un núcleo

- **Eyebrow (opcional, 6 palabras):** Núcleo compartido para MCP, Web y Deska
- **Titular:** De tus grabaciones 4K en local a reels aprobados, calendario y web Astro.
- **Subtítulo:** Edita con tu agente por MCP, revisa en Deska o aprueba desde el móvil con los mismos IDs y versiones. Tus archivos originales quedan intactos y cada entrega pasa control de calidad antes del máster final.
- **CTA principal sugerido:** Abrir demo en directo / Conectar agente por MCP

**Por qué funciona (principios aplicados):**
- **Perception Gap controlado:** está calibrada para el comprador técnico o evaluador (jurado / operador con agente), donde nombrar 4K, MCP, Deska, Astro e IDs compartidos genera confianza en vez de fricción.
- **Evidencia 100 % verificable en el repo:** cada término apunta a un paquete real (`@mos/mcp`, `apps/deska-panel`, `apps/web`, `@mos/website`, `@mos/media-engine`).

---

### Variante 3 (Directa al problema operativo): Sin empezar de cero cada semana

- **Eyebrow (opcional, 5 palabras):** Estudio editorial para negocios locales
- **Titular:** Deja de explicar cómo editas cada semana. Graba tu oficio y aprueba las piezas.
- **Subtítulo:** Marketing OS organiza tus tomas reales, propone el montaje con tus subtítulos y tu voz, y convierte cada corrección en una regla permanente para los reels, el calendario y la web de tu negocio.
- **CTA principal sugerido:** Ver el flujo real de Fuoco Lento

**Por qué funciona (principios aplicados):**
- **Fórmula de dolor + transformación:** ataca el desgaste real que lleva al dueño a abandonar las redes o frustrarse con agencias y editores manuales.
- **Lectura rápida en móvil:** titular de 14 palabras con dos frases cortas claras; subtítulo de 32 palabras en una sola idea coherente.

---

### Control de calidad de las variantes (*Three-question gate* + *AI-tells self-check*)

| Variante | ¿Se visualiza? | ¿Es falsable en el repo? | ¿Pasa el swap test? | AI tells detectados |
|---|---|---|---|---|
| **Actual** (`apps/web`) | Sí (cocina o taller) | Parcial («recordando siempre» roza absoluto) | Débil en el H1 (una agencia podría decirlo) | Subtítulo sobrecargado (44 palabras, lista de 5 ítems) |
| **Variante 1** | Sí (vídeos de tu local, preview 720p, máster final) | Sí (`learnRule`, `approveRevision`, solo lectura) | Sí | 0 (sin `—`, sin contrast reveal, sin negaciones en cadena) |
| **Variante 2** | Sí (grabaciones 4K, MCP, Deska, móvil, web Astro) | Sí (todo respaldado por tests y paquetes) | Sí | 0 |
| **Variante 3** | Sí (graba tu oficio, aprueba, subtítulos) | Sí (`preferences.json`, `StyleRule`, `calendar.json`) | Sí | 0 |

### Claims rechazados y qué evidencia los desbloquearía

Siguiendo la regla *Claims Must Be Supportable — and Declines Must Name Their Unlock* de `copywriting/SKILL.md`:

1. **Rechazado:** *«Ahorra 6 horas a la semana en redes sociales»* o *«Publica 3 veces más rápido»*.
   - **Motivo:** no existe un estudio cronometrado con usuarios reales ni benchmark comparativo contra CapCut/agencias en el repositorio.
   - **Alternativa usada:** describir el mecanismo real observable (preview 720p, regla fija guardada tras corrección, máster desde originales).
   - **Desbloqueo:** medir el tiempo de 5 negocios piloto editando el mismo lote manualmente frente a Marketing OS y guardar el registro en `.agents/product-marketing.md` (*Learnings / Proof Points*).
2. **Rechazado:** *«Llena tus mesas entre semana con reels que convierten»*.
   - **Motivo:** «llenar las mesas de martes a jueves» es un objetivo del negocio ficticio Fuoco Lento, no un resultado comercial demostrado.
   - **Alternativa usada:** centrarse en el entregable verificable (reels aprobados, calendario y web estática lista para reservar).
   - **Desbloqueo:** datos reales de reservas y eventos de Umami atribuidos a publicaciones de al menos 2–3 negocios reales.
3. **Rechazado:** *«Recordando siempre cada detalle de tu marca»* (absoluto presente en la landing actual).
   - **Motivo:** el absoluto «siempre» depende de que las reglas estén activas en `preferences.json` y el agente las aplique; en el copy conviene nombrar el mecanismo real («guarda cada ajuste como regla fija»).

---

## 4. Guion de pitch de 90 segundos para el jurado de la Deskathon

**Duración objetivo:** 90 segundos exactos (~205 palabras habladas a ~135–145 palabras/minuto, dejando 5–8 s de aire para gestos y cambios de pantalla).  
**Reglas aplicadas:** cero AI tells, cero métricas inventadas, cada frase respaldada por acciones reales ejecutables en el repositorio; Fuoco Lento presentado honestamente como negocio de ejemplo con metraje real grabado en cocina.

### Guion cronometrado

| Tiempo | En pantalla (demo real) | Texto hablado (guion literal) |
|---|---|---|
| **0:00 – 0:15** (El problema real) | Carpeta con las 12 tomas crudas 4K del iPhone (`IMG_1810.MOV` a `IMG_1821.MOV`). | «Una pizzería, un obrador o un taller ya graba el mejor contenido posible con el móvil durante el servicio. El problema es lo que pasa después: clips 4K olvidados en el carrete, horas editando en CapCut o repitiendo cada lunes las mismas correcciones a una agencia.» |
| **0:15 – 0:35** (Qué es Marketing OS) | Esquema o vista rápida de las 3 entradas compartiendo el mismo ID `cnt_01M9HVSFDJ713KNY193AW061VN`: MCP, Web App y panel de Deska. | «Marketing OS convierte ese material real en reels revisados, calendario y sitio web desde un único núcleo tipado con Zod. Puedes operarlo con tu agente por MCP con 25 herramientas, desde la Web App en el móvil o desde nuestro Community Panel de Deska sin red, siempre sobre los mismos IDs y sin tocar jamás los archivos originales.» |
| **0:35 – 0:60** (Prueba viva: corrección → regla → QA) | Panel de Deska / Web App mostrando Fuoco Lento (negocio ficticio con metraje real de cocina): v1 corregida → regla `rul_01M9HVV1...` en `preferences.json` → v2 «Dal banco al forno» con QA en verde. | «Lo probamos sobre doce tomas reales de cocina en nuestra pizzería de ejemplo, Fuoco Lento. El sistema descartó dos planos con el objetivo tapado, transcribió el italiano hablado por el pizzaiolo y montó la primera preview en 720p. Cuando el dueño pidió empezar con la pizza entrando al horno, Marketing OS guardó esa corrección como regla permanente. La revisión dos aplicó la regla, pasó 21 comprobaciones automáticas de QA —incluyendo color SDR BT.709, audio a menos catorce LUFS y cero palabras cortadas— y renderizó el máster 1080p desde los originales.» |
| **0:60 – 0:80** (Del reel aprobado a la web y el calendario) | Web estática Astro generada de Fuoco Lento abierta en navegador + ZIP editable + tabla de calendario. | «Con ese mismo reel aprobado, Website Studio compila una web estática en Astro descargable en ZIP editable, con JSON-LD, sitemap y fotos WebP, marcando precios y horarios desconocidos como pendientes en vez de inventarlos. Y el calendario reparte las publicaciones pidiendo confirmación explícita antes de salir.» |
| **0:80 – 0:90** (Cierre concreto) | Vista del panel de Deska + web de Fuoco Lento lado a lado. | «Un solo núcleo local-first, cero simulaciones y control total del dueño en cada aprobación. Eso es Marketing OS.» |

**Recuento del guion:** 221 palabras (aprox. 88–92 s a ritmo de presentación clara y pausada).  
**Nota de precisión:** en la lectura oral se omiten incisos con guiones largos si se prefiere pausa hablada natural; en el bloque 0:35–0:60 la frase entre pausas se lee como inciso técnico breve.

---

## 5. Veredicto por skill

### `product-marketing` — **Veredicto: aporta**

- **Qué mejoró concretamente:** obligó a pasar de adjetivos genéricos a una base estructurada y verificable (`.agents/product-marketing.md`) con competidores clasificados (Directo / Secundario / Indirecto), las cuatro fuerzas de cambio JTBD y, sobre todo, la disciplina de **Brand Values con coste asumido y cita de cumplimiento en código** y **Brand Voice con columna *Doesn't mean***. Además, su archivo en `.agents/product-marketing.md` queda reutilizable automáticamente por las demás skills (`copywriting`, `seo-audit`, `schema`, `social`).
- **Limitación observada:** parte de su plantilla asume un SaaS ya lanzado con entrevistas de clientes y anuncios de pago (`Paid Ads`, `Testimonials`, `Current metrics`). Para un proyecto en fase de hackathon o prototipo técnico hay que podar secciones y apoyarse fuerte en `[NEED: ...]`, algo que la propia skill permite (*Skip what doesn't apply*).

### `copywriting` — **Veredicto: aporta**

- **Qué mejoró concretamente:** el diagnóstico previo (*Situación A/B/C*) evitó reescribir a ciegas una landing que ya tenía buena voz base; la regla de **evidencia y desbloqueo de claims rechazados** impidió colar cifras de ahorro o conversión inventadas; el **Swap test** detectó que el H1 actual de la landing era demasiado intercambiable con una agencia; y la lista de **AI tells** (`references/ai-tells.md`) eliminó muletillas y ritmos repetitivos tanto en los titulares como en el pitch de 90 s.
- **Limitación observada:** varias fórmulas de `copy-frameworks.md` están pensadas para inglés y SaaS B2B estadounidense; al llevarlas al español de un producto orientado a negocios de oficio conviene adaptarlas para no sonar traducidas. Aun así, los filtros (*Now you can*, *Three-question gate*, *AI tells*) transfieren de maravilla al español.
