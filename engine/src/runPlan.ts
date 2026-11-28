// Runs a plan: ready steps go out in parallel waves.
//
// A step is ready when every step it depends on is done. Each wave runs its
// ready steps in groups of MAX_PARALLEL. A step that errors is retried once on
// a backup agent. No new wave starts once spending passes MAX_BUDGET_USD.
// Only connected agents are used (agents.ts); every call goes through
// callAgent() (adapters.ts), which records an AttemptEvent for the ML checker.
// Steps that can never run (a dependency failed, budget ran out) are marked
// failed with the reason, so the UI can show why.
//
// onStepDone(report) fires once per step, for Bernard's logger and Kenneth's UI.

import "dotenv/config";
import type { Effort } from "./callModel.js";
import { expectedOutputTokens } from "./models.js";
import type { Provider, StepType } from "./models.js";
import { routingCandidates, capableOf } from "./agents.js";
import type { AgentProvider, Candidate } from "./agents.js";
import { callAgent, AgentCallError } from "./adapters.js";
import type { AgentReply } from "./adapters.js";
import { newRunContext, newId, record, deliver } from "./events.js";
import type { RunContext, Verdict, ExecutionOutcome } from "./events.js";
import { applySnapshot } from "./learning.js";
import { pickModel, estimateCost, countTokens, getBaselineModel } from "./pickModel.js";
import { buildSystemPrompt } from "./prompts.js";
import { isBorderline, quickCheck, pickUpgrade } from "./cascade.js";
import type { Step, Weights } from "./types.js";

export type StepStatus = "waiting" | "done" | "failed";

// What one step did. Sent to onStepDone and returned in the result.
export interface StepReport {
  stepId: string;
  type: StepType;
  description: string;
  status: "done" | "failed";
  wave: number; // 0 if it never ran
  provider: Provider | AgentProvider | null; // API provider for api-key agents, else the agent's provider
  model: string | null; // the model that produced the output
  firstChoice: string | null; // what pickModel chose (differs from model if retried)
  retried: boolean;
  effort: Effort | null;
  freeTier: boolean; // final model is on a free tier (Groq); costUsd is still at list price
  needed: number; // quality bar
  quality: number; // quality of the model used, for this step type
  metBar: boolean;
  tokensIn: number; // of the call that produced `output`
  tokensOut: number; // of the call that produced `output`, includes thinking
  costUsd: number; // everything this step spent: answer + check + redo
  extraCostUsd: number; // the part of costUsd spent on checking and a thrown-away answer
  baselineCostUsd: number; // the final answer's tokens at the baseline model's prices
  latencyMs: number;
  output: string;
  reason: string; // why this model, in plain words
  error: string | null;
  // From cascade.ts
  checked: boolean; // true if the answer got a quick check
  checkNote: string | null; // what the checker said
  upgradedFrom: string | null; // model whose answer failed the check and was replaced
  // Added after v1 (new fields only; nothing above changed):
  agentId: string | null; // the connected agent that produced the final output
  finalAttemptId: string | null; // links to the AttemptEvent for that output
  qualityVerdict?: Verdict; // final answer's assessment, separate from execution status
  executionOutcome?: ExecutionOutcome;
}

export interface PlanResult {
  reports: StepReport[]; // same order as the plan
  totalCost: number;
  totalBaseline: number;
  savedPercent: number;
  totalMs: number;
  waves: number;
  stoppedForBudget: boolean;
}

function maxParallel(): number {
  const n = Number(process.env.MAX_PARALLEL);
  return n >= 1 ? Math.floor(n) : 4;
}

function maxDepChars(): number {
  const n = Number(process.env.MAX_DEP_CHARS);
  return n >= 1 ? Math.floor(n) : 6000;
}

function maxBudget(): number {
  const raw = process.env.MAX_BUDGET_USD;
  if (raw === undefined || raw === "") {
    return 0.5;
  }
  const n = Number(raw);
  return n >= 0 ? n : 0.5;
}

// Waiting steps whose dependencies are all done.
export function getReadySteps(steps: Step[], status: Record<string, StepStatus>): Step[] {
  const ready: Step[] = [];
  for (const step of steps) {
    if (status[step.id] !== "waiting") {
      continue;
    }
    let allDone = true;
    for (const dep of step.dependsOn) {
      if (status[dep] !== "done") {
        allDone = false;
      }
    }
    if (allDone) {
      ready.push(step);
    }
  }
  return ready;
}

// What the model sees: the student's task, the outputs this step needs, then its job.
export function buildInput(task: string, step: Step, steps: Step[], outputs: Record<string, string>): string {
  const limit = maxDepChars();
  let input = "TASK FROM THE STUDENT:\n" + task + "\n\n";

  for (const depId of step.dependsOn) {
    let depType = "";
    for (const s of steps) {
      if (s.id === depId) {
        depType = s.type;
      }
    }
    let text = outputs[depId] || "";
    if (text.length > limit) {
      text = text.slice(0, limit) + "\n[...cut to " + limit + " characters]";
    }
    input = input + "OUTPUT OF STEP " + depId + " (" + depType + "):\n" + text + "\n\n";
  }

  input = input + "YOUR STEP: " + step.description;
  return input;
}

// Backup after a failure: the cheapest other enabled model at least as good as
// the one that failed. If none is that good, the best remaining enabled model.
//
// Models from a DIFFERENT provider are tried first: if the failure was an
// outage, a rate limit or an empty account, the same provider would fail too.
// Same-provider models are only used when no other provider is switched on.
export function pickBackup(step: Step, failed: Candidate, inputText: string): Candidate | null {
  const otherProviders: Candidate[] = [];
  const sameProvider: Candidate[] = [];
  for (const model of capableOf(routingCandidates(), step.type)) {
    if (model.agentId === failed.agentId) {
      continue;
    }
    if (model.provider === failed.provider) {
      sameProvider.push(model);
    } else {
      otherProviders.push(model);
    }
  }

  if (otherProviders.length > 0) {
    return chooseBackup(step, failed, inputText, otherProviders);
  }
  return chooseBackup(step, failed, inputText, sameProvider);
}

function chooseBackup(step: Step, failed: Candidate, inputText: string, pool: Candidate[]): Candidate | null {
  const tokensIn = countTokens(inputText);
  const tokensOut = expectedOutputTokens[step.type];
  const failedQ = failed.quality[step.type];

  let cheapestGoodEnough: Candidate | null = null;
  let bestRemaining: Candidate | null = null;

  for (const model of pool) {
    const q = model.quality[step.type];
    const cost = estimateCost(model, tokensIn, tokensOut);

    if (q >= failedQ) {
      if (cheapestGoodEnough === null || cost < estimateCost(cheapestGoodEnough, tokensIn, tokensOut)) {
        cheapestGoodEnough = model;
      }
    }

    if (bestRemaining === null) {
      bestRemaining = model;
    } else {
      const bestQ = bestRemaining.quality[step.type];
      if (q > bestQ || (q === bestQ && cost < estimateCost(bestRemaining, tokensIn, tokensOut))) {
        bestRemaining = model;
      }
    }
  }

  if (cheapestGoodEnough !== null) {
    return cheapestGoodEnough;
  }
  return bestRemaining;
}

function shortError(err: unknown): string {
  return err instanceof AgentCallError ? (err.category ?? err.outcome) : "execution_error";
}

function emptyReport(step: Step): StepReport {
  return {
    stepId: step.id,
    type: step.type,
    description: step.description,
    status: "failed",
    wave: 0,
    provider: null,
    model: null,
    firstChoice: null,
    retried: false,
    effort: null,
    freeTier: false,
    needed: 0,
    quality: 0,
    metBar: false,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    extraCostUsd: 0,
    baselineCostUsd: 0,
    latencyMs: 0,
    output: "",
    reason: "",
    error: null,
    checked: false,
    checkNote: null,
    upgradedFrom: null,
    agentId: null,
    finalAttemptId: null,
  };
}

async function executeStep(
  step: Step,
  task: string,
  steps: Step[],
  outputs: Record<string, string>,
  weights: Weights,
  wave: number,
  ctx: RunContext = newRunContext()
): Promise<StepReport> {
  const report = emptyReport(step);
  report.wave = wave;

  const input = buildInput(task, step, steps, outputs);
  let choice;
  try {
    choice = pickModel(step, input, weights);
  } catch (err) {
    // No connected agent can do this step: fail the step, not the whole run.
    report.error = shortError(err);
    return report;
  }
  const effort: Effort = step.difficulty === 1 ? "low" : "medium";
  const system = buildSystemPrompt(step.type);

  report.firstChoice = choice.model.name;
  report.effort = effort;
  report.needed = choice.needed;
  report.reason = choice.reason;

  // Shadow mode: what would the learned scores have picked? Recorded, never used.
  if (ctx.shadow !== null) {
    let shadowPick: Candidate | null = null;
    try {
      shadowPick = pickModel(step, input, weights, applySnapshot(routingCandidates(), ctx.shadow)).model;
    } catch (err) {
      shadowPick = null;
    }
    record(ctx, {
      kind: "shadow",
      schemaVersion: 1,
      eventId: newId(),
      runId: ctx.runId,
      stepId: step.id,
      stepType: step.type,
      snapshotVersion: ctx.shadow.version,
      liveAgentId: choice.model.agentId,
      liveModelId: choice.model.modelId,
      shadowAgentId: shadowPick ? shadowPick.agentId : null,
      shadowModelId: shadowPick ? shadowPick.modelId : null,
      agree: shadowPick !== null && shadowPick.agentId === choice.model.agentId,
    });
  }

  record(ctx, { kind: "progress", schemaVersion: 1, eventId: newId(), runId: ctx.runId, stepId: step.id, agentId: choice.model.agentId, status: "running", qualityVerdict: "UNKNOWN" });
  const ids = { stepId: step.id, stepType: step.type, invocationId: newId(), difficulty: step.difficulty, dependencyCount: step.dependsOn.length };
  let used: Candidate = choice.model;
  let reply: AgentReply;
  let attemptNumber = 1;
  const started = Date.now();

  try {
    reply = await callAgent(used, "execution", system, input, effort, ctx, { ...ids, attemptNumber: 1 });
  } catch (firstErr) {
    if (firstErr instanceof AgentCallError && (ctx.signal.aborted || firstErr.effectState === "unknown" || firstErr.outcome === "cancelled")) {
      report.executionOutcome = firstErr.effectState === "unknown" ? "unknown" : "cancelled";
      report.error = shortError(firstErr);
      return report;
    }
    const firstAttemptId = firstErr instanceof AgentCallError ? firstErr.attemptId : null;
    const backup = pickBackup(step, used, input);
    if (backup === null) {
      report.error = used.name + " failed (" + shortError(firstErr) + ") and there is no other connected agent to try";
      report.latencyMs = Date.now() - started;
      return report;
    }
    report.retried = true;
    attemptNumber = 2;
    try {
      reply = await callAgent(backup, "retry", system, input, effort, ctx, {
        ...ids,
        attemptNumber: 2,
        replacesAttemptId: firstAttemptId,
        retryReason: "error",
      });
      report.reason = report.reason + " " + used.name + " failed, so it was retried on " + backup.name + ".";
      used = backup;
    } catch (secondErr) {
      report.executionOutcome = secondErr instanceof AgentCallError ? secondErr.effectState === "unknown" ? "unknown" : secondErr.outcome : "failed";
      report.error =
        used.name + " failed (" + shortError(firstErr) + "); backup " + backup.name + " failed (" + shortError(secondErr) + ")";
      report.latencyMs = Date.now() - started;
      return report;
    }
  }

  let cost = estimateCost(used, reply.tokensIn, reply.tokensOut);
  let extra = 0;

  // Only just good enough? Check it, and redo once on a better agent if it fails.
  if (isBorderline(step, used.quality[step.type], choice.needed)) {
    // The check is about the answer from THIS attempt; a FAIL is pinned to it.
    const check = await quickCheck(step, input, reply.text, ctx, reply.attemptId);
    report.checked = true;
    report.qualityVerdict = check.verdict;
    report.checkNote = check.note;
    cost = cost + check.costUsd;
    extra = extra + check.costUsd;

    if (check.verdict === "FAIL") {
      const better = pickUpgrade(step, used, input);
      if (better === null) {
        report.checkNote = check.note + "; no better connected agent, kept the answer";
      } else {
        try {
          const redo = await callAgent(better, "retry", system, input, effort, ctx, {
            ...ids,
            invocationId: newId(),
            attemptNumber: 1,
            replacesAttemptId: reply.attemptId,
            retryReason: "check-failed",
          });
          // The first answer was paid for but thrown away.
          extra = extra + estimateCost(used, reply.tokensIn, reply.tokensOut);
          cost = cost + estimateCost(better, redo.tokensIn, redo.tokensOut);
          report.upgradedFrom = used.name;
          report.reason = report.reason + " Failed the quick check, redone on " + better.name + ".";
          used = better;
          reply = redo;
          report.qualityVerdict = "UNKNOWN"; // replacement was not itself assessed
        } catch (err) {
          report.checkNote = check.note + "; redo on " + better.name + " failed (" + shortError(err) + "), kept the answer";
        }
      }
    }
  }

  const baseline = getBaselineModel();
  report.status = "done";
  report.executionOutcome = "succeeded";
  report.provider = used.apiProvider ?? used.agentProvider;
  report.model = used.name;
  report.agentId = used.agentId;
  report.finalAttemptId = reply.attemptId;
  report.freeTier = used.free;
  report.quality = used.quality[step.type];
  report.metBar = report.quality >= choice.needed;
  report.tokensIn = reply.tokensIn;
  report.tokensOut = reply.tokensOut;
  report.costUsd = cost;
  report.extraCostUsd = extra;
  report.baselineCostUsd = estimateCost(baseline, reply.tokensIn, reply.tokensOut);
  report.latencyMs = Date.now() - started;
  report.output = reply.text;
  return report;
}

export async function runStep(step: Step, task: string, steps: Step[], outputs: Record<string, string>, weights: Weights, wave: number, ctx: RunContext = newRunContext()): Promise<StepReport> {
  const report = await executeStep(step, task, steps, outputs, weights, wave, ctx);
  report.qualityVerdict ??= "UNKNOWN";
  if (ctx.signal.aborted) report.executionOutcome = "cancelled";
  report.executionOutcome ??= report.status === "done" ? "succeeded" : "failed";
  record(ctx, { kind: "progress", schemaVersion: 1, eventId: newId(), runId: ctx.runId, stepId: step.id, agentId: report.agentId, status: report.executionOutcome === "unknown" ? "unresolved" : report.executionOutcome === "cancelled" ? "cancelled" : report.status, qualityVerdict: report.qualityVerdict });
  return report;
}

// A step that never got to run: say why.
function whyNotRun(step: Step, status: Record<string, StepStatus>, stoppedForBudget: boolean): string {
  for (const dep of step.dependsOn) {
    if (status[dep] === "failed") {
      return "not run: needs " + dep + ", which failed";
    }
  }
  if (stoppedForBudget) {
    return "not run: budget of $" + maxBudget().toFixed(2) + " reached";
  }
  for (const dep of step.dependsOn) {
    if (status[dep] === "waiting") {
      return "not run: needs " + dep + ", which could not run";
    }
  }
  return "not run: its dependencies can never finish";
}

export async function runPlan(
  steps: Step[],
  task: string,
  weights: Weights,
  onStepDone?: (report: StepReport) => unknown,
  ctx?: RunContext
): Promise<PlanResult> {
  const context = ctx ?? newRunContext();
  const started = Date.now();
  const status: Record<string, StepStatus> = {};
  const outputs: Record<string, string> = {};
  const reportsById: Record<string, StepReport> = {};
  for (const step of steps) {
    status[step.id] = "waiting";
    record(context, { kind: "progress", schemaVersion: 1, eventId: newId(), runId: context.runId, stepId: step.id, agentId: null, status: "queued", qualityVerdict: "UNKNOWN" });
  }

  let spent = 0;
  let waves = 0;
  let stoppedForBudget = false;
  const groupSize = context.maxParallelAgents ?? maxParallel();

  // A teammate's callback must never crash the engine.
  function tellListener(report: StepReport) {
    if (!onStepDone) {
      return;
    }
    deliver(context, () => onStepDone(report));
  }

  while (true) {
    if (context.signal.aborted) break;
    const ready = getReadySteps(steps, status);
    if (ready.length === 0) {
      break;
    }
    if (spent >= maxBudget()) {
      stoppedForBudget = true;
      break;
    }
    waves = waves + 1;

    for (let i = 0; i < ready.length; i = i + groupSize) {
      if (context.signal.aborted) break;
      const group = ready.slice(i, i + groupSize);
      const promises: Promise<StepReport>[] = [];
      for (const step of group) {
        promises.push(runStep(step, task, steps, outputs, weights, waves, context));
      }
      const results = await Promise.all(promises);

      for (const report of results) {
        reportsById[report.stepId] = report;
        status[report.stepId] = report.status;
        if (report.status === "done") {
          outputs[report.stepId] = report.output;
        }
        spent = spent + report.costUsd;
        tellListener(report);
      }
    }
  }

  // Anything still waiting will never run. Work out every reason first, so a
  // step skipped for budget isn't blamed on a neighbour we just marked failed.
  const notRun: Step[] = [];
  const reasons: Record<string, string> = {};
  for (const step of steps) {
    if (status[step.id] === "waiting") {
      notRun.push(step);
      reasons[step.id] = whyNotRun(step, status, stoppedForBudget);
    }
  }
  for (const step of notRun) {
    const report = emptyReport(step);
    report.error = reasons[step.id];
    report.executionOutcome = context.signal.aborted ? "cancelled" : "failed";
    report.qualityVerdict = "UNKNOWN";
    if (context.signal.aborted) report.error = "cancelled before dispatch";
    record(context, { kind: "progress", schemaVersion: 1, eventId: newId(), runId: context.runId, stepId: step.id, agentId: null, status: context.signal.aborted ? "cancelled" : "failed", qualityVerdict: "UNKNOWN" });
    status[step.id] = "failed";
    reportsById[step.id] = report;
    tellListener(report);
  }

  const reports: StepReport[] = [];
  let totalCost = 0;
  let totalBaseline = 0;
  for (const step of steps) {
    const report = reportsById[step.id];
    reports.push(report);
    totalCost = totalCost + report.costUsd;
    totalBaseline = totalBaseline + report.baselineCostUsd;
  }

  return {
    reports: reports,
    totalCost: totalCost,
    totalBaseline: totalBaseline,
    savedPercent: totalBaseline > 0 ? ((totalBaseline - totalCost) / totalBaseline) * 100 : 0,
    totalMs: Date.now() - started,
    waves: waves,
    stoppedForBudget: stoppedForBudget,
  };
}
