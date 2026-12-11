import { readFile } from "node:fs/promises";
import { newId } from "@mos/schemas";
import { expect, test } from "vitest";
import { parseAnalyticsFiles } from "../src/import-files.ts";

test("detects Meta, TikTok and YouTube table exports and previews CSV and XLSX together", async () => {
  const files = await Promise.all(["instagram.csv", "facebook.xlsx", "tiktok.csv", "Table data.csv"].map(async (name) => ({
    name,
    base64: (await readFile(new URL("./fixtures/" + name, import.meta.url))).toString("base64"),
  })));
  const businessId = newId("business");
  const prepared = await parseAnalyticsFiles(businessId, { files, confirm: false });
  expect(prepared.files).toMatchObject([
    { provider: "instagram", rows: 1, posts: 1, periodStart: "2026-12-01" },
    { provider: "facebook", rows: 1, posts: 1, periodStart: "2026-12-02" },
    { provider: "tiktok", rows: 1, posts: 1, periodStart: "2026-12-03" },
    { provider: "youtube", rows: 2, posts: 1, periodStart: "2026-12-04" },
  ]);
  expect(prepared.posts).toMatchObject([
    { source: "csv_import", views: 670, saves: 12 },
    { source: "csv_import", reach: 320, likes: 25 },
    { source: "csv_import", retentionPct: 52 },
    { source: "csv_import", views: 1200, impressions: 3500 },
  ]);
  const repeat = await parseAnalyticsFiles(businessId, { files: [...files, files[0]!], confirm: true });
  expect(repeat.posts.map(({ id }) => id)).toEqual(prepared.posts.map(({ id }) => id));
});

test("asks for the network when a generic table cannot be identified", async () => {
  const files = [{ name: "report.csv", base64: Buffer.from("Date,Views\n2026-12-02,10").toString("base64") }];
  const businessId = newId("business");
  expect((await parseAnalyticsFiles(businessId, { files, confirm: false })).files[0]).toMatchObject({ rows: 0 });
  expect((await parseAnalyticsFiles(businessId, { files, confirm: false, providerHint: "youtube" })).files[0])
    .toMatchObject({ rows: 1, posts: 0, provider: "youtube" });
});
