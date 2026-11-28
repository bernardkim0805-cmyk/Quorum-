# Project memory: Sharvesh's routing engine

Saved from the user's supplied explanation on 2026-11-28. Treat this as the supplied architecture for future Quorum efficiency work, not proof that its implementation or model metadata has been verified. Do not replace it with a separate planner.

Implementation progress: the first [Python quality-table learner](../../services/learning/README.md) implements the EMA rule behind a structured local interface. The external router callback adapter and promotion of learned scores are still separate integration work.

The subsequently approved [scikit-learn extension](../../services/learning/SCIKIT.md) also implements offline task-specific PASS/FAIL and usage predictions. Its artifacts are advisory; a classifier probability does not automatically replace the router's 1–5 quality table or bar mechanism.

Implementation review update: the [engine/ML alignment review](../reviews/engine-ml-alignment.md) inspects actual `engine/` source at `bernard/claude` commit `98f567e`. That implementation uses eligible-candidate log-cost normalization, which differs from the fixed-baseline linear formula in the original supplied explanation below. Treat the saved explanation as historical architecture; use the review and current engine source for integration. That audit predates engine fixes at `f05a593`, which added attributed observations and a Python command bridge. Host transport/live score loading and fractional-score semantics still require integration and agreement.

The verbatim source is preserved locally at `.local/references/sharvesh-routing-engine-original.txt` (ignored by Git). This tracked reference records architecture and integration decisions without copying provider configuration or a live model/price registry.

## Routing pipeline

1. An AI splitter produces **1–6 typed steps**. Types are `summarize`, `research`, `write`, `code`, `plan`, and `check`. Code validates the result.
2. Compute a quality bar per step on a 1–5 scale: base 3 for summarize/plan and 4 for research/write/code/check; add `difficulty - 2`; add 1 when quality weight is strictly greater than 0.6; critical final checks require 5. Clamp to 1–5.
3. Filter out models whose quality estimate for this step type is below the bar.
4. Score eligible models using quality, monetary cost, and speed. Quality part is step-type quality / 5; cost part is 1 minus candidate estimated cost / strongest-model estimated cost; speed part is speed / 5. The weighted sum determines the chosen model.
5. Execute independent steps in dependency waves. Each step receives the original task and dependency outputs, each capped at 6,000 characters. Runtime limits include maximum parallel calls, a per-run monetary cap, a per-call timeout, and a bounded fallback retry.
6. For borderline choices (quality estimate equals the bar), perform basic empty/short-answer checks and a model PASS/FAIL check. On failure, upgrade once to the cheapest model with a better step-type quality estimate. Include check, upgrade, retry, and splitter overhead in accounting.
7. Produce a receipt comparing the engine run against a single strongest-model call on the whole task, alongside a supplied judge score. Estimates and actual usage must remain distinguishable.

## Presets as supplied

| Preset | Quality | Monetary cost | Speed |
|---|---:|---:|---:|
| Cheap | 0.2 | 0.7 | 0.1 |
| Balanced | 0.4 | 0.4 | 0.2 |
| Best | 0.8 | 0.1 | 0.1 |

Estimated cost is `(inputTokens * inputPrice + outputTokens * outputPrice) / 1,000,000`. The explanation estimates input tokens from characters / 4 and output tokens from typical step sizes; real provider usage replaces estimates after execution. Character/token ratios and hidden-token billing must be validated per model rather than treated as measurements.

## Our learning boundary

The initial learner **calibrates the router's existing model-by-step-type quality table**, rather than training a replacement router or implementing answer correctness checks. Supplied check/judge feedback provides observations. Speed and operational reliability are tracked separately.

Proposed router hooks in the explanation:

- `updateQuality(model, stepType, score)` updates a quality estimate.
- `getQuality(model, stepType)` reads it for routing.
- `onStepDone(report)` provides the step observation.

The supplied update is an exponential moving average: `newScore = 0.8 * oldScore + 0.2 * observed`, clamped to 1–5. Example observations are FAIL → 2 and PASS → 4. These are calibration heuristics, not independently established labels of true model ability. Store sample counts, evidence provenance, and table version alongside the moving average.

For the arithmetic: Python `0.8 * old_score + 0.2 * observed`; Racket `(+ (* 0.8 old-score) (* 0.2 observed))`. Clamping parallels are Python `max(1, min(5, score))` and Racket `(max 1 (min 5 score))`. These explain the supplied formula; no learner is implemented by this document.

`onStepDone` fields supplied by Sharvesh: `stepId`, `title`, `stepType`, `difficulty`, `wave`, `model`, `reason`, `tokensIn`, `tokensOut`, `cost`, `baseline`, `latencyMs`, `checked`, `checkNote`, `upgradedFrom`, and `error`. There is a run-level judge score on 1–5. The proposed generic telemetry protocol needs a mapping to these fields; the callback currently lacks our run/invocation/attempt identifiers.

## Evidence attribution rules for implementation

- A quality-related upgrade supplies evidence about the **original model/attempt**, not automatically the final upgraded model. A timeout/fallback alone is reliability evidence, not a quality failure.
- Keep checker model/version, checked attempt ID, observation source, and upgrade reason. Replace parsing `checkNote` strings with an agreed structured verdict before automating updates.
- A run-level judge score evaluates a combined result; do not blindly apply it to every contributing model/step. Define a separate attribution policy.
- Do not count the same feedback twice on event delivery retries. Avoid treating PASS and its resulting upgrade/run judgment as independent evidence for one attempt.
- Borderline-only checking produces selective observations. Keep checked/unchecked status and evidence counts; unchecked work is not an automatic PASS. Fresh/revised model versions need distinct calibration histories.
- Persist quality tables, raw private feedback, and receipts under ignored `.local/`; do not train on captured private content by default.

## Decisions to coordinate before building

1. **Resolved objective interpretation (user clarification, 2026-11-28):** token efficiency means minimizing monetary cost derived from consumed tokens at the selected model's input/output rates. Use the router's cost-weighted objective; raw token counts remain supporting metrics, not a competing user objective. For a two-slider 90% token-efficiency / 10% quality setting, map to cost weight 0.9, quality weight 0.1, speed weight 0. Earlier raw-token fixtures are equal-price scoring illustrations, not cross-model cost benchmarks. Freeze/version pricing for comparisons.
2. **Quality floor:** the supplied router filters by a step/difficulty bar and forces critical checks to 5 even under cheap settings. Our earlier draft allowed no implicit quality floor. Preserve the supplied architecture and obtain an explicit product decision about which bars are mandatory versus user-configurable; do not silently assume they agree.
3. **Baseline:** distinguish a per-step strongest-model cost estimate used in scoring, a hypothetical same-steps cost total, and an actually measured single-call whole-task baseline. Only the latter supports a measured one-call comparison. Include splitter/checker/upgrade overhead and distinguish baseline/judge evaluation spend from deployable engine cost.
4. **Signals:** define a structured feedback contract and separate original/final/checker model IDs before implementing the moving average.
5. **Metadata consistency:** the source says seven models but its table lists eight. Model availability, prices, speeds, benchmark provenance, and source research claims are supplied assertions, not verified facts. Verify them when implementation needs them; do not hardcode the pasted registry as current truth.
6. **Rollout:** stage/version learned scores and evaluate routing changes on held-out tasks before promoting a table. An update can cross a quality bar and change model eligibility abruptly.

## Dataset implications

The [work catalog](../plans/dataset-catalog.md) covers task families, not every routing boundary. Map every selected work family into the six step types and add the [routing-specific coverage supplement](../plans/routing-dataset-coverage.md). The source suggests 20–40 demo tasks; that can exercise the pipeline but does not establish calibration for every model/step/difficulty cell.
