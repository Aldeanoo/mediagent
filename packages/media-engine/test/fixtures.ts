import { basename } from "node:path";
import { MediaAsset, newId } from "@mos/schemas";
import { probe } from "../src/index.ts";

export async function register(path: string, businessId = newId("business")) {
  return MediaAsset.parse({
    ...await probe(path), id: newId("asset"), businessId, fileName: basename(path),
    originalPath: path, importedAt: new Date().toISOString(),
  });
}
