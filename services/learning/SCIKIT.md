# Task-specific scikit-learn predictors

The module now has an offline training and prediction path alongside the immediate EMA quality updater. It estimates whether an existing agent checker will report PASS and how many input/output tokens one attempt will consume. It does not judge answers, replace the router, learn the user's preference weights, or prove that a repair helps.

## Implemented components

| Component | Implementation | Purpose |
|---|---|---|
| Record validation | Pydantic `ExecutionRecord` | Explicit synthetic/real origin, project lineage, pre-dispatch features, outcomes, and checker provenance |
| Feature preprocessing | `ColumnTransformer` + `OneHotEncoder` in `Pipeline` | Encode categories consistently; numeric features pass through |
| Adequacy predictor | `RandomForestClassifier` | Estimate PASS probability for the recorded checker/version |
| Usage predictor | Multi-output `RandomForestRegressor` | Estimate input and output tokens separately in one regression fit |
| Evaluation | `GroupShuffleSplit`, Brier loss, accuracy, per-output MAE | Evaluate on different task/project groups; compare to prior/mean baselines |
| Artifacts | Local Joblib model bundle + JSON manifest | Preserve model, versions, evaluation counts, dataset hash, and feature support |

Both forests use 64 trees, bounded depth, a fixed seed, and one training worker. This is a reproducible initial configuration, not a tuned best model. Classification probabilities are explicitly **not calibrated confidence**. They are not automatically converted into the router's 1–5 quality ratings.

The user-defined monetary-cost objective stays deterministic: predicted input/output counts × supplied model-specific rates. Changing a price does not require retraining the token model. Prices are caller supplied with a version and matching model ID/version; no real provider prices or API configuration are embedded.

## Run the complete smoke workflow

After installing the pinned dependencies and editable package as described in [README.md](README.md), run from the repository root:

```bash
.venv/bin/python -m quorum_learning.predictor_cli demo \
  --data .local/data/learning/synthetic-executions.jsonl

.venv/bin/python -m quorum_learning.predictor_cli train \
  --data .local/data/learning/synthetic-executions.jsonl \
  --artifacts .local/data/learning/scikit-demo-v1 \
  --allow-synthetic

.venv/bin/python -m quorum_learning.predictor_cli predict \
  --artifacts .local/data/learning/scikit-demo-v1 \
  < services/learning/examples/prediction.json
```

The demo creates **144 invented execution records in 24 task groups**, covering four families, three fake models, and two variants. The example pricing is invented. This is not real training evidence, the full 120-family catalog, or a model-quality/cost benchmark. Outputs are created exclusively: choose fresh output paths on reruns rather than overwriting a dataset or artifact.

Synthetic training requires `--allow-synthetic`; mixing synthetic and real records is rejected. Prediction output is `smoke_only` for synthetic artifacts, `offline_candidate` for real artifacts. **Both always return `routingEligible: false`.** No promotion or router integration happens automatically.

## Execution record schema

Each JSON line has these fields:

- `schemaVersion: 1`, `recordId`, `taskGroupId`, `runId`, `attemptId`, and explicit `synthetic` boolean.
- `features`: `modelId`, `modelVersion`, `taskFamily`, `stepType`, `difficulty` (1–3), `contextChars`, `dependencyCount`, and `requestedOutputTokens`.
- `outcome`: `succeeded`, `failed`, `cancelled`, or `unknown_outcome`. This is transport/execution confirmation, separate from checker PASS/FAIL.
- `actualInputTokens`, `actualOutputTokens`, `usageComplete`: missing values are null. Complete usage requires both counts; partial usage must not be labeled complete.
- `checkerVerdict`: `PASS`, `FAIL`, or null; `checkerId` and `checkerVersion` are required with a verdict, otherwise null.

Use `taskGroupId` for the entire related request/project lineage: all candidate plans, retries, near-duplicate variants, and user-weight variants must stay in the same group. Reusing a run ID across different task groups is rejected. Each actual attempt appears once; corrected data needs a separate explicit snapshot rather than duplicate rows.

Features are a whitelist of information known when selecting a model. Realized token counts, checker output, event/run IDs, and project IDs are not features. Do not put a dependency's future output length into `contextChars`; record only context already available when the routing decision is made.

No prompts, captures, file paths/content, credentials, endpoints, or API request bodies belong in this schema. Actual records and artifacts stay in ignored `.local/`. The raw artifact may still encode private learned information; keep exports private.

## Training and evaluation behavior

1. Reject empty, duplicate, mixed-origin, or inconsistently grouped data. File input is bounded to 64 KiB per line and 100,000 records for this in-memory prototype.
2. Require eight distinct task groups, then hold out 25% of groups. Require at least eight labeled training rows per target, held-out rows, and both PASS and FAIL in classification training. These are engineering minimums, not statistical sufficiency criteria.
3. Fit quality only on confirmed responses with supplied verdicts; fit token usage only on confirmed responses with complete usage. Count excluded failures/unknowns and missing labels/usage in the manifest. They are not converted to cheap successful examples or silently claimed as full coverage.
4. Require one checker ID/version across quality labels for the first prototype. Different grading policies must not be treated as interchangeable labels without calibration.
5. Fit preprocessing using training groups only. Report held-out Brier loss and accuracy at 0.5 for the classifier, and separate input/output MAE for the regressor. Compare with a constant-prior classifier and mean-token regressor. This is not yet a comparison against the EMA router's downstream decisions.
6. Metrics include all eligible held-out rows; `supportedTestRows` shows how many also meet the stricter serving-coverage checks. Overall record counts, exclusions, and train/test group IDs remain visible.
7. Save an immutable candidate directory with the exact scikit-learn version, schema, feature list, support ranges/vocabularies, label source, dataset hash, metrics, and model-file hash. A failed artifact write can leave an incomplete directory; do not treat it as a complete candidate or reuse it automatically.

The split is grouped and reproducible; it is not yet a future-time holdout or hyperparameter-selection protocol. The saved model is fitted only on training groups, not refitted on held-out labels. Model performance on invented outcomes cannot establish actual routing improvement.

## Prediction and fallback

The loader checks artifact format, exact scikit-learn version, feature names, and file hash before loading the local model. Joblib deserializes Python objects: load only trusted, locally produced artifacts. A matching hash detects corruption, not the trustworthiness of someone else's artifact.

Inference returns a fallback directive for the caller to use the existing router/EMA when categorical values, model/version/step combinations, or numeric ranges are outside the training support for either target. It does not invoke the router itself. This is a conservative coverage gate, not an uncertainty estimate or proof that in-range predictions are accurate. The result contains no invented prediction on fallback.

Supported requests return estimated PASS probability, expected input/output tokens, and expected USD cost for **one attempt**. They do not include expected retries, splitter/checker/upgrade overhead, whole-run savings, or the strongest-model comparison. Zero-price rates work without dividing by a baseline price; preference normalization remains the router's job.

The first pricing schema assumes one input and one output rate. Cache-specific rates, additional modality/tool charges, and provider-specific hidden-token accounting require an agreed upstream usage/billing mapping before interpreting this as a complete provider cost estimate.

## What remains

- The external `onStepDone` adapter must collect pre-dispatch features and final observations with genuine run/attempt/lineage IDs. Existing EMA-only feedback cannot reconstruct missing task features or token counts.
- Collect real, appropriately representative labeled runs, including exploration/assessment of under-observed alternatives. Borderline-only checks and selected-model-only data create selection bias; this module does not solve that automatically.
- Evaluate calibration, model/step/family slices, later-time generalization, and preference-sensitive routing decisions. Define an explicit activation/rollback gate before using predictions in production.
- Validate a mapping from adequacy probability to the router's quality-bar mechanism, or introduce a separate approved adequacy threshold. Do not use `5 * probability` as an unvalidated replacement rating.
- Use paired intervention runs to learn whether a repair helped. Prediction residuals and forest feature importance alone do not establish failure causes or successful fixes.
- Retraining is explicit batch training. Random forests here do not update per event; the EMA continues immediate learning independently. Latency/reliability prediction and automated scheduling changes remain separate work.

The [function walkthrough](WALKTHROUGH.md) explains these functions with Python/Racket parallels.

## Deliberately bad router test

The [worst-case experiment](WORST_CASE.md) compares a three-copy highest-rate placeholder against deduplication-only, price-only, and ML-assisted policies on separate synthetic task groups. It exposes both simulated savings and checker PASS losses; it does not activate a model or claim real-world routing improvement.
