# ML efficiency checker plan

Status: the [local quality-table learner](../../services/learning/README.md) and [offline scikit-learn predictors](../../services/learning/SCIKIT.md) are implemented and tested. The latter predict supplied PASS/FAIL outcomes and input/output tokens from task metadata, with grouped evaluation and private candidate artifacts. The engine now provides attributed events, receipts, and a Python feedback-command adapter. Complete host transport/collection, strict predictor-record mapping, real-data validation, promotion, and optimization-policy changes remain unimplemented. Synthetic fixtures are not real performance evidence.

Architecture update from the user's supplied algorithm: read [Sharvesh's routing-engine reference](../reference/routing-engine-sharvesh.md). The initial learning hook is a moving average over the router's existing `quality[model][stepType]` table. Larger prediction/ranking models below are later options, not the immediate implementation target. The user clarified that token efficiency is the monetary cost of consumed tokens; use the router's cost/quality/speed objective and keep raw token usage as supporting measurements. Quality-bar behavior remains an explicit coordination point.

Detailed drafts: [user-defined efficiency](preference-efficiency.md), [execution telemetry boundary](efficiency-telemetry.md), and [baseline evaluation](efficiency-baseline.md). The current engine's documented scorer and quality eligibility bars govern routing; historical fixture objectives do not override them.

Coverage and data volume planning: [work-type dataset catalog](dataset-catalog.md). Adapter coordination: [Claude telemetry handoff](claude-telemetry-handoff.md).

## Goal and ownership

Measure whether the existing orchestration and execution system follows the user's chosen tradeoff between token savings and supplied result quality. Agents own answer validation and quality assessment; this checker consumes those signals without rejudging answers. The other contributor owns agent assignment and work division. The checker diagnoses efficiency losses and recommends changes through a later agreed integration.

`LearningBackend.submitFeedback` currently supports a rating and notes with request/plan context. It does not provide execution measurements. Propose a separate execution telemetry boundary with the algorithm/executor owner before coding; do not infer actual token usage from `WorkItem.estimatedTokens`.

## Proposed records

| Record | Proposed fields |
|---|---|
| Run | run ID, request/plan IDs, task family/difficulty, algorithm version, preference, parallelism limit, status |
| Work item execution | work item/agent/provider/model IDs, start/end times, actual input/output tokens if available, retries, failure/cancellation state |
| Supplied assessment | task success/validation status, normalized quality score, scale/rubric version, agent/assessor provenance |
| User objective | numeric token/quality weights, objective/normalization version, explicit optional hard constraints |
| Comparison metadata | dataset version, baseline version, feature schema version, provider pricing version when cost is measured |

Keep raw requests, plans, feedback, outcomes, and private provider metadata in `.local/data/efficiency/`. Prefer IDs and numerical measurements over captured file/audio/text contents. Missing usage is explicitly unknown, never zero. Per-user storage and deletion must precede any future hosted collection.

## Measurement design

- **Task latency:** wall time from request start to completion; do not sum durations of parallel items as task latency.
- **Usage:** total reported tokens across all attempts, including retries. Keep input/output and provider/model breakdowns; report coverage when usage is missing.
- **Useful outcomes:** supplied success/quality signals, retries/failures, and utility under the user's recorded weights. A minimum quality threshold applies only if explicitly requested.
- **Cost:** optional only when actual usage and versioned provider pricing are available; distinguish measured from estimated cost.
- **Efficiency comparisons:** preference utility, tokens, and time on comparable tasks, grouped by task family, difficulty, numeric weights, and environment. Report failures and missing data alongside them. Timing is diagnostic unless the user explicitly includes it in the objective or a deadline.

Start with descriptive baselines and paired comparisons on a fixed task set. Use the explicit normalized weighted objective in the linked specification. Higher quality is not always the preferred outcome: at 90/10 the user may intentionally prefer a cheaper, lower-quality successful result.

## ML proposal

Once enough representative runs exist, train a small offline model to predict token consumption and supplied quality for candidate plans. Apply the user's weights with the fixed reference formula to score predictions. Compare measured utility against comparable alternatives; learn repair recommendations from actual paired interventions. This is an evaluator, not a replacement planner, and its objective must not impose an unrequested quality floor.

Choose a minimum dataset size after examining coverage and model complexity. Split by request/task family and time to avoid related runs leaking across train/test sets. Fit preprocessing only on training data. Compare against simple group medians before accepting a model. Use only features available at the intended prediction time; separate pre-run predictions from post-run anomaly analysis.

## Milestones

1. **Telemetry agreement:** define run/item measurements, supplied assessment signals, and numeric user weights with the algorithm and executor owners.
2. **Collection:** create opt-in local run records with schema validation, redaction, retention, and missing-data handling.
3. **Baseline report:** evaluate a fixed representative task set under multiple user profiles; report utility, supplied quality, failures, token coverage, and latency distributions.
4. **Offline ML experiment:** select an isolated Python environment and minimal ML dependencies, train on private local data, and compare to simple baselines on held-out runs.
5. **Reviewable report:** provide model version, data coverage, prediction error, false-alert rate, and uncertainty; publish only synthetic examples or explicitly approved aggregate results.

## Future acceptance checks

- No assignment or algorithm behavior changes when the checker is enabled.
- Parallel execution, retries, failure, cancellation, and unavailable token usage are counted correctly.
- Success and quality are supplied by the responsible agents/evaluation layer with provenance and scale version; the checker does not re-evaluate answer content.
- Repeated/related tasks cannot leak across training and test data; small samples produce an insufficient-data result.
- Report improvement only when utility increases on comparable held-out tasks under the same user weights and any explicit user-selected hard constraints.
- Training and data capture remain opt-in; private run data and model artifacts never enter ordinary Git commits or source downloads.
