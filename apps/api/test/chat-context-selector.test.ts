import { describe, expect, it } from "vitest";
import { classifyChatIntent, selectChatContext, selectChatTools } from "../src/chat-context-selector.ts";

describe("chat context selection", () => {
  it("classifies representative intents and corrections", () => {
    expect(classifyChatIntent("¿Qué tono de marca tiene?")).toBe("business");
    expect(classifyChatIntent("Corrige la regla de subtítulos")).toBe("rules");
    expect(classifyChatIntent("¿Qué hay en el calendario el viernes?")).toBe("calendar");
    expect(classifyChatIntent("¿Qué versión del vídeo está en uso?")).toBe("revisions");
    expect(classifyChatIntent("Hablemos de otra cosa")).toBe("general");
  });

  it("keeps only relevant summaries while preserving broad context for general chat", () => {
    const context = { business: {}, rules: {}, contents: {}, calendar: {}, inventory: {}, recentRevisions: {}, analytics: {}, webAnalytics: {} };
    expect(Object.keys(selectChatContext(context, "business"))).toEqual(["business"]);
    expect(Object.keys(selectChatContext(context, "calendar"))).toEqual(["business", "calendar", "contents"]);
    expect(Object.keys(selectChatContext(context, "general"))).toEqual(Object.keys(context));
  });

  it("retains confirmation proposals for each intent and review lookup only for revisions", () => {
    const tools = { get_business: {}, list_contents: {}, get_content: {}, list_rules: {}, get_calendar: {}, list_assets: {}, search: {}, use_revision: {}, propose_change: {} };
    expect(Object.keys(selectChatTools(tools, "business"))).toEqual(["get_business", "propose_change"]);
    expect(Object.keys(selectChatTools(tools, "revisions"))).toEqual(["get_content", "use_revision", "propose_change"]);
    expect(Object.keys(selectChatTools(tools, "calendar", false))).toEqual(["get_calendar", "list_contents"]);
  });
});
