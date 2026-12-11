import { DefaultChatTransport, type UIMessage } from "ai";
import { ContentId, RevisionId } from "@mos/schemas";
import { z } from "zod";
import { api } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env";

const statusSchema = z.object({ available: z.boolean(), label: z.string(), maxInputChars: z.number().int().positive() });
const errorSchema = z.object({ error: z.object({ message: z.string() }) });
export const proposalSchema = z.object({
  kind: z.enum(["add_rule", "request_changes", "add_calendar_entry"]),
  description: z.string(),
  token: z.string(),
  demo: z.boolean(),
  confirmed: z.boolean().optional(),
});
export type Proposal = z.infer<typeof proposalSchema>;
const reviewSchema = z.object({
  contentId: ContentId, revisionId: RevisionId, title: z.string(), status: z.literal("awaiting_confirmation"),
});
export type ChatMessage = UIMessage<unknown, { proposal: Proposal; review: z.infer<typeof reviewSchema> }>;
export type ChatStatus = z.infer<typeof statusSchema>;

const chatUrl = () => getApiBaseUrl() + "/v1/chat";

export async function fetchChatStatus(signal: AbortSignal) {
  const response = await fetch(chatUrl() + "/status", { signal, cache: "no-store" });
  if (!response.ok) throw new Error("No se pudo consultar el estado de MiniMax.");
  return statusSchema.parse(await response.json());
}

async function chatError(response: Response) {
  const result = errorSchema.safeParse(await response.json().catch(() => undefined));
  return result.success ? result.data.error.message : "No se pudo conectar con el asistente. Inténtalo de nuevo.";
}

export function chatTransport(businessId: string | undefined, maxInputChars: number) {
  return new DefaultChatTransport<ChatMessage>({
    api: chatUrl(),
    headers: () => api.getAuthHeaders(),
    prepareSendMessagesRequest: ({ messages }) => {
      const history = [];
      let remaining = maxInputChars * 6;
      for (const { role, parts } of messages.slice(-24).reverse()) {
        const text = parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n").trim();
        if (!text || role === "system") continue;
        if (text.length > remaining) break;
        remaining -= text.length;
        history.unshift({ role, parts: [{ type: "text", text }] });
      }
      while (history[0]?.role === "assistant") history.shift();
      return { body: { businessId, messages: history } };
    },
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (!response.ok) throw new Error(await chatError(response));
      return response;
    },
  });
}

export async function confirmChatProposal(proposal: Proposal) {
  const response = await fetch(chatUrl() + "/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(proposal.demo ? {} : await api.getAuthHeaders()) },
    body: JSON.stringify({ token: proposal.token, demo: proposal.demo }),
  });
  if (!response.ok) throw new Error(await chatError(response));
}

const storedHistory = z.array(z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  parts: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("data-proposal"), id: z.string().optional(), data: proposalSchema }),
    z.object({ type: z.literal("data-review"), id: z.string().optional(), data: reviewSchema }),
  ])),
}));

export function readChatHistory(key: string): ChatMessage[] {
  try {
    return storedHistory.parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
  } catch {
    return [];
  }
}

export function saveChatHistory(key: string, messages: ChatMessage[]) {
  try {
    localStorage.setItem(key, JSON.stringify(messages.slice(-48).flatMap(({ id, role, parts }) => {
      const historyParts = parts.filter(({ type }) => type === "text" || type === "data-proposal" || type === "data-review");
      return role !== "system" && historyParts.length ? [{ id, role, parts: historyParts }] : [];
    })));
  } catch {
    // The conversation still works when browser storage is unavailable or full.
  }
}
