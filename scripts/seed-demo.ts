// Creates the fictional demo business "Pizzeria Fuoco Lento" (sample data, real footage folder).
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { exists, Workspace } from "@mos/workspace";

const repositoryWorkspaces = join(import.meta.dirname, "..", "workspaces");
const root = resolve(process.env.MOS_WORKSPACES_DIR ?? repositoryWorkspaces);
const args = process.argv.slice(2);
const footage = resolve(args.find((arg) => arg !== "--approve-preview") ?? process.env.MOS_DEMO_FOOTAGE ?? "C:/Users/Aldea/Desktop/0112");
const existing = new Workspace("fuoco-lento", root);
const alreadySeeded = await exists(existing.p("business.json"));
if (alreadySeeded && !(await existing.business()).isExample) throw new Error("fuoco-lento ya existe como negocio real.");
const ws = alreadySeeded ? existing : await Workspace.create(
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
        closingCard: { enabled: true, durationSec: 4, assetPath: "brand/closing-card.png" },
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
const card = ws.p("brand", "closing-card.png");
if (!(await exists(card))) await copyFile(join(repositoryWorkspaces, "fuoco-lento", "brand", "closing-card.png"), card);
if (!alreadySeeded) {
  for (const text of [
    "El pizzaiolo debe aparecer con la cara reconocible y hablando durante buena parte del vídeo; los planos de producto solo apoyan lo que explica.",
    "Subtítulos en italiano abajo, grandes, con la palabra activa en rojo; deben terminar antes del cierre.",
    "Gancho en los 3 primeros segundos con una acción clara (masa, horno, ingrediente).",
    "Nada de zooms digitales grandes ni cortes rápidos sin motivo: ritmo natural y sonido de cocina real.",
    "Nunca cortar una frase del pizzaiolo a medias.",
  ]) await ws.addRule({ text, scope: "video", source: { kind: "onboarding" } });
}
await ws.addSource(footage, "Lote cocina (material real)");
console.log(`Espacio de la demo en ${ws.dir}`);

if (args.includes("--approve-preview")) {
  const child = spawn(process.execPath, ["--import", "tsx", join(import.meta.dirname, "e2e-demo.ts"), "approve"], {
    cwd: join(import.meta.dirname, ".."),
    env: { ...process.env, MOS_WORKSPACES_DIR: root, MOS_DEMO_FOOTAGE: footage },
    stdio: "inherit",
  });
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error("No se pudo generar y aprobar la nueva vista previa de la demo.");
}
