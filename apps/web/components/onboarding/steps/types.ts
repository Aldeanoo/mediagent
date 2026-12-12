import type { FlowSuggestions, OnboardingFlowDraft } from "../research-types";

export type StepErrors = Partial<Record<"name" | "goals" | "camera" | "never" | "socials", string>>;

export interface StepProps {
  draft: OnboardingFlowDraft;
  update: (patch: Partial<OnboardingFlowDraft>) => void;
  suggestions: FlowSuggestions;
  errors: StepErrors;
}
