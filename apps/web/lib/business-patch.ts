import type { Brand, Business } from "@mos/schemas";
import type { UpdateBrandInput, UpdateBusinessInput } from "./api.ts";

/**
 * The patch schemas (`UpdateBusinessBody`, `UpdateBrandBody`) are `.partial()` over fields that
 * Zod 4 fills with a default when they are missing (`goals: []`, `pending: []`, `colors: []`…),
 * and the API merges the parsed patch over the stored row. A patch that leaves one out therefore
 * resets it. Every web writer builds its patch here, so each one carries the current value of
 * every defaulted field and only changes what it names.
 */

type BusinessChanges = Omit<UpdateBusinessInput, "expectedVersion">;
type BrandChanges = Omit<UpdateBrandInput, "expectedVersion">;

/** The `Business` fields Zod fills by default; keep in sync with `packages/schemas/src/business.ts`. */
export function businessPatch(business: Business, changes: BusinessChanges = {}): UpdateBusinessInput {
  return {
    isExample: business.isExample,
    location: business.location,
    languages: business.languages,
    goals: business.goals,
    channels: business.channels,
    contact: business.contact,
    pending: business.pending,
    ...changes,
    expectedVersion: business.version,
  };
}

/** The `Brand` fields Zod fills by default. */
export function brandPatch(brand: Brand, changes: BrandChanges = {}): UpdateBrandInput {
  return {
    colors: brand.colors,
    fonts: brand.fonts,
    protagonists: brand.protagonists,
    ...changes,
    expectedVersion: brand.version,
  };
}
