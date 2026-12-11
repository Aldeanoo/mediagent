import { describe, expect, it } from "vitest";
import { localApiBase } from "../src/api.ts";
import { nextDailySlot } from "../src/scheduling.ts";

describe("local schedule", () => {
  it("keeps the nominal day when jitter crosses midnight", () => {
    const now = new Date(2026, 11, 10, 23, 45);
    const earliest = nextDailySlot("00:05", now, "", () => 0);
    expect(earliest).toEqual({ time: "00:05", day: "2026-12-11", when: +new Date(2026, 11, 10, 23, 50) });
  });
  it("does not schedule the same nominal day twice", () => {
    const now = new Date(2026, 11, 11, 0, 1);
    const next = nextDailySlot("00:05", now, "2026-12-11", () => 0.99);
    expect(next.day).toBe("2026-12-12");
    expect(next.when).toBe(+new Date(2026, 11, 12, 0, 20));
  });
  it("allows today's remaining jitter window after local midnight", () => {
    const now = new Date(2026, 11, 11, 0, 2);
    const next = nextDailySlot("23:55", now, "", () => 0.99);
    expect(next.day).toBe("2026-12-10");
    expect(next.when).toBe(+new Date(2026, 11, 11, 0, 10));
  });
});

it("sends the pairing code and bearer only to the permitted local API", () => {
  expect(localApiBase("http://localhost:8787/api/")).toBe("http://localhost:8787/api");
  for (const url of ["https://127.0.0.1:8787", "http://localhost:3000", "http://user:fixture@localhost:8787", "http://localhost.example.com:8787", "http://localhost:8787?next=1"]) {
    expect(() => localApiBase(url)).toThrow("puerto 8787");
  }
});
