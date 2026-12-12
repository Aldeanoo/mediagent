import type { Business, SocialLinks } from "@mos/schemas";

export type Channel = Business["channels"][number];

/** Social link → channel. The channels follow the links; nobody types them. */
export function deriveChannels(links: SocialLinks): Channel[] {
  const channels: Channel[] = [];
  if (links.instagram) channels.push("instagram");
  if (links.tiktok) channels.push("tiktok");
  if (links.facebook) channels.push("facebook");
  if (links.youtube) channels.push("youtube");
  if (links.website) channels.push("website");
  if (links.googleBusiness) channels.push("google_business");
  return channels;
}
