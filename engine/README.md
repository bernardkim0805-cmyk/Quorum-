# Routing engine

Splits a student's task into steps and sends each step to the cheapest model
that is good enough for it. Steps that don't depend on each other run in
parallel, and borderline answers get a quick check. It then returns an honest
cost receipt: the plan against one call to the strongest model.

## Quick start

Tested on Node 24.

```
npm install
cp .env.example .env
```

**Mock mode (no keys, no cost).** In `.env` set `MOCK_AI=true`. Every model
call returns a fake answer and no key is read. Everyone except Sharvesh and
Bernard works in mock mode.

**Real mode.** Set `MOCK_AI=false` and pass the user's connected agents to
`runTask(..., { agents })`. Only those agents can be picked; see
[AGENTS-README.md](AGENTS-README.md). For local testing, `agentsFromEnv()`
turns the keys below into API agents:

| Key | Provider | Needed for |
|---|---|---|
| `GROQ_API_KEY` | Groq (free tier) | the planner, plus the cheap and mid models |
| `OPENAI_API_KEY` | OpenAI (prepaid) | luna / terra / astra |
| `GEMINI_API_KEY` | Google (billing on) | hydrogen / neon, and the backup planner |

A provider without a key only breaks calls to that provider. Never commit
`.env`; it is in `.gitignore`.

## .env settings

| Variable | Default | What it does |
|---|---|---|
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY` | none | Provider keys |
| `PROVIDERS` | `google,openai,groq` | Which providers steps may use (comma-separated). The planner ignores this; see "Known limits" |
| `FREE_ONLY` | `false` | `true` = only free models (Groq) |
| `MOCK_AI` | `false` | `true` = fake answers, no API calls, no cost |
| `MOCK_CHECK_FAIL` | `false` | With `MOCK_AI=true`: every quick check fails, so you can see an upgrade |
| `MAX_PARALLEL` | `4` | Most steps running at the same time |
| `TIMEOUT_MS` | `60000` | Each model call is cut off after this |
| `MAX_BUDGET_USD` | `0.50` | No new wave starts once a run has spent this much |
| `MAX_DEP_CHARS` | `6000` | How much of each earlier step's output a step is given |
| `RUN_REAL` | unset | Tests only: `true` makes the mock-by-default tests call real models |

## How teammates use it

Everything is exported from `src/index.ts`.

```ts
runTask(task: string, weights: Weights, onStepDone?: (report: StepReport) => void,
        options?: { agents?, observer?, shadowSnapshot?, compareSingleCall? })
  : Promise<{ runId; plan: Plan; receipt: Receipt; events; unavailableAgents }>

callModel(provider: "groq" | "google" | "openai", model: string,
          systemPrompt: string, userText: string, effort?: "low" | "medium" | "high")
  : Promise<{ text: string; tokensIn: number; tokensOut: number; latencyMs: number }>
```

```ts
import { runTask, WEIGHT_PRESETS } from "./src/index.js";

const { plan, receipt } = await runTask(
  "I don't get quadratic factoring. Teach me and quiz me.",
  WEIGHT_PRESETS.balanced,
  (report) => console.log(report.stepId, report.status, report.model),
);

console.log(receipt.engine.answer); // what the student sees
console.log(receipt.verdict);       // one plain sentence: plan vs one call
for (const s of plan.steps) console.log(s.id, "needs", s.dependsOn); // arrows
```

**Weight presets** (`WEIGHT_PRESETS`):

| Preset | quality | cost | speed |
|---|---|---|---|
| `cheap` | 0.2 | 0.7 | 0.1 |
| `balanced` | 0.4 | 0.4 | 0.2 |
| `best` | 0.8 | 0.1 | 0.1 |

You can also pass your own `{ quality, cost, speed }`, meant to add up to 1.

**`plan`:** `steps[]` holds `{ id, type, description, dependsOn, critical,
difficulty, wave, model, status }`. Steps with the same `wave` ran at the same
time. `plan` also has `waves`, `note` (what the planner did) and `usedFallback`
(true if the default plan was used).

**`receipt`:**

| Field | Meaning |
|---|---|
| `engine.costUsd` | Planner plus all steps (steps include checks and redos) |
| `engine.plannerCostUsd`, `engine.stepsCostUsd`, `engine.checkAndRedoCostUsd` | Breakdown |
| `engine.ms`, `engine.waves`, `engine.stoppedForBudget` | Wall time, waves, whether the budget cap stopped it |
| `engine.answer` | Final answer. If the last step is a check, it is the output of the steps that check reviewed |
| `engine.score` | Judge score 1–5, or `null` |
| `engine.plan`, `engine.steps` | Planned steps (with `dependsOn`) and their `StepReport`s |
| `single` | `{ model, costUsd, ms, answer, score, error }` for the one-call comparison |
| `judge` | `{ model, costUsd, note, error }`. Judge cost is not counted in either side |
| `verdict` | One honest sentence, including when one call was cheaper |
| `pricesLastChecked` | `"2026-11-27"` |

`runTask` always runs the comparison, so a real `runTask` costs about $0.05
(the one-call side and the judge both use the strongest enabled model).

## StepReport: FROZEN

> **FROZEN (v1, 2026-11-28).** Bernard's ML checker and Kenneth's UI build on
> this shape. Fields will not be renamed, removed or change meaning without
> agreement from Bernard (ML) and Kenneth (UI). New fields may be added, so
> ignore any you don't know.

`onStepDone(report)` fires once per step, as soon as that step finishes. Steps
that never ran are reported at the end.

| Field | Type | Meaning |
|---|---|---|
| `stepId` | `string` | `"s1"`, `"s2"`, … |
| `type` | `"summarize" \| "research" \| "write" \| "code" \| "plan" \| "check"` | Step type |
| `description` | `string` | What the step was asked to do |
| `status` | `"done" \| "failed"` | Outcome |
| `wave` | `number` | Parallel wave it ran in. `0` = never ran |
| `provider` | `"groq" \| "google" \| "openai" \| null` | Provider of the final model |
| `model` | `string \| null` | Model that produced the final output |
| `firstChoice` | `string \| null` | What the picker chose first. Differs from `model` after a retry or upgrade |
| `retried` | `boolean` | The first model errored and a backup was used |
| `effort` | `"low" \| "medium" \| "high" \| null` | Effort sent to the model |
| `freeTier` | `boolean` | Final model is on a free tier (Groq). Cost is still shown at list price |
| `needed` | `number` | Quality bar for this step, 1–5 |
| `quality` | `number` | Table quality of `model` for this step type, 1–5 |
| `metBar` | `boolean` | `false` = no switched-on model was good enough |
| `tokensIn` | `number` | Input tokens of the call that produced `output` |
| `tokensOut` | `number` | Output tokens of that call, including thinking tokens |
| `costUsd` | `number` | Everything the step spent: answer, check and redo |
| `extraCostUsd` | `number` | The part of `costUsd` spent on the check and any discarded answer |
| `baselineCostUsd` | `number` | The final answer's tokens at the baseline model's prices |
| `latencyMs` | `number` | Wall time for the step, including check and redo |
| `output` | `string` | The step's text (`""` if failed) |
| `reason` | `string` | Plain-language "why this model". Show it in the UI |
| `error` | `string \| null` | Why it failed, e.g. `"not run: needs s1, which failed"` |
| `checked` | `boolean` | The answer got a quick check |
| `checkNote` | `string \| null` | What the checker said |
| `upgradedFrom` | `string \| null` | Model whose answer failed the check and was replaced |

Added after v1 (new fields only): `agentId` (the connected agent that
produced the output) and `finalAttemptId` (links to its ML event). For a
non-API agent, `provider` is the agent provider (`claude`, `codex`, `gemini`,
`local-model`, `custom-api`).

## How it decides

Full worked examples will go in `ALGORITHM.md`; it hasn't been written yet.

1. **Plan** (`src/splitter.ts`): one call turns the task into 1–6 typed steps.
   The planners are `qwen/qwen3.8-27b` (Groq), then `gemini-4-hydrogen` as
   backup. If neither gives a usable plan, the default plan is used:
   summarize → (explain + quiz in parallel) → critical check. Replies are
   validated: unknown types and duplicate ids are dropped, difficulty is
   clamped to 1–3, missing or self dependencies are removed and loops are
   rejected.
2. **Quality bar** (`src/pickModel.ts`):
   `needed = minQuality[type] + (difficulty − 2)`, plus 1 if the quality
   weight is above 0.6. A critical step needs 5. The result is clamped to 1–5.
   `minQuality` is summarize 3, research 4, write 4, code 4, plan 3, check 4.
3. **Filter:** keep the enabled models with `quality[type] >= needed`. If none
   qualify, use the best enabled model and say so (`metBar: false`).
4. **Score:** `wQuality·(q/5) + wCost·costScore + wSpeed·(speed/5)`, and the
   highest wins. `costScore` is 1 for the cheapest model that qualifies and 0
   for the dearest, on a log scale in between, so twice the price costs the
   same points at any price level.
5. **Waves** (`src/runPlan.ts`): a step is ready when all its `dependsOn` are
   done. Ready steps run together in groups of `MAX_PARALLEL`. No new wave
   starts once `MAX_BUDGET_USD` is spent. Effort is `low` for difficulty 1 and
   `medium` otherwise.
6. **Backup:** if a call errors, the step retries once. The backup is the
   cheapest model at least as good, **taken from a different provider first**,
   because outages, rate limits and empty accounts hit a whole provider. If
   none is as good, the best remaining model is used.
7. **Cascade** (`src/cascade.ts`): if the chosen model only just meets the bar
   (`quality == needed`, and the step isn't a check), the answer is checked.
   The free rules come first (empty, or under 40 characters). Then the cheapest
   enabled model replies PASS or FAIL. On FAIL the step is redone once on the
   cheapest better model. If the checker errors, the answer is kept.
8. **Receipt** (`src/receipt.ts`): the plan races one call to the strongest
   enabled model, run at the same time. The judge (also the strongest model)
   sees both answers in random order and scores each 1–5.

## Models

Prices are USD per 1M tokens, checked 2026-11-27 (`src/models.ts`).

| Model | Provider | In | Out | Speed (1–5) | Free |
|---|---|---|---|---|---|
| `openai/gpt-oss-20b` | groq | 0.075 | 0.30 | 5 | yes |
| `openai/gpt-oss-120b` | groq | 0.15 | 0.60 | 5 | yes |
| `qwen/qwen3.8-27b` | groq | 0.80 | 4.00 | 4 | yes |
| `gemini-4-hydrogen` | google | 1.50 | 7.50 | 2 | no |
| `gemini-4-neon` | google | 3.00 | 15.00 | 3 | no |
| `gpt-6-luna` | openai | 0.10 | 0.50 | 4 | no |
| `gpt-6.1-terra` | openai | 1.00 | 5.00 | 2 | no |
| `gpt-6.2-astra` | openai | 8.00 | 40.00 | 1 | no |

**Groq: free tier, priced at list price, so savings are understated.**
`gpt-6.2-astra` is the price baseline. Hydrogen's speed was lowered from 5 to
2 after measuring 4.5 s typical latency, with spikes of 36–60+ s.

## Tests

| Command | Checks | Calls real models? |
|---|---|---|
| `npm run test:wrapper` | `callModel`: mock, unknown provider, one real call per provider, timeout | yes, tiny |
| `npm run test:pick` | quality bar, filter, score, fallback, cost maths; Cheap/Balanced/Best give different plans | no |
| `npm run test:split` | JSON extraction and validation, loops, the default plan, both planners failing | mock; `RUN_REAL=true` for 3 real plans |
| `npm run test:agents` | connected agents only, dispatch per mode, unavailable agents, retry/check event ids and verdicts, shadow mode | no |
| `npm run test:run` | ready steps, inputs, backup rule, waves, budget stop, failures | mock; `RUN_REAL=true` for real |
| `npm run test:cascade` | borderline rule, free checks, upgrade choice, an upgrade with `MOCK_CHECK_FAIL` | mock; `RUN_REAL=true` adds 2 Groq checks |
| `npm run test:receipt` | verdict wording, engine answer, the full race | mock; `RUN_REAL=true` for real (~$0.05) |

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `429 You have no credits remaining` (OpenAI) | The account or project has $0. Add credit, and check that the key belongs to the project that holds the credit |
| `402 Your prepayment credits are depleted` (Gemini) | Gemini billing is empty. Top it up, or remove `google` from `PROVIDERS`. The planner falls back to Groq anyway |
| `AbortError` / `Request was aborted` | The call took longer than `TIMEOUT_MS`. Hydrogen spikes to 36–60+ s, so raise `TIMEOUT_MS` or keep it on the backup path |
| `No models are switched on` | `PROVIDERS` is empty or misspelled, or `FREE_ONLY=true` with Groq left out |
| `429 Rate limit reached` (Groq) | The free tier allows about 8,000 tokens per minute per model. Lower `MAX_PARALLEL`, wait about a minute, and don't run `test:split` twice in a row |
| Every task gets the default plan | Both planners failed. Check the Groq key; `plan.note` says why |

## Status and known limits

**Done:** wrapper (3 providers), model table, picker, splitter with backup
planner, parallel runner, cascade, receipt, `runTask` entry point, routing
through connected agents with ML events and shadow-mode learning hooks. All
test suites pass. CLI and local-model adapters are not built yet; see
[AGENTS-README.md](AGENTS-README.md).

**Pending**
- Justin's ethics text. `ETHICS_RULES` in `src/prompts.ts` is a placeholder,
  and it is the only place to edit.
- `ALGORITHM.md`.
- Gemini billing. Until it's fixed, `.env` runs on `PROVIDERS=openai,groq`.

**Honest limits**
- Quality scores are starting estimates from benchmarks until Bernard's checker
  updates them.
- Tokens are estimated as characters ÷ 4 when choosing a model. Real token
  counts are used for the costs in reports.
- The planner ignores `PROVIDERS`; it always tries Groq qwen, then Gemini
  hydrogen.
- With Gemini off, only astra reaches quality 5, so critical checks use astra
  (about $0.045 each).
- The quick checker and the judge are models from the same table, so they
  aren't independent of the engine.
- `tokensIn`/`tokensOut` cover only the call that produced the final answer,
  not retries or checks. `costUsd` covers everything.
