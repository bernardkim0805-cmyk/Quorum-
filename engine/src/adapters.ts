// Execution adapters. Every model call in the engine (planner, execution,
// retry, checker, comparison, judge) goes through callAgent() here, which
// dispatches to the adapter for the agent's access mode:
//
//   api-key           -> "api"   (user-configured API; built, uses callModel)
//   cli-subscription,
//   cli-free          -> "cli"   (authenticated CLI; NOT built yet)
//   local-model       -> "local" (local model server; NOT built yet)
//
// An adapter that isn't built makes its agents unavailable (reported, never
// silently replaced). With MOCK_AI=true every kind gets a mock adapter.
// setAdapter() lets an integration layer or a test plug one in.

import { callModel } from "./callModel.js";
import type { Effort } from "./callModel.js";
import type { Candidate } from "./agents.js";
import { apiKeyName } from "./agents.js";
import { estimateCost } from "./pickModel.js";
import { newId, record } from "./events.js";
import type { CallRole, ExecutionOutcome, FailureCategory, RunContext } from "./events.js";
import type { StepType } from "./models.js";
import { currentEnvironment } from "./runtime.js";

export type AdapterKind = "api" | "cli" | "local";

export interface AdapterRequest {
  agent: Candidate;
  systemPrompt: string;
  userText: string;
  effort: Effort;
  signal: AbortSignal;
  requestId: string;
  stepId: string | null;
  attemptId: string;
  attemptNumber: number;
  role: CallRole;
}

export interface AdapterResult {
  status: ExecutionOutcome;
  text: string; // "" unless succeeded
  inputTokens: number | null;
  outputTokens: number | null;
  usageProvenance: "provider-reported" | "estimated" | "unavailable";
  failureCategory: FailureCategory | null;
  retryable: boolean;
  httpStatus: number | null;
  effectState?: "not_applicable" | "confirmed_applied" | "confirmed_not_applied" | "unknown";
}

export interface Adapter {
  kind: AdapterKind;
  effects?: "read-only" | "may-write";
  call(request: AdapterRequest): Promise<AdapterResult>;
}

// ---- api: the user's own API keys, through callModel ----

function failed(category: FailureCategory, retryable: boolean, httpStatus: number | null, status: ExecutionOutcome = "failed"): AdapterResult {
  return {
    status: status,
    text: "",
    inputTokens: null,
    outputTokens: null,
    usageProvenance: "unavailable",
    failureCategory: category,
    retryable: retryable,
    httpStatus: httpStatus,
  };
}

// Sorts a provider error into a category. The raw text is looked at here and
// then dropped: it never reaches events or reports.
export function classifyError(err: unknown): AdapterResult {
  const text = String(err);
  const match = text.match(/\b([1-5]\d\d)\b/);
  const status = match ? Number(match[1]) : null;

  if (/abort/i.test(text)) {
    // The request was sent and cut off: we don't know what the provider did.
    return failed("timeout", true, null, "unknown");
  }
  if (/is missing from \.env/i.test(text)) {
    return failed("credential_missing", false, null);
  }
  if (/credit|quota|prepayment|billing/i.test(text)) {
    return failed("quota_exhausted", false, status);
  }
  if (status === 429) {
    return failed("rate_limited", true, status);
  }
  if (status === 401 || status === 403) {
    return failed("auth_failed", false, status);
  }
  if (status !== null && status >= 500) {
    return failed("provider_error", true, status);
  }
  return failed("provider_error", false, status);
}

export const apiAdapter: Adapter = {
  kind: "api",
  async call(request) {
    const agent = request.agent;
    if (agent.apiProvider === null) {
      return failed("adapter_unavailable", false, null);
    }
    try {
      const reply = await callModel(agent.apiProvider, agent.modelId, request.systemPrompt, request.userText, request.effort, request.signal);
      return {
        status: "succeeded",
        text: reply.text,
        inputTokens: reply.usage?.inputTokens ?? null,
        outputTokens: reply.usage?.outputTokens ?? null,
        usageProvenance: reply.usage?.provenance ?? "unavailable",
        failureCategory: null,
        retryable: false,
        httpStatus: null,
      };
    } catch (err) {
      return classifyError(err);
    }
  },
};

// ---- mock: no network ----

const MOCK_PLAN = [
  { id: "s1", type: "summarize", description: "List the key ideas.", difficulty: 1, dependsOn: [], critical: false },
  { id: "s2", type: "write", description: "Explain it step by step.", difficulty: 2, dependsOn: ["s1"], critical: false },
  { id: "s3", type: "plan", description: "Make 3 quiz questions.", difficulty: 2, dependsOn: ["s1"], critical: false },
  { id: "s4", type: "check", description: "Check both.", difficulty: 3, dependsOn: ["s2", "s3"], critical: true },
];

export function makeMockAdapter(kind: AdapterKind): Adapter {
  return {
    kind: kind,
    async call(request) {
      // The planner gets a valid plan back, so mock runs exercise the real planner path.
      if (request.systemPrompt.startsWith("You split a student's request")) {
        return {
          status: "succeeded",
          text: JSON.stringify({ steps: MOCK_PLAN }),
          inputTokens: Math.ceil((request.systemPrompt.length + request.userText.length) / 4),
          outputTokens: 120,
          usageProvenance: "estimated",
          failureCategory: null,
          retryable: false,
          httpStatus: null,
        };
      }
      const text =
        "[MOCK " + kind + " " + request.agent.agentId + "] " +
        request.userText.slice(0, 60) +
        " -- fake answer, no API call was made.";
      return {
        status: "succeeded",
        text: text,
        inputTokens: Math.ceil((request.systemPrompt.length + request.userText.length) / 4),
        outputTokens: Math.ceil(text.length / 4),
        usageProvenance: "estimated",
        failureCategory: null,
        retryable: false,
        httpStatus: null,
      };
    },
  };
}

// ---- which adapter handles which kind ----

const REAL: Record<AdapterKind, Adapter | null> = {
  api: apiAdapter,
  cli: null, // not built: see README "Remaining gaps"
  local: null, // not built
};

const plugged: Partial<Record<AdapterKind, Adapter | null>> = {};

// Plug in an adapter (or null to switch a kind off); undefined puts the default back.
export function setAdapter(kind: AdapterKind, adapter: Adapter | null | undefined): void {
  if (adapter === undefined) {
    delete plugged[kind];
  } else {
    plugged[kind] = adapter;
  }
}

export function currentAdapter(kind: AdapterKind): Adapter | null {
  const scoped = currentEnvironment()?.adapters;
  if (scoped && kind in scoped) return scoped[kind] ?? null;
  if (kind in plugged) {
    return plugged[kind] as Adapter | null;
  }
  if (process.env.MOCK_AI === "true") {
    return makeMockAdapter(kind);
  }
  return REAL[kind];
}

// null if the agent can be dispatched, otherwise why not.
export function adapterReady(agent: Candidate): string | null {
  const adapter = currentAdapter(agent.adapter);
  if (adapter === null) {
    return agent.adapter + " adapter is not built yet";
  }
  if (adapter === apiAdapter && agent.apiProvider === null) {
    return "built-in API adapter requires a supported apiProvider; custom APIs need a connection adapter";
  }
  // The built-in API adapter needs the key; a plugged-in or mock adapter brings its own.
  if (adapter === apiAdapter && agent.apiProvider !== null && !process.env[apiKeyName(agent.apiProvider)]) {
    return apiKeyName(agent.apiProvider) + " is not set";
  }
  return null;
}

// ---- the one way the engine calls a model ----

export class AgentCallError extends Error {
  attemptId: string | null;
  outcome: ExecutionOutcome;
  category: FailureCategory | null;
  effectState: NonNullable<AdapterResult["effectState"]>;
  constructor(message: string, attemptId: string | null, outcome: ExecutionOutcome, category: FailureCategory | null, effectState: NonNullable<AdapterResult["effectState"]> = "not_applicable") {
    super(message);
    this.attemptId = attemptId;
    this.outcome = outcome;
    this.category = category;
    this.effectState = effectState;
  }
}

export interface AgentReply {
  text: string;
  tokensIn: number; // 0 when unknown; the event keeps null
  tokensOut: number;
  latencyMs: number;
  attemptId: string;
  usageKnown: boolean;
}

export interface CallIds {
  stepId: string | null;
  stepType: StepType | null;
  attemptNumber: number;
  invocationId?: string;
  difficulty?: number;
  dependencyCount?: number;
  replacesAttemptId?: string | null;
  retryReason?: "error" | "check-failed" | null;
}

// Dispatches one call and records one AttemptEvent. Throws AgentCallError on
// anything but success, so callers keep their existing try/catch retries.
export async function callAgent(
  agent: Candidate,
  role: CallRole,
  systemPrompt: string,
  userText: string,
  effort: Effort,
  ctx: RunContext,
  ids: CallIds
): Promise<AgentReply> {
  if (ctx.signal.aborted) {
    throw new AgentCallError("Execution cancelled before dispatch", null, "cancelled", null);
  }
  if (adapterReady(agent) !== null) {
    throw new AgentCallError("Connection unavailable before dispatch", null, "failed", "adapter_unavailable");
  }
  const attemptId = newId(); // allocated by the sender, before dispatch
  const startedAt = new Date().toISOString();
  const started = Date.now();

  let result: AdapterResult;
  const adapter = currentAdapter(agent.adapter);
  if (adapter === null) {
    result = failed("adapter_unavailable", false, null);
  } else {
    try {
      const request: AdapterRequest = { agent, systemPrompt, userText, effort, signal: ctx.signal, requestId: ctx.requestId, stepId: ids.stepId, attemptId, attemptNumber: ids.attemptNumber, role };
      let onAbort: (() => void) | undefined;
      try {
        result = await Promise.race([
          adapter.call(request),
          new Promise<AdapterResult>((resolve) => {
            onAbort = () => resolve({ ...failed("timeout", false, null, "cancelled"), effectState: adapter.effects === "may-write" ? "unknown" : "not_applicable" });
            ctx.signal.addEventListener("abort", onAbort, { once: true });
            if (ctx.signal.aborted) onAbort();
          }),
        ]);
      } finally {
        if (onAbort) ctx.signal.removeEventListener("abort", onAbort);
      }
    } catch (err) {
      result = { ...failed("internal", false, null, adapter.effects === "may-write" ? "unknown" : "failed"), effectState: adapter.effects === "may-write" ? "unknown" : "not_applicable" };
    }
  }
  const latencyMs = Date.now() - started;

  if (!result || typeof result !== "object") result = failed("provider_error", false, null, "unknown");
  const validCount = (value: number | null) => value === null || (Number.isSafeInteger(value) && value >= 0);
  if (!validCount(result.inputTokens) || !validCount(result.outputTokens) || typeof result.text !== "string" || !["succeeded", "failed", "cancelled", "unknown"].includes(result.status)) {
    result = failed("provider_error", false, null, "unknown");
  }

  const usageComplete = result.inputTokens !== null && result.outputTokens !== null && result.usageProvenance === "provider-reported";
  let costUsd: number | null = null;
  if (usageComplete && result.inputTokens !== null && result.outputTokens !== null && (agent.pricing === "list-price" || agent.pricing === "free-tier")) {
    costUsd = estimateCost(agent, result.inputTokens, result.outputTokens);
  }

  record(ctx, {
    kind: "attempt",
    schemaVersion: 1,
    eventId: newId(),
    runId: ctx.runId,
    requestId: ctx.requestId,
    stepId: ids.stepId,
    stepType: ids.stepType,
    attemptId: attemptId,
    invocationId: ids.invocationId ?? newId(),
    attemptNumber: ids.attemptNumber,
    role: role,
    retryReason: ids.retryReason ?? null,
    replacesAttemptId: ids.replacesAttemptId ?? null,
    agentId: agent.agentId,
    modelId: agent.modelId,
    modelVersion: agent.modelVersion,
    adapter: agent.adapter,
    accessMode: agent.mode,
    outcome: result.status,
    failureCategory: result.failureCategory,
    retryable: result.retryable,
    effectState: result.effectState ?? "not_applicable",
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    usageComplete: usageComplete,
    usageProvenance: result.usageProvenance,
    costUsd: costUsd,
    pricing: agent.pricing,
    startedAt: startedAt,
    latencyMs: latencyMs,
    qualitySnapshotVersion: ctx.qualitySnapshotVersion,
    features: { contextChars: systemPrompt.length + userText.length, difficulty: ids.difficulty ?? null, dependencyCount: ids.dependencyCount ?? null, requestedOutputTokens: null },
  });

  if (result.status !== "succeeded") {
    const detail = (result.failureCategory || result.status) + (result.httpStatus !== null ? " (HTTP " + result.httpStatus + ")" : "");
    throw new AgentCallError(agent.modelId + ": " + detail, attemptId, result.status, result.failureCategory, result.effectState ?? "not_applicable");
  }

  return {
    text: result.text,
    tokensIn: result.inputTokens ?? 0,
    tokensOut: result.outputTokens ?? 0,
    latencyMs: latencyMs,
    attemptId: attemptId,
    usageKnown: usageComplete,
  };
}

// Structural match for the host Dispatch seam. The connection owner supplies
// authentication, CLI/local/API execution, permissions, and output review.
export function createDispatchAdapter(kind: AdapterKind, dispatch: (message: {
  requestId: string; itemId: string; agentId: string; system: string; user: string;
  signal: AbortSignal; attemptId: string; attemptNumber: number;
  operationRole?: CallRole; readOnly?: boolean;
}) => Promise<{ artifact: string; summary?: string; usage?: { inputTokens: number | null; outputTokens: number | null } }>, effects: "read-only" | "may-write" = "may-write"): Adapter {
  return {
    kind,
    effects,
    async call(request) {
      try {
        const output = await dispatch({
          requestId: request.requestId, itemId: request.stepId ?? request.attemptId,
          agentId: request.agent.agentId, system: request.systemPrompt, user: request.userText,
          signal: request.signal, attemptId: request.attemptId, attemptNumber: request.attemptNumber,
          operationRole: request.role, readOnly: request.role !== "execution" && request.role !== "retry",
        });
        return {
          status: "succeeded", text: output.artifact,
          inputTokens: output.usage?.inputTokens ?? null, outputTokens: output.usage?.outputTokens ?? null,
          usageProvenance: output.usage ? "provider-reported" : "unavailable",
          failureCategory: null, retryable: false, httpStatus: null,
        };
      } catch (error) {
        return { ...classifyError(error), effectState: effects === "may-write" ? "unknown" : "not_applicable" };
      }
    },
  };
}
