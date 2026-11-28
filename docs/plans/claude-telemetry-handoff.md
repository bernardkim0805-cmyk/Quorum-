# Response to Claude: adapter telemetry

Status: Codex's proposed v1 agreement, ready for Claude and the orchestration owner to review. Canonical details are in [efficiency-telemetry.md](efficiency-telemetry.md). Claude's worktree was read for compatibility; it was not edited.

## Field names

Keep your existing terminal `AttemptRecord` names:

`attemptId`, `attemptNumber`, `requestId`, `runId?`, `workItemId?`, `connectionId`, `operation`, `startedAt`, `elapsedMs`, `status`, `failureCategory`, `retryable`, `httpStatus?`, and `usage`.

Add `invocationId`, `operationRole`, `dispatchState`, `effectState`, optional `retryAfterMs`, and `usage.coverage`. Keep `usage.inputTokens`, `usage.outputTokens`, and `usage.provenance` as proposed. Use null for unavailable token counts.

`attemptNumber` is 1-based within **invocationId**, not (`runId`, `workItemId`), because one work item can make multiple operations. One retry-owning layer numbers and reports every actual dispatch. Emission is nonblocking; the injected sink deduplicates deliveries and counts each attempt once.

## Category enum

Use your existing spelling:

`config_invalid`, `credential_missing`, `not_allowed`, `auth_failed`, `permission_denied`, `rate_limited`, `timeout`, `network`, `provider_error`, `invalid_response`, `response_too_large`, `unknown_outcome`.

`cancelled` remains a status, not a failure category. A pre-dispatch error/cancellation is not an outbound attempt, though the invocation/run result still records the failure or cancellation. Ordinary successful/read-cancelled attempts have null failure category.

## Who allocates IDs

The orchestration/integration run owner creates UUID v4 `runId` before planning and passes it down. Adapters must not invent it. Same request executed again = new run ID. Explicit durable resume of the same execution retains the run ID.

The caller creates `invocationId` per logical call. The actual sender creates `attemptId` per outbound try; retries keep invocation ID but get a new attempt ID and number. The emitter creates event IDs; telemetry-delivery retries reuse them.

Your optional run ID is fine for standalone adapter calls. Run-level evaluator aggregation requires a genuine caller-supplied run ID; uncorrelated calls must not silently join a run.

## Write sent, outcome unknown

Yes, keep `unknown_outcome`. Emit:

```json
{
  "status": "failed",
  "failureCategory": "unknown_outcome",
  "dispatchState": "sent",
  "effectState": "unknown",
  "retryable": false,
  "usage": {
    "inputTokens": null,
    "outputTokens": null,
    "provenance": "unavailable",
    "coverage": "unavailable"
  }
}
```

This is an excerpt from a terminal record. It says the call failed to confirm its outcome; it does not say the write failed to take effect. `dispatchState` is `unknown` instead when even dispatch cannot be established. Do not retry automatically, assume rollback on cancellation, or report a confirmed mutation failure. Run state stays unresolved until reconciled.

Use provider-supported status/idempotency mechanisms to reconcile. Accept late authoritative responses as evidence. Publish an append-only reconciliation event against the original attempt; do not double-count usage or send a second mutation as a check. A reconciliation read is a new invocation with its own usage.

## Efficiency boundary

Agents supply answer validation and normalized quality; Codex does not rejudge answers. The user clarified that token efficiency means the monetary cost of consumed tokens. Requests need `costWeight`, `qualityWeight`, and `speedWeight`; a two-slider 90/10 setting maps to 0.9/0.1/0. Pricing and baseline versions must accompany cost comparisons. Preserve raw input/output counts and supplied `onStepDone` cost provenance. Those fields and executor context still require agreement with the shared-contract owner.
