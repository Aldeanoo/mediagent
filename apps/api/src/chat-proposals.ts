import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AddRuleBody, BusinessId, Calendar, CalendarEntry, ContentId, FeedbackBody, feedbackBlocker } from "@mos/schemas";
import { z } from "zod";
import type { Actor } from "./auth.ts";
import type { buildChatContext } from "./chat-context.ts";
import { ApiFailure, invalid, missing } from "./errors.ts";
import { addRule, compareAndPut, requireScope, RuleBody } from "./operations.ts";
import { recordFeedback } from "./versions.ts";
import type { Repo } from "./repo.ts";

const ProposalAction = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add_rule"), rule: AddRuleBody }),
  z.object({ kind: z.literal("request_changes"), contentId: ContentId, review: FeedbackBody }),
  z.object({ kind: z.literal("add_calendar_entry"), entry: CalendarEntry.omit({ status: true }).extend({ note: z.string().max(500).optional() }) }),
]);
export const ProposalInput = z.object({ action: ProposalAction });
const SignedProposal = z.object({
  action: ProposalAction, businessId: BusinessId, principal: z.string(), version: z.number(), expiresAt: z.number(),
});
type ChatData = Awaited<ReturnType<typeof buildChatContext>>["data"];
const notInUse = (title: string) => invalid("Elige una versión en uso de «" + title + "» antes de confirmar su fecha.");
const stale = () => new ApiFailure(409, "proposal_stale", "El negocio cambió desde que se creó la propuesta. Pide una propuesta actualizada.");
const subject = (actor?: Actor) => actor?.kind === "user" ? "user:" + actor.userId
  : actor?.kind === "device" ? "device:" + actor.deviceId : "demo";

export function chatProposals(signingSecret?: string) {
  const key = signingSecret || randomBytes(32);
  const sign = (value: string) => createHmac("sha256", key).update(value).digest("base64url");
  return {
    issue({ action }: z.infer<typeof ProposalInput>, data: ChatData, actor?: Actor) {
      let description: string;
      let version: number;
      if (action.kind === "add_rule") {
        const scopes = { video: "Vídeo", photo: "Foto", copy: "Copy", web: "Web", all: "Todo el contenido" };
        description = scopes[action.rule.scope] + " · " + action.rule.text;
        version = data.profile.preferences.version;
      } else {
        const contentId = action.kind === "request_changes" ? action.contentId : action.entry.contentId;
        const content = data.contents.find(({ id }) => id === contentId);
        if (!content) throw missing();
        if (action.kind === "request_changes") {
          const blocker = feedbackBlocker(content, action.review.revisionId);
          if (blocker) throw invalid(blocker.message);
          description = content.title + " · " + action.review.feedback + (action.review.learnRule
            ? "\nAprender como regla: " + (action.review.ruleText || action.review.feedback) : "");
          version = content.version;
        } else {
          if (!content.inUseRevisionId) throw notInUse(content.title);
          description = content.title + " · " + action.entry.platform + " · " + action.entry.format + " · " + action.entry.date
            + (action.entry.note ? " · " + action.entry.note : "");
          version = data.calendarVersion;
        }
      }
      const payload = Buffer.from(JSON.stringify({
        action, businessId: data.profile.business.id, principal: subject(actor), version, expiresAt: Date.now() + 15 * 60_000,
      })).toString("base64url");
      return { kind: action.kind, description, token: payload + "." + sign(payload), demo: !actor };
    },
    async confirm(token: string, repo: Repo, actor?: Actor) {
      const [payload, signature, extra] = token.split(".");
      if (!payload || !signature || extra !== undefined) throw invalid("La propuesta no es válida.");
      const expected = Buffer.from(sign(payload));
      const actual = Buffer.from(signature);
      if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw invalid("La propuesta no es válida.");
      const parsed = SignedProposal.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
      if (!parsed.success || parsed.data.principal !== subject(actor)) throw invalid("La propuesta no pertenece a esta sesión.");
      const { action, businessId, expiresAt, version } = parsed.data;
      if (expiresAt <= Date.now()) throw new ApiFailure(410, "proposal_expired", "La propuesta caducó. Pide una nueva en el chat.");
      if (!actor) return { status: "demo_confirmed" };
      return repo.run(async (tx) => {
        await requireScope(tx, actor, businessId);
        if (action.kind === "add_rule") {
          const rule = await addRule(tx, actor, businessId, RuleBody.parse({ ...action.rule, expectedVersion: version }));
          return { status: "applied", ruleId: rule.id };
        }
        const contentId = action.kind === "request_changes" ? action.contentId : action.entry.contentId;
        const content = await tx.get("content", contentId, true);
        if (!content || content.businessId !== businessId) throw missing();
        if (action.kind === "request_changes") {
          if (content.version !== version) throw stale();
          await recordFeedback(tx, actor, contentId, action.review);
          return { status: "applied", contentId };
        }
        if (!content.data.inUseRevisionId) throw notInUse(content.data.title);
        const current = await tx.get("calendar", businessId, true);
        const calendar = current?.data ?? Calendar.parse({ businessId });
        if ((current?.version ?? 0) !== version) throw stale();
        const entry = CalendarEntry.parse({ ...action.entry, status: "confirmed" });
        if (calendar.entries.some((item) => item.date === entry.date && item.platform === entry.platform && item.contentId === contentId)) {
          throw new ApiFailure(409, "calendar_duplicate", "La pieza ya está en el calendario para esa fecha y plataforma.");
        }
        const updated = { ...calendar, entries: [...calendar.entries, entry] };
        if (current) await compareAndPut(tx, "calendar", current, updated);
        else if (!(await tx.put("calendar", businessId, businessId, updated, null))) throw stale();
        return { status: "applied", contentId };
      });
    },
  };
}
