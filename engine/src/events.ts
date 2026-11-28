// ML observation events, separate from the frozen StepReport.
//
// One AttemptEvent per model call (planner, execution, retry, checker,
// comparison, judge), one CheckEvent per quick check, one ShadowEvent per step
// when a learned snapshot runs in shadow mode.
//
// Events never carry prompts, outputs, files, credentials or provider error
// text: only ids, categories, counts and times.
//
// Who allocates ids: the run owner (runTask / runWithReceipt) makes runId; the
// sender (callAgent) makes attemptId before dispatch; every event gets its own
// eventId.

import { randomUUID } from "node:crypto";
import type { StepType } from "./models.js";
import type { QualitySnapshot } from "./learning.js";

export const EVENT_SCHEMA_VERSION = 1;

export type CallRole = "planner" | "execution" | "checker" | "retry" | "comparison" | "judge";

// What happened to the call itself. Says nothing about answer quality.
// "unknown" = the request was sent but we never learned the result (timeout,
// dropped connection). It is not a quality failure.
export type ExecutionOutcome = "succeeded" | "failed" | "cancelled" | "unknown";

export type FailureCategory =
  | "credential_missing"
  | "auth_failed"
  | "rate_limited"
  | "quota_exhausted"
  | "timeout"
  | "provider_error"
  | "adapter_unavailable"
  | "internal";

export interface AttemptEvent {
  kind: "attempt";
  schemaVersion: number;
  eventId: string;
  runId: string;
  stepId: string | null; // null for the planner, comparison and judge
  stepType: StepType | null;
  attemptId: string;
  attemptNumber: number; // 1-based within (runId, stepId)
  role: CallRole;
  retryReason: "error" | "check-failed" | null;
  replacesAttemptId: string | null; // the attempt this one retries or replaces
  agentId: string;
  modelId: string;
  modelVersion: string | null;
  adapter: "api" | "cli" | "local";
  accessMode: string;
  outcome: ExecutionOutcome;
  failureCategory: FailureCategory | null;
  retryable: boolean;
  inputTokens: number | null; // null = not reported
  outputTokens: number | null;
  usageComplete: boolean; // both counts reported by the provider
  usageProvenance: "provider-reported" | "estimated" | "unavailable";
  costUsd: number | null; // null when the price is unknown or not per-token
  pricing: string;
  startedAt: string;
  latencyMs: number;
  qualitySnapshotVersion: string;
}

export type Verdict = "PASS" | "FAIL" | "UNKNOWN";

export interface CheckEvent {
  kind: "check";
  schemaVersion: number;
  eventId: string;
  runId: string;
  stepId: string;
  stepType: StepType;
  checkedAttemptId: string | null; // the attempt that PRODUCED the checked answer
  verdict: Verdict; // a broken checker is UNKNOWN, never PASS
  checker: "rules" | "model" | "mock";
  checkerAgentId: string | null;
  checkerModelId: string | null;
  checkerVersion: string | null; // rules version, or the checker model's version
  checkerAttemptId: string | null; // the checker's own call, if it made one
  reasonCode: "empty" | "too_short" | "model_verdict" | "no_clear_verdict" | "checker_failed" | "no_checker" | "mock";
}

export interface ShadowEvent {
  kind: "shadow";
  schemaVersion: number;
  eventId: string;
  runId: string;
  stepId: string;
  stepType: StepType;
  snapshotVersion: string;
  liveAgentId: string;
  liveModelId: string;
  shadowAgentId: string | null; // null if the snapshot left no candidate
  shadowModelId: string | null;
  agree: boolean;
}

export type EngineEvent = AttemptEvent | CheckEvent | ShadowEvent;

// Bernard's learner subscribes here. emit() may be sync or async; it may throw
// or reject, and the run carries on either way.
export interface ObservationSink {
  emit(event: EngineEvent): void | Promise<void>;
}

export interface RunContext {
  runId: string;
  observer: ObservationSink | null;
  events: EngineEvent[]; // everything emitted in this run, in order
  qualitySnapshotVersion: string; // the scores routing used (seed until learning goes live)
  shadow: QualitySnapshot | null; // learned scores to compare against, never acted on
}

export function newId(): string {
  return randomUUID();
}

export function newRunContext(options: { observer?: ObservationSink | null; shadow?: QualitySnapshot | null; qualitySnapshotVersion?: string } = {}): RunContext {
  return {
    runId: newId(),
    observer: options.observer ?? null,
    events: [],
    qualitySnapshotVersion: options.qualitySnapshotVersion ?? "seed",
    shadow: options.shadow ?? null,
  };
}

// Keep the event, then hand it to the observer without letting it hurt the run.
export function record(ctx: RunContext, event: EngineEvent): void {
  ctx.events.push(event);
  if (ctx.observer === null) {
    return;
  }
  try {
    const result = ctx.observer.emit(event);
    if (result && typeof (result as Promise<void>).then === "function") {
      (result as Promise<void>).catch(() => {
        // an async observer failure is ignored on purpose
      });
    }
  } catch (err) {
    // a sync observer failure is ignored on purpose
  }
}
