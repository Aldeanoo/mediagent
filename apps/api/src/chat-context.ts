import { Calendar, JobId, type ContentItem, type QaReport, type Revision } from "@mos/schemas";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { createInitialMockState } from "../../web/lib/mock-data.ts";
import type { AppOptions } from "./app.ts";
import type { Actor } from "./auth.ts";
import { MemoryRepo } from "./memory-repo.ts";
import { bundle } from "./operations.ts";
import type { Repo } from "./repo.ts";
import { searchBusiness } from "./search.ts";

const clip = (value: string | undefined, max = 350) => value?.slice(0, max);
const byNewest = <T extends { updatedAt: string }>(a: T, b: T) => b.updatedAt.localeCompare(a.updatedAt);

export async function createDemoChatData() {
  // Seed the same public Fuoco Lento example that the web demo shows.
  const snapshot = createInitialMockState();
  const { business, brand, preferences } = snapshot.businesses[0]!;
  const repo = new MemoryRepo();
  const actor: Actor = { kind: "device", deviceId: "demo-chat", businessId: business.id };
  await repo.run(async (tx) => {
    const id = business.id;
    await tx.put("business", id, id, business, null);
    await tx.put("brand", id, id, brand, null);
    await tx.put("preferences", id, id, preferences, null);
    await tx.put("calendar", id, id, snapshot.calendars[0]!, null);
    for (const item of snapshot.campaigns) await tx.put("campaign", item.id, id, item, null);
    for (const item of snapshot.contents) await tx.put("content", item.id, id, item, null);
    for (const item of snapshot.revisions) await tx.put("revision", item.id, id, item, null);
    for (const item of snapshot.assets) await tx.put("asset", item.id, id, item, null);
  });
  return { repo, actor, businessId: business.id };
}

function contentSummary(content: ContentItem) {
  const { id, title, kind, status, currentRevisionId, inUseRevisionId, pendingUseRevisionId, scheduledFor, updatedAt } = content;
  return { id, title: clip(title), kind, status, currentRevisionId, inUseRevisionId, pendingUseRevisionId, scheduledFor, updatedAt };
}

function revisionSummary(revision: Revision) {
  function qaSummary(qa?: QaReport) {
    return qa && {
      passed: qa.passed, at: qa.at,
      checks: [...qa.checks].sort((a, b) => Number(a.passed) - Number(b.passed)).slice(0, 15)
        .map(({ name, passed, severity, detail, ruleId }) => ({ name: clip(name, 100), passed, severity, detail: clip(detail, 180), ruleId })),
    };
  }
  return {
    id: revision.id, number: revision.number, contentId: revision.contentId,
    feedback: clip(revision.feedback), createdAt: revision.createdAt,
    previewQa: qaSummary(revision.preview?.qa), finalQa: qaSummary(revision.final?.qa),
  };
}

export async function buildChatContext(
  repo: Repo, actor: Actor, businessId: string, analytics?: AppOptions["analyticsService"], needsWebMetrics = false,
) {
  const data = await repo.run(async (tx) => {
    const profile = await bundle(tx, actor, businessId);
    const [contents, revisions, assets, calendar] = await Promise.all([
      tx.list("content", [businessId]), tx.list("revision", [businessId]),
      tx.list("asset", [businessId]), tx.get("calendar", businessId),
    ]);
    return {
      profile, contents: contents.map(({ data }) => data).sort(byNewest),
      revisions: revisions.map(({ data }) => data).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      assets: assets.map(({ data }) => data),
      calendar: calendar?.data ?? Calendar.parse({ businessId }),
      calendarVersion: calendar?.version ?? 0,
    };
  });
  const { business, brand, preferences } = data.profile;
  const rules = preferences.rules.filter(({ active }) => active).map(({ id, scope, text, attachments }) => ({
    id, scope, text: clip(text, 300),
    attachments: attachments.map(({ kind, caption, mime, width, height }) => ({
      kind, description: caption ?? "Imagen de referencia sin descripción", mime, width, height,
    })),
  }));
  const items = data.contents.map(contentSummary);
  const revisions = data.revisions.map(revisionSummary);
  const calendar = [...data.calendar.entries].sort((a, b) => a.date.localeCompare(b.date))
    .map(({ note, ...entry }) => ({ ...entry, note: clip(note) }));
  const inventory = data.assets.map(({ id, kind, fileName, probe, analysis }) => ({
    id, kind, fileName: clip(fileName, 100), durationSec: probe.durationSec,
    description: clip(analysis?.description, 220), tags: analysis?.tags?.slice(0, 8).map((tag) => clip(tag, 60)),
  }));
  const profile = {
    id: business.id, name: business.name, sector: clip(business.sector), offering: clip(business.offering),
    audience: clip(business.audience), city: business.location.city, languages: business.languages,
    goals: business.goals.slice(0, 10).map((goal) => clip(goal, 160)), channels: business.channels, isExample: business.isExample,
    brand: { tone: clip(brand.tone), colors: brand.colors.slice(0, 15), fonts: brand.fonts, protagonists: brand.protagonists.slice(0, 10) },
  };
  const [social, web] = await Promise.all([
    analytics?.getSocialAnalytics(businessId, actor, 30).catch(() => undefined),
    needsWebMetrics ? analytics?.getWebAnalytics(businessId, actor, 30).catch(() => undefined) : undefined,
  ]);
  const metrics = social?.byPlatform.length || social?.topPosts.length ? {
    period: social.period, summary: social.summary, byPlatform: social.byPlatform,
    topPosts: social.topPosts.slice(0, 10).map(({ contentId, title, views, reach, interactions, retentionPct, provider, source }) =>
      ({ contentId, title: clip(title), views, reach, interactions, retentionPct, provider, source })),
  } : null;
  const page = z.object({ offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(15).optional() }).strict();
  const paginate = <T>(list: T[], { offset = 0, limit = 10 }: z.infer<typeof page>) =>
    ({ total: list.length, items: list.slice(offset, offset + limit) });
  return {
    data,
    context: {
      business: profile, rules: paginate(rules, { limit: 12 }), contents: paginate(items, { limit: 12 }),
      recentRevisions: revisions.slice(0, 3), calendar: paginate(calendar, { limit: 10 }),
      inventory: { ...paginate(inventory, { limit: 15 }), described: inventory.filter(({ description }) => description).length },
      analytics: metrics,
      webAnalytics: web?.status === "ready" ? { source: web.source, period: web.period, metrics: web.metrics,
        topPages: web.topPages.slice(0, 8).map(({ label, value }) => ({ label: clip(label, 150), value })) } : null,
    },
    tools: {
      get_business: tool({ description: "Consulta el perfil, marca, idiomas y objetivos del negocio.", inputSchema: z.object({}).strict(), execute: async () => profile }),
      list_contents: tool({ description: "Lista las piezas editoriales y sus estados.", inputSchema: page, execute: async (input) => paginate(items, input) }),
      get_content: tool({
        description: "Consulta una pieza por su ID y sus últimas revisiones con QA.",
        inputSchema: z.object({ contentId: z.string().max(40) }).strict(),
        execute: async ({ contentId }) => {
          const content = data.contents.find(({ id }) => id === contentId);
          return content ? { ...contentSummary(content), concept: clip(content.concept), copy: clip(content.copy.caption),
            revisions: revisions.filter((item) => item.contentId === contentId).slice(0, 4) } : { found: false };
        },
      }),
      list_rules: tool({ description: "Lista las reglas activas y las descripciones de sus adjuntos.", inputSchema: page, execute: async (input) => paginate(rules, input) }),
      get_calendar: tool({ description: "Consulta el calendario editorial del negocio.", inputSchema: page, execute: async (input) => paginate(calendar, input) }),
      list_assets: tool({ description: "Consulta las descripciones del inventario de medios.", inputSchema: page, execute: async (input) => paginate(inventory, input) }),
      get_job_status: tool({
        description: "Consulta el progreso de un trabajo del negocio por ID.",
        inputSchema: z.object({ jobId: JobId }).strict(),
        execute: ({ jobId }) => repo.run(async (tx) => {
          const row = await tx.get("job", jobId);
          if (!row || row.businessId !== businessId) return { found: false };
          const { type, status, progress } = row.data;
          return { jobId, type, status, progress };
        }),
      }),
      search: tool({
        description: "Busca términos en contenidos, reglas, inventario, transcripciones y calendario del negocio.",
        inputSchema: z.object({ query: z.string().trim().min(1).max(200) }).strict(),
        execute: ({ query }) => repo.run((tx) => searchBusiness(tx, actor, businessId, query, 8)),
      }),
    } as ToolSet,
  };
}
