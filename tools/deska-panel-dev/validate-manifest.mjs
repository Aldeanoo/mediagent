// Checks panel.json against the rules Deska applies (https://www.deska.dev/docs/panel-mcp).
// With no argument it checks apps/deska-panel and its generator. With a folder it checks that
// folder's panel.json the same way (panel:check passes a released copy). With a .json path it
// checks that file alone against the schema subset and the listing, e.g. an older panel.json
// taken from git.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest, withheldFromListing } from "./manifest.mjs";
import { isActionAnswer } from "../../apps/deska-panel/state.js";

const defaultPanelDir = fileURLToPath(new URL("../../apps/deska-panel/", import.meta.url));
const plain = (value, max) => typeof value === "string" && value.trim().length > 0 &&
  value.length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const keys = (value, allowed, path) => {
  assert(object(value), path + " must be an object");
  for (const key of Object.keys(value)) assert(allowed.includes(key), path + ": unexpected " + key);
};
const int = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function validateSchema(schema, path, io, depth = 1) {
  assert(object(schema) && depth <= 4, path + ": invalid node or depth exceeds 4");
  const byType = {
    object: ["properties", "required", "additionalProperties"],
    string: ["maxLength", "enum", "format"],
    number: ["minimum", "maximum"],
    integer: ["minimum", "maximum"],
    boolean: [],
    array: ["items", "maxItems"],
  };
  assert(Object.hasOwn(byType, schema.type), path + ": invalid type");
  assert(depth !== 1 || schema.type === "object", path + ": root must be an object");
  keys(schema, ["type", "description", ...byType[schema.type]], path);
  if ("description" in schema) assert(plain(schema.description, 200), path);
  if (schema.type === "object") {
    assert(schema.additionalProperties === undefined || schema.additionalProperties === false, path);
    assert(object(schema.properties) && Object.keys(schema.properties).length <= 32, path);
    const required = schema.required ?? [];
    assert(Array.isArray(required) && new Set(required).size === required.length, path);
    assert(required.every(key => typeof key === "string" && Object.hasOwn(schema.properties, key)), path);
    for (const [key, property] of Object.entries(schema.properties)) {
      assert(/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key), path + "." + key);
      validateSchema(property, path + "." + key, io, depth + 1);
    }
  }
  if (schema.type === "string") {
    assert(int(schema.maxLength, 1, 4000), path);
    if ("enum" in schema) {
      assert(Array.isArray(schema.enum) && int(schema.enum.length, 1, 50), path);
      assert(new Set(schema.enum).size === schema.enum.length, path);
      assert(schema.enum.every(value => typeof value === "string" &&
        /^[A-Za-z0-9 ._-]{1,64}$/.test(value) && value.length <= schema.maxLength), path);
    }
    if ("format" in schema) {
      assert(!("enum" in schema), path + ": format never goes with enum");
      assert.equal(schema.format, io === "input" ? "deska-image" : "deska-file", path + ": format");
    }
  }
  if (schema.type === "array") {
    assert(int(schema.maxItems, 1, 100), path);
    validateSchema(schema.items, path + ".items", io, depth + 1);
  }
  if ("minimum" in schema) assert(Number.isFinite(schema.minimum), path);
  if ("maximum" in schema) assert(Number.isFinite(schema.maximum), path);
  if ("minimum" in schema && "maximum" in schema) assert(schema.minimum <= schema.maximum, path);
}

// Exercise the longest declared outputs, including escaping and multibyte text.
function largestValue(schema, fill) {
  switch (schema.type) {
    case "object":
      return Object.fromEntries(Object.entries(schema.properties)
        .map(([key, child]) => [key, largestValue(child, fill)]));
    case "array":
      return Array.from({ length: schema.maxItems }, () => largestValue(schema.items, fill));
    case "string":
      return schema.enum?.reduce((longest, value) => value.length > longest.length ? value : longest, "")
        ?? fill.repeat(schema.maxLength);
    case "integer":
      return schema.maximum ?? Number.MAX_SAFE_INTEGER;
    case "number":
      return schema.maximum ?? Number.MAX_VALUE;
    case "boolean":
      return false;
  }
}

// panels_connected, as Deska builds it: schema descriptions and empty `required` lists taken
// out, the whole list held to 8 KB, and actions kept in panel.json order while they fit. A
// loaded folder is listed under a "dev-" id of 16 characters, so the longer id is assumed.
const listingLimit = 8 * 1024;
function listedSchema(schema) {
  const { description: _note, properties, items, required, ...rest } = schema;
  return {
    ...rest,
    ...(properties && { properties: Object.fromEntries(Object.entries(properties)
      .map(([key, child]) => [key, listedSchema(child)])) }),
    ...(items && { items: listedSchema(items) }),
    ...(required?.length && { required }),
  };
}
function deskaListing(manifest) {
  const id = manifest.id.length >= 16 ? manifest.id : "dev-000000000000";
  const entries = manifest.agent.actions.map(action => ({
    name: action.name,
    kind: action.kind,
    description: action.description.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").slice(0, 300),
    input: listedSchema(action.input),
    ...(action.output && { output: listedSchema(action.output) }),
  }));
  const size = (actions, withheld) => Buffer.byteLength(JSON.stringify({ panels: [{
    panel: id, name: manifest.name, package: id,
    ...(manifest.agent.summary && { summary: manifest.agent.summary }),
    actions, ...(withheld && { withheld }),
  }] }));
  const listed = [];
  const withheld = [];
  for (const entry of entries) {
    // Counted with the largest possible "withheld" so the estimate never comes out short.
    if (size([...listed, entry], entries.length) <= listingLimit) listed.push(entry);
    else withheld.push(entry.name);
  }
  return { listed: listed.map(entry => entry.name), withheld, bytes: size(listed, withheld.length) };
}

// The Deska schema subset and the panels_connected listing. `panelDir` is where the entry
// file must exist.
function checkDeskaRules(data, panelDir) {
  keys(data, ["schema", "id", "name", "version", "description", "author", "category",
    "permissions", "sdk", "contributes", "agent"], "panel.json");
  assert(data.schema === 1 && data.sdk === 8);
  assert(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(data.id));
  assert(data.version.length <= 64 &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(data.version));
  assert(plain(data.name, 40) && plain(data.author, 40) && plain(data.description, 140));
  assert(["productivity", "media", "dev", "ambient", "other"].includes(data.category));
  assert(Array.isArray(data.permissions) && data.permissions.includes("agent") &&
    data.permissions.every(value => ["agent", "notify"].includes(value)));
  keys(data.contributes, ["panel"], "contributes");
  const panel = data.contributes.panel;
  keys(panel, ["entry", "scope", "size"], "contributes.panel");
  assert(/^[a-zA-Z0-9_-]+\.html$/.test(panel.entry) && existsSync(resolve(panelDir, panel.entry)));
  assert(["workspace", "global"].includes(panel.scope));
  keys(panel.size, ["width", "height"], "contributes.panel.size");
  assert(int(panel.size.width, 120, 4000) && int(panel.size.height, 120, 4000));
  keys(data.agent, ["summary", "actions"], "agent");
  assert(plain(data.agent.summary, 200));
  assert(Array.isArray(data.agent.actions) && int(data.agent.actions.length, 1, 16));
  const names = new Set();
  for (const action of data.agent.actions) {
    keys(action, ["name", "description", "kind", "input", "output"], "agent.actions");
    assert(/^[a-z][a-z0-9_]{0,39}$/.test(action.name) && !names.has(action.name), action.name);
    assert((data.id.replaceAll("-", "_") + "__" + action.name).length <= 64, action.name + ": tool name over 64");
    names.add(action.name);
    assert(plain(action.description, 300), action.name);
    assert(["read", "write"].includes(action.kind), action.name);
    validateSchema(action.input, action.name + ".input", "input");
    if (action.kind === "read") {
      validateSchema(action.output, action.name + ".output", "output");
    } else {
      assert(!("output" in action), action.name);
    }
  }
  const listing = deskaListing(data);
  assert.deepEqual(listing.withheld, withheldFromListing.filter(name => names.has(name)),
    "Deska would withhold a different set of actions than withheldFromListing in tools/deska-panel-dev/manifest.mjs. " +
    "Reorder or shrink the actions, or update that list on purpose.");
  return { actionCount: names.size, listing };
}

/** Checks one panel.json file alone: the Deska schema subset and the listing. */
export function validateManifestFile(file) {
  const data = JSON.parse(readFileSync(resolve(file), "utf8"));
  return { ...checkDeskaRules(data, defaultPanelDir), manifest: data };
}

/** Checks a panel folder: the Deska rules, the panel's answer limits and the generator. */
export function validateManifest(panelDir = defaultPanelDir) {
  const resolvedDir = resolve(panelDir);
  const data = JSON.parse(readFileSync(resolve(resolvedDir, "panel.json"), "utf8"));
  const result = checkDeskaRules(data, resolvedDir);
  for (const action of data.agent.actions) {
    if (action.kind === "read") {
      for (const fill of ["\u0001", "<", "漢"]) {
        assert(isActionAnswer(action.name, largestValue(action.output, fill)), action.name + ": oversized output");
      }
    } else {
      assert(isActionAnswer(action.name, { ok: true, revision: "9".repeat(64) }), action.name);
    }
  }
  assert.deepEqual(data, manifest, "Manifest drift. Run pnpm exec tsx tools/deska-panel-dev/manifest.mjs --write");
  return { ...result, manifest: data };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  const file = target?.toLowerCase().endsWith(".json");
  const { actionCount, listing } = file ? validateManifestFile(target) : validateManifest(target ?? defaultPanelDir);
  console.log(`panels_connected: ${listing.listed.length} of ${actionCount} actions in ${listing.bytes}/${listingLimit} B.` +
    (listing.withheld.length ? ` Withheld (${listing.withheld.length}): ${listing.withheld.join(", ")}.` : ""));
  console.log(file
    ? `Validated ${actionCount} actions of ${target} against the Deska schema subset and listing.`
    : `Validated ${actionCount} Marketing OS actions against the Deska schema subset, its listing and shared contracts.`);
}
