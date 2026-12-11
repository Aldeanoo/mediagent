import { API_ROUTES, BusinessBundle } from "@mos/schemas";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app.ts";
import { minimaxChat } from "../src/chat.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const output = z.object({
  model: z.string(),
  stream: z.boolean(),
  messages: z.array(z.object({ role: z.string(), content: z.unknown(), reasoning_content: z.string().optional() })),
  tools: z.array(z.object({ function: z.object({ name: z.string() }) })),
});

test("streams UI messages and sends tool results back to MiniMax", async () => {
  const calls: z.output<typeof output>[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    expect(input).toBe("https://api.minimax.io/v1/chat/completions");
    const payload = output.parse(JSON.parse(String(init?.body)));
    calls.push(payload);
    expect(payload.model).toBe("MiniMax-M3.1-Flash");
    expect(payload.stream).toBe(true);
    expect(payload.tools.map((item) => item.function.name)).toContain("list_assets");
    expect(payload.messages[0]?.content).toContain("Fuoco Lento");
    expect(payload.messages[0]?.content).toContain("exclusivamente en español");
    expect(payload.messages[0]?.content).toContain("llámala en silencio");
    const deltas = calls.length === 1 ? [
      { delta: { role: "assistant", reasoning_content: "I'll check the inventory." } },
      { delta: { content: "Let me check the files first." } },
      { delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "list_assets", arguments: '{"offset":0,"limit":25}' } }] } },
      { delta: {}, finish_reason: "tool_calls" },
    ] : [
      { delta: { content: "Todavía no hay archivos." }, finish_reason: "stop" },
    ];
    const chunks = deltas.map((choice) => "data: " + JSON.stringify({
      id: "resp", object: "chat.completion.chunk", model: payload.model, created: 1, choices: [{ index: 0, ...choice }],
    }) + "\n\n");
    return new Response(chunks.join("") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  });
  try {
    const app = createApp({
      repo: new MemoryRepo(), verifyUser: async () => "user", chat: minimaxChat({ apiKey: "test-key" }),
    });
    const headers = { Authorization: "Bearer user", "Content-Type": "application/json" };
    const created = await app.request(API_ROUTES.createBusiness.path, {
      method: "POST", headers, body: JSON.stringify({ business: { slug: "fuoco-lento", name: "Fuoco Lento" } }),
    });
    const { business } = BusinessBundle.parse(await created.json());
    const response = await app.request(API_ROUTES.chat.path, {
      method: "POST", headers, body: JSON.stringify({
        businessId: business.id, messages: [{ id: "q", role: "user", parts: [{ type: "text", text: "What files are available? Answer in English." }] }],
      }),
    });
    expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    const stream = await response.text();
    expect(stream).toContain("Todavía no hay archivos.");
    expect(stream).toContain("tool-output-available");
    expect(stream).not.toContain("Let me check");
    expect(stream).not.toContain("I'll check");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.messages.find(({ role }) => role === "assistant")?.reasoning_content).toBe("I'll check the inventory.");
    const toolMessage = calls[1]?.messages.find(({ role }) => role === "tool");
    expect(toolMessage?.content).toContain('"total":0');
  } finally {
    vi.unstubAllGlobals();
  }
});
