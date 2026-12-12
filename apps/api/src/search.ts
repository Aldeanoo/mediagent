import { analyticsSearchEntries, verifiedRender, type SearchResponse, type SearchResultItem } from "@mos/schemas";
import type { Actor } from "./auth.ts";
import { requireScope } from "./operations.ts";
import type { Transaction } from "./repo.ts";

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (haystack[j] === needle[i]) i++;
  }
  return i === needle.length;
}

export function scoreField(queryNorm: string, tokens: string[], rawValue: string | undefined, weight = 1): number {
  if (!rawValue || !queryNorm) return 0;
  const norm = normalizeSearchText(rawValue);
  if (!norm) return 0;
  if (norm === queryNorm) return 100 * weight;
  if (norm.startsWith(queryNorm)) return 88 * weight;
  const wordBoundary = norm.indexOf(` ${queryNorm}`);
  if (wordBoundary >= 0) return 78 * weight;
  if (norm.includes(queryNorm)) return 66 * weight;
  if (tokens.length > 1 && tokens.every((t) => norm.includes(t))) return 52 * weight;
  if (tokens.length > 0 && tokens.every((t) => t.length >= 2 && isSubsequence(t, norm))) return 28 * weight;
  if (queryNorm.length >= 3 && isSubsequence(queryNorm, norm)) return 20 * weight;
  return 0;
}

function buildSnippet(queryNorm: string, rawValue: string | undefined, maxLen = 120): string | undefined {
  if (!rawValue) return undefined;
  const clean = rawValue.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  if (clean.length <= maxLen) return clean;
  const norm = normalizeSearchText(clean);
  const idx = norm.indexOf(queryNorm);
  if (idx < 0) return `${clean.slice(0, maxLen - 1)}…`;
  const start = Math.max(0, idx - 32);
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

function bestMatch(
  queryNorm: string,
  tokens: string[],
  fields: Array<{ text?: string; weight?: number; snippet?: boolean }>
): { score: number; snippet?: string } {
  let best = 0;
  let snippet: string | undefined;
  for (const field of fields) {
    const score = scoreField(queryNorm, tokens, field.text, field.weight ?? 1);
    if (score > best) {
      best = score;
      if (field.snippet !== false && field.text) {
        snippet = buildSnippet(queryNorm, field.text);
      }
    }
  }
  return { score: best, snippet };
}

function extractRevisionTranscripts(revision: {
  editPlan?: { title?: string; overlays?: Array<{ text: string }>; clips?: Array<{ note?: string }> };
  feedback?: string;
  renderInputs?: unknown;
}): string[] {
  const texts: string[] = [];
  if (revision.editPlan?.title) texts.push(revision.editPlan.title);
  if (revision.feedback) texts.push(revision.feedback);
  for (const overlay of revision.editPlan?.overlays ?? []) {
    if (overlay.text) texts.push(overlay.text);
  }
  for (const clip of revision.editPlan?.clips ?? []) {
    if (clip.note) texts.push(clip.note);
  }
  // Extract any embedded transcript text from renderInputs if present
  if (revision.renderInputs && typeof revision.renderInputs === "object") {
    const raw = revision.renderInputs as Record<string, unknown>;
    if (Array.isArray(raw.transcripts)) {
      for (const entry of raw.transcripts) {
        if (entry && typeof entry === "object") {
          const obj = entry as Record<string, unknown>;
          if (typeof obj.text === "string") texts.push(obj.text);
          if (Array.isArray(obj.segments)) {
            for (const seg of obj.segments) {
              if (seg && typeof seg === "object" && typeof (seg as Record<string, unknown>).text === "string") {
                texts.push(String((seg as Record<string, unknown>).text));
              }
            }
          }
        }
      }
    }
  }
  return texts;
}

export async function searchBusiness(
  tx: Transaction,
  actor: Actor,
  businessId: string,
  rawQuery: string,
  limit = 30
): Promise<SearchResponse> {
  await requireScope(tx, actor, businessId);
  const query = rawQuery.trim();
  const queryNorm = normalizeSearchText(query);
  if (!queryNorm) return { query, results: [], total: 0 };

  const tokens = queryNorm.split(" ").filter(Boolean);
  const [prefsRow, campaignRows, contentRows, revisionRows, assetRows, calendarRow, businessRow] = await Promise.all([
    tx.get("preferences", businessId),
    tx.list("campaign", [businessId]),
    tx.list("content", [businessId]),
    tx.list("revision", [businessId]),
    tx.list("asset", [businessId]),
    tx.get("calendar", businessId),
    tx.get("business", businessId),
  ]);

  const contentsById = new Map(contentRows.map((row) => [row.id, row.data]));
  const revisionsByContent = new Map<string, typeof revisionRows>();
  for (const rev of revisionRows) {
    const list = revisionsByContent.get(rev.data.contentId) ?? [];
    list.push(rev);
    revisionsByContent.set(rev.data.contentId, list);
  }

  const results: SearchResultItem[] = [];
  for (const { keywords, ...entry } of businessRow ? analyticsSearchEntries(businessRow.data) : []) {
    const { score } = bestMatch(queryNorm, tokens, [
      { text: entry.title, weight: 1.4 },
      { text: entry.subtitle },
      ...keywords.map((text) => ({ text, weight: 0.9 })),
    ]);
    if (score > 0) results.push({ ...entry, kind: "analytics", score });
  }

  // 1. Contents
  for (const row of contentRows) {
    const item = row.data;
    const revTexts = (revisionsByContent.get(item.id) ?? []).flatMap((r) => extractRevisionTranscripts(r.data));
    const match = bestMatch(queryNorm, tokens, [
      { text: item.title, weight: 1.4, snippet: false },
      { text: item.copy.caption, weight: 1.1 },
      { text: item.concept, weight: 1.0 },
      { text: item.copy.hashtags.join(" "), weight: 0.9 },
      { text: item.status, weight: 0.7, snippet: false },
      { text: item.kind, weight: 0.7, snippet: false },
      ...revTexts.map((t) => ({ text: t, weight: 0.85 })),
    ]);
    if (match.score > 0) {
      results.push({
        id: item.id,
        kind: "content",
        title: item.title,
        subtitle: item.copy.caption || item.concept || item.kind,
        snippet: match.snippet,
        href: `/app/studio/${item.id}`,
        status: item.status,
        score: Math.round(match.score * 100) / 100,
      });
    }
  }

  // 2. Revisions
  for (const row of revisionRows) {
    const rev = row.data;
    const content = contentsById.get(rev.contentId);
    const revLabel = `Revisión v${rev.number}`;
    const revTexts = extractRevisionTranscripts(rev);
    const match = bestMatch(queryNorm, tokens, [
      { text: `${revLabel} ${content?.title ?? ""}`, weight: 1.15, snippet: false },
      { text: rev.feedback, weight: 1.1 },
      { text: rev.editPlan?.title, weight: 1.0 },
      ...revTexts.map((t) => ({ text: t, weight: 0.9 })),
    ]);
    if (match.score > 0) {
      results.push({
        id: rev.id,
        kind: "revision",
        title: content ? `${content.title} · v${rev.number}` : revLabel,
        subtitle: rev.feedback ? `Corrección: ${rev.feedback}` : `Revisión ${rev.number}`,
        snippet: match.snippet,
        href: `/app/studio/${rev.contentId}?rev=${rev.id}`,
        status: content?.inUseRevisionId === rev.id ? "in_use" : content?.pendingUseRevisionId === rev.id ? "pending_use"
          : verifiedRender(rev, "preview") ? "ready" : "draft",
        score: Math.round(match.score * 100) / 100,
      });
    }
  }

  // 3. Business rules
  for (const rule of prefsRow?.data.rules ?? []) {
    const feedbackText = rule.source.kind === "correction" ? rule.source.feedback : undefined;
    const attachmentCaptions = (
      "attachments" in rule && Array.isArray(rule.attachments)
        ? rule.attachments.map((att: { caption?: string }) => att.caption).filter(Boolean)
        : []
    ) as string[];
    const match = bestMatch(queryNorm, tokens, [
      { text: rule.text, weight: 1.3, snippet: false },
      { text: feedbackText, weight: 1.0 },
      { text: rule.scope, weight: 0.65, snippet: false },
      ...attachmentCaptions.map((c) => ({ text: c, weight: 0.9 })),
    ]);
    if (match.score > 0) {
      results.push({
        id: rule.id,
        kind: "rule",
        title: rule.text,
        subtitle: `${rule.scope} · ${rule.active ? "Activa" : "Pausada"}`,
        snippet: match.snippet,
        href: `/app/rules?rule=${rule.id}`,
        status: rule.active ? "active" : "paused",
        score: Math.round(match.score * 100) / 100,
      });
    }
  }

  // 4. Media assets (inventory + analysis + moments)
  for (const row of assetRows) {
    const asset = row.data;
    const analysis = asset.analysis;
    const momentsText = analysis?.moments.map((m) => m.label).join(" · ");
    const tagsText = analysis?.tags.join(", ");
    const peopleText = analysis?.people.join(", ");
    const match = bestMatch(queryNorm, tokens, [
      { text: asset.fileName, weight: 1.3, snippet: false },
      { text: analysis?.description, weight: 1.15 },
      { text: tagsText, weight: 1.05 },
      { text: momentsText, weight: 1.0 },
      { text: analysis?.category, weight: 0.9, snippet: false },
      { text: peopleText, weight: 0.95 },
      { text: analysis?.suggestedUses.join(", "), weight: 0.85 },
      { text: asset.kind, weight: 0.6, snippet: false },
    ]);
    if (match.score > 0) {
      results.push({
        id: asset.id,
        kind: "asset",
        title: asset.fileName,
        subtitle: analysis?.description ?? `${asset.kind} · ${asset.location}`,
        snippet: match.snippet,
        href: `/app/studio?tab=inventory&asset=${asset.id}`,
        status: analysis?.quality ?? asset.location,
        score: Math.round(match.score * 100) / 100,
      });
    }
  }

  // 5. Campaigns
  for (const row of campaignRows) {
    const camp = row.data;
    const match = bestMatch(queryNorm, tokens, [
      { text: camp.title, weight: 1.3, snippet: false },
      { text: camp.objective, weight: 1.05 },
      { text: camp.status, weight: 0.65, snippet: false },
    ]);
    if (match.score > 0) {
      results.push({
        id: camp.id,
        kind: "campaign",
        title: camp.title,
        subtitle: camp.objective,
        snippet: match.snippet,
        href: `/app/studio?campaign=${camp.id}`,
        status: camp.status,
        score: Math.round(match.score * 100) / 100,
      });
    }
  }

  // 6. Calendar entries
  for (const entry of calendarRow?.data.entries ?? []) {
    const content = contentsById.get(entry.contentId);
    const title = content?.title ?? entry.contentId;
    const match = bestMatch(queryNorm, tokens, [
      { text: title, weight: 1.05, snippet: false },
      { text: entry.platform, weight: 1.0, snippet: false },
      { text: entry.date, weight: 0.95, snippet: false },
      { text: entry.note, weight: 1.0 },
      { text: entry.status, weight: 0.65, snippet: false },
    ]);
    if (match.score > 0) {
      results.push({
        id: `${entry.contentId}:${entry.platform}:${entry.date}`,
        kind: "calendar",
        title: `${title} (${entry.platform})`,
        subtitle: entry.date,
        snippet: match.snippet,
        href: `/app/calendar`,
        status: entry.status,
        score: Math.round(match.score * 100) / 100,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const clamped = results.slice(0, Math.max(1, Math.min(limit, 100)));
  return { query, results: clamped, total: results.length };
}
