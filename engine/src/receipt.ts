// The race and the receipt.
//
//   A: our engine - planner + every step + checks + upgrades.
//   B: one call to the strongest switched-on model doing the whole task.
//
// A judge (the strongest switched-on model) scores both final answers 1-5
// without knowing which is which. The judge's cost is shown but not counted
// against either side. The verdict says plainly when one call was cheaper.

import { callModel } from "./callModel.js";
import { enabledModels } from "./models.js";
import type { Model } from "./models.js";
import { estimateCost } from "./pickModel.js";
import { ETHICS_RULES } from "./prompts.js";
import { runPlan } from "./runPlan.js";
import type { StepReport } from "./runPlan.js";
import { splitTask, extractJson } from "./splitter.js";
import type { Step, Weights } from "./types.js";

export const PRICES_LAST_CHECKED = "2026-11-27";

export interface ReceiptOptions {
  compareSingleCall?: boolean; // default true
  onStepDone?: (report: StepReport) => void;
}

export interface Receipt {
  task: string;
  pricesLastChecked: string;
  engine: {
    costUsd: number; // planner + steps (steps already include checks and redos)
    plannerCostUsd: number;
    stepsCostUsd: number;
    checkAndRedoCostUsd: number; // part of stepsCostUsd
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
  } | null;
  judge: {
    model: string;
    costUsd: number; // not counted in either total
    note: string;
    error: string | null;
  } | null;
  verdict: string;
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
export function strongestEnabled(): Model | null {
  let best: Model | null = null;
  let bestTotal = -1;
  for (const model of enabledModels()) {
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

async function runSingleCall(task: string, model: Model) {
  const started = Date.now();
  try {
    const reply = await callModel(model.provider, model.name, SINGLE_CALL_PROMPT, task, "medium");
    return {
      model: model.name,
      costUsd: estimateCost(model, reply.tokensIn, reply.tokensOut),
      ms: Date.now() - started,
      answer: reply.text,
      score: null as number | null,
      error: null as string | null,
    };
  } catch (err) {
    return { model: model.name, costUsd: 0, ms: Date.now() - started, answer: "", score: null, error: String(err).slice(0, 160) };
  }
}

async function judgeBoth(task: string, engineText: string, singleText: string, judge: Model) {
  if (process.env.MOCK_AI === "true") {
    return { engineScore: 4, singleScore: 4, note: "mock judge: 4 and 4", costUsd: 0, error: null as string | null };
  }

  // Shuffle so the judge can't favour a position.
  const engineFirst = Math.random() < 0.5;
  const first = engineFirst ? engineText : singleText;
  const second = engineFirst ? singleText : engineText;
  const userText = "STUDENT REQUEST:\n" + task + "\n\nANSWER 1:\n" + first + "\n\nANSWER 2:\n" + second;

  try {
    const reply = await callModel(judge.provider, judge.name, JUDGE_PROMPT, userText, "low");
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
  const strongest = strongestEnabled();

  // A and B run at the same time; the student isn't kept waiting for the comparison.
  const engineStarted = Date.now();
  const enginePromise = (async () => {
    const split = await splitTask(task);
    const run = await runPlan(split.steps, task, weights, options.onStepDone);
    return { split: split, run: run, ms: Date.now() - engineStarted };
  })();
  const singlePromise = compare && strongest !== null ? runSingleCall(task, strongest) : Promise.resolve(null);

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
  if (single !== null && single.error === null && strongest !== null) {
    const verdict = await judgeBoth(task, answer, single.answer, strongest);
    engineScore = verdict.engineScore;
    single.score = verdict.singleScore;
    judgeInfo = { model: strongest.name, costUsd: verdict.costUsd, note: verdict.note, error: verdict.error };
  }

  const engineCost = plannerCost + run.totalCost;
  return {
    task: task,
    pricesLastChecked: PRICES_LAST_CHECKED,
    engine: {
      costUsd: engineCost,
      plannerCostUsd: plannerCost,
      stepsCostUsd: run.totalCost,
      checkAndRedoCostUsd: checkAndRedo,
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
  };
}
