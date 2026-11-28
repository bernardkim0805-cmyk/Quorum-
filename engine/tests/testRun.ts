// Tests for runPlan. Run with: npm run test:run
//
// Mock by default (no API calls). RUN_REAL=true makes real calls for the last
// part: split + run one teaching task.
//
// The failure test plugs in an API adapter that always times out, so it makes
// no network calls at all.

import "dotenv/config";
import { runPlan, getReadySteps, buildInput, pickBackup } from "../src/runPlan.js";
import type { StepReport, StepStatus } from "../src/runPlan.js";
import { splitTask, examplePlan } from "../src/splitter.js";
import { models } from "../src/models.js";
import { toCandidate, setConnectedAgents, agentsFromEnv } from "../src/agents.js";
import { setAdapter } from "../src/adapters.js";
import { newRunContext } from "../src/events.js";
import type { AttemptEvent } from "../src/events.js";
import type { Step, Weights } from "../src/types.js";

// A table row as the connected candidate the engine would route to.
function asCandidate(name: string) {
  const m = models.find((x) => x.name === name)!;
  return toCandidate({ agentId: "fixture:" + name, provider: "custom-api", mode: "api-key", modelId: name, apiProvider: m.provider, enabled: true, available: true });
}

const REAL = process.env.RUN_REAL === "true";
const BALANCED: Weights = { quality: 0.4, cost: 0.4, speed: 0.2 };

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

function waveOf(reports: StepReport[], id: string): number {
  for (const r of reports) {
    if (r.stepId === id) {
      return r.wave;
    }
  }
  return -1;
}

function printReports(reports: StepReport[]) {
  console.log("        " + pad("wave", 6) + pad("step", 14) + pad("model", 22) + pad("status", 8) + pad("cost", 11) + "ms");
  for (const r of reports) {
    console.log(
      "        " +
      pad(String(r.wave), 6) +
      pad(r.stepId + " " + r.type, 14) +
      pad(r.model || "-", 22) +
      pad(r.status, 8) +
      pad("$" + r.costUsd.toFixed(5), 11) +
      r.latencyMs +
      (r.retried ? "  (retried, first choice " + r.firstChoice + ")" : "") +
      (r.error ? "  " + r.error.slice(0, 90) : "")
    );
  }
}

async function main() {
  const savedEnv = { ...process.env };
  process.env.MOCK_AI = "true";

  console.log("--- helpers ---");

  // getReadySteps
  const plan = examplePlan(); // s1 -> (s2, s3) -> s4
  const status: Record<string, StepStatus> = { s1: "waiting", s2: "waiting", s3: "waiting", s4: "waiting" };
  check("ready at start: only s1", getReadySteps(plan, status).map((s) => s.id).join(",") === "s1", "");
  status.s1 = "done";
  check("after s1: s2 and s3", getReadySteps(plan, status).map((s) => s.id).join(",") === "s2,s3", "");
  status.s2 = "done";
  check("s4 waits for both s2 and s3", getReadySteps(plan, status).map((s) => s.id).join(",") === "s3", "");

  // buildInput
  process.env.MAX_DEP_CHARS = "20";
  const input = buildInput("Teach me photosynthesis", plan[3], plan, { s2: "x".repeat(50), s3: "quiz here" });
  check(
    "buildInput: task, both deps, cut marker, YOUR STEP",
    input.includes("Teach me photosynthesis") &&
      input.includes("OUTPUT OF STEP s2 (write)") &&
      input.includes("OUTPUT OF STEP s3 (plan)") &&
      input.includes("[...cut to 20 characters]") &&
      input.trim().endsWith("YOUR STEP: " + plan[3].description),
    ""
  );
  if (savedEnv.MAX_DEP_CHARS === undefined) delete process.env.MAX_DEP_CHARS; else process.env.MAX_DEP_CHARS = savedEnv.MAX_DEP_CHARS;

  // pickBackup, full table so the answer is fixed
  process.env.PROVIDERS = "google,openai,groq";
  const oss20 = asCandidate("openai/gpt-oss-20b");
  const backup = pickBackup(plan[0], oss20, "short input");
  check("backup: different model, at least as good", backup !== null && backup.name !== oss20.name && backup.quality.summarize >= oss20.quality.summarize, backup ? backup.name : "none");
  process.env.FREE_ONLY = "true";
  const neon = asCandidate("gemini-4-neon");
  const weaker = pickBackup(plan[3], neon, "short input");
  check("backup: none as good -> best remaining", weaker !== null && weaker.free, weaker ? weaker.name + " q" + weaker.quality.check : "none");
  if (savedEnv.FREE_ONLY === undefined) delete process.env.FREE_ONLY; else process.env.FREE_ONLY = savedEnv.FREE_ONLY;
  check("backup: prefers a different provider", backup !== null && backup.provider !== oss20.provider, oss20.provider + " -> " + (backup ? backup.provider : "none"));
  const luna = asCandidate("gpt-6-luna");
  const lunaBackup = pickBackup(plan[0], luna, "short input");
  check("backup: luna fails -> not terra (same account)", lunaBackup !== null && lunaBackup.provider !== "openai", lunaBackup ? lunaBackup.name : "none");
  process.env.PROVIDERS = "openai";
  const onlyOpenai = pickBackup(plan[0], luna, "short input");
  check("backup: only one provider on -> same provider is fine", onlyOpenai !== null && onlyOpenai.provider === "openai" && onlyOpenai.name !== "gpt-6-luna", onlyOpenai ? onlyOpenai.name : "none");
  if (savedEnv.PROVIDERS === undefined) delete process.env.PROVIDERS; else process.env.PROVIDERS = savedEnv.PROVIDERS;

  console.log("");
  console.log("--- runPlan, mock ---");

  // normal run: 3 waves, everything done, callback fires once per step
  const seen: string[] = [];
  const result = await runPlan(plan, "Teach me photosynthesis", BALANCED, (r) => seen.push(r.stepId));
  printReports(result.reports);
  check("all 4 steps done", result.reports.every((r) => r.status === "done"), "");
  check("3 waves (s1 | s2,s3 | s4)", result.waves === 3, "got " + result.waves);
  check("s2 and s3 ran in the same wave", waveOf(result.reports, "s2") === waveOf(result.reports, "s3"), "");
  let order = true;
  for (const step of plan) {
    for (const dep of step.dependsOn) {
      if (waveOf(result.reports, dep) >= waveOf(result.reports, step.id)) {
        order = false;
      }
    }
  }
  check("every dependency ran in an earlier wave", order, "");
  check("onStepDone called once per step", seen.length === 4 && new Set(seen).size === 4, seen.join(","));
  let sum = 0;
  for (const r of result.reports) {
    sum = sum + r.costUsd;
  }
  check("totalCost = sum of step costs", Math.abs(sum - result.totalCost) < 1e-12, "");
  let flagsRight = true;
  for (const r of result.reports) {
    const row = models.find((m) => m.name === r.model);
    if (row === undefined || r.freeTier !== row.free) {
      flagsRight = false;
    }
  }
  check("freeTier matches the model (Groq = free)", flagsRight, result.reports.map((r) => r.stepId + "=" + r.freeTier).join(" "));
  check("reports come back in plan order", result.reports.map((r) => r.stepId).join(",") === "s1,s2,s3,s4", "");

  // groups of MAX_PARALLEL=1 still give the same waves
  process.env.MAX_PARALLEL = "1";
  const serial = await runPlan(plan, "Teach me photosynthesis", BALANCED);
  check("MAX_PARALLEL=1: still 3 waves, all done", serial.waves === 3 && serial.reports.every((r) => r.status === "done"), "");
  if (savedEnv.MAX_PARALLEL === undefined) delete process.env.MAX_PARALLEL; else process.env.MAX_PARALLEL = savedEnv.MAX_PARALLEL;

  // budget: wave 1 spends more than the cap, so no wave 2
  process.env.MAX_BUDGET_USD = "0.0000001";
  const broke = await runPlan(plan, "Teach me photosynthesis", BALANCED);
  const skipped = broke.reports.filter((r) => r.error !== null && r.error.includes("budget"));
  check("budget: stops after wave 1", broke.stoppedForBudget && broke.waves === 1, "waves=" + broke.waves);
  check("budget: s2, s3, s4 marked failed with the reason", skipped.length === 3, skipped.length > 0 ? skipped[0].error! : "");
  if (savedEnv.MAX_BUDGET_USD === undefined) delete process.env.MAX_BUDGET_USD; else process.env.MAX_BUDGET_USD = savedEnv.MAX_BUDGET_USD;

  // a listener that throws must not break the run
  const tough = await runPlan(plan, "Teach me photosynthesis", BALANCED, () => {
    throw new Error("teammate bug");
  });
  check("throwing onStepDone is ignored", tough.reports.every((r) => r.status === "done"), "");

  console.log("");
  console.log("--- runPlan, failures (plugged adapter always times out; no network) ---");
  setAdapter("api", {
    kind: "api",
    async call() {
      return { status: "unknown", text: "", inputTokens: null, outputTokens: null, usageProvenance: "unavailable", failureCategory: "timeout", retryable: true, httpStatus: null };
    },
  });
  const failCtx = newRunContext();
  const chain: Step[] = [
    { id: "s1", type: "summarize", description: "sum", difficulty: 1, dependsOn: [], critical: false },
    { id: "s2", type: "write", description: "explain", difficulty: 2, dependsOn: ["s1"], critical: false },
  ];
  const broken = await runPlan(chain, "anything", BALANCED, undefined, failCtx);
  printReports(broken.reports);
  const r1 = broken.reports[0];
  const r2 = broken.reports[1];
  check("s1 retried on a backup, then failed", r1.status === "failed" && r1.retried && r1.error !== null && r1.error.includes("backup"), "");
  const backupName = r1.error ? (r1.error.match(/backup (\S+) failed/) || [])[1] : undefined;
  const firstRow = models.find((m) => m.name === r1.firstChoice);
  const backupRow = models.find((m) => m.name === backupName);
  check(
    "live retry went to a different provider",
    firstRow !== undefined && backupRow !== undefined && firstRow.provider !== backupRow.provider,
    (r1.firstChoice || "?") + " -> " + (backupName || "?")
  );
  check("s2 marked failed: needs s1", r2.status === "failed" && r2.error === "not run: needs s1, which failed", r2.error || "");
  check("failed run costs nothing", broken.totalCost === 0, "");
  const tries = failCtx.events.filter((e) => e.kind === "attempt") as AttemptEvent[];
  check("2 attempt events: execution then retry", tries.length === 2 && tries[0].role === "execution" && tries[1].role === "retry", tries.map((e) => e.role).join(","));
  check("retry has its own attemptId and points at the first", tries.length === 2 && tries[0].attemptId !== tries[1].attemptId && tries[1].replacesAttemptId === tries[0].attemptId && tries[1].attemptNumber === 2, "");
  check("timeout = outcome unknown, usage null (not 0)", tries.every((e) => e.outcome === "unknown" && e.inputTokens === null && !e.usageComplete), "");
  setAdapter("api", undefined);

  console.log("");
  console.log("--- split + run one teaching task (" + (REAL ? "REAL calls" : "mock") + ") ---");
  process.env.MOCK_AI = REAL ? "false" : "true";
  if (REAL) {
    setConnectedAgents(agentsFromEnv()); // explicit: the keys in this machine's .env
  }
  console.log("providers: " + process.env.PROVIDERS);

  const task = "I don't understand how to solve quadratic equations by factoring. Teach me and then quiz me.";
  const split = await splitTask(task);
  console.log("planner: " + split.note + "  (in=" + split.tokensIn + " out=" + split.tokensOut + ")");

  const live = await runPlan(split.steps, task, BALANCED, (r) => {
    console.log("   done: " + r.stepId + " " + r.status + " on " + (r.model || "-") + " after " + r.latencyMs + "ms");
  });
  printReports(live.reports);
  console.log(
    "total $" + live.totalCost.toFixed(5) +
    "  baseline $" + live.totalBaseline.toFixed(5) +
    "  saved " + live.savedPercent.toFixed(1) + "%" +
    "  " + live.waves + " waves  " + (live.totalMs / 1000).toFixed(1) + "s" +
    (live.stoppedForBudget ? "  STOPPED FOR BUDGET" : "")
  );
  check("teaching task: every step done", live.reports.every((r) => r.status === "done"), "");

  if (REAL) {
    const last = live.reports[live.reports.length - 1];
    console.log("");
    console.log("last step output (" + last.stepId + ", first 600 chars):");
    console.log(last.output.slice(0, 600));
  }

  console.log("");
  if (failures > 0) {
    console.log(failures + " test(s) failed");
    process.exit(1);
  }
  console.log("all runPlan tests passed");
}

main();
