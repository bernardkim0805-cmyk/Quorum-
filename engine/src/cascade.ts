// Check-and-upgrade.
//
// If the chosen agent only just meets the bar (quality == needed), the answer
// gets a quick check: free rules first, then the cheapest connected agent that
// may check says PASS or FAIL. On FAIL the step is redone once on the cheapest
// connected agent that is better for that step type. Check steps are never
// checked themselves.
//
// Verdicts are PASS, FAIL or UNKNOWN. A checker that errors, or replies with no
// clear verdict, is UNKNOWN - never PASS. The answer is still kept in that case
// (a broken checker must not cost the student their answer), but the event says
// UNKNOWN. Every check records a CheckEvent tied to the attempt that produced
// the checked answer.

import { callAgent, AgentCallError } from "./adapters.js";
import { routingCandidates, capableOf } from "./agents.js";
import type { Candidate } from "./agents.js";
import { countTokens, estimateCost } from "./pickModel.js";
import { newId, newRunContext, record } from "./events.js";
import type { CheckEvent, RunContext, Verdict } from "./events.js";
import type { Step } from "./types.js";

const MIN_ANSWER_CHARS = 40;
const CHECK_INPUT_CHARS = 3000; // how much of the step's input the checker sees
const CHECK_OUTPUT_TOKENS = 200; // rough size of a PASS/FAIL reply, for picking the cheapest
export const RULES_VERSION = "rules-v1";

export interface CheckResult {
  verdict: Verdict;
  passed: boolean; // true = keep the answer (PASS or UNKNOWN); false = FAIL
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

// FLAG FOR AGREEMENT (Bernard): this is an exact-equality test. With today's
// whole-number scores (1-5) it works. If learned EMA scores go live they will
// be fractional (e.g. 4.13 vs a bar of 4) and almost nothing would be checked.
// Needs an agreed rule (e.g. quality < needed + 0.5) before learning goes live.
export function isBorderline(step: Step, chosenQuality: number, needed: number): boolean {
  return chosenQuality === needed && step.type !== "check";
}

function cheapestChecker(tokensIn: number, tokensOut: number): Candidate | null {
  let cheapest: Candidate | null = null;
  for (const c of capableOf(routingCandidates(), "check")) {
    if (cheapest === null || estimateCost(c, tokensIn, tokensOut) < estimateCost(cheapest, tokensIn, tokensOut)) {
      cheapest = c;
    }
  }
  return cheapest;
}

// The cheapest connected agent that is better than `current` for this step type.
export function pickUpgrade(step: Step, current: Candidate, inputText: string): Candidate | null {
  const tokensIn = countTokens(inputText);
  let best: Candidate | null = null;
  for (const c of capableOf(routingCandidates(), step.type)) {
    if (c.quality[step.type] <= current.quality[step.type]) {
      continue;
    }
    if (best === null || estimateCost(c, tokensIn, 1000) < estimateCost(best, tokensIn, 1000)) {
      best = c;
    }
  }
  return best;
}

export async function quickCheck(
  step: Step,
  input: string,
  answer: string,
  ctx: RunContext = newRunContext(),
  checkedAttemptId: string | null = null
): Promise<CheckResult> {
  function emit(
    verdict: Verdict,
    checker: CheckEvent["checker"],
    reasonCode: CheckEvent["reasonCode"],
    who: Candidate | null,
    checkerAttemptId: string | null
  ) {
    record(ctx, {
      kind: "check",
      schemaVersion: 1,
      eventId: newId(),
      runId: ctx.runId,
      stepId: step.id,
      stepType: step.type,
      checkedAttemptId: checkedAttemptId,
      verdict: verdict,
      checker: checker,
      checkerAgentId: who ? who.agentId : null,
      checkerModelId: who ? who.modelId : null,
      checkerVersion: checker === "rules" ? RULES_VERSION : who ? who.modelVersion : null,
      checkerAttemptId: checkerAttemptId,
      reasonCode: reasonCode,
    });
  }

  function result(verdict: Verdict, note: string, model: string | null, tokensIn: number, tokensOut: number, costUsd: number): CheckResult {
    return { verdict: verdict, passed: verdict !== "FAIL", note: note, model: model, tokensIn: tokensIn, tokensOut: tokensOut, costUsd: costUsd };
  }

  // Free rules first.
  const trimmed = answer.trim();
  if (trimmed === "") {
    emit("FAIL", "rules", "empty", null, null);
    return result("FAIL", "answer was empty", null, 0, 0, 0);
  }
  if (trimmed.length < MIN_ANSWER_CHARS) {
    emit("FAIL", "rules", "too_short", null, null);
    return result("FAIL", "answer was under " + MIN_ANSWER_CHARS + " characters", null, 0, 0, 0);
  }

  if (process.env.MOCK_AI === "true") {
    if (process.env.MOCK_CHECK_FAIL === "true") {
      emit("FAIL", "mock", "mock", null, null);
      return result("FAIL", "mock check: FAIL (MOCK_CHECK_FAIL=true)", null, 0, 0, 0);
    }
    emit("PASS", "mock", "mock", null, null);
    return result("PASS", "mock check: PASS", null, 0, 0, 0);
  }

  let shownInput = input;
  if (shownInput.length > CHECK_INPUT_CHARS) {
    shownInput = shownInput.slice(0, CHECK_INPUT_CHARS) + "\n[...cut]";
  }
  const userText =
    "THE STEP: " + step.description + "\n\n" +
    "WHAT THE MODEL WAS GIVEN:\n" + shownInput + "\n\n" +
    "THE ANSWER TO CHECK:\n" + answer;

  const checker = cheapestChecker(countTokens(CHECKER_PROMPT + userText), CHECK_OUTPUT_TOKENS);
  if (checker === null) {
    emit("UNKNOWN", "model", "no_checker", null, null);
    return result("UNKNOWN", "no connected agent can check, kept the answer (verdict UNKNOWN)", null, 0, 0, 0);
  }

  let reply;
  try {
    reply = await callAgent(checker, "checker", CHECKER_PROMPT, userText, "low", ctx, {
      stepId: step.id,
      stepType: "check",
      attemptNumber: 1,
    });
  } catch (err) {
    const attemptId = err instanceof AgentCallError ? err.attemptId : null;
    const detail = err instanceof Error ? err.message : String(err);
    emit("UNKNOWN", "model", "checker_failed", checker, attemptId);
    return result("UNKNOWN", "checker " + checker.name + " failed (" + detail.slice(0, 80) + "), kept the answer (verdict UNKNOWN)", checker.name, 0, 0, 0);
  }

  const cost = estimateCost(checker, reply.tokensIn, reply.tokensOut);
  const lines = reply.text.trim().split("\n");
  const firstLine = lines[0].toUpperCase();
  const why = lines.slice(1).join(" ").trim() || lines[0].trim();

  if (firstLine.includes("FAIL")) {
    emit("FAIL", "model", "model_verdict", checker, reply.attemptId);
    return result("FAIL", "checker " + checker.name + ": FAIL - " + why.slice(0, 200), checker.name, reply.tokensIn, reply.tokensOut, cost);
  }
  if (firstLine.includes("PASS")) {
    emit("PASS", "model", "model_verdict", checker, reply.attemptId);
    return result("PASS", "checker " + checker.name + ": PASS", checker.name, reply.tokensIn, reply.tokensOut, cost);
  }
  emit("UNKNOWN", "model", "no_clear_verdict", checker, reply.attemptId);
  return result("UNKNOWN", "checker " + checker.name + " gave no clear PASS/FAIL, kept the answer (verdict UNKNOWN)", checker.name, reply.tokensIn, reply.tokensOut, cost);
}
