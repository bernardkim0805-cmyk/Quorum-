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
import type { Step, Weights } from "./types.js";
import { getConnectedAgents, unavailableAgents, routingCandidates } from "./agents.js";
import type { ConnectedAgent, UnavailableAgent } from "./agents.js";
import { newRunContext, flushObservations } from "./events.js";
import type { EngineEvent, ObservationSink } from "./events.js";
import type { QualitySnapshot } from "./learning.js";
import { currentAdapter } from "./adapters.js";
import type { Adapter, AdapterKind } from "./adapters.js";
import { withEnvironment } from "./runtime.js";
import type { RunEnvironment } from "./runtime.js";
import type { RunContext } from "./events.js";
import { splitTask } from "./splitter.js";
import type { SplitResult } from "./splitter.js";
import { pickModel } from "./pickModel.js";

export { callModel } from "./callModel.js";
export type { ModelReply, Effort } from "./callModel.js";
export type { StepReport, PlanResult } from "./runPlan.js";
export type { Receipt, TokenUsage } from "./receipt.js";
export type { Step, Weights } from "./types.js";
export type { StepType, Provider } from "./models.js";

// Connected agents and adapters
export { agentsFromEnv, fromRegistration, routingCandidates, unavailableAgents, setConnectedAgents } from "./agents.js";
export type { ConnectedAgent, Candidate, UnavailableAgent, AgentProvider, AccessMode, Pricing } from "./agents.js";
export { setAdapter, makeMockAdapter, createDispatchAdapter } from "./adapters.js";
export type { Adapter, AdapterKind, AdapterRequest, AdapterResult } from "./adapters.js";

// ML observation and learning hooks
export { EVENT_SCHEMA_VERSION } from "./events.js";
export type { EngineEvent, AttemptEvent, CheckEvent, ShadowEvent, ProgressEvent, ObservationSink, CallRole, ExecutionOutcome, Verdict } from "./events.js";
export { makeSnapshot, seedSnapshot, jsonlFileSink } from "./learning.js";
export type { QualitySnapshot } from "./learning.js";
export { createLearningObserver } from "./feedback.js";
export type { LearningCommand } from "./feedback.js";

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
  assignedAgentId: string | null;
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
  compareSingleCall?: boolean; // opt in to the separate receipt experiment
  adapters?: Partial<Record<AdapterKind, Adapter | null>>;
  requestId?: string;
  runId?: string; // supplied by the host when it already owns the run
  signal?: AbortSignal;
  maxParallelAgents?: number;
  executionApproved?: boolean; // explicit prior authorization from the host
  approvePlan?: (plan: PreparedTask) => boolean | Promise<boolean>;
}

export interface TaskResult {
  runId: string;
  plan: Plan;
  receipt: Receipt;
  events: EngineEvent[]; // the same events the observer got, in order
  unavailableAgents: UnavailableAgent[]; // connected agents that were left out, and why
  status: "completed" | "failed" | "cancelled" | "unresolved";
  observationDelivery: { failed: number; dropped: number; pending: number };
}

export interface PreparedStep extends Step {
  assignedAgentId: string;
  model: string;
  estimatedTokens: number;
}

export interface PreparedTask {
  readonly runId: string;
  readonly requestId: string;
  readonly task: string;
  readonly weights: Readonly<Weights>;
  readonly steps: readonly PreparedStep[];
  readonly usedFallback: boolean;
  readonly note: string;
  readonly events: readonly EngineEvent[]; // planning usage already incurred
  readonly assignmentsProvisional: true; // dependency output may change later picks
}

interface PreparedState {
  ctx: RunContext;
  environment: RunEnvironment;
  split: SplitResult;
  task: string;
  weights: Weights;
  left: UnavailableAgent[];
  compare: boolean;
}
const preparedStates = new WeakMap<PreparedTask, PreparedState>();

function environmentFor(options: RunTaskOptions): RunEnvironment {
  const agents = options.agents === undefined ? getConnectedAgents() : structuredClone(options.agents);
  const ids = new Set<string>();
  for (const agent of agents ?? []) {
    if (!agent.agentId || !agent.modelId || ids.has(agent.agentId)) throw new Error("Invalid or duplicate connected agent identity");
    ids.add(agent.agentId);
    for (const score of Object.values(agent.quality ?? {})) {
      if (!Number.isFinite(score) || score! < 1 || score! > 5) throw new Error("Agent quality must be between 1 and 5");
    }
    if (agent.speed !== undefined && (!Number.isFinite(agent.speed) || agent.speed < 1 || agent.speed > 5)) throw new Error("Agent speed must be between 1 and 5");
  }
  const adapters: RunEnvironment["adapters"] = {};
  for (const kind of ["api", "cli", "local"] as const) {
    adapters[kind] = options.adapters && kind in options.adapters ? options.adapters[kind] : currentAdapter(kind);
    if (adapters[kind] && adapters[kind]!.kind !== kind) throw new Error("Adapter kind mismatch");
  }
  return { agents, adapters };
}

export async function prepareTask(task: string, weights: Weights, options: RunTaskOptions = {}): Promise<PreparedTask> {
  if (options.maxParallelAgents !== undefined && (!Number.isSafeInteger(options.maxParallelAgents) || options.maxParallelAgents < 1 || options.maxParallelAgents > 32)) throw new Error("Invalid parallel agent limit");
  if (!task.trim()) throw new Error("A task is required");
  const copiedWeights = { ...weights };
  const values = [weights.quality, weights.cost, weights.speed, weights.tokens ?? 0];
  if (values.some((n) => !Number.isFinite(n) || n < 0 || n > 1) || values.reduce((a, b) => a + b, 0) <= 0) throw new Error("Invalid routing weights");
  const environment = environmentFor(options);
  const ctx = newRunContext({ runId: options.runId, requestId: options.requestId, signal: options.signal, maxParallelAgents: options.maxParallelAgents, observer: options.observer, shadow: options.shadowSnapshot });
  return withEnvironment(environment, async () => {
    try {
      if (ctx.signal.aborted) throw new Error("Planning cancelled");
      if (!routingCandidates().length) throw new Error("No connected agents are available");
      const split = await splitTask(task, ctx);
      if (ctx.signal.aborted) throw new Error("Planning cancelled");
      const steps = split.steps.map((step) => {
        const choice = pickModel(step, task + "\n" + step.description, copiedWeights);
        return { ...structuredClone(step), assignedAgentId: choice.model.agentId, model: choice.model.modelId, estimatedTokens: choice.estTokensIn + choice.estTokensOut };
      });
      for (const step of steps) { Object.freeze(step.dependsOn); Object.freeze(step); }
      const prepared: PreparedTask = Object.freeze({ runId: ctx.runId, requestId: ctx.requestId, task, weights: Object.freeze(copiedWeights), steps: Object.freeze(steps), usedFallback: split.usedFallback, note: split.note, events: Object.freeze([...ctx.events]), assignmentsProvisional: true as const });
      preparedStates.set(prepared, { ctx, environment, split: structuredClone(split), task, weights: copiedWeights, left: unavailableAgents(), compare: options.compareSingleCall === true });
      return prepared;
    } finally {
      await flushObservations(ctx);
    }
  });
}

// Only this exact in-process prepared handle is executable, once, after approval.
export async function executeTask(prepared: PreparedTask, options: { approved: boolean; onStepDone?: (report: StepReport) => unknown }): Promise<TaskResult> {
  const state = preparedStates.get(prepared);
  if (!state) throw new Error("Plan is unknown or was already executed");
  if (options.approved !== true) throw new Error("Plan approval required");
  preparedStates.delete(prepared);
  const { ctx, environment, split, task, weights, left, compare } = state;
  return withEnvironment(environment, async () => {
    let receipt: Receipt;
    try {
      receipt = await runWithReceipt(task, weights, { prepared: split, ctx, onStepDone: options.onStepDone, compareSingleCall: compare });
    } finally {
      await flushObservations(ctx);
    }
    return taskResult(receipt!, ctx, left);
  });
}

// Structural match for the shared OrchestrationPlan, without importing another
// feature's implementation or changing its exported contracts.
export function toOrchestrationPlan(prepared: PreparedTask) {
  return { requestId: prepared.requestId, rationale: prepared.note, workItems: prepared.steps.map((s) => ({ id: s.id, title: s.description, description: s.description, assignedAgentId: s.assignedAgentId, estimatedTokens: s.estimatedTokens, status: "queued" as const, dependsOn: [...s.dependsOn] })) };
}

export async function runTask(task: string, weights: Weights, onStepDone?: (report: StepReport) => unknown, options: RunTaskOptions = {}): Promise<TaskResult> {
  const prepared = await prepareTask(task, weights, options);
  const approved = options.approvePlan ? await options.approvePlan(prepared) : options.executionApproved === true || process.env.MOCK_AI === "true";
  if (!approved) {
    preparedStates.delete(prepared);
    throw new Error("Plan approval required; use prepareTask then executeTask, or supply approvePlan");
  }
  return executeTask(prepared, { approved: true, onStepDone });
}

function taskResult(receipt: Receipt, ctx: RunContext, left: UnavailableAgent[]): TaskResult {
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
      assignedAgentId: report?.agentId ?? null,
    });
  }

  const plan: Plan = {
    steps: steps,
    waves: receipt.engine.waves,
    note: receipt.engine.planNote,
    usedFallback: receipt.engine.usedFallbackPlan,
  };

  const reports = receipt.engine.steps;
  const unknownEffects = ctx.events.some((e) => e.kind === "attempt" && e.effectState === "unknown");
  const status = unknownEffects || reports.some((r) => r.executionOutcome === "unknown") ? "unresolved" : ctx.signal.aborted ? "cancelled" : reports.some((r) => r.status === "failed") ? "failed" : "completed";
  return { runId: ctx.runId, plan, receipt, events: [...ctx.events], unavailableAgents: left, status,
    observationDelivery: { failed: ctx.observationFailures, dropped: ctx.observationDrops, pending: ctx.pending.size } };
}
