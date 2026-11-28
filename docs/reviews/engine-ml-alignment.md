# Engine / ML compatibility review

**Historical audit:** this review is pinned to `98f567e`. Engine fixes at `f05a593` subsequently added connected-agent dispatch, approval APIs, attributed observations, guarded observer delivery, and a Python feedback-command bridge. Several findings below are therefore resolved at the library boundary; see the root README and current engine README for remaining host wiring, dataset mapping, and activation work.


Reviewed 2026-11-28 against `bernard/claude` commit `98f567e09f3c4068c34ea3074c061b4f95e6b3c8`, which contains the routing engine in `engine/`. No remote branch literally named `engine` was present. The engine files were inspected from this pinned commit in a separate ignored snapshot; Claude's working checkout and source were not modified.

## Conclusion

The ML feature matches the intended role and basic score vocabulary, but it is **not yet a plug-compatible or validated live integration**. The immediate EMA learner is closer to the engine than the scikit-learn extension. Structured feedback, score-loading hooks, attempt-level measurement, and fractional-score/bar semantics must be agreed before activating learned changes. Existing predictor artifacts remain advisory.

## What aligns

| Area | Engine | ML |
|---|---|---|
| Step types | summarize, research, write, code, plan, check | Exact same six literals |
| Difficulty | 1–3 in planned steps | Same range in candidate features |
| Quality scale | Numeric 1–5 per model/step type | EMA accepts and stores 1–5 per model/version/step |
| Cost units | USD per million input/output tokens | Same basic token-to-cost arithmetic |
| Preferences | `{ quality, cost, speed }` | Router retains ownership; Python does not learn user weights |
| Engine ownership | Split/filter/score/waves/check/receipt | ML does not implement a replacement planner or judge |
| Feedback seam | `onStepDone(StepReport)` | A useful observation trigger once adapted; not currently wired |

## Integration blockers and findings

### 1. No feedback/score-loading loop exists yet

The engine exports `runTask` and reads the static `models[].quality[type]` table in model selection, backup, cascade, and receipt baseline selection. There is no call to the Python learner, no `getQuality`/`updateQuality` implementation, and no scikit prediction hook. Our SQLite scores currently cannot change the next engine choice.

Evidence: [index.ts](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/index.ts#L53), [model table](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/models.ts#L46), [picker](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/pickModel.ts#L67).

Required: an adapter seeds the learner from an explicit registry version, records attributed observations, and supplies a reviewed immutable quality snapshot to every quality-dependent engine decision. Avoid mutating the shared model table midway through concurrent runs. Start in observation/shadow mode.

### 2. The final step report is not an attempt record

`StepReport` has final model/provider, step type, first choice, retry and upgrade indicators, final-output token counts, and aggregate step cost. It does not have run/event/invocation/attempt IDs, model versions, checker identity/version, structured verdict, or per-call accounting. A step can involve an initial model, backup, checker, and upgraded model; one report cannot safely be treated as one outbound attempt.

The six step IDs can repeat in later runs. Do not use `stepId` alone for replay protection. On upgrade, the FAIL belongs to `upgradedFrom`, not the final `model`. If an operational retry happened first, the checked model may be the backup rather than `firstChoice`.

Evidence: [StepReport](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/runPlan.ts#L24), [retry/cascade execution](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/runPlan.ts#L246).

Required: preserve the frozen StepReport v1 fields and add attempt/check observer data or an agreed additive envelope. The run owner supplies correlation; the actual sender allocates attempt IDs. Keep original, checked, and final model identities separate.

### 3. `checked` and `done` do not establish a positive quality label

The engine sets `checked: true` when a check was attempted. `quickCheck` returns `passed: true` when no checker exists, the checker throws, or no clear PASS/FAIL is returned. That means "keep the answer," not "a checker established PASS." A FAIL can also leave the original answer in place if no upgrade exists or the upgrade errors; the step still receives `status: 'done'`.

Evidence: [checker fallback branches](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/cascade.ts#L94), [unclear verdict](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/cascade.ts#L111), [kept answers and final status](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/runPlan.ts#L279).

Required: structured `PASS | FAIL | UNKNOWN` plus assessment source/status. Unknown is not a positive training label. Operational errors update reliability evidence, not content quality. Do not infer a label by searching free-text `checkNote`/`error` for words such as "failed."

### 4. Fractional EMA scores interact badly with exact borderline checks

The engine's `isBorderline` uses exact equality: `chosenQuality === needed`. Our EMA intentionally returns fractional scores. A real Python learner probe seeded quality 3 and applied PASS, producing 3.2. The engine probe checks score 3 at bar 3, but does not check 3.2 at the same bar. Consequently checked-only feedback can stop after one update for that case.

The supplied PASS observation is 4. Seeding 5 then observing PASS produces 4.8; it no longer reaches a critical bar of 5. This is the current EMA heuristic's behavior, not a demonstrated decline in answer quality. Do not silently round, substitute a probability, or weaken the bar to make integration appear to work.

Evidence: [borderline predicate](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/cascade.ts#L35), [quality bars](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/pickModel.ts#L42), our [observation mapping](../../services/learning/src/quorum_learning/learner.py).

Required: agree on score meaning, PASS/FAIL evidence strength, critical eligibility, and a checking margin/sampling policy appropriate for learned fractional values. This is a joint engine/learning decision.

### 5. Usage completeness and cost scopes do not match our training schema

`callModel` turns absent provider usage into zero using `|| 0`. Unrun/failed reports also start with zero counts. Our schema distinguishes known zero from unknown counts; an adapter cannot recover that distinction afterward from the numeric fields alone.

During a cascade, `tokensIn`/`tokensOut` are replaced by the final answer's counts, while `costUsd` includes the discarded answer, checker, and redo. In the mock probe the aggregate step cost was 0.001332 while final-call tokens priced at the final model yielded 0.000999. A final-token record cannot be used as a complete step-cost observation. Failed provider calls can also incur charges that the thrown-error path cannot measure from its current reply shape.

Evidence: [missing usage defaults](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/callModel.ts#L112), [Gemini defaults](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/callModel.ts#L136), [cost and final counts](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/runPlan.ts#L268).

Required: nullable/coverage-aware usage on additive per-call records, including checks/retries/upgrades. Preserve `StepReport.costUsd` as its documented aggregate, never replace it with a cost inferred only from final tokens. Record free-tier/list-price valuation separately from confirmed monetary charges; the engine currently uses list prices for free-tier models.

### 6. The current picker differs from our older linear-cost fixtures

The actual picker normalizes cost on a log scale between the cheapest and dearest **eligible candidates**, not `1 - candidateCost / strongestCost`. It also applies hard quality bars and a speed term, and chooses a best-available model with `metBar: false` if no model clears the bar.

Our older reference fixtures and worst-case sandbox use fixed-baseline linear savings; the sandbox uses binary adequacy/probability instead of 1–5 quality and omits bars/cascade. Their arithmetic and software checks remain useful, but their rankings and savings do not validate this engine's decisions.

Evidence: [cost range and log normalization](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/pickModel.ts#L156), [eligibility fallback](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/pickModel.ts#L91).

Required: version the objective and add fixtures against the actual picker, using its eligible-set normalization. Keep earlier synthetic results explicitly scoped to their historical/toy objective. No result from the existing sandbox proves the real quality-bar/cascade policy saves money.

### 7. Required predictor features need pre-dispatch collection

Our candidate features require model version, task family, difficulty, exact available context size, dependency count, and requested output length. `StepReport` lacks several of these; planned steps supply difficulty/dependencies, but context should be measured at dispatch. The engine's `expectedOutputTokens[type]` is an estimate; the wrapper does not send an explicit output-token cap. Do not present that estimate as a requested/generated limit.

Required: agree on feature semantics or a versioned schema extension before collecting real training examples. Never use final output length as a pre-dispatch feature. The scikit classifier's uncalibrated PASS probability is not an interchangeable quality-bar score.

### 8. Async observer and receipt boundaries need a wrapper

`onStepDone` is a synchronous void callback. Its try/catch protects synchronous throws, not a rejected Promise returned by an async Python-process bridge. Enqueue safely, bound the queue, handle errors, and explicitly flush or record drops at run completion.

`runTask` runs a single-call comparison and judge by default. `receipt.engine.costUsd` excludes their evaluation spend, which is separately reported. Do not label engine deployment cost as the total experimental bill, and do not automatically apply the whole-run judge score to every step/model.

Evidence: [listener dispatch](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/runPlan.ts#L354), [receipt accounting](https://github.com/bernardkim0805-cmyk/Quorum-/blob/98f567e09f3c4068c34ea3074c061b4f95e6b3c8/engine/src/receipt.ts#L237).

## Validation performed

- Fetched remote branch references and inspected a pinned source snapshot.
- Installed that snapshot's locked Node dependencies in an ignored review directory; did not copy local environment/credential files.
- Ran `test:pick`, `test:cascade`, `test:run`, and `test:receipt` with provider credentials removed, `RUN_REAL=false`, and fetch/HTTP disabled. All four suites passed and the network guard recorded zero attempts. Some negative tests intentionally enter non-mock branches; they fail locally without credentials.
- Did not run real-provider wrapper/splitter tests, which contain intentional live calls.
- Ran targeted engine probes for fractional borderline behavior, no-checker handling, cascade accounting, and missing identity/verdict fields.
- Ran the actual Python EMA learner on seeded 3 and 5 with PASS observations; results were 3.2 and 4.8.

Raw probe outputs and logs are under ignored `.local/reviews/engine-98f567e/`. Existing 26 Python tests were last run for the worst-case feature; no production code was changed by this review, so they were not rerun solely for this document.

## Recommended implementation order

1. Agree on additive per-attempt/check/dispatch observation records while preserving frozen StepReport v1.
2. Add a nonblocking observer adapter that strips raw task/output/error text, correlates IDs, and stores correct labels/usage in shadow mode.
3. Seed/version the learner from the engine registry and validate snapshot loading without changing choices initially.
4. Resolve fractional-score/checking and PASS-observation semantics, then test next-run routing against a frozen learned snapshot.
5. Add exact engine log-cost/bar/cascade fixtures and real-attempt datasets. Keep scikit predictions advisory until their score mapping, coverage, and evaluation gate are approved.
