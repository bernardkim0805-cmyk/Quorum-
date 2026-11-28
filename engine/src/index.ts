// The one entry point teammates call.
//
//   const { plan, receipt, events } = await runTask(task, weights, onStepDone, {
//     agents,          // the user's connected agents (required outside mock mode)
//     observer,        // optional: Bernard's learner gets every ML event
//     shadowSnapshot,  // optional: learned scores to compare against (shadow mode)
//   });
//
// Everything else (splitter, pickModel, runPlan, cascade, receipt) stays inside
// the engine. See README.md for the fields.

import { runWithReceipt } from "./receipt.js";
import type { Receipt } from "./receipt.js";
import type { StepReport } from "./runPlan.js";
import type { StepType } from "./models.js";
import type { Weights } from "./types.js";
import { getConnectedAgents, setConnectedAgents, unavailableAgents } from "./agents.js";
import type { ConnectedAgent, UnavailableAgent } from "./agents.js";
import { newRunContext } from "./events.js";
import type { EngineEvent, ObservationSink } from "./events.js";
import type { QualitySnapshot } from "./learning.js";

export { callModel } from "./callModel.js";
export type { ModelReply, Effort } from "./callModel.js";
export type { StepReport, PlanResult } from "./runPlan.js";
export type { Receipt, TokenUsage } from "./receipt.js";
export type { Step, Weights } from "./types.js";
export type { StepType, Provider } from "./models.js";

// Connected agents and adapters
export { agentsFromEnv, fromRegistration, routingCandidates, unavailableAgents, setConnectedAgents } from "./agents.js";
export type { ConnectedAgent, Candidate, UnavailableAgent, AgentProvider, AccessMode, Pricing } from "./agents.js";
export { setAdapter, makeMockAdapter } from "./adapters.js";
export type { Adapter, AdapterKind, AdapterRequest, AdapterResult } from "./adapters.js";

// ML observation and learning hooks
export { EVENT_SCHEMA_VERSION } from "./events.js";
export type { EngineEvent, AttemptEvent, CheckEvent, ShadowEvent, ObservationSink, CallRole, ExecutionOutcome, Verdict } from "./events.js";
export { makeSnapshot, seedSnapshot, jsonlFileSink } from "./learning.js";
export type { QualitySnapshot } from "./learning.js";

// Ready-made settings for a quality/cost/speed picker. Add `tokens` to any of
// them (e.g. { ...WEIGHT_PRESETS.balanced, tokens: 0.2 }) to also reward
// using fewer tokens; that only changes picks once learned token factors exist.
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

export interface RunTaskOptions {
  agents?: ConnectedAgent[]; // the user's connected agents; only these can be picked
  observer?: ObservationSink; // receives every ML event as it happens
  shadowSnapshot?: QualitySnapshot; // learned scores, compared against only
  compareSingleCall?: boolean; // default true: race against one call to the strongest agent
}

export interface TaskResult {
  runId: string;
  plan: Plan;
  receipt: Receipt;
  events: EngineEvent[]; // the same events the observer got, in order
  unavailableAgents: UnavailableAgent[]; // connected agents that were left out, and why
}

export async function runTask(
  task: string,
  weights: Weights,
  onStepDone?: (report: StepReport) => void,
  options: RunTaskOptions = {}
): Promise<TaskResult> {
  // The run owner allocates the runId.
  const ctx = newRunContext({
    observer: options.observer ?? null,
    shadow: options.shadowSnapshot ?? null,
    qualitySnapshotVersion: "seed",
  });

  const before = getConnectedAgents();
  if (options.agents) {
    setConnectedAgents(options.agents);
  }
  let receipt: Receipt;
  let left: UnavailableAgent[];
  try {
    left = unavailableAgents();
    receipt = await runWithReceipt(task, weights, {
      onStepDone: onStepDone,
      ctx: ctx,
      compareSingleCall: options.compareSingleCall,
    });
  } finally {
    if (options.agents) {
      setConnectedAgents(before);
    }
  }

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

  return { runId: ctx.runId, plan: plan, receipt: receipt, events: ctx.events, unavailableAgents: left };
}
