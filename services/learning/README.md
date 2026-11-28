# Local routing-quality learner

This first implementation calibrates the existing router's `quality[model][stepType]` table using Sharvesh's moving-average rule. It does not split tasks, route models, judge answer content, or change user cost/quality/speed settings. The external router still applies those settings and its quality bars.

The [scikit-learn extension](SCIKIT.md) now trains task-specific PASS/FAIL and input/output-token predictors with grouped held-out evaluation. It runs alongside the EMA updater; every saved model remains an offline candidate, and synthetic models are labeled smoke-only.

The [deliberately wasteful router experiment](WORST_CASE.md) exercises the learner against a bad simulated policy, with separate deterministic-rule and price-only controls. It reports preference-sensitive costs and supplied checker outcomes rather than assuming every cheaper result is better.

## Library choices

- **Pydantic 2:** strict feedback schemas, finite 1–5 scores, explicit signal types, and rejection of unknown fields. It prevents malformed metadata from silently changing quality estimates. See [strict validation](https://docs.pydantic.dev/latest/concepts/strict_mode/).
- **Python sqlite3:** local transactions make score updates and duplicate protection durable together, including across processes. No separate database server is needed. See [Python's SQLite documentation](https://docs.python.org/3/library/sqlite3.html).
- **Python arithmetic:** the immediate EMA update remains `0.8 * previous + 0.2 * observed`.
- **Scikit-learn:** random-forest classification/regression, preprocessing pipelines, grouped train/test splitting, and prediction metrics implement the offline extension. NumPy supplies target arrays; Joblib saves trusted local artifacts. The forests retrain in batches rather than updating per feedback event.

Runtime dependencies are pinned in `requirements.lock`. There are no provider SDKs, outbound network calls, API keys, or network listeners in this module.

## Set up and test

From the repository root:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r services/learning/requirements.lock
.venv/bin/python -m pip install --no-deps -e services/learning
.venv/bin/python -m unittest discover -s services/learning/tests -v
```

The package source declares Python 3.11+, and this implementation was verified on Python 3.14.3. Use Python 3.14 to reproduce the frozen environment: the pinned NumPy/SciPy versions require Python 3.12+, so the lock is not compatible with Python 3.11 unchanged. An older-runtime dependency resolution needs separate verification. The virtual environment and generated Python files are ignored. The CLI does not load `.env.local`; it currently needs only its `--db` argument.

## Run the synthetic example

```bash
.venv/bin/python -m quorum_learning \
  --db .local/data/learning/synthetic-demo.sqlite3 \
  < services/learning/examples/feedback.jsonl
```

The example seeds a synthetic research score at 4, records one supplied FAIL, reads 3.6, and exports a snapshot. Repeating it is idempotent: it does not learn the same failure twice. This demonstrates the update mechanism, not real model performance or training on the 120-family catalog.

For integration, keep the process open and write one JSON command per line to stdin. Read one JSON response per line from stdout. The module supports `seed`, `get`, `observe`, and `snapshot`; successful responses are `{ "ok": true, "result": ... }`. Invalid requests return a fixed error code without echoing their values. Input lines are bounded at 64 KiB. The default database is `.local/data/learning/quality.sqlite3` relative to the working directory; start the process at the repository root or supply an absolute ignored local path.

## Contract and attribution

Every score key has `modelId`, `modelVersion`, and `stepType` (summarize/research/write/code/plan/check). Seed it explicitly using the router's supplied prior. Unknown keys return null; the learner does not guess priors or copy scores across model versions.

An `observe` command requires the key, `eventId`, `runId`, `attemptId`, `sourceId`, `sourceVersion`, and `signal`:

| Signal | Additional fields | Behavior |
|---|---|---|
| `check_pass` | None | Observation 4; apply moving average |
| `check_fail` | None | Observation 2; apply moving average |
| `step_score` | `observedScore` from 1 to 5 | Use the supplied step-specific score |
| `operational_error` | `failureCategory` | Journal the error; leave quality unchanged |

`attemptId` and the model key refer to the **evaluated attempt**, not the checking model or final upgraded attempt. `sourceId`/`sourceVersion` identify the producer of that assessment. The run owner and sender allocate correlation IDs; this learner does not invent them. A quality-related upgrade must be mapped to FAIL for the original attempt by the upstream integration. Do not infer quality failure merely from `upgradedFrom` or an operational fallback.

Only one quality observation is accepted per evaluated attempt, even if a second event ID is used. Exact event replays return the original receipt with `duplicate: true` and `applied: false`; conflicting reuse of an event ID is rejected. Those replay receipts contain the original score at that event, not the current score—use `get` for current state.

Scores remain in 1–5 and expose `sampleCount` and a per-cell `scoreVersion`. A snapshot includes a content hash (`snapshotId`) for reviewing a candidate table. Repeating the same seed never resets learned scores; a different seed for an existing key is rejected. No real model registry or unverified prices are hardcoded.

## Limits and next integration

- The engine now supplies `createLearningObserver(writeCommand)` to translate attributed, versioned check events into this command shape. The host still needs to seed explicit keys, supply the Python transport, and handle delivery/coverage. A frozen `StepReport` alone cannot supply the missing attempt metadata; do not parse arbitrary strings as trusted feedback. See the engine README on `main` for its current interface.
- Run-level judge scores cannot be attributed to a single step automatically; `run_score` is deliberately unsupported. No answer correctness evaluator is implemented here.
- The source maps PASS to 4. Consequently a PASS lowers an existing score above 4 under the supplied rule. This behavior is preserved for review, not described as a universally improving update.
- Operational errors are journaled separately; a reliability/speed estimator and a cost receipt are not implemented by this quality updater.
- Updates are ordered by transaction arrival and journaled locally; no event-time reorder, corrected-assessment replay, or automated production-table promotion is implemented. A second assessment of the same attempt is rejected pending an explicit revision policy.
- The database is a candidate learning table. Evaluate snapshots on held-out tasks before wiring score changes into production routing. Small counts and borderline-only checking do not establish calibrated model ability.
- SQLite transactions protect individual commands. A router should use a snapshot for a consistent whole-plan view instead of combining independent `get` calls during concurrent updates.
- Real quality records and private model IDs remain in ignored `.local/` storage, with database permissions set to 0600. Do not commit or publish exported real snapshots. Retention/deletion controls remain to be defined before wider data collection.

See the [function walkthrough](WALKTHROUGH.md) for Python/Racket parallels, and the [router reference](../../docs/reference/routing-engine-sharvesh.md) for the existing algorithm boundary.
