export const card = {
  contentId: "cnt_fuoco_01",
  title: "Dal banco al forno",
  status: "in_review",
  revision: 2,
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
  revision: "Vídeo en revisión",
  aprobado: "Contenido aprobado",
  final: "Vídeo final",
  "trabajo-fallido": "Trabajo fallido",
  pendiente: "Decisión pendiente",
  cola: "Cola de decisiones",
  "no-aplicada": "Decisión no aplicada",
  reglas: "Reglas activas y desactivadas",
  "error-video": "Error de vídeo con fotogramas",
  calendario: "Calendario",
  web: "Sitio web listo",
  "error-almacenamiento": "Fallo de almacenamiento",
};
