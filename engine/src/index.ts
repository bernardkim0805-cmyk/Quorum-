// The one entry point teammates call.
//
//   const { plan, receipt } = await runTask(task, weights, onStepDone);
//
// Everything else (splitter, pickModel, runPlan, cascade, receipt) stays inside
// the engine. See README.md for the fields.

import { runWithReceipt } from "./receipt.js";
import type { Receipt } from "./receipt.js";
import type { StepReport } from "./runPlan.js";
import type { StepType } from "./models.js";
import type { Weights } from "./types.js";

export { callModel } from "./callModel.js";
export type { ModelReply, Effort } from "./callModel.js";
export type { StepReport, PlanResult } from "./runPlan.js";
export type { Receipt } from "./receipt.js";
export type { Step, Weights } from "./types.js";
export type { StepType, Provider } from "./models.js";

// Ready-made settings for a quality/cost/speed picker.
export const WEIGHT_PRESETS: Record<"cheap" | "balanced" | "best", Weights> = {
  cheap: { quality: 0.2, cost: 0.7, speed: 0.1 },
  balanced: { quality: 0.4, cost: 0.4, speed: 0.2 },
  best: { quality: 0.8, cost: 0.1, speed: 0.1 },
};

// One row of the plan, for drawing it.
export interface PlanStep {
  id: string;
  type: StepType;
  description: string;
  dependsOn: string[]; // ids of the steps this one needs: draw an arrow from each
  critical: boolean; // the final check
  difficulty: number; // 1-3
  wave: number; // steps in the same wave ran at the same time; 0 = never ran
  model: string | null;
  status: "done" | "failed";
}

export interface Plan {
  steps: PlanStep[];
  waves: number;
  note: string; // what the planner did, in plain words
  usedFallback: boolean; // true if the planner failed and the default plan was used
}

export interface TaskResult {
  plan: Plan;
  receipt: Receipt;
}

export async function runTask(
  task: string,
  weights: Weights,
  onStepDone?: (report: StepReport) => void
): Promise<TaskResult> {
  const receipt = await runWithReceipt(task, weights, { onStepDone: onStepDone });

  // The planned steps give the arrows; the reports give what happened.
  const steps: PlanStep[] = [];
  for (const planned of receipt.engine.plan) {
    let report: StepReport | null = null;
    for (const r of receipt.engine.steps) {
      if (r.stepId === planned.id) {
        report = r;
      }
    }
    steps.push({
      id: planned.id,
      type: planned.type,
      description: planned.description,
      dependsOn: planned.dependsOn,
      critical: planned.critical,
      difficulty: planned.difficulty,
      wave: report ? report.wave : 0,
      model: report ? report.model : null,
      status: report ? report.status : "failed",
    });
  }

  const plan: Plan = {
    steps: steps,
    waves: receipt.engine.waves,
    note: receipt.engine.planNote,
    usedFallback: receipt.engine.usedFallbackPlan,
  };

  return { plan: plan, receipt: receipt };
}
