import { beforeEach, expect, it } from "vitest";
import { buildCreateBusinessFromFlow, emptyFlowDraft } from "../components/onboarding/research-types.ts";
import { mockStore, resetMockState } from "../lib/mock-store.ts";

beforeEach(() => {
  localStorage.clear();
  resetMockState();
});

it("keeps the first rule and the pending groups the onboarding sends when it creates a business", () => {
  const draft = emptyFlowDraft();
  draft.name = "Fuoco Lento";
  draft.goals = ["Conseguir más clientes"];
  draft.dialogueLed = true;
  draft.never = [{ text: "precios en pantalla", scope: "copy" }];
  const built = buildCreateBusinessFromFlow(draft, true);
  if ("error" in built) throw new Error(built.error);

  const bundle = mockStore.createBusiness(built.payload);

  expect(bundle.preferences.rules).toHaveLength(1);
  expect(bundle.preferences.rules[0]).toMatchObject({
    text: "No quiero ver nunca: precios en pantalla.",
    scope: "copy",
    source: { kind: "onboarding" },
    active: true,
  });
  expect(bundle.preferences.editing.dialogueLed).toBe(true);
  expect(bundle.preferences.editing.subtitles.activeWordColor).toBe("#E53935");
  expect(bundle.business.pending).toContain("preferences.subtitles");
  expect(bundle.business.channels).toEqual([]);
  const stored = mockStore.getBusiness(bundle.business.id);
  expect(stored.preferences.rules[0]?.id).toBe(bundle.preferences.rules[0]?.id);
});
