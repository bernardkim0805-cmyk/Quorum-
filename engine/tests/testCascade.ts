// Tests for cascade.ts and how runStep uses it. Run with: npm run test:cascade
//
// Mock by default. RUN_REAL=true also sends two answers to the real checker
// (the cheapest enabled model, a free Groq model with openai,groq).

import "dotenv/config";
import { isBorderline, quickCheck, pickUpgrade } from "../src/cascade.js";
import { runPlan } from "../src/runPlan.js";
import type { StepReport } from "../src/runPlan.js";
import { examplePlan } from "../src/splitter.js";
import { models } from "../src/models.js";
import { toCandidate, setConnectedAgents, agentsFromEnv } from "../src/agents.js";
// A table row as the connected candidate the engine would route to.
function asCandidate(name: string) {
  const m = models.find((x) => x.name === name)!;
  return toCandidate({ agentId: "fixture:" + name, provider: "custom-api", mode: "api-key", modelId: name, apiProvider: m.provider, enabled: true, available: true });
}

import type { Step, Weights } from "../src/types.js";

const REAL = process.env.RUN_REAL === "true";
const BALANCED: Weights = { quality: 0.4, cost: 0.4, speed: 0.2 };

// Same providers as .env right now, pinned so the output doesn't drift.
process.env.PROVIDERS = "openai,groq";
process.env.FREE_ONLY = "false";

let failures = 0;
let warnings = 0;

function check(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("PASS  " + name + (detail ? "  " + detail : ""));
  } else {
    console.log("FAIL  " + name + (detail ? "  " + detail : ""));
    failures = failures + 1;
  }
}

function warn(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("OK    " + name + (detail ? "  " + detail : ""));
  } else {
    console.log("WARN  " + name + (detail ? "  " + detail : ""));
    warnings = warnings + 1;
  }
}

function pad(text: string, width: number): string {
  while (text.length < width) {
    text = text + " ";
  }
  return text;
}

function printReports(reports: StepReport[]) {
  console.log("        " + pad("step", 14) + pad("first choice", 22) + pad("final model", 22) + pad("checked", 9) + pad("cost", 11) + "extra");
  for (const r of reports) {
    console.log(
      "        " +
      pad(r.stepId + " " + r.type, 14) +
      pad(r.firstChoice || "-", 22) +
      pad(r.model || "-", 22) +
      pad(r.checked ? "yes" : "no", 9) +
      pad("$" + r.costUsd.toFixed(5), 11) +
      "$" + r.extraCostUsd.toFixed(5)
    );
    if (r.checkNote) {
      console.log("          check: " + r.checkNote);
    }
  }
}

async function main() {
  const step: Step = { id: "s1", type: "write", description: "Explain 7 x 6", difficulty: 2, dependsOn: [], critical: false };
  const checkStep: Step = { id: "s2", type: "check", description: "check it", difficulty: 2, dependsOn: [], critical: true };

  console.log("--- isBorderline ---");
  check("quality == needed -> borderline", isBorderline(step, 4, 4), "");
  check("quality > needed -> not borderline", !isBorderline(step, 5, 4), "");
  check("check steps are never checked", !isBorderline(checkStep, 5, 5), "");

  console.log("");
  console.log("--- quickCheck: free rules + mock ---");
  process.env.MOCK_AI = "true";
  const empty = await quickCheck(step, "in", "   ");
  check("empty answer fails for free", !empty.passed && empty.costUsd === 0 && empty.model === null, empty.note);
  const short = await quickCheck(step, "in", "It is 42.");
  check("under 40 chars fails for free", !short.passed && short.costUsd === 0, short.note);
  const longAnswer = "Seven times six means seven groups of six, which adds up to forty-two.";
  process.env.MOCK_CHECK_FAIL = "false";
  const mockPass = await quickCheck(step, "in", longAnswer);
  check("mock: passes by default", mockPass.passed, mockPass.note);
  process.env.MOCK_CHECK_FAIL = "true";
  const mockFail = await quickCheck(step, "in", longAnswer);
  check("mock: MOCK_CHECK_FAIL=true fails", !mockFail.passed, mockFail.note);

  console.log("");
  console.log("--- pickUpgrade ---");
  const oss20 = asCandidate("openai/gpt-oss-20b");
  const astra = asCandidate("gpt-6.2-astra");
  const planStep: Step = { id: "p", type: "plan", description: "quiz", difficulty: 2, dependsOn: [], critical: false };
  const up = pickUpgrade(planStep, oss20, "some input");
  check("plan: gpt-oss-20b (q3) -> cheapest better", up !== null && up.quality.plan > 3, up ? up.name + " q" + up.quality.plan : "none");
  check("nothing beats astra -> null", pickUpgrade(planStep, astra, "x") === null, "");

  console.log("");
  console.log("--- runPlan, mock, checks PASS ---");
  process.env.MOCK_CHECK_FAIL = "false";
  const calm = await runPlan(examplePlan(), "Teach me photosynthesis", BALANCED);
  printReports(calm.reports);
  check("some steps were checked", calm.reports.some((r) => r.checked), "");
  check("no upgrades when checks pass", calm.reports.every((r) => r.upgradedFrom === null), "");

  console.log("");
  console.log("--- runPlan, mock, MOCK_CHECK_FAIL=true -> upgrades ---");
  process.env.MOCK_CHECK_FAIL = "true";
  const stormy = await runPlan(examplePlan(), "Teach me photosynthesis", BALANCED);
  printReports(stormy.reports);
  const upgraded = stormy.reports.filter((r) => r.upgradedFrom !== null);
  check("at least one step upgraded", upgraded.length > 0, upgraded.map((r) => r.stepId + ": " + r.upgradedFrom + " -> " + r.model).join(", "));
  let betterEach = true;
  for (const r of upgraded) {
    const before = models.find((m) => m.name === r.upgradedFrom)!;
    const after = models.find((m) => m.name === r.model)!;
    if (after.quality[r.type] <= before.quality[r.type]) {
      betterEach = false;
    }
  }
  check("every upgrade is to a better model for that type", betterEach, "");
  check("upgraded steps count the thrown-away answer as extra", upgraded.every((r) => r.extraCostUsd > 0 && r.costUsd > r.extraCostUsd), "");
  const finalCheck = stormy.reports[stormy.reports.length - 1];
  check("the critical check step is not checked", finalCheck.type === "check" && !finalCheck.checked, "");
  check("upgrades cost more than the calm run", stormy.totalCost > calm.totalCost, "$" + calm.totalCost.toFixed(5) + " -> $" + stormy.totalCost.toFixed(5));
  for (const r of upgraded) {
    console.log("  reason " + r.stepId + ": " + r.reason);
  }
  process.env.MOCK_CHECK_FAIL = "false";

  if (REAL) {
    console.log("");
    console.log("--- real checker calls ---");
    process.env.MOCK_AI = "false";
    setConnectedAgents(agentsFromEnv()); // explicit: the keys in this machine's .env
    const maths: Step = { id: "m", type: "write", description: "Explain how to work out 7 x 6 to a student.", difficulty: 2, dependsOn: [], critical: false };
    const good = await quickCheck(maths, "TASK: what is 7 x 6?", "7 x 6 means 7 groups of 6. Count up in sixes: 6, 12, 18, 24, 30, 36, 42. So 7 x 6 = 42.");
    const bad = await quickCheck(maths, "TASK: what is 7 x 6?", "7 x 6 means 7 groups of 6. Count up in sixes: 6, 12, 18, 24, 30, 36, 48. So 7 x 6 = 48.");
    console.log("  correct answer -> " + good.note + "  ($" + good.costUsd.toFixed(5) + ")");
    console.log("  wrong answer   -> " + bad.note + "  ($" + bad.costUsd.toFixed(5) + ")");
    check("real checker answered", good.model !== null && bad.model !== null, "");
    warn("correct answer PASSES", good.passed, "");
    warn("wrong answer (48) FAILS", !bad.passed, "");
  }

  console.log("");
  if (failures > 0) {
    console.log(failures + " test(s) failed, " + warnings + " warning(s)");
    process.exit(1);
  }
  console.log("all cascade tests passed, " + warnings + " warning(s)");
}

main();
