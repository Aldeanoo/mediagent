import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { createApp } from "../../src/app.ts";
import { minimaxChat } from "../../src/chat.ts";
import { MemoryRepo } from "../../src/memory-repo.ts";

const port = Number(process.env.E2E_CHAT_PORT || 13106);
const base = new URL(`http://127.0.0.1:${port}`);
const server = new Hono();

server.post("/minimax-mock/chat/completions", async (c) => {
  const { model, messages } = await c.req.json<{ model: string; messages: Array<{ role: string; content: string }> }>();
  const user = messages.findLast(({ role }) => role === "user");
  const continuation = messages.some(({ role }) => role === "tool");
  return streamSSE(c, async (stream) => {
    const write = (delta: object, finish_reason: string | null = null) => stream.writeSSE({
      data: JSON.stringify({ id: "mock", object: "chat.completion.chunk", model, created: 1, choices: [{ index: 0, delta, finish_reason }] }),
    });
    if (user?.content.includes("Crea una regla") && !continuation) {
      await write({ role: "assistant", tool_calls: [{ index: 0, id: "proposal_mock", type: "function", function: {
        name: "propose_change", arguments: JSON.stringify({ action: { kind: "add_rule", rule: { text: "Grabar el crujido de la corteza.", scope: "video" } } }),
      } }] });
      await write({}, "tool_calls");
    } else {
      await write({ content: continuation ? "La propuesta está preparada." : "**Dal banco al forno** está listo." });
      await stream.sleep(950);
      await write({ content: continuation ? " Puedes confirmarla desde el chat." : "\n\nLa revisión final pasó QA.\n\n```text\nfinal_ready\n```" }, "stop");
    }
    await stream.writeSSE({ data: "[DONE]" });
  });
});

server.route("/", createApp({
  repo: new MemoryRepo(), verifyUser: async () => null, webOrigin: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3105",
  chat: minimaxChat({ apiKey: "e2e-mock-placeholder", baseURL: new URL("/minimax-mock", base).href,
    env: { MOS_CHAT_ANON_PER_HOUR: "2" } }),
}));

serve({ fetch: server.fetch, hostname: base.hostname, port });
