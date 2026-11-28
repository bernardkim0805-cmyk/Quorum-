# Connected agents and ML observation

The engine now routes work only through the user's connected agents and
reports every model call to an ML observer. Branch: `sharvesh/engine`.

## What changed

- **Candidates come from connected agents** (`src/agents.ts`). An agent must be
  enabled, available, allowed to do the step type, and have a working adapter.
  The model table (`src/models.ts`) is seed metadata only: price, speed and
  starting quality for a model the user connected. It never makes an
  unconnected model eligible.
- **Every call goes through `callAgent()`** (`src/adapters.ts`): planner,
  execution, retry, checker, comparison and judge. It dispatches by access
  mode and records one event per call. Nothing falls back to a provider the
  user didn't connect.
- **ML events** (`src/events.ts`) are kept separate from the frozen StepReport.
- **Learning hooks** (`src/learning.ts`): frozen quality snapshots used only in
  shadow mode, plus a JSONL sink.
- Planning, dependency waves, retry, the quality bar and user weights behave as
  before.

## Interface

```ts
runTask(task, weights, onStepDone?, {
  agents?: ConnectedAgent[],         // required outside mock mode
  observer?: ObservationSink,        // gets every event as it happens
  shadowSnapshot?: QualitySnapshot,  // compared against, never acted on
  compareSingleCall?: boolean,       // default true
}) -> { runId, plan, receipt, events, unavailableAgents }
```

**`ConnectedAgent`**: `agentId`, `provider` (`claude | codex | gemini |
local-model | custom-api`), `mode` (`cli-subscription | cli-free | api-key |
local-model`), `modelId`, `modelVersion?`, `enabled`, `available`,
`unavailableReason?`, `apiProvider?` (api-key only: `groq | google | openai`),
`capabilities?` (step types; omitted = all), `quality?` and `speed?`
(override the seed).

`fromRegistration(record, details)` builds one from a saved
`RegistrationRecord` (same field names) plus what routing needs that a record
lacks: `modelId`, `capabilities`, `available`. `agentsFromEnv()` is an explicit
opt-in that turns the keys in a local `.env` into API agents, for testing.

**Adapters**, by access mode:

| Mode | Adapter | State |
|---|---|---|
| `api-key` | `api` | Built. Calls the user's own key through `callModel` (Groq, Gemini, OpenAI) |
| `cli-subscription`, `cli-free` | `cli` | **Not built.** These agents are reported unavailable: "cli adapter is not built yet" |
| `local-model` | `local` | **Not built.** Reported unavailable the same way |

`setAdapter(kind, adapter)` plugs one in. An adapter implements
`call({ agent, systemPrompt, userText, effort })` and returns
`{ status, text, inputTokens|null, outputTokens|null, usageProvenance,
failureCategory, retryable, httpStatus }`. The status is `succeeded`, `failed`,
`cancelled` or `unknown`.

**`unavailableAgents`** lists every connected agent that was left out, and why:
switched off, unavailable (with its own reason), adapter not built, key not
set, or `FREE_ONLY`.

## ML events (`EVENT_SCHEMA_VERSION = 1`)

**`AttemptEvent`** (one per model call): `eventId`, `runId`, `stepId`,
`stepType`, `attemptId`, `attemptNumber`, `role` (`planner | execution |
checker | retry | comparison | judge`), `retryReason` (`error | check-failed`),
`replacesAttemptId`, `agentId`, `modelId`, `modelVersion`, `adapter`,
`accessMode`, `outcome` (`succeeded | failed | cancelled | unknown`),
`failureCategory`, `retryable`, `inputTokens|null`, `outputTokens|null`,
`usageComplete`, `usageProvenance`, `costUsd|null`, `pricing`, `startedAt`,
`latencyMs`, `qualitySnapshotVersion`.

**`CheckEvent`** (one per quick check): `checkedAttemptId` (the attempt that
**produced** the checked answer), `verdict` (`PASS | FAIL | UNKNOWN`),
`checker` (`rules | model | mock`), `checkerAgentId`, `checkerModelId`,
`checkerVersion`, `checkerAttemptId`, `reasonCode`.

**`ShadowEvent`** (one per step, only when a snapshot is passed): live pick,
shadow pick, `agree`, `snapshotVersion`.

The rules:
- The run owner (`runTask`) allocates `runId`. The sender (`callAgent`)
  allocates `attemptId` before dispatch. Every event has its own `eventId`.
- **Execution outcome is separate from quality.** A timeout after the request
  was sent is `outcome: unknown` with null usage, not a quality failure.
- **A broken checker is UNKNOWN, never PASS.** The answer is kept, and the
  event says UNKNOWN.
- **A FAIL is pinned to the answer that failed.** The redo points back to it
  with `replacesAttemptId` and is never blamed itself.
- Unknown token usage stays `null`, never 0.
- Events carry no prompts, outputs, files, credentials or provider error text.
  Errors are reduced to a category and an HTTP status.
- An observer may throw or reject. The run carries on, and the event is still
  in `events`.

## Learning hooks (shadow mode)

```ts
const snapshot = makeSnapshot({ version: "ema-2026-11-28T18:00", source: "learned",
  scores: { "openai/gpt-oss-20b": { write: 3.7, check: 2.4 } },  // 1-5, may be fractional
  tokenFactors: { "openai/gpt-oss-20b": 0.8 } });                // optional, 1 = average
await runTask(task, weights, onStepDone, { agents, shadowSnapshot: snapshot });
```

Snapshots are deep-frozen and validated (scores must be 1–5). Routing still
uses the seed scores. Each step records what the snapshot would have picked.
Learned scores do not replace the 1–5 table, and scikit-learn probabilities
are not used as quality.

## Efficiency objective

- Weights take an optional `tokens` value alongside `quality`, `cost` and
  `speed`, for example `{ ...WEIGHT_PRESETS.balanced, tokens: 0.2 }`.
- Token use is scored apart from dollars. It uses each agent's
  `tokenFactor`, so it has no effect until a snapshot supplies token factors.
- `receipt.engine.tokens` and `receipt.single.tokens` are
  `{ inputTokens, outputTokens, attempts, attemptsWithUnknownUsage, complete }`,
  separate from `costUsd`.
- Subscription and local agents have `pricing: "subscription" | "local"` and a
  marginal dollar cost of $0. Their tokens are still counted.

## Handoff: what Bernard needs to connect ML

```ts
import { runTask, fromRegistration, jsonlFileSink, makeSnapshot } from "./engine/src/index.js";

const agents = (await agentStore.list()).map((record) =>
  fromRegistration(record, { modelId: "<model for this agent>", available: true }));

await runTask(task, weights, onStepDone, {
  agents,
  observer: jsonlFileSink(".local/data/efficiency/events.jsonl"), // ignored by git
  shadowSnapshot: latestSnapshot,                                 // optional
});
```

On the Python side:
1. Read `events.jsonl` one JSON object per line. Deduplicate by `eventId`.
2. Join `CheckEvent.checkedAttemptId` to `AttemptEvent.attemptId` to get the
   quality label for each (agent, model, step type) answer. Skip `UNKNOWN`
   verdicts.
3. Treat `outcome != succeeded` as execution data, not as a quality label.
4. Hand scores back as `{ version, source: "learned", scores, tokenFactors }`
   to `makeSnapshot()`. They run in shadow mode until we agree to go live.

## Needs agreement before going further

1. **Borderline check is exact equality** (`quality === needed`, in
   `src/cascade.ts`). Fractional EMA scores would almost never trigger it.
   Proposal: `quality < needed + 0.5`.
2. **Retry after an `unknown` outcome.** The adapter plan says never retry
   `unknown_outcome` automatically. The engine retries an LLM call once,
   because generation has no side effects. Confirm, or the engine should stop
   at unknown.
3. **`src/proposals/connections.ts` is not imported** (it is marked "do not
   import until agreed"). The engine mirrors its shapes instead: outcome
   categories, nullable usage, attempt records. Reconcile when that's agreed.
4. **`RegistrationRecord` has no `modelId` or `capabilities`.** Who supplies
   them, registration or the engine?
5. **Groq is not a registry provider.** It works today as `custom-api` with
   `apiProvider: "groq"`.
6. **Key names.** The API adapter reads `GROQ_API_KEY`, `GEMINI_API_KEY` and
   `OPENAI_API_KEY`. Registration uses `QUORUM_*_API_KEY`. Pick one.

## Remaining gaps

- The CLI and local-model adapters are not built. Those agents are reported
  unavailable, never silently replaced.
- A `custom-api` agent can only reach Groq, Gemini or OpenAI APIs.
- A connected model missing from the table gets quality 3 and is assumed to
  cost as much as the dearest table model (so it is never picked for looking
  cheap). The event marks its `pricing` as `unknown` and its `costUsd` as null.
- The connected-agent list is per process (one user per local app). A hosted,
  multi-user server would need it passed per request.
- The checker and judge are connected agents too, so they are not independent
  of the engine.

## Tests run (all offline, no paid calls)

| Suite | Result |
|---|---|
| `npm run test:agents` (new) | 44/44: only connected agents picked, dispatch per mode, unavailable agents excluded with reasons, retry and check ids and verdicts, unknown outcomes, no raw text in events, failing observers, shadow mode, snapshot immutability, tokens apart from dollars, StepReport v1 intact |
| `test:pick`, `test:run`, `test:cascade`, `test:receipt` | pass |
| `test:split` | pass; real planner calls only with `RUN_REAL=true` |
| `test:wrapper` | pass; real calls skipped when keys are missing |
