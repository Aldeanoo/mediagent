# 10. Asistente lateral y chat

Marketing OS incluye un asistente conversacional con **MiniMax** accesible desde cualquier pantalla de la aplicación mediante **`Ctrl+J`** (o a pantalla completa en `/app/chat`), junto con un buscador global instantáneo con **`Ctrl+K`**. El asistente puede consultar tu negocio, tus contenidos, tus reglas y tus trabajos, pero **nunca aplica cambios sin tu confirmación explícita**.

![Asistente de Marketing OS en modo chat](../../apps/web/public/landing/chat-1440.webp)

## Abrir el asistente y el buscador global

- **Abrir / cerrar el asistente lateral:** pulsa **`Ctrl+J`** en Windows/Linux o **`Cmd+J`** en macOS (o el botón del asistente en la cabecera).
  - Puedes redimensionar el panel lateral arrastrando su borde (entre **340 px y 640 px**).
  - En pantallas anchas (`>= 1024 px`), pulsa **Anclar asistente** para dejarlo fijo junto a tu trabajo (o **Desanclar asistente** para cerrarlo).
  - Pulsa **Abrir chat a pantalla completa** para saltar a `/app/chat`.
- **Búsqueda global (`Ctrl+K` / `Cmd+K` o `/`):** busca al instante páginas, acciones rápidas, reglas, piezas, revisiones, campañas, calendario, inventario y transcripciones del negocio activo.

## Configuración de MiniMax (clave siempre en servidor)

La clave `MINIMAX_API_KEY` se guarda **únicamente en el `.env` del servidor (`@mos/api`)** y nunca se envía al navegador. Tanto el modo real como la prueba abierta en modo demo pasan por `POST /v1/chat` en la API Hono.

1. Añade `MINIMAX_API_KEY=<tu-clave>` en el `.env` raíz.
2. Ajusta opcionalmente:
   - `MINIMAX_BASE_URL` (por defecto `https://api.minimax.io/v1`).
   - `MINIMAX_MODEL` (si se omite: **`MiniMax-M4`** en `/v1/chat` y **`MiniMax-M3.1-Flash`** en el planificador automático de `/revise`).
   - `MINIMAX_MODEL_LABEL` (etiqueta visible en pantalla; por defecto **`MiniMax M4`**).
   - `MINIMAX_FUNCTION_TOOLS=1` (pon `0` si usas un modelo que no soporta *function calling*; en ese caso el servidor inyecta contexto recuperado automáticamente).
   - `MOS_CHAT_SIGNING_SECRET` (recomendado en producción para que las propuestas firmadas sobrevivan a reinicios del servidor).
3. Reinicia `@mos/api` y comprueba el estado en:

**PowerShell:**

```powershell
Invoke-RestMethod http://127.0.0.1:8787/v1/chat/status
```

**Bash:**

```bash
curl http://127.0.0.1:8787/v1/chat/status
```

**Qué deberías ver:** `{"available":true,"label":"MiniMax M4","maxInputChars":4000}`. Si `MINIMAX_API_KEY` está vacía, `available` será `false` y el chat devolverá `503` con el aviso *«La API de MiniMax no está configurada.»*.

## Límites y cuotas integradas

Para proteger tu cuenta de MiniMax y evitar abusos en pruebas abiertas, la API aplica límites configurables en `.env`:

| Límite | Variable | Valor por defecto |
| --- | --- | --- |
| Demo anónima por IP / hora | `MOS_CHAT_ANON_PER_HOUR` | `20` mensajes |
| Usuario o dispositivo autenticado / 24 h | `MOS_CHAT_USER_PER_DAY` | `100` mensajes |
| Mensajes autenticados por IP / 24 h | `MOS_CHAT_AUTH_IP_PER_DAY` | `200` mensajes |
| Tope global de la instancia / hora | `MOS_CHAT_GLOBAL_PER_HOUR` | `300` mensajes |
| Longitud del último mensaje | `MOS_CHAT_MAX_INPUT_CHARS` | `4000` caracteres (historial hasta `6×`, cuerpo HTTP máx. `192 KiB`, hasta 24 turnos) |
| Presupuesto de respuesta | `MOS_CHAT_MAX_OUTPUT_TOKENS` | `3072` tokens |

> **Nota:** cada petición aceptada consume cuota aunque la canceles a mitad de respuesta. Al agotar un límite, la API responde `429` con cabecera `Retry-After` y el mensaje *«Has alcanzado el límite de mensajes. Vuelve a intentarlo en X min.»*. En una sola instancia, los contadores viven en memoria y se reinician al reiniciar el proceso.

## Herramientas de lectura y propuestas con confirmación

### Lo que el asistente puede leer directamente

Con `MINIMAX_FUNCTION_TOOLS=1`, el asistente consulta tu negocio en solo lectura mediante estas herramientas internas: `get_business`, `list_contents`, `get_content`, `list_rules`, `get_calendar`, `list_assets`, `get_job_status` y `search`.

### Cómo funcionan las propuestas con confirmación

Cuando pides un cambio sobre el negocio, el asistente **no lo ejecuta por su cuenta**. En su lugar, emite una tarjeta de propuesta firmada con HMAC-SHA256 (válida durante **15 minutos**) para uno de estos tres tipos de acción:

1. **Crear regla (`add_rule`):** añade una regla manual al negocio.
2. **Pedir cambios (`request_changes`):** registra feedback sobre una revisión concreta.
3. **Añadir al calendario (`add_calendar_entry`):** propone una nueva entrada en el calendario editorial.

**Cómo confirmar una propuesta:**

1. Revisa la descripción dentro de la tarjeta (verás la nota *«El cambio se aplica cuando confirmes.»*).
2. Pulsa **Confirmar propuesta**.
3. El servidor valida tu sesión, la firma, la vigencia (15 min) y la versión actual del negocio antes de guardar.
   - Si todo coincide, la tarjeta cambia a **Cambio aplicado** y la interfaz se refresca automáticamente.
   - Si pasaron más de 15 minutos (`410`) o alguien modificó el negocio entretanto (`409`), pídele una propuesta nueva.

> **Aprobaciones de reels desde el chat:** si pides aprobar una pieza lista para revisión, el asistente no aprueba por ti: muestra una tarjeta con el botón **Revisar en Estudio** (`data-review`) para que veas el vídeo, compruebes su QA y apruebes explícitamente en `/app/studio/<contentId>`.

## Prueba abierta en modo demo

Si abres `/app/chat` sin iniciar sesión (o con `NEXT_PUBLIC_API_MOCK=1`), el asistente trabaja sobre el ejemplo público **Pizzeria Fuoco Lento · Demo** y guarda el historial en tu navegador (`localStorage`). Al pulsar **Confirmar propuesta** en este modo, la operación se marca como **Confirmada en el ensayo** sin modificar datos compartidos.

---

[← 09. Analíticas de redes y web](09-analiticas.md) · [Índice](00-indice.md) · Siguiente: [11. Deska, MCP y skills →](11-deska.md)
