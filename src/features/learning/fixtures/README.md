# Synthetic efficiency fixtures

All requests, plans, measurements, and supplied quality signals in this directory are synthetic. No real provider configuration, credentials, or captured content is included. No checker runtime or learned model is implemented.

## Coverage catalog

`work-type-catalog.json` lists 120 task families in 15 groups, with three example variants per family and 11 standard preference profiles. It is a dataset specification, not populated training runs. The [full catalog and storage estimates](../../../../docs/plans/dataset-catalog.md) separate source/project size from actual model context and dataset bytes.

## Primary dataset: user preferences

Objective clarification: the user defines token efficiency as monetary cost derived from token consumption. These initial fixtures rank raw-token examples under an implicit equal-price assumption; they are not production cross-model cost comparisons. Future router fixtures must include model-specific input/output rates, pricing/baseline versions, and monetary-cost/quality/speed weights. See the [current objective](../../../../docs/plans/preference-efficiency.md).

`preference-cases.json` contains eight scenarios across five user profiles: 90% token savings / 10% quality, 50/50, 10/90, tokens only, and quality only. It supplies 40 reference comparisons. The same plans have different winners when the user's preferences change.

The fixed candidate outcomes in the first scenario are:

| Candidate | Simulated tokens | Supplied quality (0–1) |
|---|---|---|
| Lean | 100 | 0.50 |
| Middle | 300 | 0.80 |
| Thorough | 700 | 0.95 |

Under the documented normalization, Lean wins at 90/10, Middle at 50/50, and Thorough at 10/90. This is a preference tradeoff, not a correctness test. All three have supplied successful agent validation. A hard minimum quality applies only when explicitly present in the scenario's user constraints.

Additional scenarios cover a hard budget, an explicit quality floor, incompatible constraints, ties, a dominated candidate, and missing token/quality measurements. Missing dimensions can be ignored only when their weight is zero and no hard constraint needs them.

Each scenario separates candidate inputs from `expectationsByProfile`. A future checker receives the scenario inputs and selected profile; the test harness retains the expected results. A learned predictor must not receive realized token/quality outcomes before execution. The deterministic post-execution scorer can use those observations.

Labels are ideal only for the supplied candidates and the versioned reference formula. They are not evidence of globally optimal plans, actual resource requirements, or successful repairs. See the [objective specification](../../../../docs/plans/preference-efficiency.md) for scale choices, formulas, and proposed request fields.

## Diagnostic dataset: execution and accounting

`synthetic-cases.json` contains 10 cases for capability/dependency constraints, missing required tasks, retry accounting, unknown usage, provider failures, incomplete traces, and allowed/disallowed parallel execution. Answer-content evaluation was removed: agents supply `agentValidation` and `suppliedQuality`. The checker does not compute an arithmetic answer or judge answer content.

Each case separates `inputs` from `expectations`. Attempt intervals use the same synthetic clock and are half-open: a task ending at 100 does not overlap one starting at 100. Budget scope is execution attempts only; planner and judge calls are not covered.

A detected constraint violation can suggest a repair, but `repairHypotheses` are untested suggestions. A provider failure or incomplete trace does not prove algorithm fault. Preserve unknown measurements rather than assigning zero usage or an invented quality score.

Both files use standalone draft schemas, not the existing `UserRequest`/`WorkItem` exports or the proposed lifecycle event stream. Agree on integration before changing shared types.

## Future ML data and validation

Use these fixtures to develop score calculation, preference-sensitive ranking, accounting, and diagnosis. Do not claim learned-model performance from them. Split by task/scenario family before creating weight variants so related outcomes do not leak across training and test sets.

Real learning needs opt-in local traces, user weights recorded at request time, supplied agent assessments with provenance, and paired intervention outcomes. Retain repairs that made things worse. Store private runs under ignored `.local/data/efficiency/`; keep tracked examples synthetic. An efficiency improvement means higher utility under the same user settings and explicit constraints, even when the selected tradeoff has lower quality.
