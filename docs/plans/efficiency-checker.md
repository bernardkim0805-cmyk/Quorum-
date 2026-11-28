# ML efficiency checker plan

Status: evaluation design only. No metrics collector, dataset, training job, model, or optimization policy is implemented.

## Goal and ownership

Measure whether the existing orchestration and execution system completes comparable work efficiently while preserving result quality. The other contributor owns AI efficiency decisions, agent assignment, parallelism, and work division. This checker observes outcomes and reports evidence; any use of its results to change orchestration requires a later agreed integration.

`LearningBackend.submitFeedback` currently supports a rating and notes with request/plan context. It does not provide execution measurements. Propose a separate execution telemetry boundary with the algorithm/executor owner before coding; do not infer actual token usage from `WorkItem.estimatedTokens`.

## Proposed records

| Record | Proposed fields |
|---|---|
| Run | run ID, request/plan IDs, task family/difficulty, algorithm version, preference, parallelism limit, status |
| Work item execution | work item/agent/provider/model IDs, start/end times, actual input/output tokens if available, retries, failure/cancellation state |
| Quality assessment | rubric version, task success, independent quality rating, assessor provenance |
| Comparison metadata | dataset version, baseline version, feature schema version, provider pricing version when cost is measured |

Keep raw requests, plans, feedback, outcomes, and private provider metadata in `.local/data/efficiency/`. Prefer IDs and numerical measurements over captured file/audio/text contents. Missing usage is explicitly unknown, never zero. Per-user storage and deletion must precede any future hosted collection.

## Measurement design

- **Task latency:** wall time from request start to completion; do not sum durations of parallel items as task latency.
- **Usage:** total reported tokens across all attempts, including retries. Keep input/output and provider/model breakdowns; report coverage when usage is missing.
- **Useful outcomes:** success rate, independent quality score, retries/failures, and completed tasks meeting a declared quality threshold.
- **Cost:** optional only when actual usage and versioned provider pricing are available; distinguish measured from estimated cost.
- **Efficiency comparisons:** tokens and time per successful quality-qualified task, grouped by comparable task family, difficulty, preference, and environment. Report failures alongside these measures so fast failures cannot appear efficient.

Start with descriptive baselines and paired comparisons on a fixed task set. Avoid an unexplained combined efficiency score. Thresholds and quality rubrics need agreement before evaluation; smaller token counts alone are not a quality judgment.

## ML proposal

Once enough representative labeled runs exist, train a small offline model to predict expected resource use for tasks that meet the quality threshold. Compare observed outcomes with that expectation to flag unusually expensive, slow, or low-quality runs for review. This is an evaluation model, not a replacement planner.

Choose a minimum dataset size after examining coverage and model complexity. Split by request/task family and time to avoid related runs leaking across train/test sets. Fit preprocessing only on training data. Compare against simple group medians before accepting a model. Use only features available at the intended prediction time; separate pre-run predictions from post-run anomaly analysis.

## Milestones

1. **Telemetry agreement:** define run/item measurements and quality labels with the algorithm and executor owners.
2. **Collection:** create opt-in local run records with schema validation, redaction, retention, and missing-data handling.
3. **Baseline report:** evaluate a fixed representative task set; report quality, failures, token coverage, and latency distributions.
4. **Offline ML experiment:** select an isolated Python environment and minimal ML dependencies, train on private local data, and compare to simple baselines on held-out runs.
5. **Reviewable report:** provide model version, data coverage, prediction error, false-alert rate, and uncertainty; publish only synthetic examples or explicitly approved aggregate results.

## Future acceptance checks

- No assignment or algorithm behavior changes when the checker is enabled.
- Parallel execution, retries, failure, cancellation, and unavailable token usage are counted correctly.
- Success/quality criteria are independent of the algorithm's own claims and versioned for repeatable comparisons.
- Repeated/related tasks cannot leak across training and test data; small samples produce an insufficient-data result.
- Report improvement only when it holds on comparable held-out tasks without unacceptable quality loss.
- Training and data capture remain opt-in; private run data and model artifacts never enter ordinary Git commits or source downloads.
