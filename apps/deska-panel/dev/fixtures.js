export const card = {
  contentId: "cnt_fuoco_01",
  title: "Dal banco al forno",
  status: "in_review",
  revision: 2,
  videoFile: "media/spike.mp4",
  posterFile: "media/spike-01.jpg",
  caption: "Dal banco al forno, in cinque secondi. 🍕",
  qaSummary: "Muestra sintética. El encuadre vertical y el audio sirven para probar el reproductor.",
  updatedAt: "2026-12-11T12:15:00Z",
};

export const storyboardFiles = ["media/spike-01.jpg", "media/spike-02.jpg"];
export const job = {
  jobId: "job_fuoco_01", type: "render_preview", status: "processing", progress: 0.62,
  label: "Preparar previsualización",
};
export const snapshot = {
  business: { id: "biz_fuoco", name: "Pizzeria Fuoco Lento", isExample: true },
  inventory: { videos: 24, photos: 12, analyzed: 18, totalMinutes: 46.5 },
  contents: [card, {
    contentId: "cnt_fuoco_02", title: "L’impasto riposa", status: "draft",
    revision: 1, updatedAt: "2026-12-11T12:00:00Z",
  }],
  jobs: [job],
  rules: [{ id: "rul_fuoco_01", text: "Abrir con una acción visible en cocina.", source: "correction" }],
  calendar: [{ date: "2026-12-14", contentId: card.contentId, platform: "Instagram", status: "planned" }],
  updatedAt: "2026-12-11T12:15:00Z",
};
