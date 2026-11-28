# Routing engine

Sharvesh's routing algorithm, with request-local connected-agent adapters, an approval boundary, UI progress, and attributed learning observations.

## Algorithm preserved

The integration does not change `pickModel.ts` or `types.ts`: the quality bars, log-cost scoring, optional token-factor term, best-available fallback, and presets stay as Sharvesh wrote them. Dependency waves, effort selection, budget checks, cross-provider backup selection, borderline equality, and one-redo cascade are retained. A checker UNKNOWN keeps the answer; it is never treated as a verified PASS.

Budget checking is a wave boundary, not a strict total-bill cap. The current wave, planning, and optional comparison/judge can exceed that counter. The teaching-oriented prompts/fallback remain unchanged.

## Install and validate

From `engine/`, using Node 22.23.5 or newer:

```bash
npm ci
MOCK_AI=true RUN_REAL=false npm run test:offline
```

This runs type checking, 17 integration regressions, and the existing picker/cascade/runner/receipt suites without provider calls. Wrapper and splitter suites contain live-provider checks and are not included. Integration tests stub network access. Real connections still need explicit end-to-end verification.

## User connections and approval

```ts
import {
  prepareTask, executeTask, toOrchestrationPlan,
  createDispatchAdapter, WEIGHT_PRESETS,
} from './src/index.js';

const prepared = await prepareTask(task, WEIGHT_PRESETS.balanced, {
  requestId,
  runId,             // host supplies it when it already owns this execution
  agents,            // enriched registered connections; no automatic API discovery
  adapters: {
    cli: createDispatchAdapter('cli', hostDispatch),
    local: createDispatchAdapter('local', hostDispatch, 'read-only'),
    api: createDispatchAdapter('api', hostDispatch),
  },
  signal,
  observer,
  compareSingleCall: false,
});

showPlan(toOrchestrationPlan(prepared));
// Only after the user's approval:
const result = await executeTask(prepared, { approved: true });
```

The host functions/values above are supplied by the application, not built-in globals. `createDispatchAdapter` matches the host Dispatch message shape and adds operation-role/read-only hints. The connection layer must enforce read-only planning/checking/comparison/judging; passing a hint alone does not sandbox a CLI. Bernard's connection layer supplies authenticated CLI/local/custom-API execution, scope enforcement, and output review. The engine does not invent a CLI login or a custom API protocol. Adapters may instead implement `Adapter` directly.

`fromRegistration(record, details)` enriches a saved registration with model identity/version, capabilities, availability, and enablement. An explicitly empty capability list enables no work. Custom APIs can use an injected adapter without one of the built-in provider names. Without an injected adapter, the built-in API wrapper supports OpenAI, Groq, and Google using private environment configuration; CLI/local defaults remain unavailable. `agentsFromEnv()` is a legacy explicit opt-in, not automatic discovery.

Preparing calls only the planner and returns incurred planning events. Preview assignments are provisional: dependency outputs can change later picks within the approved candidate pool. Steps, dependencies, weights, and connection metadata are copied/frozen. A prepared handle is in-process and single-use; serializing it is not durable approval/resume. The host owns its approval UI and permissions.

For a one-call interface use `runTask(task, weights, onStepDone, options)` with `approvePlan` or explicit `executionApproved: true`. Non-mock calls require authorization. High-level calls default comparisons off; `compareSingleCall: true` explicitly enables Sharvesh's receipt experiment. The lower-level `runWithReceipt()` keeps its legacy default and must be wrapped by an authorized caller.

Connections and adapters are scoped to each asynchronous run, so parallel requests cannot replace one another's candidates. Global setters remain for legacy standalone tests. Production callers should pass explicit agents/adapters; environment credentials are process configuration, not multi-user secret isolation. Connection owners must recheck auth/scope and abort active work on revocation.

## Cancellation and uncertain effects

The caller's AbortSignal reaches every adapter/provider request. Cancellation prevents later groups and retries from dispatching. A custom adapter must honor the signal to stop its underlying operation; the engine cannot roll back an external write.

Adapters declare `effects: 'read-only' | 'may-write'`. Read-only failures follow Sharvesh's existing single-backup policy. A possible write with unknown effect is reported unresolved and never automatically retried. `createDispatchAdapter` defaults conservatively to `may-write`; declare `read-only` only when that is enforced by the connection layer.

## UI and frozen reports

Existing StepReport fields keep their meanings. Numeric legacy token fields may still use zero when unavailable; UI/ML must use structured attempt observations for trustworthy usage coverage.

Additive report fields include agent identity, final attempt identity, final-answer `qualityVerdict`, and `executionOutcome`. A replacement answer is UNKNOWN until it receives its own assessment. `done` means execution returned an answer, not that a reviewer approved it.

`toOrchestrationPlan()` supplies the shared UI plan shape with stable agent IDs. Observation events include queued/running/terminal progress without prompts or output text. The host maps them into its UI states and handles permission/question/workspace workflows. Per-step terminal progress is emitted when that step completes, although legacy callbacks retain group ordering.

## Measurements

Each attempt includes run/request/invocation/attempt/event IDs, role, agent/model/version, nullable usage, provenance, latency, effect state, and available pre-dispatch context metadata. Retry attempts retain their logical invocation ID; a checker and an upgrade have their own logical calls. Telemetry redelivery retains event IDs.

Provider usage missing at the SDK boundary stays null in events. Partial counts remain available, and estimates are counted separately from provider-reported totals. Subscription/local calls have unknown per-call dollar valuation rather than an invented billed zero.

Use `receipt.measurements` for coverage-aware engine versus total-experiment valuation and tokens. Its configured-rate valuation is not confirmed billing. Legacy receipt numbers retain their historical interpretation; do not infer complete costs from final-answer tokens or compare mixed scopes.

Output-token estimates are not enforced generation caps: `features.requestedOutputTokens` remains null. The offline predictor's stricter training schema cannot be populated automatically until that feature mapping, task family, model/checker versions, and dataset coverage are supplied. No probability-to-quality conversion or live ML activation occurs here.

## Python learning bridge and private storage

`createLearningObserver(writeCommand)` translates genuine attributed PASS/FAIL checks into the existing Python learner's strict `observe` JSON command shape. It skips mock/UNKNOWN checks and missing model/checker versions. Seed explicit model/version/step keys through the learner before observations. The connection owner supplies transport to `python -m quorum_learning`; the engine never launches a hidden process. Deduplication stays in Python.

`jsonlFileSink(path)` writes serialized, ordered observations with mode 0600 and rejects symlink files. Use an ignored private path such as `.local/data/learning/engine-events.jsonl`; the function does not verify Git ignore configuration. Never store real prompts, outputs, endpoint configuration, paths, credentials, or raw provider errors in observations.

Observer and async step-callback failures cannot reject execution. Delivery is bounded to 128 in-flight operations, completion waits up to one second, and `observationDelivery` reports failures, drops, and pending operations. A timeout or dropped event means telemetry is incomplete, not successful persistence. A stuck external sink may retain its own work; use bounded sink implementations.

Quality snapshots remain shadow-only. Fractional EMA checking semantics and model-version coverage require agreement before live loading. The JSONL sink logs observations; it does not itself retrain models.

## Ownership and remaining integration

- **Sharvesh:** owns all algorithm decisions; retained source remains authoritative.
- **Bernard:** supplies real connection adapters, host approval/control wiring, context, and persistence.
- **Justin:** supplies permissions, reviewed output, learning locks, and assessed-work sessions.
- **Kenneth:** connects the plan/progress/measurement interfaces to UI controls and states.
- **Mars:** supplies camera controls and approved context, not grading decisions.
- **Codex:** consumes attributed observations and evaluates learning candidates in shadow mode.

Shared document versioning, external document connectors, PDF/Word rendering, question/permission UI, camera integration, and deployment are separate services; this engine change does not implement them. See [WALKTHROUGH.md](WALKTHROUGH.md) for function-level explanations with Python/Racket parallels.

## Upstream handoff

Sharvesh’s [connected-agent handoff](AGENTS-README.md) and `npm run test:agents` are included. This README describes the integrated host approval, cancellation, and connection behavior; the handoff records the earlier routing-layer integration. Algorithm ownership remains with Sharvesh.
