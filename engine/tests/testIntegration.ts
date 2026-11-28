import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareTask, executeTask, runTask, toOrchestrationPlan, WEIGHT_PRESETS } from "../src/index.js";
import { createDispatchAdapter, apiAdapter } from "../src/adapters.js";
import type { Adapter, AdapterResult } from "../src/adapters.js";
import type { ConnectedAgent } from "../src/agents.js";
import type { AttemptEvent } from "../src/events.js";
import { jsonlFileSink } from "../src/learning.js";
import { createLearningObserver } from "../src/feedback.js";
import type { LearningCommand } from "../src/feedback.js";

process.env.MOCK_AI = "false";
process.env.RUN_REAL = "false";
// An unexpected network request fails locally. No test needs a live provider.
globalThis.fetch = async () => { throw new Error("Network disabled in integration tests"); };

const step = { id: "s1", type: "summarize", description: "Summarize the request", difficulty: 1, dependsOn: [], critical: false };
const plan = JSON.stringify({ steps: [step] });
const answer = "A sufficiently long test answer for a real routing and adapter round trip.";
const weights = WEIGHT_PRESETS.balanced;
const agent = (id: string): ConnectedAgent => ({ agentId: id, provider: "claude", mode: "cli-subscription", modelId: "shared-model", modelVersion: "test-v1", enabled: true, available: true, quality: { summarize: 5, plan: 5 } });
const success = (text: string, inputTokens: number | null = 10, outputTokens: number | null = 5): AdapterResult => ({ status: "succeeded", text, inputTokens, outputTokens, usageProvenance: "provider-reported", failureCategory: null, retryable: false, httpStatus: null });
function adapter(calls: string[]): Adapter {
  return { kind: "cli", async call(r) { calls.push(r.agent.agentId + ":" + (r.systemPrompt.startsWith("You split") ? "plan" : "work")); return success(r.systemPrompt.startsWith("You split") ? plan : answer); } };
}
function attempts(events: readonly { kind: string }[]): AttemptEvent[] { return events.filter((e) => e.kind === "attempt") as AttemptEvent[]; }

test("preparing incurs planning only; approval executes once without replanning", async () => {
  const calls: string[] = [];
  const prepared = await prepareTask("Summarize this", weights, { agents: [agent("a")], adapters: { cli: adapter(calls) }, requestId: "request-a", runId: "host-run-a" });
  assert.deepEqual(calls, ["a:plan"]);
  assert.equal(prepared.runId, "host-run-a");
  assert.equal(toOrchestrationPlan(prepared).workItems[0].assignedAgentId, "a");
  await assert.rejects(executeTask(prepared, { approved: false }), /approval/);
  assert.deepEqual(calls, ["a:plan"]);
  const result = await executeTask(prepared, { approved: true });
  assert.deepEqual(calls, ["a:plan", "a:work"]);
  assert.equal(result.status, "completed");
  assert.equal(result.receipt.single, null); // no unauthorized comparison
  assert.equal(result.plan.steps[0].assignedAgentId, "a");
  assert(attempts(result.events).every((e) => e.requestId === "request-a" && e.runId === "host-run-a"));
  await assert.rejects(executeTask(prepared, { approved: true }), /already executed/);
});

test("runTask awaits approval; declining cannot dispatch work", async () => {
  const calls: string[] = [];
  await assert.rejects(runTask("Summarize", weights, undefined, { agents: [agent("a")], adapters: { cli: adapter(calls) }, approvePlan: async () => false }), /approval/);
  assert.deepEqual(calls, ["a:plan"]);
});

test("concurrent users keep their agents and adapters isolated", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const seen: string[] = [];
  const a: Adapter = { kind: "cli", async call(r) { seen.push("A:" + r.agent.agentId); if (r.systemPrompt.startsWith("You split")) { await gate; return success(plan); } return success(answer); } };
  const pending = runTask("A", weights, undefined, { agents: [agent("A")], adapters: { cli: a }, executionApproved: true });
  await new Promise((resolve) => setImmediate(resolve));
  const b = await runTask("B", weights, undefined, { agents: [agent("B")], adapters: { cli: adapter(seen) }, executionApproved: true });
  release();
  const resultA = await pending;
  assert(attempts(resultA.events).every((e) => e.agentId === "A"));
  assert(attempts(b.events).every((e) => e.agentId === "B"));
  assert.deepEqual(seen.filter((s) => s.startsWith("A:")), ["A:A", "A:A"]);
});

test("host Dispatch adapter receives the selected identity, signal, and IDs", async () => {
  const messages: Array<{ agentId: string; attemptId: string; requestId: string }> = [];
  const bridge = createDispatchAdapter("cli", async (message) => {
    messages.push(message);
    assert(message.signal instanceof AbortSignal);
    assert.equal(message.readOnly, message.system.startsWith("You split"));
    return { artifact: message.system.startsWith("You split") ? plan : answer, usage: { inputTokens: 12, outputTokens: null } };
  }, "read-only");
  const result = await runTask("Bridge", weights, undefined, { agents: [agent("connected")], adapters: { cli: bridge }, executionApproved: true, requestId: "request-bridge" });
  assert(messages.every((m) => m.agentId === "connected" && m.requestId === "request-bridge" && m.attemptId));
  assert.equal(result.receipt.engine.tokens.complete, false);
  assert.equal(result.receipt.engine.tokens.inputTokens, 24); // retain known half of partial usage
  assert(attempts(result.events).every((e) => e.outputTokens === null && e.costUsd === null));
});

test("a configured custom API can use its supplied connection adapter", async () => {
  const custom = { ...agent("custom"), provider: "custom-api" as const, mode: "api-key" as const };
  const bridge = createDispatchAdapter("api", async (m) => ({ artifact: m.system.startsWith("You split") ? plan : answer }), "read-only");
  const result = await runTask("Custom", weights, undefined, { agents: [custom], adapters: { api: bridge }, executionApproved: true });
  assert.equal(result.status, "completed");
  assert(attempts(result.events).every((e) => e.agentId === "custom" && !e.usageComplete));
});

test("unknown provider usage remains null even through the built-in API adapter", async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-only-not-a-real-key";
  globalThis.fetch = async () => new Response(JSON.stringify({ id: "fake", choices: [{ index: 0, message: { role: "assistant", content: plan }, finish_reason: "stop" }] }), { headers: { "Content-Type": "application/json" } });
  try {
    const a = { ...agent("api"), mode: "api-key" as const, provider: "codex" as const, apiProvider: "openai" as const, modelId: "gpt-6.2-astra" };
    const prepared = await prepareTask("API", weights, { agents: [a], adapters: { api: apiAdapter } });
    const event = attempts(prepared.events)[0];
    assert.equal(event.inputTokens, null);
    assert.equal(event.outputTokens, null);
    assert.equal(event.usageComplete, false);
    assert.equal(event.costUsd, null);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldKey;
  }
});

test("cancellation reaches dispatch and prevents retries/dependent work", async () => {
  const controller = new AbortController();
  let count = 0;
  const cancelled: Adapter = { kind: "cli", async call(r) {
    if (r.systemPrompt.startsWith("You split")) return success(plan);
    count++;
    controller.abort();
    return new Promise(() => {});
  } };
  const result = await runTask("Cancel", weights, undefined, { agents: [agent("a"), agent("b")], adapters: { cli: cancelled }, signal: controller.signal, executionApproved: true });
  assert.equal(result.status, "cancelled");
  assert.equal(count, 1);
  assert.equal(attempts(result.events).at(-1)?.outcome, "cancelled");
});

test("uncertain writes are unresolved and never automatically retried", async () => {
  let count = 0;
  const writes: Adapter = { kind: "cli", effects: "may-write", async call(r) {
    if (r.systemPrompt.startsWith("You split")) return success(plan);
    count++;
    throw new Error("private credential and provider text must not escape");
  } };
  const result = await runTask("Write", weights, undefined, { agents: [agent("a"), agent("b")], adapters: { cli: writes }, executionApproved: true });
  assert.equal(count, 1);
  assert.equal(result.status, "unresolved");
  assert(!JSON.stringify(result).includes("private credential"));
});

test("observer rejections are handled and drained before returning", async () => {
  const calls: string[] = [];
  const result = await runTask("Observe", weights, async () => { throw new Error("callback failure"); }, { agents: [agent("a")], adapters: { cli: adapter(calls) }, executionApproved: true, observer: { async emit() { await Promise.resolve(); throw new Error("sink failure"); } } });
  assert.equal(result.status, "completed");
  assert(result.observationDelivery.failed >= result.events.length);
  assert.equal(result.observationDelivery.pending, 0);
});

test("private JSONL sink preserves event order and restricts file permissions", async () => {
  const directory = await mkdtemp(join(tmpdir(), "quorum-engine-"));
  try {
    const path = join(directory, "run.jsonl");
    const result = await runTask("Log", weights, undefined, { agents: [agent("a")], adapters: { cli: adapter([]) }, executionApproved: true, observer: jsonlFileSink(path) });
    const saved = (await readFile(path, "utf8")).trim().split("\n").map((s) => JSON.parse(s));
    assert.deepEqual(saved.map((e) => e.eventId), result.events.map((e) => e.eventId));
    assert.equal((await stat(path)).mode & 0o777, 0o600);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("empty capabilities, disabled agents, and invalid metadata cannot become candidates", async () => {
  for (const a of [{ ...agent("a"), capabilities: [] }, { ...agent("a"), enabled: false }, { ...agent("a"), quality: { plan: NaN } }]) {
    await assert.rejects(prepareTask("No", weights, { agents: [a], adapters: { cli: adapter([]) } }));
  }
});

test("an unclear checker verdict is UNKNOWN without changing answer-retention policy", async () => {
  const a = { ...agent("a"), quality: { ...agent("a").quality, write: 4 } };
  const checked: Adapter = { kind: "cli", async call(r) {
    if (r.systemPrompt.startsWith("You split")) return success(JSON.stringify({ steps: [{ ...step, type: "write", difficulty: 2 }] }));
    if (r.systemPrompt.startsWith("You check")) return success("BYPASS\nNot an explicit verdict");
    return success(answer);
  } };
  const result = await runTask("Check", weights, undefined, { agents: [a], adapters: { cli: checked }, executionApproved: true });
  assert.equal(result.receipt.engine.steps[0].status, "done");
  assert.equal(result.receipt.engine.steps[0].qualityVerdict, "UNKNOWN");
  assert(result.events.some((e) => e.kind === "check" && e.verdict === "UNKNOWN"));
  const invocations = attempts(result.events).map((e) => e.invocationId);
  assert.equal(new Set(invocations).size, invocations.length);
});

test("Python feedback targets the checked answer, with pinned model and rules versions", async () => {
  const commands: LearningCommand[] = [];
  const a = { ...agent("a"), quality: { write: 4, plan: 5 } };
  const checked: Adapter = { kind: "cli", async call(r) { return success(r.systemPrompt.startsWith("You split") ? JSON.stringify({ steps: [{ ...step, type: "write", difficulty: 2 }] }) : "Too short"); } };
  const result = await runTask("Assess", weights, undefined, { agents: [a], adapters: { cli: checked }, executionApproved: true, observer: createLearningObserver((c) => { commands.push(c); }) });
  assert.equal(commands.length, 1);
  const target = attempts(result.events).find((e) => e.role === "execution")!;
  assert.equal(commands[0].attemptId, target.attemptId);
  assert.equal(commands[0].modelVersion, "test-v1");
  assert.equal(commands[0].sourceVersion, "rules-v1");
  assert.equal(commands[0].signal, "check_fail");
  assert.equal(result.receipt.engine.steps[0].qualityVerdict, "FAIL");
});

test("error retries retain invocation identity and allocate distinct attempt IDs", async () => {
  let workCalls = 0;
  const retry: Adapter = { kind: "cli", async call(r) {
    if (r.systemPrompt.startsWith("You split")) return success(plan);
    if (++workCalls === 1) return { ...success(""), status: "failed", failureCategory: "provider_error", retryable: true };
    return success(answer);
  } };
  const result = await runTask("Retry", weights, undefined, { agents: [agent("a"), { ...agent("b"), modelId: "backup-model" }], adapters: { cli: retry }, executionApproved: true });
  const work = attempts(result.events).filter((e) => e.role === "execution" || e.role === "retry");
  assert.equal(work.length, 2);
  assert.equal(work[0].invocationId, work[1].invocationId);
  assert.notEqual(work[0].attemptId, work[1].attemptId);
  assert.equal(work[1].attemptNumber, 2);
  assert.equal(work[1].replacesAttemptId, work[0].attemptId);
});

test("comparison experiment runs only when explicitly enabled", async () => {
  const comparison: Adapter = { kind: "cli", async call(r) {
    if (r.systemPrompt.startsWith("You split")) return success(plan);
    if (r.systemPrompt.startsWith("You judge")) return success('{"answer1":4,"answer2":4,"why":"Equal"}');
    return success(answer);
  } };
  const result = await runTask("Compare", weights, undefined, { agents: [agent("a")], adapters: { cli: comparison }, executionApproved: true, compareSingleCall: true });
  const calls = attempts(result.events);
  assert(calls.some((e) => e.role === "comparison"));
  assert(calls.some((e) => e.role === "judge"));
  assert.equal(result.receipt.measurements.experimentTokens.attempts, calls.length);
  assert.equal(result.receipt.measurements.engine.totalValuationUsd, null);
});

test("a cancelled request never starts planning", async () => {
  const controller = new AbortController();
  controller.abort();
  const calls: string[] = [];
  await assert.rejects(prepareTask("No calls", weights, { agents: [agent("a")], adapters: { cli: adapter(calls) }, signal: controller.signal }), /cancelled/);
  assert.deepEqual(calls, []);
});

test("the per-run parallelism setting reaches the existing wave runner", async () => {
  let active = 0, maximum = 0;
  const measured: Adapter = { kind: "cli", async call(r) {
    if (r.systemPrompt.startsWith("You split")) return success(JSON.stringify({ steps: [step, { ...step, id: "s2" }] }));
    active++; maximum = Math.max(maximum, active);
    await new Promise((resolve) => setImmediate(resolve));
    active--; return success(answer);
  } };
  const result = await runTask("Sequential limit", weights, undefined, { agents: [agent("a")], adapters: { cli: measured }, maxParallelAgents: 1, executionApproved: true });
  assert.equal(result.status, "completed");
  assert.equal(maximum, 1);
});
