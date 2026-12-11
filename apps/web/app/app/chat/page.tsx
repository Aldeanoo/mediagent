"use client";

import * as React from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { ContentId, RevisionId } from "@mos/schemas";
import {
  DefaultChatTransport,
  getToolOrDynamicToolName,
  isTextUIPart,
  isToolUIPart,
  type UIMessage,
} from "ai";
import {
  AlertCircle,
  ArrowUpRight,
  BookMarked,
  Clapperboard,
  Send,
  Square,
  Wrench,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { DEMO_IDS } from "@/lib/mock-data";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

function getSuggestions(businessName: string): string[] {
  return [
    `¿Cómo van los contenidos y campañas de ${businessName}?`,
    "¿Qué reglas editoriales están activas ahora?",
    "¿Qué material tenemos disponible en el inventario?",
  ];
}

interface ExtractedRefs {
  contentId?: string;
  jobId?: string;
  ruleId?: string;
}

function extractEntityRefs(value: unknown): ExtractedRefs {
  const refs: ExtractedRefs = {};
  if (!value || typeof value !== "object") return refs;
  const serialized = JSON.stringify(value);
  const contentMatch = serialized.match(/cnt_[0-9A-HJKMNP-TV-Z]{26}/);
  const jobMatch = serialized.match(/job_[0-9A-HJKMNP-TV-Z]{26}/);
  const ruleMatch = serialized.match(/rul_[0-9A-HJKMNP-TV-Z]{26}/);
  if (contentMatch) refs.contentId = contentMatch[0];
  if (jobMatch) refs.jobId = jobMatch[0];
  if (ruleMatch) refs.ruleId = ruleMatch[0];
  return refs;
}

function ToolReferenceCard({
  toolName,
  state,
  input,
  output,
}: {
  toolName: string;
  state: string;
  input?: unknown;
  output?: unknown;
}) {
  const refs = {
    ...extractEntityRefs(input),
    ...extractEntityRefs(output),
  };

  const isDone = state === "output-available";
  const isErr = state === "output-error";
  const result = output && typeof output === "object" ? output as Record<string, unknown> : undefined;
  const approvalContent = ContentId.safeParse(result?.contentId);
  const approvalRevision = RevisionId.safeParse(result?.revisionId);
  const approvalLink = toolName === "approve" && result?.status === "awaiting_confirmation" && approvalContent.success && approvalRevision.success
    ? `/app/studio/${approvalContent.data}?rev=${approvalRevision.data}` : undefined;
  const pending = Boolean(approvalLink) || result?.pending === true;

  const summary = typeof result?.message === "string" && pending ? result.message :
    output &&
    typeof output === "object" &&
    "summary" in output &&
    typeof (output as Record<string, unknown>).summary === "string"
      ? String((output as Record<string, unknown>).summary)
      : output &&
          typeof output === "object" &&
          "label" in output &&
          typeof (output as Record<string, unknown>).label === "string"
        ? String((output as Record<string, unknown>).label)
        : output &&
            typeof output === "object" &&
            "total" in output &&
            typeof (output as Record<string, unknown>).total === "number"
          ? `${(output as Record<string, unknown>).total} elemento(s) encontrados`
          : null;

  return (
    <div className="my-2 rounded-xl border border-border bg-canvas p-3.5 text-xs space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <Wrench className="h-3.5 w-3.5 text-accent" />
          <code className="font-mono">{toolName}</code>
        </span>
        <Badge variant={isErr ? "error" : pending ? "warn" : isDone ? "ok" : "warn"}>
          {isErr ? "Error" : pending ? "Pendiente" : isDone ? "Completado" : "Ejecutando"}
        </Badge>
      </div>

      {summary ? <p className="text-ink-muted leading-relaxed">{summary}</p> : null}

      {refs.contentId || refs.jobId || refs.ruleId ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {refs.contentId ? (
            <Link
              href={approvalLink ?? `/app/studio/${refs.contentId}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 font-medium text-ink hover:border-accent hover:text-accent transition-colors"
            >
              <Clapperboard className="h-3.5 w-3.5 text-accent" />
              {approvalLink ? "Revisar y aprobar" : `Abrir pieza (${refs.contentId.slice(0, 12)}…)`}
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          ) : null}
          {refs.jobId ? (
            <Link
              href="/app"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 font-medium text-ink hover:border-accent hover:text-accent transition-colors"
            >
              Ver trabajo ({refs.jobId.slice(0, 12)}…)
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          ) : null}
          {refs.ruleId ? (
            <Link
              href="/app/rules"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 font-medium text-ink hover:border-accent hover:text-accent transition-colors"
            >
              <BookMarked className="h-3.5 w-3.5 text-accent" />
              Ver regla
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ChatMessageBubble({ message }: { message: UIMessage }) {
  const isUser = message.role === "user";

  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
          isUser
            ? "bg-ink text-canvas"
            : "border border-border bg-panel text-ink"
        )}
      >
        <p className={cn("mb-1 text-[11px] font-medium", isUser ? "text-canvas/70" : "text-ink-subtle")}>
          {isUser ? "Tú" : "Agente Marketing OS"}
        </p>

        <div className="space-y-1.5">
          {message.parts.map((part, idx) => {
            if (isTextUIPart(part)) {
              return (
                <p key={idx} className="whitespace-pre-wrap">
                  {part.text}
                </p>
              );
            }
            if (isToolUIPart(part)) {
              const name = getToolOrDynamicToolName(part);
              return (
                <ToolReferenceCard
                  key={part.toolCallId ?? idx}
                  toolName={name}
                  state={part.state}
                  input={"input" in part ? part.input : undefined}
                  output={"output" in part ? part.output : undefined}
                />
              );
            }
            return null;
          })}
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  const { activeBusinessId, activeBundle, isMock, loading } = useWorkspace();
  if (!activeBundle || activeBusinessId !== activeBundle.business.id) {
    return <p className="text-sm text-ink-muted">
      {loading ? "Cargando el negocio…" : "Selecciona un negocio para chatear con el agente."}
    </p>;
  }
  if (isMock && activeBusinessId !== DEMO_IDS.business) {
    return <p className="text-sm text-ink-muted">El chat de ejemplo está disponible en Pizzeria Fuoco Lento.</p>;
  }
  return <BusinessChat key={activeBusinessId} businessId={activeBusinessId} businessName={activeBundle.business.name} isMock={isMock} />;
}

function BusinessChat({ businessId, businessName, isMock }: {
  businessId: string;
  businessName: string;
  isMock: boolean;
}) {
  const { refreshAll } = useWorkspace();
  const [draft, setDraft] = React.useState("");
  const [sendFailed, setSendFailed] = React.useState(false);
  const endRef = React.useRef<HTMLDivElement>(null);
  const mounted = React.useRef(false);
  const sending = React.useRef(false);
  const [lastSent, setLastSent] = React.useState("");
  const transport = React.useMemo(
    () => new DefaultChatTransport({
      api: api.chatEndpoint,
      body: { businessId },
      headers: async () => api.getAuthHeaders(),
    }),
    [businessId]
  );

  const { messages, sendMessage, status, stop, error, clearError } = useChat({
    id: `chat-${businessId}`,
    transport,
    onFinish: ({ message, isAbort }) => {
      if (mounted.current && !isAbort && !isMock && message.parts.some(isToolUIPart)) {
        void refreshAll();
      }
    },
  });
  const isStreaming = status === "submitted" || status === "streaming";

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void stop();
    };
  }, [stop]);

  React.useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (textToSend?: string) => {
    const content = (textToSend ?? draft).trim();
    if (!content || sending.current || isStreaming) return;
    sending.current = true;
    setLastSent(content);
    setSendFailed(false);
    clearError();
    setDraft("");
    try {
      await sendMessage({ text: content });
    } catch {
      if (mounted.current) setSendFailed(true);
    } finally {
      sending.current = false;
    }
  };

  return (
    <div className="flex flex-col gap-4 h-[calc(100dvh-10rem)] min-h-[520px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-ink">
            Chat con el agente
          </h1>
          <p className="text-sm text-ink-muted">
            Conversación conectada a{" "}
            <strong className="font-medium text-ink">{businessName}</strong>.
            Las llamadas a herramientas y trabajos aparecen como tarjetas enlazadas.
          </p>
        </div>
        {isMock ? (
          <Badge variant="accent">Conversación de ejemplo</Badge>
        ) : null}
      </div>

      {/* Message area */}
      <Card className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="py-8 max-w-lg mx-auto text-center space-y-4">
              <p className="font-display text-xl font-semibold text-ink">
                ¿En qué trabajamos hoy?
              </p>
              <p className="text-sm text-ink-muted leading-relaxed">
                Pregúntame por el estado de tus campañas, pide nuevas propuestas a partir de tu
                inventario o consulta qué reglas activas aplican en tus vídeos.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {getSuggestions(businessName).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="rounded-full border border-border bg-canvas px-3.5 py-1.5 text-xs font-medium text-ink hover:border-accent hover:text-accent transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => <ChatMessageBubble key={msg.id} message={msg} />)
          )}

          {error || sendFailed ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#ecc0c0] bg-error-soft p-3.5 text-xs text-error"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>No se pudo completar la respuesta. Si pediste un cambio, comprueba su estado antes de reenviar el mensaje.</p>
                <Button type="button" variant="outline" size="sm" disabled={!lastSent || Boolean(draft.trim())}
                  onClick={() => { setDraft(lastSent); setSendFailed(false); clearError(); }}>
                  Recuperar mensaje
                </Button>
              </div>
            </div>
          ) : null}

          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="border-t border-border bg-canvas p-3 sm:p-4 flex items-end gap-2.5"
        >
          <Textarea
            aria-label="Escribe un mensaje para el agente"
            placeholder="Escribe una indicación, por ejemplo: «Prepara un reel corto con los planos de masa madre»"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSend();
              }
            }}
            className="min-h-[48px] max-h-36 resize-none bg-panel"
            rows={1}
          />
          {isStreaming ? (
            <Button type="button" variant="outline" onClick={() => void stop()}>
              <Square className="h-4 w-4" />
              Detener
            </Button>
          ) : (
            <Button type="submit" variant="primary" disabled={!draft.trim()}>
              <Send className="h-4 w-4" />
              Enviar
            </Button>
          )}
        </form>
      </Card>
    </div>
  );
}
