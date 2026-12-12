export const card = {
  contentId: "cnt_fuoco_01",
  title: "Dal banco al forno",
  status: "ready",
  revision: 2,
  revisionId: "rev_fuoco_01_2",
  videoFile: "media/review.mp4",
  posterFile: "media/review-poster.jpg",
  caption: "Dal banco al forno, cinque secondi nella nostra cucina.",
  qaSummary: "Fragmento real de 5 s en formato vertical, con dos fotogramas.",
  styleName: "Estilo ASMR cocina",
  styleSummary: "Planos 1–1,8 s · Cálido natural · Karaoke · 117–123 BPM",
  updatedAt: "2026-12-11T12:15:00Z",
};

export const storyboardFiles = ["media/review-poster.jpg", "media/review-02.jpg"];
export const job = {
  jobId: "job_fuoco_01", type: "render_preview", status: "processing", progress: 0.62,
  label: "Codificando el vídeo de revisión.",
};
export const snapshot = {
  business: { id: "biz_fuoco", name: "Pizzeria Fuoco Lento", isExample: true },
  inventory: { videos: 24, photos: 12, analyzed: 18, totalMinutes: 46.5 },
  stylesCount: 1,
  contents: [card, {
    contentId: "cnt_fuoco_02", title: "L’impasto riposa", status: "draft",
    revision: 1, updatedAt: "2026-12-11T12:00:00Z",
  }],
  jobs: [job],
  rules: [{ id: "rul_fuoco_01", text: "Abrir con una acción visible en cocina.", source: "correction" }],
  calendar: [{ date: "2026-12-14", contentId: card.contentId, platform: "Instagram", status: "planned" }],
  updatedAt: "2026-12-11T12:15:00Z",
};

export const rules = [
  ...snapshot.rules,
  { id: "rul_fuoco_02", text: "Cerrar con una toma fija del logotipo.", source: "manual", active: false },
  { id: "rul_fuoco_03", text: "Mantener el audio ambiente de la cocina.", source: "onboarding" },
];

export const ruleAttachments = [
  {
    id: "att_fuoco_01",
    ruleId: "rul_fuoco_01",
    kind: "do",
    file: "media/review-poster.jpg",
    caption: "Encuadre ideal de cocina al abrir.",
  },
  {
    id: "att_fuoco_02",
    ruleId: "rul_fuoco_01",
    kind: "dont",
    file: "media/review-02.jpg",
    caption: "Evitar planos sin acción principal.",
  },
];

/** Local calendar day `offset` days after `now`, as the core writes calendar dates. */
function localDate(now, offset) {
  const date = new Date(now);
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, "0")).join("-");
}

const piece = (id, title, status, revision, updatedAt, use = {}) => ({
  contentId: "cnt_fuoco_" + id, title, status, revision, revisionId: `rev_fuoco_${id}_${revision}`, updatedAt, ...use,
});

/** A busy week of the example business. Calendar dates follow `now` so "next 7 days" stays meaningful. */
export function dashboardSnapshot(now = Date.now()) {
  const day = offset => localDate(now, offset);
  return {
    ...snapshot,
    inventory: { ...snapshot.inventory, analyzed: 27, thumbnailFiles: storyboardFiles },
    contents: [
      card, snapshot.contents[1],
      piece("03", "Margherita in 90 secondi", "ready", 1, "2026-12-11T11:40:00Z"),
      // v3 is being made while v2 stays in use.
      piece("04", "Il forno a legna", "rendering", 3, "2026-12-10T18:20:00Z", { inUseRevisionId: "rev_fuoco_04_2" }),
      piece("05", "Mozzarella del mattino", "rendering", 1, "2026-12-11T12:05:00Z"),
      piece("06", "Domenica in pizzeria", "ready", 3, "2026-12-09T17:00:00Z", { pendingUseRevisionId: "rev_fuoco_06_3" }),
      piece("07", "La pala e il fuoco", "ready", 2, "2026-12-08T10:00:00Z", { inUseRevisionId: "rev_fuoco_07_2" }),
      piece("08", "Basilico appena colto", "ready", 1, "2026-12-05T19:30:00Z", { inUseRevisionId: "rev_fuoco_08_1" }),
    ],
    jobs: [job,
      { jobId: "job_fuoco_02", type: "analyze", status: "analyzing", progress: 0.35, label: "Analizando 9 tomas nuevas." },
      { jobId: "job_fuoco_03", type: "render_final", status: "queued", progress: 0 }],
    rules,
    calendar: [
      { date: day(-2), contentId: "cnt_fuoco_08", platform: "Instagram", status: "published" },
      { date: day(1), contentId: "cnt_fuoco_07", platform: "Instagram", status: "confirmed" },
      { date: day(2), contentId: "cnt_fuoco_06", platform: "TikTok", status: "proposed" },
      { date: day(4), contentId: card.contentId, platform: "Instagram", status: "proposed" },
      { date: day(6), contentId: "cnt_fuoco_archivo", platform: "Facebook", status: "proposed" },
      { date: day(9), contentId: "cnt_fuoco_03", platform: "Instagram", status: "proposed" },
      { date: day(12), contentId: "cnt_fuoco_05", platform: "TikTok", status: "proposed" },
    ],
  };
}

/** What the core projects for the example business today: no material yet and its onboarding rules. */
export const realSnapshot = {
  business: { id: "biz_01M9HQREN1GJXM6N4VYRP7N9XB", name: "Pizzeria Fuoco Lento", isExample: true },
  inventory: { videos: 0, photos: 0, analyzed: 0, totalMinutes: 0 },
  contents: [],
  jobs: [],
  rules: [
    "El pizzaiolo debe aparecer con la cara reconocible y hablando durante buena parte del vídeo; los planos de producto solo apoyan lo que explica.",
    "Subtítulos en italiano abajo, grandes, con la palabra activa en rojo; deben terminar antes del cierre.",
    "Gancho en los 3 primeros segundos con una acción clara (masa, horno, ingrediente).",
    "Nada de zooms digitales grandes ni cortes rápidos sin motivo: ritmo natural y sonido de cocina real.",
    "Nunca cortar una frase del pizzaiolo a medias.",
  ].map((text, index) => ({ id: "rul_fuoco_onboarding_0" + (index + 1), text, source: "onboarding" })),
  calendar: [],
  updatedAt: "2026-12-11T19:58:00Z",
};

export const website = {
  businessId: snapshot.business.id, jobId: "job_site", createdAt: snapshot.updatedAt,
  status: "completed", localPath: "workspace/website/dist/index.html", sizeBytes: 430_000,
};

export const scenarios = {
  "sin-snapshot": "Sin estado del negocio",
  cargando: "Cargando",
  "sin-contenidos": "Negocio sin contenidos",
  inventario: "Inventario sin miniaturas",
  miniaturas: "Inventario con miniaturas",
  contenido: "Lista de contenido",
  revision: "Versión lista",
  "en-uso": "Versión en uso",
  preparando: "Preparando alta calidad",
  "trabajo-fallido": "Trabajo fallido",
  pendiente: "Decisión pendiente",
  cola: "Cola de decisiones",
  "no-aplicada": "Decisión no aplicada",
  reglas: "Reglas activas y desactivadas",
  "error-video": "Error de vídeo con fotogramas",
  calendario: "Calendario",
  web: "Sitio web listo",
  "error-almacenamiento": "Fallo de almacenamiento",
  "dashboard-datos": "Dashboard con datos",
  "dashboard-real": "Dashboard del negocio real",
};
