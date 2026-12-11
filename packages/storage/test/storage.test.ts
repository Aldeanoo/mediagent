import { newId } from "@mos/schemas";
import { expect, test } from "vitest";
import { SupabaseStorage } from "../src/index.ts";

const calls: { url: string; init: RequestInit }[] = [];
const fakeFetch = (async (url: string, init: RequestInit) => {
  calls.push({ url, init });
  const path = new URL(url).pathname.replace("/storage/v1", "");
  const body = path.startsWith("/object/upload/sign/")
    ? { url: `${path}?token=up` }
    : { signedURL: `${path}?token=down` };
  return new Response(JSON.stringify(body), { status: 200 });
}) as unknown as typeof fetch;

const storage = new SupabaseStorage({ url: "https://example.supabase.co", serviceRoleKey: "fake", bucket: "private", fetch: fakeFetch });

test("signs uploads and downloads in the private bucket and refuses cross-business deliverables", async () => {
  const business = newId("business");
  const file = newId("deliverable");
  const ticket = await storage.upload(business, "deliverable", file, { fileName: "final.mp4", sizeBytes: 120, mime: "video/mp4" });
  expect(ticket.objectKey).toBe(`${business}/deliverable/${file}/final.mp4`);
  expect(ticket.uploadUrl).toBe(`https://example.supabase.co/storage/v1/object/upload/sign/private/${ticket.objectKey}?token=up`);
  const headers = calls[0]!.init.headers as Record<string, string>;
  expect(headers.authorization).toBe("Bearer fake");
  expect(headers["x-upsert"]).toBeUndefined();

  expect(await storage.deliverableUrl(business, file)).toEqual({ location: "local" });
  const result = await storage.deliverableUrl(business, file, ticket.objectKey);
  expect(result.location === "remote" && result.url).toContain("/object/sign/private/");
  expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ expiresIn: 120 });

  await expect(storage.deliverableUrl(newId("business"), file, ticket.objectKey)).rejects.toThrow();
  await expect(storage.upload(business, "asset", file, { fileName: "../final.mp4", sizeBytes: 1, mime: "video/mp4" })).rejects.toThrow();
  await expect(storage.upload(business, "asset", file, { fileName: "big.mp4", sizeBytes: 60 * 1024 ** 2, mime: "video/mp4" })).rejects.toThrow();
});
