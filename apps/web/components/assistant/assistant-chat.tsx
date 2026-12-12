"use client";

import { useChat } from "@ai-sdk/react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowUpRight, Check, Copy, ListChecks, RotateCcw, Send, Sparkles, Square } from "lucide-react";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { cn } from "@/lib/utils";
import { ChatMarkdown } from "./chat-markdown";
import { chatTransport, confirmChatProposal, fetchChatStatus, readChatHistory, saveChatHistory, type ChatMessage, type ChatStatus, type Proposal } from "./chat-client.ts";

const questions = {
  rules: "Resume las reglas activas",
  calendar: "Propón el calendario de la semana",
  analytics: "¿Qué reel funcionó mejor?",
  studio: "¿Qué pieza está lista?",
  overview: "¿Qué necesita mi atención hoy?",
  product: "¿Cómo funciona Marketing OS?",
};

function suggestions(pathname: string) {
  const section = pathname.split("/")[2];
  const contextual = section === "rules" ? questions.rules : section === "calendar" ? questions.calendar
    : section === "analytics" ? questions.analytics : section === "studio" ? questions.studio : questions.overview;
  return Array.from(new Set([contextual, questions.rules, questions.calendar, questions.analytics])).slice(0, 3);
}

const proposalTitles = {
  add_rule: "Crear regla",
  request_changes: "Registrar cambios",
  add_calendar_entry: "Añadir al calendario",
};

function ProposalCard({ proposal, streaming, onConfirmed }: { proposal: Proposal; streaming: boolean; onConfirmed: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  async function confirm() {
    if (busy.current || proposal.confirmed) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await confirmChatProposal(proposal);
      onConfirmed();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "No se pudo confirmar la propuesta.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <div className="flex flex-col items-start gap-2 rounded-xl border bg-background p-3">
      <div className="flex items-center gap-2 font-semibold">
        <ListChecks className="size-4 text-primary" aria-hidden="true" />
        {proposalTitles[proposal.kind]}
      </div>
      <p className="whitespace-pre-line wrap-anywhere text-muted-foreground">{proposal.description}</p>
      {proposal.confirmed ? (
        <p role="status" className="flex gap-2 font-medium">
          <Check aria-hidden="true" className="size-4 text-success" />
          {proposal.demo ? "Confirmada en el ensayo" : "Cambio aplicado"}
        </p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{proposal.demo ? "Ensayo. Los datos de ejemplo son compartidos y de solo lectura." : "El cambio se aplica cuando confirmes."}</p>
          <Button size="sm" type="button" disabled={pending || streaming} onClick={() => void confirm()}>
            {pending ? "Confirmando…" : "Confirmar propuesta"}
          </Button>
        </>
      )}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    </div>
  );
}

const Message = memo(function Message({ message, streaming, onCopy, onConfirmed, onRegenerate }: {
  message: ChatMessage;
  streaming: boolean;
  onCopy: (text: string) => void;
  onConfirmed: (messageId: string, proposalId: string | undefined) => void;
  onRegenerate?: () => void;
}) {
  const isUser = message.role === "user";
  const text = message.parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n\n");
  const proposals = message.parts.filter((part) => part.type === "data-proposal");
  const reviews = message.parts.filter((part) => part.type === "data-review");
  if (!text && !proposals.length && !reviews.length) return null;
  return (
    <article aria-label={isUser ? "Mensaje tuyo" : "Respuesta del asistente"} className={cn("flex min-w-0 flex-col gap-2", isUser && "items-end")}>
      <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
        {isUser ? "Tú" : <><Sparkles className="size-3.5 text-primary" aria-hidden="true" /> Asistente</>}
      </div>
      <div className={cn("flex min-w-0 max-w-full flex-col gap-3 text-sm leading-relaxed", isUser && "max-w-[90%] rounded-xl rounded-tr-sm bg-secondary px-3 py-2")}>
        {text && (isUser
          ? <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>
          : <ChatMarkdown onCopy={onCopy}>{text}</ChatMarkdown>)}
        {proposals.map(({ data, id }) => <ProposalCard key={id ?? data.token} proposal={data} streaming={streaming} onConfirmed={() => onConfirmed(message.id, id)} />)}
        {reviews.map(({ data, id }) => (
          <div key={id ?? data.revisionId} className="flex flex-col items-start gap-2 rounded-xl border p-3">
            <p className="font-semibold">{data.title}</p>
            <Button asChild size="sm" variant="outline"><Link href={`/app/studio/${data.contentId}?rev=${data.revisionId}`}>
              Ver versión en Estudio <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
            </Link></Button>
          </div>
        ))}
      </div>
      {onRegenerate ? (
        <div className="flex flex-wrap gap-1">
          {text ? <Button type="button" variant="ghost" size="icon-sm" aria-label="Copiar respuesta" title="Copiar respuesta" onClick={() => onCopy(text)}><Copy aria-hidden="true" /></Button> : null}
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Regenerar respuesta" title="Regenerar respuesta" onClick={onRegenerate}><RotateCcw aria-hidden="true" /></Button>
        </div>
      ) : !isUser && text ? (
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Copiar respuesta" title="Copiar respuesta" onClick={() => onCopy(text)}><Copy aria-hidden="true" /></Button>
      ) : null}
    </article>
  );
});

function JumpToLatest() {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();
  return isAtBottom ? null : (
    <Button className="absolute inset-x-0 bottom-2 mx-auto w-fit rounded-full" variant="outline" type="button" size="sm" onClick={() => void scrollToBottom({ animation: "instant" })}>
      <ArrowDown aria-hidden="true" data-icon="inline-start" /> Ir al último mensaje
    </Button>
  );
}

function useAssistantStatus() {
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetchChatStatus(controller.signal).then((result) => {
      setStatus(result);
      setFailed(false);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);
  return { status, failed, retry: () => setAttempt((value) => value + 1) };
}

const subscribe = () => () => {};

export function AssistantChat({ variant, pathname, headingId, actions }: {
  variant: "page" | "drawer"; pathname: string; headingId: string; actions?: ReactNode;
}) {
  const { activeBusinessId, activeBundle, isMock, userEmail, authenticated, authChecked, refreshAll } = useWorkspace();
  const business = activeBundle?.business;
  const demo = !activeBusinessId || !authenticated || isMock;
  const businessId = demo ? undefined : activeBusinessId;
  const businessName = demo ? "Pizzeria Fuoco Lento" : business?.name ?? "Negocio activo";
  const historyKey = "mos.assistant.v1:" + (demo ? "fuoco-lento-demo" : `${userEmail ?? "cuenta"}:${businessId}`);
  const { status, failed, retry } = useAssistantStatus();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  // On /app/chat this is the page title; in the drawer it sits under the host page's h1.
  const Heading = variant === "page" ? "h1" : "h2";
  return (
    <section aria-labelledby={headingId} data-chat-page={variant === "page" || undefined} className={cn(
      "flex min-w-0 flex-col overflow-hidden bg-background text-foreground",
      // The page variant fills the flex column its host gives it. The message list scrolls; when the fixed
      // rows plus the list's minimum height do not fit, the section grows and the page scrolls too.
      variant === "page" ? "min-h-0 flex-1" : "h-full",
    )}>
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-2 border-b px-4 py-4 sm:px-5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
            <Sparkles aria-hidden="true" className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            <Heading id={headingId} className="text-base leading-tight font-semibold">Asistente del proyecto</Heading>
            <Badge variant={status?.available ? "secondary" : "outline"} className="h-auto max-w-full whitespace-normal text-left">
              {status?.available ? <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" /> : null}
              {status ? `Prueba ${status.label} · ${status.available ? "API habilitada" : "API no configurada"}`
                : failed ? "Estado de API no disponible" : "Consultando MiniMax…"}
            </Badge>
          </div>
        </div>
        {actions}
      </header>

      <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2 sm:px-5">
        <p className="min-w-0 truncate text-xs text-muted-foreground"><strong className="font-semibold text-foreground">{businessName}</strong>{demo ? " · Demo" : ""}</p>
        {variant === "page" && authChecked && !authenticated ? (
          <Button asChild size="xs" variant="ghost"><Link href="/auth/login"><ArrowLeft aria-hidden="true" /> Iniciar sesión</Link></Button>
        ) : null}
      </div>

      {mounted ? <ChatSession key={historyKey} {...{
        historyKey, businessId: businessId ?? undefined, businessName, pathname, status, failed, retry, refreshAll,
        variant,
      }} /> : <div className="flex-1" />}
    </section>
  );
}

function ChatSession({ historyKey, businessId, businessName, pathname, status: service, failed, retry, refreshAll, variant }: {
  historyKey: string; businessId?: string; businessName: string; pathname: string;
  status: ChatStatus | null; failed: boolean; retry: () => void; refreshAll: () => Promise<void>; variant: "page" | "drawer";
}) {
  const maxInput = service?.maxInputChars ?? 4000;
  const transport = useMemo(() => chatTransport(businessId, maxInput), [businessId, maxInput]);
  const [initialMessages] = useState(() => readChatHistory(historyKey));
  const { messages, setMessages, sendMessage, regenerate, stop, status, error, clearError } = useChat({
    id: historyKey, messages: initialMessages, transport, experimental_throttle: 50,
  });
  const [draft, setDraft] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [lastSent, setLastSent] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false);
  const composerId = useId();
  const streaming = status === "submitted" || status === "streaming";

  useEffect(() => () => { void stop(); }, [stop]);
  useEffect(() => {
    if (!streaming) saveChatHistory(historyKey, messages);
  }, [historyKey, messages, streaming]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || content.length > maxInput || streaming || busy.current || !service?.available) return;
    busy.current = true;
    clearError();
    setAnnouncement("");
    setLastSent(content);
    setDraft("");
    inputRef.current?.focus();
    try {
      await sendMessage({ text: content });
    } finally {
      busy.current = false;
    }
  }

  const copy = useCallback((text: string) => {
    if (!navigator.clipboard) {
      setAnnouncement("Puedes seleccionar el texto para copiarlo.");
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => setAnnouncement("Copiado al portapapeles."),
      () => setAnnouncement("No se pudo copiar. Puedes seleccionar el texto para copiarlo."),
    );
  }, []);

  const onConfirmed = useCallback((messageId: string, proposalId: string | undefined) => {
    setMessages((items) => items.map((item) => item.id === messageId ? {
      ...item, parts: item.parts.map((part) => part.type === "data-proposal" && part.id === proposalId
        ? { ...part, data: { ...part.data, confirmed: true } } : part),
    } : item));
    if (businessId) void refreshAll();
  }, [businessId, refreshAll, setMessages]);

  const last = messages.at(-1);
  const hasAnswer = last?.role === "assistant" && last.parts.some((part) => part.type === "text" && part.text.length > 0);
  const live = streaming ? "MiniMax está respondiendo." : hasAnswer ? "Respuesta disponible." : "";
  return (
    <>
      {/* The scroller is absolute so the message history never counts towards the height of the page.
          Only the drawer contains overscroll: on a short viewport the chat page has to scroll on past the list. */}
      <StickToBottom className={cn("relative flex-1", variant === "page" ? "min-h-24" : "min-h-0")} initial="instant" resize="instant">
        <StickToBottom.Content scrollClassName={cn("absolute inset-0", variant === "drawer" && "overscroll-contain")} className="mx-auto flex min-h-full w-full max-w-[46rem] flex-col gap-5 px-4 py-5 sm:px-5">
          {messages.length ? (
            <div aria-label="Conversación" role="log" aria-live="off" className="flex min-w-0 flex-col gap-6">
              {messages.map((message, index) => (
                <Message key={message.id} message={message} streaming={streaming} onCopy={copy} onConfirmed={onConfirmed}
                  onRegenerate={!streaming && service?.available && index === messages.length - 1 && message.role === "assistant"
                    && !message.parts.some((part) => part.type === "data-proposal" && part.data.confirmed)
                    ? () => { setAnnouncement(""); void regenerate(); } : undefined} />
              ))}
              {streaming && !hasAnswer ? <p className="text-sm text-muted-foreground">Consultando el proyecto…</p> : null}
            </div>
          ) : (
            <div className="my-auto flex flex-col gap-5 py-5">
              <div className="flex flex-col gap-2">
                <h2 className="max-w-[20ch] text-xl leading-tight font-semibold tracking-tight">¿Qué quieres explorar?</h2>
                <p className="max-w-[42ch] text-sm leading-relaxed text-muted-foreground">Consulta las piezas, reglas y calendario de {businessName}.</p>
              </div>
              <div aria-label="Preguntas sugeridas" className="flex flex-col items-start gap-2">
                {suggestions(pathname).map((question) => (
                  <Button key={question} type="button" variant="outline" className="h-auto min-h-9 max-w-full justify-between whitespace-normal text-left" disabled={!service?.available} onClick={() => void send(question)}>
                    {question}<ArrowUpRight aria-hidden="true" data-icon="inline-end" />
                  </Button>
                ))}
              </div>
            </div>
          )}
        </StickToBottom.Content>
        {messages.length ? <JumpToLatest /> : null}
      </StickToBottom>

      <footer className="shrink-0 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="mx-auto flex max-w-[46rem] flex-col gap-2">
          <div className="sr-only" aria-live="polite" aria-atomic="true">{announcement || live}</div>
          {error || failed || service?.available === false ? (
            <Alert variant="destructive" className="flex flex-wrap items-center gap-2 py-2">
              <AlertDescription className="flex-1 text-destructive">
                {error?.message ?? (failed ? "No se pudo consultar la API de MiniMax." : "La API de MiniMax se activa desde el servidor.")}
              </AlertDescription>
              {error && lastSent ? <Button type="button" variant="outline" size="xs" onClick={() => { setDraft(lastSent); clearError(); inputRef.current?.focus(); }}>Recuperar mensaje</Button> : null}
              {failed || service?.available === false ? <Button type="button" variant="outline" size="xs" onClick={retry}>Comprobar</Button> : null}
            </Alert>
          ) : null}
          <form onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
            <div className="flex items-end gap-2 rounded-xl border border-input bg-card p-1.5 focus-within:ring-2 focus-within:ring-ring/40">
              <Field className="min-w-0 flex-1">
                <FieldLabel htmlFor={composerId} className="sr-only">Escribe un mensaje</FieldLabel>
                <Textarea id={composerId} ref={inputRef} data-assistant-composer rows={1}
                  maxLength={maxInput} value={draft} placeholder="Escribe un mensaje…"
                  className="field-sizing-content min-h-9 max-h-36 resize-none border-0 bg-transparent py-2 shadow-none focus-visible:ring-0"
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void send(draft);
                    }
                  }} />
              </Field>
              {streaming
                ? <Button type="button" className="size-9" size="icon" aria-label="Detener respuesta" title="Detener respuesta" onClick={() => void stop()}><Square aria-hidden="true" /></Button>
                : <Button type="submit" className="size-9" size="icon" aria-label="Enviar" title="Enviar" disabled={!draft.trim() || !service?.available}><Send aria-hidden="true" /></Button>}
            </div>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <Button type="button" variant="ghost" size="xs" className="-ml-2" disabled={!service?.available || streaming} onClick={() => void send(questions.product)}>
              Sobre Marketing OS <ArrowUpRight aria-hidden="true" />
            </Button>
            <span className="hidden text-[11px] text-muted-foreground sm:inline">Mayús + Intro para un salto de línea</span>
          </div>
        </div>
      </footer>
    </>
  );
}
