// Tests for the receipt. Run with: npm run test:receipt
//
// Mock by default. RUN_REAL=true runs the real race on a teaching task:
// engine vs one call to the strongest switched-on model, then a judge.

import "dotenv/config";
import { runWithReceipt, makeVerdict, engineAnswer, strongestEnabled, PRICES_LAST_CHECKED } from "../src/receipt.js";
import type { Receipt } from "../src/receipt.js";
import type { StepReport } from "../src/runPlan.js";
import { examplePlan } from "../src/splitter.js";
import type { Weights } from "../src/types.js";
import { setConnectedAgents, agentsFromEnv } from "../src/agents.js";

const REAL = process.env.RUN_REAL === "true";
const BALANCED: Weights = { quality: 0.4, cost: 0.4, speed: 0.2 };
const TASK = "I don't understand how to solve quadratic equations by factoring. Teach me and then quiz me.";

let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("PASS  " + name + (detail ? "  " + detail : ""));
  } else {
    console.log("FAIL  " + name + (detail ? "  " + detail : ""));
    failures = failures + 1;
  }
}

function pad(text: string, width: number): string {
  while (text.length < width) {
    text = text + " ";
  }
  return text;
}

function printReceipt(r: Receipt) {
  const e = r.engine;
  const s = r.single;
  console.log("");
  console.log("  " + pad("", 22) + pad("PLAN (engine)", 26) + "ONE CALL");
  console.log("  " + pad("model(s)", 22) + pad(e.steps.length + " steps, " + e.waves + " waves", 26) + (s ? s.model : "-"));
  console.log("  " + pad("cost", 22) + pad("$" + e.costUsd.toFixed(5), 26) + (s ? "$" + s.costUsd.toFixed(5) : "-"));
  console.log("  " + pad("  planner", 22) + "$" + e.plannerCostUsd.toFixed(5));
  console.log("  " + pad("  steps", 22) + "$" + e.stepsCostUsd.toFixed(5));
  console.log("  " + pad("  of which check/redo", 22) + "$" + e.checkAndRedoCostUsd.toFixed(5));
  console.log("  " + pad("time", 22) + pad((e.ms / 1000).toFixed(1) + "s", 26) + (s ? (s.ms / 1000).toFixed(1) + "s" : "-"));
  console.log("  " + pad("judge score", 22) + pad(e.score === null ? "-" : e.score + "/5", 26) + (s && s.score !== null ? s.score + "/5" : "-"));
  console.log("  " + pad("answer length", 22) + pad(e.answer.length + " chars", 26) + (s ? s.answer.length + " chars" : "-"));
  if (s && s.error) {
    console.log("  one call error: " + s.error);
  }
  console.log("");
  console.log("  plan: " + e.planNote + (e.usedFallbackPlan ? "  [DEFAULT PLAN]" : ""));
  for (const st of e.steps) {
    console.log(
      "    w" + st.wave + " " + pad(st.stepId + " " + st.type, 14) + pad(st.model || "-", 22) + pad(st.status, 8) +
      "$" + st.costUsd.toFixed(5) + "  " + st.latencyMs + "ms" +
      (st.checked ? "  checked" : "") +
      (st.upgradedFrom ? "  upgraded from " + st.upgradedFrom : "") +
      (st.retried ? "  retried" : "") +
      (st.error ? "  " + st.error.slice(0, 80) : "")
    );
    if (st.checkNote) {
      console.log("        check: " + st.checkNote.slice(0, 140));
    }
  }
  if (r.judge) {
    console.log("");
    console.log("  judge " + r.judge.model + " ($" + r.judge.costUsd.toFixed(5) + ", not counted): " + (r.judge.error ? "ERROR " + r.judge.error : r.judge.note));
  }
  console.log("");
  console.log("  VERDICT: " + r.verdict);
}

function fakeReport(id: string, type: StepReport["type"], output: string): StepReport {
  return {
    stepId: id, type: type, description: "", status: "done", wave: 1, provider: null, model: null, firstChoice: null,
    retried: false, effort: null, freeTier: false, needed: 0, quality: 0, metBar: true, tokensIn: 0, tokensOut: 0, costUsd: 0,
    extraCostUsd: 0, baselineCostUsd: 0, latencyMs: 0, output: output, reason: "", error: null, checked: false,
    checkNote: null, upgradedFrom: null, agentId: null, finalAttemptId: null,
  };
}

async function main() {
  console.log("--- verdict wording ---");
  const base = { model: "gpt-6.2-astra", ms: 5000, error: null };
  const v1 = makeVerdict(0.01, 8000, 4, { ...base, costUsd: 0.05, score: 4 });
  check("plan cheaper, same score", v1.startsWith("The plan was 80% cheaper") && v1.includes("scored the same"), v1);
  const v2 = makeVerdict(0.01, 8000, 3, { ...base, costUsd: 0.05, score: 5 });
  check("plan cheaper, lower score -> says one call was better", v2.includes("one call gave the better answer"), "");
  const v3 = makeVerdict(0.08, 8000, 4, { ...base, costUsd: 0.05, score: 4 });
  check("one call cheaper -> says so plainly", v3.startsWith("One call was 38% cheaper") && v3.includes("not worth it"), v3);
  const v4 = makeVerdict(0.08, 8000, 5, { ...base, costUsd: 0.05, score: 3 });
  check("one call cheaper, plan better", v4.includes("but the plan scored higher"), "");
  const v5 = makeVerdict(0.01, 8000, null, { ...base, costUsd: 0.05, score: null });
  check("no judge scores -> cost only", v5.includes("quality is not compared"), "");
  check("every verdict has the price date", [v1, v2, v3, v4, v5].every((v) => v.includes(PRICES_LAST_CHECKED)), PRICES_LAST_CHECKED);

  console.log("");
  console.log("--- engine answer ---");
  const plan = examplePlan(); // s4 is a check on s2 + s3
  const reports = [fakeReport("s1", "summarize", "SUMMARY"), fakeReport("s2", "write", "EXPLANATION"), fakeReport("s3", "plan", "QUIZ"), fakeReport("s4", "check", "VERDICT: GOOD")];
  const ans = engineAnswer(plan, reports);
  check("last step is a check -> answer is what it checked (s2 + s3)", ans.includes("EXPLANATION") && ans.includes("QUIZ") && !ans.includes("VERDICT") && !ans.includes("SUMMARY"), JSON.stringify(ans));
  const noCheck = engineAnswer(plan.slice(0, 2), reports);
  check("last step not a check -> its own output", noCheck === "EXPLANATION", "");

  const strongest = strongestEnabled();
  console.log("strongest enabled (one-call side + judge): " + (strongest ? strongest.name : "none") + "   providers: " + process.env.PROVIDERS);

  console.log("");
  console.log("--- race, mock ---");
  process.env.MOCK_AI = "true";
  const ticks: string[] = [];
  const mock = await runWithReceipt(TASK, BALANCED, { onStepDone: (r) => ticks.push(r.stepId) });
  printReceipt(mock);
  check("mock: engine ran every step", mock.engine.steps.every((s) => s.status === "done"), "");
  check("mock: onStepDone passed through", ticks.length === mock.engine.steps.length, ticks.join(","));
  check("mock: engine cost = planner + steps", Math.abs(mock.engine.costUsd - (mock.engine.plannerCostUsd + mock.engine.stepsCostUsd)) < 1e-12, "");
  check("mock: both sides scored", mock.engine.score !== null && mock.single !== null && mock.single.score !== null, "");
  const solo = await runWithReceipt(TASK, BALANCED, { compareSingleCall: false });
  check("compareSingleCall:false -> no one-call side, no judge", solo.single === null && solo.judge === null && solo.verdict.includes("No single-call comparison"), "");

  if (REAL) {
    console.log("");
    console.log("--- race, REAL calls ---");
    process.env.MOCK_AI = "false";
    setConnectedAgents(agentsFromEnv()); // explicit: the keys in this machine's .env
    const real = await runWithReceipt(TASK, BALANCED, {
      onStepDone: (r) => console.log("   done: " + r.stepId + " " + r.status + " on " + (r.model || "-") + " after " + r.latencyMs + "ms"),
    });
    printReceipt(real);
    check("real: one-call side answered", real.single !== null && real.single.error === null, "");
    check("real: judge returned scores", real.engine.score !== null && real.single !== null && real.single.score !== null, "");
    console.log("");
    console.log("--- engine answer, first 500 chars ---");
    console.log(real.engine.answer.slice(0, 500));
    console.log("");
    console.log("--- one-call answer, first 500 chars ---");
    console.log(real.single ? real.single.answer.slice(0, 500) : "-");
  }

  console.log("");
  if (failures > 0) {
    console.log(failures + " test(s) failed");
    process.exit(1);
  }
  console.log("all receipt tests passed");
}

main();
