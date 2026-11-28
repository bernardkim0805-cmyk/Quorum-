// Shared shapes passed between the splitter, pickModel, runPlan and the UI.

import type { StepType } from "./models.js";
import type { Candidate } from "./agents.js";

// One piece of work from the splitter.
export interface Step {
  id: string; // "s1", "s2", ...
  type: StepType;
  description: string; // what this step should do, in plain words
  difficulty: number; // 1-3
  dependsOn: string[]; // ids of steps whose output this step needs
  critical: boolean; // the final check; always gets a quality-5 model
}

// How much the user cares about each thing. Meant to add up to 1.
export interface Weights {
  quality: number;
  cost: number;
  speed: number;
  tokens?: number; // optional: how much the user cares about using fewer tokens (separate from dollars)
}

// What pickModel decided for one step.
export interface ModelChoice {
  model: Candidate; // the connected agent chosen
  needed: number; // quality bar for this step, 1-5
  quality: number; // the chosen model's quality for this step type
  metBar: boolean; // false when no enabled model was good enough
  estTokensIn: number;
  estTokensOut: number;
  estCostUsd: number;
  baselineCostUsd: number; // same step on the baseline model
  savingUsd: number;
  savingPct: number; // 0-100
  score: number;
  reason: string; // plain language, shown to the user
}
