import { expect, test } from "vitest";
import { apiOrigin } from "../src/config.ts";

test("allows local HTTP and prevents credentials going to insecure or credential-bearing URLs", () => {
  expect(apiOrigin("http://localhost:8787/path")).toBe("http://localhost:8787");
  expect(apiOrigin("https://marketing.example")).toBe("https://marketing.example");
  expect(apiOrigin("https://marketing-os-api.vercel.app/")).toBe("https://marketing-os-api.vercel.app");
  expect(() => apiOrigin("http://marketing.example")).toThrow();
  expect(() => apiOrigin("https://user:pass@marketing.example")).toThrow();
});
