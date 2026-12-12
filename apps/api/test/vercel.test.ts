import { afterEach, describe, expect, test, vi } from "vitest";
import { GET, OPTIONS, POST } from "../api/index.ts";
import { createVercelHandler } from "../src/vercel.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Vercel serverless handler", () => {
  test("serves /v1/health via the exported GET handler", async () => {
    const response = await GET(new Request("https://api.example.vercel.app/v1/health"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  test("handles CORS preflight for configured MOS_WEB_ORIGIN and exposes streaming headers", async () => {
    const handler = createVercelHandler({
      NODE_ENV: "test",
      VERCEL: "1",
      MOS_WEB_ORIGIN: "https://marketing-os-demo.vercel.app/, https://preview.marketing-os.vercel.app",
    });

    const preflight = await handler(
      new Request("https://api.example.vercel.app/v1/chat", {
        method: "OPTIONS",
        headers: {
          Origin: "https://marketing-os-demo.vercel.app",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
      }),
    );

    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://marketing-os-demo.vercel.app");
    expect(preflight.headers.get("access-control-expose-headers")).toContain("x-vercel-ai-ui-message-stream");

    const localOptions = await OPTIONS(
      new Request("https://api.example.vercel.app/v1/health", {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:3000",
          "Access-Control-Request-Method": "GET",
        },
      }),
    );
    expect(localOptions.status).toBe(204);
    expect(localOptions.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
  });

  test("streams SSE events from /v1/onboarding/research via the exported POST handler", async () => {
    const response = await POST(
      new Request("https://api.example.vercel.app/v1/onboarding/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demo: true }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.body).toBeTruthy();

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value, { stream: true }));
    }
    const payload = chunks.join("");
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(payload).toContain("event: progress");
    expect(payload).toContain("event: result");
    expect(payload).toContain("La Fonda de Mario");
  });

  test("streams AI SDK UI message chunks from /v1/chat through the Vercel handler", async () => {
    const events = [
      { delta: { role: "assistant", content: "Hola desde " } },
      { delta: { content: "Vercel." }, finish_reason: "stop" },
    ].map((choice) => `data: ${JSON.stringify({
      id: "resp-1",
      object: "chat.completion.chunk",
      model: "MiniMax-M4",
      created: 1,
      choices: [{ index: 0, ...choice }],
    })}\n\n`);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      events.join("") + "data: [DONE]\n\n",
      { headers: { "Content-Type": "text/event-stream" } },
    )));

    const handler = createVercelHandler({
      NODE_ENV: "test",
      VERCEL: "1",
      MINIMAX_API_KEY: "test-minimax-key-not-a-secret-1234567890",
      MINIMAX_FUNCTION_TOOLS: "0",
    });

    const response = await handler(
      new Request("https://api.example.vercel.app/v1/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "203.0.113.42",
        },
        body: JSON.stringify({
          messages: [{ role: "user", parts: [{ type: "text", text: "Resumen breve" }] }],
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    const body = await response.text();
    expect(body).toContain("Hola desde ");
    expect(body).toContain("Vercel.");
  });

  test("rejects MOS_DEV_TOKEN in serverless mode", () => {
    expect(() => createVercelHandler({
      NODE_ENV: "test",
      VERCEL: "1",
      MOS_DEV_TOKEN: "0123456789abcdef0123456789abcdef",
    })).toThrow(/MOS_DEV_TOKEN/);
  });
});
