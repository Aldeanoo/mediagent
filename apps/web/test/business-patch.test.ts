import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { Brand, Business, UpdateBrandBody, UpdateBusinessBody } from "@mos/schemas";
import { expect, it } from "vitest";
import { brandPatch, businessPatch } from "../lib/business-patch.ts";
import { createInitialMockState } from "../lib/mock-data.ts";

function rich() {
  const bundle = structuredClone(createInitialMockState().businesses[0]!);
  bundle.business.isExample = true;
  bundle.business.goals = ["Conseguir más clientes"];
  bundle.business.channels = ["instagram", "website"];
  bundle.business.location = { city: "Valencia", address: "Calle Mayor 1" };
  bundle.business.languages = { ui: "es", content: "it" };
  bundle.business.contact = { phone: "+34 600 000 000", social: { instagram: "https://instagram.com/fuoco" } };
  bundle.business.pending = ["preferences.subtitles", "contact.hours"];
  bundle.brand.colors = ["#9E3321"];
  bundle.brand.fonts = { heading: "Fraunces" };
  bundle.brand.protagonists = [{ name: "Mario", mustAppear: true }];
  return bundle;
}

/** What the API stores: the stored row with the parsed patch on top (apps/api patchBusiness / patchBrand). */
const mergeBusiness = (business: Business, patch: unknown) => {
  const { expectedVersion: _version, ...parsed } = UpdateBusinessBody.parse(patch);
  return { ...business, ...parsed };
};
const mergeBrand = (brand: Brand, patch: unknown) => ({ ...brand, ...UpdateBrandBody.parse(patch) });

it("carries the current value of every business field Zod defaults, so a one-field patch resets nothing", () => {
  const { business } = rich();
  const merged = mergeBusiness(business, businessPatch(business, { competitors: [] }));
  const { competitors: _competitors, ...rest } = merged;
  const { competitors: _original, ...original } = business;
  expect(rest).toEqual(original);
  expect(merged.competitors).toEqual([]);
});

it("proves the bug it prevents: a bare patch resets the defaulted fields", () => {
  const { business } = rich();
  const merged = mergeBusiness(business, { competitors: [], expectedVersion: business.version });
  expect(merged.goals).toEqual([]);
  expect(merged.pending).toEqual([]);
  expect(merged.location).toEqual({});
});

it("lets the named changes win and always sends the version it read", () => {
  const { business } = rich();
  const patch = businessPatch(business, { pending: [], goals: ["Otro"] });
  expect(patch).toMatchObject({ pending: [], goals: ["Otro"], channels: business.channels, expectedVersion: business.version });
});

it("carries the current colors, fonts and protagonists of the brand", () => {
  const { brand } = rich();
  const merged = mergeBrand(brand, brandPatch(brand, { tone: "Cercano" }));
  expect(merged).toEqual({ ...brand, tone: "Cercano" });
  expect(brandPatch(brand)).toMatchObject({ colors: brand.colors, fonts: brand.fonts, protagonists: brand.protagonists, expectedVersion: brand.version });
  const bare = mergeBrand(brand, { tone: "Cercano" });
  expect(bare.colors).toEqual([]);
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === ".next" || name.startsWith(".next")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

it("has no caller of updateBusiness or updateBrand that builds its own patch", () => {
  const root = join(import.meta.dirname, "..");
  const skip = new Set(["lib/api.ts", "lib/mock-store.ts", "lib/business-patch.ts"]);
  const offenders: string[] = [];
  let callers = 0;
  for (const dir of ["app", "components", "lib"]) {
    for (const file of sources(join(root, dir))) {
      const name = relative(root, file).replaceAll("\\", "/");
      if (skip.has(name)) continue;
      const text = readFileSync(file, "utf8");
      for (const [method, helper] of [["updateBusiness", "businessPatch"], ["updateBrand", "brandPatch"]] as const) {
        for (const call of text.matchAll(new RegExp(`api\\.${method}\\(`, "g"))) {
          callers += 1;
          const after = text.slice(call.index! + call[0].length);
          if (!new RegExp(`^\\s*[\\w.]+,\\s*${helper}\\(`).test(after)) offenders.push(name);
        }
      }
    }
  }
  expect(callers).toBeGreaterThanOrEqual(5);
  expect(offenders).toEqual([]);
});
