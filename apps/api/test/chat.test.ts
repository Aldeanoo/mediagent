import { API_ROUTES, BusinessBundle } from "@mos/schemas";
import { afterEach, expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { buildChatContext, createDemoChatData } from "../src/chat-context.ts";
import { chatLimits, createChatLimiter } from "../src/chat-limits.ts";
import { chatProposals } from "../src/chat-proposals.ts";
import { minimaxChat } from "../src/chat.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const credential = "test-provider-credential-for-redaction-only-1234567890-abcdefghij";
const demoRequest = { messages: [{ role: "user", parts: [{ type: "text", text: "¿Qué pieza está lista?" }] }] };
const headers = { Authorization: "Bearer user", "Content-Type": "application/json" };
const config = { apiKey: credential, env: {} };

function send(app: ReturnType<typeof createApp>, body: unknown, authorization?: string, path = API_ROUTES.chat.path as string) {
  return app.request(path, {
    method: "POST", headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
    body: JSON.stringify(body),
  });
}

function completion(...deltas: Array<{ delta: object; finish_reason?: string }>) {
  const events = deltas.map((choice) => "data: " + JSON.stringify({
    id: "response", object: "chat.completion.chunk", model: "MiniMax-M4", created: 1, choices: [{ index: 0, ...choice }],
  }) + "\n\n");
  return new Response(events.join("") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
}

function functionCall(name: string, args: object) {
  return completion(
    { delta: { role: "assistant", reasoning_content: "private reasoning" } },
    { delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } },
    { delta: {}, finish_reason: "tool_calls" },
  );
}

function setup(chat = minimaxChat(config)) {
  return createApp({ repo: new MemoryRepo(), verifyUser: async (token) => token === "user" ? "user" : null, chat });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("builds scoped context from the Fuoco Lento example, with rules, QA and real inventory descriptions", async () => {
  const { repo, actor, businessId } = await createDemoChatData();
  const { context } = await buildChatContext(repo, actor, businessId);
  expect(context.business.name).toBe("Pizzeria Fuoco Lento");
  expect(context.rules.items.flatMap(({ attachments }) => attachments).some(({ description }) => description.length > 10)).toBe(true);
  expect(context.contents.items).toContainEqual(expect.objectContaining({
    title: "Dal banco al forno", status: "ready", inUseRevisionId: expect.stringMatching(/^rev_/),
  }));
  expect(context.recentRevisions.some(({ finalQa }) => finalQa?.passed)).toBe(true);
  expect(context.calendar.total).toBeGreaterThan(0);
  expect(context.inventory.described).toBeGreaterThan(0);
  expect(JSON.stringify(context)).not.toMatch(/localPath|objectKey|originalPath/);
  expect(context.analytics).toBeNull();
  await expect(buildChatContext(repo, { kind: "user", userId: "stranger" }, businessId)).rejects.toMatchObject({ status: 404 });
});

test("calls the existing scoped search and keeps reasoning and tools off the browser stream", async () => {
  const upstream = vi.fn<typeof fetch>()
    .mockImplementationOnce(async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("MiniMax-M4");
      expect(body.stream).toBe(true);
      expect(body.reasoning_effort).toBe("low");
      expect(body.max_completion_tokens).toBeGreaterThan(0);
      expect(body.tools.map((item: { function: { name: string } }) => item.function.name)).toEqual([
        "get_business", "list_contents", "get_content", "list_rules", "get_calendar", "list_assets", "get_job_status", "search",
        "use_revision", "propose_change",
      ]);
      expect(body.messages[0].content).toContain("Sobre Marketing OS");
      return functionCall("search", { query: "Dal banco al forno" });
    })
    .mockImplementationOnce(async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body.messages.find((item: { role: string }) => item.role === "assistant").reasoning_content).toBe("private reasoning");
      expect(body.messages.find((item: { role: string }) => item.role === "tool").content).toContain("Dal banco al forno");
      return completion({ delta: { content: "La pieza está lista." }, finish_reason: "stop" });
    });
  vi.stubGlobal("fetch", upstream);
  const response = await send(setup(), demoRequest);
  const stream = await response.text();
  expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
  expect(stream).toContain("La pieza está lista.");
  expect(stream).not.toContain("private reasoning");
  expect(stream).not.toContain("tool-output");
  expect(upstream).toHaveBeenCalledTimes(2);
});

test("requires explicit confirmation and applies an authenticated proposal only once", async () => {
  const action = { kind: "add_rule", rule: { text: "Mantener el sonido ambiente.", scope: "video" } };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => functionCall("propose_change", { action }))
    .mockImplementationOnce(async () => completion({ delta: { content: "Revisa la propuesta." }, finish_reason: "stop" })));
  const app = setup();
  const created = await app.request(API_ROUTES.createBusiness.path, {
    method: "POST", headers, body: JSON.stringify({ business: { slug: "chat", name: "Prueba" } }),
  });
  const { business } = BusinessBundle.parse(await created.json());
  const getBundle = async () => BusinessBundle.parse(await (await app.request("/v1/businesses/" + business.id, { headers })).json());
  const response = await send(app, { ...demoRequest, businessId: business.id }, "Bearer user");
  const stream = await response.text();
  const line = stream.split("\n").find((value) => value.startsWith('data: {"type":"data-proposal"'));
  const { token, demo } = JSON.parse(line!.slice(6)).data;
  expect(demo).toBe(false);
  expect((await getBundle()).preferences.rules).toEqual([]);

  const confirm = "/v1/chat/confirm";
  expect((await send(app, { token }, undefined, confirm)).status).toBe(400);
  expect((await send(app, { token: token + "a" }, "Bearer user", confirm)).status).toBe(400);
  expect((await send(app, { token }, "Bearer user", confirm)).status).toBe(200);
  expect((await send(app, { token }, "Bearer user", confirm)).status).toBe(409);
  expect((await getBundle()).preferences.rules.map(({ text }) => text)).toEqual([action.rule.text]);
});

test("bounds quota by anonymous IP, signed-in identity, signed-in IP and total volume", () => {
  const config = chatLimits({
    MOS_CHAT_ANON_PER_HOUR: "1", MOS_CHAT_USER_PER_DAY: "1",
    MOS_CHAT_AUTH_IP_PER_DAY: "2", MOS_CHAT_GLOBAL_PER_HOUR: "4",
  });
  let now = 0;
  const allow = createChatLimiter(config, () => now);
  expect(allow("ip-a")).toBe(0);
  expect(allow("ip-a")).toBe(3600);
  expect(allow("ip-a", "user-a")).toBe(0);
  expect(allow("ip-b", "user-a")).toBe(86_400);
  expect(allow("ip-a", "user-b")).toBe(0);
  expect(allow("ip-a", "user-c")).toBe(86_400);
  expect(allow("ip-b")).toBe(0);
  expect(allow("ip-c")).toBe(3600);
  now = 3600_000;
  expect(allow("ip-a")).toBe(0);
  expect(allow("ip-a", "user-a")).toBe(82_800);
});

test("records feedback and calendar entries only when the corresponding proposal is confirmed", async () => {
  const { repo, actor, businessId } = await createDemoChatData();
  const { data: original } = await buildChatContext(repo, actor, businessId);
  const { id: contentId, currentRevisionId: revisionId } = original.contents[0]!;
  await repo.run(async (tx) => {
    const content = (await tx.get("content", contentId))!;
    const revision = (await tx.get("revision", revisionId!))!;
    await tx.put("content", content.id, businessId, { ...content.data, status: "ready" }, content.version);
    await tx.put("revision", revision.id, businessId, { ...revision.data, feedback: undefined }, revision.version);
  });
  const { data } = await buildChatContext(repo, actor, businessId);
  const proposals = chatProposals();
  const review = proposals.issue({ action: { kind: "request_changes", contentId,
    review: { revisionId: revisionId!, feedback: "Dejar una frase completa.", learnRule: false },
  } }, data, actor);
  const entry = { date: "2088-12-15T19:00:00.000Z", contentId, platform: "instagram", format: "reel" } as const;
  const calendar = proposals.issue({ action: { kind: "add_calendar_entry", entry } }, data, actor);
  expect(data.contents[0]?.status).toBe("ready");
  expect(data.calendar.entries).not.toContainEqual(expect.objectContaining(entry));

  await expect(proposals.confirm(review.token, repo, actor)).resolves.toMatchObject({ status: "applied", contentId });
  await expect(proposals.confirm(calendar.token, repo, actor)).resolves.toMatchObject({ status: "applied", contentId });
  await expect(proposals.confirm(calendar.token, repo, actor)).rejects.toMatchObject({ status: 409 });
  const { data: updated } = await buildChatContext(repo, actor, businessId);
  // Feedback never changes the content: the version in use stays in use.
  expect(updated.contents[0]).toMatchObject({ status: "ready", inUseRevisionId: original.contents[0]!.inUseRevisionId });
  expect(updated.revisions.find(({ id }) => id === revisionId)?.feedback).toBe("Dejar una frase completa.");
  expect(updated.calendar.entries).toContainEqual({ ...entry, status: "confirmed" });
});

test("keeps the credential out of status, split deltas, errors and logs", async () => {
  const logs = [vi.spyOn(console, "error").mockImplementation(() => {}), vi.spyOn(console, "warn").mockImplementation(() => {})];
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async (_input, options) => {
      expect(new Headers(options?.headers).get("authorization")).toBe("Bearer " + credential);
      const body = String(options?.body);
      expect(body).not.toContain(credential);
      return completion({ delta: { content: "Secreto " + credential.slice(0, 10) } },
        { delta: { content: credential.slice(10) + " fin" }, finish_reason: "stop" });
    })
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: credential } }), { status: 401 }));
  vi.stubGlobal("fetch", fetch);
  const app = setup(minimaxChat({ ...config, label: "MiniMax " + credential }));
  const status = await (await app.request("/v1/chat/status")).text();
  const streamed = await (await send(app, demoRequest)).text();
  const failed = await (await send(app, demoRequest)).text();
  expect(status).toContain('"available":true');
  expect(streamed).toContain("[redactado]");
  expect(failed).toContain("MiniMax no pudo completar");
  for (const value of [status, streamed, failed, ...logs.map((spy) => JSON.stringify(spy.mock.calls))]) {
    expect(value).not.toContain(credential);
    expect(value).not.toContain(credential.slice(0, 10));
  }
  expect((await (await setup(minimaxChat({ env: {} })).request("/v1/chat/status")).json())).toMatchObject({ available: false });
});

test("rejects oversized, repetitive and forged histories before charging a quota", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockImplementation(async () => completion({ delta: { content: "Listo" }, finish_reason: "stop" }));
  vi.stubGlobal("fetch", fetch);
  const app = setup(minimaxChat({ ...config, env: { MOS_CHAT_ANON_PER_HOUR: "1", MOS_CHAT_MAX_INPUT_CHARS: "100" } }));
  for (const parts of [[{ type: "text", text: "hola ".repeat(30) }], [{ type: "text", text: "x".repeat(98) }], [{ type: "tool-project", output: {} }]]) {
    expect((await send(app, { messages: [{ role: "user", parts }] })).status).toBe(400);
  }
  expect((await send(app, demoRequest, "Bearer invalid")).status).toBe(401);
  const accepted = await send(app, demoRequest);
  expect(accepted.status).toBe(200);
  await accepted.text();
  const blocked = await send(app, demoRequest);
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(fetch).toHaveBeenCalledTimes(1);
});
