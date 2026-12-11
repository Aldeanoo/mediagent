# Prueba de skill: Social (`social` vs `content-calendar`)

**Fecha:** 2026-12-11  
**Negocio de prueba:** Pizzeria Fuoco Lento (`biz_01M9HQREN1GJXM6N4VYRP7N9XB`, `isExample: true`, Borgo Lieto — ficticio, Lombardía, Italia)  
**Idiomas:** Contenido público en **italiano** (`languages.content: "it"`), revisión y tabla para el dueño en **español** (`languages.ui: "es"`).  
**Datos pendientes respetados:** `contact.hours` y los precios de la carta están pendientes de confirmar; ningún copy inventa horarios de apertura, precios ni descuentos.  
**Skill del producto actualizada:** [.agents/skills/content-calendar/SKILL.md](../../.agents/skills/content-calendar/SKILL.md) (sincronizada desde [skills/content-calendar/SKILL.md](../../skills/content-calendar/SKILL.md)).

---

## 1. Material real de partida (1 reel aprobado + 12 tomas del inventario)

| Origen | ID | Duración / Tipo | Qué ocurre (hechos verificados en `assets.json` y transcripciones) | Uso en el calendario |
|---|---|---|---|---|
| **Reel `final_ready`** | `cnt_01M9HVSFDJ713KNY193AW061VN` | 34,13 s · 1080×1920 | **«Dal banco al forno»** (rev 2 aprobada, QA 21 comprobaciones). Gancho con pala al horno, estirado de dos pizzas (salsiccia+bufala y doppia mozzarella+salsiccia+scamorza), cocción y salida. | **Listo para `set_calendar`** (IG Reels, TikTok y adaptación Facebook). |
| `IMG_1810.MOV` | `ast_01M9HS07T9EV996WYQGZECBK35` | 242,9 s · 4K HLG | Estira masa madre suave, explica ingredientes de dos pizzas al detalle, echa tomate, mozzarella, salsiccia, bufala, scamorza, filo d'olio, limpia el horno y hornea para llevar a casa (*«Così le porta a casa Alessia»*). | Base de carrusel 4:5 (proceso paso a paso) y micro-reel de ingrediente/masa. |
| `IMG_1811.MOV` | `ast_01M9HS08FDTD7TBGNXV64YXZJ6` | 69,9 s · 4K HLG | Gira la pizza frente a las brasas (*«in dieci secondi è pronta»*), pizza cocida en el banco y charla sincera a cámara (*«oggi è lunedì, il lavoro è un po' così e così»*). | Reel corto de ritmo entre semana (apoya objetivo #1: llenar martes a jueves) + Story de brasas. |
| `IMG_1812.MOV` | `ast_01M9HV2C5JKXCGXG4NN4DRVXYZ` | 24,2 s · 4K HLG | Saca focaccia como pan (*«Ecco qua, è pronta la focaccia, questa la facciamo come pane»*). **Evitar 10,6–11,6 s** (dedo en objetivo). | Reel de focaccia (combinado con `IMG_1813`) y foto de plato. |
| `IMG_1813.MOV` | `ast_01M9HV2CH1Q3SMPBYJQC9104VT` | 47,1 s · 4K HLG | Corta la focaccia en el banco, añade **orégano de Sarno traído por su padre**, un hilo de aceite y la sirve en la mesa roja (*«Andiamo a tavola»*). | Reel estrella de historia familiar (oficio + cercanía) y post comunitario en Facebook. |
| `IMG_1814–1817` | `ast_01M9HV2CK5…` a `…AGGW7` | 1,6–2,8 s · Live Photos | Mesa roja preparada con ensalada verde, copa y vaso alto espumoso. | Stories y carrusel de cenas/encargos en grupo. |
| `IMG_1818`, `IMG_1819` | `ast_01M9HV2CTK…`, `…WKJH` | 2,5–2,6 s · **Descarte** | `quality: "unusable"` (objetivo tapado / tela oscura). | **Descartadas.** No entran en ninguna pieza. |
| `IMG_1820`, `IMG_1821` | `ast_01M9HV2CY5…`, `…FAE4A` | 1,1–1,6 s · Live Photos | Lámpara cálida encendida sobre mantel rojo, copas y comedor listo para el servicio. | Foto / Story de invitación a reservar mesas entre semana y cenas de grupo. |

---

## 2. Comparativa: qué produce HOY `content-calendar` vs qué aporta `social`

| Dimensión | Salida con `content-calendar` actual (antes) | Salida aplicando la skill `social` | Impacto real en Fuoco Lento |
|---|---|---|---|
| **Cobertura sobre un lote con 1 solo reel aprobado** | Se limita a `approved` / `final_ready`: con Fuoco Lento solo puede agendar **1 pieza** (`cnt_01M9HVSFDJ713KNY193AW061VN`, hoy solo en `instagram`), dejando 2 semanas casi vacías o obligando a improvisar. | Aplica el sistema de **átomos de contenido** (*Content Repurposing*): programa el reel aprobado en los 3 canales con copy adaptado y deriva 7 piezas concretas desde las 10 tomas útiles como propuestas de producción. | Pasa de 1 entrada aislada a un plan coherente de 2 semanas sin inventar `contentId` ni saltarse aprobaciones. |
| **Adaptación por plataforma** | Cadencia uniforme («3 a 4 por semana y por canal») sin reglas por red. Riesgo alto de copiar y pegar el mismo caption en IG, TikTok y Facebook. | Estrategia distinta por red (`platforms.md`): IG (Reels + Carruseles 4:5 + Stories), TikTok (9:16 directo con audio real de cocina), Facebook (texto breve vecinal de 40–80 caracteres o relato corto, **sin enlaces en el cuerpo**). | Evita penalizaciones de alcance (como enlaces externos en Facebook) y aprovecha cada formato. |
| **Límites de hashtags y texto visible** | Ninguna guía. El reel actual tiene `hashtags: []` y sin criterio de corte visible. | `platform-limits.md`: IG máx. 5 (3–5 recomendados, gancho en ≤125 chars), TikTok máx. 5 (desde agosto 2025, gancho en ≤150 chars), Facebook 1–2 hashtags (40–80 chars óptimos). | Elimina el riesgo de bloques de 20 hashtags de relleno y asegura que el gancho se lea antes de «más». |
| **Pilares y objetivos del negocio** | Menciona «poner delante objetivos con fecha», pero no reparte por pilares ni reserva huecos espontáneos. | Equilibra los 3 pilares de `strategy.md` (*El oficio*, *Producto/pizza del mes*, *Encargos y eventos*) + ambiente entre semana, y deja 2 huecos libres por semana para contenido espontáneo. | Alinea cada publicación con un objetivo real (llenar martes–jueves, encargos y producto del mes). |
| **Horarios de publicación** | Solo pide consultar `contact.hours` (pendiente en Fuoco Lento), sin proponer franjas por red. | Propone franjas locales de consumo por plataforma (mediodía 11:30–13:30 y pre-cena 18:30–20:30 CET para hostelería) marcando explícitamente que los horarios de apertura siguen pendientes. | Calendario ejecutable desde el día 1 y fácil de ajustar cuando el dueño confirme su horario. |
| **Calidad del copy y anti-AI tells** | No da reglas de redacción ni exige traducción al idioma del dueño. | Aplica ganchos basados en hechos reales de las transcripciones, prohíbe *broetry*, emojis como viñetas y cebos vacíos («¿Qué opinas?»), y entrega italiano + traducción al español. | El pizzaiolo suena como en su cocina y el dueño puede revisar y aprobar en español. |
| **Contratos y seguridad operativa** | **Superior a `social`:** usa `get_calendar` + `expectedVersion`, `set_calendar` con ISO + TZ, `status: "proposed"` vs `confirmed`, confirmación explícita de plataforma y actualización del panel de Deska. | `social` es agnóstica de Marketing OS (sugiere Buffer/Typefully/MCP genérico). | **Se conserva íntegra la columna vertebral de contratos de `content-calendar`** y se enriquece con lo mejor de `social`. |

---

## 3. Calendario de 2 semanas para Pizzeria Fuoco Lento (15–27 dic 2026, CET `+01:00`)

*Aviso operativo:* Los horarios de apertura del local (`contact.hours`) y los precios siguen marcados como **pendientes**. Ningún texto afirma horas de apertura ni tarifas. Las franjas de publicación están en hora local de Italia (`Europe/Rome`, `UTC+01:00`) orientadas a picos de decisión de comida y cena.

### Bloque A — Entradas listas para guardar en `set_calendar` (contenido `final_ready` existente)

Estas 3 entradas referencian el reel ya aprobado y verificado **`cnt_01M9HVSFDJ713KNY193AW061VN` («Dal banco al forno», rev 2, 34 s)**, con `status: "proposed"` (pendiente de confirmación explícita del dueño antes de pasar a `confirmed` o publicar):

| Fecha ISO (CET) | Plataforma | Formato | `contentId` | Pilar / Objetivo | Copy (italiano) + Traducción (español) | Hashtags |
|---|---|---|---|---|---|---|
| **Mar 15 dic · 19:00** (`2026-12-15T19:00:00+01:00`) | **Instagram** | Reel 9:16 (34 s) | `cnt_01M9HVSFDJ713KNY193AW061VN` | El oficio · Mesas Mar–Jue | **IT:** *La pala entra nel forno a legna e due pizze nascono dallo stesso impasto a lievitazione 24 ore: una salsiccia e bufala, l'altra doppia mozzarella, salsiccia e scamorza. Se stasera passi da Borgo Lieto, il forno è acceso. Link in bio per prenotare il tavolo.*<br>**ES:** *La pala entra en el horno de leña y dos pizzas nacen de la misma masa con 24 horas de fermentación: una de salchicha y búfala, la otra de doble mozzarella, salchicha y scamorza. Si esta noche pasas por Borgo Lieto, el horno está encendido. Enlace en la bio para reservar mesa.* | `#pizzanapoletana` `#fornoalegna` `#impasto24ore` `#pizzeriafuocolento` `#borgolieto` (5) |
| **Mié 16 dic · 19:30** (`2026-12-16T19:30:00+01:00`) | **TikTok** | Vídeo 9:16 (34 s, audio real + subtítulos karaoke) | `cnt_01M9HVSFDJ713KNY193AW061VN` | El oficio · Descubrimiento local | **IT:** *Due pizze sul banco, una sola pala e poco più di un minuto nel forno a legna. Salsiccia e bufala o doppia mozzarella e scamorza: quale ordini per prima?*<br>**ES:** *Dos pizzas en el banco, una sola pala y poco más de un minuto en el horno de leña. Salchicha y búfala o doble mozzarella y scamorza: ¿cuál pides primero?* | `#pizzanapoletana` `#pizzaiolo` `#fornoalegna` `#cucinaitaliana` `#borgolieto` (5) |
| **Jue 17 dic · 13:00** (`2026-12-17T13:00:00+01:00`) | **Facebook** | Vídeo nativo 9:16 (sin enlace en el cuerpo) | `cnt_01M9HVSFDJ713KNY193AW061VN` | El oficio · Reservas entre semana | **IT:** *Dal banco al forno a legna in poco più di un minuto. Per un tavolo stasera o una cena tra amici, scrivici qui sotto.* *(Enlace a la web/WhatsApp en el primer comentario, no en el cuerpo).*<br>**ES:** *Del banco al horno de leña en poco más de un minuto. Para mesa esta noche o una cena entre amigos, escríbenos aquí abajo.* | `#PizzeriaFuocoLento` `#BorgoLieto` (2) |

---

### Bloque B — Propuestas de producción a partir de las 10 tomas útiles (Semana 1 y Semana 2)

*Importante:* Estas piezas derivan de tomas reales ya inventariadas en `assets.json`, pero **aún no tienen `contentId` aprobado**. Deben pasar por `create_content` → `render_preview` → aprobación explícita antes de grabarse en `set_calendar`.

#### Semana 1 (continuación: Vie 18 – Dom 20 dic)

| Fecha y hora (CET) | Plataforma | Formato | Toma(s) de origen | Pilar / Objetivo | Copy (italiano) + Traducción (español) | Hashtags |
|---|---|---|---|---|---|---|
| **Vie 18 dic · 18:30** | **Instagram** | Carrusel 4:5 (6 láminas · *Demo Walkthrough* de `carousel-frameworks.md`) | `IMG_1810` (fotogramas 5 s, 40 s, 95 s, 217 s) + `IMG_1811` (39 s) | El oficio · Guardados | **Láminas:** 1. *Come nasce una pizza a lievitazione 24 ore* · 2. *Il disco soffice steso a mano sul banco* · 3. *Pomodoro e fior di latte dosati a occhio* · 4. *Salsiccia a pezzi piccoli, così cuoce bene* · 5. *Un minuto nel forno a legna, poi si gira* · 6. *Pronta sul banco: salvalo per la prossima cena.*<br>**Caption IT:** *Cinque passaggi reali sul nostro banco, senza filtri. Ogni pizza parte dallo stesso impasto di 24 ore e finisce davanti alle braci del forno a legna. Salva il post e scegli la tua per il fine settimana.*<br>**ES:** *Cinco pasos reales en nuestro banco, sin filtros. Cada pizza parte de la misma masa de 24 horas y acaba frente a las brasas del horno de leña. Guarda el post y elige la tuya para el fin de semana.* | `#impasto24ore` `#pizzanapoletana` `#fornoalegna` `#pizzeriafuocolento` (4) |
| **Sáb 19 dic · 12:30** | **Instagram** | Stories (3 placas: brasas + mesa roja + sticker encuesta) | `IMG_1811` (3,6–7,5 s) + `IMG_1820` (0,1–1,5 s) | Ambiente · Interacción directa | **Placa 1 (vídeo brasas):** *Dieci secondi nel forno e si gira.* (**ES:** *Diez segundos en el horno y se gira.*)<br>**Placa 2 (comedor iluminado):** *Le tavole rosse sono pronte per stasera.* (**ES:** *Las mesas rojas están listas para esta noche.*)<br>**Placa 3 (encuesta):** *Stasera vieni per...* `[Salsiccia e bufala]` / `[Focaccia da dividere]` | Sin hashtags en Stories |
| **Dom 20 dic** | *(Hueco abierto)* | Espontáneo en vivo | Material nuevo del servicio del fin de semana | Comunidad / Pizza del mes | Reservado para mostrar una comanda real de cumpleaños o un avance de la próxima pizza del mes. | — |

#### Semana 2 (Lun 21 – Dom 27 dic)

| Fecha y hora (CET) | Plataforma | Formato | Toma(s) de origen | Pilar / Objetivo | Copy (italiano) + Traducción (español) | Hashtags |
|---|---|---|---|---|---|---|
| **Mar 22 dic · 12:30** | **Instagram** | Reel 9:16 (~28 s, *Story Arc* familiar) | `IMG_1812` (0,6–3,8 s y 18,5–23,5 s, **saltando 10,6–11,6 s**) + `IMG_1813` (1,5–32,7 s) | El oficio / Producto · Cercanía | **IT:** *«Questo è l'origano che viene da Sarno, portato da mio papà.» Quando finisce il pane in cucina, tagliamo la focaccia calda, aggiungiamo origano, un filo d'olio e la portiamo subito in tavola. Stasera provatela da dividere al centro.*<br>**ES:** *«Este es el orégano que viene de Sarno, traído por mi padre.» Cuando se acaba el pan en cocina, cortamos la focaccia caliente, añadimos orégano, un hilo de aceite y la llevamos enseguida a la mesa. Esta noche probadla para compartir al centro.* | `#focacciafattaamano` `#origanodisarno` `#fornoalegna` `#pizzeriafuocolento` `#borgolieto` (5) |
| **Mié 23 dic · 19:00** | **TikTok** | Vídeo 9:16 (~25 s, audio original del pizzaiolo) | `IMG_1813` (6,1–32,7 s) | El oficio · Historia real | **IT:** *Il pane è finito, quindi portiamo in tavola la focaccia appena tagliata con l'origano di Sarno di mio papà e un filo d'olio. Così si comincia bene la cena.*<br>**ES:** *Se acabó el pan, así que llevamos a la mesa la focaccia recién cortada con el orégano de Sarno de mi padre y un hilo de aceite. Así se empieza bien la cena.* | `#focaccia` `#pizzaiolo` `#origano` `#cucinaitaliana` `#fornoalegna` (5) |
| **Mié 23 dic · 13:30** | **Facebook** | Vídeo nativo + texto breve vecinal (sin enlace en cuerpo) | `IMG_1813` (9,9–32,7 s) | Encargos y mesas Mar–Jue | **IT:** *Focaccia calda, origano di Sarno e un filo d'olio per aprire la tavola tra amici. Per prenotare o ordinare teglie per feste, mandaci un messaggio.*<br>**ES:** *Focaccia caliente, orégano de Sarno y un hilo de aceite para abrir la mesa entre amigos. Para reservar o encargar bandejas para celebraciones, mándanos un mensaje.* | `#Focaccia` `#BorgoLieto` (2) |
| **Jue 24 dic · 18:30** | **Instagram** | Reel 9:16 (~20 s, *POV/Honestidad de oficio*) | `IMG_1811` (3,6–7,5 s + 38,8–41,2 s + 64,9–68,2 s) | Mesas Mar–Jue · Humor del pizzaiolo | **IT:** *Tra una comanda e l'altra il ritmo in settimana è più calmo: il momento migliore per sedersi vicino al forno, mangiare la pizza appena girata e parlare senza fretta. Chi porti a cena giovedì?*<br>**ES:** *Entre comanda y comanda el ritmo entre semana es más tranquilo: el mejor momento para sentarse cerca del horno, comer la pizza recién girada y charlar sin prisa. ¿A quién traes a cenar el jueves?* | `#pizzaiolo` `#fornoalegna` `#cenainsettimana` `#pizzeriafuocolento` `#borgolieto` (5) |
| **Vie 25 dic · 13:00** | **Facebook** | Foto 4:5 (comedor iluminado) · Post breve | `IMG_1821` (fotograma nítido de mesa roja y lámpara) | Encargos y eventos · Comunidad | **IT:** *Tavole preparate, luce calda e forno pronto per ritrovarsi in famiglia o tra colleghi. Per compleanni e cene di gruppo, scrivici qui.*<br>**ES:** *Mesas preparadas, luz cálida y horno listo para reunirse en familia o con compañeros. Para cumpleaños y cenas de grupo, escríbenos aquí.* | `#PizzeriaFuocoLento` `#BorgoLieto` (2) |
| **Sáb 26 dic · 19:00** | **Instagram** | Carrusel 4:5 (4 láminas · *Value-Stack* de mesa y encargos) | `IMG_1820` + `IMG_1815` + `IMG_1813` (40 s) + `IMG_1810` (236 s: «due pizze a casa») | Encargos y eventos · Guardados | **Láminas:** 1. *4 motivi per prenotare la tua cena di gruppo da Fuoco Lento* · 2. *Focaccia calda al centro per iniziare insieme* · 3. *Pizze del mese e classiche dallo stesso impasto 24 ore* · 4. *Anche da asporto o per compleanni: scrivici dal link in bio.*<br>**Caption IT:** *Compleanno, cena aziendale o tavolata tra amici? Prepariamo focaccia da condividere, pizze a lievitazione 24 ore e ordini su misura anche da portare a casa. Scrivici su WhatsApp dal link in bio per organizzare la tua data.*<br>**ES:** *¿Cumpleaños, cena de empresa o mesa grande entre amigos? Preparamos focaccia para compartir, pizzas de fermentación 24 horas y pedidos a medida también para llevar. Escríbenos por WhatsApp desde el enlace en bio para organizar tu fecha.* | `#cenedigruppo` `#pizzeriafuocolento` `#impasto24ore` `#borgolieto` (4) |
| **Dom 27 dic** | *(Hueco abierto + revisión semanal)* | Stories / Análisis | Revisión de los 7–14 días | Medición | Revisar retención y compartidos en Reels/TikTok, guardados en carruseles, respuestas relevantes (descartando spam/autorrespuestas) y clics al botón de reserva en Umami antes de planificar la semana 3. | — |

### Distribución de pilares (10 piezas planificadas + 2 huecos espontáneos)

- **El oficio (masa, horno, historia familiar):** 5 piezas (50 %)
- **Mesas de martes a jueves / ambiente:** 3 piezas (30 %)
- **Encargos, eventos y cumpleaños:** 2 piezas (20 %)
- **Huecos abiertos para pizza del mes / servicio real:** 2 huecos (1 por semana)

---

## 4. Mejoras aplicadas a `.agents/skills/content-calendar/SKILL.md`

Se actualizó [skills/content-calendar/SKILL.md](../../skills/content-calendar/SKILL.md) y se sincronizó en [.agents/skills/content-calendar/SKILL.md](../../.agents/skills/content-calendar/SKILL.md) y [.claude/skills/content-calendar/SKILL.md](../../.claude/skills/content-calendar/SKILL.md).

| Aspecto | Antes (`content-calendar` original) | Después (mejorada con aprendizajes de `social`) |
|---|---|---|
| Inventario vs aprobados | Solo decía usar `approved`/`final_ready`; no indicaba qué hacer si solo hay 1 pieza aprobada y 10 tomas buenas. | Separa explícitamente las entradas válidas para `set_calendar` (con `contentId` real) de los borradores sugeridos desde `list_media`, sin saltarse nunca la aprobación. |
| Pilares y huecos | Solo mencionaba «objetivo con fecha» y «alternar formatos». | Lee `strategy.md`, equilibra pilares del negocio y reserva 1–2 huecos libres por semana para publicaciones espontáneas. |
| Adaptación por red | Cadencia genérica «3–4 por semana y por canal» sin reglas específicas. | Reglas explícitas por plataforma (Instagram, TikTok, Facebook): formatos prioritarios, tope real de hashtags (3–5 en IG/TikTok, 1–2 en FB), longitud visible antes de «más», prohibición de enlaces en el cuerpo de Facebook y franjas horarias locales. |
| Reaprovechamiento | Inexistente. | Guía para desdoblar un reel aprobado y tomas largas en formatos complementarios (carrusel 4:5, micro-reel, foto, story) repartidos en 1–2 semanas. |
| Idioma y calidad de copy | No mencionaba idioma ni reglas de redacción. | Exige redactar en `languages.content` con traducción en `languages.ui` cuando difieran, respetar reglas activas y evitar rellenos artificiales (*broetry*, emojis como viñetas, cebos vacíos, datos pendientes inventados). |
| Seguimiento | Terminaba al guardar y actualizar el panel. | Añade revisión a 7 días por señales útiles según formato (retención, compartidos, guardados, respuestas reales y clics a reserva atribuidos a fuente y fecha). |
| Integridad de contratos | `.agents/skills/content-calendar/SKILL.md` estaba desfasada respecto a `skills/content-calendar/SKILL.md` (le faltaba `expectedVersion` y `confirmed`). | Sincronizada con `expectedVersion`, `confirmed`, confirmación explícita de plataforma y cita de fuente a `coreyhaines31/marketingskills`. |

---

## 5. Veredicto por skill

### `social` — **Veredicto: aporta**

- **Qué aportó de forma medible:** convirtió una skill de calendario demasiado escueta (13 líneas que en Fuoco Lento solo podían colocar 1 entrada genérica) en un sistema editorial accionable: aportó límites actualizados de plataforma (`platform-limits.md`, como el tope de 5 hashtags en Instagram y TikTok), la regla crítica de no poner enlaces externos en el cuerpo de Facebook, el desdoblamiento de un lote grabado en átomos de contenido multi-formato, estructuras concretas de carrusel (`carousel-frameworks.md`), franjas horarias por plataforma y filtros claros contra *AI tells* sociales (*broetry*, emojis como viñetas, *engagement bait*).
- **Qué no aplica directamente (y por qué se filtró al mejorar `content-calendar`):** secciones orientadas a SaaS B2B en inglés (LinkedIn *thought leadership*, algoritmo de X, plataformas chinas, Telegram, *build-in-public* desde commits y calendarios de 3–10 posts diarios) no encajan con una pizzería o taller local y se dejaron fuera de `content-calendar/SKILL.md` para mantener la skill concisa y enfocada al ICP de Marketing OS.
