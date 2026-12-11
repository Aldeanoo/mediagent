import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { isMockMode } from "@/lib/env";
import { DEMO_IDS } from "@/lib/mock-data";

export const dynamic = "force-dynamic";

interface ChatRequestPayload {
  businessId?: string;
  messages?: Array<{
    role?: string;
    parts?: Array<{ type?: string; text?: string }>;
    content?: string;
  }>;
}

function extractLastUserText(body: ChatRequestPayload): string {
  const list = body.messages ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const msg = list[i];
    if (msg?.role === "user") {
      if (Array.isArray(msg.parts)) {
        const text = msg.parts
          .filter((p) => p.type === "text" && typeof p.text === "string")
          .map((p) => p.text)
          .join(" ")
          .trim();
        if (text) return text;
      }
      if (typeof msg.content === "string" && msg.content.trim()) {
        return msg.content.trim();
      }
    }
  }
  return "";
}

export async function POST(req: Request) {
  if (!isMockMode()) {
    return Response.json(
      {
        error: {
          code: "mock_disabled",
          message: "El chat de demostración solo está disponible en modo mock (NEXT_PUBLIC_API_MOCK=1).",
        },
      },
      { status: 404 }
    );
  }

  let body: ChatRequestPayload = {};
  try {
    body = (await req.json()) as ChatRequestPayload;
  } catch {
    body = {};
  }

  if (body?.businessId !== DEMO_IDS.business || !Array.isArray(body.messages)) {
    return Response.json({ error: "El chat de ejemplo corresponde a Pizzeria Fuoco Lento." }, { status: 400 });
  }
  const userPrompt = extractLastUserText(body).toLowerCase();
  const businessId = body.businessId;

  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      const toolCallId = `call_${Date.now()}`;

      if (userPrompt.includes("regla") || userPrompt.includes("subt")) {
        writer.write({
          type: "tool-input-available",
          toolCallId,
          toolName: "list_style_rules",
          input: { businessId, activeOnly: true },
        });
        writer.write({
          type: "tool-output-available",
          toolCallId,
          output: {
            activeRules: 4,
            highlightedRuleId: DEMO_IDS.ruleLearned1,
            contentId: DEMO_IDS.contentOvenReel,
            summary:
              "Subtítulos karaoke en italiano siempre en tercio inferior (#B83823) aprendida desde revisión v1.",
          },
        });
      } else if (userPrompt.includes("render") || userPrompt.includes("final")) {
        writer.write({
          type: "tool-input-available",
          toolCallId,
          toolName: "get_job_status",
          input: { jobId: DEMO_IDS.jobRenderV2 },
        });
        writer.write({
          type: "tool-output-available",
          toolCallId,
          output: {
            jobId: DEMO_IDS.jobRenderV2,
            status: "review",
            contentId: DEMO_IDS.contentOvenReel,
            revisionId: DEMO_IDS.revOven2,
            label: "Vista previa 720p v2 lista para revisar y aprobar",
          },
        });
      } else {
        writer.write({
          type: "tool-input-available",
          toolCallId,
          toolName: "inspect_campaign_status",
          input: { businessId, campaignId: DEMO_IDS.campaignMain },
        });
        writer.write({
          type: "tool-output-available",
          toolCallId,
          output: {
            campaignId: DEMO_IDS.campaignMain,
            contentId: DEMO_IDS.contentOvenReel,
            jobId: DEMO_IDS.jobRenderV2,
            status: "in_review",
            readyForReview: "90 secondi a 480 gradi (v2)",
            approvedPendingFinal: "Impasto 72 ore — le mani nella farina",
          },
        });
      }

      const textId = `txt_${Date.now()}`;
      const reply = userPrompt.includes("regla") || userPrompt.includes("subt")
        ? "He revisado las 4 reglas activas de Pizzeria Fuoco Lento. La última se aprendió automáticamente de tu corrección en v1: los subtítulos karaoke en italiano siempre se colocan en el tercio inferior para dejar libre la pala del horno. Puedes activar o pausar cualquiera en Reglas del negocio."
        : userPrompt.includes("render") || userPrompt.includes("final")
          ? "La revisión v2 de «90 secondi a 480 gradi» ya está lista para aprobar con todos los controles QA en verde. En cuanto la apruebes podrás lanzar el render final desde los originales en 4K. Además, el reel «Impasto 72 ore» ya está aprobado y listo para su render final."
          : "En la captura de ejemplo de Pizzeria Fuoco Lento verás la revisión v2 de «90 secondi a 480 gradi» esperando tu aprobación, «Impasto 72 ore» listo para render final y la foto «Margherita DOP» ya terminada. Abre las tarjetas de arriba para ir directo a cada pieza o trabajo.";

      writer.write({ type: "text-start", id: textId });
      for (const chunk of reply.match(/.{1,24}/g) ?? [reply]) {
        writer.write({ type: "text-delta", id: textId, delta: chunk });
        await new Promise((r) => setTimeout(r, 14));
      }
      writer.write({ type: "text-end", id: textId });
    },
  });

  return createUIMessageStreamResponse({ stream });
}
