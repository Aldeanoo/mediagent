import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { DEFERRED_TOPICS, ONBOARDING_QUESTIONS } from "../components/onboarding/options.ts";
import { PROFILE_DEFERRED_KEYS } from "../lib/profile-requirements.ts";

const skill = readFileSync(path.resolve(import.meta.dirname, "../../../skills/business-onboarding/SKILL.md"), "utf8");

function section(title: string): string {
  const start = skill.indexOf(`\n## ${title}`);
  expect(start, `section ${title}`).toBeGreaterThan(-1);
  const next = skill.indexOf("\n## ", start + 1);
  return skill.slice(start, next === -1 ? undefined : next).toLowerCase();
}

it("asks, in its rounds, every question the web onboarding asks", () => {
  const rounds = section("Rondas");
  for (const question of ONBOARDING_QUESTIONS) {
    expect(rounds, question.id).toContain(question.skillPhrase.toLowerCase());
  }
  // Nine questions: the numbered ones of the three rounds.
  const numbered = [...skill.matchAll(/^\d\. /gm)];
  expect(numbered.length).toBeGreaterThanOrEqual(9);
  expect(rounds).toContain("9. ");
  expect(rounds).not.toContain("10. ");
});

it("does not ask, in its rounds, anything the web leaves for Completa tu perfil", () => {
  const rounds = section("Rondas");
  for (const topic of DEFERRED_TOPICS) expect(rounds, topic).not.toContain(topic);
});

it("tells the agent to write the same pending keys as the web, and points to Completa tu perfil", () => {
  const later = section("Lo que queda para después");
  for (const key of PROFILE_DEFERRED_KEYS) expect(later, key).toContain(`\`${key.toLowerCase()}\``);
  expect(later).toContain("completa tu perfil");
});
