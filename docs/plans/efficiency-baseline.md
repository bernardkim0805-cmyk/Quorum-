# Baseline evaluation proposal

Status: plan only. No benchmark executions, datasets, training, or provider calls have been performed.

## First deliverable

Produce a repeatable descriptive report from the agreed [execution telemetry](efficiency-telemetry.md), ranked by [user-defined efficiency](preference-efficiency.md). Agents supply validation and quality signals. ML work begins after measurement coverage and representative data are sufficient to evaluate it.

## Benchmark design

1. Define synthetic or explicitly approved local tasks for API lookup, selected-file capture, and multi-item execution. Capture tasks use temporary non-secret files.
2. Freeze each case's inputs, allowed tools, environment, supplied assessment protocol, and any explicit user constraints. The checker does not implement an answer oracle. Separate capture/adapter reliability from algorithm performance in the report.
3. Group cases by task family and difficulty. Record provider/model versions, algorithm revision, numeric token/quality weights, objective/normalization version, parallelism, and budget so comparisons have context. Exercise the same candidates under 90/10, 50/50, 10/90, and extreme weights.
4. Run paired comparisons with matched settings and repeated trials; alternate execution order to reduce warm-cache and service-load effects. Record cache state when known.
5. Keep every failed/cancelled attempt in the analysis. Report counts and unknowns alongside metrics; do not quietly filter incomplete runs.

Keep benchmark inputs, run records, and reports under `.local/data/efficiency/`. Public examples must be synthetic. Select trial counts and user profiles before inspecting comparison results. A quality floor applies only if the user selected it; report the quality tradeoff even when lower quality wins.

## Report contents

| Measure | Reporting rule |
|---|---|
| Task success | Agent-validated successful outcomes / assessed outcomes, plus assessed count / all runs |
| Quality | Supplied score distribution, scale/rubric provenance, and unknown assessments; no fixed quality floor |
| Preference utility | Weighted normalized token-savings/quality score under the profile recorded for the request |
| Latency | Median and p95 end-to-end duration with sample counts; report failed/cancelled runs separately |
| Actual tokens | Input/output totals across attempts, broken down by provider/model and usage coverage |
| Tokens per success | All measured run/attempt token usage, including failures, divided by agent-validated successes; diagnostic, not a replacement for the user objective |
| Zero successes | Undefined efficiency ratio, never zero or infinite improvement |
| Reliability | Retry, timeout, failure, cancellation, and missing-telemetry counts |
| Comparison | Paired differences by task family, uncertainty interval, and explicit insufficient-data outcome |

Do not compare partially measured token totals as if they were complete or combine unlike provider token categories. Claims of improvement require higher utility under the same user settings, satisfaction of explicit hard constraints, and adequate measurement coverage. Lower quality is permitted when the user's preference favors that tradeoff. Small samples get descriptive results without performance claims; p95 is marked unstable when sample counts are too small.

## Later ML experiment

- Predict expected tokens and supplied quality separately; calculate preference utility using the explicit reference formula. Timing remains diagnostic unless included in a user objective/deadline. Compare against simple task-group baselines before accepting a more complex model.
- Group related/repeated requests and all weight profiles for the same scenario together when splitting data, reserve a later-time test period, and fit preprocessing only on training data. Freeze the final test set before tuning.
- Use only features available at prediction time. Treat post-run anomaly analysis as a separate experiment with different inputs.
- Report held-out prediction error, coverage, and false-alert rate at a predefined alert threshold. An unusually costly run is a review flag, not proof of wasted work.
- Save datasets, splits, dependencies, random seeds, model artifacts, and experiment metadata locally. Decide whether a Python environment and which libraries are needed only at this milestone.

## Immediate handoff

Claude should review whether its VoiceOS/API adapters can supply attempt IDs, timing, terminal status, actual usage when provided, and redacted errors. The orchestration contributor must review run boundaries, planning-call coverage, numeric user weights, and supplied agent assessments. After those decisions, implement the smallest collector and baseline report before training a model.
