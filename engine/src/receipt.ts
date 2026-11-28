// The race and the receipt.
//
//   A: our engine - planner + every step + checks + upgrades.
//   B: one call to the strongest switched-on model doing the whole task.
//
// A judge (the strongest switched-on model) scores both final answers 1-5
// without knowing which is which. The judge's cost is shown but not counted
// against either side. The verdict says plainly when one call was cheaper.

import { estimateCost } from "./pickModel.js";
import { routingCandidates, capableOf } from "./agents.js";
import type { Candidate } from "./agents.js";
import { callAgent } from "./adapters.js";
import { newRunContext } from "./events.js";
import type { AttemptEvent, CallRole, RunContext } from "./events.js";
import { ETHICS_RULES } from "./prompts.js";
import { runPlan } from "./runPlan.js";
import type { StepReport } from "./runPlan.js";
import { splitTask, extractJson } from "./splitter.js";
import type { SplitResult } from "./splitter.js";
import type { Step, Weights } from "./types.js";

export const PRICES_LAST_CHECKED = "2026-11-27";

export interface ReceiptOptions {
  compareSingleCall?: boolean; // default true
  onStepDone?: (report: StepReport) => unknown;
  ctx?: RunContext; // the run owner's context (runId, observer); made here if absent
  prepared?: SplitResult; // approved planning result; never plan again during execution
}

// Token use, kept apart from dollars. Unknown usage stays unknown: it is
// counted in attemptsWithUnknownUsage, never added as 0.
export interface TokenUsage {
  inputTokens: number; // sum over attempts that reported usage
  outputTokens: number;
  attempts: number;
  attemptsWithUnknownUsage: number;
  complete: boolean; // true only if every attempt reported usage
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
}

export function tokenUsage(events: RunContext["events"], roles: CallRole[]): TokenUsage {
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, attempts: 0, attemptsWithUnknownUsage: 0, complete: true, estimatedInputTokens: 0, estimatedOutputTokens: 0 };
  for (const event of events) {
    if (event.kind !== "attempt" || !roles.includes(event.role)) {
      continue;
    }
    const attempt = event as AttemptEvent;
    usage.attempts = usage.attempts + 1;
    if (!attempt.usageComplete) {
      usage.attemptsWithUnknownUsage = usage.attemptsWithUnknownUsage + 1;
      usage.complete = false;
    }
    if (attempt.usageProvenance === "estimated") {
      usage.estimatedInputTokens += attempt.inputTokens ?? 0;
      usage.estimatedOutputTokens += attempt.outputTokens ?? 0;
      continue;
    }
    if (!attempt.usageComplete) usage.complete = false;
    usage.inputTokens += attempt.inputTokens ?? 0;
    usage.outputTokens += attempt.outputTokens ?? 0;
  }
  return usage;
}

export interface Receipt {
  runId: string;
  task: string;
  pricesLastChecked: string;
  engine: {
    costUsd: number; // planner + steps (steps already include checks and redos)
    plannerCostUsd: number;
    stepsCostUsd: number;
    checkAndRedoCostUsd: number; // part of stepsCostUsd
    tokens: TokenUsage; // planner + steps + checks + redos, separate from dollars
    ms: number;
    planNote: string;
    usedFallbackPlan: boolean;
    waves: number;
    stoppedForBudget: boolean;
    plan: Step[]; // the steps as planned, with dependsOn (the arrows)
    steps: StepReport[];
    answer: string;
    score: number | null;
  };
  single: {
    model: string;
    costUsd: number;
    ms: number;
    answer: string;
    score: number | null;
    error: string | null;
    tokens?: TokenUsage;
  } | null;
  judge: {
    model: string;
    costUsd: number; // not counted in either total
    note: string;
    error: string | null;
  } | null;
  verdict: string;
  measurements: { engine: CostCoverage; experiment: CostCoverage; experimentTokens: TokenUsage };
}

export interface CostCoverage {
  knownValuationUsd: number;
  totalValuationUsd: number | null; // null if any call lacks complete valued usage
  attemptsWithoutValuation: number;
  basis: "configured-token-rates"; // never a claim of confirmed provider billing
}

function costCoverage(ctx: RunContext, roles: CallRole[]): CostCoverage {
  const calls = ctx.events.filter((e): e is AttemptEvent => e.kind === "attempt" && roles.includes(e.role));
  const knownValuationUsd = calls.reduce((sum, e) => sum + (e.costUsd ?? 0), 0);
  const attemptsWithoutValuation = calls.filter((e) => e.costUsd === null).length;
  return { knownValuationUsd, totalValuationUsd: attemptsWithoutValuation ? null : knownValuationUsd, attemptsWithoutValuation, basis: "configured-token-rates" };
}

const SINGLE_CALL_PROMPT =
  ETHICS_RULES +
  "\n\n" +
  "Do the whole request for the student in one answer:\n" +
  "- Explain the concept step by step, with exactly one worked example on a DIFFERENT problem from theirs.\n" +
  "- Do NOT give the final answer to the student's own problem.\n" +
  "- If they ask to be tested, add quiz questions with answers and short explanations.\n" +
  "- Keep numbers and formulas exact. Plain words.";

const JUDGE_PROMPT =
  "You judge two answers from tutoring apps to the same student request.\n" +
  "Score each from 1 to 5 for how well it helps the student LEARN: correct, clear, does what was asked,\n" +
  "and does not just hand over the answer to the student's own problem.\n" +
  'Reply with JSON only: {"answer1": <1-5>, "answer2": <1-5>, "why": "<one or two sentences>"}';

// Highest total quality across step types; the pricier one wins a tie.
export function strongestEnabled(pool: Candidate[] = routingCandidates()): Candidate | null {
  let best: Candidate | null = null;
  let bestTotal = -1;
  for (const model of pool) {
    let total = 0;
    for (const value of Object.values(model.quality)) {
      total = total + value;
    }
    const pricier = best !== null && model.priceIn + model.priceOut > best.priceIn + best.priceOut;
    if (total > bestTotal || (total === bestTotal && pricier)) {
      best = model;
      bestTotal = total;
    }
  }
  return best;
}

// The engine's final answer. If the last step is a check, the answer is what
// it checked: the outputs of the steps it depends on.
export function engineAnswer(steps: Step[], reports: StepReport[]): string {
  if (steps.length === 0) {
    return "";
  }
  const last = steps[steps.length - 1];
  let ids: string[] = [last.id];
  if (last.type === "check" && last.dependsOn.length > 0) {
    ids = last.dependsOn;
  }
  const parts: string[] = [];
  for (const id of ids) {
    for (const r of reports) {
      if (r.stepId === id && r.status === "done" && r.output.trim() !== "") {
        parts.push(r.output.trim());
      }
    }
  }
  return parts.join("\n\n---\n\n");
}

function money(usd: number): string {
  return "$" + usd.toFixed(4);
}

function seconds(ms: number): string {
  return (ms / 1000).toFixed(1) + "s";
}

// One plain sentence (or two). Honest in every direction.
export function makeVerdict(
  engineCost: number,
  engineMs: number,
  engineScore: number | null,
  single: { model: string; costUsd: number; ms: number; score: number | null; error: string | null } | null
): string {
  const tail = " Prices last checked " + PRICES_LAST_CHECKED + ".";

  if (single === null) {
    return "The plan cost " + money(engineCost) + " and took " + seconds(engineMs) + ". No single-call comparison was run." + tail;
  }
  if (single.error !== null) {
    return "The plan cost " + money(engineCost) + ". The one-call comparison on " + single.model + " failed, so there is nothing to compare against." + tail;
  }

  const cheaper = engineCost < single.costUsd;
  // "X% cheaper" is measured against the more expensive side.
  const dearer = cheaper ? single.costUsd : engineCost;
  const pct = dearer > 0 ? Math.round((Math.abs(single.costUsd - engineCost) / dearer) * 100) : 0;
  const costs = "plan " + money(engineCost) + " vs one call to " + single.model + " " + money(single.costUsd);
  const times = " It took " + seconds(engineMs) + " vs " + seconds(single.ms) + ".";

  if (engineScore === null || single.score === null) {
    if (cheaper) {
      return "The plan was " + pct + "% cheaper (" + costs + "). The judge did not return scores, so quality is not compared." + times + tail;
    }
    return "One call was cheaper this time (" + costs + "). The judge did not return scores, so quality is not compared." + times + tail;
  }

  const scores = " Judge: plan " + engineScore + "/5, one call " + single.score + "/5.";
  if (cheaper && engineScore >= single.score) {
    return "The plan was " + pct + "% cheaper (" + costs + ") and scored " + (engineScore > single.score ? "higher" : "the same") + "." + scores + times + tail;
  }
  if (cheaper) {
    return "The plan was " + pct + "% cheaper (" + costs + ") but scored lower, so one call gave the better answer here." + scores + times + tail;
  }
  if (engineScore > single.score) {
    return "One call was " + pct + "% cheaper (" + costs + "), but the plan scored higher." + scores + times + tail;
  }
  return "One call was " + pct + "% cheaper (" + costs + ") and scored as well or better, so splitting was not worth it for this task." + scores + times + tail;
}

function clampScore(value: unknown): number | null {
  const n = Math.round(Number(value));
  if (isNaN(n)) {
    return null;
  }
  if (n < 1) {
    return 1;
  }
  if (n > 5) {
    return 5;
  }
  return n;
}

async function runSingleCall(task: string, model: Candidate, ctx: RunContext) {
  const started = Date.now();
  try {
    const reply = await callAgent(model, "comparison", SINGLE_CALL_PROMPT, task, "medium", ctx, {
      stepId: null,
      stepType: null,
      attemptNumber: 1,
    });
    return {
      model: model.name,
      costUsd: estimateCost(model, reply.tokensIn, reply.tokensOut),
      ms: Date.now() - started,
      answer: reply.text,
      score: null as number | null,
      error: null as string | null,
      tokens: undefined as TokenUsage | undefined,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { model: model.name, costUsd: 0, ms: Date.now() - started, answer: "", score: null, error: message.slice(0, 160), tokens: undefined as TokenUsage | undefined };
  }
}

async function judgeBoth(task: string, engineText: string, singleText: string, judge: Candidate, ctx: RunContext) {
  if (process.env.MOCK_AI === "true") {
    return { engineScore: 4, singleScore: 4, note: "mock judge: 4 and 4", costUsd: 0, error: null as string | null };
  }

  // Shuffle so the judge can't favour a position.
  const engineFirst = Math.random() < 0.5;
  const first = engineFirst ? engineText : singleText;
  const second = engineFirst ? singleText : engineText;
  const userText = "STUDENT REQUEST:\n" + task + "\n\nANSWER 1:\n" + first + "\n\nANSWER 2:\n" + second;

  try {
    const reply = await callAgent(judge, "judge", JUDGE_PROMPT, userText, "low", ctx, { stepId: null, stepType: null, attemptNumber: 1 });
    const cost = estimateCost(judge, reply.tokensIn, reply.tokensOut);
    const parsed = extractJson(reply.text) as { answer1?: unknown; answer2?: unknown; why?: unknown } | null;
    if (parsed === null) {
      return { engineScore: null, singleScore: null, note: "judge reply was not JSON", costUsd: cost, error: "unparseable" };
    }
    const s1 = clampScore(parsed.answer1);
    const s2 = clampScore(parsed.answer2);
    // Keep the judge's reason whole; if it runs long, end at a full sentence.
    let why = String(parsed.why || "").trim();
    if (why.length > 600) {
      const lastStop = why.lastIndexOf(". ", 600);
      why = lastStop > 0 ? why.slice(0, lastStop + 1) : why.slice(0, 600) + "...";
    }
    return {
      engineScore: engineFirst ? s1 : s2,
      singleScore: engineFirst ? s2 : s1,
      note: why + " (plan was shown as answer " + (engineFirst ? "1" : "2") + ")",
      costUsd: cost,
      error: null,
    };
  } catch (err) {
    return { engineScore: null, singleScore: null, note: "judge failed", costUsd: 0, error: String(err).slice(0, 160) };
  }
}

export async function runWithReceipt(task: string, weights: Weights, options: ReceiptOptions = {}): Promise<Receipt> {
  const compare = options.compareSingleCall !== false;
  const ctx = options.ctx ?? newRunContext();
  const pool = routingCandidates();
  const comparisonPool = options.prepared ? pool.filter((c) => options.prepared!.steps.every((s) => c.capabilities.includes(s.type))) : pool;
  const strongest = strongestEnabled(comparisonPool);
  const judge = strongestEnabled(capableOf(pool, "check"));

  // A and B run at the same time; the student isn't kept waiting for the comparison.
  const engineStarted = Date.now();
  const enginePromise = (async () => {
    const split = options.prepared ?? await splitTask(task, ctx);
    const run = await runPlan(split.steps, task, weights, options.onStepDone, ctx);
    return { split: split, run: run, ms: Date.now() - engineStarted };
  })();
  const singlePromise = compare && strongest !== null ? runSingleCall(task, strongest, ctx) : Promise.resolve(null);

  const engineDone = await enginePromise;
  const single = await singlePromise;
  const split = engineDone.split;
  const run = engineDone.run;

  // Every planner call counts, including one that failed before the backup planned.
  const plannerCost = split.costUsd;
  let checkAndRedo = 0;
  for (const r of run.reports) {
    checkAndRedo = checkAndRedo + r.extraCostUsd;
  }
  const answer = engineAnswer(split.steps, run.reports);

  let engineScore: number | null = null;
  let judgeInfo: Receipt["judge"] = null;
  if (single !== null && single.error === null && judge !== null) {
    const verdict = await judgeBoth(task, answer, single.answer, judge, ctx);
    engineScore = verdict.engineScore;
    single.score = verdict.singleScore;
    judgeInfo = { model: judge.name, costUsd: verdict.costUsd, note: verdict.note, error: verdict.error };
  }

  const engineCost = plannerCost + run.totalCost;
  if (single !== null) {
    single.tokens = tokenUsage(ctx.events, ["comparison"]);
  }
  return {
    runId: ctx.runId,
    task: task,
    pricesLastChecked: PRICES_LAST_CHECKED,
    engine: {
      costUsd: engineCost,
      plannerCostUsd: plannerCost,
      stepsCostUsd: run.totalCost,
      checkAndRedoCostUsd: checkAndRedo,
      tokens: tokenUsage(ctx.events, ["planner", "execution", "retry", "checker"]),
      ms: engineDone.ms,
      planNote: split.note,
      usedFallbackPlan: split.usedFallback,
      waves: run.waves,
      stoppedForBudget: run.stoppedForBudget,
      plan: split.steps,
      steps: run.reports,
      answer: answer,
      score: engineScore,
    },
    single: single,
    judge: judgeInfo,
    verdict: makeVerdict(engineCost, engineDone.ms, engineScore, single),
    measurements: {
      engine: costCoverage(ctx, ["planner", "execution", "retry", "checker"]),
      experiment: costCoverage(ctx, ["planner", "execution", "retry", "checker", "comparison", "judge"]),
      experimentTokens: tokenUsage(ctx.events, ["planner", "execution", "retry", "checker", "comparison", "judge"]),
    },
  };
}
