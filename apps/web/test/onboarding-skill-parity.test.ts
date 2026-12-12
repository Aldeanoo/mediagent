import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import {
  AUDIENCE_OPTIONS,
  CONTENT_LANGUAGE_OPTIONS,
  DEFERRED_TOPICS,
  GOAL_OPTIONS,
  NEVER_OPTIONS,
  NEVER_RULE_MAX_LENGTH,
  ONBOARDING_QUESTIONS,
  SECTOR_OPTIONS,
  TONE_OPTIONS,
  type OnboardingQuestionId,
} from "../components/onboarding/options.ts";
import { SOCIAL_NETWORKS } from "../lib/channels.ts";
import { PROFILE_DEFERRED_KEYS } from "../lib/profile-requirements.ts";

const skill = readFileSync(path.resolve(import.meta.dirname, "../../../skills/business-onboarding/SKILL.md"), "utf8");

function section(title: string): string {
  const start = skill.indexOf(`\n## ${title}`);
  expect(start, `section ${title}`).toBeGreaterThan(-1);
  const next = skill.indexOf("\n## ", start + 1);
  return skill.slice(start, next === -1 ? undefined : next).toLowerCase();
}

/** The numbered questions of "Rondas": number → its text, with the sub-bullets that belong to it. */
function questions(): Map<number, string> {
  const rounds = section("Rondas");
  const found = new Map<number, string>();
  let current: number | null = null;
  for (const line of rounds.split("\n")) {
    const numbered = /^(\d+)\. /.exec(line);
    if (numbered) {
      current = Number(numbered[1]);
      expect(found.has(current), `question ${current} appears twice`).toBe(false);
      found.set(current, line);
    } else if (current !== null && line.trim() && !line.startsWith("**")) {
      found.set(current, `${found.get(current)}\n${line}`);
    }
  }
  return found;
}

/** Backticked items right after `label:` (the skill writes every option list that way, exactly as the chip label). */
function listAfter(text: string, label: string): string[] {
  const match = new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*((?:\`[^\`]+\`(?:,\\s*(?:u |o )?)?\\s*)+)`, "i").exec(text);
  expect(match, `"${label}:" list`).not.toBeNull();
  return [...match![1]!.matchAll(/`([^`]+)`/g)].map((item) => item[1]!);
}

const labels = (options: ReadonlyArray<{ label: string }>) => options.map((option) => option.label.toLowerCase());
const lowered = (items: string[]) => items.map((item) => item.toLowerCase());

it("asks the nine questions in the same order as the web, one numbered question each", () => {
  const asked = questions();
  expect([...asked.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(ONBOARDING_QUESTIONS).toHaveLength(9);
  ONBOARDING_QUESTIONS.forEach((question, index) => {
    expect(asked.get(index + 1), `question ${index + 1} is ${question.id}`).toContain(question.skillPhrase.toLowerCase());
  });
});

const optionLists: Array<{ id: OnboardingQuestionId; label: string; expected: string[] }> = [
  { id: "sector", label: "Opciones", expected: labels(SECTOR_OPTIONS) },
  { id: "language", label: "Opciones", expected: labels(CONTENT_LANGUAGE_OPTIONS) },
  { id: "language", label: "Códigos de `languages.content`", expected: CONTENT_LANGUAGE_OPTIONS.map((option) => option.value) },
  { id: "audience", label: "Opciones", expected: labels(AUDIENCE_OPTIONS) },
  { id: "goals", label: "Opciones", expected: labels(GOAL_OPTIONS) },
  { id: "tone", label: "Opciones", expected: labels(TONE_OPTIONS) },
  { id: "socials", label: "Redes", expected: SOCIAL_NETWORKS.filter((network) => network.inOnboarding).map((network) => network.label.toLowerCase()) },
  { id: "camera", label: "Opciones", expected: labels(NEVER_OPTIONS) },
];

it.each(optionLists)("offers the same $label for $id as the web chips, in the same order", ({ id, label, expected }) => {
  const index = ONBOARDING_QUESTIONS.findIndex((question) => question.id === id);
  const text = questions().get(index + 1)!;
  expect(lowered(listAfter(text, label))).toEqual(expected);
});

it("keeps the limits of the web: the size of the 'never' rule, picks per question and the camera answer", () => {
  const asked = questions();
  expect(asked.get(9)).toContain(`${NEVER_RULE_MAX_LENGTH} caracteres`);
  expect(asked.get(5)).toContain("hasta tres");
  expect(asked.get(7)).toContain("hasta tres");
  expect(asked.get(6)).toContain("de uno a tres");
  expect(asked.get(6)).toContain("obligatorios");
  expect(asked.get(9)).toContain("obligatoria");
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
