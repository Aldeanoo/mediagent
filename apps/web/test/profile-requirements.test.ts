import type { BusinessBundle } from "@mos/schemas";
import { expect, it } from "vitest";
import { createInitialMockState } from "../lib/mock-data.ts";
import {
  ACTION_REQUIREMENTS,
  clearedPending,
  COMPLETE_PROFILE_HREF,
  missingForAction,
  pendingAfterGroupSave,
  PROFILE_DEFERRED_KEYS,
  PROFILE_GROUP_IDS,
  PROFILE_GROUPS,
  profileProgress,
} from "../lib/profile-requirements.ts";
import { PENDING_FIELD_LABELS } from "../lib/utils.ts";

function bundle(change: (b: BusinessBundle) => void = () => {}): BusinessBundle {
  const base = structuredClone(createInitialMockState().businesses[0]!);
  base.business.pending = [];
  base.business.contact = { phone: "+34 600 000 000", email: "hola@example.test", hours: "Mar-Dom 13-16", social: {} };
  base.business.location = { city: "Valencia", address: "Calle Mayor 1" };
  base.business.socialLinks = { instagram: "https://instagram.com/fuoco" };
  base.brand.logoPath = "brand/logo.png";
  base.brand.colors = ["#9E3321"];
  change(base);
  return base;
}

const incomplete = () =>
  bundle((b) => {
    b.business.contact = { social: {} };
    b.business.location = {};
    b.business.socialLinks = {};
    b.brand.logoPath = undefined;
    b.brand.colors = [];
    b.brand.protagonists = [];
    b.business.pending = [...PROFILE_DEFERRED_KEYS];
  });

it("needs nothing from a complete profile", () => {
  const full = bundle();
  for (const action of Object.keys(ACTION_REQUIREMENTS) as Array<keyof typeof ACTION_REQUIREMENTS>) {
    expect(missingForAction(action, full)).toEqual([]);
  }
  expect(profileProgress(full)).toMatchObject({ done: 9, total: 9, pendingGroups: [] });
});

it("names, in the action's own order, the groups an incomplete profile lacks", () => {
  const empty = incomplete();
  expect(missingForAction("generate-website", empty).map((g) => g.id)).toEqual(["contact", "location", "brand-visual"]);
  expect(missingForAction("create-piece", empty).map((g) => g.id)).toEqual(["subtitles", "closing-card", "color-profile"]);
  expect(missingForAction("revise-content", empty).map((g) => g.id)).toEqual(["subtitles", "closing-card", "protagonists"]);
  expect(missingForAction("sync-analytics", empty).map((g) => g.id)).toEqual(["socials"]);
  expect(missingForAction("generate-website", empty)[0]).toEqual({ id: "contact", label: "Contacto" });
});

it("reads facts for data groups and the pending key for groups that only have defaults", () => {
  // A data group is not done by a pending key alone, and a default group is not done by a default value.
  const noPhoneOrEmail = bundle((b) => {
    b.business.contact = { hours: "Mar-Dom", social: {} };
  });
  expect(missingForAction("generate-website", noPhoneOrEmail).map((g) => g.id)).toEqual(["contact"]);

  const defaultsUntouched = bundle((b) => {
    b.business.pending = ["preferences.subtitles"];
  });
  expect(missingForAction("create-piece", defaultsUntouched).map((g) => g.id)).toEqual(["subtitles"]);
  expect(missingForAction("revise-content", defaultsUntouched).map((g) => g.id)).toEqual(["subtitles"]);

  const withProtagonist = bundle((b) => {
    b.business.pending = ["brand.protagonists"];
    b.brand.protagonists = [{ name: "Mario", mustAppear: true }];
  });
  expect(missingForAction("revise-content", withProtagonist)).toEqual([]);
});

it("counts progress out of the nine groups", () => {
  const progress = profileProgress(incomplete());
  expect(progress.total).toBe(9);
  expect(progress.done).toBe(0);
  expect(progress.pendingGroups).toEqual(PROFILE_GROUP_IDS);
  const one = bundle((b) => {
    b.business.pending = PROFILE_DEFERRED_KEYS.filter((key) => key !== "preferences.music");
    b.business.contact = { social: {} };
  });
  expect(profileProgress(one).pendingGroups).not.toContain("music");
});

it("clears a pending key once its value exists and keeps the rest, including unknown keys", () => {
  const b = bundle((x) => {
    x.business.contact = { phone: "+34 600 000 000", social: {} };
    x.business.sector = "Pizzería";
    x.brand.logoPath = undefined;
  });
  expect(
    clearedPending(["contact.phone", "contact.email", "sector", "brand.logoPath", "preferences.music", "custom.key"], b),
  ).toEqual(["contact.email", "brand.logoPath", "preferences.music", "custom.key"]);
});

it("marks a default group done on save even when it keeps its defaults, and never touches the other groups", () => {
  const b = bundle();
  const pending = ["preferences.subtitles", "preferences.music", "contact.phone"];
  expect(pendingAfterGroupSave(pending, "subtitles", b)).toEqual(["preferences.music"]);
  // A data group only clears what now has a value.
  const noPhone = bundle((x) => {
    x.business.contact = { social: {} };
  });
  expect(pendingAfterGroupSave(["contact.phone", "preferences.music"], "contact", noPhone)).toEqual(["contact.phone", "preferences.music"]);
});

it("labels every pending key the groups use, and links to the profile subview", () => {
  for (const id of PROFILE_GROUP_IDS) {
    expect(PROFILE_GROUPS[id].label).toBeTruthy();
    for (const key of PROFILE_GROUPS[id].pendingKeys) expect(PENDING_FIELD_LABELS[key], key).toBeTruthy();
  }
  expect(COMPLETE_PROFILE_HREF).toBe("/app/settings?tab=complete-profile");
});
