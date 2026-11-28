# Routing engine — working notes (Sharvesh)

Written 2026-11-28, start of build block (10:00–16:00). This is the file to re-read
at the start of any session so we both know where we are. Update the checkboxes as
we go.

---

## 1. What we are building

Teaching app on top of a multi-model AI router. Student points at what they're
working on (VoiceOS + cursor/file capture, or camera) and asks for help. The app
does not just answer: it teaches the concept, quizzes the student, and unlocks the
next step only on a pass (anti-cheat learning).

Under the hood every task is split into steps, each step goes to the cheapest model
that is good enough for it, independent steps run in parallel.

Pitch: "OpenRouter/Azure/Bedrock route a prompt. We route a plan, step by step,
under your quality/cost/speed preference, and show you the receipt."

Judging: working web app + live 5-min demo, no slides. Scope that fits 6 hours beats
unfinished ambition. Judges: CANtutor, Units, VoiceOS, PostHog, YC founders. Video
submission too.

## 2. Who owns what

| Person   | Owns |
|----------|------|
| Sharvesh (me) | the engine: wrapper, model table, pickModel, splitter, parallel runner, cascade, receipt + integration testing |
| Bernard  | cursor/file capture, VoiceOS MCP tool, ML efficiency checker (eats my step reports, updates quality scores) |
| Mars     | teach / quiz / unlock flow, camera input, pitch + demo script |
| Justin   | environment prompting + ethics rules (appended to every prompt) |
| Kenneth  | UI (plan graph, receipt, cost panel), deployment, merges to main, video |

## 3. Engine design (already decided — don't redesign)

1. **splitter.ts** — one AI call turns a task into 1–6 typed steps (JSON).
   `type ∈ summarize | research | write | code | plan | check`, `difficulty 1–3`,
   `dependsOn[]`, `critical` (final check). Validation: bad types dropped, missing
   deps removed, loops rejected, fallback plan if the reply is unusable.
   1 step = "don't split" for simple tasks (splitting costs money).
2. **pickModel.ts** — THE ALGORITHM. Per step:
   `bar = minQuality[type] + (difficulty − 2)`, `+1 if wQuality > 0.6`,
   `critical → bar = 5`. Keep only enabled models with `quality[type] >= bar`.
   Score `= wQuality·(q/5) + wCost·(1 − cost/baselineCost) + wSpeed·(speed/5)`.
   Highest wins. Returns model, estimated cost, saving, plain-language reason.
3. **runPlan.ts** — ready steps in parallel waves (`Promise.all`, capped by
   `MAX_PARALLEL`). Each step gets the user's task + outputs of its deps (each cut
   to `MAX_DEP_CHARS`). Easy steps use low effort. On failure retry once on a backup
   model. Per-run budget cap `MAX_BUDGET_USD`. `onStepDone(report)` callback feeds
   Bernard's logger and Kenneth's UI.
4. **cascade.ts** — if the chosen model only just meets the bar: free rule checks,
   then the cheapest model says PASS/FAIL; on FAIL redo once on the cheapest better
   model.
5. **receipt.ts** — the race. Engine cost (planner + steps + checks + upgrades) vs
   ONE call to the strongest enabled model. A judge model scores both answers 1–5.
   Plain verdict, including the honest case where one call was cheaper.
6. **callModel.ts** — one function for every provider:
   `callModel(provider, model, systemPrompt, userText, effort)`
   `→ { text, tokensIn, tokensOut, latencyMs }`.
   `tokensOut` includes thinking tokens (Gemini reports them separately in
   `thoughtsTokenCount`). 60 s timeout (`TIMEOUT_MS`). `MOCK_AI=true` returns fake
   answers, zero API calls.

## 4. Models — 7 across 3 providers

- **Groq (free)**: `openai/gpt-oss-20b` (cheap), `openai/gpt-oss-120b` (cheap/mid),
  `qwen/qwen3.8-27b` (mid, good at code/plans).
  OpenAI-compatible API at `https://api.groq.com/openai/v1`.
  Limits ≈ 30 req/min, 1,000/day per model — matters for the demo.
- **Gemini (billing on)**: `gemini-4-hydrogen` (mid–strong), `gemini-4-neon` (strong).
- **OpenAI ($5 prepaid)**: `gpt-6-luna` (cheap backup), `gpt-6.1-terra` (mid backup),
  `gpt-6.2-astra` (strong backup + price baseline — avoid calling often).

Quality scores 1–5 per step type: start from benchmark estimates, then Bernard's
checker updates them. Prices per 1M tokens, checked 2026-11-27.

## 5. Status

Done and tested last night (prototype): types, models, pickModel, the Gemini path of
the wrapper (real calls passed), splitter, runPlan, cascade, receipt (mock tests).

**Note:** `C:\Users\sharvesh\Downloads\Cantutor` is empty right now — the prototype
lives somewhere else or hasn't been pulled here yet. First thing to settle before
touching code: where the working tree is.

## 6. Work order for today (one file at a time, test after each)

- [ ] **0.** Locate / clone the prototype into the working dir; `npm install`;
      confirm every existing test still passes before changing anything.
- [ ] **1. callModel.ts — add Groq.** OpenAI-compatible, so it's close to the OpenAI
      path: base URL `https://api.groq.com/openai/v1`, same token fields. Keep
      `MOCK_AI`, `TIMEOUT_MS`, and the `{ text, tokensIn, tokensOut, latencyMs }`
      shape untouched. → `npm run test:wrapper`
- [ ] **2. models.ts — switch to the 7 models above.** Prices per 1M tokens,
      per-type quality 1–5, speed, enabled flag, provider; `gpt-6.2-astra` is the
      price baseline. → `npm run test:pick`
- [ ] **3. Backup logic.** Today the retry falls back to a fixed backup. Change it to
      fall back to the best remaining model when none is as good as the first choice,
      instead of giving up / picking something below the bar. Lives with pickModel +
      runPlan's retry. → `npm run test:pick`, then `npm run test:run`
- [ ] **4. Real-call checks for OpenAI and Groq** (Gemini already passed). Cheap
      models only, one call each, watch the token counts and latency. Do NOT hammer
      `gpt-6.2-astra`.
- [ ] **5. Splitter + step prompts tuned for teaching tasks.** The example plan in
      the splitter prompt should look like a tutoring job: explain concept → make
      quiz → grade answer → check. → `npm run test:split`
- [ ] **6. Justin's ethics rules into every step prompt** (one shared constant
      prepended in runPlan/cascade so there's a single place to edit).
      → `npm run test:run`
- [ ] **7. Integration pass**: one real teaching task end to end, receipt printed,
      `onStepDone` reports shaped the way Bernard and Kenneth expect.
      → `npm run test:receipt`

Order matters: 1 and 2 unblock everything; 3 depends on 2; 5 and 6 are prompt-only
and safe to do while real calls are rate-limited.

## 7. Rules for the session (hold me to these)

- Basic, conventional code — loops and ifs. No clever abstractions.
- One file at a time, run that file's test right after:
  `npm run test:wrapper | test:pick | test:split | test:run | test:receipt`
- Never print, log or commit `.env` values.
- Don't rewrite files that already pass their tests.
- Show what changed after each step and wait for Sharvesh's OK before the next one.
- Everyone except Sharvesh and Bernard builds on `MOCK_AI=true` to save credits.

## 8. Open questions to settle fast

- Where is the prototype repo / working tree?
- Groq daily cap (1,000/day/model) vs how much we'll burn testing — keep mock on by
  default even for me, flip it only for the real-call checks.
- Exact `onStepDone(report)` field names Bernard's checker and Kenneth's UI read —
  freeze that shape early so neither of them is blocked.

---

## 9. Progress log (2026-11-28)

Built fresh here (no prototype found). Test files are tests/test<Name>.ts.

| File | State | Test |
|---|---|---|
| package.json / .env.example / .gitignore / tsconfig.json | done | - |
| src/models.ts | done, 8 rows (brief said 7, listed 8) | - |
| src/callModel.ts | done, openai + groq + google | test:wrapper 5/6 (OpenAI: no credits) |
| src/types.ts | done: Step, Weights, ModelChoice | - |
| src/pickModel.ts | done | test:pick 17/17 |
| src/prompts.ts | done, ETHICS_RULES = placeholder until Justin | - |
| src/splitter.ts | done | test:split offline 16/16; real calls hit Gemini 503s |
| src/runPlan.ts | done | test:run mock 22/22; real run on Groq only: 3/3 steps, 8.8 s |
| src/cascade.ts | done, wired into runStep | test:cascade 21/21 incl. 2 real Groq checks |
| src/receipt.ts | done | test:receipt 15/15 mock + real race (below) |

Facts learned from real calls:
- Groq gpt-oss-20b: ~0.55 s. Gemini hydrogen: 4.5 s typical, spikes 36-60+ s, and
  503 "high demand" on 3 of 6 planner calls. OpenAI: key valid, account has $0 credit.
- Gemini thinking tokens are 3-5x the answer tokens on short prompts.
- Later the same day Gemini started returning 402 "prepayment credits are depleted".
  Both paid providers at $0; only Groq works.

Open decisions (Sharvesh):
- Cost term is normalised against astra, so Cheap and Balanced pick the same models.
- Groq costs use listed prices, not $0.
- PROVIDERS set to openai,groq after OpenAI top-up (+$5). Add google back once Gemini billing is fixed.
- Planner has no retry/backup model; Gemini 503s push it to the default plan.
- hydrogen speed 5 in table vs measured latency.
- Backup can pick a model from the same provider that just failed (luna -> terra,
  hydrogen -> neon), so a provider outage or empty account kills the step.
- Planner is hard-wired to gemini-4-hydrogen; with Gemini at 402 every task gets
  the default plan.

Real race, openai,groq, quadratics task, default plan (Gemini 402):
  plan $0.0231 / 17.6 s / judge 5   vs   one astra call $0.0201 / 12.3 s / judge 4
  -> one call 13% cheaper, plan scored higher. Judge cost $0.0111 (not counted).
  Why the plan lost on cost: with Gemini off, only astra reaches research quality 4,
  so s1 research went to astra ($0.0139 = 60% of the plan). The check also uses astra.
- The default plan has no quiz step, even when the student asks to be quizzed.
- The judge note is cut at 300 chars, mid-sentence.

---

## 10. FROZEN: StepReport shape (v1, 2026-11-28) - send to Bernard + Kenneth

`onStepDone(report)` is called once per step, the moment that step finishes
(steps that never ran are reported too, at the end). The same objects come back
in `receipt.engine.steps[]`, in plan order.

Promise: these fields will not be renamed, removed or change meaning. New fields
may be added later; ignore ones you don't know.

```ts
interface StepReport {
  stepId: string;            // "s1", "s2", ...
  type: "summarize" | "research" | "write" | "code" | "plan" | "check";
  description: string;       // what the step was asked to do
  status: "done" | "failed";
  wave: number;              // steps with the same wave ran in parallel; 0 = never ran

  provider: "groq" | "google" | "openai" | null;  // null if it never produced output
  model: string | null;      // model that produced the FINAL output
  firstChoice: string | null;// what pickModel chose first (differs if retried/upgraded)
  retried: boolean;          // first model errored, a backup was used
  effort: "low" | "medium" | "high" | null;
  freeTier: boolean;         // final model is on a free tier (Groq); cost is still shown at list price

  needed: number;            // quality bar for this step, 1-5
  quality: number;           // table quality of `model` for this step type, 1-5
  metBar: boolean;           // false = no switched-on model was good enough

  tokensIn: number;          // of the call that produced `output`
  tokensOut: number;         // same call; INCLUDES thinking tokens
  costUsd: number;           // everything this step spent: answer + check + redo
  extraCostUsd: number;      // part of costUsd spent on the check + any thrown-away answer
  baselineCostUsd: number;   // the final answer's tokens at the baseline model's prices
  latencyMs: number;         // wall time incl. check and redo

  output: string;            // the step's text ("" if failed)
  reason: string;            // plain-language "why this model" - show it in the UI
  error: string | null;      // why it failed, e.g. "not run: needs s1, which failed"

  checked: boolean;          // answer got a quick check (only when model quality == bar)
  checkNote: string | null;  // e.g. "checker openai/gpt-oss-20b: PASS"
  upgradedFrom: string | null; // model whose answer FAILED the check and was replaced
}
```

For Bernard (ML checker), the useful signals per (model, type):
- `upgradedFrom = X`: X's answer for this `type` failed the check.
- `checked && upgradedFrom === null`: `model`'s answer passed.
- `retried`: `firstChoice` errored (outage, rate limit, timeout), not a quality signal.
- Cost per answer: `costUsd - extraCostUsd`. Speed: `latencyMs`.

For Kenneth (UI):
- Plan graph columns = `wave`. Show `reason` on hover, `checkNote` and
  `upgradedFrom` as badges, `error` on failed steps.
- Cost panel: sum `costUsd` vs sum `baselineCostUsd`; `extraCostUsd` is the
  "safety checks" line. If `freeTier`, label the step "Groq: free tier".
- Arrows between steps are not in StepReport (it says what happened, not the
  plan). They are in `runTask(...).plan.steps[].dependsOn` (and
  `receipt.engine.plan`). Draw an arrow from each id in dependsOn.

### StepReport additions after v1 (2026-11-28, additive only)

- `agentId: string | null`: the connected agent that produced the output.
- `finalAttemptId: string | null`: links the report to its AttemptEvent.
- `provider` may now also be an agent provider (`claude`, `codex`, `gemini`,
  `local-model`, `custom-api`) for non-API agents.

ML events (attempt / check / shadow) are documented in AGENTS-README.md.
