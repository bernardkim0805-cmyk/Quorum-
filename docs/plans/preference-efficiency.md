# User-defined efficiency objective

Status: historical contract/fixture design with current-objective notes. The engine and offline learner are now implemented on main; the earlier raw-token fixtures below are not a replacement routing policy. Current behavior is documented in the root README and engine source.

## Current objective after the user's clarification

Token efficiency means the monetary cost of consumed tokens, calculated with the selected model's input/output rates: `costUsd = (inputTokens * inputRatePerMillion + outputTokens * outputRatePerMillion) / 1000000`. The current engine normalizes candidate cost on a log scale within the eligible pool, not the older `1 - cost / baselineCost` fixture formula: `costScore = 1 - log(cost / lo) / log(hi / lo)`, with positive floors and score 1 for an equal-price pool. Its quality/speed terms are `quality / 5` and `speed / 5`, after the existing quality-bar filter. The optional separate token-factor term defaults to zero. See the [current engine README](../../engine/README.md); the [saved explanation](../reference/routing-engine-sharvesh.md) is historical. For a two-dimension 90/10 setting, cost weight is 0.9, quality weight 0.1, speed and optional token-factor weights are zero. Do not alter the engine's eligibility bars or scorer to reproduce historical fixture rankings.

Keep model-specific rates, pricing version, actual versus estimated usage, and baseline scope explicit. Count every billed attempt and orchestration/check/upgrade overhead in the declared engine scope. A missing/zero baseline price needs an explicit undefined-normalization outcome; never divide by zero. Raw token counts remain supporting measurements. Fewer raw tokens imply lower cost only when the relevant rates and billing conditions are comparable.

The remainder records the earlier raw-token seed design. Its formula and `tokenWeight`/`referenceTokens` fields are legacy fixture definitions, not the production routing objective. Treat those synthetic rankings as equal-price illustrations. Future cross-model benchmarks must include prices and calculate cost; do not silently relabel the old raw-count formula as an actual cross-model bill comparison. Proposed production parameters are `costWeight`, `qualityWeight`, `speedWeight`, a versioned pricing/baseline definition, and explicit user constraints. Existing shared exports are unchanged.

## Earlier seed product meaning (historical fixture context)

The user chooses what efficiency means for each request. `tokenWeight = 0.9` and `qualityWeight = 0.1` means prioritize token savings while giving quality a smaller influence. It does not mean a promise of 90% fewer tokens, a requirement to consume 90% of the budget, or a 90% probability of success.

Agents own answer correctness and quality evaluation. The checker consumes their supplied completion/validation status and quality score with provenance; it does not judge answer content again. Quality can be a soft preference. Do not introduce a fixed quality floor that overrides the user's weights. A user may separately request a hard minimum quality, token budget, or deadline.

## Proposed request parameters

| Field | Meaning |
|---|---|
| `tokenWeight` | Number from 0 to 1; higher means greater priority for fewer tokens |
| `qualityWeight` | Number from 0 to 1; together the two weights must sum to 1 |
| `minimumQuality` | Optional user-selected floor on the normalized supplied quality score |
| `tokenBudget` | Optional hard bound on measured tokens in the declared usage scope |
| `objectiveVersion` | Pins the normalization and score definition for reproducibility |

These are proposed fields only. `OrchestrationPreferences` currently exposes named presets, not arbitrary percentages. Coordinate numeric weights and preset mapping with the algorithm and UI owners before changing shared types. Do not silently interpret `balanced` or `quality` as an agreed numeric setting.

## Initial reference objective

For each task family, freeze a positive `referenceTokens` before evaluation. For this synthetic dataset it is 1,000. Use supplied quality on a fixed 0–1 scale. The same scales apply to every candidate for a request:

```text
tokenEfficiency = 1 - min(actualTokens / referenceTokens, 1)
utility = tokenWeight * tokenEfficiency + qualityWeight * suppliedQuality
```

First apply explicit hard constraints and externally supplied validation status. Rank eligible, sufficiently measured candidates by utility. A smaller quality score may win at 90/10; that is the requested tradeoff, not a checker failure. Zero-weight dimensions need no measurement unless a hard constraint uses them.

This linear objective is a starting product definition, not a universal measure of efficiency. The fixed reference sets the strength of a token difference relative to a quality difference. Calibrate and version it with representative tasks and user feedback. Do not renormalize across the current candidate set: adding an unrelated candidate must not change existing candidates' scores. Token efficiency saturates at zero above the reference, so above-reference candidates can tie on tokens; user budgets remain separate.

Missing tokens or quality are unknown, never zero. If a positive-weight dimension or relevant hard constraint is unknown, this seed protocol conservatively returns `insufficient_evidence` rather than an unsupported best-plan label. Later interval-based ranking may certify a winner despite some missing values. Ties return all best IDs instead of inventing a preferred plan. Invalid weights, quality outside 0–1, or negative tokens must be rejected by the future validator.

## What the checker learns

The external algorithm proposes a plan. The learned checker predicts the plan's token consumption and supplied quality outcome from information available before execution. The reference objective then calculates the expected preference score; a model need not relearn a known weighted sum.

Compare actual utility with comparable candidate/repair outcomes under the same user settings. Diagnose high-weight losses such as duplicated calls, excessive retries, or coordination overhead, then recommend changes to the external planner. Store unsuccessful repairs too. A lower-quality result alone is not a failure when the user deliberately chose that tradeoff.

The dataset must vary tasks, plans, token/quality tradeoffs, and user weights. Store the profile chosen at request time. When a user supplies outcome preferences, record them as user evidence rather than replacing them with generated labels.

## Synthetic reference dataset

[`preference-cases.json`](../../src/features/learning/fixtures/preference-cases.json) supplies eight scenarios and five weight profiles each, including 90/10, 50/50, 10/90, and both extremes. Labels are ideal only relative to the declared candidates, hard constraints, scales, and synthetic outcomes. They do not prove a global optimum over all possible plans.

Use this data for score calculation, ranking, ties, hard constraints, and unknown-value handling. It cannot teach real resource costs, actual quality, or which repair will work. For that, collect real execution outcomes and paired intervention trials; do not invent improved outcomes and call them successful experiments.

For ML evaluation, split by task/scenario family before expanding weight profiles. Keeping 90/10 in training and 10/90 for the same scenario in testing would leak the underlying outcomes. No seed case is an independent held-out real benchmark.

## Language parallels for the reference formula

The token block converts a lower count into a higher score. Python: `1 - min(tokens / reference, 1)`. Racket: `(- 1 (min (/ tokens reference) 1))`.

The utility block applies the user's weights. Python: `wt * token_score + wq * quality`. Racket: `(+ (* wt token-score) (* wq quality))`. These are explanatory expressions, not an implemented API.
