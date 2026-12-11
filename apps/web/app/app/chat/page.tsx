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
  MessageSquareText,
  Send,
  Sparkles,
  Square,
  Wrench,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  EmptyStateCard,
  LoadingSkeleton,
  PageHeader,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { DEMO_IDS } from "@/lib/mock-data";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const TOOL_LABELS: Record<string, string> = {
  list_style_rules: "Reglas editoriales activas",
  get_job_status: "Estado de trabajo",
  inspect_campaign_status: "Estado de campaña",
  approve: "Confirmación de aprobación",
};

function getSuggestions(businessName: string): string[] {
  return [
    `¿Cómo va la campaña de ${businessName}?`,
    "¿Qué reglas editoriales están activas ahora?",
    "¿Cuál es el estado del render final?",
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
  const result =
    output && typeof output === "object"
      ? (output as Record<string, unknown>)
      : undefined;
  const approvalContent = ContentId.safeParse(result?.contentId);
  const approvalRevision = RevisionId.safeParse(result?.revisionId);
  const approvalLink =
    toolName === "approve" &&
    result?.status === "awaiting_confirmation" &&
    approvalContent.success &&
    approvalRevision.success
      ? `/app/studio/${approvalContent.data}?rev=${approvalRevision.data}`
      : undefined;
  const pending = Boolean(approvalLink) || result?.pending === true;

  const summary =
    typeof result?.message === "string" && pending
      ? result.message
      : output &&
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
    <div className="my-2 rounded-lg border border-border bg-background p-3 text-xs flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <Wrench aria-hidden="true" className="size-3.5 text-primary" />
          <span>{TOOL_LABELS[toolName] ?? toolName}</span>
        </span>
        <ToneBadge
          tone={isErr ? "destructive" : pending ? "warning" : isDone ? "success" : "warning"}
          dot
        >
          {isErr ? "Error" : pending ? "Pendiente" : isDone ? "Completado" : "Ejecutando"}
        </ToneBadge>
      </div>

      {summary ? (
        <p className="text-muted-foreground leading-relaxed text-pretty">{summary}</p>
      ) : null}

      {refs.contentId || refs.jobId || refs.ruleId ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {refs.contentId ? (
            <Button variant="outline" size="sm" asChild className="h-7 px-2.5 text-xs">
              <Link href={approvalLink ?? `/app/studio/${refs.contentId}`}>
                <Clapperboard aria-hidden="true" data-icon="inline-start" />
                {approvalLink ? "Revisar y aprobar" : "Abrir pieza en Studio"}
                <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
              </Link>
            </Button>
          ) : null}
          {refs.jobId ? (
            <Button variant="outline" size="sm" asChild className="h-7 px-2.5 text-xs">
              <Link href="/app">
                Ver trabajo en Panel
                <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
              </Link>
            </Button>
          ) : null}
          {refs.ruleId ? (
            <Button variant="outline" size="sm" asChild className="h-7 px-2.5 text-xs">
              <Link href="/app/rules">
                <BookMarked aria-hidden="true" data-icon="inline-start" />
                Ver reglas
                <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ChatMessageRow({ message }: { message: UIMessage }) {
  const isUser = message.role === "user";

  return (
    <div
      className={cn(
        "flex items-start gap-3",
        isUser ? "flex-row-reverse" : "flex-row"
      )}
    >
      <Avatar className="size-8 shrink-0 mt-0.5">
        <AvatarFallback
          className={cn(
            "text-xs font-semibold",
            isUser
              ? "bg-foreground text-background"
              : "bg-primary/12 text-primary border border-primary/20"
          )}
        >
          {isUser ? "Tú" : "MO"}
        </AvatarFallback>
      </Avatar>

      <div
        className={cn(
          "flex flex-col gap-1 min-w-0 max-w-[88%] sm:max-w-[78%]",
          isUser ? "items-end" : "items-start"
        )}
      >
        <span className="text-[11px] font-medium text-muted-foreground px-1">
          {isUser ? "Tú" : "Agente Marketing OS"}
        </span>

        <div
          className={cn(
            "rounded-xl px-4 py-3 text-sm leading-relaxed",
            isUser
              ? "bg-foreground text-background"
              : "border border-border bg-secondary/45 text-foreground"
          )}
        >
          <div className="flex flex-col gap-1.5">
            {message.parts.map((part, idx) => {
              if (isTextUIPart(part)) {
                return (
                  <p key={idx} className="whitespace-pre-wrap text-pretty">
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
    </div>
  );
}

export default function ChatPage() {
  const { activeBusinessId, activeBundle, isMock, loading } = useWorkspace();
  if (!activeBundle || activeBusinessId !== activeBundle.business.id) {
    return loading ? (
      <LoadingSkeleton rows={3} />
    ) : (
      <EmptyStateCard
        icon={MessageSquareText}
        title="Selecciona un negocio"
        description="Elige un negocio en la barra lateral para iniciar una conversación con el agente."
      />
    );
  }
  if (isMock && activeBusinessId !== DEMO_IDS.business) {
    return (
      <EmptyStateCard
        icon={MessageSquareText}
        title="Chat de demostración"
        description="El chat de ejemplo está disponible en Pizzeria Fuoco Lento. Cambia al negocio de ejemplo o conecta la API real."
      />
    );
  }
  return (
    <BusinessChat
      key={activeBusinessId}
      businessId={activeBusinessId}
      businessName={activeBundle.business.name}
      isMock={isMock}
    />
  );
}

function BusinessChat({
  businessId,
  businessName,
  isMock,
}: {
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
    () =>
      new DefaultChatTransport({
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
    <div className="flex flex-col gap-5 h-[calc(100dvh-10.5rem)] min-h-[500px]">
      <PageHeader
        title="Chat con el agente"
        description={
          <>
            Conectado a <strong className="font-medium text-foreground">{businessName}</strong>.
            Las acciones del estudio aparecen como tarjetas enlazadas.
          </>
        }
        badge={isMock ? <ToneBadge tone="primary">Conversación de ejemplo</ToneBadge> : null}
      />

      {/* Chat workspace */}
      <Card className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-4 sm:p-6 flex flex-col gap-5">
            {messages.length === 0 ? (
              <div className="py-10 max-w-lg mx-auto text-center flex flex-col items-center gap-4">
                <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-secondary text-primary">
                  <Sparkles aria-hidden="true" className="size-5" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <p className="font-sans text-base font-semibold text-foreground">
                    ¿En qué trabajamos hoy?
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed text-pretty">
                    Pregúntame por el estado de tus campañas, pide nuevas propuestas a partir de tu inventario o consulta qué reglas activas aplican en tus vídeos.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {getSuggestions(businessName).map((prompt) => (
                    <Button
                      key={prompt}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleSend(prompt)}
                      className="h-auto whitespace-normal py-1.5 px-3 text-xs text-left"
                    >
                      {prompt}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => <ChatMessageRow key={msg.id} message={msg} />)
            )}

            {isStreaming ? (
              <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground pl-11">
                <span className="size-1.5 rounded-full bg-primary animate-pulse" />
                <span>El agente está respondiendo…</span>
              </div>
            ) : null}

            {error || sendFailed ? (
              <Alert variant="destructive" className="border-destructive/30 bg-destructive/5">
                <AlertCircle aria-hidden="true" />
                <AlertDescription className="flex flex-col gap-2.5 text-xs text-destructive">
                  <p>
                    No se pudo completar la respuesta. Si pediste un cambio, comprueba su estado antes de reenviar el mensaje.
                  </p>
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!lastSent || Boolean(draft.trim())}
                      onClick={() => {
                        setDraft(lastSent);
                        setSendFailed(false);
                        clearError();
                      }}
                    >
                      Recuperar mensaje
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            ) : null}

            <div ref={endRef} />
          </div>
        </ScrollArea>

        <Separator />

        {/* Fixed bottom composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="bg-background/80 p-3 sm:p-4 flex flex-col gap-2"
        >
          <div className="flex items-end gap-2.5">
            <Textarea
              aria-label="Escribe un mensaje para el agente"
              name="chatMessage"
              placeholder="Escribe una indicación, por ejemplo: «Prepara un reel corto con las tomas de horno»…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              className="min-h-10 max-h-36 resize-none bg-card py-2.5"
              rows={1}
            />
            {isStreaming ? (
              <Button
                type="button"
                variant="outline"
                className="h-10 shrink-0"
                onClick={() => void stop()}
              >
                <Square aria-hidden="true" data-icon="inline-start" />
                Detener
              </Button>
            ) : (
              <Button
                type="submit"
                className="h-10 shrink-0"
                disabled={!draft.trim()}
              >
                <Send aria-hidden="true" data-icon="inline-start" />
                Enviar
              </Button>
            )}
          </div>
          <p className="hidden sm:block text-[11px] text-muted-foreground">
            Pulsa <kbd className="font-mono text-foreground">Enter</kbd> para enviar ·{" "}
            <kbd className="font-mono text-foreground">Shift + Enter</kbd> para añadir un salto de línea
          </p>
        </form>
      </Card>
    </div>
  );
}
