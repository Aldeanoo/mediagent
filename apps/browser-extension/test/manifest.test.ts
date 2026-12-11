import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { ANALYTICS_EXTENSION_ID } from "@mos/schemas/analytics-ingest";

function extensionIdFromPublicKey(keyBase64: string): string {
  const der = Buffer.from(keyBase64, "base64");
  const hex = createHash("sha256").update(der).digest("hex").slice(0, 32);
  return [...hex].map((ch) => String.fromCharCode(97 + Number.parseInt(ch, 16))).join("");
}

describe("extension manifest", () => {
  it("derives the exact fixed extension ID from manifest.key and pins version 1.0.0", async () => {
    const raw = await readFile(new URL("../manifest.json", import.meta.url), "utf8");
    const manifest = JSON.parse(raw) as {
      version?: string;
      key?: string;
      externally_connectable?: { matches?: string[] };
    };

    expect(manifest.version).toBe("1.0.0");
    expect(typeof manifest.key).toBe("string");
    expect(manifest.key!.length).toBeGreaterThan(200);
    expect(extensionIdFromPublicKey(manifest.key!)).toBe(ANALYTICS_EXTENSION_ID);
    expect(manifest.externally_connectable?.matches).toEqual([
      "http://localhost:3000/*",
      "http://127.0.0.1:3000/*",
    ]);
  });
});
