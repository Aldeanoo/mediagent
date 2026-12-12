import { z } from "zod";

/**
 * Every entity ID is `<prefix>_<26 chars>` (time-sortable, URL-safe).
 * The same IDs are used locally (workspace JSON), in Supabase and in the Deska panel,
 * so an ID created on one surface stays valid on every other one.
 */
export const ID_PREFIXES = {
  organization: "org",
  business: "biz",
  asset: "ast",
  campaign: "cmp",
  content: "cnt",
  revision: "rev",
  job: "job",
  deliverable: "dlv",
  rule: "rul",
  attachment: "att",
  publication: "pub",
  report: "rpt",
  notification: "ntf",
  device: "dev",
  website: "web",
  integration: "int",
  snapshot: "snp",
  styleReference: "ref",
  businessStyle: "sty",
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** ULID-like: 10 chars of time + 16 chars of randomness. */
export function newId<K extends IdKind>(kind: K): `${(typeof ID_PREFIXES)[K]}_${string}` {
  let t = Date.now();
  let time = "";
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let rand = "";
  for (const b of bytes) rand += CROCKFORD[b % 32];
  return `${ID_PREFIXES[kind]}_${time}${rand}` as `${(typeof ID_PREFIXES)[K]}_${string}`;
}

const idSchema = (kind: IdKind) =>
  z.string().regex(new RegExp(`^${ID_PREFIXES[kind]}_[0-9A-HJKMNP-TV-Z]{26}$`), `invalid ${kind} id`);

export const OrganizationId = idSchema("organization");
export const BusinessId = idSchema("business");
export const AssetId = idSchema("asset");
export const CampaignId = idSchema("campaign");
export const ContentId = idSchema("content");
export const RevisionId = idSchema("revision");
export const JobId = idSchema("job");
export const DeliverableId = idSchema("deliverable");
export const RuleId = idSchema("rule");
export const AttachmentId = idSchema("attachment");
export const PublicationId = idSchema("publication");
export const ReportId = idSchema("report");
export const NotificationId = idSchema("notification");
export const DeviceId = idSchema("device");
export const WebsiteId = idSchema("website");
export const IntegrationId = idSchema("integration");
export const SnapshotId = idSchema("snapshot");
export const StyleReferenceId = idSchema("styleReference");
export const BusinessStyleId = idSchema("businessStyle");

export const IsoDate = z.iso.datetime({ offset: true });
export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);
/** Business slug, also the workspace folder name: workspaces/<slug>/ */
export const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/);
