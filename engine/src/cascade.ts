// Check-and-upgrade.
//
// If the chosen model only just meets the bar (quality == needed), the answer
// gets a quick check: free rules first, then the cheapest enabled model says
// PASS or FAIL. On FAIL the step is redone once on the cheapest enabled model
// that is better for that step type. Check steps are never checked themselves.
//
// If the checker itself errors we keep the answer: a broken checker must not
// cost the student their answer.

import { callModel } from "./callModel.js";
import { enabledModels } from "./models.js";
import type { Model } from "./models.js";
import { countTokens, estimateCost } from "./pickModel.js";
import type { Step } from "./types.js";

const MIN_ANSWER_CHARS = 40;
const CHECK_INPUT_CHARS = 3000; // how much of the step's input the checker sees
const CHECK_OUTPUT_TOKENS = 200; // rough size of a PASS/FAIL reply, for picking the cheapest

export interface CheckResult {
  passed: boolean;
  note: string; // plain language, shown in the report
  model: string | null; // who checked; null for the free rules
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}

const CHECKER_PROMPT =
  "You check one answer from a teaching app before a student sees it.\n" +
  "Say FAIL only for real problems: wrong facts or maths, it ignores the step, or it is unusable.\n" +
  "Reply with PASS or FAIL on the first line, then one short reason.";

export function isBorderline(step: Step, chosenQuality: number, needed: number): boolean {
  return chosenQuality === needed && step.type !== "check";
}

function cheapestEnabled(tokensIn: number, tokensOut: number): Model | null {
  let cheapest: Model | null = null;
  for (const model of enabledModels()) {
    if (cheapest === null || estimateCost(model, tokensIn, tokensOut) < estimateCost(cheapest, tokensIn, tokensOut)) {
      cheapest = model;
    }
  }
  return cheapest;
}

// The cheapest enabled model that is better than `current` for this step type.
export function pickUpgrade(step: Step, current: Model, inputText: string): Model | null {
  const tokensIn = countTokens(inputText);
  let best: Model | null = null;
  for (const model of enabledModels()) {
    if (model.quality[step.type] <= current.quality[step.type]) {
      continue;
    }
    if (best === null || estimateCost(model, tokensIn, 1000) < estimateCost(best, tokensIn, 1000)) {
      best = model;
    }
  }
  return best;
}

function freeResult(passed: boolean, note: string): CheckResult {
  return { passed: passed, note: note, model: null, tokensIn: 0, tokensOut: 0, costUsd: 0 };
}

export async function quickCheck(step: Step, input: string, answer: string): Promise<CheckResult> {
  // Free rules first.
  const trimmed = answer.trim();
  if (trimmed === "") {
    return freeResult(false, "answer was empty");
  }
  if (trimmed.length < MIN_ANSWER_CHARS) {
    return freeResult(false, "answer was under " + MIN_ANSWER_CHARS + " characters");
  }

  if (process.env.MOCK_AI === "true") {
    if (process.env.MOCK_CHECK_FAIL === "true") {
      return freeResult(false, "mock check: FAIL (MOCK_CHECK_FAIL=true)");
    }
    return freeResult(true, "mock check: PASS");
  }

  let shownInput = input;
  if (shownInput.length > CHECK_INPUT_CHARS) {
    shownInput = shownInput.slice(0, CHECK_INPUT_CHARS) + "\n[...cut]";
  }
  const userText =
    "THE STEP: " + step.description + "\n\n" +
    "WHAT THE MODEL WAS GIVEN:\n" + shownInput + "\n\n" +
    "THE ANSWER TO CHECK:\n" + answer;

  const checker = cheapestEnabled(countTokens(CHECKER_PROMPT + userText), CHECK_OUTPUT_TOKENS);
  if (checker === null) {
    return freeResult(true, "no model to check with, kept the answer");
  }

  let reply;
  try {
    reply = await callModel(checker.provider, checker.name, CHECKER_PROMPT, userText, "low");
  } catch (err) {
    return freeResult(true, "checker " + checker.name + " failed (" + String(err).slice(0, 80) + "), kept the answer");
  }

  const cost = estimateCost(checker, reply.tokensIn, reply.tokensOut);
  const lines = reply.text.trim().split("\n");
  const firstLine = lines[0].toUpperCase();
  const why = lines.slice(1).join(" ").trim() || lines[0].trim();

  let passed = true;
  let note = "";
  if (firstLine.includes("FAIL")) {
    passed = false;
    note = "checker " + checker.name + ": FAIL - " + why.slice(0, 200);
  } else if (firstLine.includes("PASS")) {
    note = "checker " + checker.name + ": PASS";
  } else {
    note = "checker " + checker.name + " gave no clear PASS/FAIL, kept the answer";
  }

  return { passed: passed, note: note, model: checker.name, tokensIn: reply.tokensIn, tokensOut: reply.tokensOut, costUsd: cost };
}
