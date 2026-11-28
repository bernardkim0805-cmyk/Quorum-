// Tests for routing through user-connected agents. Run with: npm run test:agents
//
// Every adapter kind (api, cli, local) is replaced by a recording mock, and
// MOCK_AI is off so the engine takes its real code paths. No network calls,
// no paid calls.
//
// Proves: only connected agents are picked; dispatch reaches the adapter for
// the agent's access mode; unavailable agents are left out and reported;
// retry and check events carry the right ids and verdicts; events hold no raw
// text; observers can't break a run; shadow mode never changes routing.

import "dotenv/config";
import { runTask, WEIGHT_PRESETS } from "../src/index.js";
import { routingCandidates, setConnectedAgents, unavailableAgents } from "../src/agents.js";
import type { ConnectedAgent } from "../src/agents.js";
import { setAdapter, makeMockAdapter } from "../src/adapters.js";
import type { Adapter, AdapterKind, AdapterRequest, AdapterResult } from "../src/adapters.js";
import { runPlan } from "../src/runPlan.js";
import { newRunContext } from "../src/events.js";
import type { AttemptEvent, CheckEvent, EngineEvent, ShadowEvent } from "../src/events.js";
import { makeSnapshot } from "../src/learning.js";
import type { Step } from "../src/types.js";

process.env.MOCK_AI = "false";
process.env.FREE_ONLY = "false";

let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("PASS  " + name + (detail ? "  " + detail : ""));
  } else {
    console.log("FAIL  " + name + (detail ? "  " + detail : ""));
    failures = failures + 1;
  }
}

// ---- recording mock adapters ----

const calls: { kind: AdapterKind; agentId: string; checker: boolean }[] = [];
type Behaviour = (request: AdapterRequest) => AdapterResult | null;
let behaviour: Behaviour = () => null; // null = default mock answer

function isChecker(request: AdapterRequest): boolean {
  return request.systemPrompt.startsWith("You check one answer");
}

function recording(kind: AdapterKind): Adapter {
  const base = makeMockAdapter(kind);
  return {
    kind: kind,
    effects: "read-only", // Recording mocks cannot write external state.
    async call(request) {
      calls.push({ kind: kind, agentId: request.agent.agentId, checker: isChecker(request) });
      const special = behaviour(request);
      return special !== null ? special : base.call(request);
    },
  };
}

function plugAll() {
  setAdapter("api", recording("api"));
  setAdapter("cli", recording("cli"));
  setAdapter("local", recording("local"));
}

function result(status: AdapterResult["status"], text: string, usage: boolean, category: AdapterResult["failureCategory"] = null): AdapterResult {
  return {
    status: status,
    text: text,
    inputTokens: usage ? 100 : null,
    outputTokens: usage ? 50 : null,
    usageProvenance: usage ? "provider-reported" : "unavailable",
    failureCategory: category,
    retryable: category !== null,
    httpStatus: null,
  };
}

function attempts(events: EngineEvent[]): AttemptEvent[] {
  return events.filter((e) => e.kind === "attempt") as AttemptEvent[];
}
function checks(events: EngineEvent[]): CheckEvent[] {
  return events.filter((e) => e.kind === "check") as CheckEvent[];
}

// ---- the user's agents ----

const groq20: ConnectedAgent = {
  agentId: "a-groq20", provider: "custom-api", mode: "api-key", modelId: "openai/gpt-oss-20b", apiProvider: "groq", enabled: true, available: true,
};
const codex: ConnectedAgent = {
  agentId: "a-codex", provider: "codex", mode: "cli-subscription", modelId: "codex-cli", modelVersion: "1.2.3", enabled: true, available: true,
  quality: { summarize: 4, research: 4, write: 4, code: 5, plan: 4, check: 4 },
};
const local: ConnectedAgent = {
  agentId: "a-local", provider: "local-model", mode: "local-model", modelId: "llama-local", enabled: true, available: true,
  capabilities: ["summarize"], quality: { summarize: 5 },
};
const off: ConnectedAgent = {
  agentId: "a-off", provider: "gemini", mode: "api-key", modelId: "gemini-4-neon", apiProvider: "google", enabled: false, available: true,
};
const down: ConnectedAgent = {
  agentId: "a-down", provider: "codex", mode: "api-key", modelId: "gpt-6.2-astra", apiProvider: "openai", enabled: true, available: false,
  unavailableReason: "usage limit reached",
};
const CONNECTED = ["a-groq20", "a-codex", "a-local"];
const TASK = "Teach me how to factor quadratics and quiz me. CANARY-TASK-7731";

async function main() {
  plugAll();

  console.log("--- only connected agents are picked ---");
  const run = await runTask(TASK, WEIGHT_PRESETS.balanced, undefined, { executionApproved: true, compareSingleCall: true, agents: [groq20, codex, local, off, down] });
  const tries = attempts(run.events);
  check("plan came from a connected planner", run.plan.note.includes("made"), run.plan.note.slice(0, 80));
  check("every step ran on a connected agent", run.receipt.engine.steps.every((s) => s.agentId !== null && CONNECTED.includes(s.agentId)), run.receipt.engine.steps.map((s) => s.stepId + "=" + s.agentId).join(" "));
  check("every call (planner, steps, checks, comparison, judge) used a connected agent", tries.every((e) => CONNECTED.includes(e.agentId)), tries.length + " calls");
  check("switched-off and unavailable agents never called", !calls.some((c) => c.agentId === "a-off" || c.agentId === "a-down"), "");
  const roles = new Set(tries.map((e) => e.role));
  check("planner, execution, comparison and judge all went through adapters", roles.has("planner") && roles.has("execution") && roles.has("comparison") && roles.has("judge"), [...roles].join(","));

  console.log("");
  console.log("--- unavailable agents are reported ---");
  const offRow = run.unavailableAgents.find((u) => u.agentId === "a-off");
  const downRow = run.unavailableAgents.find((u) => u.agentId === "a-down");
  check("switched-off agent listed", offRow !== undefined && offRow.reason.includes("switched off"), offRow ? offRow.reason : "missing");
  check("unavailable agent listed with its reason", downRow !== undefined && downRow.reason === "usage limit reached", downRow ? downRow.reason : "missing");

  setAdapter("cli", undefined); // back to the real one, which isn't built
  setConnectedAgents([codex]);
  const cliRow = unavailableAgents().find((u) => u.agentId === "a-codex");
  check("CLI agent without a built adapter is excluded and says why", routingCandidates().length === 0 && cliRow !== undefined && cliRow.reason.includes("not built"), cliRow ? cliRow.reason : "missing");
  setConnectedAgents([]);
  check("nothing connected (real mode) -> nothing eligible", routingCandidates().length === 0 && unavailableAgents().some((u) => u.reason.includes("no agents are connected")), "");
  setConnectedAgents(null);
  plugAll();

  console.log("");
  console.log("--- dispatch reaches the adapter for each access mode ---");
  const kindOf: Record<string, AdapterKind> = { "a-groq20": "api", "a-codex": "cli", "a-local": "local" };
  check("every call went to its agent's adapter kind", calls.every((c) => kindOf[c.agentId] === c.kind), "");
  check("attempt events name the adapter kind", tries.every((e) => e.adapter === kindOf[e.agentId]), "");
  const localSteps = run.receipt.engine.steps.filter((s) => s.agentId === "a-local");
  check("local agent (summarize only) did no other step type", localSteps.every((s) => s.type === "summarize"), localSteps.map((s) => s.type).join(",") || "not used");
  check("model version is carried when known", tries.filter((e) => e.agentId === "a-codex").every((e) => e.modelVersion === "1.2.3"), "");

  console.log("");
  console.log("--- ids ---");
  check("one runId on every event", run.events.every((e) => e.runId === run.runId) && run.receipt.runId === run.runId, run.runId.slice(0, 8));
  check("every eventId is unique", new Set(run.events.map((e) => e.eventId)).size === run.events.length, run.events.length + " events");
  check("every attemptId is unique", new Set(tries.map((e) => e.attemptId)).size === tries.length, "");
  check("StepReport.finalAttemptId links to an attempt event", run.receipt.engine.steps.filter((s) => s.status === "done").every((s) => tries.some((e) => e.attemptId === s.finalAttemptId)), "");

  console.log("");
  console.log("--- retry: identities and replacement chain ---");
  const write: Step[] = [{ id: "s1", type: "write", description: "Explain factoring.", difficulty: 1, dependsOn: [], critical: false }];
  setConnectedAgents([groq20, codex]);
  behaviour = (req) => (req.agent.agentId === "a-codex" && !isChecker(req) ? result("failed", "", false, "rate_limited") : null);
  const retryCtx = newRunContext();
  const retryRun = await runPlan(write, "task", WEIGHT_PRESETS.cheap, undefined, retryCtx);
  const rt = attempts(retryCtx.events).filter((e) => e.stepId === "s1" && e.role !== "checker");
  check("first try on codex failed, retried on groq", rt.length === 2 && rt[0].agentId === "a-codex" && rt[0].outcome === "failed" && rt[1].agentId === "a-groq20" && rt[1].role === "retry", rt.map((e) => e.agentId + ":" + e.role + ":" + e.outcome).join(" "));
  check("retry points at the failed attempt", rt.length === 2 && rt[1].replacesAttemptId === rt[0].attemptId && rt[1].retryReason === "error" && rt[1].attemptNumber === 2, "");
  check("failed attempt: category kept, usage null not 0", rt.length > 0 && rt[0].failureCategory === "rate_limited" && rt[0].inputTokens === null, "");
  check("StepReport says retried, v1 fields intact", retryRun.reports[0].retried && retryRun.reports[0].firstChoice === "codex-cli", "");

  console.log("");
  console.log("--- check FAIL is pinned to the answer that failed ---");
  // terra (write 4) just meets a difficulty-2 write bar of 4: borderline, so it is checked.
  const terra: ConnectedAgent = { agentId: "a-terra", provider: "codex", mode: "api-key", modelId: "gpt-6.1-terra", apiProvider: "openai", enabled: true, available: true };
  const astra: ConnectedAgent = { agentId: "a-astra", provider: "custom-api", mode: "api-key", modelId: "gpt-6.2-astra", apiProvider: "groq", enabled: true, available: true };
  setConnectedAgents([terra, astra]);
  const write2: Step[] = [{ id: "s1", type: "write", description: "Explain factoring.", difficulty: 2, dependsOn: [], critical: false }];
  behaviour = (req) => (isChecker(req) ? result("succeeded", "FAIL\nThe worked example has a wrong factor pair.", true) : null);
  const failCtx = newRunContext();
  const failRun = await runPlan(write2, "task", WEIGHT_PRESETS.cheap, undefined, failCtx);
  const ft = attempts(failCtx.events);
  const exec = ft.find((e) => e.role === "execution");
  const redo = ft.find((e) => e.role === "retry");
  const fc = checks(failCtx.events);
  check("one check event, verdict FAIL, model checker", fc.length === 1 && fc[0].verdict === "FAIL" && fc[0].checker === "model", fc.map((c) => c.verdict).join(","));
  check("FAIL attributed to the answer-producing attempt", exec !== undefined && fc.length === 1 && fc[0].checkedAttemptId === exec.attemptId, "");
  check("checker identity recorded", fc.length === 1 && fc[0].checkerAgentId !== null && fc[0].checkerAttemptId !== null && ft.some((e) => e.role === "checker" && e.attemptId === fc[0].checkerAttemptId), fc.length ? String(fc[0].checkerAgentId) : "");
  check("redo replaces the failed answer, reason check-failed", redo !== undefined && exec !== undefined && redo.replacesAttemptId === exec.attemptId && redo.retryReason === "check-failed", "");
  check("the redo itself is not blamed (no check points at it)", redo !== undefined && !fc.some((c) => c.checkedAttemptId === redo.attemptId), "");
  check("StepReport.upgradedFrom = terra", failRun.reports[0].upgradedFrom === "gpt-6.1-terra" && failRun.reports[0].model === "gpt-6.2-astra", "");

  console.log("");
  console.log("--- a broken checker is UNKNOWN, never PASS ---");
  behaviour = (req) => (isChecker(req) ? result("failed", "", false, "provider_error") : null);
  const brokenCtx = newRunContext();
  const brokenRun = await runPlan(write2, "task", WEIGHT_PRESETS.cheap, undefined, brokenCtx);
  const bc = checks(brokenCtx.events);
  check("checker error -> verdict UNKNOWN (checker_failed)", bc.length === 1 && bc[0].verdict === "UNKNOWN" && bc[0].reasonCode === "checker_failed", bc.map((c) => c.verdict).join(","));
  check("answer kept, no upgrade", brokenRun.reports[0].status === "done" && brokenRun.reports[0].upgradedFrom === null, "");
  behaviour = (req) => (isChecker(req) ? result("succeeded", "Looks fine to me overall.", true) : null);
  const vagueCtx = newRunContext();
  await runPlan(write2, "task", WEIGHT_PRESETS.cheap, undefined, vagueCtx);
  const vc = checks(vagueCtx.events);
  check("no clear PASS/FAIL -> UNKNOWN", vc.length === 1 && vc[0].verdict === "UNKNOWN" && vc[0].reasonCode === "no_clear_verdict", "");

  console.log("");
  console.log("--- sent, outcome unknown ---");
  setConnectedAgents([groq20, codex]);
  behaviour = (req) => (req.agent.agentId === "a-codex" && !isChecker(req) ? result("unknown", "", false, "timeout") : null);
  const unkCtx = newRunContext();
  await runPlan(write, "task", WEIGHT_PRESETS.cheap, undefined, unkCtx);
  const ut = attempts(unkCtx.events).filter((e) => e.agentId === "a-codex");
  check("timeout after send -> outcome unknown, usage unknown", ut.length === 1 && ut[0].outcome === "unknown" && ut[0].inputTokens === null && !ut[0].usageComplete, ut.map((e) => e.outcome).join(","));
  check("unknown outcome is not a quality FAIL", !checks(unkCtx.events).some((c) => c.verdict === "FAIL" && c.checkedAttemptId === (ut[0] ? ut[0].attemptId : "")), "");

  console.log("");
  console.log("--- no raw text in events ---");
  behaviour = () => null;
  const text = JSON.stringify(run.events);
  check("task text, prompts and outputs never appear in events", !text.includes("CANARY-TASK-7731") && !text.includes("[MOCK") && !text.includes("You split a student"), "");

  console.log("");
  console.log("--- observers can't break a run ---");
  setConnectedAgents(null);
  let seen = 0;
  const syncBad = await runTask(TASK, WEIGHT_PRESETS.balanced, undefined, {
    executionApproved: true,
    agents: [groq20, codex],
    compareSingleCall: false,
    observer: { emit() { seen = seen + 1; throw new Error("observer bug"); } },
  });
  check("observer that throws: run completes, observer saw every event", syncBad.receipt.engine.steps.length > 0 && seen === syncBad.events.length, seen + " events");
  const asyncBad = await runTask(TASK, WEIGHT_PRESETS.balanced, undefined, {
    executionApproved: true,
    agents: [groq20, codex],
    compareSingleCall: false,
    observer: { async emit() { throw new Error("async observer bug"); } },
  });
  await new Promise((r) => setTimeout(r, 20)); // let rejections surface
  check("observer that rejects: run completes, no crash", asyncBad.receipt.engine.steps.length > 0, "");

  console.log("");
  console.log("--- shadow mode ---");
  const plain = await runTask(TASK, WEIGHT_PRESETS.balanced, undefined, { executionApproved: true, agents: [groq20, codex], compareSingleCall: false });
  const snapshot = makeSnapshot({ version: "ema-test-1", source: "learned", scores: { "codex-cli": { summarize: 1.5, write: 1.2, plan: 1.4, check: 1.1, research: 1.3 } } });
  const shadowed = await runTask(TASK, WEIGHT_PRESETS.balanced, undefined, { executionApproved: true, agents: [groq20, codex], compareSingleCall: false, shadowSnapshot: snapshot });
  const se = shadowed.events.filter((e) => e.kind === "shadow") as ShadowEvent[];
  check("one shadow event per step that picked a model", se.length === shadowed.receipt.engine.steps.filter((s) => s.firstChoice !== null).length && se.every((e) => e.snapshotVersion === "ema-test-1"), se.length + " events");
  check("shadow never changes the live picks", JSON.stringify(plain.receipt.engine.steps.map((s) => s.agentId)) === JSON.stringify(shadowed.receipt.engine.steps.map((s) => s.agentId)), "");
  check("shadow records disagreement where the learned scores differ", se.some((e) => !e.agree), se.filter((e) => !e.agree).length + " disagree");
  let frozen = false;
  try {
    (snapshot.scores as Record<string, unknown>)["x"] = {};
  } catch (err) {
    frozen = true;
  }
  check("snapshot is immutable", frozen && Object.isFrozen(snapshot) && Object.isFrozen(snapshot.scores), "");
  let rejected = false;
  try {
    makeSnapshot({ version: "bad", source: "learned", scores: { m: { write: 7 } } });
  } catch (err) {
    rejected = true;
  }
  check("fractional scores allowed, out-of-range rejected", snapshot.scores["codex-cli"].write === 1.2 && rejected, "");

  console.log("");
  console.log("--- tokens kept apart from dollars ---");
  setConnectedAgents(null);
  behaviour = (req) => (req.agent.agentId === "a-codex" && !isChecker(req) ? result("succeeded", "A long enough answer about factoring quadratics for the student.", false) : null);
  const tok = await runTask(TASK, WEIGHT_PRESETS.balanced, undefined, { executionApproved: true, agents: [groq20, codex], compareSingleCall: false });
  const usage = tok.receipt.engine.tokens;
  check("unknown usage stays unknown (counted, not added as 0)", !usage.complete && usage.attemptsWithUnknownUsage > 0, JSON.stringify(usage));
  const codexTries = attempts(tok.events).filter((e) => e.agentId === "a-codex");
  check("subscription agent: dollar cost not per-token, pricing labelled", codexTries.length > 0 && codexTries.every((e) => e.pricing === "subscription"), "");
  behaviour = () => null;

  console.log("");
  console.log("--- StepReport v1 is intact ---");
  const v1 = ["stepId", "type", "description", "status", "wave", "provider", "model", "firstChoice", "retried", "effort", "freeTier", "needed", "quality", "metBar", "tokensIn", "tokensOut", "costUsd", "extraCostUsd", "baselineCostUsd", "latencyMs", "output", "reason", "error", "checked", "checkNote", "upgradedFrom"];
  const keys = Object.keys(run.receipt.engine.steps[0]);
  check("all 26 frozen fields present", v1.every((k) => keys.includes(k)), "");
  check("only additive new fields", keys.filter((k) => !v1.includes(k)).join(",") === "agentId,finalAttemptId,executionOutcome,qualityVerdict", keys.filter((k) => !v1.includes(k)).join(","));

  setAdapter("api", undefined);
  setAdapter("cli", undefined);
  setAdapter("local", undefined);

  console.log("");
  if (failures > 0) {
    console.log(failures + " test(s) failed");
    process.exit(1);
  }
  console.log("all connected-agent tests passed");
}

main();
