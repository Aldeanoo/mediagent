import { newId } from "@mos/schemas";
import { expect, test } from "vitest";
import { R2Storage } from "../src/index.ts";

const storage = new R2Storage({ accountId: "example", accessKeyId: "fake", secretAccessKey: "fake", bucket: "private" });
test("signs required PUT headers and refuses cross-business deliverables", async () => {
  const business = newId("business");
  const file = newId("deliverable");
  const ticket = await storage.upload(business, "deliverable", file, { fileName: "final.mp4", sizeBytes: 120, mime: "video/mp4" });
  expect(ticket.r2Key).toBe(`${business}/deliverable/${file}/final.mp4`);
  expect(new URL(ticket.uploadUrl).searchParams.get("X-Amz-SignedHeaders")?.split(";")).toEqual(
    ["content-length", "content-type", "host", "if-none-match"],
  );
  expect(await storage.deliverableUrl(business, file)).toEqual({ location: "local" });
  const result = await storage.deliverableUrl(business, file, ticket.r2Key);
  expect(result.location === "remote" && new URL(result.url).searchParams.get("X-Amz-Expires")).toBe("120");
  await expect(storage.deliverableUrl(newId("business"), file, ticket.r2Key)).rejects.toThrow();
  await expect(storage.upload(business, "asset", file, { fileName: "../final.mp4", sizeBytes: 1, mime: "video/mp4" })).rejects.toThrow();
});

