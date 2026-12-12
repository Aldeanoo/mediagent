import {
  ContentId, RevisionId, newId, type AnalyticsReport, type ConfirmManualPreparationBody,
  type ContentItem, type ManualPreparationReceipt,
} from "@mos/schemas";
import type { Actor } from "./auth.ts";
import { ApiFailure, missing } from "./errors.ts";
import { getRow, requireScope } from "./operations.ts";
import type { Repo } from "./repo.ts";

type TrafficReader = (businessId: string, period: AnalyticsReport["period"]) => Promise<AnalyticsReport["traffic"]>;
type ReportRequest = { businessId: string; actor: Actor; days: number };
const dayMs = 86_400_000;

function approved(content: ContentItem) {
  return content.approvedRevisionId && (!content.currentRevisionId || content.currentRevisionId === content.approvedRevisionId)
    && ["approved", "final_ready", "scheduled", "published"].includes(content.status)
    ? content.approvedRevisionId : undefined;
}

function recordedFinish(job: { status: AnalyticsReport["operations"]["jobs"][number]["status"]; finishedAt?: string }) {
  return ["review", "approved", "completed", "failed", "cancelled"].includes(job.status) ? job.finishedAt : undefined;
}

export function editorialAnalytics(repo: Repo, trafficReader: TrafficReader, manualEnabled: boolean) {
  return {
    async report({ businessId, actor, days }: ReportRequest): Promise<AnalyticsReport> {
      const { generatedAt, business, contents, revisions, deliverables, jobs } = await repo.run(async (tx) => {
        const { data: business } = await getRow(tx, actor, "business", businessId);
        const generatedAt = await tx.now();
        const scope = [businessId];
        const contents = await tx.list("content", scope);
        const revisions = await tx.list("revision", scope);
        const deliverables = await tx.list("deliverable", scope);
        const jobs = await tx.list("job", scope);
        return { generatedAt, business, contents, revisions, deliverables, jobs };
      });
      const endMs = Date.parse(generatedAt);
      const startMs = endMs - days * dayMs;
      const period = { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() };
      const inPeriod = (at?: string) => at !== undefined && Date.parse(at) >= startMs && Date.parse(at) <= endMs;
      const contentById = new Map(contents.map(({ data }) => [data.id, data]));
      const revisionById = new Map(revisions
        .filter(({ data }) => contentById.has(data.contentId)).map(({ data }) => [data.id, data]));

      // Older sync clients can supply renders embedded in the revision. Standalone rows win.
      const files = new Map(deliverables.map(({ data }) => [data.id, data]));
      for (const revision of revisionById.values()) {
        for (const file of [revision.preview, revision.final]) {
          if (file?.revisionId === revision.id && !files.has(file.id)) files.set(file.id, file);
        }
      }

      const renders: AnalyticsReport["operations"]["renders"] = [];
      const related = new Set<string>();
      for (const file of files.values()) {
        const revision = revisionById.get(file.revisionId);
        if (!revision || !inPeriod(file.createdAt)) continue;
        const { id, revisionId, kind, createdAt, sha256, renderSeconds, qa } = file;
        const { contentId } = revision;
        const validQa = qa && (!qa.fileSha256 || qa.fileSha256 === sha256);
        renders.push({
          id, revisionId, kind, createdAt, sha256, renderSeconds, contentId,
          qa: validQa ? { passed: qa.passed, at: qa.at, fileSha256: qa.fileSha256 } : undefined,
        });
        related.add(contentId);
      }

      const jobEvidence: AnalyticsReport["operations"]["jobs"] = jobs.flatMap(({ data }) => {
        if (data.type === "analyze_reference" || data.type === "delete_reference") return [];
        const finishedAt = recordedFinish(data);
        if (!inPeriod(data.createdAt) && !inPeriod(finishedAt)) return [];
        const revisionId = RevisionId.safeParse(data.input.revisionId).data;
        const fromInput = ContentId.safeParse(data.input.contentId).data;
        const contentId = revisionId ? revisionById.get(revisionId)?.contentId
          : fromInput && contentById.has(fromInput) ? fromInput : undefined;
        if (contentId) related.add(contentId);
        const { id, status, attempts, createdAt, error } = data;
        const type = data.type === "import_path" || data.type === "intake_batch" ? "import" : data.type;
        const elapsedMs = finishedAt && inPeriod(finishedAt) ? Date.parse(finishedAt) - Date.parse(createdAt) : -1;
        return [{ id, type, status, attempts, createdAt, finishedAt, errorCode: status === "failed" ? error?.code : undefined,
          revisionId: revisionId && revisionById.has(revisionId) ? revisionId : undefined, contentId,
          elapsedSeconds: elapsedMs >= 0 ? elapsedMs / 1000 : undefined,
        }];
      });
      const pieces = contents.map(({ data }) => data)
        .filter(({ id, createdAt, updatedAt }) => inPeriod(createdAt) || inPeriod(updatedAt) || related.has(id));
      const approvedRevisions = contents.flatMap(({ id, data }) => {
        const revisionId = approved(data);
        const revision = revisionId ? revisionById.get(revisionId) : undefined;
        return revision?.contentId === id
          ? [{ contentId: id, revisionId: revision.id, title: data.title, number: revision.number }]
          : [];
      });

      return {
        businessId, businessName: business.name, generatedAt, period, traffic: await trafficReader(businessId, period),
        operations: { source: "Marketing OS", pieces, renders, jobs: jobEvidence },
        social: { status: "disabled" },
        manualPreparation: manualEnabled
          ? { status: "ready", approvedRevisions, language: business.languages.content }
          : { status: "disabled" },
      };
    },

    confirm(businessId: string, actor: Actor, input: ConfirmManualPreparationBody): Promise<ManualPreparationReceipt> {
      return repo.run(async (tx) => {
        await requireScope(tx, actor, businessId);
        if (actor.kind !== "user") throw new ApiFailure(403, "user_required", "La preparación manual requiere una cuenta de usuario.");
        if (!manualEnabled) throw new ApiFailure(503, "manual_preparation_disabled", "La preparación manual está desactivada.");
        const { contentId, revisionId, platform, scheduledFor, copy } = input;
        const content = await tx.get("content", contentId, true);
        if (content?.businessId !== businessId) throw missing();
        if (approved(content.data) !== revisionId) {
          throw new ApiFailure(409, "stale_revision", "Selecciona la revisión aprobada vigente y vuelve a confirmar.");
        }
        const revision = await tx.get("revision", revisionId, true);
        if (revision?.businessId !== businessId || revision.data.contentId !== contentId) throw missing();
        return {
          id: newId("publication"), businessId, contentId, revisionId, platform, scheduledFor, copy,
          status: "prepared", confirmedBy: actor.userId, confirmedAt: await tx.now(), contentVersion: content.version,
        };
      });
    },
  };
}
