// THE ALGORITHM: choose a model for one step.
//
//   needed = minQuality[type] + (difficulty - 2)
//            +1 if the user weights quality above 0.6
//            critical steps always need 5
//            clamped to 1-5
//   candidates = connected agents that may do this step type and have
//                quality[type] >= needed
//   score = wQuality*(q/5) + wCost*costScore + wSpeed*(speed/5)
//   costScore: 1 for the cheapest candidate, 0 for the dearest, on a log
//   scale in between - so "twice the price" costs the same points whether
//   it's cents or dollars. (Measuring against astra made every cheap model
//   score ~0.99, and Cheap and Balanced picked the same models.)
//   + wTokens*tokenScore when the user weights token savings (needs learned
//     per-agent token factors; with none, every agent scores the same).
//   highest score wins.
//
// If no connected agent is good enough we use the best one we have and say so.

import { models, minQuality, expectedOutputTokens } from "./models.js";
import type { Model } from "./models.js";
import { routingCandidates, capableOf } from "./agents.js";
import type { Candidate } from "./agents.js";
import type { Step, Weights, ModelChoice } from "./types.js";

// Rough count: about 4 characters per token for English text.
export function countTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// Prices are per 1M tokens.
export function estimateCost(model: { priceIn: number; priceOut: number }, tokensIn: number, tokensOut: number): number {
  return (tokensIn / 1000000) * model.priceIn + (tokensOut / 1000000) * model.priceOut;
}

// The most expensive model in the FULL table, switched on or not.
// Everything is priced against it.
export function getBaselineModel(): Model {
  let baseline = models[0];
  for (const model of models) {
    if (model.priceIn + model.priceOut > baseline.priceIn + baseline.priceOut) {
      baseline = model;
    }
  }
  return baseline;
}

export function qualityBar(step: Step, weights: Weights): number {
  let needed = minQuality[step.type] + (step.difficulty - 2);
  if (weights.quality > 0.6) {
    needed = needed + 1;
  }
  if (step.critical) {
    needed = 5;
  }
  if (needed < 1) {
    needed = 1;
  }
  if (needed > 5) {
    needed = 5;
  }
  return needed;
}

function money(usd: number): string {
  if (usd < 0.01) {
    return "$" + usd.toFixed(5);
  }
  return "$" + usd.toFixed(4);
}

// `pool` defaults to the connected candidates; shadow mode passes its own copy.
export function pickModel(step: Step, inputText: string, weights: Weights, pool?: Candidate[]): ModelChoice {
  const enabled = capableOf(pool ?? routingCandidates(), step.type);
  if (enabled.length === 0) {
    throw new Error("No connected agent can do " + step.type + " steps. Connect one, or check unavailableAgents().");
  }

  const needed = qualityBar(step, weights);
  const tokensIn = countTokens(inputText);
  const tokensOut = expectedOutputTokens[step.type];
  const baseline = getBaselineModel();
  const baselineCost = estimateCost(baseline, tokensIn, tokensOut);

  // Who is good enough?
  const candidates: Candidate[] = [];
  for (const model of enabled) {
    if (model.quality[step.type] >= needed) {
      candidates.push(model);
    }
  }

  let winner: Candidate;
  let winnerScore = 0;
  let metBar = true;

  if (candidates.length === 0) {
    // Nobody clears the bar. Take the highest quality we have; cheaper wins a tie.
    metBar = false;
    winner = enabled[0];
    for (const model of enabled) {
      const q = model.quality[step.type];
      const bestQ = winner.quality[step.type];
      if (q > bestQ) {
        winner = model;
      } else if (q === bestQ && estimateCost(model, tokensIn, tokensOut) < estimateCost(winner, tokensIn, tokensOut)) {
        winner = model;
      }
    }
    const range = costRange(enabled, tokensIn, tokensOut);
    winnerScore = scoreModel(winner, step, tokensIn, tokensOut, range, weights);
  } else {
    const range = costRange(candidates, tokensIn, tokensOut);
    winner = candidates[0];
    winnerScore = scoreModel(winner, step, tokensIn, tokensOut, range, weights);
    for (const model of candidates) {
      const s = scoreModel(model, step, tokensIn, tokensOut, range, weights);
      if (s > winnerScore) {
        winner = model;
        winnerScore = s;
      }
    }
  }

  const cost = estimateCost(winner, tokensIn, tokensOut);
  const saving = baselineCost - cost;
  const savingPct = baselineCost > 0 ? (saving / baselineCost) * 100 : 0;
  const q = winner.quality[step.type];

  let reason = "";
  if (metBar) {
    reason =
      step.type + " step, difficulty " + step.difficulty +
      (step.critical ? " (final check)" : "") +
      ", needs quality " + needed + "+. " +
      candidates.length + " of " + enabled.length + " connected agents qualify; " +
      winner.name + " scores best (quality " + q + ", speed " + winner.speed + "). " +
      "About " + money(cost) + " vs " + money(baselineCost) + " on " + baseline.name +
      " (" + Math.round(savingPct) + "% less).";
  } else {
    reason =
      step.type + " step needs quality " + needed + " but no connected agent reaches it. " +
      "Using the best available, " + winner.name + " (quality " + q + "). " +
      "Connect a stronger agent for a better answer.";
  }

  return {
    model: winner,
    needed: needed,
    quality: q,
    metBar: metBar,
    estTokensIn: tokensIn,
    estTokensOut: tokensOut,
    estCostUsd: cost,
    baselineCostUsd: baselineCost,
    savingUsd: saving,
    savingPct: savingPct,
    score: winnerScore,
    reason: reason,
  };
}

// Cheapest and dearest estimated cost among the models being compared.
interface Range {
  min: number; // cheapest estimated cost
  max: number; // dearest estimated cost
  minTokenFactor: number; // leanest token use
}

function costRange(pool: Candidate[], tokensIn: number, tokensOut: number): Range {
  let min = Infinity;
  let max = 0;
  let minTokenFactor = Infinity;
  for (const model of pool) {
    const cost = estimateCost(model, tokensIn, tokensOut);
    if (cost < min) {
      min = cost;
    }
    if (cost > max) {
      max = cost;
    }
    if (model.tokenFactor < minTokenFactor) {
      minTokenFactor = model.tokenFactor;
    }
  }
  return { min: min, max: max, minTokenFactor: minTokenFactor };
}

// 1 = cheapest in the range, 0 = dearest, log scale in between.
function costScore(cost: number, range: { min: number; max: number }): number {
  const tiny = 1e-12; // keeps log() away from zero
  const lo = Math.max(range.min, tiny);
  const hi = Math.max(range.max, tiny);
  if (hi <= lo) {
    return 1; // only one price in the running
  }
  const c = Math.max(cost, tiny);
  return 1 - Math.log(c / lo) / Math.log(hi / lo);
}

// 1 = uses the fewest tokens of the pool. Token use is kept apart from dollars:
// a subscription agent can cost $0 and still burn many tokens.
function tokenScore(model: Candidate, range: Range): number {
  if (!(range.minTokenFactor > 0) || !(model.tokenFactor > 0)) {
    return 1;
  }
  return range.minTokenFactor / model.tokenFactor;
}

function scoreModel(
  model: Candidate,
  step: Step,
  tokensIn: number,
  tokensOut: number,
  range: Range,
  weights: Weights
): number {
  const q = model.quality[step.type];
  const cost = estimateCost(model, tokensIn, tokensOut);
  const tokensWeight = weights.tokens || 0;
  return (
    weights.quality * (q / 5) +
    weights.cost * costScore(cost, range) +
    weights.speed * (model.speed / 5) +
    tokensWeight * tokenScore(model, range)
  );
}
