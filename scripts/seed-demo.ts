// Creates the fictional demo business "Pizzeria Fuoco Lento" (sample data, real footage folder).
import { join } from "node:path";
import { Workspace } from "@mos/workspace";

const root = join(import.meta.dirname, "..", "workspaces");
const footage = process.argv[2] ?? "C:/Users/Aldea/Desktop/0112";

const ws = await Workspace.create(
  {
    business: {
      slug: "fuoco-lento",
      name: "Pizzeria Fuoco Lento",
      isExample: true,
      sector: "Pizzería napolitana con horno de leña",
      offering: "Pizza napolitana de masa madre con 24 h de fermentación, pizzas del mes de temporada, focaccia y encargos para eventos",
      audience: "Familias y grupos de amigos de la zona; reservas de cumpleaños y cenas de empresa",
      location: { city: "Borgo Lieto (ficticio)", region: "Lombardía", country: "Italia" },
      languages: { ui: "es", content: "it" },
      goals: ["Llenar las mesas de martes a jueves", "Más encargos para eventos y cumpleaños", "Dar a conocer la pizza del mes cada mes"],
      channels: ["instagram", "tiktok", "facebook", "website"],
      contact: { phone: "+39 000 000 0000 (ejemplo)", website: "fuocolento.example", social: { instagram: "@fuocolento.example" } },
      pending: ["contact.hours", "brand.logoPath"],
    },
    brand: {
      tone: "Cercano, artesano y con humor; el pizzaiolo habla como en su cocina",
      colors: ["#B3261E", "#F4E9D8", "#2E2A24"],
      fonts: { heading: "Fraunces", body: "Nunito", subtitles: "Nunito" },
      protagonists: [{ name: "El pizzaiolo", role: "Maestro pizzero y voz de la casa", mustAppear: true }],
    },
    preferences: {
      editing: {
        previewResolution: "720p",
        finalResolution: "1080p",
        defaultFormat: "9:16",
        fps: 30,
        colorProfile: "natural",
        dialogueLed: true,
        hookSeconds: 3,
        shotChangeSeconds: [2, 3],
        subtitles: { enabled: true, language: "it", position: "bottom", style: "karaoke", activeWordColor: "#E53935", font: "Nunito" },
        closingCard: { enabled: false, durationSec: 4 },
        music: { enabled: true, source: "epidemic", mood: "Instrumental italiana viva (trattoria, mandolina, acordeón); nada genérico", duckUnderVoiceDb: -14 },
      },
    },
    strategy: `# Estrategia · Pizzeria Fuoco Lento (ejemplo)

## Objetivos
1. Llenar mesas de martes a jueves.
2. Más encargos para eventos y cumpleaños.
3. Lanzar la pizza del mes cada mes.

## Pilares de contenido
- **El oficio**: el pizzaiolo explica la masa, el horno y los ingredientes, hablando a cámara.
- **La pizza del mes**: preparación completa, de la harina al plato.
- **Encargos y eventos**: pedidos especiales y bandejas para grupos.

## Ritmo
3–4 reels por semana en Instagram y TikTok; Facebook recibe los mismos con copy adaptado.

## Qué medir
Visitas a la web y clics en "Reservar" (Umami), alcance y guardados por reel (informes de cada red, con fuente y fecha).
`,
  },
  root,
);
for (const text of [
  "El pizzaiolo debe aparecer con la cara reconocible y hablando durante buena parte del vídeo; los planos de producto solo apoyan lo que explica.",
  "Subtítulos en italiano abajo, grandes, con la palabra activa en rojo; deben terminar antes del cierre.",
  "Gancho en los 3 primeros segundos con una acción clara (masa, horno, ingrediente).",
  "Nada de zooms digitales grandes ni cortes rápidos sin motivo: ritmo natural y sonido de cocina real.",
  "Nunca cortar una frase del pizzaiolo a medias.",
]) await ws.addRule({ text, scope: "video", source: { kind: "onboarding" } });
await ws.addSource(footage, "Lote cocina (material real)");
console.log(`Demo workspace at ${ws.dir}`);
